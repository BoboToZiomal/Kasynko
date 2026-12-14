/* Diabełskie Kasyno – ruletka 3D (three.js).

   Użycie:
     const roulette = await createRoulette(container, { label: 'Ruletka' });
     const n = await roulette.spin(17);     // numer z serwera; bez argumentu – tryb demo (crypto.getRandomValues)
     roulette.on('result', (n) => …);
     roulette.dispose();

   Jak to działa, żeby kulka trafiła DOKŁADNIE w wylosowaną kieszeń bez teleportów:
   1. Fizyka (physics.js) symuluje rzut w układzie, w którym wirnik startuje z kąta 0 i kręci się z OMEGA.
      Wynik symulacji to kieszeń k (indeks w układzie wirnika).
   2. Wszystkie kieszenie mają ten sam kształt, więc wirnik obrócony o całkowitą liczbę kieszeni wygląda dla kulki
      identycznie – zmienia się tylko to, który NUMER leży w kieszeni k. Dopóki kulka toczy się po torze (nie dotyka
      wirnika), wirnik dostaje płynny dodatkowy obrót F(t), po którym jego kąt różni się od fizycznego o (k − cel)·SEG.
      Krzywa F zaczyna z prędkością spoczynkową (brak szarpnięcia) i kończy z zerową, zanim kulka zjedzie na wirnik.
   3. Od tej chwili obraz i fizyka zgadzają się co do milimetra, a pod kulką ląduje numer celu. */
import * as THREE from '../../vendor/three/three.module.min.js';
import * as F from './physics.js';
import { CONFIG, WHEEL, colorOf } from './config.js';
import { buildScene, W, numAt, indexOf } from './scene.js';
import { createAudio } from './audio.js';

const { TAU, P, SEG, OMEGA, clamp, smooth, mod } = F;
const LIFT = 0.65;                                  // [s] kulka unosi się z kieszeni na tor przed rzutem
const wrapPi = (a) => mod(a + Math.PI, TAU) - Math.PI;

/** Bezstronne losowanie 0..36 z crypto (odrzucanie wartości z niepełnego „ogona” – bez przewagi małych liczb). */
export function fairNumber() {
  const lim = Math.floor(0x100000000 / P) * P, u = new Uint32Array(1);
  do crypto.getRandomValues(u); while (u[0] >= lim);
  return u[0] % P;
}

/** Plan rzutu (asynchronicznie – po jednej symulacji na klatkę). Kulka ma zatrzymać się przed T s,
    a spośród dobrych rzutów bierzemy ten z najdłuższym skakaniem po przegródkach. a0 – miejsce rzutu. */
async function planThrow(T, a0, extra, yieldFn) {
  const goal = Math.max(0.8, T);
  const score = (s) => (s.tS <= goal ? Math.min(3.6, s.tS - s.tLeave) + 0.08 * Math.min(14, s.events.length) - Math.max(0, goal - 0.45 - s.tS) * 2.5 : -99);
  let lo = 1.5, hi = 15, best = null, sc = -1e9;
  const consider = (s) => { const v = score(s); if (v > sc) { best = s; sc = v; } };
  let s = F.simulate(hi, a0, goal); await yieldFn();
  if (s.tS <= goal) { consider(s); lo = hi; } else {
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) / 2;
      s = F.simulate(mid, a0, goal); await yieldFn();
      if (s.tS <= goal) { consider(s); lo = mid; } else hi = mid;
    }
  }
  // ten sam punkt rzutu (tam kulka właśnie doleciała), różna siła – inny przebieg odbić
  for (let k = 0; k < extra; k++) { s = F.simulate(Math.max(1.5, lo - Math.random() * 1.2), a0, goal); consider(s); await yieldFn(); }
  return best || F.simulate(1.5, a0, 25);
}

export async function createRoulette(container, options = {}) {
  const reduced = options.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mobile = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;

  // ── renderer ──
  const canvas = document.createElement('canvas');
  canvas.className = 'r3d-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', options.label || 'Koło ruletki');
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y';
  container.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, CONFIG.maxPixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const S = buildScene(renderer, { mobile, reduced });
  S.scene.background = new THREE.Color('#0b0203');
  S.scene.fog = new THREE.Fog('#0b0203', 4.5, 9);
  const camera = new THREE.PerspectiveCamera(CONFIG.fov, 1, 0.05, 30);

  // komunikat wyniku dla czytników ekranu
  const live = document.createElement('div');
  live.setAttribute('aria-live', 'polite');
  live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';
  container.appendChild(live);

  const audio = createAudio();
  const listeners = { result: new Set(), spin: new Set() };
  const emit = (ev, v) => listeners[ev]?.forEach((cb) => { try { cb(v); } catch (e) { console.error(e); } });

  // opcjonalna dekoracja .glb (błąd ładowania nie psuje sceny)
  if (CONFIG.decoration || options.decoration) {
    const d = options.decoration || CONFIG.decoration;
    import('../../vendor/three/addons/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader().loadAsync(d.url)).then((g) => {
      if (disposed) return;
      const o = g.scene; o.position.fromArray(d.position || [0, 0, 0]); o.scale.setScalar(d.scale || 1); o.rotation.y = d.rotationY || 0;
      o.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
      S.scene.add(o);
    }).catch((e) => console.info('Ruletka 3D: bez dekoracji (' + (e?.message || e) + ')'));
  }

  // ── stan animacji ──
  let rotorAngle = Math.random() * TAU;      // kąt wirnika (obraz)
  let omega = CONFIG.idleOmega;              // prędkość wirnika poza losowaniem
  // kulka w spoczynku: położenie w układzie wirnika (fizyka: x, y, z)
  const restIn = (i) => { const a = i * SEG, r = F.R_PK - F.RB - 0.004; return [Math.sin(a) * r, -Math.cos(a) * r, F.ZP + F.RB]; };
  let restRel = restIn(indexOf(options.rest ?? WHEEL[Math.floor(Math.random() * P)]));
  let run = null;                            // trwające losowanie
  let camFocus = 0, camTarget = new THREE.Vector3(), lastResult = null;
  let disposed = false, visible = true, onScreen = true, raf = 0, last = 0, clock = 0;
  const ballPrev = new THREE.Vector3();

  /** Położenie kulki w świecie z punktu fizyki obróconego o kąt wirnika (dla kulki w kieszeni). */
  const rotXY = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]; };
  const frameAt = (sim, t) => {
    const f = clamp(t * 240, 0, sim.n - 1), i = Math.floor(f), j = Math.min(i + 1, sim.n - 1), u = f - i, a = sim.fr;
    return [a[i * 3] + (a[j * 3] - a[i * 3]) * u, a[i * 3 + 1] + (a[j * 3 + 1] - a[i * 3 + 1]) * u, a[i * 3 + 2] + (a[j * 3 + 2] - a[i * 3 + 2]) * u];
  };

  /** Numer kieszeni, nad którą jest teraz kulka (sprawdzenie zgodności obrazu z wynikiem). */
  function pocketUnderBall() {
    const b = S.ball.position, a = Math.atan2(b.x, b.z);
    return numAt(Math.round(mod(a - rotorAngle, TAU) / SEG));
  }

  // ── losowanie ──
  function spin(target, ms) {
    if (run) return Promise.reject(new Error('Losowanie już trwa'));
    if (target === undefined || target === null) target = fairNumber();
    target = Number(target);
    if (!Number.isInteger(target) || target < 0 || target > 36) return Promise.reject(new Error('Zły numer: ' + target));
    audio.unlock();
    const full = Number(ms) > 0 ? Number(ms) : options.spinMs ?? CONFIG.spinMs;      // ms – np. czas do końca fazy kręcenia w Live
    const T = (reduced ? Math.min(CONFIG.reducedSpinMs, full) : full) / 1000 - LIFT;
    // rzut z miejsca, w którym kulka teraz jest (trochę dalej w kierunku jej lotu – kulka leci zgodnie z zegarem)
    const a0 = mod(Math.atan2(S.ball.position.x, S.ball.position.z) - 0.5, TAU);
    lastResultAt = null;
    const R = { phase: 'lift', t: 0, target, a0, sim: null, ev: 0 };
    run = R;
    emit('spin', target);
    schedule();
    return new Promise((resolve, reject) => {
      R.resolve = resolve;
      // liczymy porcjami po ~12 ms (jeden rzut to kilka ms), w ukrytej karcie bez przerw – setTimeout jest tam spowalniany
      let lastYield = performance.now();
      const yieldFn = () => (document.hidden || performance.now() - lastYield < 12 ? Promise.resolve()
        : new Promise((r) => setTimeout(() => { lastYield = performance.now(); r(); }, 0)));
      planThrow(T, a0, reduced ? 2 : 8, yieldFn)
        .then((sim) => { if (run === R) R.sim = sim; })
        .catch((e) => { if (run === R) run = null; reject(e); });
    });
  }

  /** Dodatkowy obrót wirnika F(s) (Hermite: start z prędkością v0, koniec w Δ z prędkością 0). */
  const extraTurn = (R, s) => {
    if (s >= R.tE) return R.delta;
    const u = Math.max(0, s) / R.tE, u2 = u * u, u3 = u2 * u;
    return R.tE * R.v0 * (u3 - 2 * u2 + u) + R.delta * (-2 * u3 + 3 * u2);
  };

  /** Krok animacji (dt w sekundach). Wszystko liczone od czasu, więc tempo nie zależy od liczby klatek. */
  function step(dt) {
    clock += dt;
    const R = run;
    let onRotor = false;
    if (R) {
      R.t += dt;
      if (R.phase === 'lift') {
        rotorAngle += omega * dt;
        if (R.sim && R.t >= LIFT) {
          // rzut: od tej chwili kąt wirnika = θ0 + OMEGA·s + F(s)
          R.phase = 'roll'; R.s0 = R.t;
          R.theta0 = rotorAngle;
          R.tE = Math.max(0.6, Math.min(R.sim.tLeave * 0.88, R.sim.tLeave - 0.35));
          R.delta = mod((R.sim.k - indexOf(R.target)) * SEG - R.theta0, TAU);
          if (R.delta < 1.2) R.delta += TAU;                                     // zawsze wyraźne „podkręcenie” wirnika
          R.v0 = omega - OMEGA;                                                  // ciągłość prędkości z obrotem spoczynkowym
        } else {
          // kulka wychodzi z kieszeni po łuku na tor (w tym czasie liczy się plan rzutu)
          if (!R.sim && R.t > LIFT) R.t = LIFT;
          const u = smooth(0, 1, R.t / LIFT), rr = F.R_RIM - F.RB - 0.001;
          const p1 = W(Math.sin(R.a0) * rr, -Math.cos(R.a0) * rr, F.ZB + F.RB);              // = pierwsza klatka symulacji rzutu
          const p0 = W(...rotXY(restRel, rotorAngle));                           // kieszeń jedzie razem z wirnikiem
          S.ball.position.lerpVectors(p0, p1, u); S.ball.position.y += Math.sin(u * Math.PI) * 0.14;
        }
      }
      if (R.phase === 'roll') {
        const sim = R.sim, s = R.t - R.s0;
        rotorAngle = R.theta0 + OMEGA * s + extraTurn(R, s);
        if (s < sim.tS) {
          const p = frameAt(sim, s);
          S.ball.position.copy(W(p[0], p[1], p[2]));
          onRotor = Math.hypot(p[0], p[1]) < F.R_RING;
          while (R.ev < sim.events.length && sim.events[R.ev].t <= s) { const e = sim.events[R.ev++]; if (visible) audio.click(e.v, onRotor); }
        } else {
          // kulka spoczęła: od teraz jedzie z wirnikiem; wirnik łagodnie zwalnia do obrotu spoczynkowego
          restRel = rotXY(sim.rel, -(R.theta0 + R.delta));
          placeRest();
          const seen = pocketUnderBall();
          if (seen !== R.target) console.warn('Ruletka 3D: kieszeń pod kulką', seen, '≠ wynik', R.target);
          if (visible) audio.result(R.target === 0);
          finish(R);
        }
      }
    } else {
      if (slowT !== null) {
        slowT += dt;
        omega = OMEGA + (CONFIG.idleOmega - OMEGA) * smooth(0, 3.5, slowT);
        if (slowT > 3.5) slowT = null;
      }
      rotorAngle += omega * dt;
      placeRest();
    }
    S.rotor.rotation.y = rotorAngle;

    // prędkość kulki → dźwięk toczenia i obrót samej kulki
    const bp = S.ball.position;
    const speed = dt > 0 ? bp.distanceTo(ballPrev) / dt : 0;
    ballPrev.copy(bp);
    const rolling = !!run && run.phase === 'roll';
    audio.rolling(rolling && visible ? clamp(speed / 7, 0, 1) : 0, onRotor);
    if (rolling) S.ball.rotation.x += (speed * dt) / F.RB;

    // ── kamera: zbliżenie, gdy kulka zjeżdża z toru; powrót po wyniku ──
    let focus = 0;
    if (run && run.phase === 'roll') focus = smooth(run.sim.tLeave - 0.6, run.sim.tLeave + 1.2, run.t - run.s0);
    else if (!run && lastResultAt !== null) focus = 1 - smooth(CONFIG.cameraBackMs / 1000, CONFIG.cameraBackMs / 1000 + 1.8, clock - lastResultAt);
    if (reduced) focus = 0;
    const k = 1 - Math.exp(-CONFIG.camDamp * dt);
    camFocus += (focus - camFocus) * k;
    tmpV.set(bp.x, 0, bp.z).multiplyScalar(CONFIG.close.follow * camFocus * portraitK());
    camTarget.lerp(tmpV, k);
    placeCamera();

    // ── diabełek: oczy jaśnieją w trakcie losowania, głowa śledzi kulkę ──
    const D = S.devil, em = D.eyes[0].material;
    em.emissiveIntensity += ((run ? CONFIG.devil.eyeSpin : CONFIG.devil.eyeIdle) - em.emissiveIntensity) * (1 - Math.exp(-3 * dt));
    for (const e of D.eyes) e.userData.glow.material.opacity = clamp(0.25 + em.emissiveIntensity * 0.12, 0, 1);
    const kt = 1 - Math.exp(-CONFIG.devil.headTurn * dt);
    const want = clamp(wrapPi(Math.atan2(bp.x, bp.z) - D.group.rotation.y), -CONFIG.devil.headMax, CONFIG.devil.headMax);
    D.head.rotation.y += wrapPi(want - D.head.rotation.y) * kt;
    const tilt = Math.atan2(D.group.position.y + 0.09 - bp.y, Math.hypot(bp.x, bp.z)) * 0.6;
    D.head.rotation.x += (tilt - D.head.rotation.x) * kt;

    // ── ogień i iskry ──
    const fl = reduced ? 0 : CONFIG.fire.flicker;
    S.fires.forEach((l, i) => {
      const n = Math.sin(clock * 7.1 + i * 2.3) * 0.5 + Math.sin(clock * 13.7 + i) * 0.3 + Math.sin(clock * 23.3 + i * 5) * 0.2;
      l.intensity = l.userData.base * (1 + fl * n);
    });
    if (!reduced) S.sparks.update(dt, clock);
    if (!reduced) S.devil.updateCape(clock);                       // peleryna faluje (przy ograniczonym ruchu stoi)
  }
  let slowT = null, lastResultAt = null;
  function finish(R) {
    lastResult = R.target; lastResultAt = clock;
    live.textContent = `Wypadło ${R.target}, ${({ red: 'czerwone', black: 'czarne', green: 'zero' })[colorOf(R.target)]}`;
    omega = OMEGA; slowT = 0; run = null;
    emit('result', R.target);
    R.resolve(R.target);
  }
  const tmpV = new THREE.Vector3();
  function placeRest() { const p = rotXY(restRel, rotorAngle); S.ball.position.copy(W(p[0], p[1], p[2])); }

  // ── kadr: całe koło (z diabełkiem) zawsze mieści się w kontenerze, także na wąskim ekranie w pionie ──
  const fitDist = { d: CONFIG.idle.dist }, fitAim = new THREE.Vector3();
  const bounds = [];
  for (let k = 0; k < 48; k++) for (const y of [F.ZTAB, F.ZT + 0.035]) bounds.push(new THREE.Vector3(Math.sin((k * TAU) / 48), y, Math.cos((k * TAU) / 48)));
  bounds.push(new THREE.Vector3(0, F.ZC + 0.112 + 0.24 * CONFIG.devil.scale, 0));                    // czubek trójzęba
  const camRight = new THREE.Vector3(), camUp = new THREE.Vector3(), pv = new THREE.Vector3(), aimNow = new THREE.Vector3();
  function setCam(elevDeg, d, aim) {
    const elev = THREE.MathUtils.degToRad(elevDeg), az = THREE.MathUtils.degToRad(CONFIG.idle.azim);
    camera.position.set(aim.x + Math.sin(az) * Math.cos(elev) * d, aim.y + Math.sin(elev) * d, aim.z + Math.cos(az) * Math.cos(elev) * d);
    camera.lookAt(aim); camera.updateMatrixWorld();
  }
  /** Dobiera odległość i środek kadru tak, żeby obrys koła zajął CONFIG.framePad ekranu (kilka przybliżeń). */
  function fitFrame() {
    let d = CONFIG.idle.dist; const aim = new THREE.Vector3(0, 0.02, 0), th = Math.tan(THREE.MathUtils.degToRad(CONFIG.fov / 2));
    for (let it = 0; it < 8; it++) {
      setCam(idleElev(), d, aim);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const b of bounds) { pv.copy(b).project(camera); x0 = Math.min(x0, pv.x); x1 = Math.max(x1, pv.x); y0 = Math.min(y0, pv.y); y1 = Math.max(y1, pv.y); }
      camRight.setFromMatrixColumn(camera.matrixWorld, 0); camUp.setFromMatrixColumn(camera.matrixWorld, 1);
      aim.addScaledVector(camRight, ((x0 + x1) / 2) * th * camera.aspect * d).addScaledVector(camUp, ((y0 + y1) / 2) * th * d);
      d *= Math.max((x1 - x0) / 2, (y1 - y0) / 2) / (camera.aspect < 1 ? CONFIG.framePadPortrait : CONFIG.framePad);
    }
    fitDist.d = d; fitAim.copy(aim);
    // mgła liczona od kamery – przy dalszej kamerze (telefon w pionie) nie przyciemnia koła
    S.scene.fog.near = d + 1.2; S.scene.fog.far = d + 6;
  }
  // siła zbliżenia: słabsza na wąskim kontenerze (telefon) i w pionie – koło nie wychodzi mocno poza kadr
  let boxW = 800;
  const portraitK = () => Math.min(1, camera.aspect) ** 2 * clamp((boxW - 300) / 700, 0.25, 1);
  /** W pionie kamera patrzy bardziej z góry: koło jest wtedy okrąglejsze i wypełnia szerokość ekranu. */
  const idleElev = () => CONFIG.idle.elev + (1 - Math.min(1, camera.aspect)) * CONFIG.portraitElev;
  function placeCamera() {
    const I = CONFIG.idle, C = CONFIG.close, f = camFocus;
    // na wąskim ekranie (telefon w pionie) zbliżenie słabsze, żeby koło nie wychodziło poza kadr
    const k = portraitK();
    const d = fitDist.d * (1 + (C.dist / I.dist - 1) * f * k);
    aimNow.copy(fitAim).add(camTarget);
    setCam(idleElev() + (C.elev - I.elev) * f, d, aimNow);
    S.devil.group.rotation.y += wrapPi(THREE.MathUtils.degToRad(I.azim) - S.devil.group.rotation.y);   // diabełek stoi przodem do gracza
  }

  // ── pętla, pauza poza ekranem, zmiana rozmiaru ──
  function frame(now) {
    raf = 0;
    if (disposed) return;
    // czas rzeczywisty (do 0,25 s na klatkę, w krokach ≤ 1/30 s) – przy słabym telefonie kulka nie spóźnia się z wynikiem
    let dt = last ? Math.min(0.25, (now - last) / 1000) : 1 / 60;
    last = now;
    while (dt > 1e-6) { const d = Math.min(1 / 30, dt); step(d); dt -= d; }
    renderer.render(S.scene, camera);
    schedule();
  }
  function schedule() {
    if (disposed || options.autoplay === false) return;
    if (visible && onScreen) { if (!raf) raf = requestAnimationFrame(frame); }
    else if (run && !bgTimer) { bgLast = performance.now(); bgTimer = setTimeout(background, 100); }
  }
  // Koło niewidoczne (przewinięte albo karta w tle), a losowanie trwa: liczymy je według zegara, bez rysowania,
  // żeby wynik przyszedł o czasie (gra czeka na niego, żeby pokazać wygraną).
  let bgTimer = 0, bgLast = 0;
  function background() {
    bgTimer = 0;
    if (disposed || (visible && onScreen)) return;
    const now = performance.now();
    let el = Math.min(60, (now - bgLast) / 1000);
    bgLast = now;
    while (el > 1e-6 && run) { const d = Math.min(1 / 30, el); step(d); el -= d; }
    schedule();
  }
  function pauseState() { if (!(visible && onScreen)) { last = 0; audio.rolling(0); } schedule(); }
  const onVis = () => { visible = document.visibilityState !== 'hidden'; pauseState(); };
  document.addEventListener('visibilitychange', onVis);
  const io = new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; pauseState(); }, { threshold: 0.01 });
  io.observe(container);
  function resize() {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false); boxW = w;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    fitFrame();
    if (!raf) { placeCamera(); renderer.render(S.scene, camera); }
  }
  const ro = new ResizeObserver(resize); ro.observe(container);
  resize();
  placeRest(); ballPrev.copy(S.ball.position); S.ball.visible = true;
  // pierwsze ustawienie kamery bez wygładzania
  placeCamera();
  schedule();

  return {
    spin,
    on(ev, cb) { (listeners[ev] ||= new Set()).add(cb); return () => listeners[ev].delete(cb); },
    off(ev, cb) { listeners[ev]?.delete(cb); },
    /** Ustaw kulkę w kieszeni (np. ostatni wynik po wejściu na stronę), bez animacji. */
    setRest(n) { if (!run) { restRel = restIn(indexOf(n)); placeRest(); } },
    get spinning() { return !!run; },
    /** Natychmiast kończy trwające losowanie: kulka od razu leży w kieszeni wyniku (np. po powrocie do karty w tle). */
    settle() {
      const R = run;
      if (!R) return;
      restRel = restIn(indexOf(R.target)); placeRest();
      finish(R);
      if (!raf) renderer.render(S.scene, camera);
    },
    get lastResult() { return lastResult; },
    get muted() { return audio.muted; },
    toggleMute() { return audio.toggle(); },
    /** Do testów: numer kieszeni pod kulką w tej chwili. */
    pocketUnderBall,
    /** Do testów: przewiń animację o dt sekund (bez czekania na klatki). */
    _advance(sec, stepDt = 1 / 60, draw = true) { for (let t = 0; t < sec - 1e-9; t += stepDt) step(stepDt); if (draw) renderer.render(S.scene, camera); },
    _ballPos() { const b = S.ball.position; return [b.x, b.y, b.z]; },
    _debug: { S, camera, renderer },
    _state() { return { phase: run?.phase || 'idle', t: run?.t, s: run?.sim ? run.t - run.s0 : null, tLeave: run?.sim?.tLeave, tS: run?.sim?.tS, camFocus }; },
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(bgTimer);
      io.disconnect(); ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      audio.dispose();
      S.scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of ms) { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); }
      });
      S.scene.environment?.dispose();
      renderer.dispose();
      canvas.remove(); live.remove();
      if (run?.resolve) run = null;
    },
  };
}
