/* Diabełskie Kasyno – oprawa „Piekielnej Przeprawy” (2D, GSAP + wspólny silnik efektów).
   Czysta prezentacja: przebieg losuje serwer przy starcie; tu tylko pokazujemy kolejne pasy i wynik.
   - przebyty pas: podbicie znacznika mnożnika, iskry spod kratki (więcej z każdym pasem), podskok licznika wypłaty,
   - żar: im dalej, tym mocniej czerwieni się ulica (stały wygląd z płynnym przejściem, bez pulsowania),
   - wózek: wybuch na nakładce w miejscu koziołka (w trybie pełnym ze wstrząsem i błyskiem), w lekkim – iskry,
   - meta: konfetti i iskry przy bramie.
   Ustawienia: FX.level() i FX.fast('dk.cross.fast'). */
import { gsap } from '../../../vendor/gsap/gsap.esm.min.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';
const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

/** { stage, road, pill (licznik wypłaty – podskakuje) }. */
export function createCross({ stage, road, pill = null }) {
  LOADER()?.load?.()?.then((m) => m?.warm?.()).catch(() => {});   // nakładka gotowa przed pierwszym efektem
  const k = () => (LOADER()?.fast('dk.cross.fast') ? 0.5 : 1);
  stage.classList.add('fxx');

  /** Żar ulicy: 0 (start) … 1 (ostatni pas). */
  function heat(step, lanes) {
    const v = level() === 'off' || !lanes ? 0 : Math.max(0, Math.min(1, step / lanes));
    stage.style.setProperty('--cx-heat', v.toFixed(3));
  }

  /** Koziołek wylądował na pasie lane (element .cx-lane): step – numer pasa, lanes – ile wszystkich. */
  function land(lane, { step = 1, lanes = 1 } = {}) {
    heat(step, lanes);
    if (!lane || level() === 'off') return;
    const s = k(), x = lane.querySelector('.cx-x'), grate = lane.querySelector('.cx-grate');
    if (x) gsap.fromTo(x, { scale: 1.45 }, { scale: 1, duration: 0.45 * s, ease: 'back.out(3)', clearProps: 'transform' });
    if (pill) gsap.fromTo(pill, { scale: 1.12 }, { scale: 1, duration: 0.35 * s, ease: 'back.out(3)', clearProps: 'transform' });
    if (level() === 'full' && grate) {
      const [cx, cy] = center(grate);
      LOADER()?.sparks?.(cx, cy, { n: Math.min(60, 10 + Math.round(40 * step / lanes)), color: step / lanes > 0.6 ? '#ff7a1a' : '#ffd23d' });
    }
  }

  /** Wózek trafił koziołka. true = efekt pokazany (gra nie robi już własnego wstrząsu CSS). */
  function crash(goat) {
    if (!goat || level() === 'off') return false;
    const [cx, cy] = center(goat);
    if (level() === 'full') LOADER()?.explosion?.(cx, cy, { size: 0.9, sound: false });
    else {
      LOADER()?.sparks?.(cx, cy, { n: 24, color: '#ff5a3d' });
      gsap.fromTo(road, { x: 0 }, { x: 5, duration: 0.05, yoyo: true, repeat: 5, ease: 'none', clearProps: 'transform' });
    }
    return true;
  }

  /** Koziołek dotarł do bramy (wszystkie pasy przebyte). */
  function gate(el) {
    if (!el || level() === 'off') return;
    const [cx, cy] = center(el);
    LOADER()?.sparks?.(cx, cy - 20, { n: level() === 'full' ? 60 : 20, color: '#ffd23d' });
    if (level() === 'full') LOADER()?.confetti?.({ x: cx, y: cy - 40, n: 90 });
  }

  function reset() { heat(0, 1); }

  return { land, crash, gate, heat, reset };
}
