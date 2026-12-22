/* Diabełskie Kasyno – Wieża. */
'use strict';

(() => {
  const { I, api, toast, coin, amt, $, $$, route, onLeave, setUser, requireLogin, state } = App;
  const { store, betField, wireBet, gameFooter, resultPop, clearPop, pushRecent, TOWER_DIFFS, fmtX2 } = Games;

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
})();
