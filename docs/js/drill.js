/* Diabełskie Kasyno – „Diabelskie Wiertła”: trzy wiertła wiercą w głąb piekła, każde zatrzymuje się na losowym
   mnożniku. Gracz wybiera wiertło i mnożnik docelowy – wygrywa, jeśli jego wiertło dowierci się co najmniej do celu.
   Wynik losuje baza (dk_drill); tutaj tylko animacja. Grafika: własne rysunki SVG. */
'use strict';

(() => {
  const { I, api, toast, fmt, amt, $, $$, route, onLeave, setUser, showBalance, requireLogin } = App;
  const G = Games;
  const store = G.store;

  // ───────── znaki wierteł ─────────
  const MARKS = [
    { name: 'Płomień', color: '#ff5a2a', svg: '<path d="M12 2q6 6 3 11q4-1 4-5q4 7-1 11q-3 3-6 3t-6-3q-5-4-1-11q0 4 4 5q-3-5 3-11z" fill="#ff5a2a" stroke="#5a0a04" stroke-width="1.2"/><path d="M12 12q3 3 1 7h-2q-2-4 1-7z" fill="#ffd23d"/>' },
    { name: 'Kryształ', color: '#8a5cff', svg: '<path d="M12 2l7 6-7 14L5 8z" fill="#8a5cff" stroke="#1e0a50" stroke-width="1.2" stroke-linejoin="round"/><path d="M5 8h14M12 2l-3 6 3 14 3-14z" fill="none" stroke="#e6dcff" stroke-width=".9" opacity=".8"/>' },
    { name: 'Czaszka', color: '#e8e2cf', svg: '<path d="M12 3c-5 0-8 3-8 7 0 3 2 4 3 5v3h10v-3c1-1 3-2 3-5 0-4-3-7-8-7z" fill="#e8e2cf" stroke="#2a2418" stroke-width="1.2"/><circle cx="9" cy="10.5" r="2" fill="#2a2418"/><circle cx="15" cy="10.5" r="2" fill="#2a2418"/><path d="M12 13l-1 2h2z" fill="#2a2418"/><path d="M10 18v2M12 18v2M14 18v2" stroke="#2a2418" stroke-width="1"/>' },
  ];
  const markSvg = (i, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24">${MARKS[i].svg}</svg>`;

  /** Wiertło (viewBox 100×210): obudowa z rogami, kołnierz i świder ze spiralą. */
  function drillSvg(i) {
    const id = `dr${i}`;
    let stripes = '';
    for (let k = -3; k < 10; k++) stripes += `<path d="M10 ${118 + k * 16}L90 ${102 + k * 16}v8L10 ${126 + k * 16}z" fill="#1e2230" opacity=".45"/>`;
    return `<svg viewBox="0 0 100 210" class="dr-svg"><defs>
      <linearGradient id="${id}m" x1="0" x2="1"><stop offset="0" stop-color="#5a6478"/><stop offset=".45" stop-color="#d8dee8"/><stop offset="1" stop-color="#3a4252"/></linearGradient>
      <linearGradient id="${id}b" x1="0" x2="1"><stop offset="0" stop-color="#7a1a0c"/><stop offset=".5" stop-color="#ff7a2a"/><stop offset="1" stop-color="#5a0a06"/></linearGradient>
      <clipPath id="${id}c"><path d="M12 104h76L52 206h-4z"/></clipPath></defs>
      <path d="M22 18q-14-10-12-18q8 10 20 12zM78 18q14-10 12-18q-8 10-20 12z" fill="#c41e2e" stroke="#3a0610" stroke-width="2"/>
      <rect x="18" y="10" width="64" height="62" rx="16" fill="url(#${id}m)" stroke="#141820" stroke-width="3"/>
      <circle cx="50" cy="40" r="20" fill="#141820" stroke="${MARKS[i].color}" stroke-width="3.5"/>
      <g transform="translate(36 26) scale(1.17)">${MARKS[i].svg}</g>
      <rect class="dr-collar" x="10" y="76" width="80" height="16" rx="7" fill="#3a4252" stroke="#141820" stroke-width="3"/>
      <rect x="20" y="92" width="60" height="10" fill="#2a303e"/>
      <path d="M12 104h76L52 206h-4z" fill="url(#${id}b)" stroke="#141820" stroke-width="3" stroke-linejoin="round"/>
      <g clip-path="url(#${id}c)"><g class="dr-spiral">${stripes}</g></g>
      <path d="M30 108l20 90" stroke="#fff" stroke-width="3" opacity=".25" stroke-linecap="round"/></svg>`;
  }

  const xs = (v) => `${v.toFixed(2).replace('.', ',')}×`;
  const clampT = (t) => Math.min(1000, Math.max(1.01, Math.round(t * 100) / 100));

  route('drill', (view) => {
    let target = clampT(store.get('drill.target', 2));
    let pick = Math.min(2, Math.max(0, store.get('drill.pick', 0) | 0));
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="seg" id="dr-mode"><button data-m="manual" class="active">Ręcznie</button><button data-m="auto">Auto</button></div>
          ${G.betField('dr-bet', store.get('bet.drill', 1))}
          <div class="field" style="margin:0"><label for="dr-target">Mnożnik docelowy</label>
            <div class="input-wrap"><input class="input" id="dr-target" type="number" inputmode="decimal" step="0.01" min="1.01" max="1000"><span class="suffix muted" style="font-weight:700">×</span></div></div>
          <div class="field" style="margin:0"><label for="dr-chance">Szansa wygranej</label>
            <div class="input-wrap"><input class="input" id="dr-chance" type="number" inputmode="decimal" step="0.01" min="0.01" max="98.02"><span class="suffix muted" style="font-weight:700">%</span></div></div>
          <div class="field" style="margin:0"><label>Twoje wiertło</label>
            <div class="dr-pick" id="dr-pick">${MARKS.map((m, i) => `<button type="button" data-p="${i}" title="${m.name}">${markSvg(i)}</button>`).join('')}</div></div>
          <div id="dr-auto" class="hidden"><div class="field" style="margin:0"><label for="dr-count">Liczba wierceń</label>
            <select class="select" id="dr-count">${[10, 25, 50, 100, 0].map((n) => `<option value="${n}">${n === 0 ? '∞ (do zatrzymania)' : n}</option>`).join('')}</select></div></div>
          <button class="btn btn-green btn-lg btn-block" id="dr-go">${I.flame}Wierć</button>
          <div class="profit-line"><span>Wygrana przy trafieniu</span><span id="dr-profit"></span></div>
          <label class="check"><input type="checkbox" id="dr-fast"> Szybkie animacje</label>
          <div class="stat-pill hidden" id="dr-autostat"><span class="muted">Auto</span><span id="dr-autoinfo"></span></div>
          <p class="dim" style="font-size:13px;margin:0">Trzy wiertła wiercą w głąb piekła i każde staje na losowym mnożniku. Wybierz swoje wiertło i cel –
            jeśli dowierci się co najmniej do celu, wygrywasz <b>cel × stawka</b>. Szansa = 99% / cel, przewaga kasyna 1%, maks. 1000×.</p>
        </div>
        <div class="game-stage dr-stage" id="dr-stage">
          <div class="recent-results"></div>
          <div class="dr-pit" id="dr-pit">
            ${MARKS.map((m, i) => `<div class="dr-col" data-i="${i}">
              <div class="dr-pill" id="dr-v${i}">1,00×</div>
              <div class="dr-shaft"><div class="dr-hole"></div><div class="dr-line"><span></span></div><div class="dr-drill">${drillSvg(i)}</div><div class="dr-dust"></div></div>
            </div>`).join('')}
          </div>
        </div>
      </div>
      ${G.gameFooter('Diabelskie Wiertła', 'drill')}`;

    const getBet = G.wireBet(view, 'dr-bet', 'drill');
    const tIn = $('#dr-target'), cIn = $('#dr-chance'), btn = $('#dr-go'), stage = $('#dr-stage'), fast = $('#dr-fast');
    fast.checked = store.get('drill.fast', false);
    fast.onchange = () => store.set('drill.fast', fast.checked);
    let alive = true, busy = false, mode = 'manual', auto = null, raf = 0;
    const timers = [];
    // oprawa (iskry spod świdra, żar, linia celu, pył, fontanna przy wygranej) – tylko przy włączonych efektach
    let X = null, lastUser = null;          // lastUser: saldo z serwera, gdy animacja jeszcze trwa
    if (typeof FX !== 'undefined' && FX.level() !== 'off') FX.game('drill').then((m) => { if (m && alive) X = m.createDrill({ stage: $('#dr-stage'), fast: () => fast.checked }); }).catch(() => {});
    onLeave(() => { alive = false; auto = null; cancelAnimationFrame(raf); timers.forEach(clearTimeout); X?.reset(); if (lastUser) setUser(lastUser); });
    const wait = (ms) => new Promise((res) => timers.push(setTimeout(res, ms)));

    // ── cel, szansa, wybór wiertła ──
    function sync(skip) {
      target = clampT(target);
      store.set('drill.target', target); store.set('drill.pick', pick);
      if (skip !== 'target') tIn.value = target.toFixed(2);
      if (skip !== 'chance') cIn.value = (99 / target).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
      $('#dr-profit').innerHTML = amt(Math.floor(getBet() * target));
      $$('#dr-pick button').forEach((b) => b.classList.toggle('active', +b.dataset.p === pick));
      $$('.dr-col', view).forEach((c) => c.classList.toggle('mine', +c.dataset.i === pick));
      placeLines();
    }
    tIn.oninput = () => { const v = +tIn.value; if (v >= 1.01 && v <= 1000) { target = v; sync('target'); } };
    tIn.onchange = () => sync();
    cIn.oninput = () => { const c = +cIn.value; if (c > 0 && c <= 98.02) { target = 99 / c; sync('chance'); } };
    cIn.onchange = () => sync();
    $('#dr-bet').addEventListener('input', () => sync()); $$('.ig-btn', view).forEach((b) => b.addEventListener('click', () => sync()));
    $$('#dr-pick button').forEach((b) => (b.onclick = () => { if (busy || auto) return; pick = +b.dataset.p; sync(); }));
    $$('.dr-col', view).forEach((c) => (c.onclick = () => { if (busy || auto) return; pick = +c.dataset.i; sync(); }));

    // ── głębokość: logarytm mnożnika; dno szybu = 4× cel ──
    const depth = (m) => Math.min(1, Math.log(Math.max(1, m)) / Math.log(4 * target));
    const geo = (col) => { const sh = $('.dr-shaft', col), dr = $('.dr-drill', col); return { travel: sh.clientHeight - dr.clientHeight - 6, dh: dr.clientHeight }; };
    function placeDrill(col, m) {
      const { travel } = geo(col);
      $('.dr-drill', col).style.transform = `translateY(${depth(m) * travel}px)`;
      $('.dr-hole', col).style.height = `${depth(m) * travel + 20}px`;
    }
    function placeLines() {
      $$('.dr-col', view).forEach((col) => {
        const { travel, dh } = geo(col);
        const ln = $('.dr-line', col);
        ln.style.top = `${depth(target) * travel + dh}px`;
        $('span', ln).textContent = xs(target);
      });
    }
    function reset() {
      X?.reset();
      $$('.dr-col', view).forEach((col, i) => {
        col.classList.remove('won', 'lost', 'done', 'dig', 'pass');
        $(`#dr-v${i}`).textContent = '1,00×';
        placeDrill(col, 1);
      });
    }

    /** Animacja wiercenia: każde wiertło zwalnia w skali logarytmicznej i staje na swoim wyniku. */
    function dig(results) {
      return new Promise((resolve) => {
        const per = fast.checked ? 300 : 650;                    // ms na podwojenie mnożnika
        let dur = results.map((m) => per * Math.log2(Math.max(1, m)));
        const longest = Math.max(...dur), cap = fast.checked ? 1300 : 2800;
        if (longest > cap) dur = dur.map((d) => (d * cap) / longest);
        const cols = $$('.dr-col', view), t0 = performance.now(), done = [false, false, false];
        let lastTick = 0;
        cols.forEach((c, i) => { if (results[i] > 1) c.classList.add('dig'); });
        const frame = (now) => {
          if (!alive) return resolve();
          const t = now - t0;
          results.forEach((m, i) => {
            if (done[i]) return;
            const f = dur[i] ? Math.min(1, t / dur[i]) : 1;
            const cur = f >= 1 ? m : Math.exp(Math.log(m) * f);
            $(`#dr-v${i}`).textContent = xs(Math.floor(cur * 100) / 100);
            placeDrill(cols[i], cur);
            if (i === pick && cur >= target && !cols[i].classList.contains('pass')) { cols[i].classList.add('pass'); X?.pass(i); }
            if (f >= 1) { done[i] = true; cols[i].classList.remove('dig'); cols[i].classList.add('done'); Sound.play('reelStop'); X?.stop(i, depth(m)); }
            else if (m > 1) X?.dig(i, depth(cur), now);
          });
          if (now - lastTick > 90 && done.some((d) => !d)) { lastTick = now; Sound.play('tick', 0.6); }
          if (done.every(Boolean)) return resolve();
          raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
      });
    }

    async function play() {
      const bet = getBet();
      let r;
      try { r = await api('/games/drill', { amount: bet / 100, target, pick }); }
      catch (e) { toast(e.message, 'err'); return null; }
      if (!alive) return null;
      showBalance(r.user.balance - r.payout);
      lastUser = r.user;                    // wyjście w trakcie wiercenia – pokażemy prawdziwe saldo
      G.clearPop(stage);
      reset();
      Sound.play('launch');
      await dig(r.results);
      if (!alive) return null;
      const mine = $$('.dr-col', view)[r.pick];
      mine.classList.add(r.won ? 'won' : 'lost');
      setUser(r.user); lastUser = null;
      X?.result(r.pick, r.won, r.target);
      G.resultPop(stage, r.won ? { mult: r.target, payout: r.payout, kind: 'win', bet: r.bet } : { mult: 0, payout: 0, kind: 'lose', note: `${MARKS[r.pick].name}: ${xs(r.results[r.pick])}` });
      G.pushRecent(stage, xs(r.results[r.pick]), r.won);
      return r;
    }

    function setBtns() {
      if (auto) { btn.className = 'btn btn-red btn-lg btn-block'; btn.innerHTML = 'Zatrzymaj auto'; btn.disabled = false; }
      else { btn.className = 'btn btn-green btn-lg btn-block'; btn.innerHTML = mode === 'auto' ? `${I.flame}Start auto` : `${I.flame}Wierć`; btn.disabled = busy; }
      [tIn, cIn, $('#dr-bet'), $('#dr-count')].forEach((e) => (e.disabled = busy || !!auto));
      $$('#dr-mode button, #dr-pick button', view).forEach((e) => (e.disabled = busy || !!auto));
    }
    $$('#dr-mode button').forEach((b) => (b.onclick = () => {
      mode = b.dataset.m;
      $$('#dr-mode button').forEach((x) => x.classList.toggle('active', x === b));
      $('#dr-auto').classList.toggle('hidden', mode !== 'auto');
      setBtns();
    }));
    async function runAuto() {
      const total = +$('#dr-count').value, st = { done: 0, profit: 0 };
      const info = () => { $('#dr-autoinfo').innerHTML = `${st.done}${total ? ' / ' + total : ''} · bilans <span class="${st.profit >= 0 ? 'pos' : 'neg'}">${st.profit >= 0 ? '+' : ''}${fmt(st.profit)}</span>`; };
      auto = st; $('#dr-autostat').classList.remove('hidden'); setBtns();
      while (auto && alive && (!total || st.done < total)) {
        info();
        busy = true;
        let r;
        try { r = await play(); } finally { busy = false; }
        if (!r) break;
        st.done++; st.profit += r.payout - r.bet;
        info();
        await wait(fast.checked ? 250 : 600);
      }
      if (alive) toast(`Auto zakończone: ${st.done} wierceń, bilans ${st.profit >= 0 ? '+' : ''}${fmt(st.profit)} ŻK`, 'ok');
      auto = null; if (alive) setBtns();
    }
    btn.onclick = async () => {
      if (!requireLogin()) return;
      if (auto) { auto = null; btn.disabled = true; btn.innerHTML = 'Zatrzymuję…'; return; }
      if (busy) return;
      if (mode === 'auto') { runAuto(); return; }
      busy = true; setBtns();
      try { await play(); } finally { busy = false; if (alive) setBtns(); }
    };
    const onResize = () => { if (!busy) { placeLines(); $$('.dr-col', view).forEach((c, i) => placeDrill(c, 1)); } else placeLines(); };
    window.addEventListener('resize', onResize);
    onLeave(() => window.removeEventListener('resize', onResize));
    sync();
    requestAnimationFrame(() => { if (alive) { reset(); placeLines(); } });
    setBtns();
  });

  window.Drill = { drillSvg, MARKS };
})();
