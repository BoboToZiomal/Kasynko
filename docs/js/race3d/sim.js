/* Diabełskie Kasyno – Piekielny Wyścig: deterministyczny przebieg wyścigu (czysty JS, bez three.js – testowany w node).
   Wejście: anim (sha256(seed || ':anim') z serwera – jawny dopiero od fazy bramek) i order (kolejność na mecie z serwera).
   Ten sam anim + order → identyczne trajektorie u każdego gracza, w każdej chwili (spóźniony gracz trafia we właściwy moment).
   Zakłady graczy nie mają tu żadnego wejścia, więc nie mogą wpływać na przebieg.

   Model: koń h ma czas dobiegu Tf[h] (kolejne miejsca z order, odstępy z anim) i drogę
     x(t) = D · G(t / Tf),  G(s) = rozbieg z miejsca + Σ a_k·sin(kπs)·okno(s),  G(0) = 0, G(1) = 1,
   więc na mecie (x = D) każdy koń jest dokładnie w chwili Tf, a kolejność zgadza się z serwerem. Prędkość jest ciągła
   i zawsze dodatnia (sprawdzane – bez cofania i teleportów); różne a_k dają kilka zmian prowadzenia.
   Czas ekranu (16 s fazy biegu) → czas wyścigu: przy mecie zwolnione tempo (slow motion), takie samo u wszystkich. */

export const RACE = {
  D: 100,          // długość prostej (m), start x = 0 (bramki), meta x = D
  NOSE: 1.66,      // od środka konia do chrap (meta liczona po chrapach)
  LANE: 1.5,       // szerokość toru jednego konia
  RACE_MS: 16000,  // faza biegu na serwerze
};
export const laneZ = (h) => (3.5 - h) * RACE.LANE;   // koń 1 najbliżej kamery bocznej (+z)

/** Ziarno z tekstu (xmur3) → generator sfc32; wyłącznie działania całkowitoliczbowe – ten sam wynik w każdej przeglądarce. */
function rngFrom(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  const next = () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return (h ^= h >>> 16) >>> 0; };
  let a = next(), b = next(), c = next(), d = next();
  const r = () => {
    a |= 0; b |= 0; c |= 0; d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) r();
  return r;
}

const TA = 0.085;                                    // stała rozbiegu (część dystansu ≈ pierwsza sekunda)
const BN = 1 - TA * (1 - Math.exp(-1 / TA));
const TW = 0.12;                                     // okno zmian tempa (zaczynają się po wyjściu z bramek)
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

function profile(a) {
  const G = (s) => {
    const base = (s - TA * (1 - Math.exp(-s / TA))) / BN;
    let b = 0; for (let k = 0; k < a.length; k++) b += a[k] * Math.sin((k + 1) * Math.PI * s);
    return base + (1 - Math.exp(-s / TW)) * b;
  };
  const dG = (s) => {
    const based = (1 - Math.exp(-s / TA)) / BN;
    let b = 0, db = 0;
    for (let k = 0; k < a.length; k++) { const w = (k + 1) * Math.PI; b += a[k] * Math.sin(w * s); db += a[k] * w * Math.cos(w * s); }
    return based + (Math.exp(-s / TW) / TW) * b + (1 - Math.exp(-s / TW)) * db;
  };
  return { G, dG };
}

const RUNOUT = 2.4;                                  // po mecie: wytracanie prędkości (stała czasu, s)

function horseTrack(Tf, a) {
  const { G, dG } = profile(a);
  const D = RACE.D, vF = (D * dG(1)) / Tf;
  return {
    Tf, a, vF,
    x(t) {
      if (t <= 0) return 0;
      if (t <= Tf) return D * G(t / Tf);
      return D + vF * RUNOUT * (1 - Math.exp(-(t - Tf) / RUNOUT));
    },
    v(t) {
      if (t <= 0) return 0;
      if (t <= Tf) return (D * dG(t / Tf)) / Tf;
      return vF * Math.exp(-(t - Tf) / RUNOUT);
    },
  };
}

/** Liczba zmian prowadzenia (z histerezą 0,25 m – bez migotania przy łbie w łeb) między 1,5 s a metą zwycięzcy. */
function leadChanges(tr, ids, T1) {
  let lead = null, n = 0;
  for (let t = 1.5; t <= T1; t += 0.05) {
    let best = ids[0];
    for (const h of ids) if (tr[h].x(t) > tr[best].x(t)) best = h;
    if (lead === null) lead = best;
    else if (best !== lead && tr[best].x(t) - tr[lead].x(t) > 0.25) { lead = best; n++; }
  }
  return n;
}
/** Najmniejsza prędkość po rozbiegu względem średniej (koń nie może „stanąć” w połowie). */
function minSpeedRel(t) {
  let m = Infinity;
  for (let s = 0.15; s <= 1; s += 0.01) m = Math.min(m, t.v(s * t.Tf));
  return m / (RACE.D / t.Tf);
}

/**
 * Wyścig z anim + order. Zwraca funkcje położenia w czasie ekranu (ms od startu fazy biegu).
 */
export function createRace(anim, order) {
  const ids = [1, 2, 3, 4, 5, 6];
  if (!Array.isArray(order) || order.length !== 6 || [...order].sort().join() !== ids.join()) throw new Error('zła kolejność');
  const r = rngFrom(String(anim || ''));
  const U = (lo, hi) => lo + (hi - lo) * r();

  // czasy dobiegu: zwycięzca ok. 10,9–11,5 s czasu wyścigu, potem odstępy (czasem „fotofinisz”)
  const T = {};
  const T1 = U(10.9, 11.5);
  let gaps = [0, 1, 2, 3, 4].map(() => 0.05 + Math.pow(r(), 1.7) * 0.6);
  const sum = gaps.reduce((s, g) => s + g, 0);
  if (sum > 1.9) gaps = gaps.map((g) => (g * 1.9) / sum);
  T[order[0]] = T1;
  for (let k = 1; k < 6; k++) T[order[k]] = T[order[k - 1]] + gaps[k - 1];

  // tempo każdego konia: szukamy układu z 2–6 zmianami prowadzenia i zawsze dodatnią prędkością
  let best = null;
  for (let attempt = 0; attempt < 200; attempt++) {
    const tr = {};
    for (const h of ids) {
      const front = r() < 0.5;                     // „ucieka od startu” albo „finiszuje z tyłu”
      const a = [front ? U(0.012, 0.06) : U(-0.05, -0.005), U(-0.026, 0.026), U(-0.012, 0.012)];
      tr[h] = horseTrack(T[h], a);
    }
    let ok = true;
    for (const h of ids) if (minSpeedRel(tr[h]) < 0.78) ok = false;
    const n = ok ? leadChanges(tr, ids, T1) : -1;
    const score = ok ? (n >= 2 && n <= 6 ? 100 : 50 - Math.abs(n - 3)) : -100;
    if (!best || score > best.score) best = { tr, n, score };
    if (score >= 100) break;
  }
  const tr = best.tr;

  // czas ekranu → czas wyścigu: dτ/dw = tempo(τ); zwolnienie od ~1 s przed metą zwycięzcy do ~0,7 s po niej
  const rate = (tau) => {
    const up = smooth((tau - (T1 - 1.0)) / 0.45), down = 1 - smooth((tau - (T1 + 0.25)) / 0.45);
    return 1 - 0.68 * Math.min(up, down);
  };
  const STEP = 0.005, N = Math.round(RACE.RACE_MS / 1000 / STEP);
  const tau = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) {                      // RK2 – ten sam kod i krok u wszystkich
    const k1 = rate(tau[i]), k2 = rate(tau[i] + STEP * k1);
    tau[i + 1] = tau[i] + (STEP * (k1 + k2)) / 2;
  }
  const warp = (ms) => {
    const w = Math.max(0, Math.min(RACE.RACE_MS, ms)) / 1000 / STEP, i = Math.min(N - 1, Math.floor(w)), f = w - i;
    return tau[i] + (tau[i + 1] - tau[i]) * f;
  };
  // chwila ekranu, w której zwycięzca mija metę (dla kamery i dźwięku)
  let finishMs = RACE.RACE_MS;
  for (let i = 0; i <= N; i++) if (tau[i] >= T1) { finishMs = i * STEP * 1000; break; }
  const slowFrom = (() => { for (let i = 0; i <= N; i++) if (rate(tau[i]) < 0.98) return i * STEP * 1000; return finishMs; })();

  return {
    order: order.slice(), T, T1, leadChanges: best.n, finishMs, slowFrom,
    lastFinishMs: (() => { const t6 = T[order[5]]; for (let i = 0; i <= N; i++) if (tau[i] >= t6) return i * STEP * 1000; return Infinity; })(),
    warp, rate: (ms) => rate(warp(ms)),
    x: (h, ms) => tr[h].x(warp(ms)),
    v: (h, ms) => tr[h].v(warp(ms)),
    /** Stan w chwili ms od startu (ms < 0 – konie w bramkach). ranks: ukończeni w kolejności mety, reszta wg drogi. */
    at(ms) {
      const t = ms < 0 ? 0 : warp(ms), rt = ms < 0 ? 1 : rate(t);
      const horses = ids.map((h) => ({ id: h, x: tr[h].x(t), v: tr[h].v(t) * rt, finished: t >= T[h] }));
      const ranks = horses.slice().sort((p, q) => (p.finished && q.finished ? T[p.id] - T[q.id] : p.finished ? -1 : q.finished ? 1 : q.x - p.x)).map((p) => p.id);
      return { tau: t, rate: rt, horses, ranks, leader: ranks[0] };
    },
  };
}
