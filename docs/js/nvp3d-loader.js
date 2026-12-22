/* Diabełskie Kasyno – „Drezdenko kontra Chybice” premium: ładowanie modułów ES z js/nvp3d/ (sekwencer, później scena 3D).
   nvp.js to zwykły skrypt, więc moduły ładujemy dynamicznym import() dopiero przy wejściu do gry.
   Tryb DEBUG (wymuszanie wyników do testowania animacji) działa WYŁĄCZNIE na localhost z ?debug=1 –
   na produkcji moduł debug.js nie jest nawet pobierany. */
'use strict';

const NvP3D = (() => {
  const VER = '160';                              // zwiększaj po zmianach w js/nvp3d/; ?v= tego pliku jest w app.js (FILES)
  let seq = null, dbg = null;
  const url = (f) => new URL(`js/nvp3d/${f}?v=${VER}`, document.baseURI).href;
  const once = (get, set, f) => get() || set(import(url(f)).catch((e) => { set(null); throw e; }));
  /** Czy wolno włączyć tryb DEBUG: tylko lokalny serwer + ?debug=1 (w adresie przed albo po #). */
  function debugAllowed() {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return false;
    const q = new URLSearchParams(location.search || (location.hash.split('?')[1] || ''));
    return q.get('debug') === '1';
  }
  let ok = null, scn = null;
  /** Czy przeglądarka udźwignie scenę 3D (WebGL2). Sprawdzane raz; bez tego gra zostaje przy wersji 2D. */
  function supported() {
    if (ok !== null) return ok;
    ok = false;
    try {
      if (typeof IntersectionObserver === 'undefined' || typeof ResizeObserver === 'undefined') return ok;
      const gl = document.createElement('canvas').getContext('webgl2');
      if (gl) { ok = true; gl.getExtension('WEBGL_lose_context')?.loseContext(); }
    } catch { ok = false; }
    return ok;
  }
  return {
    VER,
    supported,
    debugAllowed,
    /** Scena 3D (three.js): { createScene } */
    loadScene: () => once(() => scn, (v) => (scn = v), 'scene.js'),
    /** Sekwencer: { events, player, quality } */
    loadSequencer: () => once(() => seq, (v) => (seq = v), 'main.js'),
    /** Moduł trybu DEBUG – odmawia poza localhost. */
    loadDebug: () => (debugAllowed() ? once(() => dbg, (v) => (dbg = v), 'debug.js') : Promise.reject(new Error('debug: niedostępny'))),
  };
})();
