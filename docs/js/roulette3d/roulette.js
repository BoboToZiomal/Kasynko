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
import { RoomEnvironment } from '../../vendor/three/addons/RoomEnvironment.js';
import * as F from './physics.js';
import { CONFIG, ANIM_CONFIG as A, WHEEL, colorOf } from './config.js?v=136';
import { gsap } from '../../vendor/gsap/gsap.esm.min.js';
import { buildScene, W, numAt, indexOf } from './scene.js?v=137';
import { createAudio } from './audio.js?v=164';
import { QualityGovernor } from '../fx/quality.js';

const { TAU, P, SEG, OMEGA, clamp, smooth, mod } = F;
const LIFT = 0.65;                                  // [s] kulka unosi się z kieszeni na tor przed rzutem
const wrapPi = (a) => mod(a + Math.PI, TAU) - Math.PI;
// Jeden zegar dla wirnika, kulki i dźwięku. Rezerwujemy ostatnie 1,5 s
// na łagodne zwolnienie, zachowując dokładnie chwilę lądowania z symulacji.
export function playbackTime(t, end) {
  const span = Math.min(1.5,end);
  if (span <= 0 || t <= end-span || t >= end) return t;
  const u = (t-end+span)/span;
  return t + .32*span*u*u*u*(1-u);
}

// każda nowa animacja tej samej wartości płynnie przejmuje ją od bieżącego stanu (np. szybkie ponowne losowanie)
gsap.defaults({ overwrite: 'auto' });
/** GSAP i czasy animacji – dla UI gry (ta sama instancja, ta sama oś czasu losowania). */
export { gsap, A as ANIM_CONFIG };

/** Bezstronne losowanie 0..36 z crypto (odrzucanie wartości z niepełnego „ogona” – bez przewagi małych liczb). */
export function fairNumber() {
  const lim = Math.floor(0x100000000 / P) * P, u = new Uint32Array(1);
  do crypto.getRandomValues(u); while (u[0] >= lim);
  return u[0] % P;
}

/** Plan rzutu (asynchronicznie – po jednej symulacji na klatkę). Kulka ma zatrzymać się przed T s,
    a spośród dobrych rzutów bierzemy ten z najdłuższym skakaniem po przegródkach. a0 – miejsce rzutu. */
async function planThrow(T, a0, extra, yieldFn) {
  if (T < 0.8) return null;
  const goal = T;
  let lo = 1.5, hi = 15, best = null, sc = -Infinity;
  const consider = (s) => {
    // Po wyczerpaniu czasu symulacja ma tS = Infinity. Takiego rzutu nie da się odtworzyć do końca.
    if (!Number.isFinite(s.tS) || s.tS > goal) return;
    const v = Math.min(3.6, s.tS - s.tLeave) + 0.08 * Math.min(14, s.events.length) - Math.max(0, goal - 0.45 - s.tS) * 2.5;
    if (v > sc) { best = s; sc = v; }
  };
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
  return best;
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
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  container.appendChild(canvas);
  let lost = false, backup = null, environmentTarget = null;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, CONFIG.maxPixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // automatyczna jakość (wspólny silnik efektów): start z pełną jakością; dopiero gdy FPS spada – niższy pixelRatio,
  // potem bez cieni. Przy płynnym działaniu wygląd jest dokładnie taki jak wcześniej.
  const gov = new QualityGovernor({
    target: mobile ? 45 : 60, start: 0, devicePixelRatio: Math.min(devicePixelRatio || 1, CONFIG.maxPixelRatio),
    onChange: (q) => {
      renderer.setPixelRatio(q.pixelRatio);
      if (renderer.shadowMap.enabled !== q.shadows) {
        renderer.shadowMap.enabled = q.shadows;
        S.scene.traverse((o) => { const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []; ms.forEach((m) => { m.needsUpdate = true; }); });
      }
      resize();
    },
  });

  let S;
  try { S = buildScene(renderer, { mobile, reduced }); }
  catch (error) { releaseRenderer(); throw error; }
  S.scene.background = new THREE.Color('#0b0203');
  S.scene.fog = new THREE.Fog('#0b0203', 4.5, 9);
  const camera = new THREE.PerspectiveCamera(CONFIG.fov, 1, 0.05, 30);

  // komunikat wyniku dla czytników ekranu
  const live = document.createElement('div');
  live.setAttribute('aria-live', 'polite');
  live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';
  container.appendChild(live);

  const audio = createAudio();
  const listeners = { result: new Set(), spin: new Set(), phase: new Set() };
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
  let lastResult = null;
  let disposed = false, visible = true, onScreen = true, ticking = false, last = 0, clock = 0;
  // wartości animowane przez GSAP (pętla tylko je odczytuje): kamera, efekty, pętle bezczynności, śmiech diabełka
  const cam = { zoom: 1, elev: 0, azim: 0, follow: 0, kick: 0, shot: 0 };   // shot: 0 = zwykły kadr, 1 = zbliżenie na kieszeń z wynikiem
  const fx = { fire: 1, eyes: CONFIG.devil.eyeIdle, glow: 0 };
  const idle = { k: 1, breath: 0, blink: 1 };
  const laugh = { y: 0, tilt: 0, beat: 0, mood: 1 };
  let capeT = 0;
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
    const full = Number(ms) > 0 ? Number(ms) : options.spinMs ?? CONFIG.spinMs;      // ms – np. czas do końca fazy kręcenia w Live
    const duration = reduced ? Math.min(CONFIG.reducedSpinMs, full) : full;
    const T = duration / 1000 - LIFT;
    // rzut z miejsca, w którym kulka teraz jest (trochę dalej w kierunku jej lotu – kulka leci zgodnie z zegarem)
    const a0 = mod(Math.atan2(S.ball.position.x, S.ball.position.z) - 0.5, TAU);
    const R = { phase: 'lift', t: 0, started: performance.now(), target, a0, sim: null, ev: 0, marks: {}, lastKick: -1 };
    live.textContent = "";
    run = R;
    if (!begun) buildSpinTimeline();                 // gra nie wołała begin() – START razem z rzutem
    begun = false;
    emit('spin', target);
    schedule();
    return new Promise((resolve, reject) => {
      R.resolve = resolve;
      // Przy długim przestoju klatek zegar animacji może zostać w tyle za rundą Live.
      if (options.autoplay !== false) R.deadline = setTimeout(() => { if (run === R) settle(); }, duration + 80);
      // liczymy porcjami po ~12 ms (jeden rzut to kilka ms), w ukrytej karcie bez przerw – setTimeout jest tam spowalniany
      let lastYield = performance.now();
      const yieldFn = () => (document.hidden || performance.now() - lastYield < 12 ? Promise.resolve()
        : new Promise((r) => setTimeout(() => { lastYield = performance.now(); r(); }, 0)));
      planThrow(T, a0, reduced ? 2 : 8, yieldFn)
        .then((sim) => {
          if (run !== R) return;
          if (!sim) return settle();
          R.sim = sim;
          // W szybkim rzucie kulka bywa na torze ledwie 0,11 s. Zaczynamy korektę
          // już podczas unoszenia, żeby nie rozpędzać wirnika w kilku klatkach.
          if (sim.tLeave * 0.88 < 0.6) {
            const lead = LIFT - R.t;
            if (lead + sim.tLeave * 0.88 < 0.35) return settle();
            startTurn(R, lead);
          }
        })
        .catch((e) => { clearTimeout(R.deadline); if (run === R) run = null; reject(e); });
    });
  }

  function startTurn(R, lead) {
    // s = 0 przy wejściu na tor. Dla wcześniejszego startu liczymy kąt bazowy w tej chwili.
    R.lead = lead;
    R.theta0 = rotorAngle + OMEGA * lead;
    R.tE = lead + Math.min(R.sim.tLeave * 0.88, Math.max(0.6, R.sim.tLeave - 0.35));
    R.delta = mod((R.sim.k - indexOf(R.target)) * SEG - R.theta0, TAU);
    if (R.delta < 1.2) R.delta += TAU;
    R.v0 = omega - OMEGA;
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
        if (R.lead) {
          const s = R.t - LIFT;
          rotorAngle = R.theta0 + OMEGA * s + extraTurn(R, s + R.lead);
        } else rotorAngle += omega * dt;
        if (R.sim && R.t >= LIFT) {
          R.phase = 'roll';
          R.s0 = R.lead ? LIFT : R.t;
          if (!R.lead) startTurn(R, 0);
          phase('spin');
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
        const sim = R.sim, elapsed = R.t - R.s0;
        const s = reduced ? elapsed : playbackTime(elapsed,sim.tS);
        rotorAngle = R.theta0 + OMEGA * s + extraTurn(R, s + R.lead);
        if (s < sim.tS) {
          const p = frameAt(sim, s);
          S.ball.position.copy(W(p[0], p[1], p[2]));
          onRotor = Math.hypot(p[0], p[1]) < F.R_RING;
          // fazy z przebiegu symulacji (nie na sztywno w sekundach): zwalnianie przed zejściem z toru, zejście z toru
          if (!R.marks.slowdown && s >= sim.tLeave - A.slowdown.lead) { R.marks.slowdown = 1; phase('slowdown'); }
          if (!R.marks.drop && s >= sim.tLeave) { R.marks.drop = 1; phase('drop'); }
          while (R.ev < sim.events.length && sim.events[R.ev].t <= s) {
            const e = sim.events[R.ev++];
            if (visible) audio.click(e.v, onRotor);
            if (R.marks.drop) bounce(R, e);
          }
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
        omega = exitOmega + (CONFIG.idleOmega - exitOmega) * smooth(0, 3.5, slowT);
        if (slowT > 3.5) slowT = null;
      }
      rotorAngle += omega * dt;
      placeRest();
    }
    S.rotor.rotation.y = rotorAngle;

    // prędkość kulki → dźwięk toczenia i obrót samej kulki
    const bp = S.ball.position;
    const speed = dt > 0 ? bp.distanceTo(ballPrev) / dt : 0;
    const rolling = !!run && run.phase === 'roll';
    S.shadeBall(ballPrev,dt,rolling);
    ballPrev.copy(bp);
    audio.rolling(rolling && visible ? clamp(speed / 7, 0, 1) : 0, onRotor);
    if (rolling) S.ball.rotation.x += (speed * dt) / F.RB;

    // ── diabełek: głowa goni kulkę (gsap.quickTo – płynnie, z opóźnieniem); oczy, oddech, mrugnięcie i śmiech z tweenów ──
    const D = S.devil;
    const want = clamp(D.head.rotation.y + wrapPi(Math.atan2(bp.x, bp.z) - D.group.rotation.y - D.head.rotation.y), -CONFIG.devil.headMax, CONFIG.devil.headMax);
    headY(reduced ? 0 : want*.82);
    headX(reduced ? -.24 : -.36 + .36*Math.atan2(D.group.position.y + .09 - bp.y, Math.hypot(bp.x,bp.z)) - .23*laugh.beat);
    D.gesture(reduced ? 0 : clock,laugh.beat,laugh.mood,reduced ? 0 : Math.sin(want-D.head.rotation.y));
    D.head.rotation.z = laugh.tilt;
    const br = idle.breath * A.idle.breathe.amp * idle.k;
    D.torso.scale.set(torsoBase.x * (1 + br), torsoBase.y * (1 + br * 0.7), torsoBase.z * (1 + br));
    D.head.position.y = headBaseY * (1 + br * 0.7) + laugh.y;
    D.group.position.y = devilBaseY + laugh.y * CONFIG.devil.scale * 0.6;
    const em = D.eyes[0].material;
    em.emissiveIntensity = fx.eyes;
    for (const e of D.eyes) { e.scale.y = e.userData.sy * idle.blink; e.userData.glow.material.opacity = clamp(0.25 + fx.eyes * 0.12, 0, 1) * (0.3 + 0.7 * idle.blink); }

    // ── ogień (jasność z tweenów, migotanie gaśnie razem z pętlami idle) i iskry ──
    const fl = reduced ? 0 : A.idle.flicker * idle.k;
    S.fires.forEach((l, i) => {
      const n = Math.sin(clock * 7.1 + i * 2.3) * 0.5 + Math.sin(clock * 13.7 + i) * 0.3 + Math.sin(clock * 23.3 + i * 5) * 0.2;
      l.intensity = l.userData.base * fx.fire * (1 + fl * n);
    });
    S.pocketGlow.material.opacity = fx.glow; S.pocketGlow.visible = fx.glow > 0.002;
    if (!reduced) { S.sparks.update(dt, clock); S.burst.update(dt); }
    if (!reduced) { capeT += dt * (1.75-.75*idle.k); S.devil.updateCape(capeT); }      // peleryna faluje w spoczynku (przy ograniczonym ruchu stoi)
    // cel kamery podąża za kulką przez wolny filtr: krążąca kulka nie kołysze kadrem, kamera dryfuje płynnie w jej stronę
    const kf = 1 - Math.exp(-dt / A.camera.followLag);
    focus.x += (bp.x - focus.x) * kf; focus.z += (bp.z - focus.z) * kf;
    placeCamera();
  }
  let slowT = null, exitOmega = OMEGA;
  function settle() {
    const R = run;
    if (!R) return;
    restRel = restIn(indexOf(R.target));
    placeRest();
    S.shadeBall(ballPrev,0,false);
    finish(R);
    audio.rolling(0);
    if (!ticking) draw();
  }
  function finish(R) {
    clearTimeout(R.deadline);
    lastResult = R.target;
    live.textContent = `Wypadło ${R.target}, ${({ red: 'czerwone', black: 'czarne', green: 'zero' })[colorOf(R.target)]}`;
    exitOmega = reduced ? OMEGA : OMEGA*.68;
    omega = exitOmega; slowT = 0; run = null;
    phase('result', { target: R.target });
    emit('result', R.target);
    R.resolve(R.target);
  }

  // ═════════ animacje GSAP ═════════
  const D0 = S.devil, torsoBase = D0.torso.scale.clone(), headBaseY = D0.head.position.y, devilBaseY = D0.group.position.y;
  const headY = gsap.quickTo(D0.head.rotation, 'y', { duration: A.head.dur, ease: A.head.ease });
  const headX = gsap.quickTo(D0.head.rotation, 'x', { duration: A.head.dur, ease: A.head.ease });
  const narrow = () => camera.aspect < 1.15 || boxW < 640;           // telefon: całe koło w kadrze w każdej fazie

  // pętle bezczynności: oddech i mruganie (wstrzymywane w czasie losowania – idle.k → 0 – i w ukrytej karcie)
  const idleTweens = [];
  if (!reduced) {
    idleTweens.push(gsap.fromTo(idle, { breath: -1 }, { breath: 1, duration: A.idle.breathe.dur, ease: A.idle.breathe.ease, yoyo: true, repeat: -1, overwrite: false }));
    const B = A.idle.blink;
    const blink = () => {
      if (idle.k > 0.6) gsap.timeline().to(idle, { blink: 0.08, duration: B.dur, ease: B.ease }).to(idle, { blink: 1, duration: B.dur * 1.8, ease: 'power2.out' });
      idleTweens[1] = gsap.delayedCall(gsap.utils.random(B.min, B.max), blink);
    };
    idleTweens[1] = gsap.delayedCall(gsap.utils.random(B.min, B.max), blink);
  }
  const idlePause = (on) => idleTweens.forEach((t) => t && (on ? t.pause() : t.resume()));

  /**
   * Główna oś czasu losowania: etykieta „start” teraz, kolejne fazy (spin, slowdown, drop, result) są dopisywane
   * w chwili, w której zgłasza je logika kulki – oś jest zawsze zgodna z tym, co robi kulka.
   * Gra dokłada do tej samej osi swoje animacje UI (zdarzenie 'phase': { name, tl, at }).
   */
  let tl = null, hold = null, begun = false;
  function buildSpinTimeline() {
    S.ball.scale.setScalar(1);
    tl?.kill();                                   // poprzednie animacje zostają w bieżącym stanie, nowe przejmują od niego
    tl = gsap.timeline();
    hold = tl.to({}, { duration: 600 }, 0);       // oś żyje do wyniku (fazy dopisujemy w trakcie)
    tl.addLabel('start', 0);
    tl.to(idle, { k: 0, duration: A.start.idleOff.dur, ease: A.start.idleOff.ease }, 'start');
    // resztki poprzedniego wyniku (przerwane w połowie) płynnie gasną
    if (cam.shot > 0) tl.to(cam, { shot: 0, duration: A.result.shot.back, ease: A.result.shot.ease }, 'start');
    tl.to(fx, { glow: 0, duration: 0.3, ease: 'power1.out' }, 'start').to(laugh, { y: 0, tilt: 0, beat: 0, duration: 0.3, ease: 'power1.out' }, 'start');
    emit('phase', { name: 'start', tl, at: 0 });
    return tl;
  }
  const SCENE = {
    spin(at) {
      const P = A.spin;
      if (!reduced) tl.to(cam, { zoom: P.cam.zoom, elev: P.cam.elev, azim: 0, follow: narrow() ? 0 : A.camera.follow, duration: P.cam.dur, ease: P.cam.ease }, at);
      tl.to(fx, { eyes: P.eyes.to, duration: P.eyes.dur, ease: P.eyes.ease }, at);
      tl.to(fx, { fire: P.fire.to, duration: P.fire.dur, ease: P.fire.ease }, at);
    },
    slowdown(at) {
      if (!reduced) tl.to(cam, { azim: A.slowdown.arc.deg, duration: A.slowdown.arc.dur, ease: A.slowdown.arc.ease }, at);
    },
    drop() {},
    result(at, { target }) {
      const R = A.result;
      if (!reduced) tl.to(cam, { zoom: 1, elev: 0, azim: 0, follow: 0, duration: R.cam.dur, ease: R.cam.ease }, at + R.cam.delay);
      tl.to(fx, { eyes: CONFIG.devil.eyeIdle, duration: R.eyes.dur, ease: R.eyes.ease }, at);
      tl.to(fx, { fire: 1, duration: R.fire.dur, ease: R.fire.ease }, at);
      // ujęcie na wylosowaną liczbę: najazd, chwila na kieszeni (kamera jedzie z kołem), powrót do widoku ogólnego
      const T = R.shot;
      let g0 = at, gHold = R.glow.hold;
      if (!reduced) {
        tl.to(cam, { shot: 1, duration: T.in, ease: T.ease }, at + T.delay)
          .to(cam, { shot: 0, duration: T.back, ease: T.ease }, at + T.delay + T.in + T.hold);
        g0 = at + T.delay + T.in * 0.6;                                    // złoto zapala się, gdy kamera dojeżdża
        gHold = Math.max(R.glow.hold, T.in * 0.4 + T.hold - R.glow.in);   // i gaśnie, gdy kamera odjeżdża
      }
      // złota poświata kieszeni z kulką
      S.pocketGlow.rotation.y = indexOf(target) * SEG;
      tl.fromTo(fx, { glow: 0 }, { glow: R.glow.opacity, duration: R.glow.in, ease: R.glow.ease }, g0)
        .to(fx, { glow: 0, duration: R.glow.out, ease: R.glow.ease }, g0 + R.glow.in + gHold);
      if (!reduced) {
        laugh.mood = colorOf(target)==='black' ? -1 : 1;
        tl.to(laugh, {beat:1, duration:.28, ease:'sine.out', repeat:1, yoyo:true}, at);
        if (target !== 0) tl.to(laugh, {tilt:.16*laugh.mood, duration:.31, ease:'sine.inOut', repeat:1, yoyo:true}, at);
      }
      if (target === 0 && !reduced) {
        // zero: diabełek się śmieje (dwa podskoki, przechylona głowa), ogień buchnie
        const Z = R.zero;
        tl.to(laugh, { y: Z.jump, duration: Z.dur, ease: 'power2.out', yoyo: true, repeat: 3 }, at + 0.1)
          .to(laugh, { tilt: Z.tilt, duration: Z.dur * 1.5, ease: 'sine.inOut', yoyo: true, repeat: 1 }, at + 0.1)
          .to(fx, { fire: Z.fire, duration: Z.fireDur, ease: 'power2.out' }, at)
          .to(fx, { fire: 1, duration: R.fire.dur, ease: R.fire.ease }, at + Z.fireDur);
      }
      tl.to(idle, { k: 1, duration: R.idleOn.dur, ease: R.idleOn.ease }, at + R.idleOn.delay);
    },
  };
  function phase(name, info = {}) {
    if (!tl) buildSpinTimeline();
    const at = tl.time();
    tl.addLabel(name, at);
    SCENE[name](at, info);
    emit('phase', { name, tl, at, ...info });
    if (name === 'result' && hold) { tl.remove(hold); hold = null; }      // po wyniku oś kończy się razem z ostatnią animacją
  }
  /** Odbicie kulki po zejściu z toru: krótki „kick” kamery (1–2 px na ekranie) i iskry w miejscu odbicia. */
  let kickDir = 1;
  function bounce(R, e) {
    if (reduced || e.v < A.drop.kick.minSpeed || R.t - R.lastKick < A.drop.kick.minGap) return;
    R.lastKick = R.t;
    const k = clamp(e.v / 2.5, 0.35, 1);
    kickDir = -kickDir;
    tl?.fromTo(cam, { kick: A.drop.kick.px * k * kickDir }, { kick: 0, duration: A.drop.kick.dur, ease: A.drop.kick.ease }, tl.time());
    // Lekkie drżenie po kontakcie bez przesuwania środka kulki.
    S.ball.scale.set(1+.024*k,1-.045*k,1+.024*k);
    tl?.to(S.ball.scale,{x:1,y:1,z:1,duration:.14,ease:'elastic.out(1,0.55)'},tl.time());
    S.burst.emit(S.ball.position, Math.round(A.drop.sparks * k), k);
  }
  function placeRest() { const p = rotXY(restRel, rotorAngle); S.ball.position.copy(W(p[0], p[1], p[2])); }

  // ── kadr: całe koło (z diabełkiem) zawsze mieści się w kontenerze, także na wąskim ekranie w pionie ──
  // dopasowanie liczone dla zakresu wysokości kamery (tabela), bo w czasie losowania kamera się obniża
  let fitTab = [];
  const bounds = [];
  for (let k = 0; k < 48; k++) for (const y of [F.ZTAB, F.ZT + 0.035]) bounds.push(new THREE.Vector3(Math.sin((k * TAU) / 48), y, Math.cos((k * TAU) / 48)));
  bounds.push(new THREE.Vector3(0, F.ZC + 0.112 + 0.24 * CONFIG.devil.scale, 0));                    // czubek trójzęba
  const camRight = new THREE.Vector3(), camUp = new THREE.Vector3(), pv = new THREE.Vector3(), aimNow = new THREE.Vector3(), focus = new THREE.Vector3(), shotAim = new THREE.Vector3();
  function setCam(elevDeg, d, aim, azDeg = 0) {
    const elev = THREE.MathUtils.degToRad(elevDeg), az = THREE.MathUtils.degToRad(azDeg);
    camera.position.set(aim.x + Math.sin(az) * Math.cos(elev) * d, aim.y + Math.sin(elev) * d, aim.z + Math.cos(az) * Math.cos(elev) * d);
    camera.lookAt(aim); camera.updateMatrixWorld();
  }
  /** Odległość i środek kadru, przy których obrys koła wypełnia ekran (pad = 1), dla wysokości elevDeg. Koło jest
      symetryczne wokół osi, więc wynik dla obrotu 0° wystarczy obrócić o bieżący kąt kamery. */
  function fitAt(elevDeg) {
    let d = CONFIG.idle.dist; const aim = new THREE.Vector3(0, 0.02, 0), th = Math.tan(THREE.MathUtils.degToRad(CONFIG.fov / 2));
    for (let it = 0; it < 8; it++) {
      setCam(elevDeg, d, aim);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const b of bounds) { pv.copy(b).project(camera); x0 = Math.min(x0, pv.x); x1 = Math.max(x1, pv.x); y0 = Math.min(y0, pv.y); y1 = Math.max(y1, pv.y); }
      camRight.setFromMatrixColumn(camera.matrixWorld, 0); camUp.setFromMatrixColumn(camera.matrixWorld, 1);
      aim.addScaledVector(camRight, ((x0 + x1) / 2) * th * camera.aspect * d).addScaledVector(camUp, ((y0 + y1) / 2) * th * d);
      d *= Math.max((x1 - x0) / 2, (y1 - y0) / 2);
    }
    return { e: elevDeg, d, aim };
  }
  const FIT_E0 = 10, FIT_DE = 2.5, FIT_N = 29;                     // 10°…80°
  function fitFrame() { fitTab = []; for (let i = 0; i < FIT_N; i++) fitTab.push(fitAt(FIT_E0 + i * FIT_DE)); }
  const fitNow = { d: 1, aim: new THREE.Vector3() };
  function fitLookup(elevDeg) {
    const f = clamp((elevDeg - FIT_E0) / FIT_DE, 0, FIT_N - 1.0001), i = Math.floor(f), u = f - i, a = fitTab[i], b = fitTab[i + 1];
    fitNow.d = a.d + (b.d - a.d) * u; fitNow.aim.lerpVectors(a.aim, b.aim, u);
    return fitNow;
  }
  let boxW = 800, boxH = 600;
  /** W pionie kamera patrzy bardziej z góry: koło jest wtedy okrąglejsze i wypełnia szerokość ekranu. */
  const idleElev = () => CONFIG.idle.elev + (1 - Math.min(1, camera.aspect)) * CONFIG.portraitElev;
  let shotAngle = null;
  const yAxis = new THREE.Vector3(0, 1, 0);
  /** Kamera z wartości animowanych przez GSAP: zbliżenie, wysokość, łuk, podążanie za kulką i „kick”. */
  function placeCamera(bp = focus) {
    if (!fitTab.length) return;
    const elev = idleElev() + cam.elev, az = CONFIG.idle.azim + cam.azim, f = fitLookup(elev);
    const pad = camera.aspect < 1 ? CONFIG.framePadPortrait : CONFIG.framePad;
    let d = (f.d / pad) * cam.zoom;
    d = Math.max(d, f.d / (narrow() ? A.camera.fitPadNarrow : .959));         // telefon: zbliżenie nigdy nie ucina misy
    aimNow.copy(f.aim).applyAxisAngle(yAxis, THREE.MathUtils.degToRad(az));
    const drift = narrow() ? 0 : Math.min(cam.follow,.023/Math.max(.001,Math.hypot(bp.x,bp.z)));
    aimNow.x += bp.x * drift; aimNow.z += bp.z * drift;
    let e = elev, a = az;
    if (cam.shot > 1e-4) {
      // ujęcie na wylosowaną liczbę: kamera na zewnątrz kieszeni z kulką, patrzy na nią i jedzie razem z wirnikiem
      const T = A.result.shot, k = cam.shot, b = S.ball.position;
      const azB = THREE.MathUtils.radToDeg(Math.atan2(b.x, b.z)) + T.azOff;
      const dS = T.size / (Math.tan(THREE.MathUtils.degToRad(CONFIG.fov / 2)) * Math.min(1, camera.aspect));
      const out = T.out_ / Math.hypot(b.x, b.z || 1e-6);                 // środek kadru lekko na zewnątrz: kulka i numer razem
      shotAim.set(b.x * (1 + out), b.y, b.z * (1 + out));
      // Rozwijamy kąt narastająco, aby przejście przez ±180° nie zmieniało kierunku najazdu.
      // W pełnym zbliżeniu można wybrać krótszą drogę powrotu bez zmiany kadru.
      const prev = k === 1 ? az : (shotAngle ?? az);
      shotAngle = prev + mod(azB-prev+180,360)-180;
      a = az + (shotAngle-az)*k;
      e = elev + (T.elev - elev) * k;
      d = d + (dS - d) * k;
      aimNow.lerp(shotAim, k);
    } else shotAngle = null;
    setCam(e, d, aimNow, a);
    if (cam.kick) {                                                      // przesunięcie kadru o cam.kick pikseli w pionie
      camUp.setFromMatrixColumn(camera.matrixWorld, 1);
      camera.position.addScaledVector(camUp, (cam.kick * 2 * d * Math.tan(THREE.MathUtils.degToRad(CONFIG.fov / 2))) / boxH);
      camera.updateMatrixWorld();
    }
    // mgła liczona od kamery – przy dalszej kamerze (telefon w pionie) nie przyciemnia koła
    S.scene.fog.near = d + 1.2; S.scene.fog.far = d + 6;
    S.devil.group.rotation.y += wrapPi(THREE.MathUtils.degToRad(az) - S.devil.group.rotation.y);   // diabełek stoi przodem do gracza
  }

  // Zmienia się wyłącznie sposób rysowania. Zegar, rzut, dźwięk i wynik są wspólne dla obu widoków.
  function draw() {
    if (disposed) return;
    if (lost) backup?.draw(rotorAngle, S.ball.position);
    else renderer.render(S.scene, camera);
  }

  // Usuwamy powiązania ze starymi buforami jeszcze na utraconym kontekście.
  // Modele i źródła tekstur zostają w pamięci na wypadek powrotu grafiki.
  function releaseGraphics() {
    const resources = new Set([S.scene.environment]);
    S.scene.traverse((o) => {
      if (o.isInstancedMesh) resources.add(o);
      if (o.geometry) resources.add(o.geometry);
      if (o.shadow) {
        o.shadow.dispose();
        o.shadow.map = o.shadow.mapPass = null;
      }
      for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
        if (resources.has(m)) continue;
        resources.add(m);
        for (const value of Object.values(m)) if (value?.isTexture) resources.add(value);
      }
    });
    for (const resource of resources) resource.dispose();
    environmentTarget?.dispose();
    environmentTarget = null;
  }

  function releaseRenderer() {
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss?.();
    try { if (S) releaseGraphics(); }
    finally { renderer.dispose(); canvas.remove(); }
  }

  function contextLost(event) {
    event.preventDefault();
    if (disposed) return;
    if (lost) { releaseGraphics(); return; }   // grafika zniknęła ponownie, zanim koło zdążyło wrócić
    lost = true;
    canvas.style.visibility = 'hidden';
    if (options.createWheel2D) {
      const flat = document.createElement('canvas');
      flat.className = 'r3d-backup';
      flat.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;touch-action:pan-y';
      flat.setAttribute('role', 'img');
      flat.setAttribute('aria-label', canvas.getAttribute('aria-label'));
      backup = options.createWheel2D(flat, container, { mirror: true });
      container.appendChild(flat);
      draw();
    }
    releaseGraphics();
  }

  // Mapa odbić pochodzi z renderowania na GPU, więc three.js nie ma z czego jej wczytać.
  // Odtwarzamy samo studio z buildScene (scene.js), bez drugiej kopii modeli i tekstur koła.
  function restoreEnvironment() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    try {
      for (const [x, y, z, color] of [[-6, 2, 4, '#ff3a0a'], [6, 1, -3, '#ff7a1a'], [0, -2, 7, '#b0100c']]) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(4, 3), new THREE.MeshBasicMaterial({ color }));
        panel.material.color.multiplyScalar(6);
        panel.position.set(x, y, z); panel.lookAt(0, 0, 0); room.add(panel);
      }
      environmentTarget = pmrem.fromScene(room, 0.04);
      const previous = S.scene.environment;
      S.scene.environment = environmentTarget.texture;
      for (const material of Object.values(S.materials)) {
        if (material.envMap === previous) material.envMap = S.scene.environment;
      }
    } finally { room.dispose(); pmrem.dispose(); }
  }

  // Po wewnętrznym odtworzeniu kontekstu przez three.js. Odsłaniamy dopiero gotową klatkę.
  function contextRestored() {
    if (disposed || !lost || renderer.getContext().isContextLost()) return;
    try {
      renderer.setPixelRatio(gov.settings.pixelRatio);
      renderer.setSize(boxW, boxH, false);
      restoreEnvironment();
      placeCamera();
      renderer.render(S.scene, camera);
      if (renderer.getContext().isContextLost()) return;
      lost = false; last = 0;
      canvas.style.visibility = '';
      backup?.destroy(); backup = null;
    } catch (error) {
      console.info('Ruletka: pozostaje koło 2D.', error);
    }
  }

  // ── pętla: jedna, napędzana przez gsap.ticker ──
  // GSAP w każdej klatce najpierw aktualizuje tweeny (kamera, diabełek, UI), potem woła tick(): fizyka (czas rzeczywisty)
  // i render. Jedno requestAnimationFrame dla wszystkiego, wartości z tweenów trafiają do tej samej klatki.
  function tick() {
    if (disposed) return;
    const now = performance.now();
    // Dekoracje w spoczynku nadrabiają najwyżej 0,25 s na klatkę.
    let dt = last ? Math.min(0.25, (now - last) / 1000) : 1 / 60;
    last = now;
    if (!lost) gov.tick(dt);
    // Po przycięciu klatek nadrabiamy brakujący czas rzutu, najwyżej do jego końca.
    // Przy zwykłym odświeżaniu zachowujemy dotychczasowe kroki animacji.
    if (run?.sim) {
      const elapsed = (now - run.started) / 1000;
      if (elapsed - run.t > 0.25) dt = Math.min(elapsed, LIFT + run.sim.tS + 1 / 30) - run.t;
    }
    while (dt > 1e-6) { const d = Math.min(1 / 30, dt); step(d); dt -= d; }
    draw();
  }
  function schedule() {
    if (disposed || options.autoplay === false) return;
    const on = visible && onScreen;
    if (on && !ticking) { ticking = true; last = 0; gsap.ticker.add(tick); }
    if (!on && ticking) { ticking = false; gsap.ticker.remove(tick); }
    if (!on && run && !bgTimer) { bgLast = performance.now(); bgTimer = setTimeout(background, 100); }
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
  const onVis = () => { visible = document.visibilityState !== 'hidden'; idlePause(!visible); pauseState(); };
  document.addEventListener('visibilitychange', onVis);
  const io = new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; pauseState(); }, { threshold: 0.01 });
  io.observe(container);
  function resize() {
    if (disposed) return;
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    if (lost) backup?.resize();
    else renderer.setSize(w, h, false);
    boxW = w; boxH = h;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    fitFrame();
    if (!ticking) { placeCamera(); draw(); }
  }
  const ro = new ResizeObserver(resize); ro.observe(container);
  canvas.addEventListener('webglcontextlost', contextLost);
  canvas.addEventListener('webglcontextrestored', contextRestored);
  try {
    placeRest(); S.rotor.rotation.y = rotorAngle;
    ballPrev.copy(S.ball.position); S.ball.visible = true; S.shadeBall(ballPrev,0,false);
    resize();
    schedule();
  } catch (error) { dispose(); throw error; }

  return {
    spin,
    /** START losowania od razu po kliknięciu (zanim serwer odpowie): oś czasu z etykietą „start”, UI dokłada swoje animacje. */
    begin() { if (!run) { buildSpinTimeline(); begun = true; } return tl; },
    /** Losowanie nie doszło do skutku (np. błąd serwera): pętle idle wracają. */
    cancel() {
      if (run || !begun) return;
      begun = false;
      tl.to(idle, { k: 1, duration: A.result.idleOn.dur, ease: A.result.idleOn.ease }, tl.time());
      if (hold) { tl.remove(hold); hold = null; }
    },
    get timeline() { return tl; },
    on(ev, cb) { (listeners[ev] ||= new Set()).add(cb); return () => listeners[ev].delete(cb); },
    off(ev, cb) { listeners[ev]?.delete(cb); },
    /** Ustaw kulkę w kieszeni (np. ostatni wynik po wejściu na stronę), bez animacji. */
    setRest(n) { if (!run) { restRel = restIn(indexOf(n)); placeRest(); } },
    get spinning() { return !!run; },
    /** Natychmiast kończy trwające losowanie: kulka od razu leży w kieszeni wyniku (np. po powrocie do karty w tle). */
    settle,
    get lastResult() { return lastResult; },
    get muted() { return audio.muted; },
    toggleMute() { return audio.toggle(); },
    /** Do testów: numer kieszeni pod kulką w tej chwili. */
    pocketUnderBall,
    /** Do testów: przewiń animację o dt sekund (bez czekania na klatki). */
    _advance(sec, stepDt = 1 / 60, render = true) { for (let t = 0; t < sec - 1e-9; t += stepDt) step(stepDt); if (render) draw(); },
    _ballPos() { const b = S.ball.position; return [b.x, b.y, b.z]; },
    _debug: { S, camera, renderer, gov },
    _state() { return { phase: run?.phase || 'idle', t: run?.t, s: run?.sim ? run.t - run.s0 : null, tLeave: run?.sim?.tLeave, tS: run?.sim?.tS, cam: { zoom: cam.zoom, elev: cam.elev, azim: cam.azim, follow: cam.follow, kick: cam.kick, shot: cam.shot }, center: (() => { const v = new THREE.Vector3().project(camera); return { x: v.x * boxW / 2, y: v.y * boxH / 2 }; })(), labels: tl ? { ...tl.labels } : null }; },
    dispose,
  };

  function dispose() {
    if (disposed) return;
    disposed = true;
    canvas.removeEventListener('webglcontextlost', contextLost);
    canvas.removeEventListener('webglcontextrestored', contextRestored);
    document.removeEventListener('visibilitychange', onVis);
    io.disconnect(); ro.disconnect();
    if (ticking) gsap.ticker.remove(tick);
    clearTimeout(bgTimer);
    clearTimeout(run?.deadline);
    run?.resolve(run.target);  // odblokuj oczekującą grę bez pokazywania wyniku po wyjściu
    run = null;
    tl?.kill(); idleTweens.forEach((t) => t?.kill()); headX.tween?.kill(); headY.tween?.kill();
    gsap.killTweensOf([cam, fx, idle, laugh, S.devil.head.rotation]);
    Object.values(listeners).forEach((set) => set.clear());
    audio.dispose();
    backup?.destroy(); backup = null;
    live.remove();
    releaseRenderer();
  }
}
