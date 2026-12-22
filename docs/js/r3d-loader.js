/* Diabełskie Kasyno – ładowanie koła ruletki 3D (three.js, moduł ES w js/roulette3d/).
   Gry (games.js, live.js) to zwykłe skrypty, więc moduł ładujemy dynamicznym import() dopiero przy wejściu do ruletki.
   Bez WebGL2 albo przy błędzie ładowania gra zostaje przy dotychczasowym kole (wheel3d.js / 2D). */
'use strict';

const Roulette3D = (() => {
  const VER = '167';                              // zwiększaj po zmianach w js/roulette3d/; ?v= tego pliku jest w app.js (FILES)
  let mod = null, ok = null, loaded = null;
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
  const load = () => (mod ||= import(new URL(`js/roulette3d/roulette.js?v=${VER}`, document.baseURI).href)
    .then((m) => { loaded = m; return m; })
    .catch((e) => { mod = null; throw e; }));
  /** Tworzy koło w elemencie el; zwraca obiekt z createRoulette (spin, setRest, settle, dispose…). */
  async function mount(el, opts = {}) {
    const m = await load();
    if (opts.isClosed?.()) return null;  // gracz wyszedł podczas ładowania modułu
    // tryb lekki: ograniczony ruch w systemie albo efekty „lekkie / wyłączone” w profilu (krótsze losowanie, bez ruchów kamery)
    return m.createRoulette(el, { reducedMotion: reducedMotion(), ...opts });
  }
  const colorLabel = (n) => (n === 0 ? 'Zero' : [App.colorOf(n) === 'red' ? 'Czerwone' : 'Czarne', n % 2 ? 'Nieparzyste' : 'Parzyste', n <= 18 ? '1–18' : '19–36'].join(' · '));
  /** Duży numer wyniku w rogu koła (ten sam wygląd co przy starym kole). */
  function revealHtml(n) {
    const col = n === 0 ? 'green' : App.colorOf(n);
    return `<div class="w3-num ${col}"><b>${n}</b></div><div class="w3-lbl">${colorLabel(n)}</div>`;
  }
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches || (typeof FX !== 'undefined' && FX.reduced());

  /**
   * Animacje UI gry dopisywane do osi czasu losowania (zdarzenie 'phase' koła):
   *   start  – przycisk się wciska, poprzedni wynik gaśnie w dół,
   *   result – znaczek wyniku wskakuje, pole wyniku na planszy pulsuje raz.
   * ui: { button?, reveal, board?, show?() → czy pokazać wynik (Live: tylko gdy widok koła jest „włączony”) }
   */
  function attachUi(r, ui) {
    const g = loaded.gsap, A = loaded.ANIM_CONFIG;
    ui.board?.classList.add('gs');                // CSS-owe pulsowanie pól wyłączone – robi to GSAP
    const clear = () => { ui.reveal.innerHTML = ''; ui.reveal.className = 'w3-reveal'; g.set(ui.reveal, { clearProps: 'opacity,transform' }); };
    function showResult(tl, at, n) {
      const red = reducedMotion(), R = A.result, el = ui.reveal;
      g.killTweensOf(el);
      el.innerHTML = revealHtml(n); el.className = 'w3-reveal on gs';
      g.set(el, { opacity: 1, y: 0 });
      const num = el.querySelector('.w3-num'), lbl = el.querySelector('.w3-lbl');
      const T = tl || g.timeline(), t0 = tl ? at : 0;
      if (red) T.fromTo(el, { opacity: 0 }, { opacity: 1, duration: A.reduced.fade, ease: 'none' }, t0);
      else {
        T.fromTo(num, { scale: 0 }, { scale: 1, duration: R.pop.dur, ease: R.pop.ease }, t0)
          .fromTo(lbl, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' }, t0 + 0.18);
      }
      const cell = ui.board?.querySelector(`.rc[data-k="straight:${n}"]`);
      if (cell) T.fromTo(cell, { filter: 'brightness(1)' }, { filter: `brightness(${R.pulse.brightness})`, duration: R.pulse.dur, ease: R.pulse.ease, yoyo: true, repeat: 1, clearProps: 'filter' }, t0);
    }
    r.on('phase', ({ name, tl, at, target }) => {
      if (name === 'start') {
        const P = A.start.press, F = A.start.fadeOut;
        if (ui.button && !reducedMotion()) {
          tl.to(ui.button, { scale: P.scale, duration: P.down, ease: 'power2.out' }, 'start').to(ui.button, { scale: 1, duration: P.up, ease: P.ease }, P.down);
        }
        const previous = ui.reveal.firstChild;
        if (previous) tl.to(ui.reveal, { opacity: 0, y: reducedMotion() ? 0 : F.y, duration: F.dur, ease: F.ease }, 'start')
          .call(() => { if (ui.reveal.firstChild === previous) clear(); }, null, F.dur);
      }
      if (name === 'result' && (!ui.show || ui.show())) showResult(tl, at, target);
    });
    return { showResult: (n) => showResult(null, 0, n), clear, shown: (n) => ui.reveal.querySelector('.w3-num b')?.textContent === String(n) };
  }

  /** Historia: nowe kółko wsuwa się z lewej, pozostałe przesuwają się płynnie (FLIP). items – kolejne elementy po zmianie;
      before – położenia (left) elementów sprzed zmiany, przypisane do nowych indeksów; fresh – nowy element. */
  function slideHistory(items, before, fresh) {
    if (!loaded || reducedMotion()) return;
    const g = loaded.gsap, H = loaded.ANIM_CONFIG.result.history;
    items.forEach((el, i) => {
      if (el === fresh || before[i] === undefined) return;
      const dx = before[i] - el.getBoundingClientRect().left;
      if (Math.abs(dx) > 0.5) g.fromTo(el, { x: dx }, { x: 0, duration: H.dur, ease: H.ease, clearProps: 'transform' });
    });
    if (fresh) g.fromTo(fresh, { x: H.from, opacity: 0 }, { x: 0, opacity: 1, duration: H.dur, ease: H.ease, clearProps: 'transform,opacity' });
  }

  return {
    supported, load, mount, revealHtml, attachUi, slideHistory,
    /** Czy animacje GSAP są dostępne (moduł koła załadowany). */
    get ready() { return !!loaded; },
  };
})();
