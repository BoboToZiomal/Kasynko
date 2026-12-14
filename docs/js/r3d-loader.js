/* Diabełskie Kasyno – ładowanie koła ruletki 3D (three.js, moduł ES w js/roulette3d/).
   Gry (games.js, live.js) to zwykłe skrypty, więc moduł ładujemy dynamicznym import() dopiero przy wejściu do ruletki.
   Bez WebGL2 albo przy błędzie ładowania gra zostaje przy dotychczasowym kole (wheel3d.js / 2D). */
'use strict';

const Roulette3D = (() => {
  const VER = '103';                              // zwiększaj razem z ?v= w index.html
  let mod = null, ok = null;
  // dźwięki koła idą za przełącznikiem dźwięku na stronie (audio.js czyta window.Sound)
  if (typeof Sound !== 'undefined' && !window.Sound) window.Sound = Sound;

  /** Czy przeglądarka udźwignie three.js (WebGL2). Sprawdzane raz. */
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
  const load = () => (mod ||= import(new URL(`js/roulette3d/roulette.js?v=${VER}`, document.baseURI).href).catch((e) => { mod = null; throw e; }));
  /** Tworzy koło w elemencie el; zwraca obiekt z createRoulette (spin, setRest, settle, dispose…). */
  async function mount(el, opts) {
    const m = await load();
    return m.createRoulette(el, opts);
  }
  const colorLabel = (n) => (n === 0 ? 'Zero' : [App.colorOf(n) === 'red' ? 'Czerwone' : 'Czarne', n % 2 ? 'Nieparzyste' : 'Parzyste', n <= 18 ? '1–18' : '19–36'].join(' · '));
  /** Duży numer wyniku w rogu koła (ten sam wygląd co przy starym kole). */
  function revealHtml(n) {
    const col = n === 0 ? 'green' : App.colorOf(n);
    return `<div class="w3-num ${col}"><b>${n}</b></div><div class="w3-lbl">${colorLabel(n)}</div>`;
  }
  return { supported, load, mount, revealHtml };
})();
