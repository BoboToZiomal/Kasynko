/* Diabełskie Kasyno – silnik efektów: NAKŁADKA. Jedno wspólne płótno WebGL (three.js) nad całą stroną gry, na efekty
   pełnoekranowe (monety, fajerwerki, wybuchy, iskry, konfetti, przyciemnienie z promieniami).
   - tworzona leniwie przy pierwszym efekcie (strona główna jej nie ładuje), potem używana przez wszystkie gry,
   - rysuje tylko wtedy, gdy coś się dzieje: bez efektów płótno jest ukryte, a pętla odpięta od gsap.ticker,
   - automatyczna jakość (QualityGovernor): przy spadku FPS niższy pixelRatio i mniej cząsteczek,
   - bez WebGL – null (efekty DOM, np. napis i licznik wielkiej wygranej, działają dalej).
   Współrzędne efektów: piksele okna przeglądarki (jak getBoundingClientRect). */
import * as THREE from '../../vendor/three/three.module.min.js';
import { gsap } from '../../vendor/gsap/gsap.esm.min.js';
import { createFx } from './particles.js';
import { QualityGovernor, LEVELS } from './quality.js';

let inst = null, failed = false;
/** Istniejąca nakładka (bez tworzenia). */
export const peekOverlay = () => inst;

/** opts: { particles() } – mnożnik liczby cząsteczek z ustawień (pełne 1, lekkie ~0,35, wyłączone 0), czytany na bieżąco. */
export function overlay(opts = {}) {
  if (inst) return inst;
  if (failed) return null;
  const mobile = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
  const canvas = document.createElement('canvas');
  canvas.className = 'fx-overlay';
  canvas.setAttribute('aria-hidden', 'true');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
  } catch (e) {
    failed = true;
    console.info('Efekty: bez nakładki WebGL (' + (e?.message || e) + ')');
    return null;
  }
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const gov = new QualityGovernor({ target: mobile ? 45 : 60, start: mobile ? 1 : 0, devicePixelRatio: dpr, onChange: (s) => { renderer.setPixelRatio(s.pixelRatio); fx.setPixelRatio(s.pixelRatio); } });
  renderer.setPixelRatio(gov.settings.pixelRatio);
  const fx = createFx({ particles: () => (opts.particles ? opts.particles() : 1) * gov.settings.particles });
  fx.state.pile = false;                                   // monety spadają poza ekran (bez stosu na dole okna)
  let W = 0, H = 0;
  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    renderer.setSize(W, H, false);
    fx.layout(W, H, renderer.getPixelRatio());
  }
  resize();
  window.addEventListener('resize', resize);
  document.body.appendChild(canvas);
  canvas.hidden = true;

  let ticking = false, last = 0, holdUntil = 0;
  const fps = { value: 0, min: Infinity, frames: 0 };
  function tick() {
    const now = performance.now();
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
    last = now;
    fx.update(dt);
    gov.tick(dt);
    if (dt > 0) { fps.value = fps.value ? fps.value * 0.9 + 0.1 / dt : 1 / dt; if (++fps.frames > 30) fps.min = Math.min(fps.min, fps.value); }
    renderer.render(fx.scene, fx.cam);
    if (!fx.active() && now > holdUntil) stop();
  }
  function start() {
    if (ticking) return;
    ticking = true; last = 0; canvas.hidden = false;
    gsap.ticker.add(tick);
  }
  function stop() {
    if (!ticking) return;
    ticking = false;
    gsap.ticker.remove(tick);
    renderer.clear();
    canvas.hidden = true;
  }
  // karta w tle: requestAnimationFrame i tak staje; po powrocie dt jest przycinany (bez skoku cząsteczek)
  document.addEventListener('visibilitychange', () => { last = 0; });

  inst = {
    fx, canvas, renderer, gov,
    get size() { return { W, H }; },
    /** Wzbudza pętlę (efekt właśnie wystartował); hold – minimalny czas działania w sekundach (np. czekanie na tweeny). */
    wake(hold = 0) { holdUntil = Math.max(holdUntil, performance.now() + hold * 1000); start(); },
    /** Natychmiastowe sprzątnięcie wszystkich efektów (np. wyjście z gry). */
    clear() { fx.clear(); fx.state.pile = false; holdUntil = 0; stop(); },
    get running() { return ticking; },
    /** Kompiluje shadery z góry (w wolnej chwili po wejściu do gry), żeby pierwszy efekt nie przycinał. */
    warm() {
      try {
        renderer.compile(fx.scene, fx.cam);
        // tekstury (dym, iskry, monety) też na kartę graficzną od razu – inaczej pierwszy wybuch czeka na ich wgranie
        fx.scene.traverse((o) => {
          for (const m of [].concat(o.material || [])) {
            for (const t of [m.map, m.matcap, ...Object.values(m.uniforms || {}).map((u) => u?.value)]) if (t?.isTexture) renderer.initTexture(t);
          }
        });
        // jedna pusta klatka z widocznym płótnem: przeglądarka zakłada warstwę kompozycji teraz, nie przy pierwszym efekcie
        if (!ticking) { canvas.hidden = false; renderer.render(fx.scene, fx.cam); requestAnimationFrame(() => requestAnimationFrame(() => { if (!ticking) { renderer.clear(); canvas.hidden = true; } })); }
      } catch { /* tylko optymalizacja */ }
    },
    stats() { return { ...fx.stats(), running: ticking, fps: Math.round(fps.value), minFps: fps.min === Infinity ? null : Math.round(fps.min), quality: LEVELS[gov.level].id, pixelRatio: renderer.getPixelRatio() }; },
  };
  return inst;
}
