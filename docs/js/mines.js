/* Diabełskie Kasyno – Miny. */
'use strict';

(() => {
  const { I, api, toast, amt, $, $$, route, onLeave, setUser, requireLogin, state } = App;
  const { store, betField, wireBet, gameFooter, resultPop, clearPop, pushRecent, fmtX2 } = Games;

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
})();
