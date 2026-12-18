/* Diabełskie Kasyno – „Łódzka Ustawka”: automat 6×5 z kaskadami, mnożnikami BUM i darmowymi spinami.
   Wszystko losuje baza (dk_zule_spin) – tutaj tylko animacja otrzymanych kroków. Grafika: własne rysunki SVG. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, amt, esc, $, $$, route, onLeave, state, setUser, showBalance, requireLogin, ask } = App;
  const G = Games;

  // ───────── symbole (własne rysunki, viewBox 100×100) ─────────
  const SYM = {
    // cegła z łódzkiej fabryki
    l4: `<svg viewBox="0 0 100 100"><defs><linearGradient id="zb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2673f"/><stop offset="1" stop-color="#9c2f18"/></linearGradient></defs>
      <rect x="10" y="26" width="80" height="48" rx="6" fill="url(#zb)" stroke="#5a1608" stroke-width="3"/>
      <path d="M10 50h80M50 26v24M30 50v24M70 50v24" stroke="#f3c9a8" stroke-width="3" opacity=".8"/>
      <path d="M16 31h26" stroke="#fff" stroke-width="3" opacity=".35" stroke-linecap="round"/></svg>`,
    // kapsel
    l3: `<svg viewBox="0 0 100 100"><defs><radialGradient id="zk" cx=".4" cy=".35"><stop offset="0" stop-color="#fff3b0"/><stop offset=".6" stop-color="#e3b02e"/><stop offset="1" stop-color="#94660c"/></radialGradient></defs>
      <polygon points="${Array.from({ length: 21 }, (_, i) => { const a = (i / 21) * Math.PI * 2, r = i % 2 ? 36 : 42; return `${50 + Math.cos(a) * r},${50 + Math.sin(a) * r}`; }).join(' ')}" fill="url(#zk)" stroke="#6b4508" stroke-width="2"/>
      <circle cx="50" cy="50" r="24" fill="#c8901c" stroke="#7a520a" stroke-width="2"/><text x="50" y="59" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="26" fill="#fff6d0">Ł</text></svg>`,
    // gołąb z Piotrkowskiej
    l2: `<svg viewBox="0 0 100 100"><ellipse cx="50" cy="60" rx="30" ry="21" fill="#9aa4b4" stroke="#4d5566" stroke-width="2.5"/>
      <path d="M30 58q18-16 40 0q-20 8-40 0z" fill="#7b8596"/><circle cx="72" cy="38" r="13" fill="#a9b3c2" stroke="#4d5566" stroke-width="2.5"/>
      <path d="M70 46q4 6 0 12" stroke="#6fbf9a" stroke-width="5" fill="none"/><path d="M84 37l9 3-9 3z" fill="#f0a830"/>
      <circle cx="75" cy="35" r="3" fill="#ff6b3d"/><circle cx="75" cy="35" r="1.3" fill="#111"/><path d="M22 64l-12 8 14-2z" fill="#6b7586"/>
      <path d="M44 80v8M56 80v8" stroke="#e57a5a" stroke-width="3"/></svg>`,
    // ogórek kiszony
    l1: `<svg viewBox="0 0 100 100"><g transform="rotate(-30 50 50)"><ellipse cx="50" cy="50" rx="40" ry="17" fill="#4e9a2f" stroke="#234d12" stroke-width="3"/>
      <ellipse cx="44" cy="44" rx="26" ry="5" fill="#9fd67a" opacity=".5"/>
      ${[[28, 52], [40, 58], [52, 50], [64, 57], [74, 48], [36, 46], [60, 44]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#2c6a14"/>`).join('')}</g></svg>`,
    // kiełbasa
    h5: `<svg viewBox="0 0 100 100"><path d="M18 62C18 34 82 34 82 62" stroke="#6b2a12" stroke-width="27" fill="none" stroke-linecap="round"/>
      <path d="M18 62C18 34 82 34 82 62" stroke="#b5532a" stroke-width="20" fill="none" stroke-linecap="round"/>
      <path d="M26 52C34 40 60 38 72 48" stroke="#f0a27a" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>
      <path d="M38 47l3 8M50 44l2 8M62 46l1 8" stroke="#7a2c10" stroke-width="2.5"/><path d="M14 72l-6 8M86 72l6 8" stroke="#e8d7a8" stroke-width="3"/></svg>`,
    // puszka piwa
    h4: `<svg viewBox="0 0 100 100"><defs><linearGradient id="zp" x1="0" x2="1"><stop offset="0" stop-color="#b8860b"/><stop offset=".35" stop-color="#ffe17a"/><stop offset=".7" stop-color="#e0a920"/><stop offset="1" stop-color="#8a6105"/></linearGradient></defs>
      <rect x="28" y="14" width="44" height="74" rx="8" fill="url(#zp)" stroke="#5c3f04" stroke-width="3"/>
      <rect x="28" y="38" width="44" height="26" fill="#c41e2e"/><text x="50" y="57" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="15" fill="#fff">PIWO</text>
      <ellipse cx="50" cy="16" rx="20" ry="4" fill="#d9d9d9" stroke="#5c3f04" stroke-width="2"/><path d="M36 22v60" stroke="#fff" stroke-width="3" opacity=".35"/></svg>`,
    // jabol
    h3: `<svg viewBox="0 0 100 100"><path d="M43 8h14v20q10 8 10 20v40q0 6-6 6H39q-6 0-6-6V48q0-12 10-20z" fill="#2f8f3a" stroke="#0f3d15" stroke-width="3"/>
      <rect x="41" y="4" width="18" height="8" rx="2" fill="#d6b44a" stroke="#6b5310" stroke-width="2"/>
      <rect x="35" y="52" width="30" height="26" rx="3" fill="#f4e6c4" stroke="#7a6230" stroke-width="2"/>
      <text x="50" y="69" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="11" fill="#8a1b2c">WINO</text>
      <path d="M39 34v12" stroke="#bff2c3" stroke-width="3" opacity=".6" stroke-linecap="round"/></svg>`,
    // tramwaj
    h2: `<svg viewBox="0 0 100 100"><path d="M50 4l-14 12M50 4l14 12" stroke="#333" stroke-width="2.5"/>
      <rect x="18" y="16" width="64" height="72" rx="12" fill="#f2c230" stroke="#5c4300" stroke-width="3"/>
      <rect x="18" y="60" width="64" height="12" fill="#c8202f"/><rect x="26" y="24" width="48" height="28" rx="5" fill="#9fd4f0" stroke="#2c4a5a" stroke-width="2.5"/>
      <path d="M30 28l12 0-14 20z" fill="#fff" opacity=".45"/><rect x="38" y="18" width="24" height="5" rx="1" fill="#222"/>
      <text x="50" y="22.5" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="5" fill="#ffd34d">BAŁUTY</text>
      <circle cx="30" cy="80" r="4.5" fill="#fff7c0" stroke="#5c4300" stroke-width="2"/><circle cx="70" cy="80" r="4.5" fill="#fff7c0" stroke="#5c4300" stroke-width="2"/></svg>`,
    // pas mistrza ustawki
    h1: `<svg viewBox="0 0 100 100"><defs><linearGradient id="zg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2a8"/><stop offset=".5" stop-color="#f2b81f"/><stop offset="1" stop-color="#8f5c06"/></linearGradient></defs>
      <rect x="4" y="38" width="92" height="24" rx="6" fill="#2a1a10" stroke="#120a05" stroke-width="2"/>
      <ellipse cx="50" cy="50" rx="30" ry="26" fill="url(#zg)" stroke="#6b4304" stroke-width="3"/>
      <ellipse cx="50" cy="50" rx="21" ry="17" fill="#c41e2e" stroke="#6b4304" stroke-width="2.5"/>
      <text x="50" y="47" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="8" fill="#ffe27a">MISTRZ</text>
      <text x="50" y="58" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="10" fill="#fff">ŁODZI</text>
      <circle cx="12" cy="50" r="5" fill="url(#zg)"/><circle cx="88" cy="50" r="5" fill="url(#zg)"/></svg>`,
    // scatter
    S: `<svg viewBox="0 0 100 100"><polygon points="${Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, r = i % 2 ? 34 : 48; return `${50 + Math.cos(a) * r},${50 + Math.sin(a) * r}`; }).join(' ')}" fill="#ffd23d" stroke="#8a1b10" stroke-width="3"/>
      <circle cx="50" cy="50" r="30" fill="#d4142e" stroke="#5a0610" stroke-width="3"/>
      <g fill="#ffe0c2" stroke="#5a2a10" stroke-width="2"><rect x="24" y="34" width="20" height="16" rx="6"/><rect x="56" y="34" width="20" height="16" rx="6"/></g>
      <path d="M44 42h12" stroke="#ffd23d" stroke-width="3"/>
      <text x="50" y="68" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="13" fill="#fff" stroke="#5a0610" stroke-width=".6">USTAWKA</text></svg>`,
  };
  const multColor = (v) => (v >= 100 ? '#ff2d4a' : v >= 25 ? '#ff8a1c' : v >= 10 ? '#b74dff' : v >= 5 ? '#2f8cff' : '#20c46b');
  function multSvg(v) {
    const c = multColor(v);
    const pts = Array.from({ length: 18 }, (_, i) => { const a = (i / 18) * Math.PI * 2, r = i % 2 ? 30 : 47; return `${50 + Math.cos(a) * r},${50 + Math.sin(a) * r}`; }).join(' ');
    return `<svg viewBox="0 0 100 100"><polygon points="${pts}" fill="${c}" stroke="#1a0a10" stroke-width="3"/>
      <polygon points="${pts}" fill="#fff" opacity=".18" transform="scale(.7) translate(21 21)"/>
      <text x="50" y="40" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="13" fill="#fff">BUM!</text>
      <text x="50" y="66" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="${v >= 100 ? 22 : 26}" fill="#fff" stroke="#1a0a10" stroke-width="1.2">×${v}</text></svg>`;
  }
  const symHtml = (s) => (s[0] === 'M' ? multSvg(+s.slice(1)) : SYM[s] || '');
  const NAMES = { h1: 'Pas mistrza', h2: 'Tramwaj', h3: 'Jabol', h4: 'Puszka', h5: 'Kiełbasa', l1: 'Ogórek', l2: 'Gołąb', l3: 'Kapsel', l4: 'Cegła' };
  const PAY = { h1: [15, 35, 70], h2: [3.5, 14, 35], h3: [3, 7, 22], h4: [2.2, 3.6, 14], h5: [1.4, 2.4, 10], l1: [1.2, 1.8, 7], l2: [0.7, 1.4, 6], l3: [0.6, 1.2, 5], l4: [0.35, 1, 3] };
  const NORM = Object.keys(SYM).filter((k) => k !== 'S');
  const randSym = () => NORM[Math.floor(Math.random() * NORM.length)];

  // ───────── zawodnicy (własne postacie) ─────────
  function fighter(side) {
    const red = side === 'left';
    const suit = red ? '#c8202f' : '#1f5fd1', suit2 = red ? '#8d1420' : '#163f8c';
    const hat = red
      ? '<path d="M58 34q22-18 44 0v6H58z" fill="#4a3a2a" stroke="#1d150c" stroke-width="2"/><path d="M56 40h50" stroke="#1d150c" stroke-width="5" stroke-linecap="round"/>'
      : '<path d="M60 38q20-26 40 0z" fill="#2d2d2d" stroke="#111" stroke-width="2"/><circle cx="80" cy="13" r="5" fill="#e63946"/>';
    return `<svg viewBox="0 0 160 260" class="zl-fsvg">
      <ellipse cx="80" cy="250" rx="50" ry="7" fill="#000" opacity=".35"/>
      <path d="M52 170l-6 72h22l10-56 10 56h22l-6-72z" fill="${suit2}" stroke="#111" stroke-width="2.5"/>
      <path d="M58 175v65M102 175v65" stroke="#fff" stroke-width="3" opacity=".8"/>
      <path d="M46 96q34-16 68 0l6 80H40z" fill="${suit}" stroke="#111" stroke-width="2.5"/>
      <path d="M80 92v84" stroke="#ddd" stroke-width="3"/><path d="M52 104l-4 70M108 104l4 70" stroke="#fff" stroke-width="3" opacity=".8"/>
      <g class="zl-arm back"><path d="M50 104q-22 18-12 44" stroke="${suit}" stroke-width="16" fill="none" stroke-linecap="round"/><circle cx="40" cy="150" r="12" fill="#f1b48c" stroke="#111" stroke-width="2.5"/></g>
      <g class="zl-arm front"><path d="M110 104q26 6 26 30" stroke="${suit}" stroke-width="16" fill="none" stroke-linecap="round"/><circle cx="136" cy="134" r="13" fill="#f1b48c" stroke="#111" stroke-width="2.5"/>
        <path d="M130 130h12M130 136h12" stroke="#b5764f" stroke-width="2"/></g>
      <rect x="72" y="74" width="16" height="18" fill="#e9a57e"/>
      <ellipse cx="80" cy="56" rx="24" ry="27" fill="#f1b48c" stroke="#111" stroke-width="2.5"/>
      <path d="M58 64q22 22 44 0q-4 16-22 18q-18-2-22-18z" fill="#8a7a6a" opacity=".55"/>
      <path d="M66 50l8 3M94 50l-8 3" stroke="#111" stroke-width="3" stroke-linecap="round"/>
      <circle cx="71" cy="57" r="2.6" fill="#111"/><circle cx="89" cy="57" r="2.6" fill="#111"/>
      <path d="M76 61q4 5 8 0" stroke="#b5533a" stroke-width="3" fill="#d36d50"/>
      <path d="M72 72q8-4 16 0" stroke="#5a1b10" stroke-width="3" fill="none" stroke-linecap="round"/>
      <circle cx="88" cy="68" r="4" fill="#e05a6a" opacity=".55"/>
      ${hat}
    </svg>`;
  }

  route('zule', (view) => {
    view.innerHTML = `
      <div class="seg zl-modes">
        <button id="zl-machine" class="active" aria-pressed="true">Automat</button>
        <button id="zl-fight" aria-pressed="false">Ustawka 3D</button>
      </div>
      <div class="game-shell" id="zl-slot">
        <div class="game-side">
          <div class="seg" id="zl-mode"><button data-m="manual" class="active">Ręcznie</button><button data-m="auto">Auto</button></div>
          ${G.betField('zl-bet', 'zule')}
          <div id="zl-auto" class="hidden"><div class="field" style="margin:0"><label for="zl-count">Liczba spinów</label>
            <select class="select" id="zl-count">${[10, 25, 50, 100, 0].map((n) => `<option value="${n}">${n === 0 ? '∞ (do zatrzymania)' : n}</option>`).join('')}</select></div></div>
          <button class="btn btn-green btn-lg btn-block" id="zl-spin">${I.slots}Kręć</button>
          <button class="btn btn-block zl-buy" id="zl-buy">Kup ustawkę <span id="zl-buycost"></span></button>
          <label class="check"><input type="checkbox" id="zl-fast"> Szybkie animacje</label>
          <div class="stat-pill hidden" id="zl-autostat"><span class="muted">Auto</span><span id="zl-autoinfo"></span></div>
          <p class="dim" style="font-size:13px;margin:0">Wygrywa 8 lub więcej takich samych symboli w dowolnym miejscu. Wygrane znikają, a w ich miejsce spadają nowe.
            Symbol <b>BUM!</b> mnoży wygraną (do ×500). 4+ symbole <b>USTAWKA</b> = 15 darmowych spinów, w których mnożniki się sumują.
            Ustawkę można kupić za 100× stawki. Zwrot ≈ 96%, maks. wygrana 5000×.</p>
        </div>
        <div class="game-stage zl-stage" id="zl-stage">
          <div class="recent-results"></div>
          <div class="zl-arena">
            <div class="zl-fighter left" id="zl-l">${fighter('left')}<div class="zl-name">Heniek<small>z Bałut</small></div></div>
            <div class="zl-board">
              <div class="zl-title">ŁÓDZKA <span>USTAWKA</span></div>
              <div class="zl-hud"><div id="zl-fs" class="zl-chip hidden">Darmowe spiny: <b>0</b></div><div id="zl-tm" class="zl-chip gold hidden">Mnożnik: <b>×0</b></div></div>
              <div class="zl-gridwrap"><div class="zl-grid" id="zl-grid"></div><div class="zl-over hidden" id="zl-over"></div></div>
              <div class="zl-win" id="zl-win">Postaw i kręć – niech się biją!</div>
            </div>
            <div class="zl-fighter right" id="zl-r">${fighter('right')}<div class="zl-name">Zdzichu<small>z Widzewa</small></div></div>
          </div>
          <div class="zl-pay">${Object.keys(PAY).map((k) => `<div><span class="zl-pi">${SYM[k]}</span><span><b>${esc(NAMES[k])}</b><small>8+ ×${String(PAY[k][0]).replace('.', ',')} · 10+ ×${String(PAY[k][1]).replace('.', ',')} · 12+ ×${String(PAY[k][2]).replace('.', ',')}</small></span></div>`).join('')}
            <div><span class="zl-pi">${SYM.S}</span><span><b>Ustawka</b><small>4× ×3 · 5× ×5 · 6× ×100 + bonus</small></span></div></div>
        </div>
      </div>
      <section id="zl-street" class="hidden"></section>
      ${G.gameFooter('Łódzka Ustawka', 'zule')}`;

    const getBet = G.wireBet(view, 'zl-bet', 'zule');
    const gridEl = $('#zl-grid'), over = $('#zl-over'), winEl = $('#zl-win'), stage = $('#zl-stage');
    const btn = $('#zl-spin'), buyBtn = $('#zl-buy'), fast = $('#zl-fast');
    // szybkie animacje: własny przełącznik gry, a dopóki gracz go nie ruszy – ustawienie z profilu
    fast.checked = typeof FX !== 'undefined' ? FX.fast('dk.zule.fast') : G.store.get('zule.fast', false);
    fast.onchange = () => G.store.set('zule.fast', fast.checked);
    let alive = true, busy = false, mode = 'manual', auto = null, grid = Array.from({ length: 30 }, randSym), pendingBonus = false;
    const machine = $('#zl-machine'), fight = $('#zl-fight'), slot = $('#zl-slot'), street = $('#zl-street');
    let disposeFight = null, loading = false;
    function switchMode(showFight) {
      slot.classList.toggle('hidden', showFight);
      street.classList.toggle('hidden', !showFight);
      machine.classList.toggle('active', !showFight);
      fight.classList.toggle('active', showFight);
      machine.setAttribute('aria-pressed', String(!showFight));
      fight.setAttribute('aria-pressed', String(showFight));
    }
    machine.onclick = () => {
      disposeFight?.(); disposeFight = null;
      switchMode(false);
    };
    fight.onclick = async () => {
      if (busy || auto || loading || disposeFight) return;
      loading = true;
      fight.disabled = true;
      fight.textContent = 'Ładowanie…';
      try {
        const { mount } = await import('./ustawka/view.js');
        if (!alive || busy || auto) return;
        switchMode(true);
        disposeFight = mount(street);
      } catch (error) {
        if (alive) {
          switchMode(false);
          console.warn('Ustawka 3D', error);
          toast('Nie udało się otworzyć areny. Sprawdź obsługę WebGL 2.', 'err');
        }
      } finally {
        loading = false;
        if (alive) { fight.textContent = 'Ustawka 3D'; setBtns(); }
      }
    };
    onLeave(() => disposeFight?.());
    let lastUser = null;                                   // saldo z ostatniej odpowiedzi serwera (wyjście w trakcie animacji)
    const timers = [];
    // oprawa (js/fx/games/cascade.js): iskry, nabijanie kwoty, ciosy BUM, bonus; bez niej – dotychczasowe animacje
    let X = null;
    if (typeof FX !== 'undefined' && FX.level() !== 'off') FX.game('cascade').then((m) => { if (m && alive) X = m.createCascade({ game: 'zule', board: $('.zl-gridwrap', view), win: winEl }); }).catch(() => {});
    const fxBig = () => typeof FX !== 'undefined' && FX.enabled();
    onLeave(() => { alive = false; auto = null; timers.forEach(clearTimeout); X?.reset(); if (lastUser) setUser(lastUser); });
    const T = (ms) => (fast.checked ? ms * 0.45 : ms);
    const wait = (ms) => new Promise((res) => timers.push(setTimeout(res, T(ms))));
    const updBuy = () => { $('#zl-buycost').textContent = `· ${fmt(getBet() * 100)} ŻK`; };
    $('#zl-bet').addEventListener('input', updBuy); $$('.ig-btn', view).forEach((b) => b.addEventListener('click', updBuy)); updBuy();

    // ── siatka ──
    function draw(g) {
      grid = g;
      gridEl.innerHTML = g.map((s, i) => `<div class="zl-cell${s[0] === 'M' ? ' m' : s === 'S' ? ' s' : ''}" data-i="${i}">${symHtml(s)}</div>`).join('');
    }
    const cells = () => $$('.zl-cell', gridEl);
    const cellH = () => gridEl.clientHeight / 5;
    async function dropOut() {
      const h = cellH();
      cells().forEach((c, i) => c.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: `translateY(${h * 5.5}px)`, opacity: 0 }],
        { duration: T(360), delay: T(Math.floor(i / 5) * 45), easing: 'cubic-bezier(.5,0,.9,.4)', fill: 'forwards' }));
      await wait(360 + 5 * 45);
    }
    async function dropIn(g) {
      draw(g);
      const h = cellH();
      cells().forEach((c, i) => {
        const col = Math.floor(i / 5), row = i % 5;
        c.animate([{ transform: `translateY(${-h * 6}px)` }, { transform: 'translateY(0)' }],
          { duration: T(480), delay: T(col * 70 + (4 - row) * 28), easing: 'cubic-bezier(.25,1.2,.4,1)', fill: 'backwards' });
      });
      for (let c = 0; c < 6; c++) timers.push(setTimeout(() => { if (alive) Sound.play('reelStop'); }, T(c * 70 + 420)));
      await wait(6 * 70 + 520);
    }
    /** Kaskada: wygrane świecą, znikają, reszta opada, nowe spadają z góry. */
    async function tumble(step, bet, run) {
      const winSet = new Set(step.wins.map((w) => w.s));
      cells().forEach((c, i) => { if (winSet.has(grid[i])) c.classList.add('win'); });
      const x = step.wins.reduce((a, w) => a + w.x, 0);
      run.x += x;
      Sound.play('gem', Math.min(12, run.n++ * 2));
      winEl.innerHTML = step.wins.map((w) => `<span class="zl-wtag">${w.n}× ${esc(NAMES[w.s])} <b>${fmt(Math.floor(bet * w.x))}</b></span>`).join('') +
        `<span class="zl-wsum">Razem: <b>${fmt(Math.floor(bet * run.x))} ŻK</b></span>`;
      X?.total($('.zl-wsum b', winEl), Math.floor(bet * run.x));
      await wait(850);
      const rem = new Set(step.removed);
      cells().forEach((c, i) => { if (rem.has(i)) c.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.35) rotate(8deg)', opacity: 0 }], { duration: T(260), fill: 'forwards' }); });
      X?.burst(cells().filter((c, i) => rem.has(i)), x);
      Sound.play('click');
      await wait(280);
      // przesunięcia: ile usuniętych pól jest pod każdym ocalałym
      const h = cellH(), from = new Array(30).fill(null);
      for (let c = 0; c < 6; c++) {
        const removedRows = [0, 1, 2, 3, 4].filter((r) => rem.has(c * 5 + r));
        const k = removedRows.length;
        if (!k) continue;
        const survivors = [0, 1, 2, 3, 4].filter((r) => !rem.has(c * 5 + r));
        survivors.forEach((oldRow, j) => { from[c * 5 + k + j] = (k + j - oldRow) * h; });
        for (let r = 0; r < k; r++) from[c * 5 + r] = (k + 0.6) * h;
      }
      draw(step.grid);
      cells().forEach((cel, i) => {
        if (from[i]) cel.animate([{ transform: `translateY(${-from[i]}px)` }, { transform: 'translateY(0)' }], { duration: T(380), easing: 'cubic-bezier(.3,1.25,.5,1)' });
      });
      await wait(400);
    }
    /** Ciosy: każdy mnożnik BUM to cios jednego z zawodników. */
    async function punches(mults) {
      let k = 0;
      for (const [i, v] of mults) {
        if (!alive) return;
        const who = k++ % 2 ? 'r' : 'l', other = who === 'l' ? 'r' : 'l';
        $(`#zl-${who}`).classList.remove('punch'); $(`#zl-${other}`).classList.remove('hit');
        void gridEl.offsetWidth;
        $(`#zl-${who}`).classList.add('punch'); $(`#zl-${other}`).classList.add('hit');
        const c = cells()[i];
        if (c) { c.classList.remove('boom'); void c.offsetWidth; c.classList.add('boom'); }
        X?.punch(c, v);
        Sound.play('punch', v);
        await wait(520);
      }
    }
    const multCells = () => grid.map((s, i) => [i, s]).filter(([, s]) => s[0] === 'M').map(([i, s]) => [i, +s.slice(1)]);
    function overlay(html, cls = '') { over.className = `zl-over ${cls}`; over.innerHTML = html; }
    const hideOver = () => { over.className = 'zl-over hidden'; };

    /** Jeden spin (bazowy albo darmowy): spadanie, kaskady, ciosy. Zwraca wygraną spinu (× stawka). */
    async function playSpin(sp, bet, freeTm) {
      X?.resetTotal();
      await dropOut();
      await dropIn(sp.grid);
      const run = { x: 0, n: 0 };
      for (const st of sp.steps) { if (!alive) return 0; await tumble(st, bet, run); }
      let spinX = 0;
      if (sp.x > 0) {
        const m = multCells();
        if (m.length) {
          await punches(m);
          if (freeTm !== undefined) {
            setHud(undefined, freeTm);
            winEl.innerHTML = `<span class="zl-wsum">${fmt(Math.floor(bet * sp.x))} × <b class="gold">${freeTm}</b> = <b>${fmt(Math.floor(bet * sp.x * freeTm))} ŻK</b></span>`;
          } else {
            winEl.innerHTML = `<span class="zl-wsum">${fmt(Math.floor(bet * sp.x))} × <b class="gold">${sp.mult}</b> = <b>${fmt(Math.floor(bet * sp.x * sp.mult))} ŻK</b></span>`;
          }
          await wait(700);
        }
        else if (freeTm) {
          winEl.innerHTML = `<span class="zl-wsum">${fmt(Math.floor(bet * sp.x))} × <b class="gold">${freeTm}</b> = <b>${fmt(Math.floor(bet * sp.x * freeTm))} ŻK</b></span>`;
          await wait(500);
        }
        spinX = freeTm !== undefined ? sp.spinX : sp.x * Math.max(sp.mult, 1);
      } else if (!sp.steps.length) {
        winEl.innerHTML = freeTm !== undefined ? '<span class="dim">Pudło – lecimy dalej</span>' : '<span class="dim">Tym razem bez bitki</span>';
      }
      return spinX;
    }
    function setHud(left, tm) {
      if (left !== undefined) { $('#zl-fs').classList.toggle('hidden', left === null); if (left !== null) $('#zl-fs b').textContent = left; }
      if (tm !== undefined) { $('#zl-tm').classList.toggle('hidden', tm === null); if (tm !== null) $('#zl-tm b').textContent = '×' + tm; }
    }
    function bigWinTitle(x) { return x >= 100 ? 'LEGENDA BAŁUT!' : x >= 50 ? 'MEGA USTAWKA!' : x >= 20 ? 'NIEZŁA BITKA!' : ''; }

    /** Koniec rundy: saldo, napis, ostatnie wyniki. r: bet, cost, buy, payout, capped, user, hadFree. */
    async function finish(r) {
      setUser(r.user); lastUser = null;
      const paidX = r.payout / r.cost;                 // zwrot względem kosztu (przy kupionym bonusie 100× stawki)
      const title = bigWinTitle(paidX);
      if (fxBig() && r.payout > 0) {
        // wspólne progi (Duża od 15× … Diabelska): ekran wielkiej wygranej z silnika efektów, mniejsze – monety i iskry
        if (r.capped) Sound.play('bigwin');
        await G.resultPop(stage, { mult: paidX, payout: r.payout, kind: r.payout > r.cost ? 'win' : 'push', bet: r.cost, note: r.capped ? 'Maksymalna wygrana!' : r.buy ? 'ceny bonusu' : '' });
      } else if (title) {
        Sound.play('bigwin');
        overlay(`<div class="zl-ov-t">${title}</div><div class="zl-ov-amt">${coin()}${fmt(r.payout)} ŻK</div><small>${String(Math.round(paidX * 100) / 100).replace('.', ',')}× ${r.buy ? 'ceny bonusu' : 'stawki'}${r.capped ? ' – maksymalna wygrana!' : ''}</small>`, 'big');
        await wait(2600); hideOver();
      } else if (r.payout > 0) {
        G.resultPop(stage, { mult: r.payout / r.cost, payout: r.payout, kind: r.payout >= r.cost ? 'win' : 'push' });
      } else if (!r.hadFree) Sound.play('lose');
      winEl.innerHTML = r.payout > 0 ? `<span class="zl-wsum">Wygrana: <b>${fmt(r.payout)} ŻK</b></span>` : `<span class="dim">Bez wygranej – może następna runda</span>`;
      G.pushRecent(stage, `${String(Math.round(paidX * 100) / 100).replace('.', ',')}×`, r.payout > r.cost);
      return r;
    }
    /** Darmowe spiny: serwer ujawnia i wypłaca je po jednym – wynik bonusu nie jest znany wcześniej. */
    async function nextFree() {
      try { return await api('/games/bonus/next', { game: 'zule' }); }
      catch (e) { pendingBonus = true; toast(`${e.message} – kliknij „Kręć”, aby dokończyć bonus`, 'err'); return null; }
    }
    async function resume() {
      let st;
      try { st = await api('/games/bonus/state', { game: 'zule' }); } catch (e) { toast(e.message, 'err'); return null; }
      if (!st.pending) { pendingBonus = false; return null; }
      pendingBonus = false;
      showBalance(state.user.balance);
      const out = await playFree(st, true);
      if (!out) return null;
      return finish(out);
    }
    /** st: bet, buy, fsStart, step (ile spinów już było), last (ostatni ujawniony spin). */
    async function playFree(st, resumed) {
      Sound.play('bigwin');
      overlay(resumed
        ? '<div class="zl-ov-t">USTAWKA TRWA</div><div>Wracamy do przerwanego bonusu</div><small>Mnożniki BUM sumują się do końca bonusu</small>'
        : `<div class="zl-ov-t">USTAWKA!</div><div>${st.buy ? 'Kupiony bonus' : 'Chłopaki się zeszli'} – <b>${st.fsStart} darmowych spinów</b></div><small>Mnożniki BUM sumują się do końca bonusu</small>`, 'intro');
      X?.intro();
      await wait(2200); hideOver();
      let tmShown = st.last ? st.last.tm : 0, k = st.step || 0;
      setHud(st.fsStart, tmShown);
      for (;;) {
        if (!alive) return null;
        const n = await nextFree();
        if (!n) return null;
        lastUser = n.user;
        const sp = n.spin;
        showBalance(n.user.balance - n.added);        // wygrana spinu dopiero po animacji
        $('#zl-fs b').textContent = `${k + 1} / ${k + 1 + sp.left}`;
        const tmBefore = tmShown;
        await playSpin(sp, st.bet, sp.tm);
        tmShown = sp.x > 0 ? sp.tm : tmBefore;
        setHud(undefined, tmShown);
        showBalance(n.user.balance);
        k++;
        if (sp.retrig) { Sound.play('bonus'); overlay('<div class="zl-ov-t small">+5 SPINÓW!</div><div>Dobiegli kolejni z ferajny</div>', 'retrig'); X?.retrig(); await wait(1300); hideOver(); }
        if (n.done) {
          overlay(`<div class="zl-ov-t">KONIEC USTAWKI</div><div>Wygrana z bonusu: <b>${fmt(Math.floor(n.final.bet * n.final.freeX))} ŻK</b></div>`, 'outro');
          X?.resetTotal(); X?.total($('b', over), Math.floor(n.final.bet * n.final.freeX));
          await wait(2000); hideOver();
          setHud(null, null);
          return { ...n.final, user: n.user, hadFree: true };
        }
        await wait(250);
      }
    }

    async function play(buy) {
      const bet = getBet();
      let r;
      try {
        r = await api('/games/zule/spin', { amount: bet / 100, buy });
      } catch (e) { toast(e.message, 'err'); return null; }
      lastUser = r.user;
      if (!alive) { setUser(r.user); return null; }
      showBalance(r.user.balance - r.payout);
      G.clearPop(stage);
      Sound.play(buy ? 'bonus' : 'reelStart');
      if (r.base) {
        await playSpin(r.base, r.bet);
        if (r.scatterX) {
          cells().forEach((c, i) => { if (grid[i] === 'S') c.classList.add('win'); });
          X?.scatter(cells().filter((c, i) => grid[i] === 'S'));
          winEl.innerHTML = `<span class="zl-wsum">${r.base.sc}× USTAWKA: <b>${fmt(Math.floor(r.bet * r.scatterX))} ŻK</b></span>`;
          await wait(900);
        }
      }
      if (!r.pending) return finish(r);
      showBalance(r.user.balance);
      const out = await playFree({ bet: r.bet, buy, fsStart: r.fsStart, step: 0, last: null }, false);
      if (!out) return null;
      return finish(out);
    }

    function setBtns() {
      fight.disabled = loading || !!auto || busy;
      if (auto) { btn.className = 'btn btn-red btn-lg btn-block'; btn.innerHTML = 'Zatrzymaj auto'; btn.disabled = false; }
      else { btn.className = 'btn btn-green btn-lg btn-block'; btn.innerHTML = mode === 'auto' ? `${I.slots}Start auto` : `${I.slots}Kręć`; btn.disabled = busy; }
      buyBtn.disabled = busy || !!auto;
      $$('#zl-mode button, #zl-count', view).forEach((e) => (e.disabled = !!auto || busy));
      $('#zl-bet').disabled = busy || !!auto;
    }
    $$('#zl-mode button').forEach((b) => (b.onclick = () => {
      mode = b.dataset.m;
      $$('#zl-mode button').forEach((x) => x.classList.toggle('active', x === b));
      $('#zl-auto').classList.toggle('hidden', mode !== 'auto');
      setBtns();
    }));
    async function once(buy) { busy = true; setBtns(); try { return await play(buy); } finally { busy = false; if (alive) setBtns(); } }
    async function runAuto() {
      const total = +$('#zl-count').value;
      const st = { done: 0, profit: 0 };
      auto = st; $('#zl-autostat').classList.remove('hidden'); setBtns();
      while (auto && alive && (!total || st.done < total)) {
        $('#zl-autoinfo').innerHTML = `${st.done}${total ? ' / ' + total : ''} · bilans <span class="${st.profit >= 0 ? 'pos' : 'neg'}">${st.profit >= 0 ? '+' : ''}${fmt(st.profit)}</span>`;
        busy = true;
        let r;
        try { r = await play(false); } finally { busy = false; }
        if (!r) break;
        st.done++; st.profit += r.payout - r.cost;
        $('#zl-autoinfo').innerHTML = `${st.done}${total ? ' / ' + total : ''} · bilans <span class="${st.profit >= 0 ? 'pos' : 'neg'}">${st.profit >= 0 ? '+' : ''}${fmt(st.profit)}</span>`;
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
      if (mode === 'auto') runAuto(); else once(false);
    };
    buyBtn.onclick = async () => {
      if (!requireLogin() || busy || auto) return;
      if (!(await ask(`Kupić ustawkę (15 darmowych spinów) za ${fmt(getBet() * 100)} ŻK?`, { title: 'Kup ustawkę', ok: 'Kupuję' })) || busy || auto) return;
      once(true);
    };
    draw(grid);
    setBtns();
    // przerwany bonus (odświeżenie strony, inne urządzenie) – wracamy do niego
    if (state.user) {
      busy = true; setBtns();
      resume().catch(() => {}).finally(() => { busy = false; if (alive) setBtns(); });
    }
  });

  window.Zule = { SYM, NAMES, symHtml };
})();
