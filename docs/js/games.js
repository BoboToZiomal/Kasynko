/* Diabełskie Kasyno – widoki gier: crash, ruletka, blackjack, automat, kości. Wyniki zawsze losuje baza danych. */
'use strict';

const Games = (() => {
  const { I, api, toast, coin, fmt, amt, esc, $, $$, route, onLeave, setUser, showBalance, requireLogin, state } = App;

  // ───────────────────────── wspólne elementy ─────────────────────────
  const store = {
    get(k, d) { try { const v = localStorage.getItem('dk.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('dk.' + k, JSON.stringify(v)); } catch { /* brak dostępu */ } },
  };

  // ───────────────────────── wspólna stawka ─────────────────────────
  // Ostatnia stawka gracza jest JEDNA dla wszystkich gier (dawniej każda gra pamiętała swoją pod dk.bet.<gra>,
  // wspólnym dla wszystkich kont w przeglądarce i bez sprawdzania limitów – stąd np. 10 000 ŻK w Wiertłach).
  // Klucz zależy od konta, a każda gra przy wejściu przycina ją do swoich limitów i salda.
  // Nowy gracz / brak zapisanej stawki → minimum gry. Zapis tylko po zmianie przez gracza.
  const stake = {
    key: () => 'stake.' + (state.user?.id ?? 'gosc'),
    get() { const v = Number(store.get(stake.key(), null)); return v > 0 && Number.isFinite(v) ? v : null; },
    set(v) { v = Number(v); if (v > 0 && Number.isFinite(v)) store.set(stake.key(), Math.round(v * 100) / 100); },
    /** Górna granica: limit gry, a u zalogowanego gracza także jego saldo (+ żetony specjalne tej gry), w ŻK. */
    cap(game) {
      const { maxBet } = limitsFor(game);
      const u = App.betUser();
      return u ? Math.min(maxBet, Math.floor(u.balance + (u.tokens?.[game] || 0)) / 100) : maxBet;
    },
    /** Stawka na wejście do gry (ŻK). */
    initial(game) {
      const { minBet } = limitsFor(game), v = stake.get();
      if (v === null) return minBet;
      return Math.max(minBet, Math.min(stake.cap(game), Math.round(v * 100) / 100));
    },
    /** Żeton (grosze) na wejście do gier z żetonami: największy nie większy niż stawka, inaczej najmniejszy. */
    chip(game) {
      const c = Math.round(stake.initial(game) * 100);
      return CHIPS.reduce((best, x) => (x.v <= c ? x.v : best), CHIPS[0].v);
    },
  };

  /** Stawka w polu: całe złotówki bez groszy, reszta zawsze z dwoma miejscami (0.50, nie 0.5). */
  const stakeTxt = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(2));

  /** Pole stawki; game – klucz gry (limity i wspólna ostatnia stawka). */
  function betField(id, game) {
    const value = stakeTxt(stake.initial(game));
    return `<div class="field" style="margin:0">
      <label for="${id}">Kwota zakładu</label>
      <div class="input-group">
        <div class="input-wrap"><input class="input" id="${id}" type="number" inputmode="decimal" min="0" step="0.5" value="${value}" aria-describedby="${id}-warn"><span class="suffix">${coin()}</span></div>
        <button class="ig-btn" data-x="half" type="button">½</button>
        <button class="ig-btn" data-x="double" type="button">2×</button>
      </div>
      <div class="bet-warn hidden" id="${id}-warn" role="status"></div></div>`;
  }

  /** Przytrzymanie palcem (ok. 0,5 s) na polu wywołuje to samo co prawy przycisk – zdjęcie żetonu. */
  function longPress(board) {
    let timer = 0, fired = 0, sx = 0, sy = 0, target = null;
    const cancel = () => { clearTimeout(timer); timer = 0; };
    board.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      target = e.target.closest('[data-k]');
      if (!target) return;
      sx = e.clientX; sy = e.clientY;
      timer = setTimeout(() => {
        timer = 0; fired = Date.now();
        if (navigator.vibrate) navigator.vibrate(30);
        target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      }, 500);
    });
    board.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => board.addEventListener(ev, cancel));
    // po przytrzymaniu nie stawiamy żetonu, a systemowe menu (Android) nie dubluje zdjęcia
    board.addEventListener('click', (e) => { if (Date.now() - fired < 700) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    board.addEventListener('contextmenu', (e) => { if (e.isTrusted && Date.now() - fired < 700) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  }

  function wireBet(root, id, key) {
    const input = $('#' + id, root), field = input.closest('.field'), note = $('#' + id + '-warn', root);
    /** Ostrzeżenie: stawka powyżej 25% salda – podświetlone pole i „To X% Twojego salda”. */
    const warn = () => {
      if (!input.isConnected) return;
      const v = Number(input.value) || 0, bal = App.betUser()?.balance || 0;
      const pct = bal > 0 ? (v * 100 * 100) / bal : 0;
      const on = !!state.user && v > 0 && pct > 25;
      field.classList.toggle('bet-high', on);
      if (note) { note.classList.toggle('hidden', !on); note.textContent = on ? `To ${pct >= 1000 ? 'ponad 1000' : Math.round(pct)}% Twojego salda` : ''; }
    };
    const readBet = () => Math.round((Number(input.value) || 0) * 100);
    const target = { 'sx-bet': 'sx-buy', 'mb-bet': 'mb-betbtn', 'd-bet': 'd-roll',
      'sl-bet': 'sl-spin', 'nv-bet': 'nv-spin', 'zl-bet': 'zl-spin', 'kz-bet': 'kz-spin' }[id];
    const button = target && $('#' + target, root);
    const showBet = () => {
      if (button) button.dataset.cost = readBet() > 0 ? fmt(readBet()) + ' ŻK' : '–';
    };
    showBet();
    const upd = () => { stake.set(Number(input.value) || 0); warn(); showBet(); };
    $$('.ig-btn', input.closest('.input-group')).forEach((b) => (b.onclick = () => {
      let v = Number(input.value) || 0;
      v = b.dataset.x === 'half' ? v / 2 : v * 2;
      const { minBet } = limitsFor(key);
      v = Math.max(minBet, Math.min(stake.cap(key), Math.round(v * 100) / 100));
      input.value = stakeTxt(v);
      upd();
    }));
    input.oninput = upd;
    warn();
    // saldo zmienia się po każdej rundzie – ostrzeżenie liczymy na nowo
    document.addEventListener('dk:user', warn);
    onLeave(() => document.removeEventListener('dk:user', warn));
    return readBet;
  }

  /** Limity stawki w danej grze (ustawione przez admina albo globalne). Prestiż podnosi maksymalną stawkę gracza. */
  function limitsFor(game) {
    const gl = state.config.gameLimits || {};
    const l = gl[game] ?? (game === 'race' ? gl.live_roulette : undefined);   // wyścig bez własnych limitów → jak Ruletka Live (tak samo liczy baza)
    const pz = Number(state.user?.prestigeBetMult ?? 1) || 1;
    return { minBet: Number(l?.minBet ?? state.config.minBet), maxBet: Math.round(Number(l?.maxBet ?? state.config.maxBet) * pz * 100) / 100 };
  }
  function gameFooter(name, game, note = '') {
    const { minBet, maxBet } = limitsFor(game);
    return `<div class="game-footer"><span class="gf-title">${esc(name)}</span><span>Diabełskie Originals</span>
      <span class="right">Limity${note}: ${fmt(minBet * 100)} – ${fmt(maxBet * 100)} ŻK</span></div>`;
  }

  let popTimer;
  /**
   * Okienko wyniku rundy + wspólne efekty wygranej (js/fx): monety i iskry rosnące z mnożnikiem, od 15× ekran
   * wielkiej wygranej, potem żetony lecą do salda. Wypłata ≤ stawki to zwrot, nie wygrana – bez świętowania.
   * bet – stawka/koszt (domyślnie payout / mult); fx: false – gra ma własną oprawę wygranej (Drezdenko).
   */
  function resultPop(host, { mult, payout, kind, lines = null, note = '', silent = false, bet = null, fx = true }) {
    const stake = bet ?? (mult > 0 ? payout / mult : 0);
    if (kind === 'win' && !(payout > stake + 1e-6)) kind = 'push';
    const fxOn = fx && kind === 'win' && typeof FX !== 'undefined' && FX.enabled();
    clearPop(host);
    const el = document.createElement('div');
    el.className = `result-pop ${kind}`;
    const label = kind === 'lose' ? 'Przegrana' : `${mult.toFixed(2).replace('.', ',')}×`;
    el.innerHTML = `<div class="mult">${label}</div>${note ? `<div class="note">${note}</div>` : ''}
      ${payout > 0 ? `<div class="won">${coin()}${fmt(payout)}</div>` : ''}
      ${lines && lines.length ? `<div class="lines">${lines.join('')}</div>` : ''}`;
    host.append(el);
    clearTimeout(popTimer);
    // od progu wielkiej wygranej dźwięk gra ekran efektów (fanfara progów) – bez podwójnej fanfary
    if (!silent && !(fxOn && payout >= stake * FX.BIG)) Sound.play(kind === 'lose' ? 'lose' : kind === 'push' ? 'push' : mult >= 10 ? 'bigwin' : 'win');
    // Promise: koniec efektu wygranej (przy wielkiej wygranej – po ekranie progów); gry mogą na niego poczekać
    const done = fxOn ? FX.win({ payout, bet: stake, el: host }).then(() => { FX.toBalance({ from: host, payout, bet: stake }); }) : Promise.resolve();
    popTimer = setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, lines && lines.length ? 4500 : 2800);
    return done.catch(() => {});
  }
  const clearPop = (host) => $$('.result-pop', host).forEach((e) => e.remove());

  function pushRecent(host, text, won, cls = '', animated = false) {
    const box = $('.recent-results', host);
    if (!box) return;
    const s = document.createElement('span');
    const gs = animated && typeof Roulette3D !== 'undefined' && Roulette3D.ready;   // ruletka 3D: wsuwanie przez GSAP
    s.className = (won ? 'w' : '') + (gs ? '' : ' new') + (cls ? ' ' + cls : '');
    s.textContent = text;
    // najnowszy wynik po prawej, starsze przesuwają się w lewo
    const old = gs ? [...box.children] : [], before = old.map((e) => e.getBoundingClientRect().left);
    box.append(s);
    while (box.children.length > 12) box.firstElementChild.remove();
    if (gs) {
      const keep = old.filter((e) => e.isConnected);
      Roulette3D.slideHistory([...keep, s], before.slice(old.length - keep.length), s);
    }
  }

  // ───────────────────────── RULETKA ─────────────────────────
  const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
  const CHIPS = [
    { v: 50, c: '#7a8ba0' }, { v: 100, c: '#1475e1' }, { v: 500, c: '#e3264f' },
    { v: 1000, c: '#13a05a' }, { v: 2500, c: '#8c3cf0' }, { v: 10000, c: '#1b1b22' },
    { v: 50000, c: '#f07a12' }, { v: 100000, c: '#c99a10' },
  ];
  const INSIDE = new Set(['split', 'street', 'trio', 'corner', 'basket', 'line']);
  const BET_NAMES = { split: 'Split 17:1', street: 'Street 11:1', trio: 'Trio 11:1', corner: 'Corner 8:1', basket: 'Pierwsza czwórka 8:1', line: 'Linia 5:1' };
  const chipColor = (cents) => [...CHIPS].reverse().find((c) => cents >= c.v)?.c ?? CHIPS[0].c;
  const shortAmt = (cents) => {
    const v = cents / 100;
    if (v >= 1000) return (v / 1000).toFixed(v % 1000 ? 1 : 0).replace('.', ',') + 'k';
    return String(Math.round(v * 100) / 100).replace('.', ',');
  };

  /**
   * Koło ruletki rysowane na canvasie w każdej klatce.
   * Koło kręci się bez przerwy; kulka toczy się po torze w przeciwną stronę, zwalnia,
   * spada, odbija się od przegródek i ląduje w wylosowanej kieszeni (wynik zna już baza).
   */
  /** Koło ruletki na canvasie. opts.ball3d: kulki nie rysujemy (tylko jej cień) – rysuje ją widok 3D na podstawie ball(). */
  function createWheel(canvas, wrap, opts = {}) {
    const ctx = canvas.getContext('2d');
    const TAU = Math.PI * 2;
    const SEG = TAU / 37;
    const OMEGA = 0.55;                 // prędkość koła [rad/s], zgodnie z ruchem wskazówek zegara
    const R_TRACK = 0.865, R_REST = 0.625, R_BALL = 0.037;
    const SPIN_MS = 7200, TURNS = 6;
    const off = (s) => { const c = document.createElement('canvas'); c.width = c.height = s; return c; };
    const mod = (a, m) => ((a % m) + m) % m;
    const bounce = (p) => {
      const n = 7.5625, d = 2.75;
      if (p < 1 / d) return n * p * p;
      if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
      if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
      return n * (p -= 2.625 / d) * p + 0.984375;
    };

    let size = 0, R = 0, stat = null, rotor = null, glare = null;
    let theta = Math.random() * TAU;    // kąt koła
    let rest = null;                    // indeks kieszeni, w której leży kulka
    let spin = null;                    // trwający rzut kulki
    let last = performance.now(), raf = 0, alive = true, paused = false;

    function render() {
      const width = opts.mirror ? Math.min(wrap.clientWidth, wrap.clientHeight) : wrap.clientWidth;
      const css = (width || 300) * (opts.res || 1);     // res > 1: ostrzejszy obraz przy najeździe kamery
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      size = Math.min(2048, Math.round(css * dpr));
      R = size / 2;
      canvas.width = canvas.height = size;

      // część nieruchoma: drewniana obudowa, tor kulki, rombowe odbijacze
      stat = off(size);
      let c = stat.getContext('2d');
      c.translate(R, R);
      let g = c.createRadialGradient(0, 0, R * 0.9, 0, 0, R);
      g.addColorStop(0, '#5a3418'); g.addColorStop(0.5, '#8a5428'); g.addColorStop(1, '#2a160a');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fill();
      g = c.createRadialGradient(0, 0, R * 0.79, 0, 0, R * 0.93);
      g.addColorStop(0, '#1c120b'); g.addColorStop(0.55, '#4b2f1b'); g.addColorStop(1, '#20130a');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R * 0.93, 0, TAU); c.fill();
      c.strokeStyle = '#d6b05a'; c.lineWidth = R * 0.014; c.beginPath(); c.arc(0, 0, R * 0.93, 0, TAU); c.stroke();
      for (let k = 0; k < 8; k++) {
        c.save(); c.rotate((k * TAU) / 8 + TAU / 16);
        c.translate(0, -R * 0.83);
        c.fillStyle = '#e8c56a';
        c.beginPath(); c.moveTo(0, -R * 0.035); c.lineTo(R * 0.018, 0); c.lineTo(0, R * 0.035); c.lineTo(-R * 0.018, 0); c.closePath(); c.fill();
        c.restore();
      }

      // część obrotowa: pola z numerami, kieszenie, przegródki, stożek i krzyżak
      rotor = off(size);
      c = rotor.getContext('2d');
      c.translate(R, R);
      c.fillStyle = '#d6b05a'; c.beginPath(); c.arc(0, 0, R * 0.8, 0, TAU); c.fill();
      WHEEL.forEach((n, i) => {
        const a0 = -Math.PI / 2 + i * SEG - SEG / 2, a1 = a0 + SEG;
        const col = n === 0 ? 'green' : App.colorOf(n);
        const band = { green: '#16a35c', red: '#d81f45', black: '#1d242b' }[col];
        const pocket = { green: '#0c7a43', red: '#a3122f', black: '#11161b' }[col];
        c.fillStyle = band;
        c.beginPath(); c.arc(0, 0, R * 0.79, a0, a1); c.arc(0, 0, R * 0.69, a1, a0, true); c.closePath(); c.fill();
        c.fillStyle = pocket;
        c.beginPath(); c.arc(0, 0, R * 0.69, a0, a1); c.arc(0, 0, R * 0.56, a1, a0, true); c.closePath(); c.fill();
        c.save();
        c.rotate(a0 + SEG / 2 + Math.PI / 2);
        c.fillStyle = '#fff';
        c.font = `700 ${Math.round(R * 0.066)}px Rubik, Arial, sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(String(n), 0, -R * 0.742);
        c.restore();
      });
      c.strokeStyle = '#e2bf68';
      for (let i = 0; i < 37; i++) {
        const a = -Math.PI / 2 + i * SEG - SEG / 2;
        const cs = Math.cos(a), sn = Math.sin(a);
        c.lineWidth = R * 0.006;
        c.beginPath(); c.moveTo(cs * R * 0.69, sn * R * 0.69); c.lineTo(cs * R * 0.79, sn * R * 0.79); c.stroke();
        c.lineWidth = R * 0.013;
        c.beginPath(); c.moveTo(cs * R * 0.56, sn * R * 0.56); c.lineTo(cs * R * 0.69, sn * R * 0.69); c.stroke();
      }
      c.lineWidth = R * 0.01; c.beginPath(); c.arc(0, 0, R * 0.69, 0, TAU); c.stroke();
      c.lineWidth = R * 0.016; c.beginPath(); c.arc(0, 0, R * 0.56, 0, TAU); c.stroke();
      g = c.createRadialGradient(-R * 0.15, -R * 0.2, R * 0.05, 0, 0, R * 0.56);
      g.addColorStop(0, '#c48a4e'); g.addColorStop(0.6, '#7a4622'); g.addColorStop(1, '#3d2210');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R * 0.552, 0, TAU); c.fill();
      for (let k = 0; k < 4; k++) {
        c.save(); c.rotate((k * TAU) / 4);
        c.strokeStyle = '#e8c56a'; c.lineWidth = R * 0.032; c.lineCap = 'round';
        c.beginPath(); c.moveTo(0, -R * 0.1); c.lineTo(0, -R * 0.36); c.stroke();
        c.fillStyle = '#f3d98a'; c.beginPath(); c.arc(0, -R * 0.38, R * 0.04, 0, TAU); c.fill();
        c.restore();
      }
      g = c.createRadialGradient(-R * 0.03, -R * 0.03, R * 0.01, 0, 0, R * 0.11);
      g.addColorStop(0, '#fff3c4'); g.addColorStop(1, '#b8862e');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R * 0.11, 0, TAU); c.fill();

      // odblask i cień krawędzi
      glare = off(size);
      c = glare.getContext('2d');
      c.translate(R, R);
      g = c.createRadialGradient(-R * 0.4, -R * 0.5, 0, -R * 0.4, -R * 0.5, R * 1.1);
      g.addColorStop(0, 'rgba(255,255,255,.14)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fill();
      g = c.createRadialGradient(0, 0, R * 0.88, 0, 0, R);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.45)');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fill();
    }

    /** Położenie kulki względem koła: phi (kąt względem koła) i r (promień jako ułamek R). */
    function ballState(now) {
      if (spin) {
        const u = (now - spin.t0) / spin.T;
        if (u >= 1) {
          rest = spin.pocket;
          Sound.play('ballDrop');
          const done = spin.resolve;
          spin = null;
          done();
        } else {
          let phi = spin.phi0 + spin.D * (1 - Math.pow(1 - u, 3));
          let r;
          const UP = 0.07, DROP = 0.6;
          if (u < UP) {
            const p = u / UP;
            r = spin.r0 + (R_TRACK - spin.r0) * (1 - (1 - p) * (1 - p));
          } else if (u < DROP) {
            r = R_TRACK + Math.sin(u * 40) * 0.004;          // drobne drgania na torze
          } else {
            const p = (u - DROP) / (1 - DROP);
            r = R_TRACK - (R_TRACK - R_REST) * bounce(p);
            phi += SEG * 0.7 * Math.sin(p * Math.PI * 7) * (1 - p) * (1 - p); // odbicia od przegródek
            const pk = Math.floor(mod(phi, TAU) / SEG + 0.5);
            if (pk !== spin.lastPk) { spin.lastPk = pk; Sound.play('fret', 1 - p * 0.7); }   // kulka przeskakuje przegródki
          }
          return { phi, r };
        }
      }
      return rest === null ? null : { phi: rest * SEG, r: R_REST };
    }

    function drawBall(b) {
      if (!b) return;
      const a = theta + b.phi;
      const x = R + Math.sin(a) * b.r * R;
      const y = R - Math.cos(a) * b.r * R;
      const br = R * R_BALL;
      ctx.fillStyle = 'rgba(0,0,0,.4)';
      ctx.beginPath(); ctx.arc(x + br * 0.35, y + br * 0.5, br * 1.05, 0, TAU); ctx.fill();
      if (opts.ball3d) return;
      const g = ctx.createRadialGradient(x - br * 0.35, y - br * 0.4, br * 0.1, x, y, br);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.6, '#dfe5ee'); g.addColorStop(1, '#8e9aab');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, br, 0, TAU); ctx.fill();
    }

    function paint(b) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(stat, 0, 0);
      ctx.save(); ctx.translate(R, R); ctx.rotate(theta); ctx.drawImage(rotor, -R, -R); ctx.restore();
      drawBall(b);
      ctx.drawImage(glare, 0, 0);
    }

    // Podczas utraty WebGL to koło tylko rysuje położenia z tej samej symulacji 3D.
    // Patrzymy z góry: zero jest na dole, a kąt wirnika rośnie w lewo.
    if (opts.mirror) {
      render();
      return {
        resize: render,
        draw(angle, { x, z }) {
          theta = Math.PI - angle;
          paint({ phi: angle - Math.atan2(x, z), r: Math.hypot(x, z) });
        },
        destroy() {
          for (const c of [canvas, stat, rotor, glare]) c.width = c.height = 0;
          canvas.remove();
        },
      };
    }

    function frame(now) {
      if (!alive) return;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      theta = (theta + OMEGA * dt) % TAU;
      if (paused) { if (spin) ballState(now); raf = requestAnimationFrame(frame); return; }
      paint(ballState(now));
      raf = requestAnimationFrame(frame);
    }

    const ro = new ResizeObserver(() => { if (Math.min(2048, Math.round((wrap.clientWidth || 300) * (opts.res || 1) * Math.min(window.devicePixelRatio || 1, 2))) !== size) render(); });
    ro.observe(wrap);
    render();
    raf = requestAnimationFrame(frame);

    return {
      /** Położenie kulki w układzie koła (−1…1 względem promienia, y w dół) albo null. */
      ball(now = performance.now()) {
        const b = spin || rest !== null ? ballState(now) : null;
        if (!b) return null;
        const a = theta + b.phi;
        return { x: Math.sin(a) * b.r, y: -Math.cos(a) * b.r, r: b.r, size: R_BALL };
      },
      /** Kąt obrotu wirnika (rad, zgodnie z ruchem wskazówek zegara) i stan kulki względem wirnika. */
      angle() { return theta; },
      /** Postęp rzutu 0…1 (null, gdy kulka nie leci). */
      progress(now = performance.now()) { return spin ? Math.min(1, (now - spin.t0) / spin.T) : null; },
      /** Wstrzymuje rysowanie (np. gdy koło jest schowane); koło i kulka „kręcą się” dalej w tle. */
      pause(v) { paused = !!v; },
      /** Kładzie kulkę od razu w kieszeni z danym numerem. */
      setRest(number) { if (!spin) rest = WHEEL.indexOf(number); },
      /** Rzuca kulkę; obietnica spełnia się, gdy kulka wyląduje w kieszeni z numerem `number`. */
      spin(number, ms = SPIN_MS) {
        return new Promise((resolve) => {
          const now = performance.now();
          const cur = ballState(now);
          const phi0 = cur ? cur.phi : Math.random() * TAU;
          const r0 = cur ? cur.r : R_TRACK;
          const pocket = WHEEL.indexOf(number);
          const turns = Math.max(2, Math.round(TURNS * Math.min(1, ms / SPIN_MS)));
          spin = { t0: now, T: ms, phi0, r0, D: mod(pocket * SEG - phi0, TAU) - TAU * turns, pocket, resolve, lastPk: null };
          Sound.play('roll', ms);
        });
      },
      destroy() {
        alive = false;
        cancelAnimationFrame(raf);
        ro.disconnect();
        if (spin) { const done = spin.resolve; spin = null; done(); }
      },
    };
  }

  /** Czy zakład (klucz "typ:wartość") obejmuje numer n. */
  function covers(key, n) {
    const [type, val] = key.split(':');
    if (type === 'straight') return n === +val;
    if (INSIDE.has(type)) return val.split('-').map(Number).includes(n);
    const v = val === '' ? null : +val;
    const red = App.colorOf(n) === 'red';
    switch (type) {
      case 'red': return n !== 0 && red;
      case 'black': return n !== 0 && !red;
      case 'odd': return n !== 0 && n % 2 === 1;
      case 'even': return n !== 0 && n % 2 === 0;
      case 'low': return n >= 1 && n <= 18;
      case 'high': return n >= 19;
      case 'dozen': return n !== 0 && Math.ceil(n / 12) === v;
      case 'column': return n !== 0 && ((n - 1) % 3) + 1 === v;
      default: return false;
    }
  }

  // Rozpisanie zakładów: nazwa, kurs, wypłata – do historii i okienka po spinie.
  const OUT_NAMES = { red: 'Czerwone', black: 'Czarne', odd: 'Nieparzyste', even: 'Parzyste', low: '1–18', high: '19–36' };
  const INSIDE_NAMES = { split: 'Split', street: 'Street', trio: 'Trio', corner: 'Corner', basket: 'Pierwsza czwórka', line: 'Linia' };
  function betKey(b) {
    if (b.type === 'straight') return `straight:${b.value}`;
    if (INSIDE.has(b.type)) return `${b.type}:${[...(b.numbers || [])].sort((x, y) => x - y).join('-')}`;
    return `${b.type}:${b.value ?? ''}`;
  }
  function betLabel(b) {
    if (b.type === 'straight') return `Numer ${b.value}`;
    if (INSIDE.has(b.type)) {
      const n = [...(b.numbers || [])].sort((x, y) => x - y);
      return b.type === 'line' ? `Linia ${n[0]}–${n[n.length - 1]}` : `${INSIDE_NAMES[b.type]} ${n.join('/')}`;
    }
    if (b.type === 'dozen') return `Tuzin ${['1–12', '13–24', '25–36'][b.value - 1]}`;
    if (b.type === 'column') return `Kolumna ${b.value} (${b.value}, ${b.value + 3}, ${b.value + 6}…)`;
    return OUT_NAMES[b.type] ?? b.type;
  }
  /** Łączny zwrot ze stawką (np. split = 18) i kurs (np. „17:1”). */
  function betReturn(b) {
    const count = b.type === 'straight' ? 1 : INSIDE.has(b.type) ? (b.numbers || []).length : 0;
    const ret = count ? 36 / count : b.type === 'dozen' || b.type === 'column' ? 3 : 2;
    return { ret, odds: `${ret - 1}:1` };
  }
  /**
   * Koło 3D (ten sam model i fizyka kulki co w Ruletce Live) dla ruletki solo.
   * Ma to samo API co koło 2D (setRest, spin, destroy); bez WebGL zwraca null i gra zostaje przy kole 2D.
   */
  function createWheel3D(stage) {
    if (typeof Wheel3D === 'undefined') return null;
    const box = document.createElement('div');
    box.className = 'r3-view';
    box.innerHTML = '<canvas></canvas><div class="w3-reveal"></div>';
    const cv = box.querySelector('canvas'), reveal = box.querySelector('.w3-reveal');
    const gl3 = Wheel3D.createRenderer(cv);
    if (!gl3) return null;
    stage.prepend(box);
    const ball = Wheel3D.createBall();
    const MS = 7200;
    const IDLE = { tilt: 46, zoom: 0.96 }, BASE = { tilt: 52, yaw: -14, zoom: 1 };
    const cam = { tilt: IDLE.tilt, yaw: BASE.yaw, zoom: IDLE.zoom, fx: 0, fy: 0 };
    let W = 0, H = 0, dpr = 1, raf = 0, last = 0, alive = true, visible = true, on = false, landed = false, orbit = 0, backTimer = 0;
    const size = () => {
      const w = box.clientWidth || 600, h = Math.max(box.clientHeight, 200);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (w === W && h === H) return;
      W = w; H = h;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      cv.style.width = `${W}px`; cv.style.height = `${H}px`;
    };
    const draw = (b) => {
      const Rr = Math.round(Math.max(200, Math.min(W * 0.78, H * 1.12, 480))) / 2;
      gl3.draw({ W, H, dpr, yaw: (cam.yaw * Math.PI) / 180, tilt: (cam.tilt * Math.PI) / 180, S: Rr * cam.zoom, oy: H * 0.22, wy: H * 0.52,
        fx: cam.fx, fy: cam.fy, theta: ball.angle(), ball: b });
    };
    const frame = (now) => {
      raf = 0;
      if (!alive || !visible || document.hidden) return;
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      const b = ball.ball(now), p = on ? ball.progress(now) || 0 : 0;
      const Dd = Math.max(200, Math.min(W * 0.78, H * 1.12, 480));
      // spokojny widok całego koła; w czasie kręcenia kamera krąży, a gdy kulka schodzi z toru – najeżdża na nią
      const w = on ? (landed ? 1 : ball.focus(now)) : 0;
      if (on) orbit += dt * 3.5;
      const target = {
        tilt: on ? BASE.tilt + w * 6 : IDLE.tilt, yaw: BASE.yaw + orbit,
        zoom: on ? BASE.zoom + p * 0.08 + w * 0.85 * Math.min(1, Dd / 420) : IDLE.zoom,
        fx: b ? b.x * w : 0, fy: b ? b.y * w : 0,
      };
      const k = 1 - Math.exp(-dt * (on ? 5 : 2.2));
      for (const key of Object.keys(target)) cam[key] += (target[key] - cam[key]) * k;
      draw(b);
      raf = requestAnimationFrame(frame);
    };
    const run = () => { if (!raf && alive && visible && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
    const ro = new ResizeObserver(() => { size(); if (!raf && alive) draw(ball.ball()); });
    ro.observe(box);
    const io = new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; run(); });
    io.observe(box);
    document.addEventListener('visibilitychange', run);
    size(); run();
    ball.prepare(MS / 1000);   // rzut liczony w tle, zanim gracz zakręci
    return {
      setRest(n) { ball.setRest(n); },
      spin(n) {
        clearTimeout(backTimer);
        on = true; landed = false;
        reveal.className = 'w3-reveal'; reveal.innerHTML = '';
        return ball.spin(n, MS).then(() => {
          if (!alive) return;
          landed = true;
          const col = n === 0 ? 'green' : App.colorOf(n);
          const lbl = n === 0 ? 'Zero' : [col === 'red' ? 'Czerwone' : 'Czarne', n % 2 ? 'Nieparzyste' : 'Parzyste', n <= 18 ? '1–18' : '19–36'].join(' · ');
          reveal.innerHTML = `<div class="w3-num ${col}"><b>${n}</b></div><div class="w3-lbl">${lbl}</div>`;
          reveal.className = 'w3-reveal on';
          backTimer = setTimeout(() => { on = false; landed = false; }, 2600);   // po chwili kamera wraca do całego koła
          ball.prepare(MS / 1000);
        });
      },
      destroy() {
        alive = false; clearTimeout(backTimer); cancelAnimationFrame(raf);
        ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', run); ball.destroy();
        const gl = cv.getContext('webgl') || cv.getContext('experimental-webgl');
        if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
      },
    };
  }

  /**
   * Koło ruletki three.js (js/roulette3d/) – ładowane w tle. To samo API co pozostałe koła (setRest, spin, destroy).
   * Bez WebGL2 zwraca null; gdy moduł się nie załaduje, w jego miejsce wchodzi fallback() (stare koło 3D albo 2D).
   */
  function createWheelThree(stage, fallback, ui = {}) {
    if (typeof Roulette3D === 'undefined' || !Roulette3D.supported()) return null;
    const box = document.createElement('div');
    box.className = 'r3-view r3-three';
    box.innerHTML = '<div class="w3-reveal"></div>';
    const reveal = box.querySelector('.w3-reveal');
    stage.prepend(box);
    let impl = null, old = null, dead = false, rest = null, ui3 = null;
    // „Szybkie animacje” z profilu (silnik efektów): krótsze losowanie, wynik ten sam
    const fast = typeof FX !== 'undefined' && FX.turbo();
    const ready = Roulette3D.mount(box, {
      label: 'Koło ruletki', createWheel2D: createWheel, isClosed: () => dead,
      ...(fast ? { spinMs: 2600 } : {}),
    })
      .then((r) => {
        if (dead) { r?.dispose(); return null; }
        impl = r;
        if (rest !== null) r.setRest(rest);
        // animacje UI (przycisk, znaczek wyniku, puls pola) na osi czasu losowania – GSAP
        ui3 = Roulette3D.attachUi(r, { button: ui.button, board: ui.board, reveal });
        return r;
      })
      .catch((e) => {
        impl?.dispose(); impl = null;
        console.warn('Ruletka 3D: zostaje dotychczasowe koło', e);
        box.remove();
        if (dead) return null;
        old = fallback();
        if (rest !== null) old.setRest(rest);
        return null;
      });
    return {
      setRest(n) { rest = n; if (impl) impl.setRest(n); else if (old) old.setRest(n); },
      /** Klik „Zakręć”: START od razu, zanim serwer odpowie (przycisk, wygaszenie poprzedniego wyniku). */
      begin() { impl?.begin(); },
      /** Serwer odrzucił losowanie: wracają animacje spoczynku. */
      cancel() { impl?.cancel(); },
      /** Czy UI animuje GSAP (koło three.js działa) – np. historia wyników. */
      get animated() { return !!impl; },
      async spin(n) {
        const r = await ready;
        if (dead) return;
        if (!r) return old ? old.spin(n) : undefined;
        try { await r.spin(n); } catch (e) { console.warn('Ruletka 3D:', e); r.cancel(); r.setRest(n); if (!ui3.shown(n)) ui3.showResult(n); }
      },
      destroy() { dead = true; impl?.dispose(); old?.destroy(); },
    };
  }

  function rouletteBreakdown(number, bets) {
    return (bets || []).map((b) => {
      const { ret, odds } = betReturn(b);
      const won = covers(betKey(b), number);
      return { label: betLabel(b), amount: b.amount, ret, odds, won, payout: won ? b.amount * ret : 0 };
    }).sort((x, y) => y.payout - x.payout);
  }
  const plBets = (n) => (n === 1 ? 'zakład' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'zakłady' : 'zakładów');
  const bdRow = (r) => `<div class="bd-row ${r.won ? 'pos' : ''}">${r.won ? '✓' : '✗'} ${esc(r.label)}: ${fmt(r.amount)} ${r.won ? `× ${r.ret} = <b>${fmt(r.payout)}</b>` : ''} <span class="dim">(${r.odds})</span></div>`;
  /** HTML do historii: wygrane zakłady + rozwijana lista wszystkich. */
  function rouletteDetails(details) {
    const rows = rouletteBreakdown(details.number, details.bets);
    if (!rows.length) return '';
    const wins = rows.filter((r) => r.won);
    const lost = rows.filter((r) => !r.won);
    const lostSum = lost.reduce((a, r) => a + r.amount, 0);
    return `<div class="bd">${wins.map(bdRow).join('')}
      ${lost.length ? `<div class="bd-row dim">✗ ${lost.length} ${plBets(lost.length)} przegrane (${fmt(lostSum)})</div>` : ''}
      ${rows.length > 1 ? `<details><summary>Wszystkie zakłady (${rows.length})</summary>${rows.map(bdRow).join('')}</details>` : ''}</div>`;
  }

  /**
   * Plansza ruletki. Każde pole ma dwie pozycje w siatce: --ha (plansza pozioma, komputer)
   * i --va (plansza pionowa na wąskim ekranie telefonu: zero na górze, numery w 3 kolumnach,
   * tuziny i zakłady zewnętrzne z boku). Którą użyć, wybiera CSS – obrót telefonu nie wymaga przebudowy.
   */
  function boardHtml() {
    const cell = (cls, k, ha, va, txt) => `<button type="button" class="rc ${cls}" tabindex="-1" data-k="${k}" style="--ha:${ha};--va:${va}">${txt}</button>`;
    let h = cell('green zero', 'straight:0', '1/1/4/2', '1/3/2/6', '0');
    for (let c = 0; c < 12; c++) {
      for (let r = 0; r < 3; r++) {
        const n = c * 3 + (3 - r);
        h += cell(`${App.colorOf(n)}${c === 4 || c === 8 ? ' dz' : ''}`, `straight:${n}`, `${r + 1}/${c + 2}`, `${c + 2}/${5 - r}`, n);
      }
    }
    [3, 2, 1].forEach((col, r) => { h += cell('outside col-cell', `column:${col}`, `${r + 1}/14`, `14/${2 + col}`, '2:1'); });
    ['1–12', '13–24', '25–36'].forEach((t, i) => {
      h += cell(`outside dozen-cell${i ? ' dz' : ''}`, `dozen:${i + 1}`, `4/${2 + i * 4}/5/${6 + i * 4}`, `${2 + i * 4}/2/${6 + i * 4}/3`, `<span>${t}</span>`);
    });
    const outs = [['low', '1–18'], ['even', 'Parzyste'], ['red', 'Czerwone'], ['black', 'Czarne'], ['odd', 'Nieparzyste'], ['high', '19–36']];
    outs.forEach(([k, t], i) => {
      const cls = k === 'red' ? 'red-bet' : k === 'black' ? 'black-bet' : '';
      h += cell(`outside ${cls}${i === 2 || i === 4 ? ' dz' : ''}`, `${k}:`, `5/${2 + i * 2}/6/${4 + i * 2}`, `${2 + i * 2}/1/${4 + i * 2}/2`, t ? `<span>${t}</span>` : '');
    });
    return h;
  }

  /**
   * Strefy zakładów na kilka pól: krawędź między 2 numerami (split), róg 4 numerów (corner),
   * krawędź rzędu 3 numerów (street), róg między dwoma rzędami = 6 numerów (linia), oraz zakłady z zerem.
   * Pozycje liczone z rzeczywistego układu pól – działa dla planszy poziomej i pionowej.
   */
  function buildHotspots(board) {
    const box = (n) => {
      const el = $(`.rc[data-k="straight:${n}"]`, board);
      const b = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
      b.cx = b.x + b.w / 2; b.cy = b.y + b.h / 2;
      return b;
    };
    const B = [];
    for (let n = 0; n <= 36; n++) B[n] = box(n);
    const vert = B[4].cy - B[1].cy > B[4].cx - B[1].cx;      // pionowa: następny rząd numerów jest niżej, nie obok
    const T = 16; // grubość strefy
    const spots = [];
    const add = (type, nums, cx, cy, w, h) => spots.push({ key: `${type}:${[...nums].sort((a, b) => a - b).join('-')}`, cx, cy, w, h });
    /** Strefa na granicy dwóch sąsiednich pól. */
    const edge = (a, b) => {
      const A = B[a], C = B[b];
      if (Math.abs(A.cx - C.cx) > Math.abs(A.cy - C.cy)) {
        const [l, r] = A.cx < C.cx ? [A, C] : [C, A];
        return { cx: (l.x + l.w + r.x) / 2, cy: A.cy, w: T, h: A.h * 0.5 };
      }
      const [t, u] = A.cy < C.cy ? [A, C] : [C, A];
      return { cx: A.cx, cy: (t.y + t.h + u.y) / 2, w: A.w * 0.5, h: T };
    };
    /** Punkt na zewnętrznej krawędzi rzędu (od strony tuzinów) przy polu n z „pierwszej” kolumny (1, 4, 7…). */
    const outer = (n) => (vert ? { x: B[n].x - 2, y: B[n].cy } : { x: B[n].cx, y: B[n].y + B[n].h + 2 });
    for (let row = 0; row < 12; row++) {
      const f = row * 3 + 1;                                   // 1, 4, 7 … – pole przy tuzinach
      for (let n = f; n < f + 3; n++) {
        if (row < 11) { const e = edge(n, n + 3); add('split', [n, n + 3], e.cx, e.cy, e.w, e.h); }
        if (n < f + 2) {
          const e = edge(n, n + 1); add('split', [n, n + 1], e.cx, e.cy, e.w, e.h);
          if (row < 11) {
            // środek rogu = przecięcie szczelin: między rzędami (n | n+3) i między kolumnami (n | n+1)
            const r1 = edge(n, n + 3), c1 = edge(n, n + 1), across = r1.w === T;
            add('corner', [n, n + 1, n + 3, n + 4], across ? r1.cx : c1.cx, across ? c1.cy : r1.cy, T + 6, T + 6);
          }
        }
      }
      const o = outer(f);
      add('street', [f, f + 1, f + 2], o.x, o.y, vert ? T : B[f].w * 0.6, vert ? B[f].h * 0.6 : T);
      if (row < 11) {
        const g = edge(f, f + 3);                              // szczelina między tym a następnym rzędem
        add('line', [f, f + 1, f + 2, f + 3, f + 4, f + 5], vert ? o.x : g.cx, vert ? g.cy : o.y, vert ? T : T + 6, vert ? T + 6 : T);
      }
    }
    const Z = B[0];
    const zgap = (n) => (vert ? { x: B[n].cx, y: (Z.y + Z.h + B[n].y) / 2 } : { x: (Z.x + Z.w + B[n].x) / 2, y: B[n].cy });
    [3, 2, 1].forEach((n) => { const g = zgap(n); add('split', [0, n], g.x, g.y, vert ? B[n].w * 0.5 : T, vert ? T : B[n].h * 0.5); });
    const mid = (a, b) => { const p = zgap(a), q = zgap(b); return [(p.x + q.x) / 2, (p.y + q.y) / 2]; };
    add('trio', [0, 2, 3], ...mid(2, 3), T + 6, T + 6);
    add('trio', [0, 1, 2], ...mid(1, 2), T + 6, T + 6);
    const g1 = zgap(1), o1 = outer(1);
    add('basket', [0, 1, 2, 3], vert ? o1.x : g1.x, vert ? g1.y : o1.y, vert ? T : T + 6, vert ? T + 6 : T);
    // Ten sam zestaw stref przy każdej szerokości. Zmieniamy tylko pozycje,
    // żeby obrót telefonu nie usuwał aktywnego przycisku ani żetonów.
    const fields = $$('.hs', board);
    spots.forEach(({ key, cx, cy, w, h }, i) => {
      let el = fields[i];
      if (!el) {
        el = document.createElement('button');
        el.type = 'button';
        el.tabIndex = -1;
        el.className = 'hs';
        el.dataset.k = key;
        const [type, nums] = key.split(':');
        el.title = `${BET_NAMES[type]}: ${nums.replace(/-/g, ', ')}`;
        board.append(el);
      }
      el.style.cssText = `left:${cx - w / 2}px;top:${cy - h / 2}px;width:${w}px;height:${h}px`;
    });
  }

  const boardHint = `<p class="board-hint dim">
    <span class="hint-mouse">Lewy przycisk – postaw żeton · <b>prawy przycisk – zdejmij ostatni żeton z pola</b></span><span class="hint-touch">Stuknij – postaw żeton · <b>przytrzymaj palec – zdejmij ostatni żeton z pola</b></span>
    <span class="hint-keys" id="board-keys">Strzałki wybierają pole, krawędź lub róg. Enter lub spacja stawia żeton. Delete lub Backspace zdejmuje cały zakład z pola.</span>
  </p>`;

  function fieldName(key) {
    const [type, val] = key.split(':');
    if (type === 'straight') return val + ' ' + ({ green: 'zielone', red: 'czerwone', black: 'czarne' })[App.colorOf(+val)];
    if (INSIDE.has(type)) {
      const names = { split: 'Para', street: 'Rząd', trio: 'Trójka', corner: 'Róg', basket: 'Pierwsza czwórka', line: 'Linia' };
      return names[type] + ' ' + val.replace(/-/g, ', ');
    }
    return betLabel({ type, value: +val });
  }

  // W Live osobno czytamy kwotę przyjętą, oczekującą i żetony innych graczy.
  function labelBet(el, mine = 0, pending = 0, others = 0) {
    const amounts = `${mine}/${pending}/${others}`;
    if (el.dataset.amounts === amounts) return;
    el.dataset.amounts = amounts;
    const money = (v) => fmt(v).replace(/,00$/, '') + ' ŻK';
    let label = `${fieldName(el.dataset.k)}, postawiono ${money(mine)}`;
    if (pending) label += ', oczekuje ' + money(pending);
    if (others) label += ', inni gracze ' + money(others);
    el.setAttribute('aria-label', label);
  }

  // Szukamy najbliższego pola na drodze strzałki, również na pionowym stole.
  // Tolerancja uwzględnia szczeliny między tuzinami i różne szerokości pól.
  function nextField(board, from, dx, dy) {
    const x = from.offsetLeft + from.offsetWidth / 2, y = from.offsetTop + from.offsetHeight / 2;
    let best, distance = Infinity;
    for (const el of board.children) {
      const w = el.offsetWidth, h = el.offsetHeight;
      const a = el.offsetLeft + w / 2 - x, b = el.offsetTop + h / 2 - y;
      const along = dx * a + dy * b, across = Math.abs(dx ? b : a);
      const span = (dx ? h : w) / 2 + 8;
      if (along < 8 || across > span) continue;
      // Liczy się odchylenie względem rozmiaru celu. Dużego tuzina nie przeskakujemy
      // tylko dlatego, że jego środek jest daleko od środka mniejszego pola.
      const score = along + 12 * across / span;
      if (score < distance) { best = el; distance = score; }
    }
    return best;
  }

  function wireBoard(board, place, remove) {
    buildHotspots(board);
    const ro = new ResizeObserver(() => buildHotspots(board));
    ro.observe(board);
    onLeave(() => ro.disconnect());
    board.setAttribute('role', 'toolbar');
    board.setAttribute('aria-label', 'Stół ruletki');
    board.setAttribute('aria-describedby', 'board-keys');
    let current = $('.zero', board);
    current.tabIndex = 0;
    for (const el of board.children) labelBet(el);

    const highlight = (el) => {
      $$('.rc.hl', board).forEach((c) => c.classList.remove('hl'));
      if (!el?.matches('.hs, .rc.outside')) return;
      $$('.rc:not(.outside)', board).forEach((c) => {
        if (covers(el.dataset.k, +c.dataset.k.split(':')[1])) c.classList.add('hl');
      });
    };
    board.addEventListener('focusin', (e) => {
      current.tabIndex = -1;
      current = e.target;
      current.tabIndex = 0;
      if (current.matches(':focus-visible')) {
        highlight(current);
        current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
    board.addEventListener('focusout', () => highlight(null));
    board.addEventListener('mouseover', (e) => highlight(e.target.closest('[data-k]')));
    board.addEventListener('mouseleave', () => highlight(current.matches(':focus-visible') ? current : null));

    // Enter i spacja uruchamiają zwykłe kliknięcie przycisku. Przytrzymanie nie dokłada kolejnych żetonów.
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    board.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || !e.target.matches('button[data-k]')) return;
      const dir = arrows[e.key];
      if (dir) {
        e.preventDefault();
        nextField(board, e.target, ...dir)?.focus({ preventScroll: true });
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (!e.repeat) remove(e.target.dataset.k, true);
      } else if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
    });
    longPress(board);
    board.addEventListener('click', (e) => {
      const el = e.target.closest('[data-k]');
      if (el) place(el.dataset.k);
    });
    board.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('[data-k]');
      if (!el) return;
      e.preventDefault();
      remove(el.dataset.k, false);
    });
  }

  // ───────────────────────── PRESETY RULETKI ─────────────────────────
  /** Gotowe zakłady „z toru” (w żetonach – mnożone przez wybraną wartość żetonu). */
  const ROULETTE_PRESETS = [
    { id: 'voisins', name: 'Sąsiedzi zera', desc: '17 numerów wokół zera na kole · 9 żetonów',
      units: { 'trio:0-2-3': 2, 'split:4-7': 1, 'split:12-15': 1, 'split:18-21': 1, 'split:19-22': 1, 'split:32-35': 1, 'corner:25-26-28-29': 2 } },
    { id: 'tiers', name: 'Trzecia część koła', desc: '12 numerów naprzeciw zera · 6 żetonów',
      units: { 'split:5-8': 1, 'split:10-11': 1, 'split:13-16': 1, 'split:23-24': 1, 'split:27-30': 1, 'split:33-36': 1 } },
    { id: 'orphelins', name: 'Sieroty', desc: '8 numerów z boków koła · 5 żetonów',
      units: { 'straight:1': 1, 'split:6-9': 1, 'split:14-17': 1, 'split:17-20': 1, 'split:31-34': 1 } },
    { id: 'zero', name: 'Gra zero', desc: '7 numerów najbliżej zera · 4 żetony',
      units: { 'split:0-3': 1, 'split:12-15': 1, 'straight:26': 1, 'split:32-35': 1 } },
  ];
  let ownPresets = null, ownPresetsFor = null;   // zapisane presety gracza (wspólne dla obu ruletek)
  /**
   * Panel presetów: gotowe zakłady z toru + własne układy (zapisywane w bazie).
   * opts.getBets() → Map pole → setne ŻK (obecny układ gracza), opts.apply(Map) dokłada żetony, opts.chip() → wartość żetonu.
   */
  function presetPanel(host, opts) {
    host.innerHTML = `<div class="field" style="margin:0"><label><span>Presety</span><button type="button" class="link-btn" data-ps="save">+ Zapisz układ</button></label>
      <div class="presets" data-ps="list"></div></div>`;
    const list = $('[data-ps="list"]', host);
    const draw = () => {
      list.innerHTML = ROULETTE_PRESETS.map((p) => `<button type="button" class="preset" data-b="${p.id}" title="${p.desc}">${p.name}</button>`).join('')
        + (ownPresets || []).map((p, i) => `<span class="preset own"><button type="button" data-o="${i}" title="Postaw zapisany układ (${fmt(p.total)} ŻK)">${esc(p.name)} <small>${shortAmt(p.total)}</small></button>`
          + `<button type="button" class="x" data-del="${i}" title="Usuń preset" aria-label="Usuń preset ${esc(p.name)}">×</button></span>`).join('');
    };
    draw();
    if (!state.user) ownPresets = null;
    else if (ownPresets === null || ownPresetsFor !== state.user.username) {
      ownPresets = []; ownPresetsFor = state.user.username;
      api('/roulette/presets').then((r) => { ownPresets = r.presets; if (host.isConnected) draw(); }).catch(() => {});
    }
    list.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.b) {
        const p = ROULETTE_PRESETS.find((x) => x.id === b.dataset.b), c = opts.chip();
        opts.apply(new Map(Object.entries(p.units).map(([k, u]) => [k, u * c])), p.name);
      } else if (b.dataset.o !== undefined) {
        const p = ownPresets[+b.dataset.o];
        if (p) opts.apply(new Map(Object.entries(p.bets).map(([k, v]) => [k, Number(v)])), p.name);
      } else if (b.dataset.del !== undefined) {
        if (!b.classList.contains('sure')) {                 // pierwsze kliknięcie – potwierdzenie
          b.classList.add('sure'); b.textContent = 'Usuń?';
          setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.textContent = '×'; } }, 2500);
          return;
        }
        const p = ownPresets[+b.dataset.del];
        try { ownPresets = (await api('/roulette/presets/delete', { name: p.name })).presets; draw(); toast(`Usunięto preset „${p.name}”`, 'ok'); }
        catch (err) { toast(err.message, 'err'); }
      }
    });
    $('[data-ps="save"]', host).onclick = () => {
      if (!requireLogin()) return;
      const bets = opts.getBets();
      const total = [...bets.values()].reduce((a, v) => a + v, 0);
      if (!total) return toast('Najpierw postaw żetony na stole – zapiszesz ich układ', 'err');
      App.openModal({
        title: 'Zapisz układ jako preset', icon: I.roulette,
        body: `<p class="muted" style="margin-top:0">Zapisujesz ${bets.size} ${bets.size === 1 ? 'pole' : bets.size < 5 ? 'pola' : 'pól'} za łącznie <b>${fmt(total)} ŻK</b>.
          Preset postawi dokładnie te kwoty. Ta sama nazwa nadpisze stary preset.</p>
          <form id="ps-form"><div class="field"><label for="ps-name">Nazwa</label><input class="input" id="ps-name" maxlength="24" required placeholder="np. Moje szczęśliwe"></div>
          <button class="btn btn-green btn-block" type="submit">Zapisz preset</button></form>`,
        onMount(m, close) {
          $('#ps-form', m).onsubmit = async (ev) => {
            ev.preventDefault();
            try {
              ownPresets = (await api('/roulette/presets/save', { name: $('#ps-name', m).value, bets: Object.fromEntries(bets) })).presets;
              close(); draw(); toast('Preset zapisany', 'ok');
            } catch (err) { toast(err.message, 'err'); }
          };
        },
      });
    };
  }

  route('roulette', (view) => {
    view.innerHTML = `
      <div class="game-shell r-shell">
        <div class="game-side">
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
            <button class="btn btn-sm" id="r-undo">Cofnij</button>
            <button class="btn btn-sm" id="r-double" aria-label="2× moje zakłady" title="Podwój moje zakłady">2×</button>
            <button class="btn btn-sm" id="r-clear">Wyczyść</button>
          </div>
          <div id="r-presets"></div>
          <div class="dim r-help">
            <b>Jak stawiać żetony:</b>
            <span>środek pola — numer <b>35:1</b></span>
            <span>krawędź między 2 numerami — split <b>17:1</b></span>
            <span>dolna krawędź kolumny (3 numery w górę) — street <b>11:1</b></span>
            <span>róg 4 numerów — corner <b>8:1</b></span>
            <span>dolny róg między kolumnami (6 numerów) — linia <b>5:1</b></span>
            <span>tuzin / kolumna <b>2:1</b>, kolor / parzyste / połowa <b>1:1</b></span>
            <span>Prawy przycisk myszy zdejmuje żeton.</span>
          </div>
        </div>
        <div class="game-stage" id="r-stage">
          <div class="recent-results keep"></div>
          <div class="roulette-stage">
            <div class="wheel-wrap" id="wheel-wrap">
              <canvas id="wheel"></canvas>
              <div class="hub-num" id="hub-num">–</div>
            </div>
          </div>
          <div class="board-scroll"><div class="board" id="board">${boardHtml()}</div></div>
          ${boardHint}
        </div>
        <!-- przyklejony pasek: wartość żetonu, łączna stawka i „Zakręć” zawsze pod ręką (komputer i telefon) -->
        <div class="r-dock">
          <div class="r-dock-chips" id="chips" role="group" aria-label="Wartość żetonu">${CHIPS.map((c) => `<button class="chip-btn" data-v="${c.v}" style="--chip-c:${c.c}" aria-label="Żeton ${fmt(c.v)} ŻK">${shortAmt(c.v)}</button>`).join('')}</div>
          <div class="r-dock-total"><span class="muted">Łączna stawka</span><span id="r-total">${amt(0)}</span></div>
          <button class="btn btn-green btn-lg" id="r-spin">${I.roulette}Zakręć</button>
        </div>
      </div>
      ${gameFooter('Ruletka europejska', 'roulette', ' (łączna stawka)')}`;

    // koło three.js; bez WebGL2 albo gdy się nie załaduje – dotychczasowe koło 3D, a bez WebGL – koło 2D
    const oldWheel = () => {
      const w3 = createWheel3D($('.roulette-stage', view));
      $('#wheel-wrap').classList.toggle('w3-disc', !!w3);
      return w3 || createWheel($('#wheel'), $('#wheel-wrap'));
    };
    const three = createWheelThree($('.roulette-stage', view), oldWheel, { button: $('#r-spin'), board: $('#board') });
    if (three) $('#wheel-wrap').classList.add('w3-disc');
    const wheel = three || oldWheel();
    let alive = true;
    onLeave(() => { alive = false; wheel.destroy(); });
    const hub = $('#hub-num');
    let spinning = false;

    let chip = stake.chip('roulette');           // wspólna ostatnia stawka (np. 0,5 ŻK → żeton 0,5)
    const bets = new Map(); // klucz → setne ŻK
    const historyStack = [];

    const drawChips = () => {
      $$('#chips .chip-btn').forEach((b) => { const on = +b.dataset.v === chip; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    };
    $$('#chips .chip-btn').forEach((b) => (b.onclick = () => { chip = +b.dataset.v; stake.set(chip / 100); drawChips(); }));
    drawChips();
    // wybrany żeton widoczny w przewijanym rzędzie (telefon)
    $('#chips .chip-btn.active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    window.scrollTo(0, 0);

    const board = $('#board');
    const total = () => [...bets.values()].reduce((a, b) => a + b, 0);
    const drawBets = () => {
      $$('[data-k]', board).forEach((el) => {
        $('.chip-on', el)?.remove();
        const v = bets.get(el.dataset.k);
        labelBet(el, v);
        if (v) el.insertAdjacentHTML('beforeend', `<span class="chip-on" style="--chip-c:${chipColor(v)}">${shortAmt(v)}</span>`);
      });
      $('#r-total').innerHTML = amt(total());
    };
    const clearWin = () => $$('.rc.win', board).forEach((c) => c.classList.remove('win'));

    /** Ile żetonów (w setnych ŻK) można jeszcze dołożyć na stół: limit gry i saldo gracza. */
    const room = () => {
      const capByLimit = Math.round(limitsFor('roulette').maxBet * 100);
      const cap = state.user ? Math.min(capByLimit, state.user.balance) : capByLimit;
      return cap - total();
    };
    const tooMuch = () => toast(state.user && state.user.balance < Math.round(limitsFor('roulette').maxBet * 100)
      ? 'Nie masz więcej żetonów do postawienia' : `Maksymalna łączna stawka w ruletce to ${fmt(limitsFor('roulette').maxBet * 100)} ŻK`, 'err');
    // Jeden wpis to zmiany wszystkich pól w jednym ruchu, w setnych ŻK.
    // Zdjęcie i wyczyszczenie też można cofnąć.
    function move(changes, undo = false) {
      if (!changes?.size) return;
      if (!undo) historyStack.push(changes);
      for (const [k, delta] of changes) {
        const value = (bets.get(k) || 0) + (undo ? -delta : delta);
        if (value) bets.set(k, value); else bets.delete(k);
      }
      clearWin();
      drawBets();
    }
    function place(k) {
      if (spinning) return;
      const amount = Math.min(chip, room());
      if (amount <= 0) return tooMuch();
      move(new Map([[k, amount]]));
      Sound.play('chip');
    }
    function remove(k, whole) {
      if (spinning || !bets.has(k)) return;
      let amount = bets.get(k);
      if (!whole) {
        // Prawy przycisk i przytrzymanie zdejmują ostatni pozostały żeton z tego pola.
        let removed = 0;
        for (let i = historyStack.length - 1; i >= 0; i--) {
          const delta = historyStack[i].get(k) || 0;
          if (delta > removed) { amount = delta - removed; break; }
          removed -= delta;
        }
      }
      move(new Map([[k, -amount]]));
      Sound.play('chip');
    }
    wireBoard(board, place, remove);

    $('#r-undo').onclick = () => { if (!spinning) move(historyStack.pop(), true); };
    presetPanel($('#r-presets'), {
      chip: () => chip,
      getBets: () => new Map(bets),
      apply(map, name) {
        if (spinning) return;
        const sum = [...map.values()].reduce((a, v) => a + v, 0);
        if (sum > room()) return tooMuch();
        move(map);
        Sound.play('chip');
        toast(`Postawiono: ${name} (${fmt(sum)} ŻK)`, 'ok');
      },
    });
    $('#r-clear').onclick = () => {
      if (!spinning) move(new Map([...bets].map(([k, v]) => [k, -v])));
    };
    $('#r-double').onclick = () => {
      if (spinning || !bets.size) return;
      if (total() > room()) return tooMuch();   // podwojenie przekroczyłoby saldo lub limit
      move(new Map(bets));
    };


    const spinBtn = $('#r-spin');
    /** Płynne przewinięcie do koła, jeśli nie widać go w całości (między górnym paskiem a paskiem z „Zakręć”). */
    const showWheel = () => {
      const st = $('.roulette-stage', view);
      if (!st) return;
      const r = st.getBoundingClientRect();
      const top = ($('.topbar')?.offsetHeight || 0) + 8;
      const bottom = $('.r-dock', view).getBoundingClientRect().top - 8;
      if (r.top >= top - 1 && r.bottom <= bottom + 1) return;
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: Math.max(0, scrollY + r.top - top), behavior: reduce ? 'auto' : 'smooth' });
    };
    spinBtn.onclick = async () => {
      if (spinning || !requireLogin()) return;
      if (!bets.size) return toast('Postaw żetony na stole', 'err');
      spinning = true;
      spinBtn.disabled = true;
      showWheel();
      wheel.begin?.();
      clearWin();
      clearPop($('#r-stage'));
      const payload = [...bets].map(([k, v]) => {
        const [type, val] = k.split(':');
        const amount = v / 100;
        if (INSIDE.has(type)) return { type, numbers: val.split('-').map(Number), amount };
        return { type, value: val === '' ? null : +val, amount };
      });
      let r;
      try {
        r = await api('/games/roulette/spin', { bets: payload });
      } catch (e) {
        toast(e.message, 'err');
        spinning = false; spinBtn.disabled = false;
        wheel.cancel?.();
        return;
      }
      if (!alive) return;
      showBalance(r.user.balance - r.payout);
      hub.textContent = '';
      hub.classList.add('spinning');
      await wheel.spin(r.number);
      if (!alive) return;
      spinning = false;
      spinBtn.disabled = false;
      hub.classList.remove('spinning');
      hub.textContent = r.number;
      hub.style.color = r.color === 'red' ? '#ff5a78' : r.color === 'green' ? '#2fd08a' : '#fff';
      $(`.rc[data-k="straight:${r.number}"]`, board)?.classList.add('win');
      setUser(r.user);
      const won = r.payout > 0;
      const wins = rouletteBreakdown(r.number, payload.map((b) => ({ ...b, amount: Math.round(b.amount * 100) }))).filter((x) => x.won);
      resultPop($('#r-stage'), {
        mult: r.payout / r.bet, payout: r.payout, bet: r.bet, kind: r.payout > r.bet ? 'win' : won ? 'push' : 'lose',
        note: wins.length && payload.length > 1 ? `łącznie za ${fmt(r.bet)} ŻK` : '',
        lines: wins.slice(0, 4).map(bdRow),
      });
      pushRecent($('#r-stage'), String(r.number), r.payout > r.bet, 'n-' + r.color, wheel.animated);
    };
  });

  // ───────────────────────── BLACKJACK ─────────────────────────
  // Wspólna talia blackjacka, baccarat i pokera. Jedna skala także dla małych kart na telefonie.
  const SUITS = {
    S: ['pik', 'M0-10C-3-6-10-3-10 2Q-9 10-1 5L-4 10H4L1 5Q9 10 10 2C10-3 3-6 0-10Z'],
    C: ['trefl', 'M-3-1a5.2 5.2 0 1 1 6 0A5.2 5.2 0 1 1 1 5L4 10H-4L-1 5a5.2 5.2 0 1 1-2-6Z'],
    H: ['kier', 'M0 10C-3 6-10 0-10-4A5.5 5.5 0 0 1 0-7 5.5 5.5 0 0 1 10-4C10 0 3 6 0 10Z'],
    D: ['karo', 'M0-11 8 0 0 11-8 0Z'],
  };
  const COURT = { J: 'jack', Q: 'queen', K: 'king' };
  const cardFaces = new Map();
  function faceHtml(rank, suit) {
    const pip = (x, y, size = 1) =>
      `<path transform="translate(${x} ${y}) scale(${y > 72 ? -size : size})" d="${SUITS[suit][1]}"/>`;
    const mirror = (half) => half + `<g transform="rotate(180 50 72)">${half}</g>`;
    const index = `<text x="14" y="24" ${rank === '10' ? 'textLength="23" lengthAdjust="spacingAndGlyphs"' : ''}>${rank}</text>${pip(14, 36, .86)}`;
    let center;
    if (rank === 'A') {
      center = `<g fill="none" stroke="#b57e34">
        <circle cx="50" cy="72" r="31" stroke-width="2"/>
        <circle cx="50" cy="72" r="27" stroke-width="3" stroke-dasharray="3 4.07"/>
        ${mirror('<path fill="#dca447" d="M50 17l4 14 9-5-7 10H44l-7-10 9 5z"/>')}
      </g>${pip(50, 72, 1.94)}`;
    } else if (COURT[rank]) {
      center = `<rect x="24" y="16" width="52" height="112" rx="3" fill="#f3ddb0" stroke="#b57e34" stroke-width="2"/>
        ${mirror(`<use href="assets/cards/court.svg#${COURT[rank]}" transform="translate(24 16) scale(.93 .935)"/>`)}`;
    } else {
      const n = Number(rank);
      const size = n >= 9 ? .79 : .9;
      const pair = (y) => pip(35, y, size) + pip(65, y, size);
      center = n <= 3 ? pip(50, 23, 1.2) + pip(50, 121, 1.2) : pair(23) + pair(121);
      if (n >= 6 && n <= 8) center += pair(72);
      if (n >= 9) center += pair(55) + pair(89);
      if (n === 3 || n === 5 || n === 9) center += pip(50, 72, n === 9 ? size : 1);
      if (n === 7 || n === 8) center += pip(50, 47);
      if (n === 8) center += pip(50, 97);
      if (n === 10) center += pip(50, 39, size) + pip(50, 105, size);
    }
    return `<svg class="deck-face" viewBox="0 0 100 144" fill="currentColor" aria-hidden="true">${center}${mirror(index)}</svg>`;
  }
  function cardHtml(card, cls = '', delay = 0) {
    const style = delay ? ` style="animation-delay:${delay}ms"` : '';
    const rank = card.slice(0, -1), suit = card.slice(-1);
    if (!SUITS[suit] || !/^(?:[2-9]|10|[AJQK])$/.test(rank)) {
      return `<div class="pcard back ${cls}"${style} role="img" aria-label="Zakryta karta"></div>`;
    }
    if (!cardFaces.has(card)) cardFaces.set(card, faceHtml(rank, suit));
    const red = suit === 'H' || suit === 'D';
    const name = { A: 'As', J: 'Walet', Q: 'Dama', K: 'Król' }[rank] || rank;
    return `<div class="pcard ${red ? 'red' : ''} ${cls}"${style} role="img" aria-label="${name} ${SUITS[suit][0]}">${cardFaces.get(card)}</div>`;
  }
  const RESULT_TXT = { win: 'Wygrana', blackjack: 'Blackjack!', push: 'Remis', lose: 'Przegrana', bust: 'Fura' };

  route('blackjack', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${betField('bj-bet', 'blackjack')}
          <button class="btn btn-green btn-lg btn-block" id="bj-deal">${I.spade}Rozdaj</button>
          <div class="bj-actions">
            <button class="btn" data-a="hit" disabled>Dobierz</button>
            <button class="btn" data-a="stand" disabled>Stój</button>
            <button class="btn" data-a="double" disabled>Podwój</button>
            <button class="btn" data-a="split" disabled>Rozdziel</button>
          </div>
          <p class="dim" style="font-size:13px;margin:0">6 talii · krupier stoi na 17 · blackjack płaci 3:2 · podwojenie na dwóch kartach · jeden split.</p>
        </div>
        <div class="game-stage" id="bj-stage">
          <div class="bj-table">
            <div class="bj-area" id="bj-dealer"></div>
            <div class="bj-rules"><b>BLACKJACK PŁACI 3 DO 2</b>Krupier musi dobierać do 16 i stać na 17</div>
            <div class="bj-area" id="bj-player"></div>
            <div class="bj-msg" id="bj-msg">Ustaw stawkę i kliknij „Rozdaj”</div>
          </div>
        </div>
      </div>
      ${gameFooter('Blackjack', 'blackjack')}`;

    const getBet = wireBet(view, 'bj-bet', 'blackjack');
    const dealBtn = $('#bj-deal');
    const actBtns = $$('.bj-actions .btn');
    let prev = { dealer: 0, hands: [], hidden: false };
    let busy = false, lastTot = [];
    const timers = [];
    // oprawa kart (js/fx/games/cards.js: rozdanie z buta, obrót 3D, wynik ręki); bez niej – animacje CSS
    let C = null;
    if (typeof FX !== 'undefined') FX.game('cards').then((m) => { if (m && dealBtn.isConnected) C = m.createCards({ table: $('.bj-table', view), key: 'blackjack' }); });
    onLeave(() => { timers.forEach(clearTimeout); C?.reset(); });

    function draw(game, fresh) {
      if (!game) return;
      $('#bj-msg').classList.add('hidden');
      if (fresh) prev = { dealer: 0, hands: [], hidden: false };
      let k = 0;
      const step = C?.fast() ? 340 : 560;
      const revealFrom = prev.hidden && game.phase === 'done' ? 1 : prev.dealer;
      // Kolejność rozdawania: najpierw karty gracza, potem krupiera (przy rozdaniu naprzemiennie).
      const handsHtml = game.hands.map((h, hi) => {
        // po splicie druga karta każdej ręki jest nowa
        const before = fresh ? 0 : prev.hands.length !== game.hands.length ? 1 : (prev.hands[hi] ?? 0);
        const cards = h.cards.map((c, ci) => {
          const isNew = ci >= before;
          const delay = isNew ? (fresh ? ci * 2 * step : k++ * step) : 0;
          if (isNew) Sound.later(delay, 'card');
          return cardHtml(c, isNew ? 'deal' : '', delay);
        }).join('');
        const resCls = h.result ? (h.result === 'win' || h.result === 'blackjack' ? 'win' : h.result === 'push' ? 'push' : 'lose') : '';
        const totalTxt = h.soft && h.total < 21 && !h.result ? `${h.total - 10}/${h.total}` : h.total;
        return `<div class="bj-hand ${game.phase === 'player' && hi === game.active && game.hands.length > 1 ? 'active' : ''}">
          <div class="bj-cards">${cards}</div>
          <div class="bj-total ${resCls}">${h.result ? RESULT_TXT[h.result] + ' · ' : ''}${totalTxt}</div>
          <div class="tag">${coin().replace('<svg', '<svg style="width:14px;height:14px;display:inline;vertical-align:-2px"')} ${fmt(h.bet)}${h.doubled ? ' (×2)' : ''}</div>
        </div>`;
      }).join('');
      const playerNew = k;
      const dealerCards = game.dealer.cards.map((c, ci) => {
        const isNew = ci >= revealFrom;
        const delay = isNew ? (fresh ? (ci * 2 + 1) * step : (playerNew + (ci - revealFrom)) * step) : 0;
        const flip = isNew && !fresh && prev.hidden && ci === 1;           // odkrycie zakrytej karty krupiera
        if (isNew) Sound.later(delay, flip ? 'flip' : 'card');
        return cardHtml(c, isNew ? (flip ? 'flip' : 'deal') : '', delay);
      }).join('');
      $('#bj-dealer').innerHTML = `<div class="bj-cards">${dealerCards}</div><div class="bj-total">${game.dealer.total}</div>`;
      $('#bj-player').innerHTML = `<div class="bj-hands">${handsHtml}</div>`;
      const newCount = fresh ? game.hands[0].cards.length + game.dealer.cards.length : playerNew + Math.max(0, game.dealer.cards.length - revealFrom);
      prev = { dealer: game.dealer.cards.length, hands: game.hands.map((h) => h.cards.length), hidden: game.phase === 'player' };
      const wait = newCount * step + 350;
      // z oprawą: zmienione sumy (i napis wyniku) dopiero po wylądowaniu kart – bez zdradzania wyniku przed czasem
      const tots = $$('#bj-stage .bj-total');
      if (C && newCount && !fresh) tots.forEach((t, i) => { if (lastTot[i] !== t.textContent) t.classList.add('fx-hold'); });
      else if (C && fresh) tots.forEach((t) => t.classList.add('fx-hold'));
      lastTot = tots.map((t) => t.textContent);
      C?.run($('#bj-stage'));   // po ukryciu sum: run() mierzy karty (przeliczenie stylów), sumy nie mogą mignąć
      if (C) timers.push(setTimeout(() => $$('#bj-stage .bj-total.fx-hold').forEach((t) => t.classList.remove('fx-hold')), Math.max(0, wait - 300)));
      return wait;
    }

    function controls(game) {
      const active = game && game.phase === 'player';
      dealBtn.disabled = busy || active;
      $('#bj-bet').disabled = active;
      actBtns.forEach((b) => (b.disabled = busy || !active || !game.actions.includes(b.dataset.a)));
    }

    function finish(game, user, wait) {
      busy = true;
      controls(game);
      timers.push(setTimeout(() => {
        busy = false;
        controls(game);
        if (game.phase === 'done') {
          // wynik na kartach: blackjack – złoto, wygrana – zieleń, fura – czerwień (także fura krupiera)
          if (C) {
            $$('#bj-player .bj-hand').forEach((el, i) => {
              const res = game.hands[i]?.result;
              const kind = res === 'blackjack' ? 'bj' : res === 'win' ? 'win' : res === 'bust' ? 'bust' : res === 'lose' ? 'lose' : null;
              if (kind) C.mark($$('.pcard', el), kind);
            });
            if (game.dealer.total > 21) C.mark($$('#bj-dealer .pcard'), 'bust');
          }
          setUser(user);
          const kind = game.payout > game.totalBet ? 'win' : game.payout === game.totalBet && game.payout > 0 ? 'push' : 'lose';
          resultPop($('#bj-stage'), { mult: game.payout / game.totalBet, payout: game.payout, kind });
          const best = game.hands.map((h) => RESULT_TXT[h.result]).join(' / ');
          pushRecent($('#bj-stage'), best, kind === 'win');
        }
      }, wait));
    }

    dealBtn.onclick = async () => {
      if (busy || !requireLogin()) return;
      Sound.play('chip');
      clearPop($('#bj-stage'));
      busy = true; controls(null);
      try {
        const r = await api('/games/blackjack/deal', { amount: getBet() / 100 });
        if (!dealBtn.isConnected) return;
        showBalance(r.user.balance - r.game.payout);
        const wait = draw(r.game, true);
        finish(r.game, r.user, wait);
        if (r.game.phase !== 'done') { const u = r.user; timers.push(setTimeout(() => setUser(u), wait)); }
      } catch (e) {
        toast(e.message, 'err');
        busy = false; controls(null);
      }
    };

    actBtns.forEach((b) => (b.onclick = async () => {
      if (busy) return;
      busy = true;
      actBtns.forEach((x) => (x.disabled = true));
      try {
        const r = await api('/games/blackjack/action', { action: b.dataset.a });
        if (!dealBtn.isConnected) return;
        if (r.game.phase === 'done') showBalance(r.user.balance - r.game.payout);
        else setUser(r.user);
        const wait = draw(r.game, false);
        finish(r.game, r.user, wait);
      } catch (e) {
        toast(e.message, 'err');
        busy = false;
        const g = await api('/games/blackjack').catch(() => null);
        controls(g?.game);
      }
    }));

    controls(null);
    if (state.user) {
      api('/games/blackjack').then(({ game }) => {
        if (game && game.phase === 'player') {
          draw(game, false);
          controls(game);
        }
      }).catch(() => {});
    }
  });

  // ───────────────────────── AUTOMAT ─────────────────────────
  const SYM = { cherry: '🍒', lemon: '🍋', grape: '🍇', bell: '🔔', star: '⭐', diamond: '💎', seven: '<span class="seven">7</span>' };
  const SYM_KEYS = Object.keys(SYM);
  const symbolHtml = (s) => SYM[s] ?? '';
  const randSym = () => SYM_KEYS[Math.floor(Math.random() * SYM_KEYS.length)];

  route('slots', (view) => {
    const pt = state.config.slotsPaytable;
    const init = [0, 1, 2].map(() => [randSym(), randSym(), randSym()]);
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="seg" id="sl-mode"><button data-m="manual" class="active">Ręcznie</button><button data-m="auto">Auto</button></div>
          ${betField('sl-bet', 'slots')}
          <div id="sl-auto" class="hidden" style="display:flex;flex-direction:column;gap:12px">
            <div class="field" style="margin:0"><label for="sl-count">Liczba spinów</label>
              <select class="select" id="sl-count">
                ${[10, 25, 50, 100, 250, 0].map((n) => `<option value="${n}">${n === 0 ? '∞ (do zatrzymania)' : n}</option>`).join('')}
              </select></div>
            <div class="field" style="margin:0"><label for="sl-stopwin">Zatrzymaj przy wygranej od <span class="dim">puste = nie</span></label>
              <div class="input-wrap"><input class="input" id="sl-stopwin" type="number" min="0" step="any" placeholder="np. 50"><span class="suffix">${coin()}</span></div></div>
            <div class="field" style="margin:0"><label for="sl-stoplow">Minimalne saldo po odjęciu następnej stawki <span class="dim">puste = nie</span></label>
              <div class="input-wrap"><input class="input" id="sl-stoplow" type="number" min="0" step="any" placeholder="np. 20"><span class="suffix">${coin()}</span></div></div>
          </div>
          <button class="btn btn-green btn-lg btn-block" id="sl-spin">${I.slots}Kręć</button>
          <label class="check"><input type="checkbox" id="sl-fast"> Szybkie kręcenie</label>
          <div class="stat-pill hidden" id="sl-autostat"><span class="muted">Auto</span><span id="sl-autoinfo"></span></div>
          <p class="dim" style="font-size:13px;margin:0">Wygrywa środkowa linia. Trzy takie same symbole lub dwie wiśnie. RTP ≈ 96,6%. W trybie Auto automat kręci sam – możesz go zatrzymać w każdej chwili.</p>
        </div>
        <div class="game-stage" id="sl-stage">
          <div class="recent-results"></div>
          <div class="slots-stage">
            <div class="slot-machine">
              <div class="slot-title">SIÓDEMKI</div>
              <div class="reels" id="reels">
                ${init.map((col) => `<div class="reel"><div class="reel-strip">${col.map((s) => `<div class="sym">${SYM[s]}</div>`).join('')}</div></div>`).join('')}
                <div class="payline"></div>
              </div>
            </div>
            <div class="paytable">${pt.map((p) => `<div><span class="pt-sym">${p.combo.map((s) => (s === 'any' ? '✱' : SYM[s])).join('')}</span><span>${String(p.multiplier).replace('.', ',')}×</span></div>`).join('')}</div>
          </div>
        </div>
      </div>
      ${gameFooter('Siódemki — automat owocowy', 'slots')}`;

    const getBet = wireBet(view, 'sl-bet', 'slots');
    const fast = $('#sl-fast');
    // szybkie kręcenie: własny przełącznik gry, a dopóki gracz go nie ruszy – ustawienie z profilu
    fast.checked = typeof FX !== 'undefined' ? FX.fast('dk.slots.fast') : store.get('slots.fast', false);
    fast.onchange = () => store.set('slots.fast', fast.checked);
    const btn = $('#sl-spin'), stage = $('#sl-stage');
    let spinning = false, mode = 'manual', auto = null, alive = true;
    const timers = [];
    // bębny WebGL (js/fx/games/slots.js); bez WebGL albo przy efektach wyłączonych – bębny CSS jak dotąd
    let GL = null;
    if (typeof FX !== 'undefined' && FX.level() !== 'off') FX.game('slots').then((m) => {
      if (!m || !alive || spinning) return;
      GL = m.createSlots({ reels: $('#reels'), grid: init });
      if (!GL) return;
      $('#reels').fxReels = GL;                    // podgląd stanu bębnów (testy, diagnostyka)
      const ic = m.icons(44);
      $$('.paytable .pt-sym', view).forEach((el, i) => { el.innerHTML = pt[i].combo.map((s) => (s === 'any' ? '<b class="pt-any">✱</b>' : `<img src="${ic[s]}" alt="">`)).join(''); });
    }).catch(() => {});
    // oczekiwania kończą się też przy wyjściu z gry (spin dokańcza się bez animacji i aktualizuje saldo)
    const pend = new Set();
    onLeave(() => { alive = false; auto = null; timers.forEach(clearTimeout); pend.forEach((f) => f()); pend.clear(); GL?.dispose(); GL = null; });
    const wait = (ms) => new Promise((res) => { pend.add(res); timers.push(setTimeout(() => { pend.delete(res); res(); }, ms)); });

    $$('#sl-mode button').forEach((b) => (b.onclick = () => {
      if (auto) return;
      mode = b.dataset.m;
      $$('#sl-mode button').forEach((x) => x.classList.toggle('active', x === b));
      $('#sl-auto').classList.toggle('hidden', mode !== 'auto');
      setBtn();
    }));

    function setBtn() {
      if (auto) {
        btn.className = 'btn btn-red btn-lg btn-block';
        btn.innerHTML = 'Zatrzymaj auto';
        btn.disabled = false;
      } else {
        btn.className = 'btn btn-green btn-lg btn-block';
        btn.innerHTML = mode === 'auto' ? `${I.slots}Start auto` : `${I.slots}Kręć`;
        btn.disabled = spinning;
      }
      $$('#sl-mode button, #sl-count, #sl-stopwin, #sl-stoplow').forEach((el) => (el.disabled = !!auto));
      btn.toggleAttribute('data-no-cost', !!auto);
      $('#sl-bet').disabled = !!auto;
    }

    /** Jeden spin z animacją. Zwraca wynik albo null przy błędzie. */
    async function spinOnce() {
      spinning = true; setBtn();
      clearPop(stage);
      $('#reels').classList.remove('win');
      GL?.clear();
      let r;
      try {
        r = await api('/games/slots/spin', { amount: getBet() / 100 });
      } catch (e) {
        toast(e.message, 'err'); spinning = false; setBtn(); return null;
      }
      if (!alive) return null;
      showBalance(r.user.balance - r.payout);
      Sound.play('reelStart');
      const reels = $$('#reels .reel');
      if (GL) await spinGL(r);
      else {
        const symH = $('.sym', reels[0]).offsetHeight;
        const quick = fast.checked;
        let maxT = 0;
        reels.forEach((reel, i) => {
          const strip = $('.reel-strip', reel);
          const current = $$('.sym', strip).slice(0, 3).map((e) => e.innerHTML);
          const fillers = Array.from({ length: (quick ? 10 : 24) + i * (quick ? 4 : 8) }, () => SYM[randSym()]);
          const final = r.grid[i].map((s) => SYM[s]);
          const all = [...final, ...fillers, ...current];
          strip.style.transition = 'none';
          strip.innerHTML = all.map((h) => `<div class="sym">${h}</div>`).join('');
          strip.style.transform = `translateY(-${(all.length - 3) * symH}px)`;
          void strip.offsetHeight;
          const dur = (quick ? 0.7 : 1.7) + i * (quick ? 0.25 : 0.55);
          maxT = Math.max(maxT, dur);
          strip.style.transition = `transform ${dur}s cubic-bezier(.12,.72,.2,1.04)`;
          strip.style.transform = 'translateY(0)';
          timers.push(setTimeout(() => Sound.play('reelStop'), dur * 1000 - 40));
        });
        // tykanie bębnów w trakcie kręcenia
        const tickEnd = performance.now() + maxT * 1000 - 250;
        const tick = () => { if (alive && performance.now() < tickEnd) { Sound.play('tick', 0.6); timers.push(setTimeout(tick, quick ? 60 : 85)); } };
        tick();
        await wait(maxT * 1000 + 120);
      }
      if (!alive) { setUser(r.user); return null; }
      reels.forEach((reel, i) => {
        const strip = $('.reel-strip', reel);
        strip.style.transition = 'none';
        strip.innerHTML = r.grid[i].map((s) => `<div class="sym">${SYM[s]}</div>`).join('');
      });
      setUser(r.user);
      if (r.won) {
        $('#reels').classList.add('win');
        // podświetlenie wygrywających symboli: trzy takie same – cała linia, inaczej dwie wiśnie
        GL?.win(r.line.every((s) => s === r.line[0]) ? [[0, 1], [1, 1], [2, 1]] : r.line.map((s, i) => (s === 'cherry' ? [i, 1] : null)).filter(Boolean), r.multiplier);
        resultPop(stage, { mult: r.multiplier, payout: r.payout, kind: r.payout > r.bet ? 'win' : 'push' });
      }
      pushRecent(stage, r.won ? `${String(r.multiplier).replace('.', ',')}×` : '0×', r.payout > r.bet);
      spinning = false; setBtn();
      return r;
    }

    /** Kręcenie na bębnach WebGL – te same czasy co bębny CSS; gdy dwa pierwsze symbole na linii są takie same,
        trzeci bęben kręci się dłużej (tylko oprawa – wynik jest już znany). */
    async function spinGL(r) {
      const quick = fast.checked;
      const durs = [0, 1, 2].map((i) => (quick ? 0.7 : 1.7) + i * (quick ? 0.25 : 0.55));
      const steps = [0, 1, 2].map((i) => (quick ? 10 : 24) + i * (quick ? 4 : 8));
      const antic = r.grid[0][1] === r.grid[1][1];
      if (antic) { durs[2] += quick ? 0.45 : 1.0; steps[2] += quick ? 6 : 14; }
      const tickEnd = performance.now() + durs[2] * 1000 - 250;
      const tick = () => { if (alive && performance.now() < tickEnd) { Sound.play('tick', 0.6); timers.push(setTimeout(tick, quick ? 60 : 85)); } };
      tick();
      await GL.spin(r.grid, { durs, steps, antic, onStop: () => { if (alive) Sound.play('reelStop'); } });
      if (alive) await wait(120);
    }

    async function runAuto() {
      const total = +$('#sl-count').value;
      const stopWin = Math.round((parseFloat($('#sl-stopwin').value) || 0) * 100);
      const stopLow = Math.round((parseFloat($('#sl-stoplow').value) || 0) * 100);
      const stats = { done: 0, profit: 0 };
      auto = stats;
      $('#sl-autostat').classList.remove('hidden');
      setBtn();
      let reason = 'Auto zakończone';
      while (auto && alive) {
        if (total && auto.done >= total) { reason = `Auto zakończone: ${total} spinów`; break; }
        if (stopLow && (state.user?.balance ?? 0) - getBet() < stopLow) { reason = 'Zatrzymano grę, bo kolejna stawka obniżyłaby saldo poniżej limitu'; break; }
        $('#sl-autoinfo').innerHTML = `spin ${auto.done + 1}${total ? ' / ' + total : ''} · bilans <span class="${auto.profit >= 0 ? 'pos' : 'neg'}">${auto.profit >= 0 ? '+' : ''}${fmt(auto.profit)}</span>`;
        const r = await spinOnce();
        if (!r || !auto) { reason = r ? 'Auto zatrzymane' : 'Auto przerwane'; break; }
        auto.done++; auto.profit += r.payout - r.bet;
        $('#sl-autoinfo').innerHTML = `${auto.done}${total ? ' / ' + total : ''} · bilans <span class="${auto.profit >= 0 ? 'pos' : 'neg'}">${auto.profit >= 0 ? '+' : ''}${fmt(auto.profit)}</span>`;
        if (stopWin && r.payout >= stopWin) { reason = `Auto zatrzymane: wygrana ${fmt(r.payout)} ŻK`; break; }
        await wait(fast.checked ? 250 : 550);
      }
      if (alive) {
        const summary = stats.done ? ` (${stats.done} ${stats.done === 1 ? 'spin' : 'spinów'}, bilans ${stats.profit >= 0 ? '+' : ''}${fmt(stats.profit)} ŻK)` : '';
        toast(reason + summary, 'ok');
      }
      auto = null;
      setBtn();
    }

    btn.onclick = () => {
      if (!requireLogin()) return;
      if (auto) { auto = null; btn.disabled = true; btn.innerHTML = 'Zatrzymuję…'; return; }
      if (spinning) return;
      if (mode === 'auto') runAuto(); else spinOnce();
    };
  });

  // ───────────────────────── KOŚCI ─────────────────────────
  function diceParams(target, mode) {
    const t = Math.round(target * 100) / 100;
    const winning = mode === 'under' ? Math.round(t * 100) : 9999 - Math.round(t * 100);
    const chance = winning / 100;
    const multiplier = Math.floor((99 / chance) * 10000) / 10000;
    return { target: t, chance, multiplier };
  }

  route('dice', (view) => {
    let mode = store.get('dice.mode', 'over');
    let target = store.get('dice.target', 50.5);
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${betField('d-bet', 'dice')}
          <div class="field" style="margin:0"><label>Zakład na</label>
            <div class="seg" id="d-mode"><button data-m="under">Poniżej</button><button data-m="over">Powyżej</button></div></div>
          <div class="profit-line"><span>Wygrana przy trafieniu</span><span id="d-profit"></span></div>
          <button class="btn btn-green btn-lg btn-block" id="d-roll">${I.dice}Rzuć</button>
          <label class="check"><input type="checkbox" id="d-fast"> Szybkie animacje</label>
          <p class="dim" style="font-size:13px;margin:0">Serwer losuje liczbę od 0,00 do 99,99. Przewaga kasyna: 1%.</p>
        </div>
        <div class="game-stage" id="d-stage">
          <div class="recent-results"></div>
          <div class="dice-stage">
            <div>
              <div class="dice-track">
                <div class="dice-rail" id="d-rail">
                  <div class="seg-l"></div><div class="seg-r"></div>
                  <div class="dice-handle" id="d-handle"></div>
                  <div class="dice-marker hidden" id="d-marker"><div class="die"><span id="d-roll-val">0</span></div></div>
                  <input type="range" id="d-range" min="2" max="98" step="0.5" aria-label="Próg">
                </div>
              </div>
              <div class="dice-labels"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>
              <div class="dice-read" id="d-read" aria-live="polite"><span class="dr-val">–</span><span class="dr-tag"></span></div>
            </div>
            <div class="dice-stats">
              <div class="field" style="margin:0"><label for="d-mult">Mnożnik</label><div class="input-wrap"><input class="input" id="d-mult" type="number" step="0.0001" min="1.0102" max="49.5"><span class="suffix muted" style="font-weight:700">×</span></div></div>
              <div class="field" style="margin:0"><label id="d-tlabel" for="d-target">Próg</label><input class="input" id="d-target" type="number" step="0.01" min="2" max="98"></div>
              <div class="field" style="margin:0"><label for="d-chance">Szansa wygranej</label><div class="input-wrap"><input class="input" id="d-chance" type="number" step="0.01" min="1" max="98"><span class="suffix muted" style="font-weight:700">%</span></div></div>
            </div>
          </div>
        </div>
      </div>
      ${gameFooter('Kości', 'dice')}`;

    const getBet = wireBet(view, 'd-bet', 'dice');
    const range = $('#d-range'), mult = $('#d-mult'), tIn = $('#d-target'), cIn = $('#d-chance');
    const clampT = (t) => Math.min(98, Math.max(2, Math.round(t * 100) / 100));

    function sync(skip) {
      target = clampT(target);
      const p = diceParams(target, mode);
      store.set('dice.mode', mode); store.set('dice.target', target);
      if (skip !== 'range') range.value = target;
      if (skip !== 'target') tIn.value = p.target.toFixed(2);
      if (skip !== 'mult') mult.value = p.multiplier.toFixed(4);
      if (skip !== 'chance') cIn.value = p.chance.toFixed(2);
      $('#d-tlabel').textContent = mode === 'under' ? 'Rzut poniżej' : 'Rzut powyżej';
      const pct = target;
      const green = 'var(--green)', red = 'var(--red)';
      $('.seg-l').style.cssText = `width:${pct}%;background:${mode === 'under' ? green : red}`;
      $('.seg-r').style.cssText = `width:${100 - pct}%;background:${mode === 'under' ? red : green}`;
      $('#d-handle').style.left = pct + '%';
      $$('#d-mode button').forEach((b) => b.classList.toggle('active', b.dataset.m === mode));
      $('#d-profit').innerHTML = amt(Math.floor(getBet() * p.multiplier));
    }
    range.oninput = () => { target = +range.value; sync('range'); };
    tIn.oninput = () => { if (tIn.value !== '') { target = +tIn.value; sync('target'); } };
    cIn.oninput = () => {
      const c = +cIn.value;
      if (!c) return;
      target = mode === 'under' ? c : 99.99 - c;
      sync('chance');
    };
    mult.oninput = () => {
      const m = +mult.value;
      if (!m || m <= 1) return;
      const c = 99 / m;
      target = mode === 'under' ? c : 99.99 - c;
      sync('mult');
    };
    [tIn, cIn, mult].forEach((el) => (el.onblur = () => sync()));
    $$('#d-mode button').forEach((b) => (b.onclick = () => {
      if (b.dataset.m === mode) return;
      mode = b.dataset.m;
      target = 100 - target; // odwrócenie zachowuje szansę
      sync();
    }));
    $('#d-bet').addEventListener('input', () => sync());
    sync();

    // szybkie animacje: własny przełącznik gry, a dopóki gracz go nie ruszy – ustawienie z profilu
    const fastEl = $('#d-fast');
    fastEl.checked = typeof FX !== 'undefined' ? FX.fast('dk.dice.fast') : store.get('dice.fast', false);
    fastEl.onchange = () => store.set('dice.fast', fastEl.checked);
    // oprawa rzutu (js/fx/games/dice.js, GSAP); bez niej – dotychczasowa animacja CSS
    let pres = null;
    const presReady = typeof FX !== 'undefined' ? FX.game('dice').then((m) => {
      if (m && $('#d-stage')) pres = m.createDice({ stage: $('#d-stage'), rail: $('#d-rail'), marker: $('#d-marker'), val: $('#d-roll-val'), read: $('#d-read') });
    }) : Promise.resolve();
    onLeave(() => pres?.reset());

    const btn = $('#d-roll');
    let busy = false;
    btn.onclick = async () => {
      if (busy || !requireLogin()) return;
      busy = true; btn.disabled = true;
      try {
        Sound.play('dice');
        const r = await api('/games/dice/roll', { amount: getBet() / 100, target, mode });
        await presReady;
        if (pres) {
          // wynik z serwera → przelot kostki → saldo i historia po wylądowaniu → efekty wygranej
          await pres.roll(r, { mode, target });
          if (!btn.isConnected) { setUser(r.user); return; }   // wyjście w trakcie rzutu
          setUser(r.user);
          pushRecent($('#d-stage'), r.roll.toFixed(2).replace('.', ','), r.payout > r.bet);
          pres.celebrate(r);
          return;
        }
        Sound.later(1050, r.won ? 'win' : 'lose');
        const m = $('#d-marker'), val = $('#d-roll-val');
        const from = parseFloat(val.textContent.replace(',', '.')) || 50;
        m.classList.remove('hidden', 'win', 'lose');
        m.style.left = r.roll + '%';
        // liczba „jedzie” razem ze znacznikiem; kolor wyniku, saldo i historia – dopiero gdy znacznik dojedzie
        const t0 = performance.now(), DUR = 1150;
        const roll = (ts) => {
          if (!val.isConnected) return;
          const f = Math.min(1, (ts - t0) / DUR), e = 1 - Math.pow(1 - f, 3);
          val.textContent = (from + (r.roll - from) * e).toFixed(2).replace('.', ',');
          if (f < 1) requestAnimationFrame(roll);
        };
        requestAnimationFrame(roll);
        await new Promise((res) => setTimeout(res, DUR - 100));
        m.classList.add(r.won ? 'win' : 'lose');
        val.textContent = r.roll.toFixed(2).replace('.', ',');
        setUser(r.user);
        pushRecent($('#d-stage'), r.roll.toFixed(2).replace('.', ','), r.won);
      } catch (e) {
        toast(e.message, 'err');
      } finally {
        setTimeout(() => { busy = false; btn.disabled = false; }, 300);
      }
    };
  });

  // ───────────────────────── PLINKO ─────────────────────────
  const PLINKO_RISKS = {
    low: { name: 'Niskie', c0: [178, 24, 48], c1: [255, 166, 43] },
    medium: { name: 'Średnie', c0: [140, 16, 70], c1: [255, 214, 74] },
    high: { name: 'Wysokie', c0: [88, 28, 168], c1: [255, 92, 214] },
    expert: { name: 'Ekspert', c0: [110, 8, 8], c1: [255, 232, 80] },
  };
  /** Krótki zapis mnożnika na przegródce: 0,3 · 5,4 · 41 · 1,2K. */
  function plinkoLabel(m) {
    if (m >= 1000) return (Math.round(m / 100) / 10).toLocaleString('pl-PL') + 'K';
    if (m >= 10) return Math.round(m).toLocaleString('pl-PL');
    return m.toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }

  route('plinko', (view) => {
    const tables = state.config.plinkoTables;
    let risk = store.get('plinko.risk', 'low');
    let rows = store.get('plinko.rows', 16);
    if (!tables?.[risk]?.[rows]) { risk = 'low'; rows = 16; }

    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="seg" id="pk-mode"><button data-m="manual" class="active">Ręcznie</button><button data-m="auto">Auto</button></div>
          ${betField('pk-bet', 'plinko')}
          <div class="field" style="margin:0"><label for="pk-risk">Poziom ryzyka</label>
            <select class="select" id="pk-risk">${Object.entries(PLINKO_RISKS).map(([k, r]) => `<option value="${k}">${r.name}</option>`).join('')}</select></div>
          <div class="field" style="margin:0"><label for="pk-rows">Rzędy</label>
            <select class="select" id="pk-rows">${[8, 9, 10, 11, 12, 13, 14, 15, 16].map((n) => `<option value="${n}">${n}</option>`).join('')}</select></div>
          <div id="pk-auto" class="hidden" style="display:flex;flex-direction:column;gap:12px">
            <div class="field" style="margin:0"><label for="pk-count">Liczba kulek</label>
              <select class="select" id="pk-count">
                ${[10, 25, 50, 100, 250, 0].map((n) => `<option value="${n}">${n === 0 ? '∞ (do zatrzymania)' : n}</option>`).join('')}
              </select></div>
            <div class="field" style="margin:0"><label for="pk-stopwin">Zatrzymaj przy wygranej od <span class="dim">puste = nie</span></label>
              <div class="input-wrap"><input class="input" id="pk-stopwin" type="number" min="0" step="any" placeholder="np. 50"><span class="suffix">${coin()}</span></div></div>
            <div class="field" style="margin:0"><label for="pk-stoplow">Minimalne saldo po odjęciu następnej stawki <span class="dim">puste = nie</span></label>
              <div class="input-wrap"><input class="input" id="pk-stoplow" type="number" min="0" step="any" placeholder="np. 20"><span class="suffix">${coin()}</span></div></div>
          </div>
          <button class="btn btn-green btn-lg btn-block" id="pk-drop">${I.plinko}Zrzuć kulkę</button>
          <div class="stat-pill hidden" id="pk-autostat"><span class="muted">Auto</span><span id="pk-autoinfo"></span></div>
          <p class="dim" style="font-size:13px;margin:0">Kulka odbija się od kołków i wpada do przegródki z mnożnikiem. Im wyższe ryzyko i więcej rzędów, tym większe skrajne wygrane i mniejsze w środku. Zwrot ≈ 98–99%. Na niskim ryzyku większość kulek oddaje co najmniej stawkę, na eksperckim rzadko – ale skrajne przegródki płacą nawet 6666×. Możesz zrzucać wiele kulek naraz.</p>
        </div>
        <div class="game-stage" id="pk-stage">
          <div class="recent-results"></div>
          <div class="plinko-stage" id="pk-wrap">
            <canvas id="pk-canvas"></canvas>
            <div class="plinko-slots" id="pk-slots"></div>
          </div>
        </div>
      </div>
      ${gameFooter('Plinko', 'plinko')}`;

    const getBet = wireBet(view, 'pk-bet', 'plinko');
    const riskSel = $('#pk-risk'), rowsSel = $('#pk-rows'), btn = $('#pk-drop'), stage = $('#pk-stage');
    const wrap = $('#pk-wrap'), canvas = $('#pk-canvas'), slotsEl = $('#pk-slots');
    const ctx = canvas.getContext('2d');
    riskSel.value = risk; rowsSel.value = rows;

    let alive = true, raf = 0, mode = 'manual', auto = null;
    let balls = [], glow = new Map(), inFlight = 0, pending = 0;
    let L = null;                                  // geometria planszy
    const timers = [];
    const wait = (ms) => new Promise((res) => timers.push(setTimeout(res, ms)));
    // oprawa 3D (kołki, żarząca się kulka, wybuchy w przegródkach) – przy włączonych efektach i z WebGL;
    // bez niej zostaje plansza 2D
    let GL = null, lastWinFx = 0;
    if (typeof FX !== 'undefined' && FX.level() !== 'off') FX.game('plinko').then((m) => {
      if (!m || !alive) return;
      GL = m.createPlinko({ wrap, base: canvas });
      if (GL) { wrap.fxPlinko = GL; if (L) GL.layout(L, pegX, pegY); draw(performance.now()); }
    }).catch(() => {});
    onLeave(() => {
      alive = false; auto = null;
      GL?.dispose(); GL = null;
      cancelAnimationFrame(raf); timers.forEach(clearTimeout); ro.disconnect();
    });

    // ── geometria ──
    function layout() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = Math.min(wrap.clientWidth - 24, 760);
      const n = rows;
      const s = Math.max(14, Math.min(W / (n + 2.2), 560 / (n * 0.92 + 1.6), 58));    // odstęp kołków
      const h = s * 0.92;                                                              // odstęp rzędów
      const top = s * 0.9;
      const width = Math.round(s * (n + 2.2)), height = Math.round(top + (n - 1) * h + s * 0.55);
      canvas.width = width * dpr; canvas.height = height * dpr;
      canvas.style.width = width + 'px'; canvas.style.height = height + 'px';
      L = { dpr, s, h, top, cx: width / 2, width, height, n, pegR: Math.max(2, Math.min(s * 0.1, 4.6)), ballR: Math.max(4, Math.min(s * 0.24, 10)) };
      slotsEl.style.width = (s * (n + 1)) + 'px';
      slotsEl.style.setProperty('--slot-font', Math.max(10, Math.min(s * 0.42, 15)) + 'px');   // min. 10 px – czytelne także na telefonie
      GL?.layout(L, pegX, pegY);
      drawSlots();
      draw(performance.now());
    }
    const pegX = (r, j) => L.cx + (j - (r + 2) / 2) * L.s;
    const pegY = (r) => L.top + r * L.h;

    function slotColor(k) {
      const n = rows, d = Math.abs(k - n / 2) / (n / 2);
      const { c0, c1 } = PLINKO_RISKS[risk];
      const t = Math.pow(d, 0.85);
      const c = c0.map((v, i) => Math.round(v + (c1[i] - v) * t));
      const light = (c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114) > 150;
      return { bg: `rgb(${c.join(',')})`, fg: light ? '#1a0b0f' : '#fff' };
    }
    function drawSlots() {
      const mults = tables[risk][rows];
      slotsEl.innerHTML = mults.map((m, k) => {
        const c = slotColor(k);
        return `<div class="pk-slot" data-k="${k}" style="--pk-bg:${c.bg};--pk-fg:${c.fg}" title="${m.toLocaleString('pl-PL')}×">${plinkoLabel(m)}</div>`;
      }).join('');
    }

    // ── rysowanie ──
    function draw(now) {
      if (!L) return;
      if (GL?.ok()) { GL.draw(balls.map((b) => ballPos(b, now)).filter(Boolean), glow, now); return; }
      ctx.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
      ctx.clearRect(0, 0, L.width, L.height);
      for (let r = 0; r < L.n; r++) {
        for (let j = 0; j < r + 3; j++) {
          const x = pegX(r, j), y = pegY(r);
          const g = glow.get(r * 100 + j);
          const a = g ? Math.max(0, 1 - (now - g) / 380) : 0;
          if (a > 0) {
            ctx.fillStyle = `rgba(255,120,90,${0.35 * a})`;
            ctx.beginPath(); ctx.arc(x, y, L.pegR * (2.2 + a), 0, Math.PI * 2); ctx.fill();
          } else if (g) glow.delete(r * 100 + j);
          ctx.fillStyle = a > 0 ? '#ffd7c9' : '#e8e4ee';
          ctx.beginPath(); ctx.arc(x, y, L.pegR, 0, Math.PI * 2); ctx.fill();
        }
      }
      for (const b of balls) {
        const p = ballPos(b, now);
        if (!p) continue;
        const R = L.ballR;
        ctx.fillStyle = 'rgba(0,0,0,.35)';
        ctx.beginPath(); ctx.arc(p.x + R * 0.25, p.y + R * 0.35, R, 0, Math.PI * 2); ctx.fill();
        const g = ctx.createRadialGradient(p.x - R * 0.35, p.y - R * 0.4, R * 0.1, p.x, p.y, R);
        g.addColorStop(0, '#ffb4a6'); g.addColorStop(0.55, '#ff2d4a'); g.addColorStop(1, '#9a0a22');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.fill();
      }
    }
    function loop(now) {
      raf = 0;
      if (!alive) return;
      const count = balls.length;
      balls = balls.filter((b) => !b.landed);
      for (const b of balls) step(b, now);
      draw(now);
      if (balls.length || glow.size || (GL?.ok() && GL.busy())) raf = requestAnimationFrame(loop);
      if (balls.length !== count) setControls();
    }
    const kick = () => { if (!raf && alive) raf = requestAnimationFrame(loop); };

    // ── ruch kulki: skoki między kołkami ──
    const STEP_MS = 165, FIRST_MS = 260;
    /** Punkt styku kulki z kołkiem w rzędzie r (r = n oznacza dno – środek przegródki). */
    function contact(b, r) {
      if (r >= L.n) return { x: L.cx + (b.rights[L.n] - L.n / 2) * L.s, y: L.height - L.ballR * 0.6 };
      return { x: L.cx + (b.rights[r] - r / 2) * L.s, y: pegY(r) - L.pegR - L.ballR * 0.9 };
    }
    function ballPos(b, now) {
      const t = now - b.t0;
      if (t < FIRST_MS) {                              // swobodny spadek na pierwszy kołek
        const u = t / FIRST_MS, c = contact(b, 0);
        return { x: c.x + b.jitter * (1 - u), y: -L.ballR + (c.y + L.ballR) * u * u };
      }
      const k = (t - FIRST_MS) / STEP_MS;
      const r = Math.min(Math.floor(k), L.n);
      if (r >= L.n) return contact(b, L.n);
      const u = k - r, a = contact(b, r), c = contact(b, r + 1);
      const hop = L.h * (0.32 + b.bounce * 0.1);
      return { x: a.x + (c.x - a.x) * u, y: a.y + (c.y - a.y) * u * u - hop * 4 * u * (1 - u) * (1 - u * 0.4) };
    }
    function step(b, now) {
      const t = now - b.t0;
      const hits = t < FIRST_MS ? 0 : Math.min(L.n, Math.floor((t - FIRST_MS) / STEP_MS) + 1);
      while (b.hit < hits) {                           // kolejne uderzenia w kołki
        const r = b.hit++;
        glow.set(r * 100 + b.rights[r] + 1, now);
        GL?.hit(r, b.rights[r] + 1, pegX(r, b.rights[r] + 1), pegY(r), r / L.n);
        Sound.play('peg', r / L.n);
      }
      if (t >= FIRST_MS + L.n * STEP_MS) land(b);
    }
    function updateBalance() {
      // W saldzie drugiej kulki może już być wypłata z pierwszej, której odpowiedź jeszcze nie dotarła.
      if (inFlight || !alive || !App.betUser()) return;
      if (pending > 0) showBalance(App.betUser().balance - pending);
      else App.revealBalance();
    }
    function land(b) {
      b.landed = true;
      const el = $(`.pk-slot[data-k="${b.r.slot}"]`, slotsEl);
      if (el) { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }
      Sound.play('plinkoLand', b.r.multiplier);
      pending -= b.r.payout;
      updateBalance();
      const m = Number(b.r.multiplier);
      pushRecent(stage, `${plinkoLabel(m)}×`, m > 1);
      // wybuch w przegródce (siła wg mnożnika); od 2× monety do salda, od 15× ekran wielkiej wygranej.
      // Drobne wygrane przy wielu kulkach naraz nie przerywają się nawzajem (co najwyżej jedna na 0,7 s).
      GL?.land(contact(b, L.n).x, m);
      const big = m >= FX_BIG();
      if (el && b.r.payout > b.r.bet && m >= 2 && typeof FX !== 'undefined' && FX.enabled() && (big || performance.now() - lastWinFx > 700)) {
        lastWinFx = performance.now();
        FX.win({ payout: b.r.payout, bet: b.r.bet, el }).then(() => { if (alive) FX.toBalance({ from: el, payout: b.r.payout, bet: b.r.bet }); });
      }
    }
    const FX_BIG = () => (typeof FX !== 'undefined' ? FX.BIG : 15);

    // ── sterowanie ──
    function setControls() {
      const busy = balls.length > 0 || inFlight > 0 || !!auto;
      riskSel.disabled = rowsSel.disabled = busy;
      $$('#pk-mode button, #pk-count, #pk-stopwin, #pk-stoplow').forEach((el) => (el.disabled = !!auto));
      $('#pk-bet').disabled = !!auto;
      if (auto) {
        btn.className = 'btn btn-red btn-lg btn-block';
        btn.textContent = auto.stopping ? 'Zatrzymuję…' : 'Zatrzymaj auto';
        btn.disabled = auto.stopping;
      } else {
        btn.className = 'btn btn-green btn-lg btn-block';
        btn.innerHTML = mode === 'auto' ? `${I.plinko}Start auto` : `${I.plinko}Zrzuć kulkę`;
        btn.disabled = inFlight >= 3 || balls.length >= 20;
      }
    }
    riskSel.onchange = () => { risk = riskSel.value; store.set('plinko.risk', risk); drawSlots(); };
    rowsSel.onchange = () => { rows = +rowsSel.value; store.set('plinko.rows', rows); glow.clear(); layout(); };
    $$('#pk-mode button').forEach((b) => (b.onclick = () => {
      if (auto) return;
      mode = b.dataset.m;
      $$('#pk-mode button').forEach((x) => x.classList.toggle('active', x === b));
      $('#pk-auto').classList.toggle('hidden', mode !== 'auto');
      setControls();
    }));

    /** Jedna kulka: zakład na serwerze, potem animacja. Zwraca wynik albo null przy błędzie. */
    async function dropOnce() {
      inFlight++; setControls();
      let r;
      try {
        r = await api('/games/plinko/drop', { amount: getBet() / 100, risk, rows });
      } catch (e) {
        toast(e.message, 'err'); return null;
      } finally {
        inFlight--;
        if (alive && !r) { updateBalance(); setControls(); }
      }
      if (!alive) return null;
      pending += r.payout;
      updateBalance();
      Sound.play('chip');
      const rights = [0];
      r.path.forEach((d, i) => rights.push(rights[i] + d));
      balls.push({ r, rights, t0: performance.now(), hit: 0, jitter: (Math.random() - 0.5) * L.s * 0.3, bounce: Math.random() });
      kick(); setControls();
      return r;
    }

    async function runAuto() {
      const total = +$('#pk-count').value;
      const stopWin = Math.round((parseFloat($('#pk-stopwin').value) || 0) * 100);
      const stopLow = Math.round((parseFloat($('#pk-stoplow').value) || 0) * 100);
      // Stop blokuje ponowny start do końca wysłanego rzutu lub przerwy między kulkami.
      const stats = { done: 0, profit: 0, stopping: false };
      auto = stats;
      $('#pk-autostat').classList.remove('hidden');
      setControls();
      let reason = 'Auto zakończone';
      const info = () => { $('#pk-autoinfo').innerHTML = `${stats.done}${total ? ' / ' + total : ''} · bilans <span class="${stats.profit >= 0 ? 'pos' : 'neg'}">${stats.profit >= 0 ? '+' : ''}${fmt(stats.profit)}</span>`; };
      info();
      while (alive && !stats.stopping) {
        if (total && stats.done >= total) { reason = `Auto zakończone: ${total} kulek`; break; }
        if (stopLow && (App.betUser()?.balance ?? 0) - pending - getBet() < stopLow) { reason = 'Zatrzymano grę, bo kolejna stawka obniżyłaby saldo poniżej limitu'; break; }
        const r = await dropOnce();
        if (!r) { reason = 'Auto przerwane'; break; }
        stats.done++; stats.profit += r.payout - r.bet;
        info();
        if (stopWin && r.payout >= stopWin) { reason = `Auto zatrzymane: wygrana ${fmt(r.payout)} ŻK`; break; }
        if (!stats.stopping) await wait(420);
      }
      if (!alive) return;
      if (stats.stopping) reason = 'Auto zatrzymane';
      toast(`${reason}${stats.done ? ` (${stats.done} ${stats.done === 1 ? 'kulka' : 'kulek'}, bilans ${stats.profit >= 0 ? '+' : ''}${fmt(stats.profit)} ŻK)` : ''}`, 'ok');
      auto = null;
      setControls();
    }

    btn.onclick = () => {
      if (!requireLogin()) return;
      if (auto) { auto.stopping = true; setControls(); return; }
      if (mode === 'auto') runAuto(); else dropOnce();
    };

    const ro = new ResizeObserver(() => { if (alive) layout(); });
    ro.observe(wrap);
    layout();
    setControls();
  });

  const fmtX2 = (m) => Number(m).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '×';

  // ───────────────────────── MINY ─────────────────────────
  const GEM_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M16 9h32l12 16-28 32L4 25z" fill="#ff3b63"/><path d="M16 9l7 16h18l7-16z" fill="#ff8aa0"/><path d="M4 25h56L32 57z" fill="#c8123d"/><path d="M23 25l9 32 9-32z" fill="#e8264f"/><path d="M16 9L4 25h19zM48 9l12 16H41z" fill="#ff6283"/><path d="M20 13l4 8" stroke="#fff" stroke-width="2.5" stroke-linecap="round" opacity=".7"/></svg>`;
  const BOMB_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="28" cy="38" r="19" fill="#22222b"/><circle cx="28" cy="38" r="19" fill="none" stroke="#000" stroke-width="2"/><circle cx="21" cy="31" r="6" fill="#fff" opacity=".22"/><rect x="35" y="14" width="11" height="11" rx="2" transform="rotate(45 40.5 19.5)" fill="#454552"/><path d="M44 15c4-7 11-7 13-2" stroke="#d6b05a" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="57" cy="12" r="5" fill="#ff9f1a"/><circle cx="57" cy="12" r="2.4" fill="#fff6b0"/></svg>`;
  const minesMult = (m, k) => {
    if (k <= 0) return 1;
    let r = 0.99;
    for (let i = 0; i < k; i++) r *= (25 - i) / (25 - m - i);
    return Math.floor(r * 100 + 1e-9) / 100;
  };
  route('mines', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${betField('mn-bet', 'mines')}
          <div class="field" style="margin:0">
            <label><span>Miny</span><span>Kryształy</span></label>
            <div class="range-box"><b id="mn-m">3</b><input type="range" id="mn-range" min="1" max="24" step="1" aria-label="Liczba min"><b id="mn-g">22</b></div>
          </div>
          <button class="btn btn-green btn-lg btn-block" id="mn-btn">${I.bomb}Graj</button>
          <button class="btn btn-block" id="mn-rand" disabled>${I.shuffle}Losowe pole</button>
          <div class="field" style="margin:0">
            <label><span>Wypłata teraz (<span id="mn-mult">1,00×</span>)</span><span class="dim" id="mn-next"></span></label>
            <div class="stat-pill"><span id="mn-profit">${amt(0)}</span></div>
          </div>
          <p class="dim" style="font-size:13px;margin:0">Odkrywaj pola z kryształami. Każdy kryształ podnosi mnożnik – wypłać, zanim trafisz na bombę. Więcej min = większe mnożniki. Przewaga kasyna: 1%.</p>
        </div>
        <div class="game-stage" id="mn-stage">
          <div class="mines-wrap">
            <div class="mines-grid" id="mn-grid">${Array.from({ length: 25 }, (_, i) => `<button class="mt" data-i="${i}" aria-label="Pole ${i + 1}"></button>`).join('')}</div>
            <div class="mines-foot"><span class="pill" id="mn-max">Maks. mnożnik –</span></div>
          </div>
        </div>
      </div>
      ${gameFooter('Miny', 'mines')}`;

    const getBet = wireBet(view, 'mn-bet', 'mines');
    const range = $('#mn-range'), btn = $('#mn-btn'), rand = $('#mn-rand'), grid = $('#mn-grid'), stage = $('#mn-stage');
    range.value = store.get('mines.count', 3);
    let game = null, busy = false, shown = new Set();
    // oprawa odkrywania (js/fx/games/picks.js); bez niej – dotychczasowe animacje CSS
    let P = null;
    if (typeof FX !== 'undefined') FX.game('picks').then((m) => { if (m && grid.isConnected) P = m.createPicks({ stage, board: grid, kind: 'mines', pill: $('#mn-profit').parentElement }); });
    onLeave(() => P?.reset());

    const running = () => game?.status === 'running';
    function drawSetup() {
      const m = +range.value;
      $('#mn-m').textContent = m;
      $('#mn-g').textContent = 25 - m;
      if (!running()) $('#mn-max').textContent = `Maks. mnożnik ${fmtX2(minesMult(m, 25 - m))}`;
    }
    range.oninput = () => { store.set('mines.count', +range.value); drawSetup(); };

    function draw() {
      const g = game;
      const over = g && g.status !== 'running';
      const revealed = new Set(g?.revealed || []);
      const mines = new Set(g?.mineTiles || []);
      $$('.mt', grid).forEach((t) => {
        const i = +t.dataset.i;
        let cls = 'mt', html = '';
        if (g && revealed.has(i)) {
          if (g.hit === i) { cls += ' show bomb hit'; html = BOMB_SVG; } else { cls += ' show gem'; html = GEM_SVG; }
        } else if (over && g.mineTiles) {
          if (mines.has(i)) { cls += ' show bomb dim'; html = BOMB_SVG; } else { cls += ' show gem dim'; html = GEM_SVG; }
        }
        if (g && revealed.has(i) && !shown.has(i)) cls += ' pop';
        if (running() && !revealed.has(i)) cls += ' live';
        t.className = cls;
        t.innerHTML = html;
      });
      shown = new Set(g?.revealed || []);
      const mult = g ? Number(g.multiplier) : 1;
      $('#mn-mult').textContent = fmtX2(g && g.status !== 'lost' ? mult : 1);
      $('#mn-profit').innerHTML = amt(g && g.status !== 'lost' && g.safe > 0 ? Math.floor(g.bet * mult) : 0);
      $('#mn-next').textContent = running() && g.nextMultiplier ? `następne: ${fmtX2(g.nextMultiplier)}` : '';
      if (running()) $('#mn-max').textContent = `Maks. mnożnik ${fmtX2(g.maxMultiplier)}`;
      setButtons();
    }
    function setButtons() {
      const run = running();
      btn.classList.toggle('btn-green', !run);
      btn.classList.toggle('btn-orange', run);
      if (run) {
        btn.innerHTML = game.safe > 0 ? `Wypłać ${amt(Math.floor(game.bet * Number(game.multiplier)))}` : 'Odkryj pierwsze pole';
        btn.disabled = busy || game.safe === 0;
      } else {
        btn.innerHTML = `${I.bomb}Graj`;
        btn.disabled = busy;
      }
      rand.disabled = busy || !run;
      range.disabled = run;
      $('#mn-bet').disabled = run;
    }

    const tileAt = (i) => grid.querySelector(`.mt[data-i="${i}"]`);
    async function finished(r) {
      if (r.game.status === 'cashed') {
        // wypłata: zebrane klejnoty rozbłyskują po kolei, potem saldo, wynik i wspólne efekty wygranej
        // reszta planszy wjeżdża od razu (bez mignięcia pełnej planszy przed kaskadą)
        if (P) { P.cascade($$('.mt.dim', grid)); await P.collect((r.game.revealed || []).map(tileAt).filter(Boolean)); }
        if (!grid.isConnected) { setUser(r.user); return; }   // wyjście w trakcie: saldo i tak się aktualizuje
        setUser(r.user);
        resultPop(stage, { mult: Number(r.game.multiplier), payout: r.game.payout, bet: r.game.bet, kind: r.game.payout > r.game.bet ? 'win' : 'push' });
        pushRecent(stage, fmtX2(r.game.multiplier), r.game.payout > r.game.bet);
      } else if (r.game.status === 'lost') {
        setUser(r.user);
        Sound.play('bomb');
        if (P) { P.boom(tileAt(r.game.hit)); P.cascade($$('.mt.dim', grid), tileAt(r.game.hit)); }
        else { stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake'); }
      }
    }

    async function act(path, body) {
      if (busy) return null;
      busy = true; setButtons();
      try {
        const r = await api(path, body);
        game = r.game;
        draw();
        if (path.endsWith('/reveal') && game && game.status !== 'lost') {
          Sound.play('gem', game.safe);
          P?.reveal(tileAt(body.tile), { step: game.safe, mult: game.multiplier });
        }
        if (path.endsWith('/start')) Sound.play('chip');
        if (game && game.status !== 'running') await finished(r);
        return r;
      } catch (e) {
        toast(e.message, 'err');
        return null;
      } finally {
        busy = false; if (grid.isConnected) setButtons();
      }
    }

    btn.onclick = async () => {
      if (!requireLogin()) return;
      if (running()) return act('/games/mines/cashout', {});
      clearPop(stage);
      shown = new Set();
      const r = await act('/games/mines/start', { amount: getBet() / 100, mines: +range.value });
      if (r) setUser(r.user);
    };
    grid.onclick = (e) => {
      const t = e.target.closest('.mt');
      if (!t) return;
      if (!running()) { if (requireLogin()) toast('Ustaw stawkę i kliknij „Graj”'); return; }
      if ((game.revealed || []).includes(+t.dataset.i)) return;
      act('/games/mines/reveal', { tile: +t.dataset.i });
    };
    rand.onclick = () => {
      if (!running()) return;
      const free = [...Array(25).keys()].filter((i) => !(game.revealed || []).includes(i));
      act('/games/mines/reveal', { tile: free[Math.floor(Math.random() * free.length)] });
    };

    drawSetup();
    draw();
    if (state.user) {
      api('/games/mines').then((r) => {
        if (r.game && r.game.status === 'running') {
          game = r.game; shown = new Set(game.revealed); range.value = game.mines; drawSetup(); draw();
        }
      }).catch(() => {});
    }
  });

  // ───────────────────────── DIABELSKA WIEŻA ─────────────────────────
  const TOWER_DIFFS = {
    easy: { name: 'Łatwy', cols: 4, traps: 1 },
    medium: { name: 'Średni', cols: 3, traps: 1 },
    hard: { name: 'Trudny', cols: 2, traps: 1 },
    expert: { name: 'Ekspert', cols: 3, traps: 2 },
    master: { name: 'Mistrz', cols: 4, traps: 3 },
  };
  const towerMults = (cols, traps) => {
    const out = [];
    let r = 0.99;
    for (let i = 1; i <= 9; i++) { r *= cols / (cols - traps); out.push(Math.floor(r * 100 + 1e-9) / 100); }
    return out;
  };
  const SKULL_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 6C18 6 9 16 9 29c0 8 4 13 9 16v9h28v-9c5-3 9-8 9-16C55 16 46 6 32 6z" fill="#f1e7d6"/><circle cx="23" cy="30" r="6.5" fill="#2a0a14"/><circle cx="41" cy="30" r="6.5" fill="#2a0a14"/><circle cx="23" cy="30" r="2" fill="#ff3b55"/><circle cx="41" cy="30" r="2" fill="#ff3b55"/><path d="M32 37l-4 7h8z" fill="#2a0a14"/><path d="M25 54v-7M32 54v-7M39 54v-7" stroke="#2a0a14" stroke-width="3"/></svg>`;
  const DEVIL_SVG = `<svg viewBox="0 0 120 100" aria-hidden="true">
    <path d="M30 40C18 26 18 10 24 2c2 14 10 22 20 26z" fill="#ff3b55"/><path d="M90 40c12-14 12-30 6-38-2 14-10 22-20 26z" fill="#ff3b55"/>
    <ellipse cx="60" cy="56" rx="36" ry="34" fill="#d1153a"/><ellipse cx="60" cy="60" rx="30" ry="26" fill="#e8264f"/>
    <path d="M38 48l14 6M82 48l-14 6" stroke="#2a0a14" stroke-width="4" stroke-linecap="round"/>
    <ellipse cx="46" cy="60" rx="6" ry="7" fill="#fff6b0"/><ellipse cx="74" cy="60" rx="6" ry="7" fill="#fff6b0"/>
    <circle cx="47" cy="61" r="3" fill="#2a0a14"/><circle cx="73" cy="61" r="3" fill="#2a0a14"/>
    <path d="M42 74q18 14 36 0" stroke="#2a0a14" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M48 77l3 6 3-5M66 78l3 5 3-6" fill="#fff"/></svg>`;

  route('tower', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${betField('tw-bet', 'tower')}
          <div class="field" style="margin:0"><label for="tw-diff">Poziom trudności</label>
            <select class="select" id="tw-diff">${Object.entries(TOWER_DIFFS).map(([k, d]) =>
              `<option value="${k}">${d.name} – ${d.cols} ${d.cols === 2 ? 'pola' : 'pola'}, ${d.traps} ${d.traps === 1 ? 'pułapka' : 'pułapki'}</option>`).join('')}</select></div>
          <button class="btn btn-green btn-lg btn-block" id="tw-btn">${I.tower}Graj</button>
          <button class="btn btn-block" id="tw-rand" disabled>${I.shuffle}Losowe pole</button>
          <div class="field" style="margin:0">
            <label><span>Wypłata teraz (<span id="tw-mult">1,00×</span>)</span><span class="dim" id="tw-next"></span></label>
            <div class="stat-pill"><span id="tw-profit">${amt(0)}</span></div>
          </div>
          <p class="dim" style="font-size:13px;margin:0">Wspinaj się na szczyt Wieży. Na każdym piętrze wybierz jedno pole – żeton prowadzi wyżej, czaszka kończy grę. Wypłać w dowolnym momencie. Przewaga kasyna: 1%.</p>
        </div>
        <div class="game-stage" id="tw-stage">
          <div class="recent-results"></div>
          <div class="tower-scene">
            <div class="tower-devil">${DEVIL_SVG}<i class="flame f1"></i><i class="flame f2"></i><i class="flame f3"></i></div>
            <div class="tower" id="tw-tower"></div>
          </div>
        </div>
      </div>
      ${gameFooter('Wieża', 'tower')}`;

    const getBet = wireBet(view, 'tw-bet', 'tower');
    const diffSel = $('#tw-diff'), btn = $('#tw-btn'), rand = $('#tw-rand'), tower = $('#tw-tower'), stage = $('#tw-stage');
    diffSel.value = store.get('tower.diff', 'medium');
    if (!TOWER_DIFFS[diffSel.value]) diffSel.value = 'medium';
    let game = null, busy = false, shownLevel = 0;
    const running = () => game?.status === 'running';
    // oprawa wspinaczki (js/fx/games/picks.js); bez niej – dotychczasowe animacje CSS
    let P = null;
    if (typeof FX !== 'undefined') FX.game('picks').then((m) => { if (m && tower.isConnected) P = m.createPicks({ stage, board: tower, kind: 'tower', pill: $('#tw-profit').parentElement, devil: $('.tower-devil', view) }); });
    onLeave(() => P?.reset());
    const tileAt = (r, c) => tower.querySelector(`.tw-tile[data-r="${r}"][data-c="${c}"]`);

    function draw() {
      const g = game;
      const d = g ? { cols: g.cols, traps: g.traps } : TOWER_DIFFS[diffSel.value];
      const mults = g ? g.multipliers.map(Number) : towerMults(d.cols, d.traps);
      const picks = g?.picks || [];
      const over = g && g.status !== 'running';
      const level = g ? g.level : 0;              // liczba zaliczonych pięter
      const lostRow = g?.status === 'lost' ? picks.length - 1 : -1;
      let html = '';
      for (let r = 8; r >= 0; r--) {
        const active = running() && r === level;
        html += `<div class="tw-row ${active ? 'active' : ''} ${r < level ? 'passed' : ''}" data-r="${r}">`;
        for (let c = 0; c < d.cols; c++) {
          let cls = 'tw-tile', inner = `<span class="tw-x">${fmtX2(mults[r])}</span>`;
          const picked = picks[r] === c;
          const trap = over && g.layout && g.layout[r].includes(c);
          if (picked && r === lostRow) { cls += ' trap hit'; inner = SKULL_SVG; }
          else if (picked) { cls += ' safe'; inner = coin(); }
          else if (over && g.layout) { cls += trap ? ' trap dim' : ' safe dim'; inner = trap ? SKULL_SVG : coin(); }
          if (picked && r >= shownLevel && r !== lostRow) cls += ' pop';
          if (picked && r === lostRow) cls += ' pop';
          if (active) cls += ' live';
          html += `<button class="${cls}" data-r="${r}" data-c="${c}">${inner}</button>`;
        }
        html += '</div>';
      }
      tower.innerHTML = html;
      tower.style.setProperty('--cols', d.cols);
      shownLevel = picks.length;
      const mult = g && g.status !== 'lost' ? Number(g.multiplier) : 1;
      $('#tw-mult').textContent = fmtX2(mult);
      $('#tw-profit').innerHTML = amt(g && g.status !== 'lost' && level > 0 ? Math.floor(g.bet * mult) : 0);
      $('#tw-next').textContent = running() && level < 9 ? `następne: ${fmtX2(mults[level])}` : '';
      setButtons();
    }
    function setButtons() {
      const run = running();
      btn.classList.toggle('btn-green', !run);
      btn.classList.toggle('btn-orange', run);
      if (run) {
        btn.innerHTML = game.level > 0 ? `Wypłać ${amt(Math.floor(game.bet * Number(game.multiplier)))}` : 'Wybierz pole na 1. piętrze';
        btn.disabled = busy || game.level === 0;
      } else {
        btn.innerHTML = `${I.tower}Graj`;
        btn.disabled = busy;
      }
      rand.disabled = busy || !run;
      diffSel.disabled = run;
      $('#tw-bet').disabled = run;
    }
    diffSel.onchange = () => { store.set('tower.diff', diffSel.value); if (!running()) { game = null; draw(); } };

    async function act(path, body) {
      if (busy) return null;
      busy = true; setButtons();
      try {
        const r = await api(path, body);
        game = r.game;
        draw();
        const picks = game.picks || [];
        if (path.endsWith('/pick') && game.status !== 'lost') {
          Sound.play('gem', game.level * 2);
          P?.reveal(tileAt(picks.length - 1, picks[picks.length - 1]), { step: game.level, mult: game.multiplier });
        }
        if (path.endsWith('/start')) Sound.play('chip');
        if (game.status === 'cashed') {
          // wypłata: żetony zebrane na kolejnych piętrach rozbłyskują od dołu, potem saldo, wynik i efekty wygranej
          if (P) { P.cascade($$('.tw-tile.dim', tower)); await P.collect(picks.map((c, row) => tileAt(row, c)).filter(Boolean)); }
          if (!tower.isConnected) { setUser(r.user); return r; }
          setUser(r.user);
          resultPop(stage, { mult: Number(game.multiplier), payout: game.payout, bet: game.bet, kind: game.payout > game.bet ? 'win' : 'push' });
          pushRecent(stage, fmtX2(game.multiplier), game.payout > game.bet);
        } else if (game.status === 'lost') {
          setUser(r.user);
          pushRecent(stage, '0,00×', false);
          Sound.play('bomb');
          const hit = tileAt(picks.length - 1, picks[picks.length - 1]);
          if (P) { P.boom(hit); P.cascade($$('.tw-tile.dim', tower), hit); }
          else { stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake'); }
        }
        return r;
      } catch (e) {
        toast(e.message, 'err');
        return null;
      } finally {
        busy = false; if (tower.isConnected) setButtons();
      }
    }

    btn.onclick = async () => {
      if (!requireLogin()) return;
      if (running()) return act('/games/tower/cashout', {});
      clearPop(stage);
      shownLevel = 0;
      const r = await act('/games/tower/start', { amount: getBet() / 100, difficulty: diffSel.value });
      if (r) setUser(r.user);
    };
    tower.onclick = (e) => {
      const t = e.target.closest('.tw-tile');
      if (!t) return;
      if (!running()) { if (requireLogin()) toast('Ustaw stawkę i kliknij „Graj”'); return; }
      if (+t.dataset.r !== game.level) return;
      act('/games/tower/pick', { col: +t.dataset.c });
    };
    rand.onclick = () => { if (running()) act('/games/tower/pick', { col: Math.floor(Math.random() * game.cols) }); };

    draw();
    if (state.user) {
      api('/games/tower').then((r) => {
        if (r.game && r.game.status === 'running') { game = r.game; shownLevel = game.picks.length; diffSel.value = game.difficulty; draw(); }
      }).catch(() => {});
    }
  });

  return { PLINKO_RISKS, presetPanel, ROULETTE_PRESETS, plinkoLabel, longPress,
    symbolHtml, rouletteDetails, TOWER_DIFFS,
    // wspólne elementy dla gier wieloosobowych (live.js)
    stake, createWheel, WHEEL, boardHtml, boardHint, wireBoard, labelBet, covers, CHIPS, INSIDE, chipColor, shortAmt, cardHtml, RESULT_TXT,
    rouletteBreakdown, bdRow,
    betField, wireBet, gameFooter, limitsFor, resultPop, clearPop, pushRecent, store,
  };
})();
