/* Diabełskie Kasyno – Uczciwość (provably fair).
   Każde losowanie = HMAC-SHA256(klucz: ziarno serwera, wiadomość: "ziarno_gracza:nonce:kursor").
   Pierwsze 4 bajty (big-endian) → liczba 0…2³²−1; wartości ≥ ⌊2³²/n⌋·n odrzucamy (następny kursor), wynik = liczba mod n.
   Przed grą znasz tylko hash SHA-256 ziarna serwera, po zmianie ziarna – samo ziarno. Ten plik powtarza losowanie
   w przeglądarce, niezależnie od serwera. */
'use strict';

const Fair = (() => {
  const enc = new TextEncoder();
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const subtle = () => globalThis.crypto.subtle;

  async function sha256hex(text) { return hex(await subtle().digest('SHA-256', enc.encode(text))); }

  /** Generator liczb identyczny z kasyno.rand_int w bazie. */
  async function makeRng(seed, client, nonce) {
    const key = await subtle().importKey('raw', enc.encode(seed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    let cursor = 0;
    return async function randInt(n) {
      if (n <= 1) return 0;
      const lim = Math.floor(4294967296 / n) * n;
      for (;;) {
        const b = new Uint8Array(await subtle().sign('HMAC', key, enc.encode(`${client}:${nonce}:${cursor}`)));
        cursor++;
        const v = ((b[0] << 24) >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3];
        if (v < lim) return v % n;
      }
    };
  }
  /** Tasowanie Fishera–Yatesa liczb 0..n-1 (jak kasyno.shuffle_int). */
  async function shuffle(rng, n) {
    const a = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i >= 1; i--) { const j = await rng(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  async function shoe(rng) {
    const base = [];
    for (let d = 0; d < 6; d++) for (const s of ['S', 'H', 'D', 'C']) for (const r of ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']) base.push(r + s);
    const perm = await shuffle(rng, 312);
    return perm.map((p) => base[p]);
  }
  /** Baccarat: but 8 talii (416 kart), karty bierze się od początku. */
  async function bacShoe(rng) {
    const base = [];
    for (let d = 0; d < 8; d++) for (const s of ['S', 'H', 'D', 'C']) for (const r of ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']) base.push(r + s);
    return (await shuffle(rng, 416)).map((p) => base[p]);
  }
  const bacVal = (c) => { const r = c.slice(0, -1); return r === 'A' ? 1 : ['10', 'J', 'Q', 'K'].includes(r) ? 0 : +r; };
  const bacTot = (h) => h.reduce((a, c) => a + bacVal(c), 0) % 10;
  /** Rozdanie od karty nr pos (od 1): Gracz, Bankier, Gracz, Bankier, potem trzecie karty wg tabeli. */
  function bacHand(cards, pos) {
    let i = pos - 1;
    const P = [cards[i], cards[i + 2]], B = [cards[i + 1], cards[i + 3]];
    i += 4;
    let pt = bacTot(P), bt = bacTot(B);
    const natural = pt >= 8 || bt >= 8;
    if (!natural) {
      let p3 = null;
      if (pt <= 5) { P.push(cards[i++]); p3 = bacVal(P[2]); }
      const draw = p3 === null ? bt <= 5
        : bt <= 2 || (bt === 3 && p3 !== 8) || (bt === 4 && p3 >= 2 && p3 <= 7) || (bt === 5 && p3 >= 4 && p3 <= 7) || (bt === 6 && p3 >= 6 && p3 <= 7);
      if (draw) B.push(cards[i++]);
      pt = bacTot(P); bt = bacTot(B);
    }
    return { player: P, banker: B, pt, bt, winner: pt > bt ? 'P' : bt > pt ? 'B' : 'T', natural, used: i - (pos - 1) };
  }
  const CROSS = { easy: [20, 40, 10], medium: [20, 120, 15], hard: [16, 200, 20], expert: [12, 300, 30] };
  const TOWER = { easy: [4, 1], medium: [3, 1], hard: [2, 1], expert: [3, 2], master: [4, 3] };

  /** Piekielny Wyścig: wagi koni 1–6 (szansa na zwycięstwo w %) – jak kasyno.race_draw. */
  const RACE_W = [30, 22, 17, 13, 10, 8];
  /** Kolejność na mecie: kolejne miejsca losowane według wag koni, które jeszcze nie są na mecie (bez zwracania). */
  async function raceOrder(rng) {
    const rest = [1, 2, 3, 4, 5, 6], order = [];
    while (rest.length > 1) {
      const r = await rng(rest.reduce((a, h) => a + RACE_W[h - 1], 0));
      let acc = 0, i = 0;
      for (; i < rest.length; i++) { acc += RACE_W[rest[i] - 1]; if (r < acc) break; }
      order.push(rest.splice(i, 1)[0]);
    }
    return order.concat(rest);
  }

  /** Wynik gry z ziaren. p – parametry gry (miny, rzędy, poziom). */
  async function replay(game, seed, client, nonce, p = {}) {
    const rng = await makeRng(seed, client, nonce);
    switch (game) {
      case 'roulette': case 'live_roulette': return { number: await rng(37) };
      case 'race': return { raceOrder: await raceOrder(rng) };
      case 'dice': return { roll: (await rng(10000)) / 100 };
      case 'ustawka3d': return { fightWinner: await rng(2) };   // jak public.dk_ustawka3d_fight: 0 = Bałuty, 1 = Widzew
      case 'plinko': {
        const rows = +p.rows || 16, path = [];
        for (let i = 0; i < rows; i++) path.push(await rng(2));
        return { path, slot: path.reduce((a, b) => a + b, 0) };
      }
      case 'mines': {
        const m = +p.mines || 3;
        return { mines: (await shuffle(rng, 25)).slice(0, m).sort((a, b) => a - b) };
      }
      case 'cross': {
        const [lanes, p0, dp] = CROSS[p.difficulty] || CROSS.medium;
        let crash = null;
        for (let i = 1; i <= lanes; i++) if ((await rng(1000)) < p0 + (i - 1) * dp && crash === null) crash = i;
        return { crossCrash: crash, crossLanes: lanes };
      }
      case 'tower': {
        const [cols, traps] = TOWER[p.difficulty] || TOWER.medium, floors = [];
        for (let i = 0; i < 9; i++) floors.push((await shuffle(rng, cols)).slice(0, traps).sort((a, b) => a - b));
        return { floors };
      }
      case 'crash': {
        const rnd = (await rng(1000000)) / 1000000;
        return { crashPoint: Math.min(1000, Math.max(1, Math.floor(99 / (1 - rnd)) / 100)) };
      }
      case 'stock': {                                      // jak kasyno.sx_gen: runda giełdy aż do krachu
        const r = BigInt(await rng(1000000000));
        let g = 100000000n, pr = 100000000n, crash = 450;
        const path = [Number(pr)];
        for (let i = 1; i <= 450; i++) {
          const h = BigInt(200000 + 1827 * (2 * i - 1));
          g = g * (100000000n + h) / 100000000n;
          if (i === 450 || g * (r + 1n) > 100000000000000000n) { crash = i; break; }
          const a = await rng(2001), j = await rng(10);
          const s = (a - 1000) * (j === 0 ? 3 : 1);
          pr = pr * BigInt(1000000 + 25 * s) / 1000000n;
          path.push(Number(pr));
        }
        return { stockPath: path, stockCrash: crash };
      }
      case 'stock24': {                                    // jak kasyno.gx_gen: plotka + 150 ticków odcinka (60 s) dla 8 spółek
        let ev = null;
        if ((await rng(100)) < 50) {
          const rumor = await rng(150), result = rumor + 50 + (await rng(101)), k = await rng(10);
          if (k < 6) { const target = await rng(8), tpl = await rng(6), size = 4 + (await rng(9)); ev = { kind: 'company', target, tpl, size }; }
          else if (k < 9) { const target = await rng(4), tpl = await rng(2), size = 3 + (await rng(6)); ev = { kind: 'market', target, tpl, size }; }
          else { const tpl = await rng(3), size = 2 + (await rng(5)); ev = { kind: 'all', target: null, tpl, size }; }
          ev.up = (await rng(2)) === 1; ev.rumor = rumor; ev.result = result;
        }
        const VM = [3, 3, 3, 3, 2, 2, 2, 2], VC = [4, 4, 3, 3, 3, 3, 2, 2];
        const cur = Array(8).fill(100000000n), paths = cur.map((v) => [Number(v)]), ms = [0, 0, 0, 0];
        for (let i = 1; i <= 150; i++) {
          if (i === 38 || i === 75 || i === 113 || i === 150) {          // zmiana kursu co ~15 s
            for (let m = 0; m < 4; m++) ms[m] = (await rng(2001)) - 1000;
            for (let c = 0; c < 8; c++) {
              const s = (await rng(2001)) - 1000;
              cur[c] = cur[c] * BigInt(1000000 + VM[c] * ms[c >> 1]) / 1000000n;
              cur[c] = cur[c] * BigInt(1000000 + VC[c] * s) / 1000000n;
            }
          }
          for (let c = 0; c < 8; c++) paths[c].push(Number(cur[c]));
        }
        return { gxEvent: ev, gxPaths: paths };
      }
      case 'coinpush': {                                   // jak public.dk_cp_drop: jedna wrzucona moneta
        const tier = [10, 100, 1000].includes(Number(p.tier)) ? Number(p.tier) : 10;
        const jx = await rng(1000), j = await rng(1000000), sp = await rng(1000), ty = await rng(100), x = await rng(1000);
        return { cpJx: ((jx - 500) / 500) * 0.04, cpJackpot: j < tier * 5, cpSpawn: sp < 18 ? (ty < 40 ? 'fire' : ty < 70 ? 'gem' : ty < 90 ? 'cup' : 'skull') : null,
          cpX: ((x - 500) / 500) * 0.35, cpTier: tier };
      }
      case 'drill': {                                      // jak public.dk_drill: trzy wiertła
        const results = [];
        for (let i = 0; i < 3; i++) results.push(Math.min(1000, Math.max(1, Math.floor(99000000 / (1000000 - (await rng(1000000)))) / 100)));
        return { drillResults: results };
      }
      case 'spin': {                                       // Poker Spin: nonce 0 = mnożnik puli, nonce N = talia rozdania N
        if (Number(nonce) === 0) {
          const r = await rng(100000);
          return { spinMult: r < 75000 ? 2 : r < 90000 ? 3 : r < 97000 ? 5 : r < 99500 ? 10 : r < 99900 ? 25 : r < 99990 ? 100 : 1000 };
        }
        const R = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'], S = ['S', 'H', 'D', 'C'];
        return { deck: (await shuffle(rng, 52)).map((c) => R[Math.floor(c / 4)] + S[c % 4]) };
      }
      case 'baccarat': {                                   // nonce = numer buta, parametr = numer pierwszej karty rozdania
        const cards = await bacShoe(rng), burn = bacVal(cards[0]) || 10, first = burn + 2;
        const pos = Math.max(first, Math.min(411, Math.floor(+p.pos) || first));
        return { bacCards: cards, bacBurn: burn, bacFirst: first, bacPos: pos, bacHand: bacHand(cards, pos) };
      }
      case 'blackjack': case 'live_blackjack': {
        const s = await shoe(rng);
        return { next: s.slice(-8).reverse() };            // karty dobierane od końca buta
      }
      default: return null;
    }
  }
  return { sha256hex, makeRng, shuffle, replay, bacShoe, bacHand, raceOrder };
})();
if (typeof module !== 'undefined') module.exports = Fair;

if (typeof App !== 'undefined') (() => {
  const { I, api, toast, esc, dateTime, $, route, state, authModal, gameName, gameHidden } = App;
  const GAMES = {
    roulette: 'Ruletka', live_roulette: 'Ruletka Live', race: 'Piekielny Wyścig', dice: 'Kości', ustawka3d: 'Ustawka 3D', plinko: 'Plinko', mines: 'Miny', tower: 'Wieża',
    crash: 'Crash', blackjack: 'Blackjack', baccarat: 'Baccarat', live_blackjack: 'Blackjack Live', stock: 'Giełda', stock24: 'Giełda 24/7', coinpush: 'Coin Pusher', drill: 'Wiertła', cross: 'Przeprawa', spin: 'Poker Spin',
  };
  const PARAMS = { plinko: 'rows', mines: 'mines', tower: 'difficulty', coinpush: 'tier', cross: 'difficulty', baccarat: 'pos' };

  function describe(game, r, p) {
    if (!r) return 'Tej gry nie da się jeszcze powtórzyć w przeglądarce – sprawdź zgodność hasha.';
    if ('number' in r) return `Wypadł numer <b>${r.number}</b>`;
    if ('raceOrder' in r) {
      const N = ['Kościogrzmot', 'Popielec', 'Łańcuchowy', 'Zaraza', 'Mróz z Dna', 'Trzynoga'];
      return `Kolejność na mecie: ${r.raceOrder.map((h, i) => `${i + 1}. <b>${N[h - 1]}</b> (${h})`).join(' · ')}`;
    }
    if ('roll' in r) return `Wynik rzutu: <b>${r.roll.toFixed(2).replace('.', ',')}</b>`;
    if ('fightWinner' in r) return `Wygrywa ekipa: <b>${['Bałuty', 'Widzew'][r.fightWinner]}</b>`;
    if ('slot' in r) return `Ścieżka: ${r.path.map((d) => (d ? 'P' : 'L')).join('')} → przegródka <b>${r.slot}</b> (licząc od lewej od 0)`;
    if ('mines' in r) return `Miny na polach: <b>${r.mines.join(', ')}</b> (pola 0–24, od lewego górnego, wierszami)`;
    if ('crossCrash' in r) return r.crossCrash ? `Wózek przejeżdża na pasie <b>${r.crossCrash}</b> z ${r.crossLanes} – wcześniejsze pasy są bezpieczne` : `Wszystkie <b>${r.crossLanes}</b> pasów bezpieczne – koziołek dochodzi do mety`;
    if ('floors' in r) return `Pułapki na piętrach (od dołu): ${r.floors.map((f, i) => `${i + 1}: <b>${f.join(', ')}</b>`).join(' · ')}`;
    if ('crashPoint' in r) return `Punkt wybuchu: <b>${r.crashPoint.toFixed(2).replace('.', ',')}×</b>`;
    if ('stockPath' in r) {
      const P = r.stockPath, pr = (v) => (v / 1e6).toFixed(2).replace('.', ',');
      return `Krach po <b>${(r.stockCrash * 0.4).toFixed(1).replace('.', ',')} s</b> (tick ${r.stockCrash}) – ostatni kurs przed krachem <b>${pr(P[P.length - 1])}</b>, najwyżej <b>${pr(Math.max(...P))}</b>, najniżej <b>${pr(Math.min(...P))}</b> (start = 100)
        <div class="dim mono" style="font-size:12px;margin-top:6px;word-break:break-word">Kurs w kolejnych tickach co 0,4 s: ${P.map(pr).join(' ')} · potem KRACH</div>`;
    }
    if ('gxPaths' in r) {
      const SYMS = ['SMOK', 'LUCY', 'PIEK', 'SIAR', 'CZAR', 'DIAB', 'KOCI', 'OGNI'], MK = ['tech', 'energia', 'finanse', 'konsumpcja'];
      const pc = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2).replace('.', ',')}%`, e = r.gxEvent;
      const who = !e ? '' : e.kind === 'company' ? `spółka <b>${SYMS[e.target]}</b>` : e.kind === 'market' ? `rynek <b>${MK[e.target]}</b>` : '<b>cała giełda</b>';
      const ev = !e ? 'W tym odcinku nie było plotki.'
        : `Plotka: ${who} (wiadomość nr ${e.tpl + 1}) – ukazała się po <b>${(e.rumor * 0.4).toFixed(1).replace('.', ',')} s</b> odcinka, wynik po kolejnych
           <b>${((e.result - e.rumor) * 0.4).toFixed(1).replace('.', ',')} s</b>: kurs <b class="${e.up ? 'pos' : 'neg'}">${e.up ? 'w górę' : 'w dół'} o ${e.size}%</b>.`;
      return `${ev}
        <div style="margin-top:8px">Zmiana kursów w odcinku (60 s), bez skoków po plotkach: ${r.gxPaths.map((P, i) => `${SYMS[i]} <b class="${P[150] >= P[0] ? 'pos' : 'neg'}">${pc((P[150] / P[0] - 1) * 100)}</b>`).join(' · ')}</div>
        <details style="margin-top:6px"><summary class="dim">Kursy względne w kolejnych tickach co 0,4 s (zmiana co ~15 s)</summary>
        ${r.gxPaths.map((P, i) => `<div class="dim mono" style="font-size:12px;margin-top:6px;word-break:break-word"><b>${SYMS[i]}</b>: ${P.map((v) => (v / 1e8).toFixed(4).replace('.', ',')).join(' ')}</div>`).join('')}</details>`;
    }
    if ('cpJx' in r) {
      const N = { fire: 'Płomień ×3', gem: 'Diament ×5', cup: 'Diabelski Puchar ×10', skull: 'Złota Czaszka ×25' };
      const pct = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 50).toFixed(1).replace('.', ',')}%`;
      return `Moneta (${r.cpTier} ŻK) spada w miejsce celu z odchyleniem <b>${pct(r.cpJx)}</b> szerokości stołu
        · jackpot: <b class="${r.cpJackpot ? 'pos' : ''}">${r.cpJackpot ? 'TAK!' : 'nie'}</b>
        · nowa nagroda na stole: <b>${r.cpSpawn ? N[r.cpSpawn] : 'brak'}</b>${r.cpSpawn ? ` (spada ${pct(r.cpX)} od środka; tylko gdy na stole są mniej niż 3 nagrody)` : ''}
        <div class="dim" style="font-size:12px;margin-top:6px">Dalej działa już tylko fizyka stołu: spychacz pcha wrzuconą monetę, a ona popycha monety, w które trafi.
        Co wypadnie za przednią krawędź – wygrywasz, za boczną – wpada do rynny.</div>`;
    }
    if ('drillResults' in r) {
      const N = ['Płomień', 'Kryształ', 'Czaszka'], x = (v) => v.toFixed(2).replace('.', ',');
      return `Wiertła dowierciły się do: ${r.drillResults.map((v, i) => `${N[i]} <b>${x(v)}×</b>`).join(' · ')}
        <div class="dim" style="font-size:12px;margin-top:6px">Wygrywasz, gdy wybrane wiertło dojdzie co najmniej do Twojego mnożnika docelowego.</div>`;
    }
    if ('spinMult' in r) return `Mnożnik puli turnieju: <b>×${r.spinMult}</b> (nonce 0). Wpisz numer rozdania jako nonce, żeby zobaczyć talię tego rozdania.`;
    if ('deck' in r) {
      const S = { S: '♠', H: '♥', D: '♦', C: '♣' }, nice = (c) => c.slice(0, -1) + S[c.slice(-1)];
      return `Talia rozdania (od góry): <b>${r.deck.slice(0, 11).map(nice).join(' ')}</b> …
        <div class="dim" style="font-size:12px;margin-top:6px">Karty rozdaje się po dwie, zaczynając od gracza za przyciskiem (przy 3 graczach: 6 kart, przy 2: 4 karty).
        Następne karty to flop (3), turn i river. Cała talia: ${r.deck.map(nice).join(' ')}</div>`;
    }
    if ('bacHand' in r) {
      const S = { S: '♠', H: '♥', D: '♦', C: '♣' }, nice = (c) => c.slice(0, -1) + S[c.slice(-1)], h = r.bacHand;
      const W = { P: 'wygrywa Gracz', B: 'wygrywa Bankier', T: 'remis' };
      return `Pierwsza karta buta <b>${nice(r.bacCards[0])}</b> → spalono <b>${r.bacBurn}</b> ${r.bacBurn === 1 ? 'kartę' : r.bacBurn < 5 ? 'karty' : 'kart'}, pierwsze rozdanie od karty nr ${r.bacFirst}.
        <div style="margin-top:6px">Rozdanie od karty nr <b>${r.bacPos}</b>: Gracz <b>${h.player.map(nice).join(' ')}</b> (${h.pt}) · Bankier <b>${h.banker.map(nice).join(' ')}</b> (${h.bt}) → <b>${W[h.winner]}</b>${h.natural ? ' (naturalna)' : ''}</div>
        <details style="margin-top:6px"><summary class="dim">Cała kolejność 416 kart w bucie</summary>
        <div class="dim mono" style="font-size:12px;margin-top:6px;word-break:break-word">${r.bacCards.map((c, i) => `${i + 1}.${nice(c)}`).join(' ')}</div></details>`;
    }
    if ('next' in r) return `Kolejne karty z buta: <b>${r.next.join(' ')}</b> (${game === 'blackjack' ? 'Ty, krupier, Ty, krupier…' : 'kolejno po miejscach przy stole'})`;
    return '';
  }

  route('fair', async (view) => {
    const q = new URLSearchParams(location.hash.split('?')[1] || '');
    view.innerHTML = `<h1 class="page-title">${I.shield}Uczciwość</h1>
      <div class="card fair-how"><b>Jak to działa?</b>
        <p class="muted">Każdy wynik powstaje z <b>tajnego ziarna serwera</b>, Twojego <b>ziarna gracza</b> i <b>numeru zakładu (nonce)</b>.
        Zanim zagrasz, widzisz <b>hash</b> (odcisk SHA-256) ziarna serwera – serwer nie może go już zmienić, bo hash przestałby pasować.
        Gdy klikniesz „Zmień ziarno”, poprzednie ziarno zostaje ujawnione: sprawdzisz, że pasuje do hasha, i powtórzysz każdy wynik poniżej.
        W grach na żywo (Ruletka Live, Piekielny Wyścig, Crash, Blackjack Live, Giełda, Giełda 24/7) każda runda ma własne ziarno – hash widać w trakcie zakładów, ziarno po rundzie.
        W Baccaracie ziarno ma cały wspólny but (nonce = numer buta) – hash widać przy stole, ziarno po wymianie buta.</p></div>
      <div class="fair-grid">
        <div class="card" id="fair-mine">${state.user ? '<div class="empty">Ładowanie…</div>' : `<p class="muted">Zaloguj się, aby zobaczyć swoje ziarna.</p><button class="btn btn-green" id="fair-login">Zaloguj się</button>`}</div>
        <form class="card" id="fair-check"><h3>${I.dice}Sprawdź wynik</h3>
          <div class="field"><label for="fc-game">Gra</label><select class="select" id="fc-game">${Object.entries(GAMES).filter(([k]) => !gameHidden(k)).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
          <div class="field"><label for="fc-seed">Ziarno serwera</label><input class="input mono" id="fc-seed" placeholder="64 znaki hex" autocomplete="off" spellcheck="false"></div>
          <div class="fc-row"><div class="field"><label for="fc-client">Ziarno gracza</label><input class="input mono" id="fc-client" autocomplete="off" spellcheck="false"></div>
            <div class="field"><label for="fc-nonce">Nonce</label><input class="input" id="fc-nonce" type="number" min="0" step="1"></div></div>
          <div class="field" id="fc-pwrap"><label id="fc-plabel" for="fc-param">Parametr</label><input class="input" id="fc-param"></div>
          <button class="btn btn-blue btn-block" type="submit">Oblicz w przeglądarce</button>
          <div class="fair-out" id="fc-out"></div>
        </form>
      </div>`;
    const game = $('#fc-game'), pw = $('#fc-pwrap');
    const setParam = () => {
      const k = PARAMS[game.value];
      pw.classList.toggle('hidden', !k);
      $('#fc-plabel').textContent = { pos: 'Numer pierwszej karty rozdania (z historii)', rows: 'Liczba rzędów (8–16)', mines: 'Liczba min (1–24)', difficulty: 'Poziom: easy, medium, hard, expert, master', tier: 'Nominał monety (10, 100 albo 1000 ŻK)' }[k] || '';
      if (k && !$('#fc-param').value) $('#fc-param').value = { pos: '', rows: 16, mines: 3, difficulty: 'medium', tier: 10 }[k];
      if (game.value === 'live_roulette') $('#fc-client').value = 'live_roulette';
      if (game.value === 'race') $('#fc-client').value = 'race';
      if (game.value === 'crash') $('#fc-client').value = 'crash';
      if (game.value === 'live_blackjack') $('#fc-client').value = 'live_blackjack';
      if (game.value === 'baccarat') $('#fc-client').value = 'baccarat';
      if (game.value === 'stock' || game.value === 'stock24') $('#fc-client').value = game.value;
    };
    game.onchange = setParam;
    // dane z historii gier
    if (q.get('game')) game.value = q.get('game');
    $('#fc-seed').value = q.get('seed') || '';
    $('#fc-client').value = q.get('client') || '';
    $('#fc-nonce').value = q.get('nonce') || '';
    if (q.get('p')) $('#fc-param').value = q.get('p');
    setParam();
    if (q.get('client')) $('#fc-client').value = q.get('client');

    $('#fair-check').onsubmit = async (e) => {
      e.preventDefault();
      const seed = $('#fc-seed').value.trim(), client = $('#fc-client').value.trim(), nonce = $('#fc-nonce').value.trim();
      if (!seed || !client || nonce === '') { toast('Uzupełnij ziarno serwera, ziarno gracza i nonce', 'err'); return; }
      const k = PARAMS[game.value];
      const r = await Fair.replay(game.value, seed, client, nonce, k ? { [k]: $('#fc-param').value.trim() } : {});
      const h = await Fair.sha256hex(seed);
      const expect = q.get('hash');
      $('#fc-out').innerHTML = `<div>${describe(game.value, r)}</div>
        <div class="dim mono">SHA-256 ziarna: ${h}</div>
        ${expect ? (expect === h ? '<div class="pos">✓ Hash zgadza się z tym, który widziałeś przed grą</div>' : '<div class="neg">✗ Hash NIE zgadza się z hashem z historii</div>') : ''}`;
    };

    $('#fair-login')?.addEventListener('click', () => authModal('login'));
    // Baccarat: ziarno należy do buta, nie do gracza – pobieramy je, jeśli but już się skończył
    if (q.get('game') === 'baccarat' && !$('#fc-seed').value && q.get('nonce')) {
      api('/games/baccarat/shoe', { id: +q.get('nonce') }).then((s) => {
        if (s.seed) { $('#fc-seed').value = s.seed; $('#fair-check').requestSubmit(); }
        else $('#fc-out').innerHTML = `<div class="muted">But #${s.id} wciąż jest w grze. Ziarno zostanie ujawnione po wymianie buta (karta odcinająca albo 2 godziny) – wtedy sprawdzisz to rozdanie.</div>`;
      }).catch((e) => { $('#fc-out').innerHTML = `<div class="neg">${esc(e.message)}</div>`; });
    } else if (q.get('game') === 'baccarat' && $('#fc-seed').value) $('#fair-check').requestSubmit();
    if (!state.user) return;
    async function drawMine(d) {
      const checks = await Promise.all(d.revealed.map((r) => Fair.sha256hex(r.seed)));
      $('#fair-mine').innerHTML = `<h3>${I.key}Twoje ziarna</h3>
        <div class="fair-kv"><span class="muted">Hash aktywnego ziarna serwera</span><code class="mono">${esc(d.hash)}</code></div>
        <div class="fair-kv"><span class="muted">Ziarno gracza</span><code class="mono">${esc(d.client)}</code></div>
        <div class="fair-kv"><span class="muted">Zakładów na tym ziarnie (nonce)</span><b>${d.nonce}</b></div>
        <form id="fair-rot" class="fc-row" style="margin-top:12px"><input class="input mono" id="fr-client" aria-label="Nowe ziarno gracza" maxlength="32" placeholder="nowe ziarno gracza (opcjonalnie)">
          <button class="btn btn-green" type="submit">Zmień ziarno</button></form>
        <p class="dim" style="font-size:12px;margin:6px 0 14px">Zmiana ujawnia obecne ziarno serwera (do sprawdzenia poniżej) i zaczyna nowe od nonce 0.</p>
        <h3>Ujawnione ziarna</h3>
        ${d.revealed.length ? d.revealed.map((r, i) => `<div class="fair-rev">
            <div class="fair-kv"><span class="muted">Ziarno serwera</span><code class="mono">${esc(r.seed)}</code></div>
            <div class="fair-kv"><span class="muted">Hash</span><code class="mono">${esc(r.hash)}</code></div>
            <div class="dim" style="font-size:12px">${checks[i] === r.hash ? '<span class="pos">✓ hash sprawdzony w przeglądarce</span>' : '<span class="neg">✗ hash się nie zgadza</span>'}
              · ziarno gracza ${esc(r.client)} · nonce 1–${r.lastNonce} · ${dateTime(r.at)}</div></div>`).join('')
          : '<div class="empty">Jeszcze nic nie ujawniono – kliknij „Zmień ziarno”.</div>'}`;
      $('#fair-rot').onsubmit = async (e) => {
        e.preventDefault();
        try { drawMine(await api('/fair/rotate', { client: $('#fr-client').value.trim() || null })); toast('Nowe ziarno – poprzednie jest ujawnione', 'ok'); }
        catch (ex) { toast(ex.message, 'err'); }
      };
      // wynik z historii: jeśli ziarno już ujawnione, wpisujemy je od razu
      if (q.get('game') === 'baccarat') { /* ziarno buta – wyżej */ } else if (q.get('hash') && !$('#fc-seed').value) {
        const r = d.revealed.find((x) => x.hash === q.get('hash'));
        if (r) { $('#fc-seed').value = r.seed; $('#fair-check').requestSubmit(); }
        else $('#fc-out').innerHTML = '<div class="muted">Ziarno tego zakładu nie jest jeszcze ujawnione. Kliknij „Zmień ziarno”, a potem sprawdź wynik.</div>';
      } else if ($('#fc-seed').value) $('#fair-check').requestSubmit();
    }
    try { drawMine(await api('/fair')); } catch (e) { toast(e.message, 'err'); }
  });

  /** Link „Sprawdź” do historii gier. */
  window.fairLink = (b) => {
    const f = b.details?.fair;
    if (!f || !GAMES[b.game]) return '';
    const d = b.details, p = PARAMS[b.game];
    const pv = p === 'pos' ? d.pos : p === 'rows' ? d.rows : p === 'mines' ? d.mines : p === 'difficulty' ? d.difficulty : p === 'tier' ? d.tier : '';
    const qs = new URLSearchParams({ game: b.game, client: f.client, nonce: f.nonce, hash: f.hash, ...(f.seed ? { seed: f.seed } : {}), ...(pv ? { p: pv } : {}) });
    return ` <a class="fair-link" href="#/fair?${qs}" title="Sprawdź uczciwość losowania" aria-label="Sprawdź uczciwość losowania">${I.shield}</a>`;
  };
  void gameName;
})();
