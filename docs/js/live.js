/* Diabełskie Kasyno – gry wieloosobowe: ruletka na żywo, crash, giełda i blackjack przy stole.
   Rundy prowadzi baza według własnego zegara; strona co chwilę pobiera stan stołu. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, amt, esc, $, $$, route, onLeave, setUser, requireLogin, state } = App;
  const G = Games;
  const fmtX = (m) => Number(m).toFixed(2).replace('.', ',') + '×';

  // ── zegar bazy (żeby wszyscy widzieli te same odliczania) ──
  let clockOffset = 0;
  const srvNow = () => Date.now() + clockOffset;
  async function fetchState(path, body) {
    const sent = Date.now();
    const r = await api(path, body);
    if (r && r.now) clockOffset = r.now - Math.round((sent + Date.now()) / 2);
    return r;
  }
  /** Odświeża saldo w nagłówku tylko, gdy się zmieniło. */
  function syncUser(u) {
    if (u && state.user && (u.balance !== state.user.balance || u.wagered !== state.user.wagered || u.approved !== state.user.approved
      || JSON.stringify(u.tokens || {}) !== JSON.stringify(state.user.tokens || {}))) setUser(u);
  }
  /** Powtarzane pobieranie stanu; kończy się po opuszczeniu strony. */
  function poller(fn, interval, onError) {
    let stopped = false, timer = 0, fails = 0;
    const run = async () => {
      if (stopped) return;
      if (!document.hidden) {
        try { await fn(); fails = 0; } catch (e) { fails++; if (onError && fails >= 2) onError(e); }
      }
      if (!stopped) timer = setTimeout(run, typeof interval === 'function' ? interval() : interval);
    };
    run();
    onLeave(() => { stopped = true; clearTimeout(timer); });
    return () => { clearTimeout(timer); run(); };       // natychmiastowe odświeżenie
  }
  const secs = (ms) => Math.max(0, Math.ceil(ms / 1000));
  /** Komunikat w polu statusu, gdy gra nie może połączyć się z bazą. */
  const connError = (el) => (e) => {
    if (!el) return;
    el.innerHTML = `<b class="neg">Brak połączenia z grą.</b> ${esc(e.message)}`;
  };
  const liveBadge = '<span class="live-badge"><i></i>NA ŻYWO</span>';

  function resultsList(players, opts = {}) {
    if (!players || !players.length) return `<div class="empty" style="padding:14px">${opts.empty || 'Nikt nie grał w tej rundzie.'}</div>`;
    return `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th class="num">Stawka</th>${opts.mult ? '<th class="num">Wypłata</th>' : ''}<th class="num">Wygrana</th></tr></thead><tbody>
      ${players.map((p) => `<tr class="${p.mine ? 'me' : ''}"><td><b>${esc(p.username)}</b>${p.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
        <td class="num">${fmt(p.bet)}</td>
        ${opts.mult ? `<td class="num">${p.status === 'cashed' ? fmtX(p.cashout) : p.status === 'lost' ? `<span class="neg">${opts.lost || 'wybuch'}</span>` : '<span class="dim">w grze…</span>'}</td>` : ''}
        <td class="num ${p.payout > 0 ? 'pos' : 'dim'}">${p.payout > 0 ? '+' + fmt(p.payout) : '–'}</td></tr>`).join('')}
      </tbody></table>`;
  }

  // ═════════════════════════ RULETKA NA ŻYWO ═════════════════════════
  const betKey = (b) => (b.type === 'straight' ? `straight:${b.value}`
    : G.INSIDE.has(b.type) ? `${b.type}:${[...b.numbers].sort((x, y) => x - y).join('-')}` : `${b.type}:${b.value ?? ''}`);
  const keyToBet = (k, cents) => {
    const [type, val] = k.split(':');
    if (G.INSIDE.has(type)) return { type, numbers: val.split('-').map(Number), amount: cents / 100 };
    return { type, value: val === '' ? null : +val, amount: cents / 100 };
  };

  /** Czat stołu i hash rundy w panelu bocznym gry na żywo. Zwraca funkcję aktualizującą hash. */
  function liveExtras(view, room) {
    const side = $('.game-side', view);
    const fairEl = document.createElement('div');
    fairEl.className = 'fair-mini';
    side.appendChild(fairEl);
    const host = document.createElement('div');
    side.appendChild(host);
    if (typeof Social !== 'undefined') onLeave(Social.chat(host, room));
    let last = '';
    return (f) => {
      const key = JSON.stringify(f || null);
      if (!f || key === last) return;
      last = key;
      const p = f.prev;
      const link = p && p.seed ? `#/fair?${new URLSearchParams({ game: room, seed: p.seed, client: room, nonce: p.round, hash: p.hash })}` : '';
      fairEl.innerHTML = `${I.shield}<div>${f.hash ? `Hash rundy ${f.round}: <code class="mono">${f.hash.slice(0, 18)}…</code>` : 'Hash rundy pojawi się przy pierwszym zakładzie'}
        ${link ? `<br><span class="dim">Poprzednia runda: ziarno ujawnione –</span> <a href="${link}">sprawdź</a>` : ''}</div>`;
    };
  }

  route('live_roulette', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="live-status" id="lr-status"><div class="ls-text">Łączenie…</div><div class="ls-bar"><i id="lr-bar"></i></div></div>
          <div class="field" style="margin:0"><label>Wartość żetonu</label>
            <div class="chips" id="chips">${G.CHIPS.map((c) => `<button class="chip-btn" data-v="${c.v}" style="--chip-c:${c.c}">${G.shortAmt(c.v)}</button>`).join('')}</div>
          </div>
          <div class="stat-pill"><span class="muted">Moje zakłady w rundzie</span><span id="lr-mine">${amt(0)}</span></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button class="btn btn-sm" id="lr-double">2× moje zakłady</button>
            <button class="btn btn-sm" id="lr-clear">Wycofaj moje</button>
          </div>
          <div class="live-results"><div class="label" id="lr-res-title">Wyniki</div><div id="lr-results"></div></div>
          <p class="dim" style="font-size:13px;margin:0">Wszyscy gracze obstawiają ten sam spin. Runda trwa 35 s: 22 s na zakłady, potem kręcenie i wyniki. Twoje żetony mają złotą obwódkę, żetony innych są szare.</p>
        </div>
        <div class="game-stage" id="lr-stage">
          <div class="recent-results"></div>
          <div class="roulette-stage">
            <div class="wheel-wrap" id="wheel-wrap"><canvas id="wheel"></canvas><div class="hub-num" id="hub-num">–</div></div>
            <div class="wheel-side">
              ${liveBadge}
              <div class="label">Ostatnie numery</div>
              <div class="last-nums" id="r-last"><span class="muted">Brak</span></div>
              <div class="muted" style="font-size:13px" id="lr-players"></div>
            </div>
          </div>
          <div class="board-scroll"><div class="board" id="board">${G.boardHtml()}</div></div>
          <p class="board-hint dim"><span class="hint-mouse">Lewy przycisk – postaw żeton · <b>prawy przycisk – zdejmij ostatni żeton z pola</b></span><span class="hint-touch">Stuknij – postaw żeton · <b>przytrzymaj palec – zdejmij ostatni żeton z pola</b></span></p>
          <div class="chip-legend"><span><i class="lg mine"></i>Twoje żetony</span><span><i class="lg other"></i>Żetony innych graczy</span></div>
        </div>
      </div>
      ${G.gameFooter('Ruletka na żywo', 'live_roulette', ' (łącznie w rundzie)')}`;

    const wheel = G.createWheel($('#wheel'), $('#wheel-wrap'));
    let alive = true;
    onLeave(() => { alive = false; wheel.destroy(); });
    const board = $('#board'), hub = $('#hub-num'), stage = $('#lr-stage');
    let st = null, spunRound = null, landedRound = null, poppedRound = null, histKey = '';
    const pending = new Map();
    const chipStack = new Map();          // pole → kolejne żetony położone w tej rundzie (do zdejmowania prawym przyciskiem)
    let sendTimer = 0, sending = false;

    let chip = G.store.get('chip', 100);
    if (!G.CHIPS.some((c) => c.v === chip)) chip = 100;
    const drawChipBtns = () => $$('#chips .chip-btn').forEach((b) => b.classList.toggle('active', +b.dataset.v === chip));
    $$('#chips .chip-btn').forEach((b) => (b.onclick = () => { chip = +b.dataset.v; G.store.set('chip', chip); drawChipBtns(); }));
    drawChipBtns();

    const mineConfirmed = () => (st?.bets || []).filter((b) => b.mine).reduce((a, b) => a + b.amount, 0);
    const pendingSum = () => [...pending.values()].reduce((a, b) => a + b, 0);
    const bettingLeft = () => (st && st.phase === 'betting' ? st.roundStart + st.betMs - srvNow() : 0);

    function drawBoard() {
      const agg = new Map();               // klucz → { mine, others, names[] }
      for (const b of st?.bets || []) {
        const k = betKey(b);
        const a = agg.get(k) || { mine: 0, others: 0, names: [] };
        if (b.mine) a.mine += b.amount; else { a.others += b.amount; a.names.push(`${b.username}: ${fmt(b.amount)}`); }
        agg.set(k, a);
      }
      for (const [k, v] of pending) {
        const a = agg.get(k) || { mine: 0, others: 0, names: [] };
        a.pend = (a.pend || 0) + v;
        agg.set(k, a);
      }
      $$('[data-k]', board).forEach((el) => {
        const a = agg.get(el.dataset.k);
        let html = '';
        if (a) {
          if (a.others) html += `<span class="chip-on other ${a.mine || a.pend ? 'under' : ''}" title="${esc(a.names.join('\n'))}">${G.shortAmt(a.others)}</span>`;
          const mine = a.mine + (a.pend || 0);
          if (mine) html += `<span class="chip-on mine ${a.mine ? '' : 'pending'}" style="--chip-c:${G.chipColor(mine)}">${G.shortAmt(mine)}</span>`;
        }
        // Przerysowujemy żetony tylko wtedy, gdy na polu coś się zmieniło – inaczej migałyby co sekundę.
        if ((el.dataset.chips || '') === html) return;
        const fresh = !el.dataset.chips;
        el.dataset.chips = html;
        $$('.chip-on', el).forEach((c) => c.remove());
        if (!html) return;
        el.insertAdjacentHTML('beforeend', html);
        // animacja „wskoczenia” tylko dla nowego żetonu, nie przy zmianie kwoty czy podglądzie
        if (!fresh) $$('.chip-on', el).forEach((c) => c.classList.add('still'));
      });
      $('#lr-mine').innerHTML = amt(mineConfirmed() + pendingSum());
    }

    function drawStatus() {
      if (!st) return;
      const now = srvNow();
      let text, pct;
      if (st.phase === 'betting') {
        const left = bettingLeft();
        text = `<b>Obstawiaj!</b> Zakłady zamkną się za <b>${secs(left)} s</b>`;
        pct = Math.max(0, Math.min(100, (left / st.betMs) * 100));
      } else if (st.phase === 'spinning') {
        text = '<b>Kręcimy…</b> zakłady zamknięte';
        pct = Math.max(0, Math.min(100, ((st.roundStart + st.betMs + st.spinMs - now) / st.spinMs) * 100));
      } else {
        const left = st.roundStart + st.cycleMs - now;
        text = `Wypadło <b>${st.number}</b> · następna runda za <b>${secs(left)} s</b>`;
        pct = Math.max(0, Math.min(100, (left / (st.cycleMs - st.betMs - st.spinMs)) * 100));
      }
      $('#lr-status .ls-text').innerHTML = text;
      $('#lr-bar').style.width = pct + '%';
      $('#lr-status').className = `live-status ${st.phase}`;
    }
    const statusTimer = setInterval(drawStatus, 200);
    onLeave(() => clearInterval(statusTimer));

    function drawResults() {
      const res = st.phase === 'results' && st.results ? st.results : st.lastResults;
      $('#lr-res-title').innerHTML = res ? (res === st.results ? `Wyniki rundy · wypadło ${App.numChip(res.number)}` : `Poprzednia runda · wypadło ${App.numChip(res.number)}`) : 'Wyniki';
      $('#lr-results').innerHTML = res ? resultsList(res.players) : '<div class="empty" style="padding:14px">Wyniki pojawią się po pierwszej rundzie.</div>';
      const key = (st.history || []).join(',');
      if (key !== histKey) {
        histKey = key;
        $('#r-last').innerHTML = st.history.length ? st.history.map(App.numChip).join('') : '<span class="muted">Brak</span>';
      }
      $('#lr-players').textContent = st.players ? `Graczy w tej rundzie: ${st.players}` : 'W tej rundzie nikt jeszcze nie obstawił.';
    }

    function landed() {
      if (!alive || !st) return;
      landedRound = st.roundId;
      hub.classList.remove('spinning');
      hub.textContent = st.number;
      hub.style.color = App.colorOf(st.number) === 'red' ? '#ff5a78' : st.number === 0 ? '#2fd08a' : '#fff';
      $$('.rc.win', board).forEach((c) => c.classList.remove('win'));
      $(`.rc[data-k="straight:${st.number}"]`, board)?.classList.add('win');
      G.pushRecent(stage, String(st.number), false);
    }

    let setFair = null;
    function apply(r) {
      const prevRound = st?.roundId;
      st = r;
      (setFair ||= liveExtras(view, 'live_roulette'))(r.fair);
      syncUser(r.user);
      if (prevRound !== undefined && prevRound !== st.roundId) { $$('.rc.win', board).forEach((c) => c.classList.remove('win')); chipStack.clear(); }
      drawBoard(); drawStatus(); drawResults();
      // kulka: rzut, gdy zamkną się zakłady; ląduje na koniec fazy kręcenia
      if (st.phase !== 'betting' && st.number !== null && spunRound !== st.roundId) {
        spunRound = st.roundId;
        const remaining = st.roundStart + st.betMs + st.spinMs - 300 - srvNow();
        hub.textContent = ''; hub.classList.add('spinning');
        if (remaining > 1500) wheel.spin(st.number, remaining).then(landed);
        else { wheel.setRest(st.number); landed(); }
      }
      // własny wynik
      if (st.phase === 'results' && st.results && poppedRound !== st.roundId && landedRound === st.roundId) {
        poppedRound = st.roundId;
        const me = st.results.players.find((p) => p.mine);
        if (me) G.resultPop(stage, { mult: me.payout / me.bet, payout: me.payout, kind: me.payout > me.bet ? 'win' : me.payout > 0 ? 'push' : 'lose' });
      }
    }

    const refresh = poller(async () => { if (!sending) apply(await fetchState('/live/roulette')); }, 1000, connError($('#lr-status .ls-text')));
    G.buildHotspots(board);
    const ro = new ResizeObserver(() => {
      G.buildHotspots(board);                                   // strefy narysowane od nowa – żetony też
      $$('[data-k]', board).forEach((el) => { el.dataset.chips = ''; });
      if (st) drawBoard();
    });
    ro.observe(board);
    onLeave(() => ro.disconnect());

    async function flush() {
      sendTimer = 0;
      if (!pending.size || sending) return;
      const bets = [...pending].map(([k, v]) => keyToBet(k, v));
      pending.clear();
      sending = true;
      try { apply(await fetchState('/live/roulette/bet', { bets })); } catch (e) { toast(e.message, 'err'); drawBoard(); }
      finally { sending = false; if (pending.size) flush(); }
    }

    function room() {
      const { maxBet } = G.limitsFor('live_roulette');
      const byLimit = Math.round(maxBet * 100) - mineConfirmed() - pendingSum();
      const byBalance = (state.user?.balance ?? 0) - pendingSum();
      return Math.min(byLimit, byBalance);
    }

    board.addEventListener('click', (e) => {
      const el = e.target.closest('[data-k]');
      if (!el || !st) return;
      if (!requireLogin()) return;
      if (st.phase !== 'betting' || bettingLeft() < 800) return toast('Zakłady zamknięte – poczekaj na następną rundę', 'err');
      let a = chip;
      const r = room();
      if (r <= 0) return toast('Nie masz więcej żetonów albo osiągnięto limit stawki w rundzie', 'err');
      a = Math.min(a, r);
      pending.set(el.dataset.k, (pending.get(el.dataset.k) || 0) + a);
      if (!chipStack.has(el.dataset.k)) chipStack.set(el.dataset.k, []);
      chipStack.get(el.dataset.k).push(a);
      Sound.play('chip');
      drawBoard();
      clearTimeout(sendTimer);
      sendTimer = setTimeout(flush, 350);
    });
    // prawy przycisk albo przytrzymanie palcem: zdejmuje ostatni żeton z pola (niewysłany – od razu, wysłany – przez serwer)
    G.longPress(board);
    let removing = false;
    board.addEventListener('contextmenu', async (e) => {
      const el = e.target.closest('[data-k]');
      if (!el) return;
      e.preventDefault();
      if (!st || removing || !requireLogin()) return;
      if (st.phase !== 'betting' || bettingLeft() < 800) return toast('Zakłady zamknięte – nie można zdjąć żetonu', 'err');
      const k = el.dataset.k, stack = chipStack.get(k) || [];
      const p = pending.get(k) || 0;
      if (p > 0) {
        const a = Math.min(stack.length ? stack.pop() : chip, p);
        if (p - a > 0) pending.set(k, p - a); else pending.delete(k);
        Sound.play('chip');
        drawBoard();
        return;
      }
      const mineOn = (st.bets || []).filter((b) => b.mine && betKey(b) === k).reduce((s, b) => s + b.amount, 0);
      if (!mineOn) return;
      const a = Math.min(stack.length ? stack.pop() : chip, mineOn);
      removing = true;
      try { apply(await fetchState('/live/roulette/remove', { bet: keyToBet(k, a) })); Sound.play('chip'); }
      catch (err) { toast(err.message, 'err'); stack.push(a); }
      finally { removing = false; }
    });
    const clearHl = () => $$('.rc.hl', board).forEach((c) => c.classList.remove('hl'));
    board.addEventListener('mouseover', (e) => {
      clearHl();
      const el = e.target.closest('.hs, .rc.outside');
      if (!el) return;
      $$('.rc:not(.outside)', board).forEach((c) => { if (G.covers(el.dataset.k, +c.dataset.k.split(':')[1])) c.classList.add('hl'); });
    });
    board.addEventListener('mouseleave', clearHl);

    $('#lr-clear').onclick = async () => {
      if (!requireLogin() || !st) return;
      pending.clear();
      if (!mineConfirmed()) { drawBoard(); return; }
      try { apply(await fetchState('/live/roulette/clear', {})); toast('Wycofano Twoje zakłady', 'ok'); } catch (e) { toast(e.message, 'err'); }
    };
    $('#lr-double').onclick = () => {
      if (!requireLogin() || !st) return;
      if (st.phase !== 'betting' || bettingLeft() < 800) return toast('Zakłady zamknięte – poczekaj na następną rundę', 'err');
      const mine = new Map();
      for (const b of st.bets.filter((x) => x.mine)) mine.set(betKey(b), (mine.get(betKey(b)) || 0) + b.amount);
      for (const [k, v] of pending) mine.set(k, (mine.get(k) || 0) + v);
      const total = [...mine.values()].reduce((a, b) => a + b, 0);
      if (!total) return toast('Najpierw postaw żetony na stole', 'err');
      if (total > room()) return toast('Podwojenie przekroczyłoby Twoje saldo albo limit stawki', 'err');
      for (const [k, v] of mine) pending.set(k, (pending.get(k) || 0) + v);
      drawBoard();
      flush();
    };
    void refresh;
  });

  // ═════════════════════════ CRASH (na żywo) ═════════════════════════
  const crashMult = (ms) => Math.floor(100 * Math.exp(0.00006 * Math.max(0, ms))) / 100;
  const crashTime = (m) => Math.log(m) / 0.00006;
  function niceStep(x) {
    const p = Math.pow(10, Math.floor(Math.log10(x)));
    const n = x / p;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
  }

  route('crash', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${G.betField('cr-bet', G.store.get('bet.crash', 1))}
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
    const canvas = $('#cr-canvas'), ctx = canvas.getContext('2d'), stage = $('#cr-stage');
    let st = null, busy = false, raf = 0, histKey = '', lastRound = null, myPrev = null;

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

    function draw(ms, m, exploded, cashedAt) {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const padL = 56, padR = 24, padT = 24, padB = 34;
      const xMax = Math.max(8000, ms * 1.15);
      const yMax = Math.max(2, m * 1.25, (cashedAt ?? 1) * 1.1);
      const X = (t) => padL + (t / xMax) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - 1) / (yMax - 1)) * (h - padT - padB);
      ctx.font = '600 12px Rubik, Arial, sans-serif';
      ctx.fillStyle = '#7f8ea3'; ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1;
      const ys = niceStep((yMax - 1) / 4);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = 1; v <= yMax + 1e-9; v += ys) { ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke(); ctx.fillText(fmtX(v), padL - 8, Y(v)); }
      const xs = niceStep(xMax / 1000 / 5) * 1000;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let t = 0; t <= xMax; t += xs) ctx.fillText(`${Math.round(t / 1000)}s`, X(t), h - padB + 10);
      if (cashedAt) {
        ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(0,231,1,.7)';
        ctx.beginPath(); ctx.moveTo(padL, Y(cashedAt)); ctx.lineTo(w - padR, Y(cashedAt)); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#00e701'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`Twoja wypłata ${fmtX(cashedAt)}`, padL + 8, Y(cashedAt) - 4);
      }
      if (ms <= 0) return;
      const N = 80;
      ctx.beginPath();
      for (let i = 0; i <= N; i++) { const t = (ms * i) / N; const v = Math.exp(0.00006 * t); if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v)); }
      const hx = X(ms), hy = Y(Math.exp(0.00006 * ms));
      ctx.strokeStyle = exploded ? '#ed4163' : '#f6c544'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
      ctx.lineTo(hx, Y(1)); ctx.lineTo(X(0), Y(1)); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, exploded ? 'rgba(237,65,99,.35)' : 'rgba(246,197,68,.35)'); g.addColorStop(1, 'rgba(246,197,68,0)');
      ctx.fillStyle = g; ctx.fill();
      ctx.font = '30px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(exploded ? '💥' : '😈', hx, hy);
    }

    let lastPh = null, lastCount = null;
    function frame() {
      raf = requestAnimationFrame(frame);
      if (!st) return;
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
      btn.disabled = busy;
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

    let setFair = null;
    function apply(r) {
      st = r;
      (setFair ||= liveExtras(view, 'crash'))(r.fair);
      syncUser(r.user);
      const mine = me();
      // koniec mojej rundy
      if (lastRound === st.round.id && myPrev && myPrev.status === 'active' && mine && mine.status !== 'active') {
        if (mine.status === 'cashed') G.resultPop(stage, { mult: Number(mine.cashout), payout: mine.payout, kind: 'win' });
        else { stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake'); }
      }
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

    // numerujemy zapytania: odpowiedź starsza niż już pokazana (np. odświeżenie wysłane przed wypłatą) jest pomijana
    let reqNo = 0, appliedNo = 0;
    const load = async (path, body) => { const n = ++reqNo; const r = await fetchState(path, body); if (n > appliedNo) { appliedNo = n; apply(r); } };
    poller(async () => { if (!busy) await load('/live/crash'); }, () => (phase() === 'flying' ? 350 : 1000), (e) => {
      multEl.textContent = '—'; multEl.className = 'cr-mult wait';
      subEl.innerHTML = `<b>Brak połączenia z grą.</b> ${esc(e.message)}`; subEl.className = 'cr-sub bad';
    });
    const btnTimer = setInterval(() => { if (!busy) setBtn(); }, 250);
    onLeave(() => clearInterval(btnTimer));

    async function act(a) {
      if (busy || !requireLogin() || !st) return;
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

  // ═════════════════════════ DIABELSKA GIEŁDA ═════════════════════════
  // Rundy jak w Crashu: 10 s zakupów po kursie startowym 100, potem kurs skacze w górę i w dół,
  // aż w losowej chwili (najpóźniej po 3 min) przychodzi krach. W trakcie można dokupić albo sprzedać.
  // Przyszłych kursów strona nie zna – baza wysyła notowania tylko do bieżącego ticku.
  route('stock', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div id="sx-pos-card" class="sx-card" hidden></div>
          ${G.betField('sx-bet', G.store.get('bet.stock', 1))}
          <div class="sx-auto">
            <div class="label">Auto-sprzedaż <span class="dim">(puste = wyłączona)</span></div>
            <div class="sx-auto-row">
              <div class="input-wrap"><span class="prefix pos" style="font-weight:800">▲</span><input class="input" id="sx-tp" type="number" inputmode="decimal" min="1" max="100000" step="1" placeholder="zysk" value="${esc(G.store.get('stock.tp', ''))}"><span class="suffix muted" style="font-weight:700">%</span></div>
              <div class="input-wrap"><span class="prefix neg" style="font-weight:800">▼</span><input class="input" id="sx-sl" type="number" inputmode="decimal" min="1" max="99" step="1" placeholder="strata" value="${esc(G.store.get('stock.sl', ''))}"><span class="suffix muted" style="font-weight:700">%</span></div>
            </div>
            <button class="btn btn-ghost btn-sm btn-block" id="sx-auto-save" style="display:none">Zmień auto-sprzedaż</button>
          </div>
          <button class="btn btn-orange btn-lg btn-block" id="sx-sell" style="display:none"></button>
          <div class="sx-btns">
            <button class="btn btn-green btn-lg btn-block" id="sx-buy" disabled>${I.chart}Kup akcje</button>
            <button class="btn btn-lg" id="sx-half" style="display:none">Sprzedaj połowę</button>
          </div>
          <p class="dim" style="font-size:13px;margin:0">Każda runda zaczyna się od kursu <b>100</b> – przez 10 s przed startem kupujesz akcje po tej cenie.
            Potem kurs co 0,4 s skacze w górę i w dół – po równo, bez trendu – a w losowej chwili, przy dowolnym kursie, przychodzi <b>krach</b> (najpóźniej po 3 minutach). Niesprzedane akcje przepadają i startuje następna runda.
            Im dłużej trzymasz akcje, tym większe ryzyko, że krach Cię złapie. W trakcie rundy możesz w każdej chwili <b>dokupić</b> akcji po aktualnym kursie albo <b>sprzedać</b> wszystkie lub połowę (prowizja 1% przy sprzedaży).</p>
        </div>
        <div class="game-stage" id="sx-stage">
          <div class="recent-results" id="sx-recent" title="Kurs w chwili ostatnich krachów"></div>
          <div class="crash-stage stock-stage">
            <canvas id="sx-canvas"></canvas>
            <div class="st-head">
              <div class="st-ticker"><b>DIAB</b><span>Diabeł S.A.</span><span class="st-chg" id="sx-chg"></span></div>
              <div class="cr-mult" id="sx-price">–</div>
              <div class="cr-sub" id="sx-sub">Łączenie…</div>
            </div>
            <div class="sx-center" id="sx-center" hidden></div>
            <div class="cr-live">${liveBadge}</div>
          </div>
          <div class="live-results crash-players"><div class="label" id="sx-pl-title">Inwestorzy w tej rundzie</div><div id="sx-players"></div></div>
        </div>
      </div>
      ${G.gameFooter('Diabelska Giełda', 'stock')}`;

    const getBet = G.wireBet(view, 'sx-bet', 'stock');
    const buyBtn = $('#sx-buy'), sellBtn = $('#sx-sell'), halfBtn = $('#sx-half');
    const priceEl = $('#sx-price'), subEl = $('#sx-sub'), chgEl = $('#sx-chg'), centerEl = $('#sx-center');
    const tpIn = $('#sx-tp'), slIn = $('#sx-sl'), autoSave = $('#sx-auto-save'), posCard = $('#sx-pos-card');
    const canvas = $('#sx-canvas'), ctx = canvas.getContext('2d'), stage = $('#sx-stage');
    let st = null, ticks = [], round = null, busy = false, raf = 0, shown = 0, histKey = '';
    let crashView = null;          // { ticks, price, at } – ostatnia runda do pokazania krachu
    let myCost = null;             // ile miałem w akcjach w poprzednim stanie (do komunikatu o krachu)

    const pctVal = (el, max) => {
      const v = parseFloat(String(el.value).replace(',', '.'));
      return v >= 1 ? Math.min(max, Math.round(v * 100) / 100) : null;
    };
    tpIn.oninput = () => { G.store.set('stock.tp', tpIn.value); setBtns(); };
    slIn.oninput = () => { G.store.set('stock.sl', slIn.value); setBtns(); };
    const fmtP = (v) => Number(v).toFixed(2).replace('.', ',');
    const pct = (v, d = 2) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d).replace('.', ',')}%`;
    const me = () => st?.positions.find((p) => p.mine);
    const betting = () => st && srvNow() < st.startAt;
    const cur = () => (ticks.length ? ticks[ticks.length - 1][1] : 100);
    const secs = (ms) => Math.max(0, Math.ceil(ms / 1000));

    /** Dokleja nowe notowania; nowa runda = wykres od zera (stara zostaje do pokazania krachu). */
    function merge(r) {
      if (round !== null && r.round !== round) {
        if (r.prev && r.prev.round === round) crashView = { ticks, price: r.prev.crash, at: r.prev.at, lost: 0 };
        ticks = []; shown = 0;
      }
      round = r.round;
      const last = ticks.length ? ticks[ticks.length - 1][0] : 0;
      for (const t of r.ticks) if (t[0] > last) ticks.push(t);
    }

    function draw() {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const now = srvNow();
      // przez 4,5 s po krachu pokazujemy zakończoną rundę
      const showCrash = crashView && now - crashView.at < 4500 && crashView.ticks.length > 0;
      const T = showCrash ? crashView.ticks : ticks;
      const t0 = showCrash ? T[0][0] : st?.startAt ?? now;
      const tEnd = showCrash ? crashView.at : Math.max(now, t0);
      const mine = showCrash ? null : me();
      let lo = 100, hi = 100;
      for (const [, v] of T) { if (v < lo) lo = v; if (v > hi) hi = v; }
      if (mine) { lo = Math.min(lo, mine.buy); hi = Math.max(hi, mine.buy); }
      if (showCrash) lo = 0;
      const span = Math.max(hi * 0.06, hi - lo);
      hi += span * 0.2; lo = Math.max(0, lo - span * 0.12);
      const head = $('.st-head', view);
      const padL = w < 500 ? 44 : 58, padR = w < 500 ? 66 : 78, padB = 34;
      const padT = Math.min(h * 0.45, head ? head.offsetTop + head.offsetHeight + 14 : 140);
      const dur = Math.max(30000, (tEnd - t0) * 1.12);
      const X = (t) => padL + ((t - t0) / dur) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - lo) / (hi - lo)) * (h - padT - padB);
      ctx.font = '600 12px Rubik, Arial, sans-serif'; ctx.lineWidth = 1;
      const ys = niceStep((hi - lo) / 4);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = Math.ceil(lo / ys) * ys; v <= hi + 1e-9; v += ys) {
        ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke();
        ctx.fillStyle = '#7f8ea3'; ctx.fillText(v.toFixed(ys < 1 ? 1 : 0).replace('.', ','), padL - 8, Y(v));
      }
      const xs = niceStep(dur / 1000 / 5);
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let s = 0; s * 1000 <= dur; s += xs) ctx.fillText(s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`, X(t0 + s * 1000), h - padB + 10);
      // kurs startowy 100
      ctx.setLineDash([3, 5]); ctx.strokeStyle = 'rgba(255,255,255,.22)';
      ctx.beginPath(); ctx.moveTo(padL, Y(100)); ctx.lineTo(w - padR, Y(100)); ctx.stroke(); ctx.setLineDash([]);
      if (!T.length) return;
      const last = T[T.length - 1][1];
      const up = mine ? mine.value >= mine.cost : last >= 100;
      const col = showCrash ? '#ff3b55' : up ? '#3dff8a' : '#ff5a78';
      ctx.save();
      ctx.beginPath(); ctx.rect(padL, 0, w - padL - padR, h); ctx.clip();
      ctx.beginPath();
      T.forEach(([t, v], i) => { if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v)); });
      ctx.lineTo(X(tEnd), Y(last));
      if (showCrash) ctx.lineTo(X(tEnd) + 4, Y(0));
      ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      ctx.lineTo(X(tEnd), h - padB); ctx.lineTo(X(T[0][0]), h - padB); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, showCrash ? 'rgba(255,59,85,.2)' : up ? 'rgba(61,255,138,.22)' : 'rgba(255,90,120,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fill();
      ctx.restore();
      if (mine) {
        const by = Y(mine.buy);
        ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(255,213,74,.75)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(padL, by); ctx.lineTo(w - padR, by); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#ffd54a'; ctx.font = '700 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`${mine.buys > 1 ? 'Średni kurs zakupu' : 'Twój zakup'} ${fmtP(mine.buy)}`, padL + 6, by - 4);
      }
      if (showCrash) return;
      const hx = X(tEnd), hy = Y(last);
      ctx.shadowColor = col; ctx.shadowBlur = 14; ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(hx, hy, 5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillRect(w - padR + 4, hy - 11, padR - 8, 22);
      ctx.fillStyle = '#04140a'; ctx.font = '800 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(fmtP(last), w - padR / 2 + 2, hy + 1);
    }

    let lastTickT = 0, lastCount = null, wasBetting = null, centerHtml = '';
    const setCenter = (html) => { if (html !== centerHtml) { centerHtml = html; centerEl.innerHTML = html; } centerEl.hidden = !html; };
    function frame() {
      raf = requestAnimationFrame(frame);
      if (!st) return;
      draw();
      const now = srvNow();
      const crashing = crashView && now - crashView.at < 4500;
      const bet = betting();
      if (wasBetting === true && !bet) Sound.play('launch');
      wasBetting = bet;
      if (crashing) {
        priceEl.textContent = fmtP(crashView.price); priceEl.className = 'cr-mult crashed';
        chgEl.textContent = '';
        setCenter(`<div class="sx-boom">KRACH!</div><div class="dim">przy kursie ${fmtP(crashView.price)}</div>${crashView.lost ? `<div class="sx-lost">Twoje akcje za ${fmt(crashView.lost)} ŻK przepadły</div>` : ''}`);
        return;
      }
      if (bet) {
        const left = st.startAt - now, c = secs(left);
        if (c !== lastCount && c <= 3 && c > 0) Sound.play('countdown');
        lastCount = c;
        priceEl.textContent = '100,00'; priceEl.className = 'cr-mult wait'; chgEl.textContent = '';
        setCenter(`<div class="sx-count">Start za <b>${c} s</b></div><div class="dim">Kupuj teraz po kursie startowym 100,00</div><div class="sx-bar"><i></i></div>`);
        const bar = centerEl.querySelector('.sx-bar i');
        if (bar) bar.style.width = Math.max(0, Math.min(100, (left / 10000) * 100)) + '%';
        return;
      }
      setCenter('');
      const c = cur();
      shown = shown ? shown + (c - shown) * 0.35 : c;
      if (Math.abs(c - shown) < 0.005) shown = c;
      priceEl.textContent = fmtP(shown);
      const n = ticks.length;
      if (n >= 2 && ticks[n - 1][0] !== lastTickT) {
        lastTickT = ticks[n - 1][0];
        const d = (ticks[n - 1][1] / ticks[n - 2][1] - 1) * 100;
        priceEl.className = `cr-mult ${d >= 0 ? 'up' : 'down'}`;
        chgEl.textContent = `${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(2).replace('.', ',')}%`;
        chgEl.className = `st-chg ${d >= 0 ? 'up' : 'down'}`;
      }
    }
    raf = requestAnimationFrame(frame);
    onLeave(() => cancelAnimationFrame(raf));

    // Napisy na przyciskach zmieniamy bez podmiany elementów (inaczej przeglądarka gubi kliknięcia).
    const label = (b, key, html) => { if (b.dataset.k !== key) { b.dataset.k = key; b.innerHTML = html; } };
    const setTxt = (b, sel, v) => { const el = b.querySelector(sel); if (el && el.textContent !== v) el.textContent = v; };
    function setBtns() {
      const mine = me(), bet = betting();
      const p = bet ? 100 : cur();
      buyBtn.disabled = busy || !st;
      label(buyBtn, mine ? 'more' : 'buy', `${I.chart}${mine ? 'Dokup' : 'Kup akcje'} po <b class="v"></b>`);
      setTxt(buyBtn, '.v', fmtP(p));
      sellBtn.style.display = mine ? '' : 'none';
      sellBtn.disabled = busy;
      halfBtn.style.display = !mine || bet ? 'none' : '';
      halfBtn.disabled = busy;
      if (mine) {
        if (bet) { label(sellBtn, 'undo', 'Wycofaj zakup (zwrot <b class="v"></b>&nbsp;ŻK)'); setTxt(sellBtn, '.v', fmt(mine.cost)); }
        else { label(sellBtn, 'sell', 'Sprzedaj wszystko za <b class="v"></b>&nbsp;ŻK'); setTxt(sellBtn, '.v', fmt(mine.value)); }
      }
      const changed = mine && (pctVal(tpIn, 100000) !== (mine.tp == null ? null : Number(mine.tp)) || pctVal(slIn, 99) !== (mine.sl == null ? null : Number(mine.sl)));
      autoSave.style.display = changed ? '' : 'none';
      autoSave.disabled = busy;
    }

    function renderPos() {
      const mine = me(), bet = betting();
      posCard.hidden = !mine;
      if (bet) {
        const ps = st.positions.length;
        subEl.innerHTML = mine ? `Masz akcje za <b>${fmt(mine.cost)} ŻK</b> – start za ${secs(st.startAt - srvNow())} s` : `Runda #${st.round} · ${ps ? `${ps} ${ps === 1 ? 'inwestor kupił' : 'inwestorów kupiło'} akcje` : 'kup akcje po 100,00'}`;
        subEl.className = 'cr-sub';
      } else if (!mine) {
        const t = Math.max(0, (srvNow() - st.startAt) / 1000);
        subEl.innerHTML = `Runda #${st.round} · ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')} · od startu <b class="${cur() >= 100 ? 'pos' : 'neg'}">${pct(cur() - 100)}</b>`;
        subEl.className = 'cr-sub';
      }
      if (!mine) return;
      const d = mine.value - mine.cost, p = (mine.value / mine.cost - 1) * 100, cls = d >= 0 ? 'pos' : 'neg';
      if (!bet) { subEl.innerHTML = `Twoje akcje: ${fmt(mine.cost)} ŻK → <b class="${cls}">${fmt(mine.value)} ŻK</b> (${pct(p)})`; subEl.className = 'cr-sub'; }
      const n0 = (v) => String(Number(v)).replace('.', ',');
      const auto = [mine.tp != null ? `+${n0(mine.tp)}%` : '', mine.sl != null ? `−${n0(mine.sl)}%` : ''].filter(Boolean).join(' / ');
      posCard.innerHTML = `<div class="sx-card-top"><span class="label">Twoje akcje</span><span class="dim">${mine.buys > 1 ? `${mine.buys} zakupy` : bet ? 'przed startem' : ''}</span></div>
        <div class="sx-val ${bet ? '' : cls}">${fmt(mine.value)} ŻK</div>
        <div class="sx-pl ${bet ? 'dim' : cls}">${bet ? 'kurs ruszy po starcie rundy' : `${d >= 0 ? '+' : '−'}${fmt(Math.abs(d))} ŻK · ${pct(p)}`}</div>
        <div class="sx-rows"><span>Wkład</span><b>${fmt(mine.cost)} ŻK</b><span>${mine.buys > 1 ? 'Średni kurs zakupu' : 'Kurs zakupu'}</span><b>${fmtP(mine.buy)}</b>
          ${bet ? '' : `<span>Kurs teraz</span><b>${fmtP(cur())}</b>`}${auto ? `<span>Auto-sprzedaż</span><b>${auto}</b>` : ''}</div>`;
    }

    function renderPlayers() {
      const ps = st.positions, done = st.done;
      $('#sx-pl-title').textContent = `Inwestorzy w rundzie #${st.round} (${ps.length} z akcjami${done.length ? `, ${done.length} ${done.length === 1 ? 'sprzedaż' : 'sprzedaży'}` : ''})`;
      const rows = ps.map((p) => { const d = p.value - p.cost; return `<tr class="${p.mine ? 'me' : ''}"><td><b>${esc(p.username)}</b>${p.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
          <td class="num">${fmt(p.cost)}</td><td class="num sx-col">${fmtP(p.buy)}</td><td class="num">${fmt(p.value)}</td>
          <td class="num ${betting() ? 'dim' : d >= 0 ? 'pos' : 'neg'}">${betting() ? 'czeka' : pct((p.value / p.cost - 1) * 100, 1)}</td></tr>`; })
        .concat(done.map((x) => `<tr class="${x.mine ? 'me' : ''} sx-done"><td><b>${esc(x.username)}</b>${x.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
          <td class="num">${fmt(x.bet)}</td><td class="num sx-col dim">sprzedaż ${fmtP(x.sell)}${Number(x.part) < 1 ? ' (½)' : ''}${x.auto ? ' · auto' : ''}</td><td class="num">${fmt(x.payout)}</td>
          <td class="num ${x.payout >= x.bet ? 'pos' : 'neg'}">${pct((x.payout / x.bet - 1) * 100, 1)}</td></tr>`));
      $('#sx-players').innerHTML = !rows.length ? `<div class="empty" style="padding:14px">${betting() ? 'Nikt jeszcze nie kupił akcji – bądź pierwszy!' : 'W tej rundzie nikt nie ma akcji – możesz dokupić w każdej chwili.'}</div>`
        : `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th class="num">Wkład</th><th class="num sx-col">Kurs zakupu</th><th class="num">Wartość</th><th class="num">Zysk</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
    }

    let setFair = null, firstApply = true, lastRoundSeen = null;
    function apply(r) {
      const prevRound = round;
      merge(r);
      st = r;
      (setFair ||= liveExtras(view, 'stock'))(r.fair);
      syncUser(r.user);
      const mine = me();
      // krach zabrał moje akcje albo auto-sprzedaż je sprzedała
      if (myCost && !mine && !r.sold && !r.refunded) {
        const t = r.done.find((x) => x.mine && x.auto);
        if (t) G.resultPop(stage, { mult: t.payout / t.bet, payout: t.payout, kind: t.payout >= t.bet ? 'win' : 'push', note: t.auto === 'tp' ? 'Auto-sprzedaż: zysk' : 'Auto-sprzedaż: strata' });
        else if (prevRound !== null && r.round !== prevRound && crashView) { crashView.lost = myCost; Sound.later(250, 'lose'); }
      }
      if (prevRound !== null && r.round !== prevRound && lastRoundSeen !== r.round) Sound.play('bomb');
      lastRoundSeen = r.round;
      if (mine && (firstApply || !myCost)) { tpIn.value = mine.tp ?? ''; slIn.value = mine.sl ?? ''; }
      myCost = mine ? mine.cost : null; firstApply = false;
      const key = JSON.stringify(r.history.map((x) => x.round));
      if (key !== histKey) {
        const animate = histKey !== '';
        histKey = key;
        const list = r.history.slice().reverse();
        $('#sx-recent').innerHTML = list.map((x, i) => `<span class="${x.crash >= 100 ? 'w' : 'l'}${animate && i === list.length - 1 ? ' new' : ''}" title="Runda #${x.round}: krach po ${String(x.sec).replace('.', ',')} s, najwyżej ${fmtP(x.peak)}">${fmtP(x.crash)}</span>`).join('')
          || '<span class="dim" style="background:none">Pierwsza runda</span>';
      }
      renderPos(); renderPlayers(); setBtns();
    }

    let reqNo = 0, appliedNo = 0;
    const since = () => (ticks.length ? ticks[ticks.length - 1][0] : 0);
    const load = async (p, body) => { const n = ++reqNo; const r = await fetchState(p, { since: since(), ...body }); if (n > appliedNo) { appliedNo = n; apply(r); } return r; };
    const refresh = poller(async () => { if (!busy) await load('/live/stock'); }, 500, (e) => {
      subEl.innerHTML = `<b>Brak połączenia z giełdą.</b> ${esc(e.message)}`; subEl.className = 'cr-sub bad';
    });
    const timer = setInterval(() => { if (st && !busy) { renderPos(); setBtns(); } }, 250);
    onLeave(() => clearInterval(timer));

    async function act(a) {
      if (busy || !requireLogin() || !st) return;
      busy = true; setBtns();
      try {
        if (a === 'buy') {
          await load('/live/stock/buy', { amount: getBet() / 100, tp: pctVal(tpIn, 100000), sl: pctVal(slIn, 99) });
          Sound.play('chip');
        } else if (a === 'sell' || a === 'half') {
          const r = await load('/live/stock/sell', { part: a === 'half' ? 0.5 : 1 });
          if (r.refunded) toast(`Zakup wycofany – ${fmt(r.refunded)} ŻK wróciło na saldo`, 'ok');
          const s = r.sold;
          if (s) G.resultPop(stage, { mult: s.payout / s.amount, payout: s.payout, kind: s.payout >= s.amount ? 'win' : 'push', note: s.full ? 'Sprzedane' : 'Sprzedana połowa' });
        } else if (a === 'auto') {
          await load('/live/stock/auto', { tp: pctVal(tpIn, 100000), sl: pctVal(slIn, 99) });
          toast('Auto-sprzedaż zmieniona', 'ok');
        }
      } catch (e) { toast(e.message, 'err'); refresh(); } finally { busy = false; setBtns(); }
    }
    autoSave.onclick = () => act('auto');
    buyBtn.onclick = () => act('buy');
    // sprzedaż już w chwili wciśnięcia – liczy się każdy ułamek sekundy
    for (const [b, a] of [[sellBtn, 'sell'], [halfBtn, 'half']]) {
      let skipUntil = 0;
      b.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); skipUntil = Date.now() + 1500; act(a); });
      b.onclick = () => { if (Date.now() < skipUntil) { skipUntil = 0; return; } act(a); };
    }
  });

  // ═════════════════════════ GIEŁDA 24/7 ═════════════════════════
  // Dawna Diabelska Giełda: jeden ciągły kurs dla wszystkich: co 0,4 s w górę lub w dół. Kupno i sprzedaż w dowolnej chwili.
  // Przyszłych kursów strona nie zna – baza wysyła notowania tylko do bieżącego ticku.
  route('stock24', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div id="sx-pos-card" class="sx-card" hidden></div>
          <div id="sx-buy-box">${G.betField('sx-bet', G.store.get('bet.stock24', 1))}</div>
          <div class="sx-auto">
            <div class="label">Auto-sprzedaż <span class="dim">(puste = wyłączona)</span></div>
            <div class="sx-auto-row">
              <div class="input-wrap"><span class="prefix pos" style="font-weight:800">▲</span><input class="input" id="sx-tp" type="number" inputmode="decimal" min="1" max="100000" step="1" placeholder="zysk" value="${esc(G.store.get('stock24.tp', ''))}"><span class="suffix muted" style="font-weight:700">%</span></div>
              <div class="input-wrap"><span class="prefix neg" style="font-weight:800">▼</span><input class="input" id="sx-sl" type="number" inputmode="decimal" min="1" max="99" step="1" placeholder="strata" value="${esc(G.store.get('stock24.sl', ''))}"><span class="suffix muted" style="font-weight:700">%</span></div>
            </div>
            <button class="btn btn-ghost btn-sm btn-block" id="sx-auto-save" style="display:none">Zmień auto-sprzedaż</button>
          </div>
          <button class="btn btn-green btn-lg btn-block" id="sx-btn" disabled>${I.chart}Kup akcje</button>
          <p class="dim" style="font-size:13px;margin:0">Giełda czynna 24/7: jeden wspólny kurs dla wszystkich – co 0,4 s skacze w górę albo w dół, bez rund i bez krachu.
            Kupujesz za wybraną kwotę po aktualnym kursie i sprzedajesz, kiedy chcesz: dostajesz <b>kwota × kurs sprzedaży / kurs zakupu</b>.
            Kupno jest o 0,5% droższe, a sprzedaż o 0,5% tańsza od kursu na wykresie – to jedyna przewaga kasyna. Kierunek kursu jest losowy: w górę i w dół jest tak samo prawdopodobne.</p>
        </div>
        <div class="game-stage" id="sx-stage">
          <div class="recent-results" id="sx-recent" title="Ostatnie transakcje graczy"></div>
          <div class="crash-stage stock-stage s24-stage">
            <canvas id="sx-canvas"></canvas>
            <div class="st-head">
              <div class="st-ticker"><b>DIAB</b><span>Diabeł S.A.</span><span class="st-chg" id="sx-chg"></span></div>
              <div class="cr-mult" id="sx-price">–</div>
              <div class="cr-sub" id="sx-sub">Łączenie…</div>
            </div>
            <div class="sx-range" id="sx-range">${[[60, '1 min'], [120, '2 min'], [300, '5 min']].map(([s, t]) => `<button type="button" data-s="${s}">${t}</button>`).join('')}</div>
            <div class="cr-live">${liveBadge}</div>
          </div>
          <div class="live-results crash-players"><div class="label" id="sx-pl-title">Inwestorzy</div><div id="sx-players"></div></div>
        </div>
      </div>
      ${G.gameFooter('Giełda 24/7', 'stock24')}`;

    const getBet = G.wireBet(view, 'sx-bet', 'stock24');
    const btn = $('#sx-btn'), priceEl = $('#sx-price'), subEl = $('#sx-sub'), chgEl = $('#sx-chg');
    const tpIn = $('#sx-tp'), slIn = $('#sx-sl'), autoSave = $('#sx-auto-save'), posCard = $('#sx-pos-card'), buyBox = $('#sx-buy-box');
    const canvas = $('#sx-canvas'), ctx = canvas.getContext('2d'), stage = $('#sx-stage');
    let st = null, ticks = [], split = null, busy = false, raf = 0, shown = 0, tradesKey = '';
    let range = Number(G.store.get('stock24.range', 120)) || 120;

    const pctVal = (el, max) => {
      const v = parseFloat(String(el.value).replace(',', '.'));
      return v >= 1 ? Math.min(max, Math.round(v * 100) / 100) : null;
    };
    tpIn.oninput = () => { G.store.set('stock24.tp', tpIn.value); setBtn(); };
    slIn.oninput = () => { G.store.set('stock24.sl', slIn.value); setBtn(); };
    const fmtP = (v) => Number(v).toFixed(2).replace('.', ',');
    const pct = (v, d = 2) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d).replace('.', ',')}%`;
    const me = () => st?.positions.find((p) => p.mine);
    const cur = () => (ticks.length ? ticks[ticks.length - 1][1] : st?.price ?? 0);

    $$('#sx-range button').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.s) === range);
      b.onclick = () => { range = Number(b.dataset.s); G.store.set('stock24.range', range); $$('#sx-range button').forEach((x) => x.classList.toggle('on', x === b)); };
    });

    /** Dokleja nowe notowania; po „splicie” (zmianie skali kursu) wykres jest pobierany od nowa. */
    function merge(r) {
      if (split !== null && r.split !== split) { ticks = []; split = r.split; return false; }
      split = r.split;
      const last = ticks.length ? ticks[ticks.length - 1][0] : 0;
      for (const t of r.ticks) if (t[0] > last) ticks.push(t);
      const from = r.now - 5 * 60000 - 5000;
      let k = 0; while (k < ticks.length && ticks[k][0] < from) k++;
      if (k) ticks.splice(0, k);
      return true;
    }

    function draw() {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!ticks.length) return;
      const now = srvNow(), t0 = now - range * 1000;
      const vis = [];
      for (let i = 0; i < ticks.length; i++) if (ticks[i][0] >= t0 || (i + 1 < ticks.length && ticks[i + 1][0] >= t0)) vis.push(ticks[i]);
      const mine = me();
      let lo = Infinity, hi = -Infinity;
      for (const [, v] of vis) { if (v < lo) lo = v; if (v > hi) hi = v; }
      if (mine) { lo = Math.min(lo, mine.buy); hi = Math.max(hi, mine.buy); }
      const span = Math.max(hi * 0.004, hi - lo);
      hi += span * 0.18; lo -= span * 0.12;
      const head = $('.st-head', view);
      const padL = w < 500 ? 44 : 58, padR = w < 500 ? 66 : 78, padB = 34;
      const padT = Math.min(h * 0.45, head ? head.offsetTop + head.offsetHeight + 14 : 140);
      const X = (t) => padL + ((t - t0) / (range * 1000)) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - lo) / (hi - lo)) * (h - padT - padB);
      // siatka
      ctx.font = '600 12px Rubik, Arial, sans-serif'; ctx.lineWidth = 1;
      const ys = niceStep((hi - lo) / 4);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = Math.ceil(lo / ys) * ys; v <= hi + 1e-9; v += ys) {
        ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke();
        ctx.fillStyle = '#7f8ea3'; ctx.fillText(v.toFixed(ys < 0.1 ? 2 : ys < 1 ? 1 : 0).replace('.', ','), padL - 8, Y(v));
      }
      const xs = range <= 60 ? 15 : range <= 120 ? 30 : 60;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let s = 0; s <= range; s += xs) {
        const x = X(now - s * 1000);
        ctx.fillText(s ? `−${s >= 60 && s % 60 === 0 ? s / 60 + ' min' : s + 's'}` : 'teraz', x, h - padB + 10);
      }
      const last = vis[vis.length - 1][1];
      const ref = mine ? mine.value >= mine.amount : last >= vis[0][1];
      const col = ref ? '#3dff8a' : '#ff5a78';
      // linia notowań + wypełnienie (schodki – kurs zmienia się co tick)
      ctx.save();
      ctx.beginPath(); ctx.rect(padL, 0, w - padL - padR, h); ctx.clip();
      ctx.beginPath();
      vis.forEach(([t, v], i) => { if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v)); });
      ctx.lineTo(X(now), Y(last));
      ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      ctx.lineTo(X(now), h - padB); ctx.lineTo(X(vis[0][0]), h - padB); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, ref ? 'rgba(61,255,138,.22)' : 'rgba(255,90,120,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fill();
      ctx.restore();
      // mój zakup
      if (mine) {
        const by = Y(mine.buy);
        ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(255,213,74,.75)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(padL, by); ctx.lineTo(w - padR, by); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#ffd54a'; ctx.font = '700 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`Twój zakup ${fmtP(mine.buy)}`, padL + 6, by - 4);
        if (mine.at >= t0) {
          const bx = X(mine.at);
          ctx.beginPath(); ctx.arc(bx, by, 5.5, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#04140a'; ctx.lineWidth = 2; ctx.stroke();
        }
      }
      // głowica + etykieta kursu po prawej
      const hx = X(now), hy = Y(last);
      ctx.shadowColor = col; ctx.shadowBlur = 14; ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(hx, hy, 5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillRect(w - padR + 4, hy - 11, padR - 8, 22);
      ctx.fillStyle = '#04140a'; ctx.font = '800 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(fmtP(last), w - padR / 2 + 2, hy + 1);
    }

    let lastTickT = 0;
    function frame() {
      raf = requestAnimationFrame(frame);
      if (!st) return;
      draw();
      const c = cur();
      shown = shown ? shown + (c - shown) * 0.35 : c;
      if (Math.abs(c - shown) < 0.005) shown = c;
      priceEl.textContent = fmtP(shown);
      const n = ticks.length;
      if (n >= 2 && ticks[n - 1][0] !== lastTickT) {
        lastTickT = ticks[n - 1][0];
        const d = (ticks[n - 1][1] / ticks[n - 2][1] - 1) * 100;
        priceEl.className = `cr-mult ${d >= 0 ? 'up' : 'down'}`;
        chgEl.textContent = `${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(2).replace('.', ',')}%`;
        chgEl.className = `st-chg ${d >= 0 ? 'up' : 'down'}`;
      }
    }
    raf = requestAnimationFrame(frame);
    onLeave(() => cancelAnimationFrame(raf));

    // Napis „Sprzedaj za X” zmieniamy bez podmiany elementów (inaczej przeglądarka gubi kliknięcia).
    let sellShown = null;
    function sellLabel(v) {
      let el = btn.querySelector('.cb-v');
      if (!el) { btn.innerHTML = 'Sprzedaj za <b class="cb-v"></b>&nbsp;ŻK'; el = btn.querySelector('.cb-v'); sellShown = null; }
      if (v !== sellShown) { sellShown = v; el.textContent = fmt(v); }
    }
    function setBtn() {
      const mine = me();
      btn.disabled = busy || !st;
      btn.classList.remove('btn-green', 'btn-orange');
      if (mine) {
        btn.classList.add('btn-orange');
        if (btn.dataset.act !== 'sell') { btn.dataset.act = 'sell'; btn.innerHTML = ''; }
        sellLabel(mine.value);
      } else {
        btn.classList.add('btn-green');
        if (btn.dataset.act !== 'buy' || !btn.querySelector('.cb-p')) { btn.dataset.act = 'buy'; btn.innerHTML = `${I.chart}Kup akcje po <b class="cb-p"></b>`; }
        if (st) btn.querySelector('.cb-p').textContent = fmtP(cur() * 1.005);
      }
      buyBox.hidden = !!mine;
      const changed = mine && (pctVal(tpIn, 100000) !== (mine.tp == null ? null : Number(mine.tp)) || pctVal(slIn, 99) !== (mine.sl == null ? null : Number(mine.sl)));
      autoSave.style.display = changed ? '' : 'none';
      autoSave.disabled = busy;
    }

    function renderPos() {
      const mine = me();
      posCard.hidden = !mine;
      if (!mine) {
        subEl.innerHTML = `5 min: <b class="${(st.change5 ?? 0) >= 0 ? 'pos' : 'neg'}">${pct(st.change5 ?? 0)}</b> · kup po ${fmtP(cur() * 1.005)} · sprzedaż po ${fmtP(cur() * 0.995)}`;
        subEl.className = 'cr-sub';
        return;
      }
      const d = mine.value - mine.amount, p = (mine.value / mine.amount - 1) * 100;
      const cls = d >= 0 ? 'pos' : 'neg';
      subEl.innerHTML = `Twoje akcje: ${fmt(mine.amount)} ŻK → <b class="${cls}">${fmt(mine.value)} ŻK</b> (${pct(p)})`;
      subEl.className = 'cr-sub';
      const n0 = (v) => String(Number(v)).replace('.', ',');
      const auto = [mine.tp != null ? `+${n0(mine.tp)}%` : '', mine.sl != null ? `−${n0(mine.sl)}%` : ''].filter(Boolean).join(' / ');
      posCard.innerHTML = `<div class="sx-card-top"><span class="label">Twoje akcje</span><span class="dim">od ${secsAgo(mine.at)}</span></div>
        <div class="sx-val ${cls}">${fmt(mine.value)} ŻK</div>
        <div class="sx-pl ${cls}">${d >= 0 ? '+' : '−'}${fmt(Math.abs(d))} ŻK · ${pct(p)}</div>
        <div class="sx-rows"><span>Wkład</span><b>${fmt(mine.amount)} ŻK</b><span>Kurs zakupu</span><b>${fmtP(mine.buy)}</b>
          <span>Kurs sprzedaży</span><b>${fmtP(cur() * 0.995)}</b>${auto ? `<span>Auto-sprzedaż</span><b>${auto}</b>` : ''}</div>`;
    }
    function secsAgo(t) {
      const s = Math.max(0, Math.round((srvNow() - t) / 1000));
      return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
    }

    function renderPlayers() {
      const ps = st.positions;
      $('#sx-pl-title').textContent = `Inwestorzy z otwartymi akcjami (${ps.length})`;
      $('#sx-players').innerHTML = !ps.length ? '<div class="empty" style="padding:14px">Nikt teraz nie ma akcji – kup jako pierwszy!</div>'
        : `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th class="num">Wkład</th><th class="num sx-col">Kurs zakupu</th><th class="num">Teraz</th><th class="num">Zysk</th></tr></thead><tbody>
        ${ps.map((p) => { const d = p.value - p.amount; return `<tr class="${p.mine ? 'me' : ''}"><td><b>${esc(p.username)}</b>${p.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
          <td class="num">${fmt(p.amount)}</td><td class="num sx-col">${fmtP(p.buy)}</td><td class="num">${fmt(p.value)}</td>
          <td class="num ${d >= 0 ? 'pos' : 'neg'}">${pct((p.value / p.amount - 1) * 100, 1)}</td></tr>`; }).join('')}
        </tbody></table>`;
    }

    let setFair = null, hadPos = null, firstApply = true;
    function apply(r) {
      if (!merge(r)) { refresh(); return; }
      st = r;
      (setFair ||= liveExtras(view, 'stock24'))(r.fair);
      syncUser(r.user);
      const mine = me();
      // auto-sprzedaż zamknęła moją pozycję
      if (hadPos && !mine && !r.sold) {
        const t = r.trades.find((x) => x.username === state.user?.username && x.auto);
        if (t) { G.resultPop(stage, { mult: t.payout / t.bet, payout: t.payout, kind: t.payout >= t.bet ? 'win' : 'push', note: t.auto === 'tp' ? 'Auto-sprzedaż: zysk' : 'Auto-sprzedaż: strata' }); }
      }
      if (mine && (firstApply || !hadPos)) { tpIn.value = mine.tp ?? ''; slIn.value = mine.sl ?? ''; }
      hadPos = mine ? mine.at : null; firstApply = false;
      const key = JSON.stringify(r.trades.map((x) => x.id));
      if (key !== tradesKey) {
        const animate = tradesKey !== '';
        tradesKey = key;
        const list = r.trades.slice().reverse();
        $('#sx-recent').innerHTML = list.map((x, i) => `<span class="${Number(x.pct) >= 0 ? 'w' : 'l'}${animate && i === list.length - 1 ? ' new' : ''}" title="${esc(x.username)}: ${fmt(x.bet)} → ${fmt(x.payout)} ŻK">${pct(Number(x.pct), 1)}</span>`).join('')
          || '<span class="dim" style="background:none">Jeszcze nikt nie sprzedał akcji</span>';
      }
      renderPos(); renderPlayers(); setBtn();
    }

    // numerujemy zapytania: odpowiedź starsza niż już pokazana jest pomijana
    let reqNo = 0, appliedNo = 0;
    const since = () => (ticks.length ? ticks[ticks.length - 1][0] : 0);
    const load = async (p, body) => { const n = ++reqNo; const r = await fetchState(p, { since: since(), ...body }); if (n > appliedNo) { appliedNo = n; apply(r); } return r; };
    const refresh = poller(async () => { if (!busy) await load('/live/stock24'); }, 500, (e) => {
      subEl.innerHTML = `<b>Brak połączenia z giełdą.</b> ${esc(e.message)}`; subEl.className = 'cr-sub bad';
    });
    const timer = setInterval(() => { if (st && !busy) { renderPos(); setBtn(); } }, 1000);
    onLeave(() => clearInterval(timer));

    async function act(a) {
      if (busy || !requireLogin() || !st) return;
      busy = true; setBtn();
      try {
        if (a === 'buy') {
          await load('/live/stock24/buy', { amount: getBet() / 100, tp: pctVal(tpIn, 100000), sl: pctVal(slIn, 99) });
          Sound.play('chip');
        } else if (a === 'sell') {
          const r = await load('/live/stock24/sell', {});
          const s = r.sold;
          if (s) G.resultPop(stage, { mult: s.payout / s.amount, payout: s.payout, kind: s.payout >= s.amount ? 'win' : 'push', note: 'Sprzedane' });
        } else if (a === 'auto') {
          await load('/live/stock24/auto', { tp: pctVal(tpIn, 100000), sl: pctVal(slIn, 99) });
          toast('Auto-sprzedaż zmieniona', 'ok');
        }
      } catch (e) { toast(e.message, 'err'); refresh(); } finally { busy = false; setBtn(); }
    }
    autoSave.onclick = () => act('auto');
    // sprzedaż już w chwili wciśnięcia – liczy się każdy ułamek sekundy
    let skipClickUntil = 0;
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || btn.dataset.act !== 'sell') return;
      e.preventDefault();
      skipClickUntil = Date.now() + 1500;
      act('sell');
    });
    btn.onclick = () => {
      if (Date.now() < skipClickUntil) { skipClickUntil = 0; return; }
      act(btn.dataset.act);
    };
  });

  // ═════════════════════════ BLACKJACK PRZY STOLE ═════════════════════════
  // Najpierw zajmujesz miejsce (kliknięcie wolnego miejsca), potem obstawiasz.
  route('live_blackjack', (view) => {
    view.innerHTML = `
      <div class="game-shell fit">
        <div class="game-side">
          <div class="live-status" id="mb-status"><div class="ls-text">Łączenie…</div><div class="ls-bar"><i id="mb-bar"></i></div></div>
          <div class="mb-hint" id="mb-hint">${I.spade}<span><b>Kliknij wolne miejsce</b> przy stole, aby usiąść.</span></div>
          ${G.betField('mb-bet', G.store.get('bet.live_blackjack', 10))}
          <button class="btn btn-green btn-lg btn-block" id="mb-betbtn" disabled>${I.spade}Postaw zakład</button>
          <div class="bj-actions">
            <button class="btn" data-a="hit" disabled>Dobierz</button>
            <button class="btn" data-a="stand" disabled>Stój</button>
            <button class="btn" data-a="double" disabled>Podwój</button>
            <button class="btn" data-a="split" disabled>Rozdziel</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button class="btn btn-sm" id="mb-cancel" disabled>Wycofaj zakład</button>
            <button class="btn btn-sm btn-ghost" id="mb-leave" disabled>Wstań od stołu</button>
          </div>
          <p class="dim" style="font-size:13px;margin:0">Usiądź na wolnym miejscu, a potem postaw zakład. Rozdanie startuje 10 s po pierwszym zakładzie. Gracze grają po kolei – na ruch jest 20 s, potem automatycznie „Stój”. Parę kart o tej samej wartości możesz rozdzielić na dwie ręce. Krupier stoi na 17, blackjack płaci 3:2.</p>
        </div>
        <div class="game-stage" id="mb-stage">
          <div class="bj-table live">
            <div class="cr-live">${liveBadge}</div>
            <div class="bj-area" id="mb-dealer"></div>
            <div class="bj-rules"><b>BLACKJACK PŁACI 3 DO 2</b>Krupier musi dobierać do 16 i stać na 17</div>
            <div class="mb-seats" id="mb-seats"></div>
          </div>
        </div>
      </div>
      ${G.gameFooter('Blackjack przy stole', 'live_blackjack')}`;

    const getBet = G.wireBet(view, 'mb-bet', 'live_blackjack');
    const betBtn = $('#mb-betbtn'), cancelBtn = $('#mb-cancel'), leaveBtn = $('#mb-leave');
    const actBtns = $$('.bj-actions [data-a]'), stage = $('#mb-stage'), seatsEl = $('#mb-seats');
    let st = null, busy = false, shown = { dealer: 0, hidden: false, hands: {} }, poppedRound = null, myTurnKey = null;

    const seated = () => st && st.mySeat != null;
    const bettingOpen = () => st && (st.phase === 'waiting' || st.phase === 'betting');

    function drawStatus() {
      if (!st) return;
      const left = st.deadline ? st.deadline - srvNow() : 0;
      const turn = st.seats.find((s) => s.seat === st.turnSeat);
      let text, pct = 0;
      if (st.phase === 'waiting') text = seated() ? '<b>Postaw zakład</b>, aby rozpocząć rozdanie' : 'Stół czeka na graczy – <b>kliknij wolne miejsce</b>';
      else if (st.phase === 'betting') { text = `Rozdanie za <b>${secs(left)} s</b> – obstawiaj!`; pct = (left / 10000) * 100; }
      else if (st.phase === 'playing') {
        const hand = turn && turn.hands.length > 1 ? ` (ręka ${turn.activeHand})` : '';
        text = turn?.mine ? `<b>Twój ruch${hand}!</b> Zostało ${secs(left)} s` : `Ruch gracza <b>${esc(turn?.username ?? '')}</b>${hand} · ${secs(left)} s`;
        pct = (left / 20000) * 100;
      } else text = `<b>Wyniki rozdania</b> · następne za ${secs(left)} s`;
      $('#mb-status .ls-text').innerHTML = text;
      $('#mb-bar').style.width = Math.max(0, Math.min(100, pct)) + '%';
      $('#mb-status').className = `live-status ${st.phase === 'playing' && turn?.mine ? 'myturn' : st.phase}`;
    }
    const statusTimer = setInterval(drawStatus, 200);
    onLeave(() => clearInterval(statusTimer));

    const RES = G.RESULT_TXT;
    const SHORT = { win: 'Wygr.', blackjack: 'BJ', push: 'Remis', lose: 'Przegr.', bust: 'Fura' };   // dla dwóch rąk po splicie
    const STEP = 400;

    function handHtml(s, h, idx, k) {
      const keyId = `${s.seat}-${idx}`;
      const before = shown.hands[keyId] ?? 0;
      const cards = h.cards.map((c, i) => {
        const isNew = i >= before;
        const delay = isNew ? (k.n++) * STEP : 0;
        if (isNew) Sound.later(delay, 'card');
        return G.cardHtml(c, isNew ? 'deal' : '', delay);
      }).join('');
      const resCls = h.result ? (h.result === 'win' || h.result === 'blackjack' ? 'win' : h.result === 'push' ? 'push' : 'lose') : '';
      const active = st.phase === 'playing' && st.turnSeat === s.seat && s.hands.length > 1 && s.activeHand === idx + 1;
      return `<div class="mb-hand ${active ? 'active' : ''}">
        <div class="bj-cards">${cards}</div>
        <div class="bj-total ${resCls}">${h.result ? (s.hands.length > 1 ? SHORT[h.result] : RES[h.result]) + ' · ' : ''}${h.soft && h.total < 21 && !h.result ? `${h.total - 10}/${h.total}` : h.total}</div>
        ${s.hands.length > 1 ? `<div class="mb-hbet">${fmt(h.bet)}${h.doubled ? ' ×2' : ''}</div>` : ''}
      </div>`;
    }

    function draw() {
      // Nowe rozdanie poznajemy po kartach krupiera (numer rundy zmienia się już przy wynikach,
      // więc nie nadaje się do tego – inaczej karty "rozdawały się" drugi raz razem z dźwiękiem).
      const d = st.dealer.cards;
      if (!d.length || d.length < shown.dealer || (shown.d0 && d[0] !== shown.d0)) shown = { dealer: 0, hidden: false, hands: {} };
      shown.d0 = d[0] || null;
      const k = { n: 0 };
      const seatsHtml = [];
      for (let n = 1; n <= st.maxSeats; n++) {
        const s = st.seats.find((x) => x.seat === n);
        if (!s) {
          const can = !seated();
          seatsHtml.push(`<button class="mb-seat empty ${can ? 'joinable' : ''}" data-seat="${n}" ${can ? '' : 'disabled'}>
            <div class="mb-free">${can ? `${I.plus}<span>Usiądź tutaj</span><small>miejsce ${n}</small>` : `<span>Wolne miejsce ${n}</span>`}</div></button>`);
          continue;
        }
        const turn = st.phase === 'playing' && st.turnSeat === n;
        const totalBet = s.hands.reduce((a, h) => a + h.bet, 0) || s.bet || 0;
        const pushOnly = s.hands.length && s.hands.every((h) => h.result === 'push');
        let body;
        if (s.hands.some((h) => h.cards.length)) body = `<div class="mb-hands">${s.hands.map((h, i) => handHtml(s, h, i, k)).join('')}</div>`;
        else if (s.hasBet) body = '<div class="mb-wait">czeka na karty</div>';
        else if (st.phase === 'playing' || st.phase === 'results') body = '<div class="mb-wait">gra od następnego rozdania</div>';
        else body = `<div class="mb-wait">${s.mine ? 'postaw zakład' : 'bez zakładu'}</div>`;
        seatsHtml.push(`<div class="mb-seat ${s.mine ? 'mine' : ''} ${turn ? 'turn' : ''} ${s.hands.length > 1 ? 'split' : ''}">
          ${body}
          <div class="mb-name">${s.mine ? '<b>Ty</b>' : esc(s.username)}</div>
          <div class="mb-bet">${s.hasBet ? `${coin()}${fmt(totalBet)}` : '<span class="dim">—</span>'}${s.payout ? (pushOnly ? ` <span class="dim">zwrot ${fmt(s.payout)}</span>` : ` <span class="pos">+${fmt(s.payout)}</span>`) : ''}</div>
        </div>`);
      }
      // krupier: karty po kartach graczy; odkrycie zakrytej karty = odwrócenie
      const dealerHtml = st.dealer.cards.map((c, i) => {
        const flip = shown.hidden && i === 1 && c !== '??';
        const isNew = i >= shown.dealer || flip;
        const delay = isNew ? (k.n++) * STEP : 0;
        if (isNew) Sound.later(delay, flip ? 'flip' : 'card');
        return G.cardHtml(c, isNew ? (flip ? 'flip' : 'deal') : '', delay);
      }).join('');
      $('#mb-dealer').innerHTML = st.dealer.cards.length
        ? `<div class="bj-cards">${dealerHtml}</div><div class="bj-total">Krupier · ${st.dealer.total}</div>`
        : '<div class="mb-empty-dealer">Krupier czeka na rozdanie</div>';
      seatsEl.innerHTML = seatsHtml.join('');
      shown.dealer = st.dealer.cards.length;
      shown.hidden = st.dealer.cards.includes('??');
      for (const s of st.seats) s.hands.forEach((h, i) => { shown.hands[`${s.seat}-${i}`] = h.cards.length; });
      return k.n * STEP;
    }

    function setButtons() {
      const me = st?.seats.find((s) => s.mine);
      betBtn.disabled = busy || !seated() || !bettingOpen() || !!me?.hasBet;
      betBtn.innerHTML = me?.hasBet ? `${I.spade}Zakład postawiony` : `${I.spade}Postaw zakład`;
      cancelBtn.disabled = busy || !(me?.hasBet && bettingOpen());
      leaveBtn.disabled = busy || !seated() || (me?.hasBet && st.phase === 'playing');
      actBtns.forEach((b) => (b.disabled = busy || !st || !st.actions.includes(b.dataset.a)));
      $('#mb-bet').disabled = !!me?.hasBet;
      $('#mb-hint').innerHTML = seated()
        ? `${I.spade}<span>Siedzisz na miejscu <b>${st.mySeat}</b>. ${me?.hasBet ? 'Zakład przyjęty.' : bettingOpen() ? 'Ustaw stawkę i kliknij <b>Postaw zakład</b>.' : 'Zakład postawisz w następnym rozdaniu.'}</span>`
        : `${I.spade}<span><b>Kliknij wolne miejsce</b> przy stole, aby usiąść.</span>`;
    }

    // Odpowiedzi mogą wrócić w innej kolejności (odpytywanie + ruch gracza). Starszy stan cofnąłby karty
    // i animacja z dźwiękiem rozdania odtworzyłaby się drugi raz – dlatego stosujemy tylko najnowszy.
    let reqNo = 0, appliedNo = 0;
    const load = async (path, body) => {
      const no = ++reqNo;
      const r = await fetchState(path, body);
      if (no > appliedNo) { appliedNo = no; apply(r); }
    };

    let setFair = null;
    function apply(r) {
      st = r;
      (setFair ||= liveExtras(view, 'live_blackjack'))(r.fair);
      syncUser(r.user);
      const dealWait = draw();
      drawStatus(); setButtons();
      const turnKey = st.phase === 'playing' ? `${st.roundNo}-${st.turnSeat}` : null;
      const turn = st.seats.find((s) => s.seat === st.turnSeat);
      if (turnKey && turn?.mine && myTurnKey !== turnKey) Sound.later(dealWait, 'myturn');
      myTurnKey = turnKey;
      if (st.phase === 'results' && poppedRound !== st.roundNo) {
        poppedRound = st.roundNo;
        const mine = st.seats.find((s) => s.mine && s.hasBet);
        if (mine) {
          const bet = mine.hands.reduce((a, h) => a + h.bet, 0);
          setTimeout(() => G.resultPop(stage, { mult: mine.payout / bet, payout: mine.payout, kind: mine.payout > bet ? 'win' : mine.payout === bet ? 'push' : 'lose' }), dealWait + 500);
        }
      }
    }

    poller(async () => { if (!busy) await load('/live/blackjack'); }, 1000, connError($('#mb-status .ls-text')));

    async function act(path, body, sound) {
      if (busy) return;
      busy = true; setButtons();
      try { await load(path, body); if (sound) Sound.play(sound); } catch (e) { toast(e.message, 'err'); } finally { busy = false; if (st) setButtons(); }
    }
    seatsEl.addEventListener('click', (e) => {
      const seat = e.target.closest('.mb-seat.joinable');
      if (!seat || !requireLogin()) return;
      act('/live/blackjack/sit', { seat: +seat.dataset.seat }, 'click');
    });
    betBtn.onclick = () => act('/live/blackjack/bet', { amount: getBet() / 100 }, 'chip');
    cancelBtn.onclick = () => act('/live/blackjack/cancel', {});
    leaveBtn.onclick = () => act('/live/blackjack/leave', {});
    actBtns.forEach((b) => (b.onclick = () => act('/live/blackjack/action', { action: b.dataset.a })));
  });
})();
