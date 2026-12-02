/* Diabełskie Kasyno – „Niebo kontra Piekło”: automat 5×5, 15 linii, wybór strony, dzikie z mnożnikami, darmowe spiny.
   Wynik losuje baza (dk_nvp_spin) – tu tylko animacja. Grafika: własne rysunki SVG. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, esc, $, $$, route, onLeave, state, setUser, showBalance, requireLogin } = App;
  const G = Games;

  const LINES = [[2,2,2,2,2],[1,1,1,1,1],[3,3,3,3,3],[0,0,0,0,0],[4,4,4,4,4],[0,1,2,3,4],[4,3,2,1,0],[1,2,3,2,1],[3,2,1,2,3],[2,1,0,1,2],[2,3,4,3,2],[1,2,1,2,1],[3,2,3,2,3],[0,0,2,4,4],[4,4,2,0,0]];
  const PAY = { h1: [1.25, 3.75, 12.5], h2: [1, 2.5, 7.5], h3: [0.75, 1.9, 5], h4: [0.6, 1.5, 3.75], l1: [0.4, 0.75, 1.9], l2: [0.3, 0.6, 1.5], l3: [0.25, 0.5, 1.25], l4: [0.2, 0.4, 1] };
  const NAMES = { h1: 'Złoty klucz', h2: 'Skrzydła', h3: 'Kocioł', h4: 'Aureola', l1: 'Widły', l2: 'Harfa', l3: 'Płomień', l4: 'Pióro' };
  const SIDES = {
    heaven: { name: 'Niebo', hero: 'Anioł Gabryś', desc: 'Częstsze dzikie ×2–×10. W bonusie jeszcze więcej dzikich, do ×25.', color: '#ffd76a' },
    hell: { name: 'Piekło', hero: 'Diabeł Lucek', desc: 'Rzadsze dzikie, ale do ×100. W bonusie dzikie zostają do końca.', color: '#ff3b4f' },
  };

  // ───────── symbole (własne rysunki) ─────────
  const SYM = {
    l4: `<svg viewBox="0 0 100 100"><path d="M74 12C40 20 22 52 24 86l6-2C32 56 46 34 74 12z" fill="#f4f6ff" stroke="#8a93b8" stroke-width="2.5"/>
      <path d="M74 12C52 30 38 54 30 84" stroke="#b9c1e0" stroke-width="2.5" fill="none"/><path d="M60 26l10 2M50 38l12 1M42 52l12 0M36 64l10-1" stroke="#c9cfea" stroke-width="2"/></svg>`,
    l3: `<svg viewBox="0 0 100 100"><path d="M50 8c8 18 30 28 28 52-2 20-16 32-28 32S22 80 22 60c0-14 10-20 12-32 6 8 6 14 10 16 2-14 2-24 6-36z" fill="#ff5a1f" stroke="#7a1a05" stroke-width="2.5"/>
      <path d="M50 44c6 10 16 16 14 30-2 10-8 14-14 14s-14-6-14-16c0-8 6-10 8-18 3 4 4 6 6 7z" fill="#ffd23d"/></svg>`,
    l2: `<svg viewBox="0 0 100 100"><path d="M26 88V20q30-14 50 18 8 14 0 34l-8 16z" fill="none" stroke="#e8b923" stroke-width="7" stroke-linejoin="round"/>
      <path d="M26 88h46" stroke="#b5860c" stroke-width="7" stroke-linecap="round"/>${[36, 44, 52, 60, 68].map((x, i) => `<path d="M${x} ${24 + i * 4}V86" stroke="#fff6d0" stroke-width="1.6"/>`).join('')}
      <circle cx="26" cy="20" r="6" fill="#ffe27a" stroke="#8a6105" stroke-width="2"/></svg>`,
    l1: `<svg viewBox="0 0 100 100"><path d="M50 92V40" stroke="#5a2a14" stroke-width="7" stroke-linecap="round"/>
      <path d="M26 14v22q0 10 24 10t24-10V14" fill="none" stroke="#9aa3b5" stroke-width="7" stroke-linecap="round"/><path d="M50 14v32" stroke="#9aa3b5" stroke-width="7" stroke-linecap="round"/>
      <path d="M22 18l4-8 4 8M46 18l4-8 4 8M70 18l4-8 4 8" fill="#c9d1e0" stroke="#5c6475" stroke-width="1.5"/></svg>`,
    h4: `<svg viewBox="0 0 100 100"><defs><linearGradient id="nva" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6c0"/><stop offset="1" stop-color="#e0a51c"/></linearGradient></defs>
      <ellipse cx="50" cy="50" rx="38" ry="16" fill="none" stroke="url(#nva)" stroke-width="10"/><ellipse cx="50" cy="50" rx="38" ry="16" fill="none" stroke="#8a6105" stroke-width="2"/>
      <ellipse cx="50" cy="50" rx="44" ry="22" fill="none" stroke="#fff2a0" stroke-width="2" opacity=".4"/>${[[20, 30], [82, 32], [50, 76]].map(([x, y]) => `<path d="M${x} ${y - 5}l1.5 3.5 3.5 1.5-3.5 1.5-1.5 3.5-1.5-3.5-3.5-1.5 3.5-1.5z" fill="#fff"/>`).join('')}</svg>`,
    h3: `<svg viewBox="0 0 100 100"><ellipse cx="50" cy="40" rx="36" ry="10" fill="#4cd964" stroke="#1b5e20" stroke-width="2"/>
      <path d="M14 40q0 46 36 46t36-46" fill="#3a3a44" stroke="#111" stroke-width="3"/><path d="M14 40h72" stroke="#111" stroke-width="3"/>
      <circle cx="40" cy="34" r="5" fill="#a5ff9e"/><circle cx="58" cy="30" r="3.5" fill="#a5ff9e"/><circle cx="64" cy="22" r="2.5" fill="#a5ff9e" opacity=".8"/>
      <path d="M24 86l-6 8M76 86l6 8" stroke="#111" stroke-width="4"/><path d="M30 58q20 10 40 0" stroke="#5a5a66" stroke-width="3" fill="none"/></svg>`,
    h2: `<svg viewBox="0 0 100 100">${[-1, 1].map((d) => `<g transform="translate(50 50) scale(${d} 1)">
      <path d="M4 -6C20 -36 44 -38 46 -30C40 -24 44 -18 40 -12C36 -6 40 0 34 6C28 12 28 18 20 22C12 24 6 14 4 4z" fill="#fbfcff" stroke="#8a93b8" stroke-width="2.5"/>
      <path d="M10 -2C20 -14 30 -20 40 -24M10 6C18 0 26 -4 34 -6M10 14C16 12 20 10 24 12" stroke="#c9cfea" stroke-width="2" fill="none"/></g>`).join('')}
      <circle cx="50" cy="50" r="5" fill="#ffd76a" stroke="#8a6105" stroke-width="2"/></svg>`,
    h1: `<svg viewBox="0 0 100 100"><defs><linearGradient id="nvk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff2a8"/><stop offset=".5" stop-color="#f2b81f"/><stop offset="1" stop-color="#8f5c06"/></linearGradient></defs>
      <circle cx="30" cy="32" r="18" fill="none" stroke="url(#nvk)" stroke-width="9"/><circle cx="30" cy="32" r="6" fill="#c41e2e"/>
      <path d="M42 44l40 40" stroke="url(#nvk)" stroke-width="10" stroke-linecap="round"/><path d="M66 68l8-8M74 76l8-8" stroke="url(#nvk)" stroke-width="8" stroke-linecap="round"/>
      <path d="M42 44l40 40" stroke="#6b4304" stroke-width="1.5" opacity=".6"/></svg>`,
    S: `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="#fff4c8" stroke="#3a0a14" stroke-width="3"/>
      <path d="M50 6a44 44 0 0 1 0 88z" fill="#c4142e"/><circle cx="50" cy="50" r="44" fill="none" stroke="#3a0a14" stroke-width="3"/>
      <g transform="rotate(45 50 50)"><rect x="47" y="12" width="6" height="58" fill="#e8ecf5" stroke="#3a3f52" stroke-width="1.5"/><rect x="36" y="68" width="28" height="6" rx="2" fill="#d6a520"/><rect x="47" y="74" width="6" height="14" fill="#6b3a1a"/></g>
      <g transform="rotate(-45 50 50)"><path d="M50 88V30" stroke="#3a1a0a" stroke-width="5"/><path d="M38 14v12q0 6 12 6t12-6V14M50 12v20" fill="none" stroke="#2b2b33" stroke-width="5" stroke-linecap="round"/></g>
      <rect x="18" y="40" width="64" height="20" rx="6" fill="#1a0a10" opacity=".85"/><text x="50" y="56" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="15" fill="#ffd23d">BITWA</text></svg>`,
  };
  function wildSvg(side, v) {
    const heaven = side === 'heaven';
    const face = heaven
      ? `<ellipse cx="50" cy="20" rx="22" ry="7" fill="none" stroke="#ffd76a" stroke-width="5"/><circle cx="50" cy="50" r="26" fill="#ffe0c4" stroke="#7a5a3a" stroke-width="2.5"/>
         <path d="M26 44q2-24 24-24t24 24q-6-12-24-12t-24 12z" fill="#ffd76a"/><circle cx="41" cy="52" r="3" fill="#2a3a6a"/><circle cx="59" cy="52" r="3" fill="#2a3a6a"/>
         <path d="M42 62q8 6 16 0" stroke="#a3524a" stroke-width="3" fill="none" stroke-linecap="round"/>`
      : `<path d="M28 36l-10-24 22 14zM72 36l10-24-22 14z" fill="#2a0a0a" stroke="#000" stroke-width="2"/><circle cx="50" cy="50" r="26" fill="#d4142e" stroke="#3a0610" stroke-width="2.5"/>
         <path d="M36 46l10 4M64 46l-10 4" stroke="#000" stroke-width="3.5" stroke-linecap="round"/><circle cx="42" cy="54" r="3" fill="#ffd23d"/><circle cx="58" cy="54" r="3" fill="#ffd23d"/>
         <path d="M38 64q12 10 24 0" stroke="#000" stroke-width="3" fill="#fff"/><path d="M46 72l4 8 4-8z" fill="#2a0a0a"/>`;
    return `<svg viewBox="0 0 100 100"><rect x="4" y="4" width="92" height="92" rx="16" fill="${heaven ? '#2a4a9a' : '#3a0610'}" stroke="${heaven ? '#ffd76a' : '#ff6b3d'}" stroke-width="4"/>
      ${face}<rect x="26" y="78" width="48" height="18" rx="9" fill="${heaven ? '#ffd76a' : '#ffd23d'}" stroke="#1a0a10" stroke-width="2"/>
      <text x="50" y="92" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="15" fill="#1a0a10">×${v}</text></svg>`;
  }
  let curSide = 'heaven';
  const symHtml = (s) => (s[0] === 'W' ? wildSvg(curSide, +s.slice(1)) : SYM[s] || '');
  const NORM = Object.keys(PAY);
  const randSym = () => NORM[Math.floor(Math.random() * NORM.length)];

  // ───────── postacie ─────────
  function hero(side) {
    if (side === 'heaven') return `<svg viewBox="0 0 160 260" class="nv-hsvg">
      <ellipse cx="80" cy="250" rx="46" ry="7" fill="#000" opacity=".35"/>
      <g class="nv-wings"><path d="M70 100C30 60 6 80 10 120c14-6 26-4 34 6-10 4-14 14-12 24 12-8 24-8 34 0z" fill="#fbfcff" stroke="#8a93b8" stroke-width="2.5"/>
      <path d="M90 100c40-40 64-20 60 20-14-6-26-4-34 6 10 4 14 14 12 24-12-8-24-8-34 0z" fill="#fbfcff" stroke="#8a93b8" stroke-width="2.5"/></g>
      <path d="M54 96q26-12 52 0l14 148H40z" fill="#f4f6ff" stroke="#6a7090" stroke-width="2.5"/><path d="M80 96v148" stroke="#d7dbef" stroke-width="3"/>
      <path d="M56 150h48" stroke="#ffd76a" stroke-width="6"/>
      <g class="nv-weapon"><path d="M112 108l26-64" stroke="#e8ecf5" stroke-width="7" stroke-linecap="round"/><path d="M110 112l-8-6M116 114l8 6" stroke="#d6a520" stroke-width="6" stroke-linecap="round"/>
        <circle cx="110" cy="118" r="10" fill="#ffe0c4" stroke="#6a5040" stroke-width="2"/></g>
      <rect x="72" y="76" width="16" height="18" fill="#f2cfae"/>
      <circle cx="80" cy="56" r="24" fill="#ffe0c4" stroke="#6a5040" stroke-width="2.5"/>
      <path d="M56 52q2-26 24-26t24 26q-8-14-24-14t-24 14z" fill="#ffd76a" stroke="#a37a1c" stroke-width="2"/>
      <circle cx="71" cy="58" r="2.8" fill="#2a3a6a"/><circle cx="89" cy="58" r="2.8" fill="#2a3a6a"/><path d="M73 68q7 5 14 0" stroke="#a3524a" stroke-width="3" fill="none" stroke-linecap="round"/>
      <ellipse cx="80" cy="22" rx="20" ry="6" fill="none" stroke="#ffd76a" stroke-width="5"/></svg>`;
    return `<svg viewBox="0 0 160 260" class="nv-hsvg">
      <ellipse cx="80" cy="250" rx="46" ry="7" fill="#000" opacity=".35"/>
      <path d="M100 200q40 10 30 40-6 12 4 14" stroke="#a3101f" stroke-width="6" fill="none"/><path d="M130 250l10 6-12 2z" fill="#a3101f"/>
      <path d="M54 96q26-12 52 0l10 150H44z" fill="#a3101f" stroke="#3a0610" stroke-width="2.5"/>
      <path d="M58 140h44" stroke="#2a0a0a" stroke-width="7"/><circle cx="80" cy="140" r="5" fill="#ffd23d"/>
      <g class="nv-weapon"><path d="M114 128l20-96" stroke="#2a1208" stroke-width="6" stroke-linecap="round"/>
        <path d="M120 36l2-14M134 38l2-14M148 40l2-14M120 36q14 8 28 4" stroke="#2b2b33" stroke-width="5" fill="none" stroke-linecap="round"/>
        <circle cx="114" cy="126" r="10" fill="#d4142e" stroke="#3a0610" stroke-width="2"/></g>
      <rect x="72" y="76" width="16" height="18" fill="#b5102a"/>
      <path d="M60 40l-12-26 22 16zM100 40l12-26-22 16z" fill="#2a0a0a" stroke="#000" stroke-width="2"/>
      <circle cx="80" cy="56" r="24" fill="#d4142e" stroke="#3a0610" stroke-width="2.5"/>
      <path d="M66 50l9 4M94 50l-9 4" stroke="#000" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="72" cy="58" r="3" fill="#ffd23d"/><circle cx="88" cy="58" r="3" fill="#ffd23d"/>
      <path d="M68 68q12 10 24 0" stroke="#000" stroke-width="3" fill="#fff"/><path d="M74 78l6 12 6-12z" fill="#2a0a0a"/></svg>`;
  }

  route('nvp', (view) => {
    curSide = G.store.get('nvp.side', 'heaven');
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="nv-sides" id="nv-sides">${Object.entries(SIDES).map(([k, s]) => `<button class="nv-side ${k}" data-s="${k}"><b>${s.name}</b><small>${s.desc}</small></button>`).join('')}</div>
          <div class="seg" id="nv-mode"><button data-m="manual" class="active">Ręcznie</button><button data-m="auto">Auto</button></div>
          ${G.betField('nv-bet', G.store.get('bet.nvp', 1))}
          <div id="nv-auto" class="hidden"><div class="field" style="margin:0"><label for="nv-count">Liczba spinów</label>
            <select class="select" id="nv-count">${[10, 25, 50, 100, 0].map((n) => `<option value="${n}">${n === 0 ? '∞ (do zatrzymania)' : n}</option>`).join('')}</select></div></div>
          <button class="btn btn-green btn-lg btn-block" id="nv-spin">${I.slots}Kręć</button>
          <button class="btn btn-block nv-buy" id="nv-buy">Kup bitwę <span id="nv-buycost"></span></button>
          <label class="check"><input type="checkbox" id="nv-fast"> Szybkie animacje</label>
          <div class="stat-pill hidden" id="nv-autostat"><span class="muted">Auto</span><span id="nv-autoinfo"></span></div>
          <p class="dim" style="font-size:13px;margin:0">15 linii, wygrana za 3+ takie same symbole od lewej. Dzikie (na bębnach 2–4) zastępują symbole, a ich mnożniki na jednej linii się sumują.
            3+ symbole <b>BITWA</b> = 10 darmowych spinów (kolejne 3+ = +5). Bitwę można kupić za 100× stawki. Zwrot ≈ 95–97%, maks. wygrana 10 000×.</p>
        </div>
        <div class="game-stage nv-stage" id="nv-stage">
          <div class="recent-results"></div>
          <div class="nv-arena">
            <div class="nv-hero heaven" id="nv-h-heaven">${hero('heaven')}<div class="nv-name">Anioł Gabryś<small>NIEBO</small></div></div>
            <div class="nv-board">
              <div class="nv-title"><span class="h">NIEBO</span> <i>kontra</i> <span class="p">PIEKŁO</span></div>
              <div class="zl-hud"><div id="nv-fs" class="zl-chip hidden">Darmowe spiny: <b>0</b></div><div id="nv-sum" class="zl-chip gold hidden">Bonus: <b>0</b></div></div>
              <div class="nv-gridwrap"><div class="nv-grid" id="nv-grid"></div><svg class="nv-lines" id="nv-lines" viewBox="0 0 500 500" preserveAspectRatio="none"></svg><div class="zl-over hidden" id="nv-over"></div></div>
              <div class="zl-win" id="nv-win">Wybierz stronę i kręć!</div>
            </div>
            <div class="nv-hero hell" id="nv-h-hell">${hero('hell')}<div class="nv-name">Diabeł Lucek<small>PIEKŁO</small></div></div>
          </div>
          <div class="zl-pay">${Object.keys(PAY).map((k) => `<div><span class="zl-pi">${SYM[k]}</span><span><b>${esc(NAMES[k])}</b><small>3× ×${String(PAY[k][0]).replace('.', ',')} · 4× ×${String(PAY[k][1]).replace('.', ',')} · 5× ×${String(PAY[k][2]).replace('.', ',')}</small></span></div>`).join('')}
            <div><span class="zl-pi">${SYM.S}</span><span><b>Bitwa</b><small>3× ×2 · 4× ×5 · 5+ ×20 + bonus</small></span></div></div>
        </div>
      </div>
      ${G.gameFooter('Niebo kontra Piekło', 'nvp')}`;

    const getBet = G.wireBet(view, 'nv-bet', 'nvp');
    const gridEl = $('#nv-grid'), linesEl = $('#nv-lines'), over = $('#nv-over'), winEl = $('#nv-win'), stage = $('#nv-stage');
    const btn = $('#nv-spin'), buyBtn = $('#nv-buy'), fast = $('#nv-fast');
    fast.checked = G.store.get('nvp.fast', false);
    fast.onchange = () => G.store.set('nvp.fast', fast.checked);
    let alive = true, busy = false, mode = 'manual', auto = null, grid = Array.from({ length: 25 }, randSym), sticky = null;
    const timers = [];
    onLeave(() => { alive = false; auto = null; timers.forEach(clearTimeout); });
    const T = (ms) => (fast.checked ? ms * 0.45 : ms);
    const wait = (ms) => new Promise((res) => timers.push(setTimeout(res, T(ms))));
    const updBuy = () => { $('#nv-buycost').textContent = `· ${fmt(getBet() * 100)} ŻK`; };
    $('#nv-bet').addEventListener('input', updBuy); $$('.ig-btn', view).forEach((b) => b.addEventListener('click', updBuy)); updBuy();

    function setSide(s) {
      curSide = s; G.store.set('nvp.side', s);
      $$('.nv-side', view).forEach((b) => b.classList.toggle('active', b.dataset.s === s));
      $('#nv-h-heaven').classList.toggle('dim', s !== 'heaven'); $('#nv-h-hell').classList.toggle('dim', s !== 'hell');
      stage.dataset.side = s;
      draw(grid.map((x) => (x[0] === 'W' ? x : x)));
    }
    $$('.nv-side', view).forEach((b) => (b.onclick = () => { if (!busy && !auto) { setSide(b.dataset.s); Sound.play('click'); } }));

    // ── bębny ──
    function draw(g) {
      grid = g;
      gridEl.innerHTML = [0, 1, 2, 3, 4].map((r) => `<div class="nv-reel"><div class="nv-strip">${g.slice(r * 5, r * 5 + 5).map((s, k) => `<div class="nv-cell${s[0] === 'W' ? ' w' : s === 'S' ? ' s' : ''}${sticky && sticky[r * 5 + k] ? ' sticky' : ''}" data-i="${r * 5 + k}">${symHtml(s)}</div>`).join('')}</div></div>`).join('');
    }
    const cellsAll = () => $$('.nv-cell', gridEl);
    async function spinReels(g) {
      linesEl.innerHTML = '';
      const reels = $$('.nv-reel', gridEl);
      const h = gridEl.clientHeight / 5;
      let maxT = 0;
      reels.forEach((reel, r) => {
        const strip = $('.nv-strip', reel);
        const cur = g.slice(r * 5, r * 5 + 5);
        const fill = Array.from({ length: (fast.checked ? 6 : 12) + r * (fast.checked ? 2 : 4) }, randSym);
        const all = [...cur, ...fill, ...grid.slice(r * 5, r * 5 + 5)];
        strip.innerHTML = all.map((s, k) => `<div class="nv-cell${s[0] === 'W' ? ' w' : s === 'S' ? ' s' : ''}${k < 5 && sticky && sticky[r * 5 + k] ? ' sticky' : ''}">${symHtml(s)}</div>`).join('');
        strip.style.transition = 'none';
        strip.style.transform = `translateY(-${(all.length - 5) * h}px)`;
        void strip.offsetHeight;
        const dur = T(900 + r * 260);
        maxT = Math.max(maxT, dur);
        strip.style.transition = `transform ${dur}ms cubic-bezier(.15,.75,.25,1.05)`;
        strip.style.transform = 'translateY(0)';
        timers.push(setTimeout(() => { if (alive) Sound.play('reelStop'); }, dur - 60));
      });
      await new Promise((res) => timers.push(setTimeout(res, maxT + 80)));
      draw(g);
    }
    function lineSvg(w, k) {
      const pts = LINES[w.line - 1].map((row, reel) => `${reel * 100 + 50},${row * 100 + 50}`).join(' ');
      const col = ['#ffd23d', '#4cd964', '#ff5a8a', '#5ab4ff', '#c38bff'][k % 5];
      return `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>`;
    }
    async function strike(mult) {
      const h = $(`#nv-h-${curSide}`), o = $(`#nv-h-${curSide === 'heaven' ? 'hell' : 'heaven'}`);
      h.classList.remove('strike'); o.classList.remove('hit'); void h.offsetWidth;
      h.classList.add('strike'); o.classList.add('hit');
      Sound.play('punch', mult);
      await wait(520);
    }
    /** Pokazuje wygrane linie spinu. Zwraca wygraną (× stawka). */
    async function showWins(sp, bet) {
      if (!sp.wins.length) return 0;
      linesEl.innerHTML = sp.wins.map(lineSvg).join('');
      const winCells = new Set(sp.wins.flatMap((w) => w.cells));
      cellsAll().forEach((c) => c.classList.toggle('win', winCells.has(+c.dataset.i)));
      Sound.play(sp.x >= 5 ? 'win' : 'gem', 4);
      const mults = sp.wins.filter((w) => w.mult > 0);
      for (const w of mults) {
        if (!alive) return 0;
        cellsAll().forEach((c) => { if (w.cells.includes(+c.dataset.i) && grid[+c.dataset.i][0] === 'W') { c.classList.remove('boom'); void c.offsetWidth; c.classList.add('boom'); } });
        winEl.innerHTML = `<span class="zl-wsum">Linia ${w.line}: ${w.n}× ${esc(NAMES[w.s])} × <b class="gold">${w.mult}</b> = <b>${fmt(Math.floor(bet * w.x))} ŻK</b></span>`;
        await strike(w.mult);
      }
      winEl.innerHTML = `<span class="zl-wsum">${sp.wins.length} ${sp.wins.length === 1 ? 'linia' : sp.wins.length < 5 ? 'linie' : 'linii'}: <b>${fmt(Math.floor(bet * sp.x))} ŻK</b></span>`;
      await wait(mults.length ? 600 : 900);
      return sp.x;
    }
    function overlay(html, cls = '') { over.className = `zl-over ${cls}`; over.innerHTML = html; }
    const hideOver = () => { over.className = 'zl-over hidden'; };
    const setChip = (id, v) => { $(id).classList.toggle('hidden', v === null); if (v !== null) $(id + ' b').innerHTML = v; };
    const bigTitle = (x) => (x >= 100 ? (curSide === 'heaven' ? 'BOSKI TRIUMF!' : 'PIEKIELNA WYGRANA!') : x >= 50 ? 'WIELKA BITWA!' : x >= 20 ? 'NIEZŁE STARCIE!' : '');

    async function play(buy) {
      const bet = getBet();
      let r;
      try { r = await api('/games/nvp/spin', { amount: bet / 100, side: curSide, buy }); }
      catch (e) { toast(e.message, 'err'); return null; }
      if (!alive) return null;
      showBalance(r.user.balance - r.payout);
      G.clearPop(stage);
      sticky = null;
      Sound.play(buy ? 'bonus' : 'reelStart');
      if (r.base) {
        await spinReels(r.base.grid);
        await showWins(r.base, r.bet);
        if (r.scatterX) {
          cellsAll().forEach((c) => c.classList.toggle('win', grid[+c.dataset.i] === 'S'));
          winEl.innerHTML = `<span class="zl-wsum">${r.base.sc}× BITWA: <b>${fmt(Math.floor(r.bet * r.scatterX))} ŻK</b></span>`;
          await wait(900);
        } else if (!r.base.wins.length) winEl.innerHTML = '<span class="dim">Bez wygranej</span>';
      }
      if (r.free.length) {
        Sound.play('bigwin');
        overlay(`<div class="zl-ov-t">BITWA!</div><div>${buy ? 'Kupiona bitwa' : 'Niebo i Piekło ruszają do boju'} – <b>10 darmowych spinów</b></div>
          <small>${curSide === 'heaven' ? 'Niebo: więcej dzikich, mnożniki do ×25' : 'Piekło: dzikie zostają na planszy do końca bitwy'}</small>`, 'intro');
        await wait(2200); hideOver();
        if (curSide === 'hell') sticky = new Array(25).fill(null);
        for (let k = 0; k < r.free.length; k++) {
          if (!alive) return null;
          const sp = r.free[k];
          setChip('#nv-fs', `${k + 1} / ${k + 1 + sp.left}`);
          await spinReels(sp.grid);
          if (sticky) { sp.grid.forEach((s, i) => { if (s[0] === 'W') sticky[i] = s; }); draw(sp.grid); }
          await showWins(sp, r.bet);
          if (!sp.wins.length) winEl.innerHTML = '<span class="dim">Pudło – walka trwa</span>';
          setChip('#nv-sum', `${fmt(Math.floor(r.bet * sp.sumX))} ŻK`);
          if (sp.retrig) { Sound.play('bonus'); overlay('<div class="zl-ov-t small">+5 SPINÓW!</div><div>Posiłki dotarły na pole bitwy</div>', 'retrig'); await wait(1300); hideOver(); }
          await wait(250);
        }
        overlay(`<div class="zl-ov-t">KONIEC BITWY</div><div>Wygrana z bonusu: <b>${fmt(Math.floor(r.bet * r.freeX))} ŻK</b></div>`, 'outro');
        await wait(2000); hideOver();
        setChip('#nv-fs', null); setChip('#nv-sum', null);
        sticky = null; draw(grid);
      }
      setUser(r.user);
      const title = bigTitle(r.totalX);
      if (title) {
        Sound.play('bigwin');
        overlay(`<div class="zl-ov-t">${title}</div><div class="zl-ov-amt">${coin()}${fmt(r.payout)} ŻK</div><small>${String(Math.round(r.totalX * 100) / 100).replace('.', ',')}× stawki${r.capped ? ' – maksymalna wygrana!' : ''}</small>`, 'big');
        await wait(2600); hideOver();
      } else if (r.payout > 0) {
        G.resultPop(stage, { mult: r.payout / r.cost, payout: r.payout, kind: r.payout >= r.cost ? 'win' : 'push' });
      } else if (!r.free.length) Sound.play('lose');
      if (r.payout > 0) winEl.innerHTML = `<span class="zl-wsum">Wygrana: <b>${fmt(r.payout)} ŻK</b></span>`;
      G.pushRecent(stage, `${String(Math.round((r.payout / r.bet) * 100) / 100).replace('.', ',')}×`, r.payout > r.cost);
      return r;
    }

    function setBtns() {
      if (auto) { btn.className = 'btn btn-red btn-lg btn-block'; btn.innerHTML = 'Zatrzymaj auto'; btn.disabled = false; }
      else { btn.className = 'btn btn-green btn-lg btn-block'; btn.innerHTML = mode === 'auto' ? `${I.slots}Start auto` : `${I.slots}Kręć`; btn.disabled = busy; }
      buyBtn.disabled = busy || !!auto;
      $$('#nv-mode button, #nv-count, .nv-side', view).forEach((e) => (e.disabled = !!auto || busy));
      $('#nv-bet').disabled = busy || !!auto;
    }
    $$('#nv-mode button').forEach((b) => (b.onclick = () => {
      mode = b.dataset.m;
      $$('#nv-mode button').forEach((x) => x.classList.toggle('active', x === b));
      $('#nv-auto').classList.toggle('hidden', mode !== 'auto');
      setBtns();
    }));
    async function once(buy) { busy = true; setBtns(); try { return await play(buy); } finally { busy = false; if (alive) setBtns(); } }
    async function runAuto() {
      const total = +$('#nv-count').value;
      const st = { done: 0, profit: 0 };
      auto = st; $('#nv-autostat').classList.remove('hidden'); setBtns();
      const info = () => { $('#nv-autoinfo').innerHTML = `${st.done}${total ? ' / ' + total : ''} · bilans <span class="${st.profit >= 0 ? 'pos' : 'neg'}">${st.profit >= 0 ? '+' : ''}${fmt(st.profit)}</span>`; };
      while (auto && alive && (!total || st.done < total)) {
        info();
        busy = true;
        let r;
        try { r = await play(false); } finally { busy = false; }
        if (!r) break;
        st.done++; st.profit += r.payout - r.cost; info();
        await wait(300);
      }
      if (alive) toast(`Auto zakończone: ${st.done} spinów, bilans ${st.profit >= 0 ? '+' : ''}${fmt(st.profit)} ŻK`, 'ok');
      auto = null; if (alive) setBtns();
    }
    btn.onclick = () => {
      if (!requireLogin()) return;
      if (auto) { auto = null; btn.disabled = true; btn.innerHTML = 'Zatrzymuję…'; return; }
      if (busy) return;
      if (mode === 'auto') runAuto(); else once(false);
    };
    buyBtn.onclick = () => {
      if (!requireLogin() || busy || auto) return;
      if (!confirm(`Kupić bitwę (10 darmowych spinów, strona: ${SIDES[curSide].name}) za ${fmt(getBet() * 100)} ŻK?`)) return;
      once(true);
    };
    setSide(curSide);
    setBtns();
  });

  window.NvP = { SYM, NAMES, SIDES };
})();
