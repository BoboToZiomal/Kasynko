/* Diabełskie Kasyno – Piekielny Wyścig: matematyka galopu (czysta, bez three.js – testowana w node).
   Koń patrzy w +x, ziemia y = 0, oś z w bok (lewa strona konia: +z). Jednostki: metry (kłąb ok. 1,6 m).

   Galop poprzeczny na prawą nogę (cztery takty + faza lotu):
     lewa tylna → prawa tylna → lewa przednia → prawa przednia → wszystkie nogi w powietrzu (zebrane pod brzuchem).
   Każda noga: podpora (kopyto stoi na ziemi i przesuwa się do tyłu względem konia dokładnie z prędkością biegu,
   więc kopyta nie ślizgają się) i przeniesienie (staw nadgarstkowy / skokowy po krzywej Hermite'a, noga zgina się
   i wyrzuca do przodu). Górne dwie kości (ramię–przedramię, udo–podudzie) liczy IK dwóch kości; nadpęcie i pęcina
   mają kąty z tabel fazy. Grzbiet: podskok, kołysanie przód–tył i zginanie lędźwi; szyja i głowa pracują przeciwnie. */

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const rot = (p, a) => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
/** Wektor kości o długości l i kącie a od pionu w dół (+a = dolny koniec do przodu). */
const down = (a, l) => ({ x: Math.sin(a) * l, y: -Math.cos(a) * l });

/** Wymiary szkieletu. Punkty przodu i zadu są w układzie swoich połówek tułowia (obracają się wokół środka grzbietu). */
export const DIM = {
  pivotY: 1.40,                                  // środek grzbietu nad ziemią (bez podskoku)
  hoofH: 0.075,                                  // wysokość kopyta (od stawu kopytowego do ziemi)
  fore: {
    scapTop: { x: 0.40, y: 0.14 },               // górny koniec łopatki (przy kłębie)
    scapLen: 0.47, scapBase: 0.48, scapSwing: 0.12,
    l1: 0.32, l2: 0.44, lc: 0.27, lp: 0.13,      // ramię, przedramię, nadpęcie, pęcina
    x0: 0.62,                                    // środek podpory kopyta pod koniem
  },
  hind: {
    hip: { x: -0.62, y: -0.20 },                 // staw biodrowy w miednicy
    l1: 0.42, l2: 0.44, lc: 0.32, lp: 0.13,      // udo, podudzie, nadpęcie, pęcina
    x0: -0.58,
  },
};

/** Nogi: kolejność stawiania w galopie (faza postawienia kopyta w cyklu 0…1). */
export const LEGS = [
  { id: 'LH', fore: false, z: 0.155, td: 0.00 },
  { id: 'RH', fore: false, z: -0.155, td: 0.11 },
  { id: 'LF', fore: true, z: 0.165, td: 0.33 },
  { id: 'RF', fore: true, z: -0.165, td: 0.44 },
];
export const DUTY = 0.24;                        // udział podpory w cyklu (szybki galop)

/** Chody: zwykły galop i „kuśtykający” galop Trzynogi (bez lewej tylnej nogi: dłuższa podpora, mocniejsze kołysanie). */
export const GAITS = {
  gallop: { legs: LEGS, duty: DUTY, bob: 0.05, pitch: 0.065, roll: 0 },
  tri: {
    legs: [
      { id: 'RH', fore: false, z: -0.155, td: 0.00 },
      { id: 'LF', fore: true, z: 0.165, td: 0.30 },
      { id: 'RF', fore: true, z: -0.165, td: 0.46 },
    ],
    duty: 0.30, bob: 0.075, pitch: 0.1, roll: 0.07,
  },
};
/** Długość pełnego cyklu (m): w tylu metrach mija jeden cykl – faza = droga / stride, więc kopyta nie ślizgają się. */
export const strideOf = (gait = GAITS.gallop, L = 0.82) => L / gait.duty;

/** Tułów w fazie ph: wysokość środka grzbietu, pochylenie (+ = przód w górę), zgięcie lędźwi (+ = grzbiet zaokrąglony),
    szyja (+ = głowa w górę). amp – siła ruchu (0 = stój, 1 = pełny galop). */
export function body(ph, amp = 1, G = GAITS.gallop) {
  const c = (o) => Math.cos(TAU * (ph - o));
  // Amortyzacja po dotknięciu ziemi, przed rozwiązaniem IK obu par nóg.
  const compression = G.legs.reduce((sum, leg) => {
    const phase = legPhase(leg, ph, G.duty);
    return phase.stance ? sum + Math.sin(Math.PI * phase.u) ** 2 : sum;
  }, 0);
  return {
    y: DIM.pivotY + amp * (G.bob * c(0.84) - 0.017 * compression),       // najwyżej w fazie lotu
    pitch: G.pitch * amp * c(0.12),              // przód w górę, gdy lądują tylne nogi
    roll: G.roll * amp * Math.sin(TAU * ph),     // przechył na bok (tylko Trzynoga)
    flex: 0.065 * amp * c(0.96),                  // grzbiet zaokrąglony przy zbieraniu nóg pod siebie
    neck: 0.14 * amp * c(0.80),                  // głowa w górę w locie, w dół przy lądowaniu przodu
  };
}

/** Kąt połówki tułowia (przód / zad) względem poziomu. */
export const halfAngle = (fore, B) => B.pitch + (fore ? -B.flex : B.flex);
/** Punkt połówki tułowia (układ lokalny) → układ konia. */
export function toRoot(fore, B, p) {
  const r = rot(p, halfAngle(fore, B));
  return { x: r.x, y: B.y + r.y };
}

/** Kąty nadpęcia (a) i pęciny (p) w podporze, u = 0 (postawienie) … 1 (oderwanie). */
function stanceAngles(fore, u) {
  const a = fore ? lerp(0.32, -0.46, u) : lerp(0.16, -0.55, u);
  // pęcina: przy obciążeniu staw pęcinowy opada (pęcina prawie pozioma), przy odbiciu kopyto przetacza się na czubek
  const pk = fore ? 1.02 : 0.92;
  const p = u < 0.5 ? lerp(fore ? 0.52 : 0.44, pk, smooth(u / 0.5)) : lerp(pk, fore ? -0.15 : -0.2, smooth((u - 0.5) / 0.5));
  return { a, p };
}

/** Podpora: kopyto na ziemi. L – długość kroku podpory (= prędkość × czas podpory). */
function stanceAt(fore, u, L) {
  const D = fore ? DIM.fore : DIM.hind;
  const hoof = { x: D.x0 + L / 2 - L * u, y: DIM.hoofH };
  const { a, p } = stanceAngles(fore, u);
  const fet = sub(hoof, down(p, D.lp));
  const mid = sub(fet, down(a, D.lc));             // staw nadgarstkowy (przód) / skokowy (tył)
  return { mid, a, p };
}

/** Klatki przeniesienia nogi: w (0…1), położenie stawu nadgarstkowego / skokowego i kąty nadpęcia i pęciny. */
const SWING = {
  fore: [
    { w: 0.26, x: 0.45, y: 0.60, a: -1.50, p: -1.70 },   // kopyto podkulone wysoko pod przedramię
    { w: 0.56, x: 0.86, y: 0.75, a: -0.70, p: -0.95 },   // przedramię wyrzucone do przodu
    { w: 0.80, x: 1.06, y: 0.58, a: 0.36, p: 0.18 },     // noga prostuje się i sięga
  ],
  hind: [
    { w: 0.30, x: -0.78, y: 0.64, a: -1.05, p: -1.25 },  // staw skokowy zgięty, kopyto za koniem
    { w: 0.60, x: -0.46, y: 0.70, a: -0.20, p: -0.60 },  // noga idzie pod brzuch
    { w: 0.85, x: -0.30, y: 0.52, a: 0.28, p: 0.10 },
  ],
};
const KEYS = ['x', 'y', 'a', 'p'];
/** Przeniesienie: krzywa Hermite'a przez klatki; końce i ich prędkości = podpora (ruch ciągły, bez skoków). */
function swingAt(fore, w, L, duty = DUTY) {
  const lo = stanceAt(fore, 1, L), td = stanceAt(fore, 0, L);
  const e = 1e-3, sc = (1 - duty) / duty;          // pochodna po u → po w
  const dlo = stanceAt(fore, 1 - e, L), dtd = stanceAt(fore, e, L);
  const flat = (s) => ({ x: s.mid.x, y: s.mid.y, a: s.a, p: s.p });
  const F0 = flat(lo), F1 = flat(td), G0 = flat(dlo), G1 = flat(dtd);
  const k = [{ w: 0, ...F0 }, ...SWING[fore ? 'fore' : 'hind'], { w: 1, ...F1 }];
  const tan = (i, key) => {
    if (i === 0) return ((F0[key] - G0[key]) / e) * sc;
    if (i === k.length - 1) return ((G1[key] - F1[key]) / e) * sc;
    return (k[i + 1][key] - k[i - 1][key]) / (k[i + 1].w - k[i - 1].w);
  };
  let i = 0;
  while (i < k.length - 2 && w > k[i + 1].w) i++;
  const A = k[i], B = k[i + 1], h = B.w - A.w, t = clamp((w - A.w) / h, 0, 1);
  const t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  const out = {};
  for (const key of KEYS) out[key] = h00 * A[key] + h10 * h * tan(i, key) + h01 * B[key] + h11 * h * tan(i + 1, key);
  return { mid: { x: out.x, y: out.y }, a: out.a, p: out.p };
}

/** IK dwóch kości od R do C; bend +1 = staw środkowy przed linią R–C (kolano tylnej nogi), −1 = za nią (łokieć). */
function ik2(R, C, l1, l2, bend) {
  const dx = C.x - R.x, dy = C.y - R.y, d = Math.hypot(dx, dy);
  const dc = clamp(d, Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
  const base = Math.atan2(dy, dx);
  const off = Math.acos(clamp((l1 * l1 + dc * dc - l2 * l2) / (2 * l1 * dc), -1, 1));
  const a = base + bend * off;
  const M = { x: R.x + l1 * Math.cos(a), y: R.y + l1 * Math.sin(a) };
  const b = Math.atan2(C.y - M.y, C.x - M.x);
  return { M, E: { x: M.x + l2 * Math.cos(b), y: M.y + l2 * Math.sin(b) }, reach: d / (l1 + l2) };
}

/** Faza nogi: podpora (u) albo przeniesienie (w). */
export function legPhase(leg, ph, duty = DUTY) {
  const q = (((ph - leg.td) % 1) + 1) % 1;
  return q < duty ? { stance: true, u: q / duty } : { stance: false, w: (q - duty) / (1 - duty) };
}

/** Kąt łopatki: w podporze obraca się do tyłu razem z nogą, w przeniesieniu wraca do przodu. */
function scapAngle(lp) {
  const s = DIM.fore.scapSwing;
  return DIM.fore.scapBase + (lp.stance ? lerp(s, -s, lp.u) : lerp(-s, s, smooth(lp.w)));
}

/**
 * Cała poza konia w fazie ph (0…1 cyklu galopu). opts: { L – krok podpory (m), amp – siła ruchu tułowia,
 * gait – chód z GAITS, stand – 0 galop … 1 stoi (płynne przejście: start z bramek, podium) }.
 * Zwraca tułów i dla każdej nogi punkty stawów w układzie konia (x do przodu, y w górę; z w polu z).
 */
export function pose(ph, { L = 0.82, amp = 1, gait = GAITS.gallop, stand = 0 } = {}) {
  ph = ((ph % 1) + 1) % 1;
  stand = clamp(stand, 0, 1);
  const B = body(ph, amp * (1 - stand), gait);
  const legs = gait.legs.map((leg) => {
    const D = leg.fore ? DIM.fore : DIM.hind;
    let lp = legPhase(leg, ph, gait.duty);
    let s = lp.stance ? stanceAt(leg.fore, lp.u, L) : swingAt(leg.fore, lp.w, L, gait.duty);
    if (stand > 0) {                                // poza stojąca: kopyto pod stawem, noga prawie prosta
      const st = stanceAt(leg.fore, 0.5, 0), k = smooth(stand);
      s = { mid: { x: lerp(s.mid.x, st.mid.x, k), y: lerp(s.mid.y, st.mid.y, k) }, a: lerp(s.a, st.a, k), p: lerp(s.p, st.p * 0.75, k) };
      if (stand > 0.999) lp = { stance: true, u: 0.5 };
    }
    let root, scap = null;
    if (leg.fore) {
      scap = lerp(scapAngle(lp), DIM.fore.scapBase, smooth(stand));
      root = toRoot(true, B, add(D.scapTop, down(scap, D.scapLen)));
    } else root = toRoot(false, B, D.hip);
    const k = ik2(root, s.mid, D.l1, D.l2, leg.fore ? -1 : 1);
    const fet = add(k.E, down(s.a, D.lc));
    const hoof = add(fet, down(s.p, D.lp));
    // kopyto: płasko na ziemi w podporze (pod koniec przetacza się na czubek), w locie idzie za pęciną
    let hoofAng = lp.stance ? (lp.u > 0.7 ? s.p * smooth((lp.u - 0.7) / 0.3) : 0) : s.p * (1 - smooth((lp.w - 0.78) / 0.22));
    hoofAng *= 1 - smooth(stand);
    return { ...leg, ...lp, root, scap, knee: k.M, mid: k.E, fet, hoof, a: s.a, p: s.p, hoofAng, reach: k.reach };
  });
  return { ph, body: B, legs };
}
