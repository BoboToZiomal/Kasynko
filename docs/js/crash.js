/* Diabełskie Kasyno – Crash (na żywo). */
'use strict';

(() => {
  const { I, toast, fmt, amt, esc, $, route, onLeave, requireLogin } = App;
  const G = Games;
  const { fmtX, syncUser, secs, liveBadge, resultsList, liveExtras, niceStep } = window.Live;

  // ═════════════════════════ CRASH (na żywo) ═════════════════════════
  const crashMult = (ms) => Math.floor(100 * Math.exp(0.00006 * Math.max(0, ms))) / 100;
  const crashTime = (m) => Math.log(m) / 0.00006;

  route('crash', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${G.betField('cr-bet', 'crash')}
          <div class="field" style="margin:0"><label for="cr-auto">Auto-wypłata <span class="dim">puste = wyłączona</span></label>
            <div class="input-wrap"><input class="input" id="cr-auto" type="number" inputmode="decimal" min="1.01" max="1000" step="0.01" placeholder="np. 2,00" value="${esc(G.store.get('crash.auto', ''))}"><span class="suffix muted" style="font-weight:700">×</span></div></div>
          <button class="btn btn-green btn-lg btn-block" id="cr-btn">${I.rocket}Graj</button>
          <div class="profit-line"><span>Wygrana przy auto-wypłacie</span><span id="cr-profit">–</span></div>
          <p class="dim" style="font-size:13px;margin:0">Rundy idą bez przerwy i wszyscy grają tę samą rundę: 7 s na zakłady, potem mnożnik rośnie aż do wybuchu. Kliknij „Wypłać”, zanim wybuchnie. W trakcie lotu możesz postawić zakład na następną rundę. Przewaga kasyna: 1%.</p>
        </div>
        <div class="game-stage" id="cr-stage">
          <div class="recent-results" id="cr-recent"></div>
          <div class="crash-stage">
            <canvas id="cr-canvas"></canvas>
            <div class="cr-center"><div class="cr-mult" id="cr-mult">1,00×</div><div class="cr-sub" id="cr-sub">Łączenie…</div></div>
            <div class="cr-live">${liveBadge}</div>
          </div>
          <div class="live-results crash-players"><div class="label" id="cr-pl-title">Gracze w tej rundzie</div><div id="cr-players"></div></div>
        </div>
      </div>
      ${G.gameFooter('Crash', 'crash')}`;

    const getBet = G.wireBet(view, 'cr-bet', 'crash');
    const autoIn = $('#cr-auto'), btn = $('#cr-btn'), multEl = $('#cr-mult'), subEl = $('#cr-sub');
    const canvas = $('#cr-canvas'), ctx = canvas.getContext('2d'), stage = $('#cr-stage'), crStage = $('.crash-stage', view);
    let st = null, busy = false, raf = 0, histKey = '', lastRound = null, myPrev = null, alive = true;
    // oprawa 3D (diabeł na trójzębie, smuga ognia, wybuch) – tylko przy włączonych efektach i z WebGL;
    // bez niej wykres rysuje dawnego diabełka
    let GL = null;
    const fxLevel = () => (typeof FX !== 'undefined' ? FX.level() : 'off');
    if (fxLevel() !== 'off') FX.game('crash').then((m) => { if (m && alive) { GL = m.createCrash({ stage: crStage }); crStage.fxCrash = GL; } }).catch(() => {});
    onLeave(() => { alive = false; GL?.dispose(); GL = null; });
    const gl = () => GL && GL.ok();
    let heatCls = '';
    /** Rozgrzanie sceny wg mnożnika: poświata tła i kolor licznika (zmiana tylko na progach, bez pętli). */
    function setHeat(m, on) {
      const c = !on || fxLevel() === 'off' ? '' : m >= 100 ? 'h3' : m >= 10 ? 'h2' : m >= 2 ? 'h1' : '';
      if (c === heatCls) return;
      if (heatCls) crStage.classList.remove(heatCls);
      if (c) crStage.classList.add(c);
      heatCls = c;
    }

    const autoVal = () => {
      const v = parseFloat(String(autoIn.value).replace(',', '.'));
      return v >= 1.01 ? Math.min(1000, Math.round(v * 100) / 100) : null;
    };
    const updProfit = () => { const a = autoVal(); $('#cr-profit').innerHTML = a ? amt(Math.floor(getBet() * a)) : '–'; };
    autoIn.oninput = () => { G.store.set('crash.auto', autoIn.value); updProfit(); };
    $('#cr-bet').addEventListener('input', updProfit);
    updProfit();

    const phase = () => {
      if (!st) return 'loading';
      if (st.round.phase === 'crashed') return 'crashed';
      return srvNow() < st.round.flyStart ? 'betting' : 'flying';
    };
    const me = () => st?.players.find((p) => p.mine);

    const head = { x: 0, y: 0, ang: 0 };
    function draw(ms, m, exploded, cashedAt) {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const padL = 56, padR = 24, padT = 24, padB = 34;
      // przy oprawie 3D więcej miejsca przed czubkiem – diabeł na trójzębie leci przed wykresem
      const g3 = gl();
      const xMax = Math.max(8000, ms * (g3 ? 1.4 : 1.15));
      const yMax = Math.max(2, g3 ? 1 + (m - 1) * 1.5 : m * 1.25, (cashedAt ?? 1) * 1.1);
      const X = (t) => padL + (t / xMax) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - 1) / (yMax - 1)) * (h - padT - padB);
      ctx.font = '600 12px Rubik, Arial, sans-serif';
      ctx.fillStyle = '#a08a91'; ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1;
      const ys = niceStep((yMax - 1) / 4);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = 1; v <= yMax + 1e-9; v += ys) { ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke(); ctx.fillText(fmtX(v), padL - 8, Y(v)); }
      const xs = niceStep(xMax / 1000 / 5) * 1000;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let t = 0; t <= xMax; t += xs) ctx.fillText(`${Math.round(t / 1000)}s`, X(t), h - padB + 10);
      head.x = X(0); head.y = Y(1); head.ang = 0;
      if (cashedAt) {
        ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(61,220,132,.7)';
        ctx.beginPath(); ctx.moveTo(padL, Y(cashedAt)); ctx.lineTo(w - padR, Y(cashedAt)); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#3ddc84'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`Twoja wypłata ${fmtX(cashedAt)}`, padL + 8, Y(cashedAt) - 4);
      }
      if (ms <= 0) return;
      const N = 80;
      ctx.beginPath();
      for (let i = 0; i <= N; i++) { const t = (ms * i) / N; const v = Math.exp(0.00006 * t); if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v)); }
      const hx = X(ms), hy = Y(Math.exp(0.00006 * ms));
      ctx.strokeStyle = exploded ? '#ed4163' : '#f6c544'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      if (g3) { ctx.shadowColor = exploded ? 'rgba(237,65,99,.8)' : 'rgba(255,170,40,.85)'; ctx.shadowBlur = 14; }
      ctx.stroke(); ctx.shadowBlur = 0;
      ctx.lineTo(hx, Y(1)); ctx.lineTo(X(0), Y(1)); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, exploded ? 'rgba(237,65,99,.35)' : 'rgba(246,197,68,.35)'); g.addColorStop(1, 'rgba(246,197,68,0)');
      ctx.fillStyle = g; ctx.fill();
      head.x = hx; head.y = hy;
      // kąt krzywej w czubku (y do góry): dv/dt = 0,00006·v
      const dx = (w - padL - padR) / xMax, dy = (0.00006 * Math.exp(0.00006 * ms)) * (h - padT - padB) / (yMax - 1);
      head.ang = Math.atan2(dy, dx);
      if (g3) return;
      ctx.font = '30px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(exploded ? '💥' : '😈', hx, hy);
    }

    let lastPh = null, lastCount = null;
    function frame() {
      raf = requestAnimationFrame(frame);
      if (!st || link.paused) return;
      const ph = phase();
      if (lastPh && ph !== lastPh) {
        if (ph === 'flying') Sound.play('launch');
        if (ph === 'crashed') Sound.play('bomb');
      }
      lastPh = ph;
      if (ph === 'betting') {
        const c = secs(st.round.flyStart - srvNow());
        if (c !== lastCount && c <= 3 && c > 0) Sound.play('countdown');
        lastCount = c;
      }
      const mine = me();
      const cashedAt = mine?.status === 'cashed' ? Number(mine.cashout) : null;
      if (ph === 'betting') {
        draw(0, 1, false, null);
        multEl.textContent = `${secs(st.round.flyStart - srvNow())} s`;
        multEl.className = 'cr-mult wait';
        subEl.innerHTML = 'Start rundy za chwilę – postaw zakład!';
        subEl.className = 'cr-sub';
      } else if (ph === 'flying') {
        const ms = srvNow() - st.round.flyStart;
        const m = crashMult(ms);
        draw(ms, m, false, cashedAt);
        multEl.textContent = fmtX(m);
        multEl.className = 'cr-mult';
        if (mine?.status === 'active') {
          subEl.innerHTML = `W grze: ${fmt(mine.bet)} ŻK → teraz ${fmt(Math.floor(mine.bet * m))} ŻK`;
          subEl.className = 'cr-sub';
          cashLabel(Math.floor(mine.bet * m));
        } else if (cashedAt) {
          subEl.innerHTML = `Wypłacono przy ${fmtX(cashedAt)} · <span class="pos">+${fmt(mine.payout)} ŻK</span>`;
          subEl.className = 'cr-sub ok';
        } else {
          subEl.textContent = st.queued ? 'Twój zakład czeka na następną rundę' : 'Runda trwa – możesz postawić na następną';
          subEl.className = 'cr-sub';
        }
      } else if (ph === 'crashed') {
        const cp = Number(st.round.crashPoint);
        draw(crashTime(cp), cp, true, cashedAt);
        multEl.textContent = fmtX(cp);
        multEl.className = 'cr-mult crashed';
        subEl.innerHTML = `Wybuch przy ${fmtX(cp)} · następna runda za ${secs((st.round.nextAt || 0) - srvNow())} s`;
        subEl.className = 'cr-sub bad';
      }
      const mNow = ph === 'flying' ? crashMult(srvNow() - st.round.flyStart) : ph === 'crashed' ? Number(st.round.crashPoint) : 1;
      setHeat(mNow, ph === 'flying');
      if (GL) GL.frame({ phase: ph, round: st.round.id, mult: mNow, x: head.x, y: head.y, ang: head.ang, count: st.round.flyStart - srvNow() });
    }
    raf = requestAnimationFrame(frame);
    onLeave(() => cancelAnimationFrame(raf));

    // Napis „Wypłać X” zmieniamy tylko gdy zmieni się kwota i bez podmiany elementów –
    // wcześniej przycisk był przebudowywany co klatkę i przeglądarka gubiła kliknięcia.
    let cashShown = null;
    function cashLabel(v) {
      let el = btn.querySelector('.cb-v');
      if (!el) { btn.innerHTML = 'Wypłać <b class="cb-v"></b>&nbsp;ŻK'; el = btn.querySelector('.cb-v'); cashShown = null; }
      if (v !== cashShown) { cashShown = v; el.textContent = fmt(v); }
    }
    function setBtn() {
      const ph = phase();
      const mine = me();
      btn.disabled = link.paused || busy;
      btn.classList.remove('btn-green', 'btn-orange', 'btn-red');
      if (ph === 'betting') {
        if (mine) { btn.innerHTML = 'Wycofaj zakład'; btn.classList.add('btn-red'); btn.dataset.act = 'cancel'; }
        else { btn.innerHTML = `${I.rocket}Graj w tej rundzie`; btn.classList.add('btn-green'); btn.dataset.act = 'bet'; }
      } else if (ph === 'flying' && mine?.status === 'active') {
        btn.classList.add('btn-orange'); btn.dataset.act = 'cashout';
        if (!btn.querySelector('.cb-v')) cashLabel(Math.floor(mine.bet * crashMult(srvNow() - st.round.flyStart)));
      } else if (st?.queued) {
        btn.innerHTML = 'Wycofaj zakład na następną rundę'; btn.classList.add('btn-red'); btn.dataset.act = 'cancel';
      } else {
        btn.innerHTML = `${I.rocket}Graj w następnej rundzie`; btn.classList.add('btn-green'); btn.dataset.act = 'bet';
      }
      autoIn.disabled = $('#cr-bet').disabled = !!mine && ph !== 'crashed' && mine.status === 'active';
    }

    let setFair = null, prevStatus = new Map();
    function apply(r, resumed) {
      if (resumed) { lastPh = null; prevStatus.clear(); }
      st = r;
      (setFair ||= liveExtras(view, 'crash'))(r.fair);
      syncUser(r.user);
      const mine = me();
      // koniec mojej rundy
      if (lastRound === st.round.id && myPrev && myPrev.status === 'active' && mine && mine.status !== 'active') {
        if (mine.status === 'cashed') G.resultPop(stage, { mult: Number(mine.cashout), payout: mine.payout, kind: 'win', bet: mine.bet });
        else if (!gl()) { stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake'); }
      }
      // dymki wypłat nad diabłem: kto wypłacił od poprzedniego odczytu (w tej samej rundzie, w locie)
      if (GL && lastRound === st.round.id && phase() === 'flying') {
        for (const p of st.players) {
          if (p.status === 'cashed' && prevStatus.get(p.username) === 'active') GL.cashTag(`${p.mine ? 'Ty' : p.username} ${fmtX(p.cashout)}`, p.mine);
        }
      }
      prevStatus = new Map(st.players.map((p) => [p.username, p.status]));
      lastRound = st.round.id; myPrev = mine ? { ...mine } : null;
      const key = st.history.join(',');
      if (key !== histKey) {
        // historia przychodzi od najnowszej; pokazujemy od najstarszej, więc najnowszy wynik jest po prawej,
        // starsze przesuwają się w lewo, a najstarsze znikają za lewą krawędzią
        const animate = histKey !== '';
        histKey = key;
        const list = st.history.slice().reverse();
        $('#cr-recent').innerHTML = list.map((c, i) => `<span class="${Number(c) >= 2 ? 'w' : ''}${animate && i === list.length - 1 ? ' new' : ''}">${fmtX(c)}</span>`).join('');
      }
      const crashed = st.round.phase === 'crashed';
      const showPrev = !crashed && phase() === 'betting' && !st.players.length && st.lastResults;
      $('#cr-pl-title').innerHTML = showPrev ? `Poprzednia runda · wybuch przy ${fmtX(st.lastResults.crashPoint)}`
        : crashed ? `Wyniki rundy · wybuch przy ${fmtX(st.round.crashPoint)}` : `Gracze w tej rundzie (${st.players.length})`;
      $('#cr-players').innerHTML = resultsList(showPrev ? st.lastResults.players : st.players, { mult: true, empty: 'Nikt jeszcze nie gra w tej rundzie.' });
      setBtn();
    }

    const link = liveConnection(view, '/live/crash', apply, { lock: setBtn });
    const { now: srvNow, load } = link;
    link.poll(() => phase() === 'flying' ? 350 : 1000, () => busy);
    const btnTimer = setInterval(() => { if (!busy) setBtn(); }, 250);
    onLeave(() => clearInterval(btnTimer));

    async function act(a) {
      if (link.paused || busy || !requireLogin() || !st) return;
      busy = true; setBtn();
      try {
        if (a === 'bet') { await load('/live/crash/bet', { amount: getBet() / 100, auto: autoVal() }); Sound.play('chip'); }
        else if (a === 'cancel') { await load('/live/crash/cancel', {}); toast('Zakład wycofany', 'ok'); }
        else if (a === 'cashout') await load('/live/crash/cashout', {});
      } catch (e) { toast(e.message, 'err'); } finally { busy = false; setBtn(); }
    }
    // Wypłata już w chwili wciśnięcia (liczy się każdy ułamek sekundy). Kliknięcie, które potem przyjdzie
    // z tego samego wciśnięcia, pomijamy – inaczej po wypłacie od razu postawiłoby zakład na następną rundę.
    let skipClickUntil = 0;
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || btn.dataset.act !== 'cashout') return;
      e.preventDefault();
      skipClickUntil = Date.now() + 1500;
      act('cashout');
    });
    btn.onclick = () => {
      if (Date.now() < skipClickUntil) { skipClickUntil = 0; return; }
      act(btn.dataset.act);
    };
  });
})();
