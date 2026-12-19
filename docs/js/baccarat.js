/* Diabełskie Kasyno – Baccarat. Wszyscy gracze grają z jednego buta 8 talii (416 kart), który naprawdę się wyczerpuje:
   każde rozdanie zabiera kolejne karty, a tablica pokazuje wszystkie rozdania z bieżącego buta. Nowy but – po karcie
   odcinającej (zostaje 60 kart) albo po 2 godzinach. Karty, zasady trzeciej karty i wypłaty liczy baza (dk_bac_deal);
   tutaj tylko stół i animacja. */
'use strict';

(() => {
  const { I, api, toast, fmt, amt, esc, $, $$, route, onLeave, setUser, showBalance, requireLogin, state } = App;
  const G = Games;
  const { CHIPS, chipColor, shortAmt, cardHtml, gameFooter, limitsFor, resultPop, clearPop, longPress, store } = G;

  const SPOTS = {
    player: { name: 'Gracz', odds: '1:1' },
    banker: { name: 'Bankier', odds: '0,95:1' },
    tie: { name: 'Remis', odds: '8:1' },
    ppair: { name: 'Para Gracza', odds: '11:1' },
    bpair: { name: 'Para Bankiera', odds: '11:1' },
  };
  const WIN_TXT = { P: 'Wygrywa Gracz', B: 'Wygrywa Bankier', T: 'Remis' };
  const SHORT = { P: 'G', B: 'B', T: 'R' };
  const CUT_LEFT = 60;
  const nice = (c) => c.slice(0, -1) + { S: '♠', H: '♥', D: '♦', C: '♣' }[c.slice(-1)];
  const bacVal = (c) => { const r = c.slice(0, -1); return r === 'A' ? 1 : ['10', 'J', 'Q', 'K'].includes(r) ? 0 : +r; };
  const total = (cards) => cards.reduce((a, c) => a + bacVal(c), 0) % 10;
  const plural = (n, a, b, c) => (n === 1 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c);
  const dur = (ms) => {
    const m = Math.max(0, Math.ceil(ms / 60000));
    return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
  };

  route('baccarat', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="field" style="margin:0"><label>Wartość żetonu</label>
            <div class="chips" id="bc-chips">${CHIPS.map((c) => `<button class="chip-btn" data-v="${c.v}" style="--chip-c:${c.c}">${shortAmt(c.v)}</button>`).join('')}</div>
          </div>
          <div class="stat-pill"><span class="muted">Łączna stawka</span><span id="bc-total">${amt(0)}</span></div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
            <button class="btn btn-sm" id="bc-undo">Cofnij</button>
            <button class="btn btn-sm" id="bc-double">2×</button>
            <button class="btn btn-sm" id="bc-clear">Wyczyść</button>
          </div>
          <button class="btn btn-green btn-lg btn-block" id="bc-deal">${I.cards}Rozdaj</button>
          <div class="bc-shoe card" id="bc-shoe"><div class="empty">Ładowanie buta…</div></div>
          <div class="dim r-help">
            <b>Wypłaty</b>
            <span>Gracz <b>1:1</b> · Bankier <b>0,95:1</b> (5% prowizji)</span>
            <span>Remis <b>8:1</b> – zakłady na Gracza i Bankiera wracają</span>
            <span>Para Gracza / Bankiera (dwie pierwsze karty) <b>11:1</b></span>
            <span>Karty dobiera krupier według stałej tabeli – Ty tylko obstawiasz. Żetony zostają na stole do następnego rozdania.</span>
          </div>
        </div>
        <div class="game-stage" id="bc-stage">
          <div class="bc-table">
            <div class="bc-hands">
              <div class="bc-hand bc-p" id="bc-ph"><div class="bc-head"><span>Gracz</span><b class="bc-score">–</b></div><div class="bc-cards"></div></div>
              <div class="bc-hand bc-b" id="bc-bh"><div class="bc-head"><span>Bankier</span><b class="bc-score">–</b></div><div class="bc-cards"></div></div>
            </div>
            <div class="bc-msg" id="bc-msg">Połóż żetony i kliknij „Rozdaj”</div>
            <div class="bc-spots" id="bc-spots">
              <button class="bc-spot sm p" data-k="ppair"><span>Para Gracza</span><small>11:1</small></button>
              <button class="bc-spot sm t" data-k="tie"><span>Remis</span><small>8:1</small></button>
              <button class="bc-spot sm b" data-k="bpair"><span>Para Bankiera</span><small>11:1</small></button>
              <button class="bc-spot big p" data-k="player"><span>Gracz</span><small>1:1</small></button>
              <button class="bc-spot big b" data-k="banker"><span>Bankier</span><small>0,95:1</small></button>
            </div>
            <p class="board-hint dim"><span class="hint-mouse">Lewy przycisk – postaw żeton · <b>prawy – zdejmij</b></span><span class="hint-touch">Stuknij – postaw żeton · <b>przytrzymaj – zdejmij</b></span></p>
          </div>
          <div class="bc-road-wrap">
            <div class="bc-road-head"><b>Tablica buta</b><span id="bc-counts"></span></div>
            <div class="bc-road" id="bc-road"></div>
          </div>
        </div>
      </div>
      <div class="card bc-prev" id="bc-prev"></div>
      ${gameFooter('Baccarat', 'baccarat', ' (łączna stawka)')}`;

    let alive = true, dealing = false, shoe = null, prev = [], skew = 0, poll = 0, clock = 0;
    const timers = [];
    const later = (ms, fn) => timers.push(setTimeout(() => alive && fn(), ms));
    // oprawa kart (js/fx/games/cards.js: rozdanie z buta, obrót 3D, wynik); bez niej – animacje CSS
    let C = null;
    if (typeof FX !== 'undefined') FX.game('cards').then((m) => { if (m && alive) C = m.createCards({ table: $('.bc-table', view), key: 'baccarat' }); });
    onLeave(() => { alive = false; timers.forEach(clearTimeout); clearInterval(poll); clearInterval(clock); C?.reset(); });

    // ───── żetony ─────
    let chip = G.stake.chip('baccarat');          // wspólna ostatnia stawka
    const drawChips = () => $$('#bc-chips .chip-btn').forEach((b) => b.classList.toggle('active', +b.dataset.v === chip));
    $$('#bc-chips .chip-btn').forEach((b) => (b.onclick = () => { chip = +b.dataset.v; G.stake.set(chip / 100); drawChips(); }));
    drawChips();

    const bets = new Map(Object.entries(store.get('bac.bets.' + (state.user?.id ?? 'gosc'), {})).filter(([k, v]) => SPOTS[k] && v > 0));
    const hist = [];
    const sum = () => [...bets.values()].reduce((a, b) => a + b, 0);
    const spots = $('#bc-spots');
    const drawBets = () => {
      $$('.bc-spot', spots).forEach((el) => {
        $('.chip-on', el)?.remove();
        const v = bets.get(el.dataset.k);
        if (v) el.insertAdjacentHTML('beforeend', `<span class="chip-on" style="--chip-c:${chipColor(v)}">${shortAmt(v)}</span>`);
      });
      $('#bc-total').innerHTML = amt(sum());
      $('#bc-deal').dataset.cost = fmt(sum()) + ' ŻK';
      store.set('bac.bets.' + (state.user?.id ?? 'gosc'), Object.fromEntries(bets));
    };
    const clearWon = () => $$('.bc-spot.won', spots).forEach((e) => e.classList.remove('won'));
    const room = () => {
      const capByLimit = Math.round(limitsFor('baccarat').maxBet * 100);
      return (state.user ? Math.min(capByLimit, state.user.balance) : capByLimit) - sum();
    };
    const tooMuch = () => toast(state.user && state.user.balance < Math.round(limitsFor('baccarat').maxBet * 100)
      ? 'Nie masz więcej żetonów do postawienia' : `Maksymalna łączna stawka w Baccaracie to ${fmt(limitsFor('baccarat').maxBet * 100)} ŻK`, 'err');
    const place = (k, a) => {
      if (dealing) return;
      const other = k === 'player' ? 'banker' : k === 'banker' ? 'player' : null;
      if (other && bets.has(other)) return toast('Nie można postawić jednocześnie na Gracza i Bankiera', 'err');
      if (a > room()) { if (room() <= 0) return tooMuch(); a = room(); }
      Sound.play('chip');
      clearWon();
      bets.set(k, (bets.get(k) || 0) + a);
      hist.push([k, a]);
      drawBets();
    };
    spots.addEventListener('click', (e) => { const el = e.target.closest('[data-k]'); if (el) place(el.dataset.k, chip); });
    longPress(spots);
    spots.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('[data-k]');
      if (!el) return;
      e.preventDefault();
      if (dealing) return;
      const k = el.dataset.k, cur = bets.get(k);
      if (!cur) return;
      let i = hist.length - 1;
      while (i >= 0 && hist[i][0] !== k) i--;
      const a = Math.min(i >= 0 ? hist[i][1] : chip, cur);
      if (i >= 0) hist.splice(i, 1);
      if (cur - a > 0) bets.set(k, cur - a); else bets.delete(k);
      Sound.play('chip');
      drawBets();
    });
    $('#bc-undo').onclick = () => {
      if (dealing) return;
      const last = hist.pop();
      if (!last) return;
      const v = (bets.get(last[0]) || 0) - last[1];
      if (v > 0) bets.set(last[0], v); else bets.delete(last[0]);
      drawBets();
    };
    $('#bc-clear').onclick = () => { if (!dealing) { bets.clear(); hist.length = 0; clearWon(); drawBets(); } };
    $('#bc-double').onclick = () => {
      if (dealing || !bets.size) return;
      if (sum() > room()) return tooMuch();
      for (const [k, v] of bets) { bets.set(k, v * 2); hist.push([k, v]); }
      Sound.play('chip');
      drawBets();
    };
    drawBets();

    // ───── but i tablica ─────
    function drawShoe() {
      if (!shoe) return;
      const left = shoe.left, pct = (left / shoe.total) * 100, cutPct = (CUT_LEFT / shoe.total) * 100;
      const exp = shoe.expires - (Date.now() + skew);
      $('#bc-shoe').innerHTML = `
        <div class="bc-shoe-top"><b>But #${shoe.id}</b><span class="dim">8 talii</span></div>
        <div class="bc-bar" title="Zostało ${left} z ${shoe.total} kart"><i style="width:${pct.toFixed(1)}%"></i><em style="left:${cutPct.toFixed(1)}%"></em></div>
        <div class="bc-shoe-row"><span>Zostało kart</span><b>${left} / ${shoe.total}</b></div>
        <div class="bc-shoe-row"><span>Do karty odcinającej</span><b>${shoe.toCut} ${plural(shoe.toCut, 'karta', 'karty', 'kart')}</b></div>
        <div class="bc-shoe-row"><span>Nowy but najpóźniej za</span><b>${exp > 0 ? dur(exp) : 'przy następnym rozdaniu'}</b></div>
        <div class="bc-shoe-row"><span>Rozdań z tego buta</span><b>${shoe.hands}</b></div>
        <div class="bc-shoe-row"><span>Pierwsza karta</span><b>${nice(shoe.first)} · spalono ${shoe.burned}</b></div>
        <div class="bc-hash" title="Hash ziarna buta (SHA-256) – ziarno zostanie ujawnione po wymianie buta">${I.shield}<code>${esc(shoe.hash)}</code></div>`;
    }
    function drawRoad() {
      if (!shoe) return;
      const road = shoe.road || [];
      const c = { P: 0, B: 0, T: 0, pp: 0, bp: 0 };
      road.forEach((r) => { c[r.w]++; if (r.pp) c.pp++; if (r.bp) c.bp++; });
      $('#bc-counts').innerHTML = `<span class="rd p">G ${c.P}</span><span class="rd b">B ${c.B}</span><span class="rd t">R ${c.T}</span><span class="rd n">pary ${c.pp}/${c.bp}</span>`;
      const el = $('#bc-road');
      const cell = innerWidth <= 640 ? 25 : 29;
      const cols = Math.max(Math.floor((el.clientWidth - 12) / cell) || 12, Math.ceil((road.length + 1) / 6));
      const cells = [];
      for (let i = 0; i < cols * 6; i++) {
        const r = road[i];
        cells.push(r ? `<i class="bcb ${r.w.toLowerCase()}" title="${WIN_TXT[r.w]} ${r.p}:${r.b}${r.n ? ' (naturalna)' : ''}">${r.w === 'T' ? r.p : r.w === 'P' ? r.p : r.b}${r.pp ? '<s class="pp"></s>' : ''}${r.bp ? '<s class="bp"></s>' : ''}</i>` : '<i></i>');
      }
      el.style.setProperty('--cols', cols);
      el.innerHTML = cells.join('');
      el.scrollLeft = el.scrollWidth;
    }
    function drawPrev() {
      const box = $('#bc-prev');
      if (!prev.length) { box.innerHTML = `<h3>${I.shield}Poprzednie buty</h3><p class="dim" style="margin:0">Po wymianie buta pojawi się tu jego ziarno – każde rozdanie da się wtedy sprawdzić w Uczciwości.</p>`; return; }
      box.innerHTML = `<h3>${I.shield}Poprzednie buty – ujawnione ziarna</h3>
        ${prev.map((p) => `<div class="bc-prow">
          <b>But #${p.id}</b><span class="dim">${p.hands} ${plural(p.hands, 'rozdanie', 'rozdania', 'rozdań')} · ${p.reason === 'cut' ? 'karta odcinająca' : 'minęły 2 godziny'}</span>
          <code class="mono" title="Ziarno buta">${esc(p.seed)}</code>
          <a class="btn btn-sm" href="#/fair?${new URLSearchParams({ game: 'baccarat', client: 'baccarat', nonce: p.id, seed: p.seed, hash: p.hash })}">Sprawdź</a></div>`).join('')}`;
    }
    const apply = (d) => {
      if (!d) return;
      if (d.now) skew = d.now - Date.now();
      shoe = d.shoe;
      if (d.prev) { prev = d.prev; drawPrev(); }
      drawShoe(); drawRoad();
    };

    async function refresh() {
      if (dealing || document.hidden) return;
      try {
        const d = await api('/games/baccarat');
        if (!alive || dealing) return;
        if (!shoe || d.shoe.id !== shoe.id || d.shoe.hands !== shoe.hands || !prev.length !== !d.prev.length) apply(d);
        else { skew = d.now - Date.now(); }
      } catch { /* następna próba za chwilę */ }
    }
    poll = setInterval(refresh, 8000);
    clock = setInterval(() => { if (!dealing) drawShoe(); }, 30000);
    api('/games/baccarat').then((d) => { if (alive) apply(d); }).catch((e) => toast(e.message, 'err'));

    // ───── rozdanie ─────
    const ph = $('#bc-ph'), bh = $('#bc-bh'), msg = $('#bc-msg');
    const setMsg = (html, cls = '') => { msg.className = 'bc-msg ' + cls; msg.innerHTML = html; };
    function resetHands() {
      [ph, bh].forEach((h) => { h.classList.remove('win', 'lose', 'tie'); $('.bc-cards', h).innerHTML = ''; $('.bc-score', h).textContent = '–'; });
    }
    const dealBtn = $('#bc-deal');
    dealBtn.onclick = async () => {
      if (dealing || !requireLogin()) return;
      if (!bets.size) return toast('Połóż żetony na stole', 'err');
      dealing = true; dealBtn.disabled = true;
      clearWon(); clearPop($('#bc-stage'));
      const payload = Object.fromEntries([...bets].map(([k, v]) => [k, v / 100]));
      let r;
      try { r = await api('/games/baccarat/deal', { bets: payload }); }
      catch (e) { toast(e.message, 'err'); dealing = false; dealBtn.disabled = false; refresh(); return; }
      if (!alive) return;
      showBalance(r.user.balance - r.payout);
      Sound.play('chip');
      resetHands();
      const rd = r.round;
      let t = 0;
      if (rd.fresh) {
        // nowy but: najpierw tasowanie, odkrycie pierwszej karty i spalenie
        const s = r.shoe;
        setMsg(`<b>Nowy but #${s.id}</b><span>Pierwsza karta ${nice(s.first)} – spalono ${s.burned} ${plural(s.burned, 'kartę', 'karty', 'kart')}</span>`, 'show');
        if (r.prev) { prev = r.prev; drawPrev(); }
        shoe = { ...s, left: s.left + rd.player.length + rd.banker.length, hands: 0, road: [] };
        drawShoe(); drawRoad();
        t = 2200;
      } else setMsg('');
      later(t, () => setMsg(''));
      const STEP = C?.fast() ? 330 : 520;
      const order = [['p', 0], ['b', 0], ['p', 1], ['b', 1]];
      if (rd.player[2]) order.push(['p', 2]);
      if (rd.banker[2]) order.push(['b', 2]);
      order.forEach(([who, i], n) => {
        const at = t + n * STEP + (n >= 4 ? 450 : 0) + (n === 5 ? 250 : 0);
        later(at, () => {
          const h = who === 'p' ? ph : bh, cards = who === 'p' ? rd.player : rd.banker;
          $('.bc-cards', h).insertAdjacentHTML('beforeend', cardHtml(cards[i], 'deal' + (i === 2 ? ' third' : '')));
          C?.run(h);
          Sound.play('card');
          if (n >= 2) {
            const shown = (who === 'p' ? rd.player : rd.banker).slice(0, i + 1);
            $('.bc-score', h).textContent = total(shown);
            if (n === 2) $('.bc-score', bh).textContent = total(rd.banker.slice(0, 1));
          } else $('.bc-score', h).textContent = total(cards.slice(0, 1));
          if (shoe) { shoe.left -= 1; drawShoe(); }
        });
      });
      const end = t + order.length * STEP + (order.length > 4 ? 700 : 300) + 250;
      later(end, () => {
        dealing = false; dealBtn.disabled = false;
        $('.bc-score', ph).textContent = rd.pt; $('.bc-score', bh).textContent = rd.bt;
        ph.classList.add(rd.winner === 'P' ? 'win' : rd.winner === 'T' ? 'tie' : 'lose');
        bh.classList.add(rd.winner === 'B' ? 'win' : rd.winner === 'T' ? 'tie' : 'lose');
        // wynik na kartach: zwycięska strona – naturalna 8/9 złotem, zwykła wygrana zielenią; przegrana przygaszona
        if (C && rd.winner !== 'T') {
          const [w, l] = rd.winner === 'P' ? [ph, bh] : [bh, ph];
          C.mark($$('.pcard', w), rd.natural && Math.max(rd.pt, rd.bt) === (rd.winner === 'P' ? rd.pt : rd.bt) ? 'bj' : 'win');
          C.mark($$('.pcard', l), 'lose');
        }
        const extra = [rd.natural ? `naturalna ${Math.max(rd.pt, rd.bt)}` : '', rd.ppair ? 'para Gracza' : '', rd.bpair ? 'para Bankiera' : ''].filter(Boolean).join(' · ');
        setMsg(`<b>${WIN_TXT[rd.winner]}</b><span>${rd.pt} : ${rd.bt}${extra ? ' · ' + extra : ''}</span>`, 'show ' + rd.winner.toLowerCase());
        Object.entries(rd.wins).forEach(([k, v]) => { if (v > 0) $(`.bc-spot[data-k="${k}"]`, spots)?.classList.add('won'); });
        apply({ shoe: r.shoe });
        setUser(r.user);
        const lines = Object.entries(rd.wins).map(([k, v]) => {
          const b = bets.get(k) ?? Math.round(payload[k] * 100);
          const back = v > 0 && v === b;
          return `<div class="bd-row ${v > b ? 'pos' : ''}">${v > b ? '✓' : back ? '↺' : '✗'} ${SPOTS[k].name}: ${fmt(b)}${v > 0 ? ` → <b>${fmt(v)}</b>` : ''} <span class="dim">(${back ? 'zwrot' : SPOTS[k].odds})</span></div>`;
        });
        const kind = r.payout > r.bet ? 'win' : r.payout === r.bet ? 'push' : 'lose';
        resultPop($('#bc-stage'), { mult: r.payout / r.bet, payout: r.payout, kind, lines: lines.length > 1 || kind !== 'lose' ? lines : null });
      });
    };
  });
})();
