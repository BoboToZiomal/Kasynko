/* Diabełskie Kasyno – Plinko. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, $, $$, route, onLeave, showBalance, requireLogin, state } = App;
  const { store, betField, wireBet, gameFooter, pushRecent, PLINKO_RISKS } = Games;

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
})();
