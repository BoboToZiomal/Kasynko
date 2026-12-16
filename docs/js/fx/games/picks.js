/* Diabełskie Kasyno – oprawa gier „odkryj pole”: Miny i Diabelska Wieża (2D, GSAP + wspólny silnik efektów).
   Czysta prezentacja: każde pole pokazuje to, co serwer już ujawnił (klejnot / żeton / bomba / czaszka).
   - bezpieczne pole: obrót kafla, iskry (więcej z każdym krokiem), „×mnożnik” nad polem, podskok licznika wypłaty,
   - pułapka: wybuch z dymem (w trybie pełnym ze wstrząsem i błyskiem), kaskada odsłaniania reszty planszy,
   - wypłata: zebrane pola rozbłyskują po kolei (potem gra pokazuje wynik i wspólne efekty wygranej).
   Ustawienia: FX.level() i FX.fast('dk.<gra>.fast') (szybkie animacje, domyślnie z profilu). */
import { gsap } from '../../../vendor/gsap/gsap.esm.min.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';
const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
const xTxt = (m) => String((Math.round(Number(m) * 100) / 100).toFixed(2)).replace('.', ',') + '×';

/**
 * { stage, board (siatka pól), kind: 'mines' | 'tower', pill (element z mnożnikiem / wypłatą – podskakuje), devil (Wieża) }.
 */
export function createPicks({ stage, board, kind, pill = null, devil = null }) {
  LOADER()?.load?.()?.then((m) => m?.warm?.()).catch(() => {});   // nakładka gotowa przed pierwszym efektem
  board.classList.add('fxp');                       // animację odsłaniania prowadzi GSAP, nie CSS
  const color = kind === 'mines' ? '#ff5a7a' : '#ffd23d';
  const f = () => (LOADER()?.fast(`dk.${kind}.fast`) ? 0.4 : 1);
  let tag = null;
  /** Na czas animacji GSAP kafel nie ma przejścia CSS na transform (inaczej każdy krok tweena by się „ciągnął”). */
  const hold = (el, sec) => { el.classList.add('fxa'); gsap.delayedCall(sec, () => el.classList.remove('fxa')); };

  /** „×mnożnik” unoszący się nad polem (jedna etykieta, kolejne odsłonięcia ją podmieniają). */
  function floatX(el, mult) {
    if (!tag) { tag = document.createElement('div'); tag.className = 'pick-x'; document.body.appendChild(tag); }
    const [x, y] = center(el);
    tag.textContent = xTxt(mult);
    tag.classList.toggle('gold', kind === 'tower');   // nie „tower” – ta klasa to plansza wieży w CSS
    gsap.killTweensOf(tag);
    gsap.timeline()
      .fromTo(tag, { left: x, top: y - el.offsetHeight * 0.35, xPercent: -50, yPercent: -50, autoAlpha: 0, scale: 0.6 },
        { autoAlpha: 1, scale: 1, y: -18, duration: 0.25 * f(), ease: 'back.out(2.2)' })
      .to(tag, { autoAlpha: 0, y: -38, duration: 0.45 * f(), ease: 'power1.in' }, 0.55 * f());
  }

  /** Bezpieczne pole: el – kafel (już narysowany jako klejnot / żeton), step – który to krok (1, 2, …), mult – mnożnik po nim. */
  function reveal(el, { step = 1, mult = null } = {}) {
    if (!el) return;
    const lv = level(), k = f();
    const ic = el.querySelector('svg');
    hold(el, 0.6 * k);
    gsap.fromTo(el, { rotationY: 100, transformPerspective: 500 }, { rotationY: 0, duration: 0.42 * k, ease: 'back.out(1.6)', clearProps: 'transform' });
    if (ic) gsap.fromTo(ic, { scale: 0.2, rotation: -20, autoAlpha: 0 }, { scale: 1, rotation: 0, autoAlpha: 1, duration: 0.45 * k, ease: 'back.out(2.4)', delay: 0.08 * k, clearProps: 'transform,opacity,visibility' });
    el.classList.remove('glint'); void el.offsetWidth; el.classList.add('glint');
    if (lv === 'off') return;
    if (mult != null) floatX(el, mult);
    if (pill) gsap.fromTo(pill, { scale: 1.12 }, { scale: 1, duration: 0.35, ease: 'back.out(3)', clearProps: 'transform' });
    if (lv === 'full') {
      const [x, y] = center(el);
      LOADER()?.sparks(x, y, { n: Math.min(60, 10 + step * 4), color });
    }
  }

  /** Pułapka: wybuch na polu, wstrząs planszy (tylko tryb pełny), w Wieży diabeł się śmieje. */
  function boom(el) {
    if (!el) return;
    const lv = level(), k = f();
    const ic = el.querySelector('svg');
    if (ic) gsap.fromTo(ic, { scale: 0.3, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 0.35 * k, ease: 'back.out(3)', clearProps: 'transform,opacity,visibility' });
    hold(el, 0.6 * k);
    gsap.fromTo(el, { scale: 1.18 }, { scale: 1, duration: 0.5 * k, ease: 'elastic.out(1, 0.4)', clearProps: 'transform' });
    if (devil) {
      gsap.timeline().to(devil, { scale: 1.18, rotation: -6, duration: 0.15 * k, ease: 'power2.out' })
        .to(devil, { rotation: 6, duration: 0.12 * k, repeat: 3, yoyo: true, ease: 'sine.inOut' })
        .to(devil, { scale: 1, rotation: 0, duration: 0.3 * k, ease: 'back.out(2)', clearProps: 'transform' });
    }
    if (lv === 'off') return;
    const [x, y] = center(el);
    if (lv === 'full') LOADER()?.explosion(x, y, { size: kind === 'mines' ? 0.8 : 0.7, sound: false });
    else LOADER()?.sparks(x, y, { n: 18, color: '#ff4d4d' });
  }

  /** Odsłonięcie reszty planszy po końcu gry: kafle pojawiają się falą od pola z pułapką (albo od środka). */
  function cascade(els, from = null) {
    if (!els.length || level() === 'off') return;
    const k = f();
    const [cx, cy] = from ? center(from) : center(board);
    const d = (el) => { const [x, y] = center(el); return Math.hypot(x - cx, y - cy); };
    const max = Math.max(1, ...els.map(d));
    els.forEach((el) => {
      const ic = el.querySelector('svg');
      if (ic) gsap.fromTo(ic, { scale: 0, autoAlpha: 0 }, { scale: 0.8, autoAlpha: 0.35, duration: 0.3 * k, delay: (0.15 + 0.45 * d(el) / max) * k, ease: 'back.out(2)', clearProps: 'transform,opacity,visibility' });
    });
  }

  /** Wypłata: zebrane pola rozbłyskują po kolei. Promise po ostatnim (wtedy gra pokazuje wynik). */
  function collect(els) {
    const lv = level(), k = f();
    if (lv === 'off' || !els.length) return Promise.resolve();
    const step = Math.min(0.08, 0.6 / els.length) * k;
    return new Promise((res) => {
      const tl = gsap.timeline({ onComplete: res });
      els.forEach((el, i) => {
        hold(el, i * step + 0.4 * k);
        tl.call(() => { el.classList.remove('glint'); void el.offsetWidth; el.classList.add('glint'); }, null, i * step);
        tl.fromTo(el, { scale: 1 }, { scale: 1.1, duration: 0.12 * k, yoyo: true, repeat: 1, ease: 'power1.inOut', clearProps: 'transform' }, i * step);
      });
      if (devil) tl.to(devil, { y: -6, duration: 0.12 * k, yoyo: true, repeat: 1, ease: 'power1.out', clearProps: 'transform' }, 0);
    });
  }

  return { reveal, boom, cascade, collect, reset() { if (tag) { gsap.killTweensOf(tag); tag.remove(); tag = null; } } };   // wyjście z gry: etykieta znika ze strony
}
