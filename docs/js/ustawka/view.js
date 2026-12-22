import * as T from '../../vendor/three/three.module.min.js';
import { squad, simulate, sizes, HZ } from './match.js';
import { venues, arena } from './arenas.js';
import { crowd } from './team.js';
import { observer } from './camera.js';
import { effects, impact } from './effects.js';

const names = ['Bałuty', 'Widzew'];
const seed = () => Math.floor(Math.random() * 4294967296);
function interpolate(match, t, out) {
  const n = t * HZ,
    k = Math.min(Math.floor(n), match.frames.length - 1);
  const a = match.frames[k],
    b = match.frames[k + 1] || a;
  for (let i = 0; i < a.length; i++) {
    Object.assign(out[i], a[i]);
    for (const key of ['x', 'z', 'yaw', 'stride']) out[i][key] += (b[i][key] - a[i][key]) * (n - k);
  }
  return out;
}

export function mount(host) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', {
    antialias: devicePixelRatio === 1 && navigator.hardwareConcurrency >= 8,
    powerPreference: 'high-performance',
  });
  if (!context) throw new Error('WebGL 2 jest niedostępne');
  const renderer = new T.WebGLRenderer({ canvas, context });
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(),
    lens = observer(canvas);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s) => host.querySelector(s);
  const { minBet, maxBet } = Games.limitsFor('ustawka3d');
  host.innerHTML = `
    <div class="us-config">
      <label>Miejscówka<select id="us-venue">${venues.map((v, i) => '<option value="' + i + '">' + v + '</option>').join('')}</select></label>
      <label>Ekipa<select id="us-size">${sizes.map((s) => '<option value="' + s + '">' + s + ' na ' + s + '</option>').join('')}</select></label>
      <label>Twój typ<select id="us-pick">
        <option value="">Bez zakładu</option>
        <option value="0">Bałuty</option>
        <option value="1">Widzew</option>
      </select></label>
      <label>Stawka ŻK<input class="input" type="number" inputmode="decimal" id="us-stake" min="${minBet}" max="${maxBet}" step="0.01" value="${Games.stake.initial('ustawka3d')}" disabled></label>
      <button id="us-reset">Losuj składy</button>
    </div>
    <p id="us-ticket" role="status"></p>
    <div class="us-screen">
      <div class="us-score">
        <div>Bałuty<small>Heniek</small></div><b id="us-a"></b><time></time><b id="us-b"></b><div>Widzew<small>Zdzichu</small></div>
      </div>
      <div class="us-title" role="status"></div>
    </div>
    <div class="us-actions">
      <div class="us-cameras" aria-label="Kamera" role="group">
        <button data-cam="film" aria-pressed="true">Filmowa</button><button data-cam="free" aria-pressed="false">Swobodna</button><button data-cam="top" aria-pressed="false">Z góry</button>
      </div>
      <button id="us-replay" disabled>Powtórka ×0,35</button>
      <button id="us-play"></button>
    </div>
    <p class="us-help" hidden>Obracaj przeciągnięciem lub strzałkami. Przesuwaj z klawiszem Shift albo dwoma palcami. Zbliżaj kółkiem, gestem szczypania lub klawiszami + i −.</p>
    <details><summary>Składy i statystyki</summary><div class="us-list"></div></details>`;
  const screen = $('.us-screen'),
    play = $('#us-play'),
    replay = $('#us-replay'),
    title = $('.us-title');
  const venue = $('#us-venue'),
    size = $('#us-size'),
    reset = $('#us-reset');
  const pick = $('#us-pick'),
    stake = $('#us-stake'),
    ticket = $('#us-ticket');
  let pending = false,
    disposed = false,
    receipt = null,
    open = null; // zakład rozliczony już na serwerze: wynik i saldo gracz widzi dopiero po walce
  function quote() {
    stake.disabled = pending || pick.value === '' || pick.disabled;
    const cents = Math.round(stake.valueAsNumber * 100);
    ticket.textContent =
      pick.value === ''
        ? 'Wybierz ekipę, żeby postawić ŻK, lub uruchom darmową symulację.'
        : 'Każda ekipa ma 50% szans. Kurs 1,98×. ' +
          (stake.validity.valid && cents > 0
            ? 'Możliwa wypłata ze stawką ' + App.fmt(Math.floor((cents * 198) / 100)) + ' ŻK. '
            : '') +
          'Wynik losuje serwer przed walką, niezależnie od statystyk. Zakład znajdziesz w historii jako Ustawka 3D.';
  }
  pick.onchange = () => {
    controls();
    quote();
  };
  stake.oninput = () => {
    Games.stake.set(stake.value);
    quote();
  };
  screen.prepend(canvas);
  canvas.setAttribute('aria-label', 'Ustawka 3D – Bałuty kontra Widzew');
  const fx = effects(scene);
  let disposeArena = arena(scene, 0),
    team,
    models,
    buffer,
    match,
    t = 0,
    running = false,
    slow = false,
    instant = true;
  let stable = 0,
    quality = innerWidth < 700 || navigator.hardwareConcurrency < 8 ? 1 : 2,
    raf,
    last,
    elapsed = 0,
    samples = 0,
    shake = 0,
    dirty = true;
  function resize() {
    const w = screen.clientWidth,
      h = screen.clientHeight;
    if (!w || !h) return;
    const px = Math.min(
      Math.max(1.25, devicePixelRatio),
      Math.sqrt([260000, 650000, 1350000][quality] / (w * h)),
      [0.85, 1.15, 1.65][quality]
    );
    renderer.setSize(Math.round(w * px), Math.round(h * px), false);
    renderer.shadowMap.enabled = quality > 0;
    lens.camera.aspect = w / h;
    lens.camera.updateProjectionMatrix();
    dirty = true;
  }
  const watch = new ResizeObserver(resize);
  watch.observe(screen);
  resize();
  let visible = true;
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    last = 0;
  });
  visibility.observe(screen);
  function controls() {
    const done = match && t >= match.duration;
    const ready = !match || done;
    play.disabled = pending;
    play.textContent = pending
      ? 'Przyjmowanie…'
      : ready
        ? pick.value
          ? 'Postaw na ' + names[+pick.value]
          : 'Symulacja'
        : running
          ? 'Pauza'
          : 'Wznów';
    pick.disabled = pending || !ready;
    stake.disabled = pick.disabled || pick.value === '';
    if (receipt && done) ticket.textContent = receipt;
    if (pending) ticket.textContent = 'Przyjmowanie zakładu…';

    replay.disabled = pending || !match || (!done && !slow);
    size.disabled = reset.disabled = pending || !ready;
    title.textContent = !match
      ? 'Ustawka 3D'
      : t >= match.end
        ? match.winner < 0
          ? 'Remis • idziemy na zalewajkę'
          : names[match.winner] + ' górą!'
        : !running
          ? 'Pauza'
          : slow
            ? 'Powtórka ×0,35'
            : '';
    title.classList.toggle('us-small', running && slow && t < match.end);
    dirty = true;
  }
  function lineUp() {
    models?.dispose();
    receipt = null;
    quote();
    match = null;
    t = 0;
    slow = running = false;
    instant = true;
    shake = 0;
    team = squad(+size.value, seed());
    buffer = team.map(() => ({}));
    models = crowd(scene, team);
    $('.us-list').innerHTML = names
      .map(
        (name, i) => `<table>
      <caption>${name}</caption><thead><tr><th>Nr</th><th>Siła</th><th>Kondycja</th><th>Szybkość</th><th>Morale</th></tr></thead>
      <tbody>${team
        .filter((a) => a.team === i)
        .map(
          (a, j) =>
            '<tr><th>' +
            (j + 1) +
            '</th>' +
            [a.strength, a.stamina, a.speed, a.morale].map((v) => '<td>' + Math.round(v * 100) + '</td>').join('') +
            '</tr>'
        )
        .join('')}</tbody></table>`
      )
      .join('');
    controls();
  }
  size.onchange = reset.onclick = lineUp;
  venue.onchange = () => {
    disposeArena();
    disposeArena = arena(scene, +venue.value);
    dirty = true;
  };
  for (const button of host.querySelectorAll('[data-cam]'))
    button.onclick = () => {
      for (const b of host.querySelectorAll('[data-cam]')) b.setAttribute('aria-pressed', String(b === button));
      lens.select(button.dataset.cam);
      $('.us-help').hidden = button.dataset.cam !== 'free';
      dirty = true;
    };
  function start(repeat, prepared) {
    if (match) instant = true;
    if (!repeat) match = prepared || simulate(team, seed());
    t = repeat ? Math.max(0, match.end - 3) : 0;
    slow = repeat;
    instant = repeat || instant;
    running = true;
    shake = 0;
    lens.restart(instant);
    controls();
  }
  /** Koniec walki: dopiero teraz saldo, wypłata i dźwięk. Powtórka niczego nie rozlicza drugi raz. */
  function settle() {
    const r = open;
    open = null;
    receipt =
      names[r.side] +
      ' · ' +
      App.fmt(r.bet) +
      ' ŻK' +
      (r.won ? ' · Wygrana! Wypłata ' + App.fmt(r.payout) + ' ŻK' : ' · Zakład przegrany');
    ticket.textContent = receipt;
    App.setUser(r.user);
    if (r.won) Games.resultPop(screen, { mult: r.multiplier, payout: r.payout, bet: r.bet, kind: 'win' });
    else Sound.play('lose');
  }
  async function placeBet() {
    if (!App.requireLogin()) return;
    const side = +pick.value,
      bet = Math.round(stake.valueAsNumber * 100),
      limits = Games.limitsFor('ustawka3d'),
      account = App.betUser();
    // Te same granice sprawdza serwer. Tu tylko odpowiadamy od razu, bez liczenia walki.
    const problem = !(bet > 0)
      ? 'Podaj prawidłową stawkę w ŻK.'
      : bet < Math.round(limits.minBet * 100)
        ? 'Minimalna stawka w grze Ustawka 3D to ' + App.fmt(Math.round(limits.minBet * 100)) + ' ŻK'
        : bet > Math.round(limits.maxBet * 100)
          ? 'Maksymalna stawka w grze Ustawka 3D to ' + App.fmt(Math.round(limits.maxBet * 100)) + ' ŻK'
          : bet > account.balance + (account.tokens?.ustawka3d || 0)
            ? 'Masz za mało żetonów'
            : '';
    if (problem) return App.toast(problem, 'err');
    const uid = App.state.user.id;
    pending = true;
    controls();
    try {
      // Przygotuj oba warianty, zanim serwer pobierze stawkę. Powtórki nie wysyłają RPC.
      const variants = [];
      for (let i = 0; i < 24 && (!variants[0] || !variants[1]); i++) {
        const candidate = simulate(team, seed());
        if (candidate.winner >= 0) variants[candidate.winner] = candidate;
        if (i % 3 === 2) await new Promise((resolve) => setTimeout(resolve, 0));
        if (disposed) return;
      }
      if (!variants[0] || !variants[1]) throw Error('Wylosuj nowe składy. Nie pobrano stawki.');
      if (App.state.user?.id !== uid) return;
      const r = await App.api('/games/ustawka3d/fight', { amount: bet / 100, side });
      if (disposed) return; // po wyjściu saldo z odpowiedzi pokazuje już App.api
      open = r;
      receipt = null;
      Games.clearPop(screen);
      start(false, variants[r.winner]);
      ticket.textContent = names[r.side] + ' · ' + App.fmt(r.bet) + ' ŻK · Zakład przyjęty. Saldo zmieni się po walce.';
    } catch (error) {
      if (!disposed) App.toast(error.message, 'err');
    } finally {
      pending = false;
      if (!disposed) {
        controls();
        if (!running) quote();
      }
    }
  }
  play.onclick = (e) => {
    if (pending || e.detail > 1) return; // drugi klik podwójnego kliknięcia nie wstrzymuje walki
    Sound.context(true);
    if (!match || t >= match.duration) {
      if (pick.value !== '') return placeBet();
      receipt = null;
      Games.clearPop(screen);
      quote();
      start(false);
    } else {
      running = !running;
      controls();
    }
  };
  replay.onclick = () => {
    Sound.context(true);
    ticket.textContent = 'Powtórka bez kolejnej stawki.';
    start(true);
  };
  lineUp();
  function update(now) {
    raf = requestAnimationFrame(update);
    const delta = last ? (now - last) / 1000 : 0;
    last = now;
    if (document.hidden || !visible || !screen.clientWidth) return;
    const free = $('[data-cam="free"]').getAttribute('aria-pressed') === 'true';
    if (!dirty && !running && !free && (match || reduced)) return;
    if (delta > 0 && delta < 1) {
      elapsed += delta;
      samples++;
      if (elapsed >= 2) {
        const fps = samples / elapsed;
        canvas.dataset.fps = Math.round(fps);
        stable = fps > 54 ? stable + 1 : 0;
        const next = quality + (fps < 28 && quality > 0 ? -1 : stable >= 4 && quality < 2 ? 1 : 0);
        if (quality !== next) {
          quality = next;
          stable = 0;
          resize();
        }
        elapsed = samples = 0;
      }
    }
    // Także przy bardzo wolnym obrazie walka idzie dalej, bo na jej końcu rozlicza się saldo.
    const dt = Math.min(0.32, delta),
      prev = t;
    if (!match) t += dt;
    if (running) {
      t = Math.min(match.duration, t + dt * (slow ? 0.35 : 1));
      shake = Math.max(0, shake - dt * 7);
      const event = match.events.find((e) => e.t > prev && e.t <= t);
      if (event) {
        impact(event.kind, slow ? 0.68 : 1);
        if (event.kind === 'fall' || event.kind === 'hit') shake = 1;
      }
      if (open && t >= match.end) settle();
      if (t >= match.duration) {
        running = false;
        controls();
      } else if (t >= match.end && prev < match.end) controls();
    }
    const frame = match ? interpolate(match, t, buffer) : team;
    lens.update(frame, t, instant ? 0 : dt, match, shake, reduced);
    scene.userData.setView(lens.camera, quality);
    models.draw(frame, t, instant ? 0 : t - prev, lens.camera, quality);
    fx.draw(frame, t, match?.events || [], quality);
    renderer.render(scene, lens.camera);
    const score = [0, 0];
    frame.forEach((f, i) => {
      if (f.hp > 0) score[team[i].team]++;
    });
    for (const [id, value] of [
      ['#us-a', score[0]],
      ['#us-b', score[1]],
      ['time', '00:' + String(match ? Math.floor(Math.min(t, match.end)) : 0).padStart(2, '0')],
    ]) {
      if ($(id).textContent !== String(value)) $(id).textContent = value;
    }
    instant = dirty = false;
  }
  raf = requestAnimationFrame(update);
  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    watch.disconnect();
    visibility.disconnect();
    disposeArena();
    fx.dispose();
    models.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    host.replaceChildren();
  };
}
