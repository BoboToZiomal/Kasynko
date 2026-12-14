/* Diabełskie Kasyno – „Drezdenko kontra Chybice” premium: ładowanie modułów ES z js/nvp3d/ (sekwencer, później scena 3D).
   nvp.js to zwykły skrypt, więc moduły ładujemy dynamicznym import() dopiero przy wejściu do gry.
   Tryb DEBUG (wymuszanie wyników do testowania animacji) działa WYŁĄCZNIE na localhost z ?debug=1 –
   na produkcji moduł debug.js nie jest nawet pobierany. */
'use strict';

const NvP3D = (() => {
  const VER = '109';                              // zwiększaj razem z ?v= w index.html
  let seq = null, dbg = null;
  const url = (f) => new URL(`js/nvp3d/${f}?v=${VER}`, document.baseURI).href;
  const once = (get, set, f) => get() || set(import(url(f)).catch((e) => { set(null); throw e; }));
  /** Czy wolno włączyć tryb DEBUG: tylko lokalny serwer + ?debug=1 (w adresie przed albo po #). */
  function debugAllowed() {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return false;
    const q = new URLSearchParams(location.search || (location.hash.split('?')[1] || ''));
    return q.get('debug') === '1';
  }
  return {
    VER,
    debugAllowed,
    /** Sekwencer: { events, player, quality } */
    loadSequencer: () => once(() => seq, (v) => (seq = v), 'main.js'),
    /** Moduł trybu DEBUG – odmawia poza localhost. */
    loadDebug: () => (debugAllowed() ? once(() => dbg, (v) => (dbg = v), 'debug.js') : Promise.reject(new Error('debug: niedostępny'))),
  };
})();
