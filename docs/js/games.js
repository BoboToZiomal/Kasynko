/* Diabełskie Kasyno – widoki gier: crash, ruletka, blackjack, automat, kości. Wyniki zawsze losuje baza danych. */
'use strict';

const Games = (() => {
  const { I, api, toast, coin, fmt, amt, pln, esc, $, $$, route, onLeave, setUser, showBalance, requireLogin, state } = App;

  // ───────────────────────── wspólne elementy ─────────────────────────
  const store = {
    get(k, d) { try { const v = localStorage.getItem('dk.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('dk.' + k, JSON.stringify(v)); } catch { /* brak dostępu */ } },
  };

  function betField(id, value) {
    return `<div class="field" style="margin:0">
      <label for="${id}">Kwota zakładu <span class="dim" id="${id}-pln"></span></label>
      <div class="input-group">
        <div class="input-wrap"><input class="input" id="${id}" type="number" inputmode="decimal" min="0" step="0.5" value="${value}"><span class="suffix">${coin()}</span></div>
        <button class="ig-btn" data-x="half" type="button">½</button>
        <button class="ig-btn" data-x="double" type="button">2×</button>
      </div></div>`;
  }
  function wireBet(root, id, key) {
    const input = $('#' + id, root);
    const upd = () => {
      const v = Number(input.value) || 0;
      $('#' + id + '-pln', root).textContent = '≈ ' + pln(Math.round(v * 100));
      store.set('bet.' + key, v);
    };
    $$('.ig-btn', input.closest('.input-group')).forEach((b) => (b.onclick = () => {
      let v = Number(input.value) || 0;
      v = b.dataset.x === 'half' ? v / 2 : v * 2;
      const { minBet, maxBet } = limitsFor(key);
      // górna granica: limit gry, a u zalogowanego gracza także jego saldo
      const cap = state.user ? Math.min(maxBet, Math.floor(state.user.balance) / 100) : maxBet;
      v = Math.max(minBet, Math.min(cap, Math.round(v * 100) / 100));
      input.value = v;
      upd();
    }));
    input.oninput = upd;
    upd();
    return () => Math.round((Number(input.value) || 0) * 100);
  }

  /** Limity stawki w danej grze (ustawione przez admina albo globalne). */
  function limitsFor(game) {
    const l = state.config.gameLimits?.[game];
    return { minBet: Number(l?.minBet ?? state.config.minBet), maxBet: Number(l?.maxBet ?? state.config.maxBet) };
  }
  function gameFooter(name, game, note = '') {
    const { minBet, maxBet } = limitsFor(game);
    return `<div class="game-footer"><span class="gf-title">${esc(name)}</span><span>Diabełskie Originals</span>
      <span class="right">Limity${note}: ${fmt(minBet * 100)} – ${fmt(maxBet * 100)} ŻK</span></div>`;
  }

  let popTimer;
  function resultPop(host, { mult, payout, kind, lines = null, note = '' }) {
    clearPop(host);
    const el = document.createElement('div');
    el.className = `result-pop ${kind}`;
    const label = kind === 'lose' ? 'Przegrana' : `${mult.toFixed(2)}×`;
    el.innerHTML = `<div class="mult">${label}</div>${note ? `<div class="note">${note}</div>` : ''}
      ${payout > 0 ? `<div class="won">${coin()}${fmt(payout)}</div>` : ''}
      ${lines && lines.length ? `<div class="lines">${lines.join('')}</div>` : ''}`;
    host.append(el);
    clearTimeout(popTimer);
    popTimer = setTimeout(() => el.remove(), lines && lines.length ? 4500 : 2600);
  }
  const clearPop = (host) => $$('.result-pop', host).forEach((e) => e.remove());

  function pushRecent(host, text, won) {
    const box = $('.recent-results', host);
    if (!box) return;
    const s = document.createElement('span');
    s.className = won ? 'w' : '';
    s.textContent = text;
    box.prepend(s);
    while (box.children.length > 12) box.lastChild.remove();
  }

  const loginGate = () => `<div class="card" style="text-align:center;padding:40px">
      <h3 style="font-size:20px">Zaloguj się, aby zagrać</h3>
      <p class="muted">Każdy gracz ma własne konto i saldo żetonów kalcyjnych.</p>
      <button class="btn btn-blue btn-lg" onclick="App.authModal('login')">Zaloguj się</button>
      <button class="btn btn-ghost btn-lg" onclick="App.authModal('register')">Załóż konto</button></div>`;

  // ───────────────────────── RULETKA ─────────────────────────
  const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
  const CHIPS = [
    { v: 50, c: '#7a8ba0' }, { v: 100, c: '#1475e1' }, { v: 500, c: '#e3264f' },
    { v: 1000, c: '#13a05a' }, { v: 2500, c: '#8c3cf0' }, { v: 10000, c: '#1b1b22' },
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
  function createWheel(canvas, wrap) {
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
    let last = performance.now(), raf = 0, alive = true;

    function render() {
      const css = wrap.clientWidth || 300;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      size = Math.round(css * dpr);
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
          }
          return { phi, r };
        }
      }
      return rest === null ? null : { phi: rest * SEG, r: R_REST };
    }

    function drawBall(now) {
      const b = ballState(now);
      if (!b) return;
      const a = theta + b.phi;
      const x = R + Math.sin(a) * b.r * R;
      const y = R - Math.cos(a) * b.r * R;
      const br = R * R_BALL;
      ctx.fillStyle = 'rgba(0,0,0,.4)';
      ctx.beginPath(); ctx.arc(x + br * 0.35, y + br * 0.5, br * 1.05, 0, TAU); ctx.fill();
      const g = ctx.createRadialGradient(x - br * 0.35, y - br * 0.4, br * 0.1, x, y, br);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.6, '#dfe5ee'); g.addColorStop(1, '#8e9aab');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, br, 0, TAU); ctx.fill();
    }

    function frame(now) {
      if (!alive) return;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      theta = (theta + OMEGA * dt) % TAU;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(stat, 0, 0);
      ctx.save(); ctx.translate(R, R); ctx.rotate(theta); ctx.drawImage(rotor, -R, -R); ctx.restore();
      drawBall(now);
      ctx.drawImage(glare, 0, 0);
      raf = requestAnimationFrame(frame);
    }

    const ro = new ResizeObserver(() => { if (Math.round((wrap.clientWidth || 300) * Math.min(window.devicePixelRatio || 1, 2)) !== size) render(); });
    ro.observe(wrap);
    render();
    raf = requestAnimationFrame(frame);

    return {
      /** Kładzie kulkę od razu w kieszeni z danym numerem. */
      setRest(number) { if (!spin) rest = WHEEL.indexOf(number); },
      /** Rzuca kulkę; obietnica spełnia się, gdy kulka wyląduje w kieszeni z numerem `number`. */
      spin(number) {
        return new Promise((resolve) => {
          const now = performance.now();
          const cur = ballState(now);
          const phi0 = cur ? cur.phi : Math.random() * TAU;
          const r0 = cur ? cur.r : R_TRACK;
          const pocket = WHEEL.indexOf(number);
          const D = mod(pocket * SEG - phi0, TAU) - TAU * TURNS;   // kilka obrotów w przeciwną stronę
          spin = { t0: now, T: SPIN_MS, phi0, r0, D, pocket, resolve };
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

  function boardHtml() {
    let h = `<div class="rc green zero" data-k="straight:0" style="grid-row:1/span 3;grid-column:1">0</div>`;
    for (let c = 0; c < 12; c++) {
      for (let r = 0; r < 3; r++) {
        const n = c * 3 + (3 - r);
        h += `<div class="rc ${App.colorOf(n)}" data-k="straight:${n}" style="grid-row:${r + 1};grid-column:${c + 2}">${n}</div>`;
      }
    }
    [3, 2, 1].forEach((col, r) => {
      h += `<div class="rc outside" data-k="column:${col}" style="grid-row:${r + 1};grid-column:14">2:1</div>`;
    });
    ['1–12', '13–24', '25–36'].forEach((t, i) => {
      h += `<div class="rc outside" data-k="dozen:${i + 1}" style="grid-row:4;grid-column:${2 + i * 4}/span 4">${t}</div>`;
    });
    const outs = [['low', '1–18'], ['even', 'Parzyste'], ['red', ''], ['black', ''], ['odd', 'Nieparzyste'], ['high', '19–36']];
    outs.forEach(([k, t], i) => {
      const cls = k === 'red' ? 'red-bet' : k === 'black' ? 'black-bet' : '';
      h += `<div class="rc outside ${cls}" data-k="${k}:" style="grid-row:5;grid-column:${2 + i * 2}/span 2">${t}</div>`;
    });
    return h;
  }

  /**
   * Strefy zakładów na kilka pól: krawędź między 2 numerami (split), róg 4 numerów (corner),
   * dolna krawędź kolumny = 3 numery w górę (street), dolny róg między kolumnami = 6 numerów (linia),
   * oraz zakłady z zerem. Pozycje liczone z rzeczywistego układu pól.
   */
  function buildHotspots(board) {
    $$('.hs', board).forEach((e) => e.remove());
    const box = (n) => {
      const el = $(`.rc[data-k="straight:${n}"]`, board);
      return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
    };
    const T = 16; // grubość strefy
    const spots = [];
    const add = (type, nums, cx, cy, w, h) => spots.push({ key: `${type}:${[...nums].sort((a, b) => a - b).join('-')}`, cx, cy, w, h });
    for (let c = 0; c < 12; c++) {
      for (let r = 0; r < 3; r++) {
        const n = c * 3 + (3 - r);
        const b = box(n);
        const right = c < 11 ? box(n + 3) : null;
        const below = r < 2 ? box(n - 1) : null;
        const gx = right ? (b.x + b.w + right.x) / 2 : 0;
        const gy = below ? (b.y + b.h + below.y) / 2 : b.y + b.h + 2;
        if (right) add('split', [n, n + 3], gx, b.y + b.h / 2, T, b.h * 0.5);
        if (below) add('split', [n, n - 1], b.x + b.w / 2, gy, b.w * 0.5, T);
        if (right && below) add('corner', [n, n - 1, n + 3, n + 2], gx, gy, T + 6, T + 6);
        if (r === 2) {
          add('street', [n, n + 1, n + 2], b.x + b.w / 2, gy, b.w * 0.6, T);
          if (right) add('line', [n, n + 1, n + 2, n + 3, n + 4, n + 5], gx, gy, T + 6, T);
        }
      }
    }
    const zero = $('.rc[data-k="straight:0"]', board);
    const zx = zero.offsetLeft + zero.offsetWidth;
    const b3 = box(3), b2 = box(2), b1 = box(1);
    const gx0 = (zx + b3.x) / 2;
    [[3, b3], [2, b2], [1, b1]].forEach(([n, b]) => add('split', [0, n], gx0, b.y + b.h / 2, T, b.h * 0.5));
    add('trio', [0, 2, 3], gx0, (b3.y + b3.h + b2.y) / 2, T + 6, T + 6);
    add('trio', [0, 1, 2], gx0, (b2.y + b2.h + b1.y) / 2, T + 6, T + 6);
    add('basket', [0, 1, 2, 3], gx0, b1.y + b1.h + 2, T + 6, T);
    board.insertAdjacentHTML('beforeend', spots.map((s) => {
      const type = s.key.split(':')[0];
      return `<div class="hs" data-k="${s.key}" title="${BET_NAMES[type]}: ${s.key.split(':')[1].replace(/-/g, ', ')}"
        style="left:${s.cx - s.w / 2}px;top:${s.cy - s.h / 2}px;width:${s.w}px;height:${s.h}px"></div>`;
    }).join(''));
  }

  route('roulette', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="field" style="margin:0"><label>Wartość żetonu</label>
            <div class="chips" id="chips">${CHIPS.map((c) => `<button class="chip-btn" data-v="${c.v}" style="--chip-c:${c.c}">${shortAmt(c.v)}</button>`).join('')}</div>
          </div>
          <div class="stat-pill"><span class="muted">Łączna stawka</span><span id="r-total">${amt(0)}</span></div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
            <button class="btn btn-sm" id="r-undo">Cofnij</button>
            <button class="btn btn-sm" id="r-double">2×</button>
            <button class="btn btn-sm" id="r-clear">Wyczyść</button>
          </div>
          <button class="btn btn-green btn-lg btn-block" id="r-spin">${I.roulette}Zakręć</button>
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
          <div class="recent-results"></div>
          <div class="roulette-stage">
            <div class="wheel-wrap" id="wheel-wrap">
              <canvas id="wheel"></canvas>
              <div class="hub-num" id="hub-num">–</div>
            </div>
            <div class="wheel-side">
              <div class="label">Ostatnie numery</div>
              <div class="last-nums" id="r-last"><span class="muted">Brak</span></div>
            </div>
          </div>
          <div class="board-scroll"><div class="board" id="board">${boardHtml()}</div></div>
        </div>
      </div>
      ${gameFooter('Ruletka europejska', 'roulette', ' (łączna stawka)')}`;

    const wheel = createWheel($('#wheel'), $('#wheel-wrap'));
    let alive = true;
    onLeave(() => { alive = false; wheel.destroy(); });
    const hub = $('#hub-num');
    let spinning = false;

    let chip = store.get('chip', 100);
    if (!CHIPS.some((c) => c.v === chip)) chip = 100;
    const bets = new Map(); // klucz → setne ŻK
    const historyStack = [];

    const drawChips = () => {
      $$('#chips .chip-btn').forEach((b) => b.classList.toggle('active', +b.dataset.v === chip));
    };
    $$('#chips .chip-btn').forEach((b) => (b.onclick = () => { chip = +b.dataset.v; store.set('chip', chip); drawChips(); }));
    drawChips();

    const board = $('#board');
    const total = () => [...bets.values()].reduce((a, b) => a + b, 0);
    const drawBets = () => {
      $$('[data-k]', board).forEach((el) => {
        $('.chip-on', el)?.remove();
        const v = bets.get(el.dataset.k);
        if (v) el.insertAdjacentHTML('beforeend', `<span class="chip-on" style="--chip-c:${chipColor(v)}">${shortAmt(v)}</span>`);
      });
      $('#r-total').innerHTML = amt(total());
    };
    const clearWin = () => $$('.rc.win', board).forEach((c) => c.classList.remove('win'));

    buildHotspots(board);
    const ro = new ResizeObserver(() => { buildHotspots(board); drawBets(); });
    ro.observe(board);
    onLeave(() => ro.disconnect());

    /** Ile żetonów (w setnych ŻK) można jeszcze dołożyć na stół: limit gry i saldo gracza. */
    const room = () => {
      const capByLimit = Math.round(limitsFor('roulette').maxBet * 100);
      const cap = state.user ? Math.min(capByLimit, state.user.balance) : capByLimit;
      return cap - total();
    };
    const tooMuch = () => toast(state.user && state.user.balance < Math.round(limitsFor('roulette').maxBet * 100)
      ? 'Nie masz więcej żetonów do postawienia' : `Maksymalna łączna stawka w ruletce to ${fmt(limitsFor('roulette').maxBet * 100)} ŻK`, 'err');
    const place = (key, amount) => {
      if (spinning) return;
      if (amount > 0 && amount > room()) {
        if (room() <= 0) return tooMuch();
        amount = room();                 // dołóż tyle, ile jeszcze można
      }
      clearWin();
      bets.set(key, (bets.get(key) || 0) + amount);
      if (bets.get(key) <= 0) bets.delete(key);
      historyStack.push([key, amount]);
      drawBets();
    };

    board.addEventListener('click', (e) => {
      const el = e.target.closest('[data-k]');
      if (el) place(el.dataset.k, chip);
    });
    board.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('[data-k]');
      if (!el) return;
      e.preventDefault();
      const cur = bets.get(el.dataset.k);
      if (cur) place(el.dataset.k, -Math.min(cur, chip));
    });
    const clearHl = () => $$('.rc.hl', board).forEach((c) => c.classList.remove('hl'));
    board.addEventListener('mouseover', (e) => {
      clearHl();
      const el = e.target.closest('.hs, .rc.outside');
      if (!el) return;
      $$('.rc:not(.outside)', board).forEach((c) => {
        if (covers(el.dataset.k, +c.dataset.k.split(':')[1])) c.classList.add('hl');
      });
    });
    board.addEventListener('mouseleave', clearHl);

    $('#r-undo').onclick = () => {
      if (spinning) return;
      const last = historyStack.pop();
      if (!last) return;
      const [k, a] = last;
      const v = (bets.get(k) || 0) - a;
      if (v > 0) bets.set(k, v); else bets.delete(k);
      drawBets();
    };
    $('#r-clear').onclick = () => { if (!spinning) { bets.clear(); historyStack.length = 0; clearWin(); drawBets(); } };
    $('#r-double').onclick = () => {
      if (spinning || !bets.size) return;
      if (total() > room()) return tooMuch();   // podwojenie przekroczyłoby saldo lub limit
      for (const [k, v] of bets) { bets.set(k, v * 2); historyStack.push([k, v]); }
      drawBets();
    };

    const drawLast = (nums) => {
      $('#r-last').innerHTML = nums.length ? nums.slice(0, 15).map(App.numChip).join('') : '<span class="muted">Brak</span>';
    };
    let lastNums = [];
    api('/lobby').then((l) => {
      lastNums = l.lastNumbers;
      drawLast(lastNums);
      if (lastNums.length) wheel.setRest(lastNums[0]);
    }).catch(() => {});

    const spinBtn = $('#r-spin');
    spinBtn.onclick = async () => {
      if (spinning || !requireLogin()) return;
      if (!bets.size) return toast('Postaw żetony na stole', 'err');
      spinning = true;
      spinBtn.disabled = true;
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
        return;
      }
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
      lastNums = [r.number, ...lastNums].slice(0, 15);
      drawLast(lastNums);
      setUser(r.user);
      const won = r.payout > 0;
      const wins = rouletteBreakdown(r.number, payload.map((b) => ({ ...b, amount: Math.round(b.amount * 100) }))).filter((x) => x.won);
      resultPop($('#r-stage'), {
        mult: r.payout / r.bet, payout: r.payout, kind: r.payout > r.bet ? 'win' : won ? 'push' : 'lose',
        note: wins.length && payload.length > 1 ? `łącznie za ${fmt(r.bet)} ŻK` : '',
        lines: wins.slice(0, 4).map(bdRow),
      });
      pushRecent($('#r-stage'), String(r.number), r.payout > r.bet);
    };
  });

  // ───────────────────────── BLACKJACK ─────────────────────────
  const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
  function cardHtml(card, cls = '', delay = 0) {
    const style = delay ? ` style="animation-delay:${delay}ms"` : '';
    if (card === '??') return `<div class="pcard back ${cls}"${style}></div>`;
    const rank = card.slice(0, -1), s = card.slice(-1);
    const red = s === 'H' || s === 'D';
    return `<div class="pcard ${red ? 'red' : ''} ${cls}"${style}>
      <div class="c-tl">${rank}<small>${SUIT[s]}</small></div><div class="c-mid">${SUIT[s]}</div>
      <div class="c-br">${rank}<small>${SUIT[s]}</small></div></div>`;
  }
  const RESULT_TXT = { win: 'Wygrana', blackjack: 'Blackjack!', push: 'Remis', lose: 'Przegrana', bust: 'Fura' };

  route('blackjack', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${betField('bj-bet', store.get('bet.blackjack', 10))}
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
    let busy = false;
    const timers = [];
    onLeave(() => timers.forEach(clearTimeout));

    function draw(game, fresh) {
      if (!game) return;
      $('#bj-msg').classList.add('hidden');
      if (fresh) prev = { dealer: 0, hands: [], hidden: false };
      let k = 0;
      const step = 260;
      const revealFrom = prev.hidden && game.phase === 'done' ? 1 : prev.dealer;
      // Kolejność rozdawania: najpierw karty gracza, potem krupiera (przy rozdaniu naprzemiennie).
      const handsHtml = game.hands.map((h, hi) => {
        // po splicie druga karta każdej ręki jest nowa
        const before = fresh ? 0 : prev.hands.length !== game.hands.length ? 1 : (prev.hands[hi] ?? 0);
        const cards = h.cards.map((c, ci) => {
          const isNew = ci >= before;
          const delay = isNew ? (fresh ? ci * 2 * step : k++ * step) : 0;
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
        return cardHtml(c, isNew ? 'deal' : '', delay);
      }).join('');
      $('#bj-dealer').innerHTML = `<div class="bj-cards">${dealerCards}</div><div class="bj-total">${game.dealer.total}</div>`;
      $('#bj-player').innerHTML = `<div class="bj-hands">${handsHtml}</div>`;
      const newCount = fresh ? game.hands[0].cards.length + game.dealer.cards.length : playerNew + Math.max(0, game.dealer.cards.length - revealFrom);
      prev = { dealer: game.dealer.cards.length, hands: game.hands.map((h) => h.cards.length), hidden: game.phase === 'player' };
      return newCount * step + 350;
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
      clearPop($('#bj-stage'));
      busy = true; controls(null);
      try {
        const r = await api('/games/blackjack/deal', { amount: getBet() / 100 });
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
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${betField('sl-bet', store.get('bet.slots', 1))}
          <button class="btn btn-green btn-lg btn-block" id="sl-spin">${I.slots}Kręć</button>
          <label class="check"><input type="checkbox" id="sl-fast"> Szybkie kręcenie</label>
          <p class="dim" style="font-size:13px;margin:0">Wygrywa środkowa linia. Trzy takie same symbole lub dwie wiśnie. RTP ≈ 96,6%.</p>
        </div>
        <div class="game-stage" id="sl-stage">
          <div class="slots-stage">
            <div class="slot-machine">
              <div class="slot-title">SIÓDEMKI</div>
              <div class="reels" id="reels">
                ${[0, 1, 2].map(() => `<div class="reel"><div class="reel-strip">${[randSym(), randSym(), randSym()].map((s) => `<div class="sym">${SYM[s]}</div>`).join('')}</div></div>`).join('')}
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
    fast.checked = store.get('slots.fast', false);
    fast.onchange = () => store.set('slots.fast', fast.checked);
    const btn = $('#sl-spin');
    let spinning = false;

    btn.onclick = async () => {
      if (spinning || !requireLogin()) return;
      spinning = true; btn.disabled = true;
      clearPop($('#sl-stage'));
      $('#reels').classList.remove('win');
      let r;
      try {
        r = await api('/games/slots/spin', { amount: getBet() / 100 });
      } catch (e) {
        toast(e.message, 'err'); spinning = false; btn.disabled = false; return;
      }
      showBalance(r.user.balance - r.payout);
      const reels = $$('#reels .reel');
      const symH = $('.sym', reels[0]).offsetHeight;
      const quick = fast.checked;
      let maxT = 0;
      reels.forEach((reel, i) => {
        const strip = $('.reel-strip', reel);
        const current = $$('.sym', strip).slice(0, 3).map((e) => e.innerHTML);
        const fillers = Array.from({ length: (quick ? 8 : 18) + i * (quick ? 3 : 6) }, () => SYM[randSym()]);
        const final = r.grid[i].map((s) => SYM[s]);
        const all = [...final, ...fillers, ...current];
        strip.style.transition = 'none';
        strip.innerHTML = all.map((h) => `<div class="sym">${h}</div>`).join('');
        const dist = (all.length - 3) * symH;
        strip.style.transform = `translateY(-${dist}px)`;
        void strip.offsetHeight;
        const dur = (quick ? 0.45 : 1.1) + i * (quick ? 0.15 : 0.4);
        maxT = Math.max(maxT, dur);
        strip.style.transition = `transform ${dur}s cubic-bezier(.2,.75,.25,1.05)`;
        strip.style.transform = 'translateY(0)';
      });
      const t = setTimeout(() => {
        reels.forEach((reel, i) => {
          const strip = $('.reel-strip', reel);
          strip.style.transition = 'none';
          strip.innerHTML = r.grid[i].map((s) => `<div class="sym">${SYM[s]}</div>`).join('');
        });
        spinning = false; btn.disabled = false;
        setUser(r.user);
        if (r.won) {
          $('#reels').classList.add('win');
          resultPop($('#sl-stage'), { mult: r.multiplier, payout: r.payout, kind: r.payout > r.bet ? 'win' : 'push' });
        }
        pushRecent($('#sl-stage'), r.won ? `${r.multiplier}×` : '0×', r.payout > r.bet);
      }, maxT * 1000 + 80);
      onLeave(() => clearTimeout(t));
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
          ${betField('d-bet', store.get('bet.dice', 1))}
          <div class="field" style="margin:0"><label>Zakład na</label>
            <div class="seg" id="d-mode"><button data-m="under">Poniżej</button><button data-m="over">Powyżej</button></div></div>
          <div class="profit-line"><span>Wygrana przy trafieniu</span><span id="d-profit"></span></div>
          <button class="btn btn-green btn-lg btn-block" id="d-roll">${I.dice}Rzuć</button>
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
            </div>
            <div class="dice-stats">
              <div class="field" style="margin:0"><label>Mnożnik</label><div class="input-wrap"><input class="input" id="d-mult" type="number" step="0.0001" min="1.0102" max="49.5"><span class="suffix muted" style="font-weight:700">×</span></div></div>
              <div class="field" style="margin:0"><label id="d-tlabel">Próg</label><input class="input" id="d-target" type="number" step="0.01" min="2" max="98"></div>
              <div class="field" style="margin:0"><label>Szansa wygranej</label><div class="input-wrap"><input class="input" id="d-chance" type="number" step="0.01" min="1" max="98"><span class="suffix muted" style="font-weight:700">%</span></div></div>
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
      const green = 'var(--green-btn)', red = 'var(--red)';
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

    const btn = $('#d-roll');
    let busy = false;
    btn.onclick = async () => {
      if (busy || !requireLogin()) return;
      busy = true; btn.disabled = true;
      try {
        const r = await api('/games/dice/roll', { amount: getBet() / 100, target, mode });
        const m = $('#d-marker');
        m.classList.remove('hidden', 'win', 'lose');
        m.style.left = r.roll + '%';
        m.classList.add(r.won ? 'win' : 'lose');
        $('#d-roll-val').textContent = r.roll.toFixed(2);
        setUser(r.user);
        pushRecent($('#d-stage'), r.roll.toFixed(2), r.won);
      } catch (e) {
        toast(e.message, 'err');
      } finally {
        setTimeout(() => { busy = false; btn.disabled = false; }, 250);
      }
    };
  });

  // ───────────────────────── CRASH ─────────────────────────
  // Mnożnik rośnie wg m(t) = e^(0,00006·ms) – ten sam wzór liczy baza, która też decyduje o wybuchu.
  const crashMult = (ms) => Math.floor(100 * Math.exp(0.00006 * Math.max(0, ms))) / 100;
  const crashTime = (m) => Math.log(m) / 0.00006;
  const fmtX = (m) => Number(m).toFixed(2).replace('.', ',') + '×';
  function niceStep(x) {
    const p = Math.pow(10, Math.floor(Math.log10(x)));
    const n = x / p;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
  }

  route('crash', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${betField('cr-bet', store.get('bet.crash', 1))}
          <div class="field" style="margin:0"><label for="cr-auto">Auto-wypłata <span class="dim">puste = wyłączona</span></label>
            <div class="input-wrap"><input class="input" id="cr-auto" type="number" inputmode="decimal" min="1.01" max="1000" step="0.01" placeholder="np. 2,00" value="${esc(store.get('crash.auto', ''))}"><span class="suffix muted" style="font-weight:700">×</span></div></div>
          <button class="btn btn-green btn-lg btn-block" id="cr-btn">${I.rocket}Graj</button>
          <div class="profit-line"><span>Wygrana przy auto-wypłacie</span><span id="cr-profit">–</span></div>
          <p class="dim" style="font-size:13px;margin:0">Mnożnik rośnie od 1,00×. Kliknij „Wypłać”, zanim diabeł go wysadzi! Moment wybuchu losuje baza danych przed startem rundy. Przewaga kasyna: 1%.</p>
        </div>
        <div class="game-stage" id="cr-stage">
          <div class="recent-results" id="cr-recent"></div>
          <div class="crash-stage">
            <canvas id="cr-canvas"></canvas>
            <div class="cr-center"><div class="cr-mult" id="cr-mult">1,00×</div><div class="cr-sub" id="cr-sub">Postaw zakład i kliknij „Graj”</div></div>
          </div>
        </div>
      </div>
      ${gameFooter('Crash', 'crash')}`;

    const getBet = wireBet(view, 'cr-bet', 'crash');
    const autoIn = $('#cr-auto'), btn = $('#cr-btn'), multEl = $('#cr-mult'), subEl = $('#cr-sub');
    const canvas = $('#cr-canvas'), ctx = canvas.getContext('2d'), stage = $('#cr-stage');

    let phase = 'idle';      // idle | starting | running | done
    let game = null;         // ostatni stan z bazy
    let lastUser = null;
    let t0 = 0;              // performance.now() odpowiadające startowi rundy
    let endAt = null;        // ms, w którym animacja ma się zatrzymać (znany po zakończeniu rundy)
    let cashedAt = null;     // mnożnik wypłaty
    let raf = 0, pollTimer = 0, polling = false, busy = false;

    const autoVal = () => {
      const v = parseFloat(String(autoIn.value).replace(',', '.'));
      return v >= 1.01 ? Math.min(1000, Math.round(v * 100) / 100) : null;
    };
    const updProfit = () => {
      const a = autoVal();
      $('#cr-profit').innerHTML = a ? amt(Math.floor(getBet() * a)) : '–';
    };
    autoIn.oninput = () => { store.set('crash.auto', autoIn.value); updProfit(); };
    $('#cr-bet').addEventListener('input', updProfit);
    updProfit();

    function setBtn(cur) {
      const running = phase === 'running' && !cashedAt && endAt === null;
      btn.classList.toggle('btn-green', !running);
      btn.classList.toggle('btn-orange', running);
      btn.disabled = busy || phase === 'starting' || (phase === 'running' && !running);
      if (running) btn.innerHTML = `Wypłać ${amt(Math.floor((game?.bet ?? 0) * (cur ?? 1)))}`;
      else if (phase === 'running') btn.innerHTML = cashedAt ? 'Wypłacono ✓' : 'Wybuch!';
      else btn.innerHTML = `${I.rocket}Graj`;
      autoIn.disabled = getBetInput().disabled = phase === 'running' || phase === 'starting';
    }
    const getBetInput = () => $('#cr-bet');

    function draw(ms, m) {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const padL = 56, padR = 24, padT = 24, padB = 34;
      const xMax = Math.max(8000, ms * 1.15);
      const yMax = Math.max(2, m * 1.25, (cashedAt ?? 1) * 1.1);
      const X = (t) => padL + (t / xMax) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - 1) / (yMax - 1)) * (h - padT - padB);

      // siatka
      ctx.font = '600 12px Rubik, Arial, sans-serif';
      ctx.fillStyle = '#7f8ea3'; ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1;
      const ys = niceStep((yMax - 1) / 4);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = 1; v <= yMax + 1e-9; v += ys) {
        ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke();
        ctx.fillText(fmtX(v), padL - 8, Y(v));
      }
      const xs = niceStep(xMax / 1000 / 5) * 1000;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let t = 0; t <= xMax; t += xs) ctx.fillText(`${Math.round(t / 1000)}s`, X(t), h - padB + 10);

      // znacznik wypłaty
      if (cashedAt) {
        ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(0,231,1,.7)';
        ctx.beginPath(); ctx.moveTo(padL, Y(cashedAt)); ctx.lineTo(w - padR, Y(cashedAt)); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#00e701'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`Wypłata ${fmtX(cashedAt)}`, padL + 8, Y(cashedAt) - 4);
      }
      if (phase === 'idle') return;

      // krzywa
      const exploded = phase === 'done';
      const color = exploded ? '#ed4163' : '#f6c544';
      const N = 80;
      ctx.beginPath();
      for (let i = 0; i <= N; i++) {
        const t = (ms * i) / N;
        const v = Math.exp(0.00006 * t);
        if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v));
      }
      const headX = X(ms), headY = Y(Math.exp(0.00006 * ms));
      ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
      ctx.lineTo(headX, Y(1)); ctx.lineTo(X(0), Y(1)); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, exploded ? 'rgba(237,65,99,.35)' : 'rgba(246,197,68,.35)');
      g.addColorStop(1, 'rgba(246,197,68,0)');
      ctx.fillStyle = g; ctx.fill();
      ctx.font = '30px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(exploded ? '💥' : '😈', headX, headY);
    }

    function frame() {
      let ms = performance.now() - t0;
      if (endAt !== null && ms >= endAt) ms = endAt;
      const m = crashMult(ms);
      draw(ms, m);
      if (phase === 'running') {
        multEl.textContent = fmtX(m);
        if (!cashedAt && endAt === null) setBtn(m);
      }
      if (endAt !== null && ms >= endAt) return finishAnim();
      raf = requestAnimationFrame(frame);
    }

    function stopPolling() { clearInterval(pollTimer); pollTimer = 0; }

    function finishAnim() {
      cancelAnimationFrame(raf);
      stopPolling();
      const cp = Number(game.crashPoint);
      phase = 'done';
      draw(endAt, cp);
      multEl.textContent = fmtX(cp);
      multEl.className = 'cr-mult crashed';
      if (cashedAt) {
        subEl.innerHTML = `Wypłacono przy ${fmtX(cashedAt)} · <span class="pos">+${fmt(game.payout)} ŻK</span> · wybuch przy ${fmtX(cp)}`;
        subEl.className = 'cr-sub';
      } else {
        subEl.textContent = `Wybuch przy ${fmtX(cp)}`;
        subEl.className = 'cr-sub bad';
      }
      if (lastUser) setUser(lastUser);
      pushRecent(stage, fmtX(cp), cp >= 2);
      setBtn();
    }

    /** Runda zakończyła się w bazie (wybuch albo wypłata) – dograj animację do punktu wybuchu. */
    function handleEnd(r) {
      game = r.game;
      lastUser = r.user;
      stopPolling();
      endAt = crashTime(Number(game.crashPoint)) + 1;
      if (game.status === 'cashed') {
        cashedAt = Number(game.cashout);
        setUser(r.user);
        subEl.innerHTML = `Wypłacono przy ${fmtX(cashedAt)} · <span class="pos">+${fmt(game.payout)} ŻK</span>`;
        subEl.className = 'cr-sub ok';
        resultPop(stage, { mult: cashedAt, payout: game.payout, kind: game.payout >= game.bet ? 'win' : 'push' });
      }
      setBtn();
    }

    function begin(r) {
      game = r.game;
      lastUser = r.user;
      cashedAt = null; endAt = null;
      t0 = performance.now() - (game.elapsedMs || 0);
      phase = 'running';
      multEl.className = 'cr-mult';
      subEl.textContent = game.auto ? `Auto-wypłata przy ${fmtX(game.auto)}` : 'Leci w górę…';
      subEl.className = 'cr-sub';
      clearPop(stage);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
      if (game.status !== 'running') { handleEnd(r); return; }
      stopPolling();
      pollTimer = setInterval(async () => {
        if (polling || phase !== 'running' || endAt !== null) return;
        polling = true;
        const sent = performance.now();
        try {
          const s = await api('/games/crash');
          if (phase !== 'running' || endAt !== null) return;
          if (s.game?.status === 'running') {
            const recv = performance.now();
            t0 = (sent + recv) / 2 - s.game.elapsedMs;     // korekta zegara
          } else if (s.game) handleEnd(s);
        } catch { /* chwilowy błąd sieci – spróbujemy za moment */ } finally { polling = false; }
      }, 350);
      setBtn(1);
    }

    btn.onclick = async () => {
      if (busy || !requireLogin()) return;
      if (phase === 'running') {
        if (cashedAt || endAt !== null) return;
        busy = true; setBtn();
        try {
          const r = await api('/games/crash/cashout', {});
          if (phase === 'running' && endAt === null && r.game) handleEnd(r);
        } catch (e) { toast(e.message, 'err'); } finally { busy = false; setBtn(); }
        return;
      }
      phase = 'starting'; setBtn();
      try {
        const r = await api('/games/crash/start', { amount: getBet() / 100, auto: autoVal() });
        setUser(r.user);
        begin(r);
      } catch (e) {
        toast(e.message, 'err');
        phase = 'idle'; setBtn();
      }
    };

    const onResize = () => { if (phase !== 'running') draw(endAt ?? 0, game?.crashPoint ?? 1); };
    window.addEventListener('resize', onResize);
    onLeave(() => { cancelAnimationFrame(raf); stopPolling(); window.removeEventListener('resize', onResize); });

    draw(0, 1);
    setBtn();
    api('/lobby').then((l) => [...(l.lastCrashes || [])].reverse().forEach((c) => pushRecent(stage, fmtX(c), c >= 2))).catch(() => {});
    if (state.user) {
      api('/games/crash').then((r) => { if (r.game && r.game.status === 'running' && phase === 'idle') begin(r); }).catch(() => {});
    }
  });

  // ───────────────────────── MINY ─────────────────────────
  const GEM_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M16 9h32l12 16-28 32L4 25z" fill="#ff3b63"/><path d="M16 9l7 16h18l7-16z" fill="#ff8aa0"/><path d="M4 25h56L32 57z" fill="#c8123d"/><path d="M23 25l9 32 9-32z" fill="#e8264f"/><path d="M16 9L4 25h19zM48 9l12 16H41z" fill="#ff6283"/><path d="M20 13l4 8" stroke="#fff" stroke-width="2.5" stroke-linecap="round" opacity=".7"/></svg>`;
  const BOMB_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="28" cy="38" r="19" fill="#22222b"/><circle cx="28" cy="38" r="19" fill="none" stroke="#000" stroke-width="2"/><circle cx="21" cy="31" r="6" fill="#fff" opacity=".22"/><rect x="35" y="14" width="11" height="11" rx="2" transform="rotate(45 40.5 19.5)" fill="#454552"/><path d="M44 15c4-7 11-7 13-2" stroke="#d6b05a" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="57" cy="12" r="5" fill="#ff9f1a"/><circle cx="57" cy="12" r="2.4" fill="#fff6b0"/></svg>`;
  const minesMult = (m, k) => {
    if (k <= 0) return 1;
    let r = 0.99;
    for (let i = 0; i < k; i++) r *= (25 - i) / (25 - m - i);
    return Math.floor(r * 100 + 1e-9) / 100;
  };
  const fmtX2 = (m) => Number(m).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '×';

  route('mines', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${betField('mn-bet', store.get('bet.mines', 1))}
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

    function finished(r) {
      setUser(r.user);
      if (r.game.status === 'cashed') {
        resultPop(stage, { mult: Number(r.game.multiplier), payout: r.game.payout, kind: r.game.payout >= r.game.bet ? 'win' : 'push' });
        pushRecent(stage, fmtX2(r.game.multiplier), true);
      } else if (r.game.status === 'lost') {
        stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake');
      }
    }

    async function act(path, body) {
      if (busy) return null;
      busy = true; setButtons();
      try {
        const r = await api(path, body);
        game = r.game;
        draw();
        if (game && game.status !== 'running') finished(r);
        return r;
      } catch (e) {
        toast(e.message, 'err');
        return null;
      } finally {
        busy = false; setButtons();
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
          ${betField('tw-bet', store.get('bet.tower', 1))}
          <div class="field" style="margin:0"><label for="tw-diff">Poziom trudności</label>
            <select class="select" id="tw-diff">${Object.entries(TOWER_DIFFS).map(([k, d]) =>
              `<option value="${k}">${d.name} – ${d.cols} ${d.cols === 2 ? 'pola' : 'pola'}, ${d.traps} ${d.traps === 1 ? 'pułapka' : 'pułapki'}</option>`).join('')}</select></div>
          <button class="btn btn-green btn-lg btn-block" id="tw-btn">${I.tower}Graj</button>
          <button class="btn btn-block" id="tw-rand" disabled>${I.shuffle}Losowe pole</button>
          <div class="field" style="margin:0">
            <label><span>Wypłata teraz (<span id="tw-mult">1,00×</span>)</span><span class="dim" id="tw-next"></span></label>
            <div class="stat-pill"><span id="tw-profit">${amt(0)}</span></div>
          </div>
          <p class="dim" style="font-size:13px;margin:0">Wspinaj się na szczyt Diabelskiej Wieży. Na każdym piętrze wybierz jedno pole – żeton prowadzi wyżej, czaszka kończy grę. Wypłać w dowolnym momencie. Przewaga kasyna: 1%.</p>
        </div>
        <div class="game-stage" id="tw-stage">
          <div class="recent-results"></div>
          <div class="tower-scene">
            <div class="tower-devil">${DEVIL_SVG}<i class="flame f1"></i><i class="flame f2"></i><i class="flame f3"></i></div>
            <div class="tower" id="tw-tower"></div>
          </div>
        </div>
      </div>
      ${gameFooter('Diabelska Wieża', 'tower')}`;

    const getBet = wireBet(view, 'tw-bet', 'tower');
    const diffSel = $('#tw-diff'), btn = $('#tw-btn'), rand = $('#tw-rand'), tower = $('#tw-tower'), stage = $('#tw-stage');
    diffSel.value = store.get('tower.diff', 'medium');
    if (!TOWER_DIFFS[diffSel.value]) diffSel.value = 'medium';
    let game = null, busy = false, shownLevel = 0;
    const running = () => game?.status === 'running';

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
        if (game.status === 'cashed') {
          setUser(r.user);
          resultPop(stage, { mult: Number(game.multiplier), payout: game.payout, kind: game.payout >= game.bet ? 'win' : 'push' });
          pushRecent(stage, fmtX2(game.multiplier), true);
        } else if (game.status === 'lost') {
          setUser(r.user);
          pushRecent(stage, '0,00×', false);
          stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake');
        }
        return r;
      } catch (e) {
        toast(e.message, 'err');
        return null;
      } finally {
        busy = false; setButtons();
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

  return { symbolHtml, rouletteDetails, TOWER_DIFFS };
})();
