/* Diabełskie Kasyno – „Piekielna Kuźnia”: automat 6×5 ze skupiskami, kaskadami, rozgrzanymi polami (mnożniki),
   monetami zbieranymi przez młot i trzema poziomami darmowych spinów. Wszystko losuje baza (dk_forge_spin) –
   tutaj tylko animacja otrzymanych kroków. Grafika: własne rysunki SVG. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, esc, $, $$, route, onLeave, state, setUser, showBalance, requireLogin, ask } = App;
  const G = Games;

  // ───────── symbole (viewBox 100×100) ─────────
  const gem = (id, c1, c2, c3, shape, facets) => `<svg viewBox="0 0 100 100"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${c1}"/><stop offset=".55" stop-color="${c2}"/><stop offset="1" stop-color="${c3}"/></linearGradient></defs>
      <polygon points="${shape}" fill="url(#${id})" stroke="#140812" stroke-width="3" stroke-linejoin="round"/>${facets}</svg>`;
  const SYM = {
    // ametyst – trójkątny szlif
    l4: gem('kzA', '#e7b6ff', '#9b3fe0', '#4b0f80', '50,12 90,82 10,82',
      '<polygon points="50,30 72,72 28,72" fill="#fff" opacity=".18"/><path d="M50 12L50 30M90 82L72 72M10 82L28 72" stroke="#fff" stroke-width="2" opacity=".45"/>'),
    // szmaragd – ośmiokąt
    l3: gem('kzE', '#b6ffd0', '#22b45e', '#0b5a2a', '32,12 68,12 88,32 88,68 68,88 32,88 12,68 12,32',
      '<rect x="30" y="30" width="40" height="40" fill="#fff" opacity=".16"/><path d="M32 12L30 30M68 12L70 30M88 68L70 70M12 68L30 70" stroke="#fff" stroke-width="2" opacity=".4"/>'),
    // szafir – okrągły brylant
    l2: `<svg viewBox="0 0 100 100"><defs><radialGradient id="kzS" cx=".35" cy=".3"><stop offset="0" stop-color="#d4ecff"/><stop offset=".5" stop-color="#2f7dff"/><stop offset="1" stop-color="#0a2a80"/></radialGradient></defs>
      <circle cx="50" cy="50" r="38" fill="url(#kzS)" stroke="#0b1030" stroke-width="3"/>
      <polygon points="50,22 74,38 70,66 50,78 30,66 26,38" fill="#fff" opacity=".15"/>
      <path d="M50 12v10M88 50H74M12 50h14M50 88V78M24 24l8 14M76 24l-8 14" stroke="#fff" stroke-width="2" opacity=".35"/></svg>`,
    // rubin – sześciokąt
    l1: gem('kzR', '#ffc2c8', '#e8173a', '#6a0616', '50,8 88,30 88,70 50,92 12,70 12,30',
      '<polygon points="50,26 70,38 70,62 50,74 30,62 30,38" fill="#fff" opacity=".2"/><path d="M50 8v18M88 30L70 38M12 30l18 8M50 92V74" stroke="#fff" stroke-width="2" opacity=".4"/>'),
    // widły
    h3: `<svg viewBox="0 0 100 100"><defs><linearGradient id="kzW" x1="0" x2="1"><stop offset="0" stop-color="#ff8a5c"/><stop offset=".5" stop-color="#d4142e"/><stop offset="1" stop-color="#6a0614"/></linearGradient></defs>
      <path d="M50 40v52" stroke="#3a1a0c" stroke-width="9" stroke-linecap="round"/><path d="M50 40v52" stroke="#8a4a20" stroke-width="5" stroke-linecap="round"/>
      <path d="M22 10v20q0 14 28 14q28 0 28-14V10" fill="none" stroke="#140812" stroke-width="11" stroke-linejoin="round"/>
      <path d="M22 10v20q0 14 28 14q28 0 28-14V10M50 6v34" fill="none" stroke="url(#kzW)" stroke-width="7" stroke-linejoin="round"/>
      <path d="M16 14l6-10 6 10M44 10l6-10 6 10M72 14l6-10 6 10" fill="#ffd23d" stroke="#140812" stroke-width="2"/></svg>`,
    // ognisty kielich
    h2: `<svg viewBox="0 0 100 100"><defs><linearGradient id="kzK" x1="0" x2="1"><stop offset="0" stop-color="#9a6a10"/><stop offset=".45" stop-color="#ffe17a"/><stop offset="1" stop-color="#8a5a08"/></linearGradient></defs>
      <path class="kz-flame" d="M50 4q14 14 6 26q10-4 10-14q12 18-4 30H38q-16-12-4-30q0 10 10 14q-8-12 6-26z" fill="#ff6a1a" stroke="#7a1a04" stroke-width="2"/>
      <path d="M50 18q6 8 2 16h-6q-4-8 4-16z" fill="#ffd23d"/>
      <path d="M24 44h52q0 26-26 30q-26-4-26-30z" fill="url(#kzK)" stroke="#4a2e04" stroke-width="3"/>
      <rect x="46" y="74" width="8" height="10" fill="url(#kzK)" stroke="#4a2e04" stroke-width="2"/>
      <path d="M32 92q18-10 36 0z" fill="url(#kzK)" stroke="#4a2e04" stroke-width="3"/>
      <circle cx="50" cy="56" r="6" fill="#d4142e" stroke="#4a2e04" stroke-width="2"/></svg>`,
    // diabelska korona z rogami
    h1: `<svg viewBox="0 0 100 100"><defs><linearGradient id="kzC" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2a8"/><stop offset=".5" stop-color="#f2b81f"/><stop offset="1" stop-color="#8f5c06"/></linearGradient></defs>
      <path d="M18 46q-14-18-4-38q4 18 18 26zM82 46q14-18 4-38q-4 18-18 26z" fill="#c41e2e" stroke="#3a0610" stroke-width="3" stroke-linejoin="round"/>
      <path d="M16 80V44l17 14 17-24 17 24 17-14v36z" fill="url(#kzC)" stroke="#5a3a04" stroke-width="3" stroke-linejoin="round"/>
      <rect x="14" y="76" width="72" height="12" rx="4" fill="url(#kzC)" stroke="#5a3a04" stroke-width="3"/>
      <circle cx="50" cy="62" r="7" fill="#d4142e" stroke="#5a0610" stroke-width="2"/><circle cx="30" cy="66" r="4" fill="#2f7dff"/><circle cx="70" cy="66" r="4" fill="#22b45e"/>
      <circle cx="50" cy="32" r="4" fill="#ffd23d" stroke="#5a3a04" stroke-width="2"/></svg>`,
    // pieczęć (scatter)
    S: `<svg viewBox="0 0 100 100"><defs><radialGradient id="kzP" cx=".4" cy=".35"><stop offset="0" stop-color="#ff5a3c"/><stop offset=".7" stop-color="#a50c24"/><stop offset="1" stop-color="#4a0410"/></radialGradient></defs>
      <polygon points="${Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * Math.PI * 2, r = i % 2 ? 42 : 48; return `${50 + Math.cos(a) * r},${50 + Math.sin(a) * r}`; }).join(' ')}" fill="url(#kzP)" stroke="#2a0208" stroke-width="2.5"/>
      <circle cx="50" cy="50" r="33" fill="none" stroke="#ffd23d" stroke-width="2.5"/>
      <path d="M50 22l7 18h19l-15 11 6 19-17-12-17 12 6-19-15-11h19z" fill="#ffd23d" stroke="#6a3a04" stroke-width="1.5" stroke-linejoin="round"/>
      <text x="50" y="57" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="11" fill="#7a0614">BONUS</text></svg>`,
    // młot kowalski
    H: `<svg viewBox="0 0 100 100"><defs><linearGradient id="kzH" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e8eef6"/><stop offset=".5" stop-color="#8a97aa"/><stop offset="1" stop-color="#3a4252"/></linearGradient></defs>
      <g transform="rotate(-35 50 50)"><rect x="45" y="30" width="10" height="64" rx="4" fill="#8a4a20" stroke="#2a1206" stroke-width="3"/>
      <path d="M48 36v52" stroke="#c0783a" stroke-width="2"/>
      <path d="M18 10h58l8 8v20l-8 8H18z" fill="url(#kzH)" stroke="#1a1e28" stroke-width="3" stroke-linejoin="round"/>
      <path d="M22 16h50" stroke="#fff" stroke-width="3" opacity=".6" stroke-linecap="round"/>
      <rect x="10" y="14" width="8" height="28" rx="2" fill="#5a6478" stroke="#1a1e28" stroke-width="2.5"/></g>
      <path d="M78 74l10 4M74 82l8 8M84 64l10-2" stroke="#ffd23d" stroke-width="3" stroke-linecap="round"/></svg>`,
  };
  const coinTxt = (v) => String(v / 10).replace('.', ',');
  function coinSvg(v) {
    const big = v >= 100;
    return `<svg viewBox="0 0 100 100"><defs><radialGradient id="kzG" cx=".38" cy=".32"><stop offset="0" stop-color="#fff6c0"/><stop offset=".55" stop-color="#f5c02a"/><stop offset="1" stop-color="#8a5a06"/></radialGradient></defs>
      <circle cx="50" cy="50" r="42" fill="${big ? '#ff6a1a' : '#a8740c'}" stroke="#3a2402" stroke-width="3"/>
      <circle cx="50" cy="50" r="35" fill="url(#kzG)" stroke="#6a4204" stroke-width="2"/>
      <circle cx="50" cy="50" r="29" fill="none" stroke="#8a5a06" stroke-width="1.5" stroke-dasharray="3 3"/>
      <text x="50" y="${v >= 1000 ? 59 : 61}" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="${coinTxt(v).length > 3 ? 20 : 26}" fill="#5a2a02">×${coinTxt(v)}</text></svg>`;
  }
  const symHtml = (s) => (s[0] === 'C' ? coinSvg(+s.slice(1)) : SYM[s] || '');
  const NAMES = { h1: 'Korona', h2: 'Kielich', h3: 'Widły', l1: 'Rubin', l2: 'Szafir', l3: 'Szmaragd', l4: 'Ametyst' };
  const PAY = { h1: [4, 6, 10, 20, 60, 200], h2: [2.5, 4, 6, 12, 32, 100], h3: [1.6, 3, 4, 8, 20, 60],
    l1: [0.8, 1.2, 2, 4, 10, 32], l2: [0.6, 1, 1.6, 3.2, 8, 25], l3: [0.5, 0.8, 1.2, 2.5, 6, 16], l4: [0.4, 0.7, 1, 2, 5, 12] };
  const BUY = { zar: 64, inferno: 330 };
  const TIER = { 1: 'Żar', 2: 'Płomień', 3: 'Inferno' };
  const TIER_DESC = { 1: 'Rozgrzane pola zostają do końca bonusu', 2: 'Wszystkie pola od razu rozgrzane – pierwszy wybuch daje ×2', 3: 'Wszystkie pola od razu ×2 – i rosną dalej!' };
  const NORM = Object.keys(NAMES);
  const randSym = () => NORM[Math.floor(Math.random() * NORM.length)];
  const num = (x) => String(Math.round(x * 100) / 100).replace('.', ',');

  route('forge', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="seg" id="kz-mode"><button data-m="manual" class="active">Ręcznie</button><button data-m="auto">Auto</button></div>
          ${G.betField('kz-bet', 'forge')}
          <div id="kz-auto" class="hidden"><div class="field" style="margin:0"><label for="kz-count">Liczba spinów</label>
            <select class="select" id="kz-count">${[10, 25, 50, 100, 0].map((n) => `<option value="${n}">${n === 0 ? '∞ (do zatrzymania)' : n}</option>`).join('')}</select></div></div>
          <button class="btn btn-green btn-lg btn-block" id="kz-spin">${I.slots}Kręć</button>
          <div class="kz-buys">
            <button class="btn btn-block kz-buy" data-buy="zar">Kup Żar<span id="kz-c-zar"></span></button>
            <button class="btn btn-block kz-buy inferno" data-buy="inferno">Kup Inferno<span id="kz-c-inferno"></span></button>
          </div>
          <label class="check"><input type="checkbox" id="kz-fast"> Szybkie animacje</label>
          <div class="stat-pill hidden" id="kz-autostat"><span class="muted">Auto</span><span id="kz-autoinfo"></span></div>
          <p class="dim" style="font-size:13px;margin:0">Wygrywa <b>skupisko 5+</b> takich samych symboli stykających się bokami. Wygrane znikają, nowe spadają z góry.
            Pole, na którym coś wybuchło, się <b>rozgrzewa</b> – kolejne wybuchy na nim dają mnożnik <b>×2, ×4, ×8 … ×128</b>.
            <b>Młot</b> zbiera wszystkie <b>złote monety</b> (× mnożnik pola). 3/4/5 <b>pieczęci</b> = bonus Żar / Płomień / Inferno.
            Zwrot ≈ 96%, maks. wygrana 10 000×.</p>
        </div>
        <div class="game-stage kz-stage" id="kz-stage">
          <div class="recent-results"></div>
          <div class="kz-board">
            <div class="kz-title">PIEKIELNA <span>KUŹNIA</span></div>
            <div class="zl-hud"><div id="kz-fs" class="zl-chip hidden">Darmowe spiny: <b>0</b></div><div id="kz-tier" class="zl-chip gold hidden"><b></b></div></div>
            <div class="kz-gridwrap">
              <div class="kz-layer kz-heat" id="kz-heat"></div>
              <div class="kz-layer kz-grid" id="kz-grid"></div>
              <div class="kz-layer kz-badges" id="kz-badges"></div>
              <div class="zl-over hidden" id="kz-over"></div>
            </div>
            <div class="zl-win" id="kz-win">Rozpal kuźnię – postaw i kręć!</div>
          </div>
          <div class="zl-pay kz-pay">${NORM.map((k) => `<div><span class="zl-pi">${SYM[k]}</span><span><b>${esc(NAMES[k])}</b><small>5: ×${num(PAY[k][0])} · 8: ×${num(PAY[k][3])} · 13+: ×${num(PAY[k][5])}</small></span></div>`).join('')}
            <div><span class="zl-pi">${coinSvg(10)}</span><span><b>Złota moneta</b><small>0,2× – 50× stawki, wypłaca ją młot</small></span></div>
            <div><span class="zl-pi">${SYM.H}</span><span><b>Młot</b><small>zbiera wszystkie monety (2 młoty = 2×)</small></span></div>
            <div><span class="zl-pi">${SYM.S}</span><span><b>Pieczęć</b><small>3 Żar · 4 Płomień · 5 Inferno</small></span></div></div>
        </div>
      </div>
      ${G.gameFooter('Piekielna Kuźnia', 'forge')}`;

    const getBet = G.wireBet(view, 'kz-bet', 'forge');
    const gridEl = $('#kz-grid'), heatEl = $('#kz-heat'), badgeEl = $('#kz-badges'), over = $('#kz-over'), winEl = $('#kz-win'), stage = $('#kz-stage');
    const btn = $('#kz-spin'), fast = $('#kz-fast');
    // szybkie animacje: własny przełącznik gry, a dopóki gracz go nie ruszy – ustawienie z profilu
    fast.checked = typeof FX !== 'undefined' ? FX.fast('dk.forge.fast') : G.store.get('forge.fast', false);
    fast.onchange = () => G.store.set('forge.fast', fast.checked);
    let alive = true, busy = false, mode = 'manual', auto = null, grid = Array.from({ length: 30 }, randSym), heat = new Array(30).fill(0), pendingBonus = false;
    let lastUser = null;                                   // saldo z ostatniej odpowiedzi serwera (wyjście w trakcie animacji)
    const timers = [];
    // oprawa (js/fx/games/cascade.js): iskry, nabijanie kwoty, żar, młot i monety, bonus; bez niej – dotychczasowe animacje
    let X = null;
    if (typeof FX !== 'undefined' && FX.level() !== 'off') FX.game('cascade').then((m) => { if (m && alive) X = m.createCascade({ game: 'forge', board: $('.kz-gridwrap', view), win: winEl }); }).catch(() => {});
    const fxBig = () => typeof FX !== 'undefined' && FX.enabled();
    onLeave(() => { alive = false; auto = null; timers.forEach(clearTimeout); X?.reset(); if (lastUser) setUser(lastUser); });
    const T = (ms) => (fast.checked ? ms * 0.45 : ms);
    const wait = (ms) => new Promise((res) => timers.push(setTimeout(res, T(ms))));
    const updBuy = () => { for (const k in BUY) $(`#kz-c-${k}`).textContent = ` · ${fmt(getBet() * BUY[k])} ŻK`; };
    $('#kz-bet').addEventListener('input', updBuy); $$('.ig-btn', view).forEach((b) => b.addEventListener('click', updBuy)); updBuy();

    // ── warstwy: rozgrzanie pól (pod symbolami), symbole, znaczki mnożników (nad symbolami) ──
    heatEl.innerHTML = badgeEl.innerHTML = '';
    for (let i = 0; i < 30; i++) { heatEl.insertAdjacentHTML('beforeend', '<div class="kz-h"></div>'); badgeEl.insertAdjacentHTML('beforeend', '<div class="kz-b"></div>'); }
    const hCells = $$('.kz-h', heatEl), bCells = $$('.kz-b', badgeEl);
    function setHeat(m, anim = false) {
      m.forEach((v, i) => {
        const was = heat[i];
        hCells[i].className = `kz-h${v >= 2 ? ' hot' : v === 1 ? ' warm' : ''}`;
        hCells[i].dataset.l = v >= 2 ? Math.min(7, Math.log2(v)) : 0;
        bCells[i].className = `kz-b${v >= 2 ? ' on' : ''}`;
        bCells[i].textContent = v >= 2 ? `×${v}` : '';
        if (anim && v !== was && v >= 1) { bCells[i].classList.add('up'); hCells[i].classList.add('up'); if (v > was) X?.heat(hCells[i], v); }
      });
      heat = [...m];
    }
    function draw(g) {
      grid = g;
      gridEl.innerHTML = g.map((s, i) => `<div class="kz-cell${s[0] === 'C' ? ' coin' : s === 'S' ? ' s' : s === 'H' ? ' ham' : ''}" data-i="${i}">${symHtml(s)}</div>`).join('');
    }
    const cells = () => $$('.kz-cell', gridEl);
    const cellH = () => gridEl.clientHeight / 5;
    async function dropOut() {
      const h = cellH();
      cells().forEach((c, i) => c.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: `translateY(${h * 5.5}px)`, opacity: 0 }],
        { duration: T(340), delay: T(Math.floor(i / 5) * 40), easing: 'cubic-bezier(.5,0,.9,.4)', fill: 'forwards' }));
      await wait(340 + 5 * 40);
    }
    async function dropIn(g) {
      draw(g);
      const h = cellH();
      cells().forEach((c, i) => {
        const col = Math.floor(i / 5), row = i % 5;
        c.animate([{ transform: `translateY(${-h * 6}px)` }, { transform: 'translateY(0)' }],
          { duration: T(460), delay: T(col * 65 + (4 - row) * 26), easing: 'cubic-bezier(.25,1.2,.4,1)', fill: 'backwards' });
      });
      for (let c = 0; c < 6; c++) timers.push(setTimeout(() => { if (alive) Sound.play('reelStop'); }, T(c * 65 + 400)));
      await wait(6 * 65 + 500);
    }
    /** Kaskada: skupiska świecą, wybuchają (pola się rozgrzewają), reszta opada, nowe spadają z góry. */
    async function tumble(step, bet, run) {
      const winCells = new Set(step.wins.flatMap((w) => w.cells));
      cells().forEach((c, i) => { if (winCells.has(i)) c.classList.add('win'); });
      const x = step.wins.reduce((a, w) => a + w.x, 0);
      run.x += x;
      Sound.play('gem', Math.min(12, run.n++ * 2));
      winEl.innerHTML = step.wins.map((w) => `<span class="zl-wtag">${w.n}× ${esc(NAMES[w.s])}${w.mult >= 2 ? ` <i class="kz-mt">×${w.mult}</i>` : ''} <b>${fmt(Math.floor(bet * w.x))}</b></span>`).join('') +
        `<span class="zl-wsum">Razem: <b>${fmt(Math.floor(bet * run.x))} ŻK</b></span>`;
      X?.total($('.zl-wsum b', winEl), Math.floor(bet * run.x));
      await wait(800);
      const rem = new Set(step.removed);
      cells().forEach((c, i) => { if (rem.has(i)) c.animate([{ transform: 'scale(1)', opacity: 1, filter: 'brightness(1)' }, { transform: 'scale(1.3)', opacity: 0, filter: 'brightness(2.5)' }], { duration: T(260), fill: 'forwards' }); });
      X?.burst(cells().filter((c, i) => rem.has(i)), x);
      Sound.play('click');
      setHeat(step.m, true);
      await wait(300);
      const h = cellH(), from = new Array(30).fill(null);
      for (let c = 0; c < 6; c++) {
        const k = [0, 1, 2, 3, 4].filter((r) => rem.has(c * 5 + r)).length;
        if (!k) continue;
        const survivors = [0, 1, 2, 3, 4].filter((r) => !rem.has(c * 5 + r));
        survivors.forEach((oldRow, j) => { from[c * 5 + k + j] = (k + j - oldRow) * h; });
        for (let r = 0; r < k; r++) from[c * 5 + r] = (k + 0.6) * h;
      }
      draw(step.grid);
      bCells.forEach((b) => b.classList.remove('up')); hCells.forEach((b) => b.classList.remove('up'));
      cells().forEach((cel, i) => {
        if (from[i]) cel.animate([{ transform: `translateY(${-from[i]}px)` }, { transform: 'translateY(0)' }], { duration: T(360), easing: 'cubic-bezier(.3,1.25,.5,1)' });
      });
      await wait(390);
    }
    /** Młot uderza – monety lecą do wygranej. */
    async function collect(sp, bet) {
      const cs = cells();
      grid.forEach((s, i) => { if (s === 'H') { cs[i].classList.remove('strike'); void cs[i].offsetWidth; cs[i].classList.add('strike'); } });
      Sound.play('punch', 5);
      X?.strike(cs.filter((c, i) => grid[i] === 'H'));
      await wait(450);
      let k = 0;
      grid.forEach((s, i) => { if (s[0] === 'C') { timers.push(setTimeout(() => { if (!alive) return; cs[i].classList.add('grab'); Sound.play('coinIn' in Sound ? 'coinIn' : 'cashout'); }, T(k++ * 140))); } });
      // złote monety lecą z pól do licznika wygranej
      if (X) await Promise.all([X.coins(cs.filter((c, i) => grid[i][0] === 'C')), wait(k * 140 + 300)]);
      else await wait(k * 140 + 300);
      winEl.innerHTML = `<span class="zl-wsum">${sp.ham > 1 ? `${sp.ham} młoty × ` : 'Młot zbiera '}monety: <b class="gold">${fmt(Math.floor(bet * sp.coins))}</b>${sp.ham > 1 ? ` = <b>${fmt(Math.floor(bet * sp.coinX))} ŻK</b>` : ' ŻK'}</span>`;
      await wait(900);
    }
    function overlay(html, cls = '') { over.className = `zl-over ${cls}`; over.innerHTML = html; }
    const hideOver = () => { over.className = 'zl-over hidden'; };

    /** Jeden spin: spadanie, kaskady, młot. Zwraca wygraną spinu (× stawka). */
    async function playSpin(sp, bet) {
      X?.resetTotal();
      await dropOut();
      setHeat(sp.mStart);
      await dropIn(sp.grid);
      const run = { x: 0, n: 0 };
      for (const st of sp.steps) { if (!alive) return 0; await tumble(st, bet, run); }
      if (sp.ham > 0 && sp.coins > 0) await collect(sp, bet);
      else if (!sp.steps.length) winEl.innerHTML = '<span class="dim">Zimne kowadło – bez wygranej</span>';
      const x = sp.x + sp.coinX;
      if (x > 0 && sp.steps.length && sp.coinX > 0) winEl.innerHTML = `<span class="zl-wsum">Spin: <b>${fmt(Math.floor(bet * x))} ŻK</b></span>`;
      return x;
    }
    function setHud(left, tier) {
      if (left !== undefined) { $('#kz-fs').classList.toggle('hidden', left === null); if (left !== null) $('#kz-fs b').textContent = left; }
      if (tier !== undefined) { $('#kz-tier').classList.toggle('hidden', !tier); if (tier) $('#kz-tier b').textContent = `🔥 ${TIER[tier]}`; }
    }
    const bigWinTitle = (x) => (x >= 100 ? 'PIEKIELNY ŻAR!' : x >= 50 ? 'MEGA KUCIE!' : x >= 20 ? 'GORĄCO!' : '');

    async function finish(r) {
      setUser(r.user); lastUser = null;
      const paidX = r.payout / r.cost;
      const title = bigWinTitle(paidX);
      if (fxBig() && r.payout > 0) {
        // wspólne progi (Duża od 15× … Diabelska): ekran wielkiej wygranej z silnika efektów, mniejsze – monety i iskry
        if (r.capped) Sound.play('bigwin');
        await G.resultPop(stage, { mult: paidX, payout: r.payout, kind: r.payout > r.cost ? 'win' : 'push', bet: r.cost, note: r.capped ? 'Maksymalna wygrana!' : r.buy ? 'ceny bonusu' : '' });
      } else if (title) {
        Sound.play('bigwin');
        overlay(`<div class="zl-ov-t">${title}</div><div class="zl-ov-amt">${coin()}${fmt(r.payout)} ŻK</div><small>${num(paidX)}× ${r.buy ? 'ceny bonusu' : 'stawki'}${r.capped ? ' – maksymalna wygrana!' : ''}</small>`, 'big');
        await wait(2600); hideOver();
      } else if (r.payout > 0) {
        G.resultPop(stage, { mult: r.payout / r.cost, payout: r.payout, kind: r.payout >= r.cost ? 'win' : 'push' });
      } else if (!r.hadFree) Sound.play('lose');
      winEl.innerHTML = r.payout > 0 ? `<span class="zl-wsum">Wygrana: <b>${fmt(r.payout)} ŻK</b></span>` : '<span class="dim">Bez wygranej – kuźnia stygnie</span>';
      G.pushRecent(stage, `${num(paidX)}×`, r.payout > r.cost);
      return r;
    }
    async function nextFree() {
      try { return await api('/games/bonus/next', { game: 'forge' }); }
      catch (e) { pendingBonus = true; toast(`${e.message} – kliknij „Kręć”, aby dokończyć bonus`, 'err'); return null; }
    }
    async function resume() {
      let st;
      try { st = await api('/games/bonus/state', { game: 'forge' }); } catch (e) { toast(e.message, 'err'); return null; }
      if (!st.pending) { pendingBonus = false; return null; }
      pendingBonus = false;
      showBalance(state.user.balance);
      const out = await playFree({ ...st, tier: +st.side || 1 }, true);
      return out ? finish(out) : null;
    }
    /** st: bet, buy, tier, fsStart, step, last. Serwer ujawnia i wypłaca darmowe spiny po jednym. */
    async function playFree(st, resumed) {
      Sound.play('bigwin');
      const t = st.tier;
      overlay(resumed
        ? `<div class="zl-ov-t">${TIER[t].toUpperCase()} TRWA</div><div>Wracamy do przerwanego bonusu</div><small>${TIER_DESC[t]}</small>`
        : `<div class="zl-ov-t">${TIER[t].toUpperCase()}!</div><div>${st.buy ? 'Kupiony bonus' : 'Pieczęcie złamane'} – <b>${st.fsStart} darmowych spinów</b></div><small>${TIER_DESC[t]}</small>`, `intro t${t}`);
      X?.intro();
      await wait(2300); hideOver();
      setHeat(st.last ? st.last.m : new Array(30).fill(t === 3 ? 2 : t === 2 ? 1 : 0));
      let k = st.step || 0;
      setHud(st.fsStart, t);
      stage.classList.add('kz-free');
      try {
        for (;;) {
          if (!alive) return null;
          const n = await nextFree();
          if (!n) return null;
          lastUser = n.user;
          const sp = n.spin;
          showBalance(n.user.balance - n.added);
          $('#kz-fs b').textContent = `${k + 1} / ${k + 1 + sp.left}`;
          await playSpin(sp, st.bet);
          showBalance(n.user.balance);
          k++;
          if (sp.retrig) { Sound.play('bonus'); overlay('<div class="zl-ov-t small">+5 SPINÓW!</div><div>Kolejne pieczęcie w ogniu</div>', 'retrig'); X?.retrig(); await wait(1300); hideOver(); }
          if (n.done) {
            overlay(`<div class="zl-ov-t">KUŹNIA WYGASA</div><div>Wygrana z bonusu: <b>${fmt(Math.floor(n.final.bet * n.final.freeX))} ŻK</b></div>`, 'outro');
            X?.resetTotal(); X?.total($('b', over), Math.floor(n.final.bet * n.final.freeX));
            await wait(2000); hideOver();
            setHud(null, 0);
            setHeat(new Array(30).fill(0));
            return { ...n.final, user: n.user, hadFree: true };
          }
          await wait(250);
        }
      } finally { stage.classList.remove('kz-free'); }
    }

    async function play(buy) {
      const bet = getBet();
      let r;
      try { r = await api('/games/forge/spin', { amount: bet / 100, buy: buy || null }); }
      catch (e) { toast(e.message, 'err'); return null; }
      lastUser = r.user;
      if (!alive) { setUser(r.user); return null; }
      showBalance(r.user.balance - r.payout);
      G.clearPop(stage);
      Sound.play(buy ? 'bonus' : 'reelStart');
      if (r.base) {
        await playSpin(r.base, r.bet);
        if (r.tier) {
          cells().forEach((c, i) => { if (grid[i] === 'S') c.classList.add('win'); });
          X?.scatter(cells().filter((c, i) => grid[i] === 'S'));
          winEl.innerHTML = `<span class="zl-wsum">${r.base.sc}× Pieczęć – bonus <b class="gold">${TIER[r.tier]}</b>!</span>`;
          await wait(1100);
        }
      }
      if (!r.pending) return finish(r);
      showBalance(r.user.balance);
      const out = await playFree({ bet: r.bet, buy: r.buy, tier: r.tier, fsStart: r.fsStart, step: 0, last: null }, false);
      return out ? finish(out) : null;
    }

    function setBtns() {
      btn.toggleAttribute('data-no-cost', busy || !!auto || pendingBonus);
      if (auto) { btn.className = 'btn btn-red btn-lg btn-block'; btn.innerHTML = 'Zatrzymaj auto'; btn.disabled = false; }
      else { btn.className = 'btn btn-green btn-lg btn-block'; btn.innerHTML = mode === 'auto' ? `${I.slots}Start auto` : `${I.slots}Kręć`; btn.disabled = busy; }
      $$('.kz-buy', view).forEach((b) => (b.disabled = busy || !!auto));
      $$('#kz-mode button, #kz-count', view).forEach((e) => (e.disabled = !!auto || busy));
      $('#kz-bet').disabled = busy || !!auto;
    }
    $$('#kz-mode button').forEach((b) => (b.onclick = () => {
      mode = b.dataset.m;
      $$('#kz-mode button').forEach((x) => x.classList.toggle('active', x === b));
      $('#kz-auto').classList.toggle('hidden', mode !== 'auto');
      setBtns();
    }));
    async function once(buy) { busy = true; setBtns(); try { return await play(buy); } finally { busy = false; if (alive) setBtns(); } }
    async function runAuto() {
      const total = +$('#kz-count').value;
      const st = { done: 0, profit: 0 };
      const info = () => { $('#kz-autoinfo').innerHTML = `${st.done}${total ? ' / ' + total : ''} · bilans <span class="${st.profit >= 0 ? 'pos' : 'neg'}">${st.profit >= 0 ? '+' : ''}${fmt(st.profit)}</span>`; };
      auto = st; $('#kz-autostat').classList.remove('hidden'); setBtns();
      while (auto && alive && (!total || st.done < total)) {
        info();
        busy = true;
        let r;
        try { r = await play(null); } finally { busy = false; }
        if (!r) break;
        st.done++; st.profit += r.payout - r.cost;
        info();
        await wait(300);
      }
      if (alive) toast(`Auto zakończone: ${st.done} spinów, bilans ${st.profit >= 0 ? '+' : ''}${fmt(st.profit)} ŻK`, 'ok');
      auto = null; if (alive) setBtns();
    }
    btn.onclick = () => {
      if (!requireLogin()) return;
      if (auto) { auto = null; btn.disabled = true; btn.innerHTML = 'Zatrzymuję…'; return; }
      if (busy) return;
      if (pendingBonus) { busy = true; setBtns(); resume().finally(() => { busy = false; if (alive) setBtns(); }); return; }
      if (mode === 'auto') runAuto(); else once(null);
    };
    $$('.kz-buy', view).forEach((b) => (b.onclick = async () => {
      if (!requireLogin() || busy || auto) return;
      const k = b.dataset.buy;
      if (!(await ask(`Kupić bonus ${k === 'zar' ? 'Żar' : 'Inferno'} (10 darmowych spinów) za ${fmt(getBet() * BUY[k])} ŻK?`, { title: 'Kup bonus', ok: 'Kupuję' })) || busy || auto) return;
      once(k);
    }));
    draw(grid);
    setBtns();
    if (state.user) {
      busy = true; setBtns();
      resume().catch(() => {}).finally(() => { busy = false; if (alive) setBtns(); });
    }
  });

  window.Forge = { SYM, NAMES, symHtml, coinSvg };
})();
