/* Diabełskie Kasyno – „Piekielna Przeprawa”: koziołek przechodzi pas po pasie przez piekielną ulicę.
   Każdy przebyty pas podnosi mnożnik, wózek na pasie kończy grę. Wypłata w dowolnej chwili.
   Przebieg losuje baza przy starcie (dk_cross_start); tutaj tylko animacja. Grafika: własne rysunki SVG. */
'use strict';

(() => {
  const { I, api, toast, fmt, amt, $, $$, route, onLeave, setUser, requireLogin, state } = App;
  const G = Games;
  const store = G.store;

  const DIFFS = {
    easy: { name: 'Łatwy', lanes: 20, p0: 40, dp: 10 },
    medium: { name: 'Średni', lanes: 20, p0: 120, dp: 15 },
    hard: { name: 'Trudny', lanes: 16, p0: 200, dp: 20 },
    expert: { name: 'Ekspert', lanes: 12, p0: 300, dp: 30 },
  };
  /** Mnożniki jak kasyno.cross_mults: ⌊0,99 / Π(1 − p_i) · 100⌋ / 100. */
  function mults(diff) {
    const d = DIFFS[diff], out = [];
    let sv = 1;
    for (let i = 1; i <= d.lanes; i++) { sv *= (1000 - (d.p0 + (i - 1) * d.dp)) / 1000; out.push(Math.floor((0.99 / sv) * 100 + 1e-9) / 100); }
    return out;
  }
  const xs = (v) => `${Number(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×`;

  // ───────── grafika ─────────
  const GOAT = `<svg viewBox="0 0 90 90" class="cx-goat-svg" aria-hidden="true">
    <g class="cx-tail"><path d="M14 46q-10-4-8-14q3 6 9 7" fill="none" stroke="#3a1a24" stroke-width="3" stroke-linecap="round"/><path d="M4 30l4-6 3 7z" fill="#d1153a"/></g>
    <g class="cx-legs-b" stroke-linecap="round"><path d="M24 62v16M32 64v14" stroke="#3a2a2a" stroke-width="5"/><path d="M22 79h5M30 79h5" stroke="#1a1014" stroke-width="4"/></g>
    <g class="cx-legs-f" stroke-linecap="round"><path d="M46 64v14M54 62v16" stroke="#3a2a2a" stroke-width="5"/><path d="M44 79h5M52 79h5" stroke="#1a1014" stroke-width="4"/></g>
    <g class="cx-torso"><ellipse cx="38" cy="52" rx="24" ry="17" fill="#ece6da" stroke="#3a2a2a" stroke-width="2.5"/>
    <path d="M24 46q6 4 4 12M36 44q6 5 3 13M48 46q5 4 3 11" stroke="#cfc6b4" stroke-width="3" fill="none" stroke-linecap="round"/></g>
    <g class="cx-head"><path d="M58 30q-4-16 6-24q-2 10 4 18z" fill="#b3122e" stroke="#4a0610" stroke-width="2"/>
      <path d="M70 30q2-16 14-20q-6 9-6 19z" fill="#b3122e" stroke="#4a0610" stroke-width="2"/>
      <path d="M54 34q4-8 16-8q14 0 14 14q0 8-6 12l-4 10q-2 4-6 2l-4-10q-8-4-10-20z" fill="#f3eee4" stroke="#3a2a2a" stroke-width="2.5"/>
      <path d="M52 36q-8-2-10 4q6 2 12 0z" fill="#e3d9c6" stroke="#3a2a2a" stroke-width="2"/>
      <g class="cx-eyes"><ellipse cx="66" cy="38" rx="3.6" ry="4.2" fill="#fff6b0" stroke="#2a1014" stroke-width="1.5"/><ellipse cx="78" cy="38" rx="3.6" ry="4.2" fill="#fff6b0" stroke="#2a1014" stroke-width="1.5"/>
      <rect x="64.6" y="36" width="2.8" height="4.4" rx="1" fill="#2a1014"/><rect x="76.6" y="36" width="2.8" height="4.4" rx="1" fill="#2a1014"/></g>
      <path d="M62 31l7 3M82 31l-7 3" stroke="#2a1014" stroke-width="2.2" stroke-linecap="round"/>
      <ellipse cx="72" cy="50" rx="5" ry="3" fill="#e8a6a6"/><path d="M70 50h.1M74 50h.1" stroke="#5a2020" stroke-width="2" stroke-linecap="round"/>
      <path d="M68 60q4 10 2 16q-4-6-6-12z" fill="#d9cfbb" stroke="#3a2a2a" stroke-width="1.5"/></g></svg>`;
  const CAR_COLORS = [['#d1153a', '#6a0a1c'], ['#7c3aed', '#2e1065'], ['#ff7a1a', '#7a2a06'], ['#14b8a6', '#0b4a44'], ['#e8e2cf', '#5a5040']];
  function carSvg(k) {
    const [c, d] = CAR_COLORS[k % CAR_COLORS.length];
    return `<svg viewBox="0 0 60 104" class="cx-car-svg" aria-hidden="true">
      <path class="cx-fire" d="M18 12q-4-8 2-12q0 6 4 6q-2-6 4-8q-1 7 3 9q0-5 5-6q-2 6 2 9q3-3 4-8q5 8-2 12z" fill="#ff7a1a"/><path class="cx-fire" d="M24 12q0-5 4-7q0 4 3 5q1-3 4-4q0 5-3 7z" fill="#ffd23d"/>
      <rect x="6" y="10" width="48" height="90" rx="14" fill="${c}" stroke="${d}" stroke-width="3"/>
      <rect x="2" y="22" width="7" height="18" rx="3" fill="#161820"/><rect x="51" y="22" width="7" height="18" rx="3" fill="#161820"/>
      <rect x="2" y="70" width="7" height="18" rx="3" fill="#161820"/><rect x="51" y="70" width="7" height="18" rx="3" fill="#161820"/>
      <path d="M14 24q16-8 32 0v14H14z" fill="#1a1d28" opacity=".85"/><rect x="14" y="44" width="32" height="20" rx="4" fill="${d}" opacity=".55"/>
      <path d="M12 68q18 6 36 0l-2 12q-16 4-32 0z" fill="#1a1d28" opacity=".85"/>
      <path d="M18 46l-4-8 7 4zM42 46l4-8-7 4z" fill="#ffd23d"/>
      <ellipse cx="16" cy="95" rx="6" ry="4" fill="#fff6b0"/><ellipse cx="44" cy="95" rx="6" ry="4" fill="#fff6b0"/>
      <path d="M10 99l-6 18h24l-6-18zM38 99l-6 18h24l-6-18z" fill="#fff6b0" opacity=".18"/></svg>`;
  }
  const GRATE = `<svg viewBox="0 0 64 40" class="cx-grate-svg" aria-hidden="true"><ellipse cx="32" cy="22" rx="30" ry="17" fill="#0d0f15"/>
    <ellipse cx="32" cy="20" rx="28" ry="16" fill="#3a3f4c" stroke="#1a1d26" stroke-width="2"/><ellipse cx="32" cy="20" rx="21" ry="11" fill="#262a35"/>
    <path d="M22 13v14M28 11v18M34 11v18M40 13v14" stroke="#4e5464" stroke-width="3" stroke-linecap="round"/></svg>`;
  const GATE = `<svg viewBox="0 0 80 120" class="cx-gate-svg" aria-hidden="true">
    <rect x="8" y="20" width="10" height="100" fill="#3a1a24" stroke="#120609" stroke-width="2"/><rect x="62" y="20" width="10" height="100" fill="#3a1a24" stroke="#120609" stroke-width="2"/>
    <path d="M2 22q38-20 76 0v8q-38-16-76 0z" fill="#b3122e" stroke="#4a0610" stroke-width="2"/><rect x="14" y="36" width="52" height="7" fill="#6a1020"/>
    <path d="M10 18q-4-10 2-16q0 8 6 10zM70 18q4-10-2-16q0 8-6 10z" fill="#ff7a1a"/>
    <path d="M30 56h20l-4 12h-12z" fill="#f6c544" stroke="#5a3a06" stroke-width="2"/><text x="40" y="88" text-anchor="middle" font-size="12" font-weight="900" fill="#f6c544" font-family="system-ui">META</text></svg>`;
  const SKULL = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c-5 0-8 3-8 7 0 3 2 4 3 5v3h10v-3c1-1 3-2 3-5 0-4-3-7-8-7z" fill="#f1e7d6"/><circle cx="9" cy="10.5" r="2" fill="#2a0a14"/><circle cx="15" cy="10.5" r="2" fill="#2a0a14"/><path d="M12 13l-1 2h2z" fill="#2a0a14"/></svg>`;

  route('cross', (view) => {
    let diff = DIFFS[store.get('cross.diff', 'medium')] ? store.get('cross.diff', 'medium') : 'medium';
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="seg" id="cx-mode"><button data-m="manual" class="active">Ręcznie</button><button data-m="auto">Auto</button></div>
          ${G.betField('cx-bet', store.get('bet.cross', 1))}
          <div class="field" style="margin:0"><label for="cx-diff">Poziom trudności</label>
            <select class="select" id="cx-diff">${Object.entries(DIFFS).map(([k, d]) => `<option value="${k}">${d.name} – ${d.lanes} pasów, do ${xs(mults(k).at(-1))}</option>`).join('')}</select></div>
          <div id="cx-auto" class="hidden">
            <div class="field" style="margin:0"><label for="cx-goal">Przejdź pasów i wypłać</label>
              <input class="input" id="cx-goal" type="number" inputmode="numeric" min="1" step="1"></div>
            <div class="field" style="margin:0"><label for="cx-count">Liczba gier</label>
              <select class="select" id="cx-count">${[10, 25, 50, 100, 0].map((n) => `<option value="${n}">${n === 0 ? '∞ (do zatrzymania)' : n}</option>`).join('')}</select></div>
          </div>
          <button class="btn btn-green btn-lg btn-block" id="cx-go">${I.play}Graj</button>
          <button class="btn btn-blue btn-lg btn-block hidden" id="cx-step">Idź dalej</button>
          <div class="field" style="margin:0">
            <label><span>Wypłata teraz (<span id="cx-mult">1,00×</span>)</span><span class="dim" id="cx-next"></span></label>
            <div class="stat-pill"><span id="cx-profit">${amt(0)}</span></div>
          </div>
          <label class="check"><input type="checkbox" id="cx-fast"> Szybkie animacje</label>
          <div class="stat-pill hidden" id="cx-autostat"><span class="muted">Auto</span><span id="cx-autoinfo"></span></div>
          <p class="dim" style="font-size:13px;margin:0">Przeprowadź koziołka przez piekielną ulicę. Każdy przebyty pas podnosi mnożnik, ale piekielny wózek
            kończy grę. Kolejne pasy są coraz groźniejsze. Wypłać w dowolnej chwili. Przewaga kasyna: 1%.</p>
        </div>
        <div class="game-stage cx-stage" id="cx-stage">
          <div class="recent-results"></div>
          <div class="cx-road" id="cx-road"><div class="cx-track" id="cx-track"></div></div>
        </div>
      </div>
      ${G.gameFooter('Piekielna Przeprawa', 'cross')}`;

    const getBet = G.wireBet(view, 'cx-bet', 'cross');
    const diffSel = $('#cx-diff'), go = $('#cx-go'), stepBtn = $('#cx-step'), stage = $('#cx-stage'), road = $('#cx-road'), track = $('#cx-track');
    const fast = $('#cx-fast'), goalIn = $('#cx-goal');
    diffSel.value = diff;
    // szybkie animacje: własny przełącznik gry, a dopóki gracz go nie ruszy – ustawienie z profilu
    fast.checked = typeof FX !== 'undefined' ? FX.fast('dk.cross.fast') : store.get('cross.fast', false);
    fast.onchange = () => store.set('cross.fast', fast.checked);
    goalIn.value = store.get('cross.goal', 3);

    let game = null, busy = false, mode = 'manual', auto = null, alive = true, pos = 0, trafficT = 0, LW = 120, CW = 110;
    const timers = [];
    const wait = (ms) => new Promise((res) => timers.push(setTimeout(res, ms)));
    onLeave(() => { alive = false; auto = null; clearInterval(trafficT); timers.forEach(clearTimeout); window.removeEventListener('resize', onResize); });
    const running = () => game?.status === 'running';
    // oprawa (js/fx/games/cross.js: mnożnik na pasie, iskry, żar ulicy, wybuch, meta); bez niej – dotychczasowe animacje
    let X = null;
    if (typeof FX !== 'undefined') FX.game('cross').then((m) => { if (m && alive) { X = m.createCross({ stage, road, pill: $('#cx-profit').parentElement }); X.heat(game?.step || 0, mults(diff).length); } });
    const T = (ms) => (fast.checked ? Math.round(ms * 0.5) : ms);

    // ───────── ulica ─────────
    function build() {
      const m = mults(diff);
      LW = road.clientWidth < 560 ? 92 : 120;
      CW = road.clientWidth < 560 ? 80 : 110;
      track.style.setProperty('--lw', LW + 'px');
      track.style.setProperty('--cw', CW + 'px');
      track.innerHTML = `<div class="cx-curb start"><div class="cx-lamp"></div></div>
        ${m.map((x, i) => `<div class="cx-lane" data-i="${i + 1}"><div class="cx-bar"></div><div class="cx-cars"></div>
          <div class="cx-spot"><div class="cx-grate">${GRATE}</div><div class="cx-x">${xs(x)}</div></div></div>`).join('')}
        <div class="cx-curb end">${GATE}</div>
        <div class="cx-goat" id="cx-goat"><div class="cx-shadow"></div><div class="cx-goat-body">${GOAT}</div></div>`;
      track.style.width = `${CW * 2 + LW * m.length}px`;
      placeGoat(pos, false);
    }
    const goatX = (p) => (p === 0 ? CW / 2 : p > mults(diff).length ? CW * 1.5 + LW * mults(diff).length : CW + LW * (p - 0.5));
    let jumpAnims = [];
    /** Skok kozła: przysiad → wybicie (rozciągnięcie) → łuk w powietrzu z podkulonymi nogami → lądowanie (zgniecenie) i kurz.
        Zwraca czas trwania skoku w ms (0 bez animacji). */
    function jump(goat, dx) {
      const D = T(480), o = { duration: D, easing: 'linear' };
      const body = $('.cx-goat-body', goat), sh = $('.cx-shadow', goat), f = $('.cx-legs-f', goat), b = $('.cx-legs-b', goat);
      jumpAnims.push(goat.animate([
        { transform: `translateX(${dx}px)`, offset: 0 },
        { transform: `translateX(${dx}px)`, offset: 0.2, easing: 'cubic-bezier(.3,.15,.45,1)' },
        { transform: 'translateX(0)', offset: 0.8 },
        { transform: 'translateX(0)', offset: 1 }], o));
      jumpAnims.push(body.animate([
        { transform: 'none', offset: 0 },
        { transform: 'translateY(3px) scale(1.12, .8) rotate(2deg)', offset: 0.18, easing: 'cubic-bezier(.2,.6,.4,1)' },
        { transform: 'translateY(-16px) scale(.9, 1.14) rotate(-10deg)', offset: 0.3, easing: 'cubic-bezier(.2,.6,.4,1)' },
        { transform: 'translateY(-46px) scale(1, 1) rotate(-3deg)', offset: 0.52, easing: 'cubic-bezier(.5,0,.8,.4)' },
        { transform: 'translateY(-14px) scale(.96, 1.06) rotate(7deg)', offset: 0.72, easing: 'cubic-bezier(.5,0,.9,.6)' },
        { transform: 'translateY(3px) scale(1.16, .8) rotate(0deg)', offset: 0.82, easing: 'ease-out' },
        { transform: 'translateY(-4px) scale(.96, 1.05)', offset: 0.92, easing: 'ease-in-out' },
        { transform: 'none', offset: 1 }], o));
      jumpAnims.push(sh.animate([
        { transform: 'scale(1)', opacity: 1, offset: 0 },
        { transform: 'scale(1.15)', opacity: 1, offset: 0.18 },
        { transform: 'scale(.5)', opacity: 0.45, offset: 0.52 },
        { transform: 'scale(1.2)', opacity: 1, offset: 0.82 },
        { transform: 'scale(1)', opacity: 1, offset: 1 }], o));
      jumpAnims.push(f.animate([
        { transform: 'none', offset: 0 }, { transform: 'rotate(6deg)', offset: 0.18 }, { transform: 'rotate(-55deg)', offset: 0.34 },
        { transform: 'rotate(-40deg)', offset: 0.6 }, { transform: 'rotate(-12deg)', offset: 0.76 }, { transform: 'none', offset: 0.84 }, { transform: 'none', offset: 1 }], o));
      jumpAnims.push(b.animate([
        { transform: 'none', offset: 0 }, { transform: 'rotate(-6deg)', offset: 0.18 }, { transform: 'rotate(50deg)', offset: 0.32 },
        { transform: 'rotate(35deg)', offset: 0.6 }, { transform: 'rotate(10deg)', offset: 0.76 }, { transform: 'none', offset: 0.84 }, { transform: 'none', offset: 1 }], o));
      // kurz spod kopyt przy lądowaniu
      for (const [x, dir] of [[28, -1], [66, 1], [46, 0]]) {
        const d = document.createElement('i');
        d.className = 'cx-dust';
        d.style.left = x + '%';
        goat.appendChild(d);
        const a = d.animate([
          { transform: 'translate(-50%, 0) scale(.4)', opacity: 1 },
          { transform: `translate(calc(-50% + ${dir * 26}px), -12px) scale(1.6)`, opacity: 0 }],
        { duration: T(460), delay: D * 0.8, easing: 'ease-out' });
        a.onfinish = a.oncancel = () => d.remove();
        jumpAnims.push(a);
      }
      return D;
    }
    function placeGoat(p, anim = true) {
      const goat = $('#cx-goat');
      if (!goat) return 0;
      const to = goatX(p), from = parseFloat(goat.style.left);
      jumpAnims.forEach((a) => a.cancel()); jumpAnims = [];
      goat.style.transition = 'none';
      goat.style.left = `${to}px`;
      const D = anim && Number.isFinite(from) && Math.abs(to - from) > 1 ? jump(goat, from - to) : 0;
      const max = Math.max(0, track.offsetWidth - road.clientWidth);
      const off = Math.min(max, Math.max(0, goatX(p) - road.clientWidth * 0.38));
      track.style.transition = anim ? `transform ${T(420)}ms ease` : 'none';
      track.style.transform = `translateX(${-off}px)`;
      return D;
    }
    function paint() {
      const step = game ? game.step : 0, over = game && game.status !== 'running';
      $$('.cx-lane', track).forEach((l) => {
        const i = +l.dataset.i;
        l.classList.toggle('passed', i <= step && !(game?.status === 'lost' && i === step));
        l.classList.toggle('next', running() && i === step + 1);
        l.classList.toggle('doom', !!over && game.status === 'cashed' && game.crash === i);
        l.classList.toggle('dead', game?.status === 'lost' && i === step);
      });
      const m = game && game.status !== 'lost' ? Number(game.multiplier) : 1;
      $('#cx-mult').textContent = xs(m);
      $('#cx-profit').innerHTML = amt(game && game.status !== 'lost' && step > 0 ? Math.floor(game.bet * m) : 0);
      const all = mults(diff);
      $('#cx-next').textContent = running() && step < all.length ? `następny: ${xs(all[step])}` : '';
      setBtns();
    }
    function setBtns() {
      const run = running();
      if (auto) {
        go.className = 'btn btn-red btn-lg btn-block'; go.innerHTML = 'Zatrzymaj auto'; go.disabled = false;
        stepBtn.classList.add('hidden');
      } else if (run) {
        go.className = 'btn btn-orange btn-lg btn-block';
        go.innerHTML = game.step > 0 ? `Wypłać ${amt(Math.floor(game.bet * Number(game.multiplier)))}` : 'Wypłać';
        go.disabled = busy || game.step === 0;
        stepBtn.classList.remove('hidden'); stepBtn.disabled = busy;
      } else {
        go.className = 'btn btn-green btn-lg btn-block';
        go.innerHTML = `${I.play}${mode === 'auto' ? 'Start auto' : 'Graj'}`; go.disabled = busy;
        stepBtn.classList.add('hidden');
      }
      const lock = run || busy || !!auto;
      diffSel.disabled = lock; $('#cx-bet').disabled = lock; goalIn.disabled = lock; $('#cx-count').disabled = lock;
      $$('#cx-mode button', view).forEach((b) => (b.disabled = lock));
    }

    // ───────── ruch uliczny (ozdobny – nigdy na pasie koziołka ani na następnym) ─────────
    function spawnCar(lane, ms) {
      const box = $(`.cx-lane[data-i="${lane}"] .cx-cars`, track);
      if (!box) return null;
      const car = document.createElement('div');
      car.className = 'cx-car';
      car.innerHTML = carSvg(Math.floor(Math.random() * 5));
      box.append(car);
      if (ms) {
        const h = road.clientHeight;
        car.animate([{ transform: 'translateY(-130px)' }, { transform: `translateY(${h + 20}px)` }], { duration: ms, easing: 'linear' }).onfinish = () => car.remove();
      }
      return car;
    }
    function traffic() {
      if (!alive || document.hidden) return;
      const n = mults(diff).length, step = game ? game.step : 0;
      const from = running() ? step + 2 : game && game.status === 'lost' ? 1 : 1;
      const free = [];
      for (let i = from; i <= n; i++) if (!(game && i <= step) && !$(`.cx-lane[data-i="${i}"] .cx-car`, track)) free.push(i);
      if (!free.length) return;
      spawnCar(free[Math.floor(Math.random() * free.length)], 900 + Math.random() * 1100);
    }
    trafficT = setInterval(traffic, 420);

    // ───────── akcje ─────────
    async function call(path, body) {
      try { return await api(path, body); } catch (e) { toast(e.message, 'err'); return null; }
    }
    async function start() {
      const r = await call('/games/cross/start', { amount: getBet() / 100, difficulty: diff });
      if (!r || !alive) return null;
      setUser(r.user);
      G.clearPop(stage);
      game = r.game; pos = 0;
      $$('.cx-car', track).forEach((c) => c.remove());
      const goat = $('#cx-goat'); goat.classList.remove('hit', 'won');
      placeGoat(0, false); paint();
      X?.heat(0, 1);
      Sound.play('chip');
      return r;
    }
    async function step() {
      const r = await call('/games/cross/step', {});
      if (!r || !alive) return null;
      game = r.game;
      // nikt nie przejedzie pasa, na który właśnie wchodzi koziołek
      $$(`.cx-lane[data-i="${game.step}"] .cx-car`, track).forEach((c) => c.remove());
      pos = game.step;
      const D = placeGoat(pos);
      Sound.play('click');
      await wait(D || T(320));
      if (!alive) return r;
      if (game.status === 'lost') await crash(game.step, r);
      else {
        paint();
        X?.land($(`.cx-lane[data-i="${game.step}"]`, track), { step: game.step, lanes: mults(diff).length });
        Sound.play('gem', game.step);
        if (game.status === 'cashed') await finish(r, true);
      }
      return r;
    }
    async function crash(lane, r) {
      const car = spawnCar(lane, 0);
      const goat = $('#cx-goat'), y = road.clientHeight / 2 - 120;
      Sound.play('launch');
      await car.animate([{ transform: 'translateY(-140px)' }, { transform: `translateY(${y}px)` }], { duration: T(360), easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {});
      if (!alive) return;
      goat.classList.add('hit');
      Sound.play('bomb');
      if (!X?.crash(goat)) { stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake'); }
      car.animate([{ transform: `translateY(${y}px)` }, { transform: `translateY(${road.clientHeight + 40}px)` }], { duration: T(500), easing: 'ease-out', fill: 'forwards' }).onfinish = () => car.remove();
      paint();
      setUser(r.user);
      G.pushRecent(stage, '0,00×', false);
      G.resultPop(stage, { mult: 0, payout: 0, kind: 'lose', note: `Wózek na pasie ${lane}` });
    }
    async function finish(r, end) {
      setUser(r.user);
      paint();
      if (end) { await wait(T(120)); pos = game.lanes + 1; await wait(placeGoat(pos)); if (!alive) return; X?.gate($('.cx-curb.end', track)); }
      $('#cx-goat').classList.add('won');
      // po wypłacie przed metą: przez pas, na którym czekał wózek, przejeżdża wózek (wynik ustalony od startu)
      if (!end && X && game.crash) timers.push(setTimeout(() => { if (alive && !running()) spawnCar(game.crash, T(1100)); }, T(350)));
      G.resultPop(stage, { mult: Number(game.multiplier), payout: game.payout, kind: 'win' });
      G.pushRecent(stage, xs(game.multiplier), true);
      if (!end) Sound.play('cashout');
    }
    async function cashout() {
      const r = await call('/games/cross/cashout', {});
      if (!r || !alive) return null;
      game = r.game;
      await finish(r, false);
      return r;
    }
    async function guarded(fn) {
      if (busy) return null;
      busy = true; setBtns();
      try { return await fn(); } finally { busy = false; if (alive) setBtns(); }
    }

    go.onclick = async () => {
      if (!requireLogin()) return;
      if (auto) { auto = null; go.disabled = true; go.innerHTML = 'Zatrzymuję…'; return; }
      if (running()) return guarded(cashout);
      if (mode === 'auto') return runAuto();
      await guarded(start);
    };
    stepBtn.onclick = () => { if (running()) guarded(step); };
    track.addEventListener('click', (e) => {
      const l = e.target.closest('.cx-lane');
      if (!l || !running() || busy || auto) return;
      if (+l.dataset.i === game.step + 1) guarded(step);
    });
    diffSel.onchange = () => {
      diff = diffSel.value; store.set('cross.diff', diff);
      if (!running()) { game = null; pos = 0; build(); paint(); }
    };
    goalIn.onchange = () => { const n = mults(diff).length; goalIn.value = Math.min(n, Math.max(1, Math.round(+goalIn.value) || 1)); store.set('cross.goal', +goalIn.value); };
    $$('#cx-mode button', view).forEach((b) => (b.onclick = () => {
      mode = b.dataset.m;
      $$('#cx-mode button', view).forEach((x) => x.classList.toggle('active', x === b));
      $('#cx-auto').classList.toggle('hidden', mode !== 'auto');
      setBtns();
    }));

    async function runAuto() {
      goalIn.onchange();
      const total = +$('#cx-count').value, goal = +goalIn.value, st = { done: 0, profit: 0 };
      const info = () => { $('#cx-autoinfo').innerHTML = `${st.done}${total ? ' / ' + total : ''} · bilans <span class="${st.profit >= 0 ? 'pos' : 'neg'}">${st.profit >= 0 ? '+' : ''}${fmt(st.profit)}</span>`; };
      auto = st; $('#cx-autostat').classList.remove('hidden'); setBtns(); info();
      while (auto && alive && (!total || st.done < total)) {
        busy = true;
        let ok = false;
        try {
          if (!(await start())) break;
          while (alive && running() && game.step < goal) { if (!(await step())) break; await wait(T(140)); }
          if (alive && running()) await cashout();
          ok = game && game.status !== 'running';
        } finally { busy = false; }
        if (!ok) break;
        st.done++; st.profit += game.payout - game.bet; info();
        await wait(T(700));
      }
      if (alive) toast(`Auto zakończone: ${st.done} gier, bilans ${st.profit >= 0 ? '+' : ''}${fmt(st.profit)} ŻK`, 'ok');
      auto = null; if (alive) setBtns();
    }

    function onResize() { const p = pos; build(); pos = p; placeGoat(pos, false); paint(); }
    window.addEventListener('resize', onResize);

    build(); paint();
    if (state.user) {
      api('/games/cross').then((r) => {
        if (!alive || !r.game || r.game.status !== 'running') return;
        game = r.game; diff = game.difficulty; diffSel.value = diff; pos = game.step;
        build(); paint();
      }).catch(() => {});
    }
  });

  window.Cross = { DIFFS, mults, GOAT, carSvg };
})();
