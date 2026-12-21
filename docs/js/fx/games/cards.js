/* Diabełskie Kasyno – oprawa gier karcianych: Blackjack, Baccarat, Blackjack Live (CSS-3D + GSAP).
   Czysta prezentacja: karty, kolejność i wynik pochodzą z serwera; moduł tylko je pokazuje.
   - rozdanie: karta wylatuje z buta (prawy górny róg stołu), łuk z obrotem, w locie odwraca się licem do góry,
     ląduje z cieniem, który maleje wraz z wysokością; zakryta karta przylatuje grzbietem do góry,
   - odkrycie zakrytej karty krupiera: uniesienie i obrót 3D (grzbiet → lico),
   - wynik ręki: Blackjack / naturalna – złota obwódka i błysk, wygrana – zielona obwódka, fura – czerwone przygaszenie
     i krótkie drgnięcie; wszystko jednorazowe (bez pętli i migania).
   Gra rysuje karty jak dotąd (klasy .deal / .flip z animation-delay); run(root) przejmuje je zamiast animacji CSS.
   Ustawienia: FX.level() (wyłączone → zostają dotychczasowe animacje CSS) i FX.fast('dk.<gra>.fast'). */
import { gsap } from '../../../vendor/gsap/gsap.esm.min.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';
/** Po animacji karta wraca do czystego stylu z CSS (GSAP zostawia translate/rotate/scale i transform w style). */
const clean = (el, extra = '') => {
  gsap.set(el, { clearProps: 'transform' + extra });
  for (const k of ['translate', 'rotate', 'scale', 'transform']) el.style.removeProperty(k);
};

/** Prostokąt, w którym karta jest widoczna (przodkowie z overflow ≠ visible przycinają lot). */
function visibleRect(el, stop) {
  let r = { left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 };
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflow !== 'visible' || cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
      const q = p.getBoundingClientRect();
      r = { left: Math.max(r.left, q.left), top: Math.max(r.top, q.top), right: Math.min(r.right, q.right), bottom: Math.min(r.bottom, q.bottom) };
    }
    if (p === stop) break;
  }
  return r;
}

/**
 * { table – stół (wyznacza położenie buta), key – nazwa gry do ustawienia „szybkie animacje” (dk.<key>.fast) }.
 * Zwraca { run(root) → czy przejął animacje, mark(cards, kind), fast(), reset() }.
 */
export function createCards({ table, key }) {
  LOADER()?.load?.()?.then((m) => m?.warm?.()).catch(() => {});   // nakładka gotowa przed pierwszym efektem (iskry)
  const fast = () => !!LOADER()?.fast(`dk.${key}.fast`);
  const k = () => (fast() ? 0.6 : 1);
  const live = new Set();                                          // trwające animacje (do sprzątania przy wyjściu)

  /** But: prawy górny róg stołu, ale wewnątrz obszaru, w którym karta jest widoczna. */
  function shoeFor(el) {
    const t = table.getBoundingClientRect(), v = visibleRect(el, table);
    const x = Math.min(t.right - 46, v.right - 40), y = Math.max(t.top + 34, v.top + 30);
    return [Math.max(v.left + 30, x), Math.min(v.bottom - 30, y)];
  }

  /** Dwie strony karty na czas animacji: lico (.pc-f pod napisami) i grzbiet (.pc-b obrócony o 180°). */
  function twoSided(el) {
    if (el.classList.contains('fx3d')) return;
    el.classList.add('fx3d');
    el.insertAdjacentHTML('afterbegin', '<i class="pc-f"></i><i class="pc-b"></i>');
  }
  function plain(el) {
    el.classList.remove('fx3d');
    el.querySelectorAll(':scope > .pc-f, :scope > .pc-b').forEach((n) => n.remove());
  }
  function track(tl, el) {
    live.add(tl);
    tl.eventCallback('onComplete', () => { live.delete(tl); plain(el); clean(el, ',opacity,visibility,zIndex'); });
  }

  /** Rozdanie jednej karty z buta; delay w sekundach. */
  function deal(el, delay) {
    const faceUp = !el.classList.contains('back');
    // obrót z CSS (np. trzecia karta w Baccaracie leży bokiem) – animacja kończy się dokładnie w nim
    const tf = getComputedStyle(el).transform;
    let base = 0;
    if (tf && tf !== 'none') { try { const m = new DOMMatrixReadOnly(tf); base = Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI); } catch { /* bez obrotu */ } }
    const r = el.getBoundingClientRect();
    const [sx, sy] = shoeFor(el);
    const dx = sx - (r.left + r.width / 2), dy = sy - (r.top + r.height / 2);
    const s = k(), dur = (0.5 + Math.min(0.2, Math.hypot(dx, dy) / 2500)) * s;
    if (faceUp) twoSided(el);
    gsap.set(el, { autoAlpha: 0, zIndex: 5 });
    const tl = gsap.timeline({ delay });
    // Rzut po łuku. Obrót zaczyna się po wyjściu z buta, a kończy przed kontaktem ze stołem.
    const lift = Math.min(34, r.height * 0.33);
    tl.set(el, { autoAlpha: 1, x: dx, y: dy, rotation: base - 24, rotationY: faceUp ? 180 : 0,
      rotationX: 12, scale: 0.88, transformPerspective: 900 })
      .to(el, { x: 0, rotation: base, rotationX: 0, duration: dur, ease: 'power1.out' }, 0)
      .to(el, { y: dy * 0.42 - lift, scale: 1.07, duration: dur * 0.38, ease: 'power1.out' }, 0)
      .to(el, { y: 0, scale: 1, duration: dur * 0.62, ease: 'sine.inOut' }, dur * 0.38)
      .to(el, { rotationY: 0, duration: dur * 0.68, ease: 'sine.inOut' }, dur * 0.1)
      .fromTo(el.querySelector('.pc-f') || el, { boxShadow: '0 19px 24px rgba(0,0,0,.38)' },
        { boxShadow: '0 4px 10px rgba(0,0,0,.4)', duration: dur * 0.62, ease: 'sine.in', clearProps: 'boxShadow' }, dur * 0.38);
    track(tl, el);
  }

  /** Odkrycie zakrytej karty (lico już narysowane): uniesienie, obrót grzbiet → lico, opadnięcie. */
  function reveal(el, delay) {
    twoSided(el);
    const s = k();
    gsap.set(el, { rotationY: 180, transformPerspective: 700, zIndex: 5 });
    const tl = gsap.timeline({ delay });
    tl.to(el, { y: -el.offsetHeight * 0.14, rotation: -5, scale: 1.08, duration: 0.32 * s, ease: 'sine.out' })
      .to(el, { rotationY: 0, duration: 0.5 * s, ease: 'sine.inOut' }, 0.08 * s)
      .to(el, { y: 0, rotation: 0, scale: 1, duration: 0.35 * s, ease: 'sine.inOut' }, 0.32 * s);
    track(tl, el);
  }

  /** Przejmuje nowe karty pod root (klasy .deal / .flip z opóźnieniem z animation-delay). false = zostaje CSS. */
  function run(root) {
    if (!root || level() === 'off') return false;
    root.querySelectorAll('.pcard.deal, .pcard.flip').forEach((el) => {
      const raw = el.style.animationDelay;
      const delay = (parseFloat(raw) || 0) / (raw.endsWith('ms') ? 1000 : 1);
      const flip = el.classList.contains('flip');
      el.classList.remove('deal', 'flip');
      el.style.animationDelay = '';
      if (level() === 'lite') {
        const tl = gsap.timeline({ delay });
        tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.14 * k() });
        track(tl, el);
      } else if (flip) reveal(el, delay); else deal(el, delay);
    });
    return true;
  }

  /** Wynik ręki na kartach: 'bj' (blackjack / naturalna), 'win', 'bust' (fura), 'lose'. Jednorazowo. */
  function mark(cards, kind) {
    cards = [...cards].filter(Boolean);
    if (!cards.length || level() === 'off') return;
    const s = k(), full = level() === 'full';
    cards.forEach((c) => c.classList.remove('fx-bj', 'fx-win', 'fx-bust', 'fx-lose'));
    if (kind === 'bj' || kind === 'win') {
      cards.forEach((c, i) => {
        c.classList.add(kind === 'bj' ? 'fx-bj' : 'fx-win');
        gsap.fromTo(c, { y: 0 }, { y: -8, duration: 0.16 * s, yoyo: true, repeat: 1, ease: 'power2.out', delay: i * 0.06 * s, onComplete: () => clean(c) });
      });
      if (full && kind === 'bj') {
        const r = cards[cards.length - 1].getBoundingClientRect();
        LOADER()?.sparks?.(r.left + r.width / 2, r.top + r.height / 2, { n: 36, color: '#ffd23d' });
      }
    } else if (kind === 'bust') {
      cards.forEach((c) => c.classList.add('fx-bust'));
      if (full) gsap.fromTo(cards, { x: 0 }, { x: 4, duration: 0.05, yoyo: true, repeat: 5, ease: 'none', onComplete: () => cards.forEach((c) => clean(c)) });
    } else if (kind === 'lose') cards.forEach((c) => c.classList.add('fx-lose'));
  }

  function reset() { live.forEach((tl) => tl.kill()); live.clear(); }

  return { run, mark, fast, reset };
}
