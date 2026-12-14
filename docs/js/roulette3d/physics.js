/* Diabełskie Kasyno – fizyka kulki ruletki (bez rysowania).
   Przeniesiona 1:1 z dawnego docs/js/wheel3d.js: kulka startuje na torze, zwalnia, zjeżdża po pochyłości,
   odbija się od rombów i przegródek, aż zatrzyma się w kieszeni. Układ współrzędnych fizyki: x w prawo, y „w dół”,
   z w górę; kąt a mierzony jak atan2(x, -y). Jednostka = promień koła (~40 cm). Wirnik obraca się o +OMEGA rad/s.
   Kieszeń o indeksie i leży na kącie i·SEG (w układzie wirnika). */
  const TAU = Math.PI * 2, P = 37, SEG = TAU / P;
  // ── wymiary (ułamki promienia koła; x w prawo, y w dół, z w górę) ──
  const ZT = 0.17, ZB = 0.142, ZB2 = 0.076, ZR = 0.03, ZR2 = 0.02, ZP = -0.024, ZF = 0, ZFR = -0.006, ZC = 0.15, ZTAB = -0.13;
  const R_RIM = 0.93, R_TR = 0.84, R_RING = 0.8, R_PK = 0.69, R_IN = 0.56, R_TOP = 0.12, RB = 0.037, FT = 0.01;
  const OMEGA = 1.6;                 // prędkość wirnika [rad/s], zgodnie z ruchem wskazówek zegara
  const GRAV = 24.5;                 // g w promieniach koła na s² (koło o promieniu ~40 cm)
  const DIA_R = 0.008, DIA_L = 0.022, DIA_RM = (R_RING + R_TR) / 2;   // romb: kapsuła wzdłuż obwodu (promień, pół-długość, położenie)
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const mod = (a, m) => ((a % m) + m) % m;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const at = (a, r, z) => [Math.sin(a) * r, -Math.cos(a) * r, z];
  const coneZ = (r) => ZF + (ZC - ZF) * (1 - Math.pow((r - R_TOP) / (R_IN - R_TOP), 1.35));
  const apronZ = (r) => ZR + ((ZB2 - ZR) * (r - R_RING)) / (R_TR - R_RING);

  // ── profil bryły (r, z): część nieruchoma i wirnik; z tych samych odcinków liczy się zderzenia ──
  const PROF_STATIC = [[R_RIM, ZT + 0.06], [R_RIM, ZB], [R_TR, ZB2], [R_RING, ZR]];
  const CONE = [];
  for (let k = 0; k <= 8; k++) { const r = R_IN - ((R_IN - R_TOP) * k) / 8; CONE.push([r, coneZ(r)]); }
  const PROF_ROTOR = [[R_RING, ZR], [R_PK, ZR2], [R_PK, ZP], [R_IN, ZP], [R_IN, ZF], ...CONE.slice(1)];
  // materiał odcinków: współczynnik odbicia i tarcia
  const SEGS = [];
  const addSegs = (prof, rot, mat) => prof.slice(0, -1).forEach((a, i) => SEGS.push({ a, b: prof[i + 1], rot, ...mat(i) }));
  addSegs(PROF_STATIC, false, (i) => (i === 0 ? { e: 0.3, mu: 0.02 } : i === 1 ? { e: 0.25, mu: 0.02 } : { e: 0.3, mu: 0.04 }));
  addSegs(PROF_ROTOR, true, (i) => (i === 0 ? { e: 0.4, mu: 0.02 } : i <= 2 ? { e: 0.45, mu: 0.015 } : { e: 0.45, mu: 0.04 }));
  // romby na zjeździe: płaskie, leżą na pochyłości dłuższą osią wzdłuż obwodu (kapsuła lekko wystaje nad powierzchnię)
  const DIAS = [];
  {
    const nr = -(ZB2 - ZR), nz = R_TR - R_RING, nl = Math.hypot(nr, nz);   // normalna zjazdu (r, z)
    const rr = DIA_RM - (nr / nl) * 0.003, zz = apronZ(DIA_RM) - (nz / nl) * 0.003;
    const end = (a) => [Math.sin(a) * rr, -Math.cos(a) * rr, zz];
    for (let k = 0; k < 8; k++) {
      const a = (k * TAU) / 8 + TAU / 16, da = DIA_L / DIA_RM;
      DIAS.push({ a, p: end(a - da), q: end(a + da) });
    }
  }
  /** Wysokość powierzchni pod kulką (do cienia) i normalna w płaszczyźnie (r, z). */
  function surfAt(r) {
    if (r >= R_TR) return [ZB2 + ((ZB - ZB2) * (Math.min(r, R_RIM) - R_TR)) / (R_RIM - R_TR), -(ZB - ZB2), R_RIM - R_TR];
    if (r >= R_RING) return [apronZ(r), -(ZB2 - ZR), R_TR - R_RING];
    if (r >= R_PK) return [ZR2 + ((ZR - ZR2) * (r - R_PK)) / (R_RING - R_PK), -(ZR - ZR2), R_RING - R_PK];
    if (r >= R_IN) return [ZP, 0, 1];
    const h = 0.002;
    return [coneZ(r), -(coneZ(r + h) - coneZ(r - h)), 2 * h];
  }

  // ═════════════════════════ FIZYKA KULKI ═════════════════════════
  /** Symulacja rzutu: kulka startuje na torze pod ścianką z prędkością v0 (przeciwnie do wirnika).
      Zwraca klatki (240/s), zdarzenia dźwiękowe, czas zejścia z toru i chwilę zatrzymania w kieszeni. */
  function simulate(v0, a0, tMax) {
    const dt = 1 / 480, REC = 2;
    const nMax = Math.ceil(tMax / dt) + 2;
    const fr = new Float32Array(Math.ceil(nMax / REC) * 3 + 6);
    const events = [];
    let x = Math.sin(a0) * (R_RIM - RB - 0.001), y = -Math.cos(a0) * (R_RIM - RB - 0.001), z = ZB + RB;
    let vx = -v0 * Math.cos(a0), vy = -v0 * Math.sin(a0), vz = 0;
    let t = 0, n = 0, calm = 0, stuck = 0, tLeave = null, tS = Infinity, rel = null;
    const hit = (nx, ny, nz, pen, rot, e, mu, snd) => {
      x += nx * pen; y += ny * pen; z += nz * pen;
      const sx = rot ? -OMEGA * y : 0, sy = rot ? OMEGA * x : 0;
      const rx = vx - sx, ry = vy - sy, rz = vz;
      const vn = rx * nx + ry * ny + rz * nz;
      if (vn >= 0) return;
      const j = -(1 + (-vn > (snd ? 0.03 : 0.12) ? e : 0)) * vn;    // przegródki odbijają nawet przy małej prędkości
      const tx = rx - vn * nx, ty = ry - vn * ny, tz = rz - vn * nz, ts = Math.hypot(tx, ty, tz);
      vx += nx * j; vy += ny * j; vz += nz * j;
      if (ts > 1e-9) { const f = Math.min(ts, mu * j) / ts; vx -= tx * f; vy -= ty * f; vz -= tz * f; }
      if (snd && -vn > 0.25) events.push({ t, v: Math.min(1, -vn / 3) });
    };
    const rec = () => { fr[n * 3] = x; fr[n * 3 + 1] = y; fr[n * 3 + 2] = z; n++; };
    rec();
    for (let step = 1; t < tMax; step++) {
      t = step * dt;
      vz -= GRAV * dt;
      const dr = 1 - 0.04 * dt; vx *= dr; vy *= dr; vz *= dr;
      x += vx * dt; y += vy * dt; z += vz * dt;
      const th = OMEGA * t;
      // profil misy i wirnika (okrąg kulki kontra odcinki w płaszczyźnie r–z)
      let r = Math.hypot(x, y);
      for (const s of SEGS) {
        const [ar, az] = s.a, [br, bz] = s.b;
        const dR = br - ar, dZ = bz - az;
        const u = clamp(((r - ar) * dR + (z - az) * dZ) / (dR * dR + dZ * dZ), 0, 1);
        const cr = ar + dR * u, cz = az + dZ * u;
        const er = r - cr, ez = z - cz, d = Math.hypot(er, ez);
        if (d < RB && d > 1e-9) {
          hit((er / d) * (x / r), (er / d) * (y / r), ez / d, RB - d, s.rot, s.e, s.mu, false);
          r = Math.hypot(x, y);
        }
      }
      // najbliższa przegródka (płytka między kieszeniami, obraca się z wirnikiem)
      if (r < R_PK + RB && r > R_IN - RB && z < ZFR + RB) {
        const ar = Math.atan2(x, -y) - th;
        const af = (Math.round(ar / SEG + 0.5) - 0.5) * SEG + th;
        const dX = Math.sin(af), dY = -Math.cos(af), tX = Math.cos(af), tY = Math.sin(af);
        const u = x * dX + y * dY, w = x * tX + y * tY;
        // płytka o zaokrąglonym wierzchu: odcinek w płaszczyźnie przegródki pogrubiony o FT/2 – kulka zsuwa się z grzbietu
        const du = u - clamp(u, R_IN, R_PK), dw = w, dh = z - clamp(z, ZP, ZFR - FT / 2);
        const d = Math.hypot(du, dw, dh);
        if (d < RB + FT / 2 && d > 1e-9) hit((du * dX + dw * tX) / d, (du * dY + dw * tY) / d, dh / d, RB + FT / 2 - d, true, 0.62, 0.04, true);
      }
      // romby
      if (r > R_RING - RB && r < R_TR + RB) {
        for (const D of DIAS) {
          const qx = D.q[0] - D.p[0], qy = D.q[1] - D.p[1], qz = D.q[2] - D.p[2];
          const u = clamp(((x - D.p[0]) * qx + (y - D.p[1]) * qy + (z - D.p[2]) * qz) / (qx * qx + qy * qy + qz * qz), 0, 1);
          const ex = x - (D.p[0] + qx * u), ey = y - (D.p[1] + qy * u), ez = z - (D.p[2] + qz * u), d = Math.hypot(ex, ey, ez);
          if (d < RB + DIA_R && d > 1e-9) hit(ex / d, ey / d, ez / d, RB + DIA_R - d, false, 0.7, 0.08, true);
        }
      }
      r = Math.hypot(x, y);
      if (tLeave === null && r < R_TR - 0.01) tLeave = t;
      // spokój w kieszeni: kulka kręci się już razem z wirnikiem
      if (r < R_PK - 0.004 && z < ZR) {
        const rv = Math.hypot(vx + OMEGA * y, vy - OMEGA * x, vz);
        calm = rv < 0.06 ? calm + dt : 0;
        if (calm > 0.25) { tS = t; break; }
        stuck = 0;
      } else {
        calm = 0;
        // zawieszenie poza kieszenią (np. na grzbiecie przegródki) – drobne trącenie, jak drgania prawdziwego koła
        const rv = Math.hypot(vx + OMEGA * y, vy - OMEGA * x, vz);
        stuck = r < R_RING && rv < 0.05 ? stuck + dt : 0;
        if (stuck > 0.2) { const k = (Math.sin(t * 977) > 0 ? 0.25 : -0.25) / (r || 1); vx += -y * k; vy += x * k; stuck = 0; }
      }
      if (step % REC === 0) rec();
    }
    rec();
    const th = OMEGA * (tS === Infinity ? t : tS), c = Math.cos(-th), s = Math.sin(-th);
    rel = [x * c - y * s, x * s + y * c, z];
    const k = mod(Math.round(Math.atan2(rel[0], -rel[1]) / SEG), P);
    return { fr, n, events, tLeave: tLeave ?? t, tS, tEnd: t, rel, k };
  }

  /** Dobór rzutu: kulka ma się zatrzymać tuż przed końcem kręcenia (T s), a spośród takich rzutów wybieramy
      ten z najdłuższym, najbardziej „żywym” skakaniem po przegródkach. Generator – oddaje sterowanie po każdej
      symulacji, żeby dało się liczyć w tle (w czasie zakładów) bez przycinania obrazu. */
  const scoreOf = (s, goal) => (s.tS <= goal
    ? Math.min(3.6, s.tS - s.tLeave) + 0.08 * Math.min(14, s.events.length) - Math.max(0, goal - 0.45 - s.tS) * 2.5 : -99);
  function* planner(T, extra) {
    const goal = Math.max(0.8, T - 0.4);
    let a0 = Math.random() * TAU, lo = 1.5, hi = 15, best = null, sc = -1e9, s;
    const consider = (q) => { const v = scoreOf(q, goal); if (v > sc) { best = q; sc = v; } };
    s = simulate(hi, a0, goal); yield;
    if (s.tS <= goal) { consider(s); lo = hi; } else {
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) / 2;
        s = simulate(mid, a0, goal); yield;
        if (s.tS <= goal) { consider(s); lo = mid; } else hi = mid;
      }
    }
    // inne miejsca rzutu i nieco słabsze rzuty – zejście z toru prawie się nie zmienia, odbijanie za każdym razem inne
    for (let k = 0; k < extra; k++) { s = simulate(Math.max(1.5, lo - Math.random() * 1.2), Math.random() * TAU, goal); consider(s); yield; }
    return best || simulate(1.5, a0, 25);
  }
  function plan(T, extra) { const g = planner(T, extra); let r; do r = g.next(); while (!r.done); return r.value; }

export { TAU, P, SEG, ZT, ZB, ZB2, ZR, ZR2, ZP, ZF, ZFR, ZC, ZTAB, R_RIM, R_TR, R_RING, R_PK, R_IN, R_TOP, RB, FT, OMEGA, GRAV,
  DIA_R, DIA_L, DIA_RM, DIAS, CONE, coneZ, apronZ, surfAt, simulate, planner, plan, clamp, smooth, mod };
