/* Piekielny Wyścig – reżyseria kamery na osi czasu GSAP.
   Oś czasu jest zatrzymana (paused) i przewijana do czasu rundy z serwera (seek), więc każdy gracz widzi to samo ujęcie
   w tej samej chwili, także po wejściu w trakcie biegu. Ujęcia to funkcje położenia koni; GSAP płynnie przenika wagi ujęć,
   zmienia ogniskową (zbliżenie przy mecie) i zaciemnia ekran przy cięciu na podium. */
import { gsap } from '../../vendor/gsap/gsap.esm.min.js';
import { RACE } from './sim.js';
import { PODIUM } from './track.js';

export const TIMING = { BET: 20000, GATES: 3000, RACE: 16000, CYCLE: 45000 };
export const RACE_START = TIMING.BET + TIMING.GATES;             // 23 s od początku rundy
export const PODIUM_START = RACE_START + TIMING.RACE;            // 39 s

const GX = -1.2;                                                  // środek boksów startowych
const SHOTS = {
  // zakłady: powolny przelot przed bramkami (konie w boksach)
  orbit: (c) => { const a = 0.55 + 0.42 * Math.sin(c.s * 0.11); return [GX + 12 * Math.cos(a), 3.2 + 0.6 * Math.sin(c.s * 0.07), 12 * Math.sin(a), GX, 1.2, 0]; },
  // bramki: nisko z przodu, konie wybiegają w stronę kamery
  gate: (c) => [8.5 + Math.max(0, c.lead) * 0.35, 2.0, 7.6, GX + Math.max(0, c.lead) * 0.6, 1.25, -0.4],
  // z boku: jazda równo ze stawką
  side: (c) => [c.mid + 1.0, 5.4, 13.0, c.mid - 0.65, 0.5, -1.2],
  // czołówka: z przodu pod kątem, nisko
  lead: (c) => [c.lead + 8.0, 1.9, 6.9, c.lead - 1.5, 1.2, 0.2],
  // meta: kamera przy linii mety, zwolnione tempo
  fin: () => [RACE.D + 0.45, 1.5, 6.9, RACE.D - 2.6, 1.0, -1.4],    // za barierką, na wysokości linii mety
  // po mecie: szeroko na wybieg
  wide: (c) => [RACE.D - 6, 6.5, 18.5, Math.min(c.mid, RACE.D + 14) + 2, 0.6, -1],
  // podium: wolny obrót wokół zwycięzców
  pod: (c) => { const a = -0.24 + 0.48 * Math.min(1, Math.max(0, (c.s * 1000 - PODIUM_START) / (TIMING.CYCLE - PODIUM_START))); return [PODIUM.x + 8.55 * Math.sin(a), 2.95, PODIUM.z + 8.55 * Math.cos(a), PODIUM.x, 1.77, PODIUM.z]; },
};
const KEYS = Object.keys(SHOTS);

export function createDirector() {
  const W = Object.fromEntries(KEYS.map((k) => [k, k === 'orbit' ? 1 : 0]));
  const S = { fov: 40, fade: 0 };
  let tl = null;
  const out = { p: [0, 0, 0], t: [0, 0, 0], fov: 40, fade: 0 };

  /** Buduje oś czasu rundy; slowFrom / finishMs – z sim (ms od startu biegu), bez wyścigu – wartości typowe. */
  function build(race) {
    if (tl) tl.kill();
    KEYS.forEach((k) => (W[k] = k === 'orbit' ? 1 : 0));
    S.fov = 40; S.fade = 0;
    const slow = (race ? race.slowFrom : 10600) / 1000, fin = (race ? race.finishMs : 12400) / 1000, R = RACE_START / 1000;
    tl = gsap.timeline({ paused: true });
    const xf = (a, b, at, dur, ease = 'power2.inOut') =>
      tl.fromTo(W, { [a]: 1, [b]: 0 }, { [a]: 0, [b]: 1, duration: dur, ease, immediateRender: false }, at);
    xf('orbit', 'gate', 18.6, 1.6);
    xf('gate', 'side', R + 2.0, 1.5);
    xf('side', 'lead', R + 6.4, 1.2);
    xf('lead', 'fin', R + slow - 0.35, 0.4, 'power1.inOut');
    tl.fromTo(S, { fov: 40 }, { fov: 29, duration: 1.4, ease: 'sine.inOut', immediateRender: false }, R + slow - 0.25);
    xf('fin', 'wide', R + fin + 1.4, 1.3);
    tl.fromTo(S, { fov: 29 }, { fov: 40, duration: 1.3, ease: 'sine.inOut', immediateRender: false }, R + fin + 1.4);
    // cięcie na podium przez zaciemnienie
    const P = PODIUM_START / 1000;
    tl.fromTo(S, { fade: 0 }, { fade: 1, duration: 0.3, ease: 'power1.in', immediateRender: false }, P - 0.3);
    xf('wide', 'pod', P - 0.01, 0.01, 'none');
    tl.fromTo(S, { fade: 1 }, { fade: 0, duration: 0.5, ease: 'power1.out', immediateRender: false }, P);
    tl.set({}, {}, TIMING.CYCLE / 1000);
  }

  /** Kamera w chwili s (sekundy od początku rundy). c: { lead – chrapy prowadzącego, mid – średnia stawki }. */
  function frame(s, c) {
    if (!tl) build(null);
    tl.seek(s, true);
    const ctx = { ...c, s };
    let sw = 0;
    out.p.fill(0); out.t.fill(0);
    for (const k of KEYS) {
      const w = W[k];
      if (w <= 1e-4) continue;
      const v = SHOTS[k](ctx);
      for (let i = 0; i < 3; i++) { out.p[i] += v[i] * w; out.t[i] += v[i + 3] * w; }
      sw += w;
    }
    if (sw > 0) for (let i = 0; i < 3; i++) { out.p[i] /= sw; out.t[i] /= sw; }
    out.fov = S.fov; out.fade = S.fade;
    return out;
  }
  return { build, frame, dispose: () => tl && tl.kill() };
}
