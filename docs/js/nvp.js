/* Diabełskie Kasyno – „Drezdenko kontra Chybice”: bitka żuli. Automat 5×5, 15 linii, wybór strony, dzikie z mnożnikami,
   darmowe spiny. Wynik losuje baza (dk_nvp_spin) – tu tylko animacja. Grafika: własne rysunki SVG. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, esc, $, $$, route, onLeave, state, setUser, showBalance, requireLogin, ask } = App;
  const G = Games;

  const LINES = [[2,2,2,2,2],[1,1,1,1,1],[3,3,3,3,3],[0,0,0,0,0],[4,4,4,4,4],[0,1,2,3,4],[4,3,2,1,0],[1,2,3,2,1],[3,2,1,2,3],[2,1,0,1,2],[2,3,4,3,2],[1,2,1,2,1],[3,2,3,2,3],[0,0,2,4,4],[4,4,2,0,0]];
  const PAY = { h1: [1.25, 3.75, 12.5], h2: [1, 2.5, 7.5], h3: [0.75, 1.9, 5], h4: [0.6, 1.5, 3.75], l1: [0.4, 0.75, 1.9], l2: [0.3, 0.6, 1.5], l3: [0.25, 0.5, 1.25], l4: [0.2, 0.4, 1] };
  const NAMES = { h1: 'Złoty kufel', h2: 'Autobus PKS', h3: 'Składak', h4: 'Wózek z marketu', l1: 'Klapek', l2: 'Ławka', l3: 'Reklamówka', l4: 'Skarpeta' };
  const SIDES = {
    drezdenko: { name: 'Drezdenko', hero: 'Menelach z Drezdenka', desc: 'Częstsze bębny żuli ×2–×5. W bonusie dużo więcej.' },
    chybice: { name: 'Chybice', hero: 'Binek z Chybic', desc: 'Rzadsze bębny żuli, ale do ×25. W bonusie zostają do końca.' },
  };
  const OTHER = { drezdenko: 'chybice', chybice: 'drezdenko' };

  // ───────── symbole (własne rysunki) ─────────
  const SYM = {
    // dziurawa skarpeta
    l4: `<svg viewBox="0 0 100 100"><path d="M34 10h30v44q0 8 6 12l14 10q8 6 2 14-6 6-14 2L40 76q-6-4-6-14z" fill="#e9e4d8" stroke="#6b6250" stroke-width="3"/>
      <path d="M34 10h30v10H34z" fill="#c8202f"/><path d="M34 24h30" stroke="#c8202f" stroke-width="3"/>
      <ellipse cx="78" cy="84" rx="6" ry="4" fill="#f1b48c" stroke="#6b6250" stroke-width="2"/><circle cx="46" cy="48" r="4" fill="#f1b48c" stroke="#6b6250" stroke-width="1.5"/></svg>`,
    // reklamówka
    l3: `<svg viewBox="0 0 100 100"><path d="M22 34h56l-6 54H28z" fill="#f4f4f4" stroke="#7a7a7a" stroke-width="3" stroke-linejoin="round"/>
      <path d="M34 34q0-22 16-22t16 22" fill="none" stroke="#7a7a7a" stroke-width="5"/><path d="M30 50h40" stroke="#e63946" stroke-width="6"/>
      <text x="50" y="72" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="13" fill="#2a6a2a">MARKET</text></svg>`,
    // ławka
    l2: `<svg viewBox="0 0 100 100"><rect x="10" y="26" width="80" height="10" rx="3" fill="#8a5a2a" stroke="#3a2410" stroke-width="2.5"/>
      <rect x="10" y="40" width="80" height="10" rx="3" fill="#9a6a34" stroke="#3a2410" stroke-width="2.5"/><rect x="8" y="56" width="84" height="10" rx="3" fill="#a87538" stroke="#3a2410" stroke-width="2.5"/>
      <path d="M20 66v22M80 66v22M18 36v20M82 36v20" stroke="#2b2b33" stroke-width="6" stroke-linecap="round"/></svg>`,
    // klapek
    l1: `<svg viewBox="0 0 100 100"><g transform="rotate(-25 50 50)"><path d="M50 8c18 0 24 18 22 40-2 24-8 44-22 44S30 72 28 48C26 26 32 8 50 8z" fill="#2f6fd6" stroke="#122a5a" stroke-width="3"/>
      <path d="M50 14c12 0 16 14 15 32-1 20-6 38-15 38s-14-18-15-38c-1-18 3-32 15-32z" fill="#5a95ff"/>
      <path d="M32 40q18 16 36 0" stroke="#f2f2f2" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M50 30v18" stroke="#f2f2f2" stroke-width="5"/></g></svg>`,
    // wózek z marketu
    h4: `<svg viewBox="0 0 100 100"><path d="M8 18h12l12 46h46l10-34H26" fill="none" stroke="#9aa3b5" stroke-width="5" stroke-linejoin="round"/>
      <path d="M30 30h52l-8 28H36z" fill="#c9d1e0" opacity=".5"/>${[38, 48, 58, 68].map((x) => `<path d="M${x} 30l-2 28" stroke="#9aa3b5" stroke-width="2.5"/>`).join('')}
      <path d="M32 44h46" stroke="#9aa3b5" stroke-width="2.5"/><rect x="40" y="22" width="20" height="12" rx="2" fill="#c8202f"/>
      <circle cx="38" cy="78" r="7" fill="#2b2b33"/><circle cx="72" cy="78" r="7" fill="#2b2b33"/><circle cx="38" cy="78" r="2.5" fill="#9aa3b5"/><circle cx="72" cy="78" r="2.5" fill="#9aa3b5"/></svg>`,
    // rower składak
    h3: `<svg viewBox="0 0 100 100"><circle cx="24" cy="66" r="16" fill="none" stroke="#2b2b33" stroke-width="5"/><circle cx="76" cy="66" r="16" fill="none" stroke="#2b2b33" stroke-width="5"/>
      <path d="M24 66l18-26h26l8 26M42 40l14 26h-32M56 66l12-26" fill="none" stroke="#2fa84f" stroke-width="5" stroke-linejoin="round"/>
      <path d="M36 36h12M64 30l4 10M60 28h10" stroke="#2b2b33" stroke-width="5" stroke-linecap="round"/><circle cx="56" cy="66" r="4" fill="#2b2b33"/></svg>`,
    // autobus PKS
    h2: `<svg viewBox="0 0 100 100"><rect x="8" y="22" width="84" height="54" rx="10" fill="#e6e1d0" stroke="#3a3a3a" stroke-width="3"/>
      <rect x="8" y="54" width="84" height="10" fill="#d4142e"/>${[14, 32, 50, 68].map((x) => `<rect x="${x}" y="30" width="16" height="18" rx="2" fill="#9fd4f0" stroke="#2c4a5a" stroke-width="2"/>`).join('')}
      <text x="50" y="62" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="9" fill="#fff">PKS</text>
      <circle cx="26" cy="78" r="8" fill="#2b2b33"/><circle cx="74" cy="78" r="8" fill="#2b2b33"/><circle cx="26" cy="78" r="3" fill="#bbb"/><circle cx="74" cy="78" r="3" fill="#bbb"/>
      <rect x="84" y="56" width="6" height="6" rx="1" fill="#ffd23d"/></svg>`,
    // złoty kufel
    h1: `<svg viewBox="0 0 100 100"><defs><linearGradient id="nvk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff2a8"/><stop offset=".5" stop-color="#f2b81f"/><stop offset="1" stop-color="#8f5c06"/></linearGradient></defs>
      <path d="M64 36h10q12 0 12 14v8q0 14-12 14H64" fill="none" stroke="url(#nvk)" stroke-width="7"/>
      <rect x="20" y="30" width="46" height="60" rx="6" fill="url(#nvk)" stroke="#6b4304" stroke-width="3"/>
      <path d="M30 40v40M43 40v40M56 40v40" stroke="#fff6c8" stroke-width="3" opacity=".6"/>
      <path d="M16 30q4-14 18-12 6-10 18-6 12-4 18 8 4 6-2 10H16z" fill="#fffdf2" stroke="#b5a77a" stroke-width="2.5"/></svg>`,
    // scatter – znak drogowy
    S: `<svg viewBox="0 0 100 100"><path d="M50 60v34" stroke="#8a8f99" stroke-width="6"/>
      <rect x="6" y="14" width="88" height="48" rx="6" fill="#ffd23d" stroke="#1a1a1a" stroke-width="4"/><rect x="11" y="19" width="78" height="38" rx="3" fill="none" stroke="#1a1a1a" stroke-width="2"/>
      <text x="50" y="47" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="24" fill="#1a1a1a">BITKA</text>
      <path d="M14 70l14-8M86 70l-14-8" stroke="#d4142e" stroke-width="5" stroke-linecap="round"/><path d="M20 82l-6-12 12 2zM80 82l6-12-12 2z" fill="#d4142e"/></svg>`,
  };
  let curSide = 'drezdenko';
  const symHtml = (s) => (s === 'W' ? '' : SYM[s] || '');
  const SIDE_OF = { D: 'drezdenko', C: 'chybice' };
  const NORM = Object.keys(PAY);
  const randSym = () => NORM[Math.floor(Math.random() * NORM.length)];

  // ───────── zawodnicy (własne postacie) ─────────
  function hero(side) {
    const dz = side === 'drezdenko';
    const suit = dz ? '#2f8a4a' : '#d9731f', suit2 = dz ? '#1f5e32' : '#8a4410';
    const hat = dz
      ? '<path d="M58 34q22-18 44 0v6H58z" fill="#4a3a2a" stroke="#1d150c" stroke-width="2"/><path d="M56 40h50" stroke="#1d150c" stroke-width="5" stroke-linecap="round"/>'
      : '<path d="M54 42q0-30 26-30t26 30l-4 4H58z" fill="#7a5a3a" stroke="#2a1a0a" stroke-width="2"/><path d="M54 42l-6 18 12-6M106 42l6 18-12-6" fill="#7a5a3a" stroke="#2a1a0a" stroke-width="2"/>';
    const stache = dz ? '' : '<path d="M66 68q7-7 14-2 7-5 14 2-7 2-14-2-7 4-14 2z" fill="#5a3a1a"/>';
    return `<svg viewBox="0 0 160 260" class="nv-hsvg">
      <ellipse cx="80" cy="250" rx="50" ry="7" fill="#000" opacity=".35"/>
      <path d="M52 170l-6 72h22l10-56 10 56h22l-6-72z" fill="${suit2}" stroke="#111" stroke-width="2.5"/>
      ${dz ? '<path d="M58 175v65M102 175v65" stroke="#fff" stroke-width="3" opacity=".8"/>' : '<path d="M44 236h26M90 236h26" stroke="#3a2a1a" stroke-width="8" stroke-linecap="round"/>'}
      <path d="M46 96q34-16 68 0l6 80H40z" fill="${suit}" stroke="#111" stroke-width="2.5"/>
      ${dz ? '<path d="M80 92v84" stroke="#ddd" stroke-width="3"/><path d="M52 104l-4 70M108 104l4 70" stroke="#fff" stroke-width="3" opacity=".8"/>' : '<path d="M80 96v80" stroke="#5a2a08" stroke-width="3"/><path d="M64 130h14M84 130h14" stroke="#5a2a08" stroke-width="3"/>'}
      <g class="zl-arm back"><path d="M50 104q-22 18-12 44" stroke="${suit}" stroke-width="16" fill="none" stroke-linecap="round"/><circle cx="40" cy="150" r="12" fill="#f1b48c" stroke="#111" stroke-width="2.5"/></g>
      <g class="nv-weapon"><path d="M110 104q26-14 30-40" stroke="${suit}" stroke-width="16" fill="none" stroke-linecap="round"/><circle cx="140" cy="62" r="12" fill="#f1b48c" stroke="#111" stroke-width="2.5"/>
        ${dz   // Menelach: piła mechaniczna, Binek: klapek
    ? '<g transform="translate(140 58) rotate(-28)"><rect x="-4" y="-56" width="8" height="40" rx="4" fill="#c4cad2" stroke="#111" stroke-width="2" stroke-dasharray="3 2"/><rect x="-11" y="-20" width="22" height="24" rx="4" fill="#f4c20d" stroke="#111" stroke-width="2.5"/><path d="M-11 -12h22M-11 -6h22" stroke="#26262b" stroke-width="2"/><path d="M-13 -14q0-14 13-14t13 14" fill="none" stroke="#26262b" stroke-width="4"/></g>'
    : '<g transform="translate(140 50) rotate(-20)"><path d="M0 -16c7 0 9 7 8 15-1 9-3 16-8 16s-7-7-8-16c-1-8 1-15 8-15z" fill="#d4142e" stroke="#111" stroke-width="2"/></g>'}</g>
      <rect x="72" y="74" width="16" height="18" fill="#e9a57e"/>
      <ellipse cx="80" cy="56" rx="24" ry="27" fill="#f1b48c" stroke="#111" stroke-width="2.5"/>
      ${dz ? '<path d="M58 64q22 22 44 0q-4 16-22 18q-18-2-22-18z" fill="#8a7a6a" opacity=".55"/>' : ''}
      <path d="M66 50l8 3M94 50l-8 3" stroke="#111" stroke-width="3" stroke-linecap="round"/>
      <circle cx="71" cy="57" r="2.6" fill="#111"/>${dz ? '<circle cx="89" cy="57" r="2.6" fill="#111"/>' : '<path d="M57 46L104 62" stroke="#111" stroke-width="2.5"/><ellipse cx="89" cy="57" rx="7" ry="6.5" fill="#111"/>'}
      <path d="M76 61q4 5 8 0" stroke="#b5533a" stroke-width="3" fill="#d36d50"/>
      ${stache}<path d="M72 74q8-4 16 0" stroke="#5a1b10" stroke-width="3" fill="none" stroke-linecap="round"/>
      <circle cx="${dz ? 88 : 70}" cy="68" r="4" fill="#e05a6a" opacity=".55"/>
      ${hat}
    </svg>`;
  }
  const flipflop = (side) => `<svg viewBox="0 0 40 60"><path d="M20 2c10 0 13 10 12 24-1 15-5 32-12 32S9 41 8 26C7 12 10 2 20 2z" fill="${side === 'drezdenko' ? '#2f6fd6' : '#d4142e'}" stroke="#111" stroke-width="2.5"/>
    <path d="M10 24q10 10 20 0" stroke="#f2f2f2" stroke-width="4" fill="none" stroke-linecap="round"/></svg>`;

  route('nvp', (view) => {
    curSide = G.store.get('nvp.side', 'drezdenko');
    if (!SIDES[curSide]) curSide = 'drezdenko';
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="nv-sides" id="nv-sides">${Object.entries(SIDES).map(([k, s]) => `<button class="nv-side ${k}" data-s="${k}"><b>${s.name}</b><small>${s.desc}</small></button>`).join('')}</div>
          <div class="seg" id="nv-mode"><button data-m="manual" class="active">Ręcznie</button><button data-m="auto">Auto</button></div>
          ${G.betField('nv-bet', 'nvp')}
          <div id="nv-auto" class="hidden"><div class="field" style="margin:0"><label for="nv-count">Liczba spinów</label>
            <select class="select" id="nv-count">${[10, 25, 50, 100, 0].map((n) => `<option value="${n}">${n === 0 ? '∞ (do zatrzymania)' : n}</option>`).join('')}</select></div></div>
          <button class="btn btn-green btn-lg btn-block" id="nv-spin">${I.slots}Kręć</button>
          <button class="btn btn-block nv-buy" id="nv-buy">Kup bitkę <span id="nv-buycost"></span></button>
          <label class="check"><input type="checkbox" id="nv-fast"> Szybkie animacje</label>
          <div class="nv-vol"><label for="nv-music">Muzyka <small id="nv-music-off" class="dim hidden">(dźwięk strony wyłączony)</small></label><input type="range" id="nv-music" min="0" max="100" step="5" aria-label="Głośność muzyki"><span id="nv-music-v"></span></div>
          <div class="stat-pill hidden" id="nv-autostat"><span class="muted">Auto</span><span id="nv-autoinfo"></span></div>
          <p class="dim" style="font-size:13px;margin:0">Wybierz, za kim stoisz. 15 linii, wygrana za 3+ takie same symbole od lewej. Na bębnach 2–4 może wypaść <b>żul na cały bęben</b> – bęben jest dziki i ma mnożnik. Mnożniki na jednej linii się <b>mnożą</b>. Gdy w spinie są obaj żule, jest <b>walka mnożników</b>: zwycięzca mnoży swój mnożnik przez mnożniki przeciwnika (Twój zawodnik wygrywa częściej).
            3+ znaki <b>BITKA</b> = 10 darmowych spinów (kolejne 3+ = +5). Bitkę można kupić za 100× stawki. Zwrot ≈ 96%, maks. wygrana 10 000×.</p>
        </div>
        <div class="game-stage nv-stage" id="nv-stage">
          <div class="recent-results"></div>
          <div class="nv-arena" id="nv-arena">
            <div class="nv-hero drezdenko" id="nv-h-drezdenko">${hero('drezdenko')}<div class="nv-name">Menelach<small>z Drezdenka</small></div></div>
            <div class="nv-board">
              <div class="nv-title"><span class="h">DREZDENKO</span> <i>kontra</i> <span class="p">CHYBICE</span></div>
              <div class="zl-hud"><div id="nv-fs" class="zl-chip hidden">Darmowe spiny: <b>0</b></div><div id="nv-sum" class="zl-chip gold hidden">Bonus: <b>0</b></div></div>
              <div class="nv-gridwrap"><div class="nv-grid" id="nv-grid"></div><svg class="nv-lines" id="nv-lines" viewBox="0 0 500 500" preserveAspectRatio="none"></svg><div class="zl-over hidden" id="nv-over"></div></div>
              <div class="zl-win" id="nv-win">Wybierz stronę i kręć!</div>
            </div>
            <div class="nv-hero chybice" id="nv-h-chybice">${hero('chybice')}<div class="nv-name">Binek<small>z Chybic</small></div></div>
          </div>
          <div class="zl-pay">${Object.keys(PAY).map((k) => `<div><span class="zl-pi">${SYM[k]}</span><span><b>${esc(NAMES[k])}</b><small>3× ×${String(PAY[k][0]).replace('.', ',')} · 4× ×${String(PAY[k][1]).replace('.', ',')} · 5× ×${String(PAY[k][2]).replace('.', ',')}</small></span></div>`).join('')}
            <div><span class="zl-pi">${SYM.S}</span><span><b>Bitka</b><small>3× ×2 · 4× ×5 · 5+ ×20 + bonus</small></span></div></div>
        </div>
      </div>
      ${G.gameFooter('Drezdenko kontra Chybice', 'nvp')}`;

    const getBet = G.wireBet(view, 'nv-bet', 'nvp');
    const gridEl = $('#nv-grid'), linesEl = $('#nv-lines'), over = $('#nv-over'), winEl = $('#nv-win'), stage = $('#nv-stage'), arena = $('#nv-arena');
    const btn = $('#nv-spin'), buyBtn = $('#nv-buy'), fast = $('#nv-fast');
    // szybkie animacje: przełącznik gry, a jeśli gracz go nie ruszał – ustawienie „Szybkie animacje” z profilu (silnik efektów)
    fast.checked = typeof FX !== 'undefined' ? FX.fast('dk.nvp.fast') : G.store.get('nvp.fast', false);
    fast.onchange = () => G.store.set('nvp.fast', fast.checked);
    // ── muzyka i warstwy dźwięku (nvp-audio.js); całość idzie za globalnym przyciskiem dźwięku strony ──
    const A = typeof NvPAudio !== 'undefined' ? NvPAudio : null;
    const musicEl = $('#nv-music'), musicV = $('#nv-music-v');
    const showMusic = () => { musicV.textContent = `${musicEl.value}%`; $('#nv-music-off').classList.toggle('hidden', !!Sound.enabled); };
    musicEl.value = String(G.store.get('nvp.music', 40));
    showMusic();
    musicEl.oninput = () => { showMusic(); A?.volume(musicEl.value / 100); G.store.set('nvp.music', +musicEl.value); };
    A?.enter(musicEl.value / 100);
    const unSnd = Sound.onToggle ? Sound.onToggle(showMusic) : null;
    let alive = true, busy = false, mode = 'manual', auto = null, grid = Array.from({ length: 25 }, randSym), sticky = null, pendingBonus = false;
    let heroes = [null, null, null, null, null];   // bębny żuli: {who, mult} (mult = to, co aktualnie widać)
    const timers = [];
    onLeave(() => { alive = false; auto = null; timers.forEach(clearTimeout); A?.leave(); unSnd?.(); });
    const T = (ms) => (fast.checked ? ms * 0.45 : ms);
    const wait = (ms) => new Promise((res) => timers.push(setTimeout(res, T(ms))));
    // ── GRANICA „wynik z serwera → animacja” ──
    // Tylko fetchSpin/fetchNext pobierają wyniki (dk_nvp_spin, dk_slot_bonus_next). Wszystko poniżej nich to prezentacja:
    // pokazuje pola odpowiedzi, niczego nie losuje i nie liczy wypłat. Sekwencer (js/nvp3d/events.js) zamienia
    // te same odpowiedzi na kolejkę zdarzeń animacji. W trybie DEBUG (tylko localhost + ?debug=1) zamiast serwera
    // może odpowiedzieć sztuczny scenariusz w identycznym kształcie – saldo się nie zmienia.
    let seq = null, dbg = null, forced = null, forcedFree = null;
    // gotowość sceny 3D i sekwencera (wznowiony bonus czeka na nie, żeby od razu iść w wersji 3D)
    let ready3dRes = null, seqP = Promise.resolve();
    const ready3d = new Promise((res) => { ready3dRes = res; });
    if (typeof NvP3D !== 'undefined') {
      seqP = NvP3D.loadSequencer().then((m) => { seq = m; }).catch(() => {});
      if (NvP3D.debugAllowed()) NvP3D.loadDebug().then((m) => { if (alive) { dbg = m; debugPanel(); } }).catch((e) => console.warn(e));
    }
    async function fetchSpin(bet, side, buy) {
      if (dbg && forced) {
        const f = dbg.build(forced, { bet, side, user: state.user });
        forced = null; forcedFree = f.free.length ? f.free : null;
        return JSON.parse(JSON.stringify(f.first));
      }
      return api('/games/nvp/spin', { amount: bet / 100, side, buy });
    }
    async function fetchNext() {
      if (forcedFree) { const n = forcedFree.shift(); if (!forcedFree.length) forcedFree = null; return JSON.parse(JSON.stringify(n)); }
      return api('/games/bonus/next', { game: 'nvp' });
    }
    /** Kolejka zdarzeń sekwencera dla wyniku (etap 0: podgląd w trybie DEBUG; od etapu 2 odtwarza ją scena). */
    function sequence(list) {
      if (!dbg) return;
      const log = $('#nv-dbg-log');
      if (log) { log.textContent += list.map(dbg.describe).join('\n') + '\n'; log.scrollTop = log.scrollHeight; }
      window.__nvpEvents = (window.__nvpEvents || []).concat(list);
    }
    function debugPanel() {
      const box = document.createElement('div');
      box.className = 'nv-debug';
      box.classList.add('min');   // zwinięty, żeby nie zasłaniał bębnów; klik w nagłówek rozwija
      box.innerHTML = `<button class="nv-dbg-head" type="button"><b>DEBUG</b> <small class="dim">tylko lokalnie – wyniki sztuczne, saldo bez zmian</small></button>
        <div class="nv-dbg-btns">${Object.entries(dbg.SCENARIOS).map(([k, v]) => `<button class="btn btn-sm" data-sc="${k}">${esc(v)}</button>`).join('')}</div>
        <pre id="nv-dbg-log" class="nv-dbg-log"></pre>`;
      view.appendChild(box);   // pływający panel – nie zmienia układu gry
      $('.nv-dbg-head', box).onclick = () => box.classList.toggle('min');
      $$('[data-sc]', box).forEach((b) => (b.onclick = () => {
        if (!requireLogin() || busy || auto) return;
        forced = b.dataset.sc; $('#nv-dbg-log').textContent = `▶ ${forced}\n`; window.__nvpEvents = [];
        once(forced === 'buy');
      }));
    }
    const updBuy = () => { $('#nv-buycost').textContent = `· ${fmt(getBet() * 100)} ŻK`; };
    $('#nv-bet').addEventListener('input', updBuy); $$('.ig-btn', view).forEach((b) => b.addEventListener('click', updBuy)); updBuy();

    // ── scena 3D (three.js): miasteczko i zawodnicy. Bez WebGL2 albo przy błędzie zostaje wersja 2D. ──
    let s3d = null;
    // tryb lekki: ograniczony ruch w systemie albo efekty „lekkie / wyłączone” w profilu (bez wstrząsów, mniej cząsteczek)
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches || (typeof FX !== 'undefined' && FX.reduced());
    const fxOff = () => typeof FX !== 'undefined' && !FX.enabled();
    /** Okienka zawodników na stronie (scena stawia w nich postacie 3D): od góry okienka do napisu z imieniem. */
    function anchors() {
      const a = arena.getBoundingClientRect();
      const hero = (s) => {
        const r = $(`#nv-h-${s}`).getBoundingClientRect(), n = $(`#nv-h-${s} .nv-name`).getBoundingClientRect();
        return { x: r.left - a.left, y: r.top - a.top, w: r.width, h: Math.max(20, n.top - r.top) };
      };
      const D = hero('drezdenko'), C = hero('chybice');
      const narrow = matchMedia('(max-width: 900px)').matches;   // telefon: zawodnicy w pasku nad bębnami
      const g = gridEl.getBoundingClientRect();
      // płótno na całej arenie: scena 3D w tle, bębny (WebGL) w prostokącie siatki
      return { band: { x: 0, y: 0, w: a.width, h: a.height }, D, C, grid: { x: g.left - a.left, y: g.top - a.top, w: g.width, h: g.height }, center: narrow };
    }
    anchors.observe = [$('#nv-h-drezdenko'), $('#nv-h-chybice'), gridEl];
    // Wejście do gry: zamiast wersji 2D, która po chwili „przeskakuje” w 3D, arena jest zakryta ekranem ładowania
    // z paskiem postępu (scena, bębny, modele postaci). Gdy wszystko gotowe – jedno płynne przenikanie do 3D.
    // Kręcenie w trakcie ładowania: zasłona znika, spin idzie w 2D, a przejście do 3D czeka na jego koniec
    // (nigdy nie przerywa trwającego spinu). Wznowiony bonus czeka na scenę (maks. 12 s) pod zasłoną.
    let cover = null, awaiting3d = false, revealT = 0;
    function uncover() {
      if (!cover) return;
      const c = cover; cover = null;
      const rm = () => c.remove();
      c.addEventListener('transitionend', (e) => { if (e.target === c && e.propertyName === 'opacity') rm(); }); setTimeout(rm, 2500);
      c.classList.add('done');
    }
    function mount3d() {
      if (typeof NvP3D === 'undefined' || !NvP3D.supported()) { ready3dRes(); return; }
      stage.classList.add('s3d');
      cover = document.createElement('div');
      cover.className = 'nv3d-cover';
      cover.innerHTML = '<div class="nv3d-load"><b class="nv3d-t"><span class="h">DREZDENKO</span> <i>kontra</i> <span class="p">CHYBICE</span></b><span>Ładowanie sceny</span><i role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><b></b></i></div>';
      arena.appendChild(cover);
      const bar = cover;
      let shown = 0;
      const prog = (p, label) => {
        shown = Math.max(shown, p);                    // pasek tylko do przodu
        $('.nv3d-load > i > b', bar).style.width = `${Math.round(shown * 100)}%`;
        $('.nv3d-load > i', bar).setAttribute('aria-valuenow', Math.round(shown * 100));
        if (label) $('.nv3d-load > span', bar).textContent = label;
      };
      prog(0.1, 'Ładowanie sceny');
      const reveal = (sc) => {
        clearTimeout(revealT);
        if (!alive) return;
        // trwa spin w wersji 2D (gracz zakręcił w czasie ładowania) – przełączamy dopiero po nim
        if (busy && !awaiting3d) { revealT = setTimeout(() => reveal(sc), 200); return; }
        s3d = sc;
        sc.setSide(curSide, false);
        // spod zasłony: 3D włączamy od razu (bez przenikania – i tak niewidoczne), pierwsze klatki WebGL rysują się
        // pod zasłoną, a ona gaśnie dopiero w następnej klatce. Bez zasłony (spin w 2D w czasie ładowania):
        // płótno płynnie się pojawia, a rysunki 2D płynnie gasną (CSS) – bez pustej chwili i bez skoku układu.
        const quick = !!cover;
        if (quick) stage.classList.add('s3d-quick');
        stage.classList.add('s3d-on');
        glOn();
        ready3dRes();
        if (quick) requestAnimationFrame(() => requestAnimationFrame(() => { uncover(); stage.classList.remove('s3d-quick'); }));
      };
      NvP3D.loadScene()
        .then((m) => { if (!alive) return null; prog(0.4); return m.createScene(arena, { side: curSide, anchors, reduced: reducedMotion, onProgress: prog, SYM, fxScale: () => (fxOff() ? 0 : 1) }); })
        .then(async (sc) => {
          if (!sc) return;
          if (!alive) { sc.dispose(); return; }
          onLeave(() => { clearTimeout(revealT); sc.dispose(); if (window.__nvp3d === sc) window.__nvp3d = null; });
          if (NvP3D.debugAllowed()) window.__nvp3d = sc;
          // modele postaci: czekamy, żeby zastępcze ludziki nie podmieniały się na oczach gracza (maks. 8 s)
          await Promise.race([sc.loaded, new Promise((res) => timers.push(setTimeout(res, 8000)))]);
          prog(1, 'Gotowe');
          reveal(sc);
        })
        .catch((e) => { console.warn('nvp3d:', e); stage.classList.remove('s3d', 's3d-on'); uncover(); })
        .finally(() => { if (!s3d) ready3dRes(); });
    }

    // ── bębny WebGL: sekwencer odtwarza zdarzenia spinu (kręcenie, żule, wygrane linie). Wynik = pola z serwera. ──
    let gl = null, player = null;
    const COLORS = ['#ffd23d', '#4cd964', '#ff5a8a', '#5ab4ff', '#c38bff'];
    const PRE = new Set(['spinStart', 'reels', 'wilds']), POST = new Set(['lineWins', 'scatter']);
    /** Włącza bębny WebGL (tylko między spinami – stan bierze z aktualnej siatki). */
    function glOn() {
      if (gl || !s3d || !s3d.reels || !seq) return;
      gl = s3d.reels;
      gl.setGrid(grid);
      heroes.forEach((h, r) => gl.showCard(r, h ? h.who : null, !!h));
      player = new seq.Player(handlers, { turbo: fast.checked, reduced: reducedMotion });
      stage.classList.add('glreels');
    }
    onLeave(() => player?.stop());
    fast.addEventListener('change', () => player?.setTurbo(fast.checked));
    // pominięcie animacji: tap w bębny albo spacja (tylko w trakcie animacji)
    const onSkip = (e) => {
      if (!player || !player.master) return;
      if (e.type === 'keydown') { if (e.code !== 'Space' || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return; e.preventDefault(); }
      player.skip();
    };
    // cała arena: bębny, scena, ekran wielkiej wygranej. „click”, nie „pointerdown”: na telefonie przewijanie strony
    // palcem po scenie nie może pomijać animacji (po przesunięciu palca przeglądarka nie wysyła click)
    arena.addEventListener('click', onSkip);
    document.addEventListener('keydown', onSkip);
    onLeave(() => document.removeEventListener('keydown', onSkip));
    /** Wstrząs „kamery”: cała arena (scena + bębny razem). Bez wstrząsów przy prefers-reduced-motion. */
    function shake(d = 0.3, amp = 7) {
      const tl = seq.gsap.timeline();
      if (reducedMotion) return tl;
      const n = 6;
      for (let i = 0; i < n; i++) { const k = amp * (1 - i / n); tl.to(arena, { x: (i % 2 ? -1 : 1) * k, y: (Math.random() - 0.5) * k, duration: d / n, ease: 'none' }); }
      return tl.to(arena, { x: 0, y: 0, duration: 0.05, clearProps: 'transform' });
    }
    const handlers = {
      spinStart: (ev) => {
        const tl = seq.gsap.timeline().call(() => { linesEl.innerHTML = ''; $$('.nv-amt', view).forEach((e) => e.remove()); winEl.innerHTML = '&nbsp;'; });
        if (ev.free && s3d?.bonus?.on) tl.add(s3d.bonus.spinTL(ev.free), 0);   // licznik spinów bonusu (z serwera)
        return tl;
      },
      reels: (ev) => {
        const keep = ev.keep || [];
        let lastReel = -1;
        for (let r = 0; r < 5; r++) if (!keep.includes(r)) lastReel = r;
        // szum kręcenia od startu do zatrzymania ostatniego bębna; bęben z napięciem – narastający ton
        const tl = gl.spinTL(ev, { sound: (k, r) => {
          if (k === 'stop') { Sound.play('reelStop'); if (r === lastReel) A?.reels(false); } else A?.tension();
        } });
        if (lastReel >= 0) tl.call(() => A?.reels(true), null, 0);
        tl.call(() => A?.reels(false));
        tl.call(() => { $$('.nv-heroreel', gridEl).forEach((el) => { if (!keep.includes(+el.dataset.r)) el.remove(); }); }, null, 0);
        tl.call(() => {
          const h = [null, null, null, null, null];
          ev.heroes.forEach((x) => { h[x.reel] = { who: x.who, mult: x.mult }; });
          heroes = h;
          draw(ev.grid, keep);
          ev.heroes.forEach((x) => { if (!keep.includes(x.reel)) heroEl(x.reel)?.classList.add('pre'); });
        });
        return tl;
      },
      wilds: (ev) => {
        const tl = seq.gsap.timeline().call(() => Sound.play('launch'));
        tl.add(gl.wildsTL(ev, {
          shake,
          onLand: (h) => {
            const el = heroEl(h.reel);
            if (el) { el.classList.remove('pre'); el.classList.add('land'); }
            Sound.play('punch', h.mult);
            s3d?.act(SIDE_OF[h.who], 'taunt');
          },
        }));
        return tl;
      },
      // BITKA: walka w scenie 3D; zwycięzca i mnożniki wyłącznie z odpowiedzi serwera (ev z sekwencera)
      battle: (ev, ctx) => {
        const tl = seq.gsap.timeline();
        tl.call(() => { A?.fight(true); if (!ctx.seeking()) A?.bell(); }, null, 0);   // gong, bojowe bębny w muzyce
        tl.add(s3d.battle(ev, {
          turbo: ctx.turbo, mine: SIDE_OF[ev.winner] === curSide,
          sound: (n, v) => Sound.play(n, v),
          onBoard: () => battleToBoard(ev),
        }), 0);
        tl.call(() => { A?.fight(false); if (!ctx.seeking()) A?.cheer(SIDE_OF[ev.winner] === curSide ? 0.85 : 0.45); });
        return tl;
      },
      lineWins: (ev) => winsTL(ev),
      // koniec rundy: wielka wygrana (próg ≥ 15×) albo krótka zwykła wygrana; kwota i próg z serwera (ev z sekwencera)
      result: (ev, ctx) => {
        const tl = s3d.bigwin(ev, { sound: (n, v) => Sound.play(n, v), shake, seeking: ctx.seeking, fmt, turbo: ctx.turbo });
        if (ev.tier === 'small') { tl.call(() => { if (!ctx.seeking()) A?.cheer(0.35, 1.2); }, null, 0); return tl; }
        // wielka wygrana: muzyka ściszona, wiwaty tłumu; głośność wraca przy wyjściu z ekranu
        tl.call(() => { A?.duck(0.2, 0.25); if (!ctx.seeking()) A?.cheer(1, 2.6); }, null, 0);
        tl.call(() => { if (!ctx.seeking()) A?.cheer(0.9, 2.2); }, null, 'stopFinal');
        tl.call(() => A?.duck(1, 0.8), null, 'stopOut');
        return tl;
      },
      // ── BONUS: wejście (BITKA!), suma bonusu, retrigger, koniec – liczby wyłącznie ze zdarzeń sekwencera (serwer) ──
      // (znaki BITKA świeciły już w fazie 'scatter' spinu bazowego)
      bonusIntro: (ev, ctx) => {
        const tl = s3d.bonus.introTL(ev, { sound: (n, v) => Sound.play(n, v), shake, seeking: ctx.seeking, fmt });
        tl.call(() => { A?.theme('night'); if (!ctx.seeking()) A?.cheer(0.9, 2.2); }, null, 0.1);   // nocna ustawka: inny utwór, gwar tłumu
        return tl;
      },
      bonusTotal: (ev, ctx) => s3d.bonus.totalTL(ev, { sound: (n, v) => Sound.play(n, v), seeking: ctx.seeking }),
      retrigger: (ev, ctx) => {
        const tl = seq.gsap.timeline();
        if (ev.cells && ev.cells.length) { tl.add(gl.dimTL(new Set(ev.cells)), 0); ev.cells.forEach((c, j) => gl.symbolWin(tl, c, 'S', 0.05 + j * 0.1)); }
        tl.call(() => { if (!ctx.seeking()) A?.cheer(1, 2); }, null, ev.cells && ev.cells.length ? 0.7 : 0);
        return nest(tl, s3d.bonus.retrigTL(ev, { sound: (n, v) => Sound.play(n, v), shake, seeking: ctx.seeking }), ev.cells && ev.cells.length ? 0.7 : 0);
      },
      bonusEnd: (ev, ctx) => s3d.bonus.endTL(ev, { sound: (n, v) => Sound.play(n, v), seeking: ctx.seeking, fmt }),
      scatter: (ev) => {
        const tl = seq.gsap.timeline();
        tl.add(gl.dimTL(new Set(ev.cells)), 0);
        ev.cells.forEach((c, j) => gl.symbolWin(tl, c, 'S', 0.1 + j * 0.08));
        tl.call(() => { Sound.play('gem', 4); winEl.innerHTML = `<span class="zl-wsum">${ev.count}× BITKA: <b>${fmt(ev.amount)} ŻK</b></span>`; }, null, 0.1);
        return tl.to({}, { duration: 1 });
      },
    };
    /** Dokłada pod-oś czasu i przenosi jej etykiety „stop…” (miejsca, w których ląduje pominięcie). */
    function nest(tl, sub, at) {
      tl.add(sub, at);
      Object.entries(sub.labels || {}).forEach(([n, t]) => { if (n.startsWith('stop')) tl.addLabel(n, at + t); });
      return tl;
    }
    /** Wynik walki na planszy (jak w wersji 2D): bęben zwycięzcy ma mnożnik walki, pozostałe bębny żuli ×1. */
    function battleToBoard(ev) {
      for (const f of ev.fighters) {
        const el = heroEl(f.reel), badge = el && $('.nv-hr-badge', el), champ = f.reel === ev.reel;
        if (heroes[f.reel]) heroes[f.reel].mult = champ ? ev.total : 1;
        if (!badge) continue;
        $('b', badge).textContent = champ ? ev.total : 1;
        badge.classList.toggle('zero', !champ);
        if (champ) { el.classList.add('champ'); badge.classList.remove('pump'); void badge.offsetWidth; badge.classList.add('pump'); gl?.cardPulse(f.reel).play(); }
      }
    }
    /** Wygrane linie: świecąca linia rysuje się po kolei, symbole podskakują (każdy po swojemu), reszta przygasa,
        kwota linii wyskakuje przy ostatnim symbolu i leci do licznika. Licznik kończy DOKŁADNIE na kwocie z serwera. */
    function winsTL(ev) {
      const G2 = seq.gsap, tl = G2.timeline();
      const wrap = $('.nv-gridwrap', view), wr = wrap.getBoundingClientRect(), gr = gridEl.getBoundingClientRect(), cr = winEl.getBoundingClientRect();
      const cw = gr.width / 5, ch = gr.height / 5, ox = gr.left - wr.left, oy = gr.top - wr.top;
      const tx = cr.left + cr.width / 2 - wr.left, ty = cr.top + cr.height / 2 - wr.top;
      const counter = { v: 0 };
      const setCnt = () => { const b = $('.nv-cnt', winEl); if (b) b.textContent = `${fmt(Math.floor(counter.v))} ŻK`; };
      tl.add(gl.dimTL(new Set(ev.wins.flatMap((w) => w.cells))), 0);
      const quiet = !!ev.quiet;   // wygrana ≤ stawka: linie widać, ale bez dźwięków i podskoków („wygrana”, która jest stratą)
      tl.call(() => {
        if (!quiet) Sound.play(ev.x >= 5 ? 'win' : 'gem', 4);
        winEl.innerHTML = quiet ? '<span class="dim">Zwrot: <b class="nv-cnt">0 ŻK</b></span>' : '<span class="zl-wsum">Wygrana: <b class="nv-cnt">0 ŻK</b></span>';
      }, null, 0);
      const n = ev.wins.length, step = Math.max(0.3, Math.min(0.8, 3.2 / n)), hold = Math.min(0.35, step);
      const done = new Set(), punched = new Set(), groups = [];
      let t = 0.15, acc = 0;
      linesEl.innerHTML = '';
      ev.wins.forEach((w, k) => {
        const col = COLORS[k % COLORS.length];
        const pts = LINES[w.line - 1].map((row, reel) => `${reel * 100 + 50},${row * 100 + 50}`).join(' ');
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.innerHTML = `<polyline class="gl glw" points="${pts}" stroke="${col}" stroke-width="20"/><polyline class="gl" points="${pts}" stroke="#fff8e0" stroke-width="5"/><polyline class="gl" points="${pts}" stroke="${col}" stroke-width="3"/>`;
        linesEl.appendChild(g);
        const polys = [...g.children];
        G2.set(polys, { strokeDasharray: 700, strokeDashoffset: 700 });   // styl (nie atrybut) – nadpisuje regułę CSS starych linii
        groups.forEach((pg) => tl.to(pg, { opacity: 0.35, duration: 0.2 }, t));
        groups.push(g);
        tl.to(polys, { strokeDashoffset: 0, duration: 0.45, ease: 'power2.out' }, t);
        w.cells.forEach((c, j) => {
          const at = t + 0.08 + j * 0.06, r = Math.floor(c / 5);
          if (grid[c] === 'W') {
            if (!punched.has(r)) {
              punched.add(r);
              tl.add(gl.cardPulse(r), at);
              const h = heroes[r];
              if (h && h.mult > 1 && !quiet) tl.call(() => { s3d?.act(SIDE_OF[h.who], 'punch'); gl.sparks(c); Sound.play('punch', h.mult); }, null, at);
            }
          } else if (!done.has(c) && !quiet) { done.add(c); gl.symbolWin(tl, c, grid[c], at); }
          else tl.to(gl.cell[c], { s: 1.12, duration: 0.12, yoyo: true, repeat: 1, ease: 'power1.out' }, at);
        });
        // kwota linii: przy ostatnim symbolu linii, potem leci do licznika
        const amt = Math.floor(ev.bet * Number(w.x));
        const last = w.cells[w.cells.length - 1], x0 = ox + (Math.floor(last / 5) + 0.5) * cw, y0 = oy + ((last % 5) + 0.5) * ch;
        const el = document.createElement('div');
        el.className = 'nv-amt';
        el.style.cssText = `left:${x0}px;top:${y0}px;color:${quiet ? '#cfc6b8' : col}`;
        el.textContent = `+${fmt(amt)}`;
        wrap.appendChild(el);
        G2.set(el, { xPercent: -50, yPercent: -50, opacity: 0, scale: 0.3 });
        tl.to(el, { opacity: 1, scale: 1, duration: 0.3, ease: 'back.out(2.5)' }, t + 0.3);
        tl.to(el, { x: tx - x0, y: ty - y0, scale: 0.45, duration: 0.5, ease: 'power2.in' }, t + 0.3 + hold + 0.15);
        tl.to(el, { opacity: 0, duration: 0.1 }, t + 0.3 + hold + 0.6);
        acc += amt;
        tl.to(counter, { v: Math.min(acc, ev.amount), duration: 0.25, ease: 'power1.out', onUpdate: setCnt }, t + 0.3 + hold + 0.6);
        t += step;
      });
      tl.to(groups, { opacity: 0.85, duration: 0.25 }, t + hold + 0.5);
      tl.call(() => {
        $$('.nv-amt', view).forEach((e) => e.remove());
        const lines = `${n} ${n === 1 ? 'linia' : n < 5 ? 'linie' : 'linii'}`;
        winEl.innerHTML = quiet ? `<span class="dim">${lines} – zwrot: <b>${fmt(ev.amount)} ŻK</b></span>` : `<span class="zl-wsum">${lines}: <b>${fmt(ev.amount)} ŻK</b></span>`;
      }, null, t + hold + 0.75);
      return tl.to({}, { duration: 0.35 });
    }
    /** Jeden spin: kręcenie + żule → walka → wygrane. GL gdy bębny WebGL działają, inaczej dotychczasowa wersja DOM.
        afterReels – np. zapamiętanie lepkich żuli. Zwraca true, gdy pokazano wersję WebGL. */
    async function presentSpin(sp, evs, bet, afterReels) {
      glOn();
      const useGl = !!(gl && player && evs);
      if (useGl) { player.setTurbo(fast.checked); await player.play(evs.filter((e) => PRE.has(e.type))); }
      else await spinReels(sp.grid, heroesOf(sp));
      if (!alive) return useGl;
      afterReels?.();
      if (sp.battle) {
        if (useGl && s3d.battle) await player.play(evs.filter((e) => e.type === 'battle'));
        else await fight(sp);
      }
      if (!alive) return useGl;
      if (useGl) { const post = evs.filter((e) => POST.has(e.type)); if (post.length) await player.play(post); }
      else await showWins(sp, bet);
      return useGl;
    }

    function setSide(s) {
      curSide = s; G.store.set('nvp.side', s);
      s3d?.setSide(s);
      $$('.nv-side', view).forEach((b) => b.classList.toggle('active', b.dataset.s === s));
      $('#nv-h-drezdenko').classList.toggle('dim', s !== 'drezdenko'); $('#nv-h-chybice').classList.toggle('dim', s !== 'chybice');
      stage.dataset.side = s;
      draw(grid);
    }
    $$('.nv-side', view).forEach((b) => (b.onclick = () => { if (!busy && !auto) { setSide(b.dataset.s); Sound.play('click'); } }));

    // ── bębny ──
    const heroReel = (r, h, stay) => `<div class="nv-heroreel ${SIDE_OF[h.who]}${stay ? ' stay' : ''}${sticky && sticky[r] ? ' sticky' : ''}" data-r="${r}">
        <div class="nv-hr-badge${h.mult > 1 ? '' : ' zero'}">×<b>${h.mult}</b></div>${hero(SIDE_OF[h.who])}<div class="nv-hr-name">${h.who === 'D' ? 'Menelach' : 'Binek'}</div></div>`;
    function draw(g, stayReels = []) {
      grid = g;
      gridEl.innerHTML = [0, 1, 2, 3, 4].map((r) => `<div class="nv-reel" data-r="${r}"><div class="nv-strip">${g.slice(r * 5, r * 5 + 5).map((s, k) => `<div class="nv-cell${s === 'S' ? ' s' : ''}" data-i="${r * 5 + k}">${symHtml(s)}</div>`).join('')}</div>
        ${heroes[r] ? heroReel(r, heroes[r], stayReels.includes(r)) : ''}</div>`).join('');
    }
    const cellsAll = () => $$('.nv-cell', gridEl);
    const heroEl = (r) => $(`.nv-heroreel[data-r="${r}"]`, gridEl);
    /** Kręcenie. Bębny z lepkim żulem (Chybice w bonusie) stoją w miejscu. */
    async function spinReels(g, newHeroes) {
      linesEl.innerHTML = '';
      const keep = [0, 1, 2, 3, 4].filter((r) => sticky && sticky[r] && heroes[r]);
      const reels = $$('.nv-reel', gridEl);
      const h = gridEl.clientHeight / 5;
      let maxT = 0;
      reels.forEach((reel, r) => {
        if (keep.includes(r)) return;
        const ov = $('.nv-heroreel', reel);
        if (ov) ov.outerHTML = '';
        const strip = $('.nv-strip', reel);
        const cur = newHeroes[r] ? Array(5).fill('W') : g.slice(r * 5, r * 5 + 5);
        const fill = Array.from({ length: (fast.checked ? 6 : 12) + r * (fast.checked ? 2 : 4) }, randSym);
        const all = [...cur, ...fill, ...grid.slice(r * 5, r * 5 + 5)];
        strip.innerHTML = all.map((s) => `<div class="nv-cell">${symHtml(s)}</div>`).join('');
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
      const fresh = newHeroes.some((x, r) => x && !keep.includes(r));
      heroes = newHeroes.map((x) => (x ? { ...x } : null));
      draw(g, keep);
      if (fresh) { Sound.play('launch'); await wait(650); }
    }
    function lineSvg(w, k) {
      const pts = LINES[w.line - 1].map((row, reel) => `${reel * 100 + 50},${row * 100 + 50}`).join(' ');
      const col = ['#ffd23d', '#4cd964', '#ff5a8a', '#5ab4ff', '#c38bff'][k % 5];
      return `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>`;
    }
    /** Rzut klapkiem od zawodnika strony `from` w element `target` (domyślnie w przeciwnika). */
    async function throwAt(from, target) {
      const h = $(`#nv-h-${from}`), o = target || $(`#nv-h-${OTHER[from]}`);
      s3d?.act(from, 'punch');
      h.classList.remove('strike'); void h.offsetWidth; h.classList.add('strike');
      const a = arena.getBoundingClientRect(), hr = h.getBoundingClientRect(), orr = o.getBoundingClientRect();
      const shot = document.createElement('div');
      shot.className = 'nv-shot';
      shot.innerHTML = flipflop(from);
      arena.appendChild(shot);
      const x0 = hr.left + hr.width / 2 - a.left, y0 = hr.top + hr.height * 0.25 - a.top;
      const x1 = orr.left + orr.width / 2 - a.left, y1 = orr.top + Math.min(orr.height * 0.25, 60) - a.top;
      const dir = x1 > x0 ? 1 : -1;
      shot.animate([
        { transform: `translate(${x0}px, ${y0}px) rotate(0deg)` },
        { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 70}px) rotate(${dir * 360}deg)` },
        { transform: `translate(${x1}px, ${y1}px) rotate(${dir * 720}deg)` },
      ], { duration: T(480), easing: 'ease-in' });
      Sound.play('click');
      await wait(470);
      shot.outerHTML = '';
      if (!target) s3d?.act(OTHER[from], 'hit');
      o.classList.remove('hit'); void o.offsetWidth; o.classList.add('hit');
    }
    /** WALKA MNOŻNIKÓW: zwycięzca zabiera mnożniki przegranych bębnów. */
    async function fight(sp) {
      const b = sp.battle, win = SIDE_OF[b.winner];
      const banner = document.createElement('div');
      banner.className = 'nv-banner';
      banner.innerHTML = 'WALKA MNOŻNIKÓW!';
      $('.nv-gridwrap', view).appendChild(banner);
      Sound.play('countdown'); Sound.later(250, 'countdown');
      await wait(1100);
      const wEl = heroEl(b.reel);
      let shown = heroes[b.reel].mult;
      // rzuty: każdy przeciwnik dostaje klapkiem, jego mnożnik leci do zwycięzcy
      for (const hr of sp.heroes) {
        if (!alive) return;
        if (hr.reel === b.reel) continue;
        const el = heroEl(hr.reel);
        if (!el) continue;
        const loser = SIDE_OF[hr.who] !== win;
        await throwAt(loser ? win : OTHER[win], el);
        const badge = $('.nv-hr-badge', el), wBadge = $('.nv-hr-badge', wEl);
        const br = badge.getBoundingClientRect(), wr = wBadge.getBoundingClientRect();
        const fly = badge.cloneNode(true);
        fly.className = 'nv-hr-badge nv-fly';
        fly.style.left = br.left + 'px'; fly.style.top = br.top + 'px';
        document.body.appendChild(fly);
        fly.animate([{ transform: 'translate(0,0) scale(1)' }, { transform: `translate(${wr.left - br.left}px, ${wr.top - br.top}px) scale(1.3)` }],
          { duration: T(420), easing: 'cubic-bezier(.5,0,.3,1)' });
        badge.classList.add('zero'); $('b', badge).textContent = '1';
        heroes[hr.reel].mult = 1;
        await wait(420);
        fly.outerHTML = '';
        shown *= hr.mult;
        heroes[b.reel].mult = shown;
        $('b', wBadge).textContent = shown;
        wBadge.classList.remove('pump'); void wBadge.offsetWidth; wBadge.classList.add('pump');
        Sound.play('punch', hr.mult);
        await wait(380);
      }
      wEl.classList.add('champ');
      s3d?.react('battle', { winner: b.winner });
      banner.innerHTML = `${win === 'drezdenko' ? 'Menelach' : 'Binek'} wygrywa – <b>×${b.total}</b>!`;
      Sound.play(win === curSide ? 'win' : 'push');
      await wait(1200);
      banner.outerHTML = '';
    }
    /** Pokazuje wygrane linie spinu. Zwraca wygraną (× stawka). */
    async function showWins(sp, bet) {
      if (!sp.wins.length) return 0;
      linesEl.innerHTML = sp.wins.map(lineSvg).join('');
      const winCells = new Set(sp.wins.flatMap((w) => w.cells));
      cellsAll().forEach((c) => c.classList.toggle('win', winCells.has(+c.dataset.i)));
      Sound.play(sp.x >= 5 ? 'win' : 'gem', 4);
      const mults = sp.wins.filter((w) => w.mult > 0);
      const reelsHit = new Set(mults.flatMap((w) => w.cells.map((c) => Math.floor(c / 5)).filter((r) => heroes[r] && heroes[r].mult > 1)));
      for (const r of reelsHit) {
        if (!alive) return 0;
        const el = heroEl(r);
        if (el) { el.classList.remove('boom'); void el.offsetWidth; el.classList.add('boom'); }
        const best = mults.filter((w) => w.cells.some((c) => Math.floor(c / 5) === r)).sort((a, b) => b.x - a.x)[0];
        winEl.innerHTML = `<span class="zl-wsum">Linia ${best.line}: ${best.n}× ${esc(NAMES[best.s])} × <b class="gold">${best.mult}</b> = <b>${fmt(Math.floor(bet * best.x))} ŻK</b></span>`;
        await throwAt(SIDE_OF[heroes[r].who]);
        Sound.play('punch', best.mult);
        await wait(250);
      }
      winEl.innerHTML = `<span class="zl-wsum">${sp.wins.length} ${sp.wins.length === 1 ? 'linia' : sp.wins.length < 5 ? 'linie' : 'linii'}: <b>${fmt(Math.floor(bet * sp.x))} ŻK</b></span>`;
      await wait(reelsHit.size ? 600 : 900);
      return sp.x;
    }
    function overlay(html, cls = '') { over.className = `zl-over ${cls}`; over.innerHTML = html; }
    const hideOver = () => { over.className = 'zl-over hidden'; };
    const setChip = (id, v) => { $(id).classList.toggle('hidden', v === null); if (v !== null) $(id + ' b').innerHTML = v; };
    const bigTitle = (x) => (x >= 100 ? (curSide === 'drezdenko' ? 'LEGENDA DREZDENKA!' : 'LEGENDA CHYBIC!') : x >= 50 ? 'WIELKA BITKA!' : x >= 20 ? 'NIEZŁE STARCIE!' : '');

    /** Bębny żuli spinu: mnożniki sprzed walki (walkę pokazuje animacja). */
    const heroesOf = (sp) => { const h = [null, null, null, null, null]; (sp.heroes || []).forEach((x) => { h[x.reel] = { who: x.who, mult: x.mult }; }); return h; };

    /** Koniec rundy: saldo, napis, ostatnie wyniki. r: bet, cost, buy, payout, capped, user, hadFree. */
    async function finish(r) {
      try { return await finishRound(r); } finally { A?.duck(1, 0.6); if (r.hadFree) A?.theme('day'); }
    }
    /** Żetony wygranej lecą do salda w nagłówku (wspólny silnik efektów); nic przy wypłacie ≤ koszt. */
    const coinsHome = (r) => { if (r.payout > r.cost && typeof FX !== 'undefined') FX.toBalance({ from: stage, payout: r.payout, bet: r.cost }); };
    async function finishRound(r) {
      const paidX = r.payout / r.cost;                 // zwrot względem kosztu (przy kupionym bonusie 100× stawki)
      const ev = seq ? seq.events.resultEvent(r) : null;
      // WebGL: wielka wygrana / zwykła wygrana w scenie. Próg 'none' (wypłata ≤ koszt) – bez świętowania, tylko cicha kwota.
      // po bitce wygraną < 15× pokazało już podsumowanie bonusu (bonusEnd) – bez drugiej tabliczki
      const shownByBonus = r.hadFree && ev && ev.tier === 'small' && gl && s3d?.bonus;
      if (ev && gl && player && s3d?.bigwin && ev.tier !== 'none' && !shownByBonus) {
        player.setTurbo(fast.checked);
        await player.play([ev]);
        if (!alive) return r;
        if (r.hadFree) s3d.bonus?.off();
        setUser(r.user);
        coinsHome(r);
        winEl.innerHTML = `<span class="zl-wsum">Wygrana: <b>${fmt(r.payout)} ŻK</b></span>`;
        G.pushRecent(stage, `${String(Math.round(paidX * 100) / 100).replace('.', ',')}×`, true);
        return r;
      }
      setUser(r.user);
      if (r.hadFree && gl && player && s3d?.bonus) {   // podsumowanie bitki już było (bonusEnd) – scena wraca do zwykłej
        s3d.bonus.off();
        coinsHome(r);
        winEl.innerHTML = r.payout > r.cost ? `<span class="zl-wsum">Wygrana: <b>${fmt(r.payout)} ŻK</b></span>` : r.payout > 0 ? `<span class="dim">Zwrot: <b>${fmt(r.payout)} ŻK</b></span>` : '<span class="dim">Bez wygranej</span>';
        G.pushRecent(stage, `${String(Math.round(paidX * 100) / 100).replace('.', ',')}×`, r.payout > r.cost);
        return r;
      }
      const title = ev ? (['none', 'small'].includes(ev.tier) ? '' : seq.events.TIERS.find((x) => x.id === ev.tier).name) : bigTitle(paidX);
      if (r.payout > r.cost) s3d?.react(title ? 'bigwin' : 'win');
      if (title) {
        Sound.play('bigwin');
        overlay(`<div class="zl-ov-t">${title}</div><div class="zl-ov-amt">${coin()}${fmt(r.payout)} ŻK</div><small>${String(Math.round(paidX * 100) / 100).replace('.', ',')}× ${r.buy ? 'ceny bonusu' : 'stawki'}${r.capped ? ' – maksymalna wygrana!' : ''}</small>`, 'big');
        await wait(2600); hideOver();
        coinsHome(r);
      } else if (r.payout > r.cost) {
        G.resultPop(stage, { mult: r.payout / r.cost, payout: r.payout, bet: r.cost, kind: 'win', fx: false });   // własna oprawa gry
        coinsHome(r);
      } else if (!r.hadFree && !r.payout) Sound.play('lose');
      winEl.innerHTML = r.payout > r.cost ? `<span class="zl-wsum">Wygrana: <b>${fmt(r.payout)} ŻK</b></span>`
        : r.payout > 0 ? `<span class="dim">Zwrot: <b>${fmt(r.payout)} ŻK</b></span>` : `<span class="dim">Bez wygranej</span>`;
      G.pushRecent(stage, `${String(Math.round(paidX * 100) / 100).replace('.', ',')}×`, r.payout > r.cost);
      return r;
    }
    /** Darmowe spiny: serwer ujawnia i wypłaca je po jednym – wynik bonusu nie jest znany wcześniej. */
    async function nextFree() {
      try { return await fetchNext(); }
      catch (e) { pendingBonus = true; toast(`${e.message} – kliknij „Kręć”, aby dokończyć bonus`, 'err'); return null; }
    }
    async function resume() {
      let st;
      try { st = await api('/games/bonus/state', { game: 'nvp' }); } catch (e) { toast(e.message, 'err'); return null; }
      if (!st.pending) { pendingBonus = false; return null; }
      pendingBonus = false;
      showBalance(state.user.balance);
      // scena 3D zwykle wczytuje się chwilę – czekamy na nią (maks. 12 s), inaczej bonus idzie w wersji 2D
      awaiting3d = true;
      await Promise.race([Promise.all([ready3d, seqP]), new Promise((res) => timers.push(setTimeout(res, 12000)))]);
      awaiting3d = false;
      uncover();
      if (!alive) return null;
      const out = await playFree(st, true);
      if (!out) return null;
      return finish(out);
    }
    /** st: bet, buy, fsStart, step, last; strona z bieżącego wyboru (przy wznowieniu z serwera). */
    async function playFree(st, resumed) {
      if (st.side && st.side !== curSide) setSide(st.side);
      glOn();
      // WebGL: wejście, licznik, retrigger i koniec bitki odtwarza sekwencer w scenie (nocna ustawka); inaczej stare nakładki
      const glB = !!(gl && player && seq && s3d?.bonus);
      const sideInfo = curSide === 'drezdenko' ? 'Drezdenko: częstsze bębny żuli – mnożniki się mnożą' : 'Chybice: bębny żuli zostają na planszy do końca bitki';
      if (glB) {
        player.setTurbo(fast.checked);
        // przy wznowieniu: rozegrane spiny i ile razem (krok + pozostałe z ostatniego spinu z serwera)
        await player.play([{ type: 'bonusIntro', fsStart: st.fsStart, buy: !!st.buy, resumed, step: st.step || 0,
          total: st.last ? (st.step || 0) + Number(st.last.left) : st.fsStart,
          amount: st.last ? Math.floor(st.bet * st.last.sumX) : 0, info: `${st.buy ? '<b>Kupiona bitka</b> · ' : ''}${sideInfo}` }]);
        if (!alive) return null;
      } else {
        A?.theme('night');
        s3d?.react('bonus');
        Sound.play('bigwin');
        overlay(resumed
          ? '<div class="zl-ov-t">BITKA TRWA</div><div>Wracamy do przerwanego bonusu</div>'
          : `<div class="zl-ov-t">BITKA!</div><div>${st.buy ? 'Kupiona bitka' : 'Drezdenko i Chybice wychodzą na ubitą ziemię'} – <b>${st.fsStart} darmowych spinów</b></div><small>${sideInfo}</small>`, 'intro');
        await wait(2200); hideOver();
      }
      if (curSide === 'chybice') {
        sticky = [null, null, null, null, null];
        if (st.last) st.last.stickyOut.forEach((x, i) => { if (x) sticky[i] = x; });
      }
      let k = st.step || 0;
      if (!glB && st.last) setChip('#nv-sum', `${fmt(Math.floor(st.bet * st.last.sumX))} ŻK`);
      const AFTER = new Set(['bonusTotal', 'retrigger', 'bonusEnd']);
      for (;;) {
        if (!alive) return null;
        const n = await nextFree();
        if (!n) return null;
        const sp = n.spin;
        const evs = seq ? seq.events.fromFree(n, { k, bet: st.bet, sticky }) : null;
        if (evs) sequence(evs);
        showBalance(n.user.balance - n.added);        // wygrana spinu dopiero po animacji
        if (!glB) setChip('#nv-fs', `${k + 1} / ${k + 1 + sp.left}`);
        await presentSpin(sp, evs, st.bet, () => { if (sticky) { sp.stickyOut.forEach((x, i) => { if (x) sticky[i] = x; }); draw(sp.grid, [0, 1, 2, 3, 4]); } });
        if (!alive) return null;
        if (!sp.wins.length) winEl.innerHTML = '<span class="dim">Pudło – bitka trwa</span>';
        if (glB && evs) {
          await player.play(evs.filter((e) => AFTER.has(e.type)));
          if (!alive) return null;
        } else {
          setChip('#nv-sum', `${fmt(Math.floor(st.bet * sp.sumX))} ŻK`);
          if (sp.retrig) { Sound.play('bonus'); overlay('<div class="zl-ov-t small">+5 SPINÓW!</div><div>Dojechali kumple ostatnim PKS-em</div>', 'retrig'); await wait(1300); hideOver(); }
        }
        showBalance(n.user.balance);
        k++;
        if (n.done) {
          if (!glB) {
            overlay(`<div class="zl-ov-t">KONIEC BITKI</div><div>Wygrana z bonusu: <b>${fmt(Math.floor(n.final.bet * n.final.freeX))} ŻK</b></div>`, 'outro');
            await wait(2000); hideOver();
            setChip('#nv-fs', null); setChip('#nv-sum', null);
          }
          sticky = null; draw(grid, [0, 1, 2, 3, 4]);
          return { ...n.final, user: n.user, hadFree: true };
        }
        await wait(250);
      }
    }

    async function play(buy) {
      uncover();
      const bet = getBet();
      let r;
      try { r = await fetchSpin(bet, curSide, buy); }
      catch (e) { toast(e.message, 'err'); return null; }
      if (!alive) return null;
      const evs = seq ? seq.events.fromBase(r) : null;
      if (evs) sequence(evs);
      showBalance(r.user.balance - r.payout);
      G.clearPop(stage);
      sticky = null;
      Sound.play(buy ? 'bonus' : 'reelStart');
      if (r.base) {
        const usedGl = await presentSpin(r.base, evs, r.bet);
        if (!alive) return null;
        if (r.scatterX && usedGl) { /* pokazane przez sekwencer */ } else if (r.scatterX) {
          cellsAll().forEach((c) => c.classList.toggle('win', grid[+c.dataset.i] === 'S'));
          winEl.innerHTML = `<span class="zl-wsum">${r.base.sc}× BITKA: <b>${fmt(Math.floor(r.bet * r.scatterX))} ŻK</b></span>`;
          await wait(900);
        } else if (!r.base.wins.length) winEl.innerHTML = '<span class="dim">Bez wygranej</span>';
      }
      if (!r.pending) return finish(r);
      showBalance(r.user.balance);
      const out = await playFree({ bet: r.bet, buy, fsStart: r.fsStart, step: 0, last: null }, false);
      if (!out) return null;
      return finish(out);
    }

    function setBtns() {
      btn.toggleAttribute('data-no-cost', busy || !!auto || pendingBonus);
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
      if (pendingBonus) { busy = true; setBtns(); resume().finally(() => { busy = false; if (alive) setBtns(); }); return; }
      if (mode === 'auto') runAuto(); else once(false);
    };
    buyBtn.onclick = async () => {
      if (!requireLogin() || busy || auto) return;
      if (!(await ask(`Kupić bitkę (10 darmowych spinów, strona: ${SIDES[curSide].name}) za ${fmt(getBet() * 100)} ŻK?`, { title: 'Kup bitkę', ok: 'Kupuję' })) || busy || auto) return;
      once(true);
    };
    setSide(curSide);
    setBtns();
    mount3d();
    // przerwany bonus (odświeżenie strony, inne urządzenie) – wracamy do niego
    if (state.user) {
      busy = true; setBtns();
      resume().catch(() => {}).finally(() => { busy = false; if (alive) setBtns(); });
    }
  });

  window.NvP = { SYM, NAMES, SIDES };
})();
