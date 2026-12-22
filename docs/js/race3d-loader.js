/* Diabełskie Kasyno – ładowanie sceny Piekielnego Wyścigu (three.js, moduły ES w js/race3d/).
   race.js to zwykły skrypt, więc scenę ładujemy dynamicznym import() dopiero po wejściu na #/race.
   Bez WebGL2, przy „ogranicz ruch” albo po błędzie ładowania – prosty wyścig 2D na canvasie (ten sam przebieg z sim.js). */
'use strict';

const Race3D = (() => {
  const VER = '135';                              // zwiększaj po zmianach w js/race3d/; ?v= tego pliku jest w app.js (FILES)
  let ok = null;
  const url = (f) => new URL(`js/race3d/${f}?v=${VER}`, document.baseURI).href;

  /** Czy przeglądarka udźwignie three.js (WebGL2). Sprawdzane raz. */
  function supported() {
    if (ok !== null) return ok;
    ok = false;
    try {
      if (typeof ResizeObserver === 'undefined') return ok;
      const gl = document.createElement('canvas').getContext('webgl2');
      if (gl) { ok = true; gl.getExtension('WEBGL_lose_context')?.loseContext(); }
    } catch { ok = false; }
    return ok;
  }
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches || (typeof FX !== 'undefined' && FX.reduced());
  /** Słabsze urządzenie: mało rdzeni/pamięci albo efekty „lekkie” w profilu – od razu niska jakość. */
  const weak = () => (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 3 || (typeof FX !== 'undefined' && FX.level?.() === 'lite');

  /**
   * Tworzy canvas w host i scenę: { mode: '3d'|'2d', canvas, setRound, frame(roundMs, dt), info(roundMs), resize(w, h), dispose(), low }.
   * opts.flat = true wymusza 2D, opts.low – niska jakość 3D (domyślnie na słabszych urządzeniach).
   */
  async function mount(host, opts = {}) {
    const canvas = () => { const c = document.createElement('canvas'); c.className = 'rc-cv'; host.prepend(c); return c; };
    const flat = opts.flat || reducedMotion() || !supported();
    if (!flat) {
      const cv = canvas();
      try {
        const m = await import(url('scene.js'));
        const low = opts.low ?? weak();
        return Object.assign(m.createRaceScene(cv, { low }), { mode: '3d', low, canvas: cv });
      } catch (e) {
        cv.remove();                                 // canvas z kontekstem WebGL nie da już kontekstu 2D
        console.warn('Wyścig 3D niedostępny – wersja 2D', e);
      }
    }
    const m = await import(url('flat.js'));
    const cv = canvas();
    return Object.assign(m.createFlatRace(cv), { mode: '2d', low: true, canvas: cv });
  }

  return { supported, reducedMotion, mount, VER };
})();
