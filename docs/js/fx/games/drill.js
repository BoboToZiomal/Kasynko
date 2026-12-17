/* Diabełskie Kasyno – oprawa „Diabelskich Wierteł” (2D, GSAP + wspólny silnik efektów).
   Czysta prezentacja: mnożniki, na których stają wiertła, losuje serwer; gra animuje wiercenie, a tu dokładamy efekty:
   - wiercenie: odpryski skały i iskry spod świdra (im głębiej, tym gorętsze i gęstsze), żarzący się czubek świdra,
   - przekroczenie celu przez moje wiertło: iskry wzdłuż linii celu i podbicie licznika,
   - zatrzymanie wiertła: kłąb pyłu i drgnięcie szybu,
   - wygrana: fontanna złotych iskier z otworu (ilość wg mnożnika); dalej wspólny efekt wygranej i monety do salda.
   Ustawienia: FX.level(); szybkie animacje gry skracają efekty. */
import { gsap } from '../../../vendor/gsap/gsap.esm.min.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';
const rectOf = (el) => el.getBoundingClientRect();

/** { stage: .dr-stage, fast: () => bool (szybkie animacje gry) }. */
export function createDrill({ stage, fast = () => false }) {
  if (level() === 'off') return null;
  LOADER()?.load?.()?.then((m) => m?.warm?.()).catch(() => {});
  stage.classList.add('fxx');
  const lastSpark = [0, 0, 0];
  const cols = () => [...stage.querySelectorAll('.dr-col')];
  /** Punkt czubka świdra (dół wiertła). */
  const tip = (col) => { const r = rectOf(col.querySelector('.dr-drill')); return [r.left + r.width / 2, r.bottom - r.width * 0.06]; };

  /** Klatka wiercenia: i – wiertło, d – głębokość 0…1 (względem dna szybu), now – performance.now(). */
  function dig(i, d, now) {
    const col = cols()[i];
    if (!col) return;
    col.style.setProperty('--dr-heat', Math.min(1, d * 1.15).toFixed(3));
    const full = level() === 'full';
    if (now - lastSpark[i] < (full ? 110 : 320)) return;
    lastSpark[i] = now;
    const [x, y] = tip(col);
    LOADER()?.sparks?.(x, y, { n: full ? Math.round(3 + d * 7) : 2, color: d > 0.66 ? '#ffc23a' : d > 0.33 ? '#ff7a1a' : '#c99a6a', up: true, power: 0.7 + d * 0.5 });
  }

  /** Moje wiertło przekroczyło cel. */
  function pass(i) {
    const col = cols()[i];
    if (!col) return;
    const ln = col.querySelector('.dr-line'), pill = col.querySelector('.dr-pill');
    if (ln) {
      const r = rectOf(ln), full = level() === 'full';
      for (const fx of full ? [0.2, 0.5, 0.8] : [0.5]) LOADER()?.sparks?.(r.left + r.width * fx, r.top, { n: full ? 12 : 6, color: '#ffd23d' });
      gsap.fromTo(ln, { opacity: 1, borderTopColor: '#fff3b0' }, { borderTopColor: '#ffd23daa', duration: 0.6 * (fast() ? 0.5 : 1), clearProps: 'borderTopColor,opacity' });
    }
    if (pill) gsap.fromTo(pill, { scale: 1.18 }, { scale: 1, duration: 0.4, ease: 'back.out(3)', clearProps: 'transform' });
  }

  /** Wiertło stanęło (d – głębokość 0…1). */
  function stop(i, d) {
    const col = cols()[i];
    if (!col) return;
    const [x, y] = tip(col);
    LOADER()?.sparks?.(x, y, { n: level() === 'full' ? 10 : 4, color: '#9a8a80', up: true, power: 0.6 });
    if (level() === 'full' && !fast()) {
      const sh = col.querySelector('.dr-shaft');
      if (sh) gsap.fromTo(sh, { x: -3 }, { x: 0, duration: 0.28, ease: 'elastic.out(1.2, 0.3)', clearProps: 'transform' });
    }
    gsap.to(col, { '--dr-heat': d * 0.4, duration: 0.8, ease: 'power1.out' });
  }

  /** Wynik mojego wiertła: fontanna z otworu przy wygranej. */
  function result(i, won, mult) {
    const col = cols()[i];
    if (!col || !won) return;
    const r = rectOf(col.querySelector('.dr-shaft'));
    const k = Math.min(1, Math.log10(Math.max(1, mult)) / 2);
    LOADER()?.sparks?.(r.left + r.width / 2, r.top + 14, { n: Math.round((level() === 'full' ? 30 : 12) + 60 * k), color: '#ffd23d', up: true, power: 1.1 + k * 0.6 });
  }

  function reset() {
    lastSpark.fill(0);
    cols().forEach((c) => { gsap.killTweensOf(c); c.style.setProperty('--dr-heat', '0'); });
  }

  return { dig, pass, stop, result, reset };
}
