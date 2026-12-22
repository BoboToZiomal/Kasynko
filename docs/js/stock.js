/* Diabełskie Kasyno – Giełda (rundy na żywo). */
'use strict';

(() => {
  const { I, toast, fmt, esc, nk, $, route, onLeave, requireLogin } = App;
  const G = Games;
  const { syncUser, secs, liveBadge, liveExtras, niceStep, orderCooldown } = window.Live;

  // ═════════════════════════ DIABELSKA GIEŁDA ═════════════════════════
  // Rundy jak w Crashu: 10 s zakupów po kursie startowym 100, potem kurs skacze w górę i w dół,
  // aż w losowej chwili (najpóźniej po 3 min) przychodzi krach. W trakcie można dokupić albo sprzedać.
  // Przyszłych kursów strona nie zna – baza wysyła notowania tylko do bieżącego ticku.
  route('stock', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div id="sx-pos-card" class="sx-card" hidden></div>
          ${G.betField('sx-bet', 'stock')}
          <div class="sx-auto">
            <div class="label">Auto-sprzedaż <span class="dim">(puste = wyłączona)</span></div>
            <div class="sx-auto-row">
              <div class="input-wrap"><span class="prefix pos" style="font-weight:800">▲</span><input class="input" id="sx-tp" aria-label="Auto-sprzedaż przy zysku w procentach" type="number" inputmode="decimal" min="1" max="100000" step="1" placeholder="zysk" value="${esc(G.store.get('stock.tp', ''))}"><span class="suffix muted" style="font-weight:700">%</span></div>
              <div class="input-wrap"><span class="prefix neg" style="font-weight:800">▼</span><input class="input" id="sx-sl" aria-label="Auto-sprzedaż przy stracie w procentach" type="number" inputmode="decimal" min="1" max="99" step="1" placeholder="strata" value="${esc(G.store.get('stock.sl', ''))}"><span class="suffix muted" style="font-weight:700">%</span></div>
            </div>
            <button class="btn btn-ghost btn-sm btn-block" id="sx-auto-save" style="display:none">Zmień auto-sprzedaż</button>
          </div>
          <button class="btn btn-orange btn-lg btn-block" id="sx-sell" data-dock-action="sell" style="display:none"></button>
          <div class="sx-btns">
            <button class="btn btn-green btn-lg btn-block" id="sx-buy" disabled>${I.chart}Kup akcje</button>
            <button class="btn btn-lg" id="sx-half" data-dock-action="sell" style="display:none">Sprzedaj połowę</button>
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
      ${G.gameFooter('Giełda', 'stock')}`;

    const getBet = G.wireBet(view, 'sx-bet', 'stock');
    const buyBtn = $('#sx-buy'), sellBtn = $('#sx-sell'), halfBtn = $('#sx-half');
    const priceEl = $('#sx-price'), subEl = $('#sx-sub'), chgEl = $('#sx-chg'), centerEl = $('#sx-center');
    const tpIn = $('#sx-tp'), slIn = $('#sx-sl'), autoSave = $('#sx-auto-save'), posCard = $('#sx-pos-card');
    const canvas = $('#sx-canvas'), ctx = canvas.getContext('2d'), stage = $('#sx-stage');
    let st = null, ticks = [], round = null, busy = false, raf = 0, shown = 0, histKey = '';
    let crashView = null;          // { ticks, price, at } – ostatnia runda do pokazania krachu
    let myCost = null;             // ile miałem w akcjach w poprzednim stanie (do komunikatu o krachu)
    // oprawa: świecąca linia, byk i diabeł-niedźwiedź, alarm krachu, deszcz monet (bez niej – dawny wykres)
    let FXS = null, alive = true, strong = 0;
    const sxStage = $('.stock-stage', view);
    if (typeof FX !== 'undefined' && FX.level() !== 'off') FX.game('stock').then((m) => { if (m && alive) { FXS = m.createStock({ stage: sxStage, canvas, priceEl }); sxStage.fxStock = FXS; } }).catch(() => {});
    onLeave(() => { alive = false; FXS?.dispose(); FXS = null; });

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
      const padT = Math.min(h * 0.45, Math.max(head ? head.offsetTop + head.offsetHeight + 14 : 140, FXS ? FXS.bottom() + 22 : 0));
      const dur = Math.max(30000, (tEnd - t0) * 1.12);
      const X = (t) => padL + ((t - t0) / dur) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - lo) / (hi - lo)) * (h - padT - padB);
      ctx.font = '600 12px Rubik, Arial, sans-serif'; ctx.lineWidth = 1;
      const ys = niceStep((hi - lo) / 4);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = Math.ceil(lo / ys) * ys; v <= hi + 1e-9; v += ys) {
        ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke();
        ctx.fillStyle = '#a08a91'; ctx.fillText(v.toFixed(ys < 1 ? 1 : 0).replace('.', ','), padL - 8, Y(v));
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
      const col = showCrash ? '#ff3b55' : up ? '#3ddc84' : '#ff5a78';
      ctx.save();
      ctx.beginPath(); ctx.rect(padL, 0, w - padL - padR, h); ctx.clip();
      ctx.beginPath();
      T.forEach(([t, v], i) => { if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v)); });
      ctx.lineTo(X(tEnd), Y(last));
      if (showCrash) { const f = FXS ? FXS.crashFall() : 1; ctx.lineTo(X(tEnd) + 4 * f, Y(last * (1 - f))); }
      if (FXS) FXS.glowStroke(ctx, col, 2.5);
      ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      ctx.lineTo(X(tEnd), h - padB); ctx.lineTo(X(T[0][0]), h - padB); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, showCrash ? 'rgba(255,59,85,.2)' : up ? 'rgba(61,220,132,.22)' : 'rgba(255,90,120,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fill();
      ctx.restore();
      if (mine) {
        const by = Y(mine.buy);
        ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(255,213,74,.75)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(padL, by); ctx.lineTo(w - padR, by); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#ffd54a'; ctx.font = '700 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`${mine.buys > 1 ? 'Średni kurs zakupu' : 'Twój zakup'} ${fmtP(mine.buy)}`, padL + 6, by - 4);
      }
      if (showCrash) { FXS?.mark(X(tEnd), Y(last)); return; }
      const hx = X(tEnd), hy = Y(last);
      if (FXS) FXS.headGlow(ctx, hx, hy, col);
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
      if (!st || link.paused) return;
      draw();
      const now = srvNow();
      const crashing = crashView && now - crashView.at < 4500;
      const bet = betting();
      if (wasBetting === true && !bet) { Sound.play('launch'); FXS?.bell(); }
      wasBetting = bet;
      if (crashing) {
        priceEl.textContent = fmtP(crashView.price); priceEl.className = 'cr-mult crashed';
        chgEl.textContent = '';
        FXS?.setMood(-1);
        setCenter(`<div class="sx-boom">KRACH!</div><div class="dim">przy kursie ${fmtP(crashView.price)}</div>${crashView.lost ? `<div class="sx-lost">Twoje akcje za ${fmt(crashView.lost)} ŻK przepadły</div>` : ''}`);
        return;
      }
      FXS?.rise();
      if (bet) {
        FXS?.setMood(0); strong = 0;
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
        priceEl.className = `cr-mult ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`;
        chgEl.textContent = `${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(2).replace('.', ',')}%`;
        chgEl.className = `st-chg ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`;
        if (FXS) {
          // trend z ostatnich ~4 s (10 ticków); mocny ruch (ok. ±9%) – reakcja byka albo diabła-niedźwiedzia
          const m = Math.log(c / ticks[Math.max(0, n - 11)][1]) / 0.1;
          FXS.setMood(m);
          const sd = Math.abs(m) >= 0.9 ? Math.sign(m) : 0;
          if (sd && sd !== strong) { FXS.react(sd); FXS.burst(sd, 0.8); }
          strong = Math.abs(m) < 0.5 ? 0 : sd || strong;
        }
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
      buyBtn.disabled = link.paused || busy || cooldown.active('buy') || !st;
      label(buyBtn, mine ? 'more' : 'buy', `${I.chart}${mine ? 'Dokup' : 'Kup akcje'} po <b class="v"></b>`);
      setTxt(buyBtn, '.v', fmtP(p));
      sellBtn.style.display = mine ? '' : 'none';
      sellBtn.disabled = link.paused || busy || cooldown.active('sell');
      halfBtn.style.display = !mine || bet ? 'none' : '';
      halfBtn.disabled = link.paused || busy || cooldown.active('sell');
      if (mine) {
        if (bet) { label(sellBtn, 'undo', 'Wycofaj zakup (zwrot <b class="v"></b>&nbsp;ŻK)'); setTxt(sellBtn, '.v', fmt(mine.cost)); }
        else { label(sellBtn, 'sell', 'Sprzedaj wszystko za <b class="v"></b>&nbsp;ŻK'); setTxt(sellBtn, '.v', fmt(mine.value)); }
      }
      const changed = mine && (pctVal(tpIn, 100000) !== (mine.tp == null ? null : Number(mine.tp)) || pctVal(slIn, 99) !== (mine.sl == null ? null : Number(mine.sl)));
      autoSave.style.display = changed ? '' : 'none';
      autoSave.disabled = link.paused || busy;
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
      const rows = ps.map((p) => { const d = p.value - p.cost; return `<tr class="${p.mine ? 'me' : ''}"><td><b>${nk(p.username)}</b>${p.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
          <td class="num">${fmt(p.cost)}</td><td class="num sx-col">${fmtP(p.buy)}</td><td class="num">${fmt(p.value)}</td>
          <td class="num ${betting() ? 'dim' : d >= 0 ? 'pos' : 'neg'}">${betting() ? 'czeka' : pct((p.value / p.cost - 1) * 100, 1)}</td></tr>`; })
        .concat(done.map((x) => `<tr class="${x.mine ? 'me' : ''} sx-done"><td><b>${nk(x.username)}</b>${x.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
          <td class="num">${fmt(x.bet)}</td><td class="num sx-col dim">sprzedaż ${fmtP(x.sell)}${Number(x.part) < 1 ? ' (½)' : ''}${x.auto ? ' · auto' : ''}</td><td class="num">${fmt(x.payout)}</td>
          <td class="num ${x.payout >= x.bet ? 'pos' : 'neg'}">${pct((x.payout / x.bet - 1) * 100, 1)}</td></tr>`));
      $('#sx-players').innerHTML = !rows.length ? `<div class="empty" style="padding:14px">${betting() ? 'Nikt jeszcze nie kupił akcji – bądź pierwszy!' : 'W tej rundzie nikt nie ma akcji – możesz dokupić w każdej chwili.'}</div>`
        : `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th class="num">Wkład</th><th class="num sx-col">Kurs zakupu</th><th class="num">Wartość</th><th class="num">Zysk</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
    }

    let setFair = null, firstApply = true, lastRoundSeen = null;
    function apply(r, resumed) {
      const prevRound = round;
      merge(r);
      if (resumed) { crashView = null; shown = 0; wasBetting = null; }
      st = r;
      (setFair ||= liveExtras(view, 'stock'))(r.fair);
      syncUser(r.user);
      const mine = me();
      // krach zabrał moje akcje albo auto-sprzedaż je sprzedała
      if (myCost && !mine && !r.sold && !r.refunded) {
        const t = r.done.find((x) => x.mine && x.auto);
        if (t && t.payout > t.bet) FXS?.profit(t.payout / t.bet);
        if (t) G.resultPop(stage, { mult: t.payout / t.bet, payout: t.payout, bet: t.bet, kind: t.payout >= t.bet ? 'win' : 'push', note: t.auto === 'tp' ? 'Auto-sprzedaż: zysk' : 'Auto-sprzedaż: strata' });
        else if (prevRound !== null && r.round !== prevRound && crashView) { crashView.lost = myCost; Sound.later(250, 'lose'); }
      }
      if (!resumed && prevRound !== null && r.round !== prevRound && lastRoundSeen !== r.round) {
        Sound.play('bomb');
        if (crashView && srvNow() - crashView.at < 3000) FXS?.crash({ mine: !!crashView.lost });
      }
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

    const cooldown = orderCooldown(setBtns);
    const link = liveConnection(view, '/live/stock', apply, {
      params: (body) => ({ since: ticks.at(-1)?.[0] ?? 0, ...body }),
      lock: setBtns,
    });
    const { now: srvNow, load, refresh } = link;
    link.poll(500, () => busy);
    const timer = setInterval(() => { if (st && !link.paused && !busy) { renderPos(); setBtns(); } }, 250);
    onLeave(() => clearInterval(timer));

    async function act(a) {
      const kind = a === 'auto' ? null : a === 'buy' ? 'buy' : 'sell';
      if (link.paused || busy || cooldown.active(kind) || !requireLogin() || !st) return;
      busy = true; setBtns();
      try {
        if (a === 'buy') {
          await load('/live/stock/buy', { amount: getBet() / 100, tp: pctVal(tpIn, 100000), sl: pctVal(slIn, 99) });
          cooldown.start(kind);
          Sound.play('chip');
        } else if (a === 'sell' || a === 'half') {
          const r = await load('/live/stock/sell', { part: a === 'half' ? 0.5 : 1 });
          if (r.refunded) toast(`Zakup wycofany – ${fmt(r.refunded)} ŻK wróciło na saldo`, 'ok');
          cooldown.start(kind);
          const s = r.sold;
          if (s && s.payout > s.amount) FXS?.profit(s.payout / s.amount);
          if (s) G.resultPop(stage, { mult: s.payout / s.amount, payout: s.payout, bet: s.amount, kind: s.payout >= s.amount ? 'win' : 'push', note: s.full ? 'Sprzedane' : 'Sprzedana połowa' });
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
      b.addEventListener('pointerdown', (e) => { if (e.button !== 0 || b.disabled) return; e.preventDefault(); skipUntil = Date.now() + 1500; act(a); });
      b.onclick = () => { if (Date.now() < skipUntil) { skipUntil = 0; return; } act(a); };
    }
  });
})();
