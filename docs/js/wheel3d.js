/* Diabełskie Kasyno – koło ruletki 3D (Ruletka na żywo).
   Jedna bryła koła służy i do rysowania, i do fizyki: misa z torem, zjazd z rombami, wirnik z polami numerów,
   kieszeniami, przegródkami i stożkiem. Kulka to osobny obiekt z własną fizyką (grawitacja, tarcie, odbicia),
   symulowany od rzutu aż do zatrzymania się w kieszeni. Rysujemy w WebGL z buforem głębi, więc kulka
   nigdy nie przenika przez elementy koła – jest tam, gdzie pozwala jej fizyka. */
'use strict';

const Wheel3D = (() => {
  const TAU = Math.PI * 2, P = 37, SEG = TAU / P;
  // ── wymiary (ułamki promienia koła; x w prawo, y w dół, z w górę) ──
  const ZT = 0.17, ZB = 0.142, ZB2 = 0.076, ZR = 0.03, ZR2 = 0.02, ZP = -0.024, ZF = 0, ZFR = -0.006, ZC = 0.15, ZTAB = -0.13;
  const R_RIM = 0.93, R_TR = 0.84, R_RING = 0.8, R_PK = 0.69, R_IN = 0.56, R_TOP = 0.12, RB = 0.037, FT = 0.01;
  const OMEGA = 1.6;                 // prędkość wirnika [rad/s], zgodnie z ruchem wskazówek zegara
  const GRAV = 24.5;                 // g w promieniach koła na s² (koło o promieniu ~40 cm)
  const DIA_R = 0.011, DIA_L = 0.01, DIA_RM = (R_RING + R_TR) / 2;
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
  // romby na zjeździe (kapsuły wzdłuż promienia, lekko wystające nad powierzchnię)
  const DIAS = [];
  {
    const nr = -(ZB2 - ZR), nz = R_TR - R_RING, nl = Math.hypot(nr, nz);   // normalna zjazdu (r, z)
    for (let k = 0; k < 8; k++) {
      const a = (k * TAU) / 8 + TAU / 16;
      const end = (r) => { const z = apronZ(r); const rr = r - (nr / nl) * 0.003, zz = z - (nz / nl) * 0.003; return [Math.sin(a) * rr, -Math.cos(a) * rr, zz]; };
      DIAS.push({ a, p: end(DIA_RM - DIA_L), q: end(DIA_RM + DIA_L) });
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

  /** Kulka z fizyką + obrót wirnika. Wynik losuje serwer: po symulacji obracamy numerację wirnika tak,
      żeby kieszeń, w której kulka się zatrzymała, miała wylosowany numer (wszystkie kieszenie są identyczne). */
  function createBall() {
    let base = Math.random() * TAU, tBase = performance.now();
    let run = null, rest = null, timer = 0, plans = [], prepId = 0;
    const angle = (now = performance.now()) => base + (OMEGA * (now - tBase)) / 1000;
    const rotXY = (p, th) => { const c = Math.cos(th), s = Math.sin(th); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]; };
    const finish = () => { if (!run) return; const r = run; run = null; rest = r.rel; clearTimeout(timer); r.resolve(); };
    return {
      angle,
      /** Położenie kulki w świecie (x, y, z) albo null. */
      ball(now = performance.now()) {
        if (run) {
          const t = (now - run.t0) / 1000, s = run.sim;
          while (run.ev < s.events.length && s.events[run.ev].t <= t) {
            const e = s.events[run.ev++];
            if (t - e.t < 0.12) Sound.play('fret', e.v);
          }
          if (t < s.tS && t < s.tEnd) {
            const f = Math.max(0, t * 240), i = Math.min(s.n - 2, Math.floor(f)), u = Math.min(1, f - i), F = s.fr;
            const x = F[i * 3] + (F[i * 3 + 3] - F[i * 3]) * u, y = F[i * 3 + 1] + (F[i * 3 + 4] - F[i * 3 + 1]) * u, z = F[i * 3 + 2] + (F[i * 3 + 5] - F[i * 3 + 2]) * u;
            return { x, y, z, r: Math.hypot(x, y) };
          }
          const q = rotXY(run.rel, angle(now));
          return { x: q[0], y: q[1], z: q[2], r: Math.hypot(q[0], q[1]) };
        }
        if (!rest) return null;
        const q = rotXY(rest, angle(now));
        return { x: q[0], y: q[1], z: q[2], r: Math.hypot(q[0], q[1]) };
      },
      /** 0…1 – jak bardzo kamera ma najechać na kulkę (rośnie, gdy kulka schodzi z toru). */
      focus(now = performance.now()) {
        if (!run) return rest ? 1 : 0;
        const t = (now - run.t0) / 1000;
        return smooth(run.sim.tLeave - 0.3, run.sim.tLeave + 1.4, t);
      },
      progress(now = performance.now()) { return run ? Math.min(1, (now - run.t0) / run.T) : null; },
      /** Liczy w tle rzuty dla kilku możliwych długości kręcenia (do Tmax s) – wywoływane w czasie zakładów. */
      prepare(Tmax) {
        const id = ++prepId, grid = [];
        plans = [];
        for (let T = Tmax; T >= Math.max(1.5, Tmax - 1.6); T -= 0.25) grid.push(T);
        let gi = 0, gen = null;
        const step = () => {
          if (id !== prepId) return;
          const t0 = performance.now();
          while (performance.now() - t0 < 6) {
            if (!gen) { if (gi >= grid.length) return; gen = planner(grid[gi], 16); }
            const r = gen.next();
            if (r.done) { plans.push({ T: grid[gi], best: r.value }); gen = null; gi++; }
          }
          setTimeout(step, 25);
        };
        setTimeout(step, 25);
      },
      /** Kulka od razu w kieszeni z danym numerem. */
      setRest(number) {
        if (run) return;
        const i = Games.WHEEL.indexOf(number);
        rest = at(i * SEG, R_PK - RB - 0.002, ZP + RB);
      },
      /** Rzut kulki; obietnica spełnia się po ms – kulka leży wtedy w kieszeni z numerem `number`. */
      spin(number, ms) {
        finish();
        return new Promise((resolve) => {
          // rzut przygotowany w czasie zakładów (największe T, które się mieści), a gdy go brak – liczony od razu
          const fit = plans.filter((p) => p.T <= ms / 1000 + 0.05).sort((x, y) => y.T - x.T)[0];
          const best = fit ? fit.best : plan(ms / 1000, 6);
          plans = []; prepId++;
          const ti = Games.WHEEL.indexOf(number);
          const shift = (best.k - ti) * SEG;
          const now = performance.now();
          base = shift; tBase = now;
          run = { t0: now, T: ms, sim: best, ev: 0, rel: rotXY(best.rel, -shift), resolve };
          Sound.play('roll', (best.tLeave * 1000) / 0.6);
          timer = setTimeout(finish, ms);
        });
      },
      destroy() { prepId++; finish(); },
    };
  }

  // ═════════════════════════ RYSOWANIE (WebGL) ═════════════════════════
  // Wygląd jak w prawdziwym kole kasynowym: lakierowane drewno z usłojeniem (misa) i promienistym fornirem
  // (stożek), polerowany mosiądz odbijający lampy nad stołem (krzyżak, przegródki, romby, listwy),
  // lakierowane kieszenie z cieniem w zagłębieniach i kulka z żywicy z połyskiem. Kształt brył się nie zmienia –
  // fizyka kulki liczy zderzenia z tymi samymi wymiarami.
  const hex = (h, a = 1) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255, a];
  // materiał wierzchołka – sposób cieniowania w shaderze
  const M_PAINT = 0, M_WOOD = 1, M_CONE = 2, M_METAL = 3, M_BALL = 4, M_BAND = 5, M_POCKET = 6, M_FLAT = 7;
  const METAL = '#efc36c';                                   // polerowany mosiądz (barwa odbicia)
  const C = {
    case: hex('#3a170c'), caseTop: hex('#4d1f10'), wall: hex('#2c1209'), track: hex('#5c2814'), apron: hex('#4a1f0d'), socket: hex('#0d0503'),
    inner: hex('#35170b'), cone: hex('#6a3318'), metal: hex(METAL), white: [1, 1, 1, 1], ball: hex('#f3efe6'),
    pk: { green: hex('#0d7c40'), red: hex('#a8132e'), black: hex('#141416') },
    pkWall: { green: hex('#0a6634'), red: hex('#8c0f26'), black: hex('#0f0f11') },
    band: { green: '#0e8a47', red: '#b5142f', black: '#151518' },
  };
  const STRIDE = 14;
  const WHITE_UV = [0.5, 0.92], BAND_V = 0.75;
  const colOf = (i) => { const n = Games.WHEEL[i]; return n === 0 ? 'green' : App.colorOf(n); };

  class Mesh {
    constructor() { this.v = []; this.i = []; }
    vert(p, n, c, uv, s, mat = M_PAINT) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], c[3], uv[0], uv[1], s, mat); return this.v.length / STRIDE - 1; }
    quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  }
  /** Bryła obrotowa z profilu [[r, z], …]: o.n odcinków po obwodzie, o.col(s) kolor odcinka, o.smooth – gładkie normalne w profilu,
      o.mat – materiał, o.spec – połysk lakieru. */
  function revolve(m, prof, o) {
    const n = o.n, off = o.off || 0, mat = o.mat ?? M_PAINT;
    const en = prof.slice(0, -1).map((p, i) => { const dr = prof[i + 1][0] - p[0], dz = prof[i + 1][1] - p[1], l = Math.hypot(dr, dz) || 1; return [dz / l, -dr / l]; });
    const vn = prof.map((p, i) => {
      if (!o.smooth) return null;
      const a = en[Math.max(0, i - 1)], b = en[Math.min(en.length - 1, i)];
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1; return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
    });
    for (let s = 0; s < n; s++) {
      const a0 = off + (s * TAU) / n, a1 = off + ((s + 1) * TAU) / n;
      const col = typeof o.col === 'function' ? o.col(s) : o.col;
      for (let e = 0; e < prof.length - 1; e++) {
        const idx = [];
        for (const [a, pi] of [[a0, e], [a1, e], [a1, e + 1], [a0, e + 1]]) {
          const nn = vn[pi] || en[e], pr = prof[pi];
          const uv = o.uv ? o.uv(a, pi === e ? 0 : 1) : WHITE_UV;
          idx.push(m.vert(at(a, pr[0], pr[1]), [Math.sin(a) * nn[0], -Math.cos(a) * nn[0], nn[1]], col, uv, o.spec ?? 0.1, mat));
        }
        m.quad(...idx);
      }
    }
  }
  /** Prostopadłościan: środek, trzy osie (jednostkowe), połowy wymiarów. */
  function box(m, c, ax, h, col, spec, mat = M_METAL) {
    for (let k = 0; k < 3; k++) for (const sg of [-1, 1]) {
      const nA = ax[k], A = ax[(k + 1) % 3], B = ax[(k + 2) % 3], hA = h[(k + 1) % 3], hB = h[(k + 2) % 3];
      const fc = [c[0] + nA[0] * h[k] * sg, c[1] + nA[1] * h[k] * sg, c[2] + nA[2] * h[k] * sg];
      const pt = (u, v) => [fc[0] + A[0] * hA * u + B[0] * hB * v, fc[1] + A[1] * hA * u + B[1] * hB * v, fc[2] + A[2] * hA * u + B[2] * hB * v];
      const nn = [nA[0] * sg, nA[1] * sg, nA[2] * sg];
      m.quad(m.vert(pt(-1, -1), nn, col, WHITE_UV, spec, mat), m.vert(pt(1, -1), nn, col, WHITE_UV, spec, mat), m.vert(pt(1, 1), nn, col, WHITE_UV, spec, mat), m.vert(pt(-1, 1), nn, col, WHITE_UV, spec, mat));
    }
  }
  /** Walec (lub stożek ścięty) od p0 do p1 (t – oś prostopadła do niego), promień rad przy p0 i rad1 przy p1. */
  function tube(m, p0, p1, t, rad, col, spec, k = 10, mat = M_METAL, rad1 = rad) {
    const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), d = [(p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L, (p1[2] - p0[2]) / L];
    const u = [d[1] * t[2] - d[2] * t[1], d[2] * t[0] - d[0] * t[2], d[0] * t[1] - d[1] * t[0]];
    for (let i = 0; i < k; i++) {
      const ids = [];
      for (const [f, p, rr] of [[i, p0, rad], [i + 1, p0, rad], [i + 1, p1, rad1], [i, p1, rad1]]) {
        const a = (f / k) * TAU, nn = [t[0] * Math.cos(a) + u[0] * Math.sin(a), t[1] * Math.cos(a) + u[1] * Math.sin(a), t[2] * Math.cos(a) + u[2] * Math.sin(a)];
        ids.push(m.vert([p[0] + nn[0] * rr, p[1] + nn[1] * rr, p[2] + nn[2] * rr], nn, col, WHITE_UV, spec, mat));
      }
      m.quad(...ids);
    }
  }
  function sphere(m, c, rad, col, spec, nl = 16, nb = 12, mat = M_METAL) {
    const first = m.v.length / STRIDE;
    for (let j = 0; j <= nb; j++) {
      const th = (j / nb) * Math.PI, z = Math.cos(th), rs = Math.sin(th);
      for (let i = 0; i <= nl; i++) {
        const ph = (i / nl) * TAU, nn = [Math.cos(ph) * rs, Math.sin(ph) * rs, z];
        m.vert([c[0] + nn[0] * rad, c[1] + nn[1] * rad, c[2] + nn[2] * rad], nn, col, WHITE_UV, spec, mat);
      }
    }
    for (let j = 0; j < nb; j++) for (let i = 0; i < nl; i++) {
      const a = first + j * (nl + 1) + i;
      m.quad(a, a + 1, a + nl + 2, a + nl + 1);
    }
  }
  /** Płaski krąg z kolorami w pierścieniach [[r, rgba], …] (stół, cienie). */
  function disc(m, z, rings, n = 64) {
    for (let k = 0; k < rings.length - 1; k++) {
      const [r0, c0] = rings[k], [r1, c1] = rings[k + 1];
      for (let s = 0; s < n; s++) {
        const a0 = (s * TAU) / n, a1 = ((s + 1) * TAU) / n;
        m.quad(m.vert(at(a0, r0, z), [0, 0, 1], c0, WHITE_UV, 0, M_FLAT), m.vert(at(a1, r0, z), [0, 0, 1], c0, WHITE_UV, 0, M_FLAT),
          m.vert(at(a1, r1, z), [0, 0, 1], c1, WHITE_UV, 0, M_FLAT), m.vert(at(a0, r1, z), [0, 0, 1], c1, WHITE_UV, 0, M_FLAT));
      }
    }
  }

  function buildMeshes() {
    // część nieruchoma: obudowa z mahoniu, mosiężna listwa, tor kulki z jaśniejszego drewna, zjazd, romby
    const st = new Mesh(), NS = 160;
    revolve(st, [[1, ZTAB], [1, ZT]], { n: NS, col: C.case, spec: 0.55, mat: M_WOOD });
    revolve(st, [[1, ZT], [0.997, ZT + 0.018], [0.986, ZT + 0.028], [0.97, ZT + 0.03]], { n: NS, col: C.caseTop, smooth: true, spec: 0.7, mat: M_WOOD });
    revolve(st, [[0.97, ZT + 0.03], [R_RIM + 0.012, ZT + 0.004]], { n: NS, col: C.caseTop, spec: 0.7, mat: M_WOOD });
    revolve(st, [[R_RIM + 0.012, ZT + 0.004], [R_RIM + 0.004, ZT + 0.003], [R_RIM, ZT]], { n: NS, col: C.metal, spec: 1, smooth: true, mat: M_METAL });
    revolve(st, [[R_RIM, ZT], [R_RIM, ZB]], { n: NS, col: C.wall, spec: 0.5, mat: M_WOOD });
    revolve(st, [[R_RIM, ZB], [R_TR, ZB2]], { n: NS, col: C.track, spec: 0.55, mat: M_WOOD });
    revolve(st, [[R_TR, ZB2], [R_RING, ZR]], { n: NS, col: C.apron, spec: 0.1, mat: M_WOOD });
    for (const D of DIAS) {                                       // romb: mosiężna piramidka osadzona w ciemnym gnieździe na zjeździe
      const a = D.a, w = 0.015;
      const nr = -(ZB2 - ZR), nz = R_TR - R_RING, nl = Math.hypot(nr, nz);
      const nA = [Math.sin(a) * nr / nl, -Math.cos(a) * nr / nl, nz / nl];
      const pR = (r, da, dz = 0.001) => at(a + da / r, r, apronZ(r) + dz);
      const s0 = pR(DIA_RM - DIA_L - 0.013, 0, 0.0004), s1 = pR(DIA_RM, w + 0.007, 0.0004), s2 = pR(DIA_RM + DIA_L + 0.013, 0, 0.0004), s3 = pR(DIA_RM, -w - 0.007, 0.0004);
      const sv = [s0, s1, s2, s3].map((q) => st.vert(q, nA, C.socket, WHITE_UV, 0.05, M_WOOD));
      st.i.push(sv[0], sv[1], sv[2], sv[0], sv[2], sv[3]);
      const c0 = pR(DIA_RM - DIA_L - 0.007, 0), c1 = pR(DIA_RM, w), c2 = pR(DIA_RM + DIA_L + 0.007, 0), c3 = pR(DIA_RM, -w);
      const ap = at(a, DIA_RM + (nr / nl) * 0.011, apronZ(DIA_RM) + (nz / nl) * 0.011);
      const fs = [[c0, c1], [c1, c2], [c2, c3], [c3, c0]];
      for (const [p, q] of fs) {
        const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [ap[0] - p[0], ap[1] - p[1], ap[2] - p[2]];
        let nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(...nn); nn = nn.map((k) => k / l);
        const i0 = st.vert(p, nn, C.metal, WHITE_UV, 1, M_METAL), i1 = st.vert(q, nn, C.metal, WHITE_UV, 1, M_METAL), i2 = st.vert(ap, nn, C.metal, WHITE_UV, 1, M_METAL);
        st.i.push(i0, i1, i2);
      }
    }
    // wirnik: pola numerów (tekstura z mosiężnymi listewkami), lakierowane kieszenie, przegródki, stożek z forniru
    const ro = new Mesh(), SUB = 4, n = P * SUB, off = -SEG / 2;
    revolve(ro, [[R_RING, ZR], [R_PK, ZR2]], { n, off, col: C.white, spec: 0.8, mat: M_BAND, uv: (a, k) => [(a / SEG + 0.5) / P, k * BAND_V] });
    revolve(ro, [[R_PK, ZR2], [R_PK, ZP]], { n, off, col: (s) => C.pkWall[colOf(Math.floor(s / SUB))], spec: 0.45, mat: M_POCKET });
    revolve(ro, [[R_PK, ZP], [R_IN, ZP]], { n, off, col: (s) => C.pk[colOf(Math.floor(s / SUB))], spec: 0.45, mat: M_POCKET });
    revolve(ro, [[R_IN, ZP], [R_IN, ZF]], { n, off, col: C.inner, spec: 0.5, mat: M_CONE });
    revolve(ro, [[R_IN, ZF], [R_IN - 0.006, ZF + 0.003], [R_IN - 0.012, ZF + 0.004]], { n, off, col: C.metal, spec: 1, smooth: true, mat: M_METAL });
    revolve(ro, [[R_IN - 0.012, coneZ(R_IN - 0.012)], ...CONE.filter((p) => p[0] < R_IN - 0.012)], { n: 128, col: C.cone, smooth: true, spec: 0.5, mat: M_CONE });
    // piasta i toczony trzpień krzyżaka (mosiądz)
    revolve(ro, [[R_TOP, ZC], [R_TOP - 0.006, ZC + 0.009], [0.095, ZC + 0.016], [0.07, ZC + 0.021], [0.05, ZC + 0.023]], { n: 64, col: C.metal, spec: 1, smooth: true, mat: M_METAL });
    revolve(ro, [[0.05, ZC + 0.023], [0.041, ZC + 0.03], [0.027, ZC + 0.035], [0.022, ZC + 0.05], [0.026, ZC + 0.055], [0.036, ZC + 0.06], [0.036, ZC + 0.066],
      [0.024, ZC + 0.072], [0.017, ZC + 0.088], [0.015, ZC + 0.1]], { n: 48, col: C.metal, spec: 1, smooth: true, mat: M_METAL });
    sphere(ro, [0, 0, ZC + 0.118], 0.024, C.metal, 1, 24, 16);
    for (let i = 0; i < P; i++) {
      const a = (i - 0.5) * SEG, d = [Math.sin(a), -Math.cos(a), 0], t = [Math.cos(a), Math.sin(a), 0];
      const rm = (R_PK + R_IN) / 2;
      const zt = ZFR - FT / 2;
      box(ro, [d[0] * rm, d[1] * rm, (ZP + zt) / 2], [d, t, [0, 0, 1]], [(R_PK - R_IN) / 2, FT / 2, (zt - ZP) / 2], C.metal, 1);
      tube(ro, [d[0] * R_IN, d[1] * R_IN, zt], [d[0] * R_PK, d[1] * R_PK, zt], t, FT / 2, C.metal, 1);   // zaokrąglony grzbiet
    }
    // ramiona krzyżaka: okrągłe pręty biegnące nad stożkiem, zakończone gałkami
    const armZ = (r) => Math.max(coneZ(r) + 0.024, ZC + 0.03 - (r - 0.045) * 0.05);
    for (let k = 0; k < 4; k++) {
      const a = (k * TAU) / 4, t = [Math.cos(a), Math.sin(a), 0];
      const rs = [0.04, 0.1, 0.16, 0.22, 0.28, 0.34, 0.385];
      for (let j = 0; j < rs.length - 1; j++) {
        const r0 = rs[j], r1 = rs[j + 1], w0 = 0.0125 - j * 0.0007, w1 = 0.0125 - (j + 1) * 0.0007;
        tube(ro, at(a, r0, armZ(r0)), at(a, r1, armZ(r1)), t, w0, C.metal, 1, 14, M_METAL, w1);
        if (j) sphere(ro, at(a, r0, armZ(r0)), w0, C.metal, 1, 12, 8);
      }
      const rk = 0.385, zk = armZ(rk);
      sphere(ro, at(a, rk, zk), 0.016, C.metal, 1, 16, 10);              // kołnierz
      sphere(ro, at(a, rk + 0.022, zk + 0.008), 0.026, C.metal, 1, 20, 14); // gałka
    }
    // stół (sukno), cień koła, kulka i jej cień
    const felt = new Mesh();
    disc(felt, ZTAB, [[0, hex('#1b6a45')], [1.2, hex('#0f4a30', 0.9)], [2.4, hex('#0a281a', 0)]]);
    disc(felt, ZTAB + 0.001, [[0, [0, 0, 0, 0.6]], [1.0, [0, 0, 0, 0.6]], [1.2, [0, 0, 0, 0]]]);
    const ball = new Mesh();
    sphere(ball, [0, 0, 0], 1, C.ball, 1, 32, 20, M_BALL);
    const shadow = new Mesh();
    disc(shadow, 0, [[0, [0, 0, 0, 0.6]], [0.55, [0, 0, 0, 0.34]], [1, [0, 0, 0, 0]]], 32);
    return { st, ro, felt, ball, shadow };
  }

  /** Tekstura pól z numerami: kolor pola, kremowy numer, mosiężne listewki (kanał alfa = maska metalu) + biały skrawek. */
  function bandImage() {
    const c = document.createElement('canvas'); c.width = 4096; c.height = 256;
    const g = c.getContext('2d'), cw = c.width / P, bh = Math.round(c.height * BAND_V);
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    // proporcje: szerokość pola na kole (łuk w połowie pierścienia) do jego głębokości
    const physW = ((R_RING + R_PK) / 2) * SEG, physH = Math.hypot(R_RING - R_PK, ZR - ZR2);
    const sy = (physW / cw) / (physH / bh);
    for (let i = 0; i < P; i++) {
      g.fillStyle = C.band[colOf(i)]; g.fillRect(i * cw, 0, cw + 1, bh);
      g.save();
      g.translate(i * cw + cw / 2, bh * 0.52);
      g.scale(1, sy);
      g.fillStyle = '#f7f1e3'; g.font = `700 ${Math.round(cw * 0.5)}px Outfit, Rubik, Arial, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 3; g.shadowOffsetY = 1.5;
      g.fillText(String(Games.WHEEL[i]), 0, cw * 0.03);
      g.restore();
    }
    // lekki cień ku wnętrzu koła (pole opada w stronę kieszeni)
    const og = g.createLinearGradient(0, 0, 0, bh);
    og.addColorStop(0, 'rgba(255,255,255,0.06)'); og.addColorStop(0.6, 'rgba(0,0,0,0)'); og.addColorStop(1, 'rgba(0,0,0,0.22)');
    g.fillStyle = og; g.fillRect(0, 0, c.width, bh);
    // mosiężne listewki między polami i na brzegach
    g.fillStyle = METAL;
    const SEP = 3, TOP = 8, BOT = 10;
    for (let i = 0; i <= P; i++) g.fillRect(Math.round(i * cw) - SEP, 0, SEP * 2, bh);
    g.fillRect(0, 0, c.width, TOP); g.fillRect(0, bh - BOT, c.width, BOT);
    const img = g.getImageData(0, 0, c.width, c.height), d = img.data, Wd = c.width;
    const metalCol = new Uint8Array(Wd);
    for (let i = 0; i <= P; i++) for (let x = Math.round(i * cw) - SEP; x < Math.round(i * cw) + SEP; x++) if (x >= 0 && x < Wd) metalCol[x] = 1;
    for (let y = 0; y < bh; y++) {
      const row = y < TOP || y >= bh - BOT;
      for (let x = 0; x < Wd; x++) if (row || metalCol[x]) d[(y * Wd + x) * 4 + 3] = 128;
    }
    return img;
  }

  const VS = `attribute vec3 aP; attribute vec3 aN; attribute vec4 aC; attribute vec2 aT; attribute float aS; attribute float aM;
    uniform mat4 uVP; uniform mat4 uM;
    varying vec3 vW; varying vec3 vN; varying vec4 vC; varying vec2 vT; varying float vS; varying vec3 vO; varying float vM;
    void main() { vec4 w = uM * vec4(aP, 1.0); vW = w.xyz; vN = mat3(uM) * aN; vC = aC; vT = aT; vS = aS; vO = aP; vM = aM; gl_Position = uVP * w; }`;
  const f5 = (x) => x.toFixed(5);
  const FS = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    uniform sampler2D uTex; uniform vec3 uEye; uniform vec3 uL; uniform float uFlat; uniform float uShin; uniform float uA;
    varying vec3 vW; varying vec3 vN; varying vec4 vC; varying vec2 vT; varying float vS; varying vec3 vO; varying float vM;
    const float TAU = 6.2831853, SEG = ${f5(SEG)}, RPK = ${f5(R_PK)}, RIN = ${f5(R_IN)}, ZP = ${f5(ZP)}, ZR2 = ${f5(ZR2)}, ZB = ${f5(ZB)}, ZT = ${f5(ZT)};
    float hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float noise(vec3 x) {
      vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
                 mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
    }
    float fbm(vec3 p) { return 0.62 * noise(p) + 0.38 * noise(p * 2.07 + 3.1); }
    #ifdef DER
    float aa(float g) { return 1.0 - smoothstep(0.7, 2.4, fwidth(g)); }
    #else
    float aa(float g) { return 0.55; }
    #endif
    vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
    vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    // otoczenie odbijane przez metal i lakier: ciemna sala, zielone sukno w dole, ciepła poświata, lampy nad stołem
    vec3 env(vec3 r, float rough) {
      float w = 0.02 + rough * 0.3;
      vec3 c = mix(vec3(0.014, 0.034, 0.02), vec3(0.07, 0.055, 0.05), smoothstep(-0.3, 0.35, r.z));
      c += vec3(0.42, 0.24, 0.12) * 0.55 * exp(-abs(r.z - 0.08) * 7.0);
      vec3 d1 = normalize(vec3(-0.18, -0.42, 0.89));
      vec3 a1 = normalize(cross(d1, vec3(0.0, 0.0, 1.0))), b1 = cross(a1, d1);
      float x1 = abs(dot(r, a1)), y1 = abs(dot(r, b1));
      c += vec3(1.0, 0.94, 0.84) * 3.0 * (1.0 - smoothstep(0.42 - w, 0.42 + w, x1)) * (1.0 - smoothstep(0.17 - w, 0.17 + w, y1)) * step(0.0, dot(r, d1));
      vec3 d2 = normalize(vec3(-0.42, 0.5, 0.76));
      c += vec3(1.0, 0.9, 0.78) * 2.4 * smoothstep(0.95 - w * 0.5, 0.975, dot(r, d2));
      vec3 d3 = normalize(vec3(0.85, 0.12, 0.5));
      c += vec3(0.62, 0.72, 0.88) * 1.1 * smoothstep(0.93 - w * 0.5, 0.97, dot(r, d3));
      return c;
    }
    void main() {
      vec4 tx = texture2D(uTex, vT);
      if (uFlat > 0.5) { vec4 c0 = vC * tx; gl_FragColor = vec4(c0.rgb, c0.a * uA); return; }
      float mat = floor(vM + 0.5);
      vec3 n = normalize(vN), V = normalize(uEye - vW);
      if (dot(n, V) < 0.0) n = -n;
      vec3 base = lin(vC.rgb * tx.rgb);
      float metal = 0.0, coat = vS, rough = 0.3, ao = 1.0, shin = uShin;
      float rr = length(vO.xy);
      if (mat > 2.5 && mat < 3.5) { metal = 1.0; rough = 0.06; }
      else if (mat > 4.5 && mat < 5.5) {                       // pola z numerami: lakier + mosiężne listewki
        metal = clamp((1.0 - tx.a) * 2.0, 0.0, 1.0);
        base = mix(base, lin(vec3(0.94, 0.76, 0.42)), metal); rough = 0.1; shin = 90.0;
      } else if (mat > 3.5 && mat < 4.5) { rough = 0.03; coat = 1.0; shin = 180.0; }
      else if (mat > 0.5 && mat < 1.5) {                       // mahoń misy: słoje wokół osi, pory, lakier
        float g = rr * 240.0 + vO.z * 150.0 + fbm(vO * vec3(4.0, 4.0, 9.0)) * 7.0;
        float s = 0.5 + 0.5 * sin(g);
        base *= mix(1.0, mix(0.74, 1.12, s * s), aa(g)) * (0.93 + 0.14 * hash(floor(vO * 90.0)));
        if (abs(n.z) < 0.6 && rr < 0.95) ao = mix(0.55, 1.0, smoothstep(ZB, ZT, vO.z));
        rough = 0.2; shin = 60.0;
      } else if (mat > 1.5 && mat < 2.5) {                     // stożek: promienisty fornir z 16 klinów
        float ang = atan(vO.x, -vO.y);
        float u = (ang / TAU + 0.5) * 16.0, sec = floor(u), e = fract(u);
        float dir = mod(sec, 2.0) * 2.0 - 1.0;
        float g = ang * 320.0 + rr * 70.0 * dir + fbm(vec3(vO.xy * 7.0, sec)) * 5.0;
        float s = 0.5 + 0.5 * sin(g);
        base *= mix(1.0, mix(0.7, 1.16, s * s), aa(g)) * mix(0.9, 1.08, hash(vec3(sec, 3.0, 7.0)));
        base *= mix(0.7, 1.0, smoothstep(0.0, 0.004 / (0.3927 * max(rr, 0.05)), min(e, 1.0 - e)));
        rough = 0.18; shin = 70.0;
      } else if (mat > 5.5 && mat < 6.5) {                     // kieszenie: lakier, cień w zagłębieniu
        if (abs(n.z) < 0.6) ao = mix(0.38, 1.0, smoothstep(ZP, ZR2, vO.z));
        else {
          float f = fract(atan(vO.x, -vO.y) / SEG + 0.5);
          float dd = min(min(RPK - rr, rr - RIN), min(f, 1.0 - f) * SEG * rr);
          ao = mix(0.42, 1.0, smoothstep(0.0, 0.04, dd));
        }
        rough = 0.12; shin = 80.0;
      }
      vec3 L = uL;
      float NL = max(dot(n, L), 0.0), NV = max(dot(n, V), 0.0), NH = max(dot(n, normalize(L + V)), 0.0);
      vec3 Lf = normalize(vec3(0.62, -0.5, 0.6));
      float NF = max(dot(n, Lf), 0.0);
      vec3 keyC = vec3(1.0, 0.93, 0.82) * 2.2, fillC = vec3(0.45, 0.55, 0.7) * 0.4;
      vec3 amb = mix(vec3(0.05, 0.075, 0.055), vec3(0.2, 0.16, 0.13), n.z * 0.5 + 0.5);
      vec3 E = env(reflect(-V, n), rough);
      float F = 0.04 + 0.96 * pow(1.0 - NV, 5.0);
      vec3 diel = base * (amb + keyC * NL + fillC * NF) * ao + (E * F + keyC * pow(NH, shin) * 0.5) * coat * mix(0.3, 1.0, ao);
      vec3 Fm = base + (1.0 - base) * pow(1.0 - NV, 5.0);
      vec3 met = Fm * (E * 1.4 + amb * 0.55 + keyC * NL * 0.1) * mix(0.35, 1.0, ao) + keyC * pow(NH, 240.0) * Fm * 1.6;
      vec3 col = mix(diel, met, metal);
      gl_FragColor = vec4(pow(aces(col * 1.05), vec3(1.0 / 2.2)), 1.0);
    }`;

  /** Renderer WebGL na danym canvasie; null, gdy przeglądarka nie ma WebGL. */
  function createRenderer(canvas) {
    const opts = { antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: false };
    let gl = null;
    try { gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts); } catch (e) { gl = null; }
    if (!gl) return null;
    let prog, loc, bufs, tex, ready = false;
    const L = (() => { const v = [-0.42, 0.5, 0.76], l = Math.hypot(...v); return v.map((x) => x / l); })();

    function init() {
      const der = !!gl.getExtension('OES_standard_derivatives');
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
      prog = gl.createProgram();
      const fsrc = (der ? '#extension GL_OES_standard_derivatives : enable\n#define DER 1\n' : '') + FS;
      const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, fsrc);
      gl.attachShader(prog, vs); gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('Wheel3D:', gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(prog)); return false; }
      loc = {};
      for (const a of ['aP', 'aN', 'aC', 'aT', 'aS', 'aM']) loc[a] = gl.getAttribLocation(prog, a);
      for (const u of ['uVP', 'uM', 'uTex', 'uEye', 'uL', 'uFlat', 'uShin', 'uA']) loc[u] = gl.getUniformLocation(prog, u);
      const meshes = buildMeshes();
      bufs = {};
      for (const [k, m] of Object.entries(meshes)) {
        const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(m.v), gl.STATIC_DRAW);
        const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(m.i), gl.STATIC_DRAW);
        bufs[k] = { vb, ib, n: m.i.length };
      }
      tex = gl.createTexture();
      upload();
      if (document.fonts && document.fonts.load) document.fonts.load('700 40px Outfit').then(() => { if (!gl.isContextLost()) upload(); }).catch(() => {});
      ready = true;
      return true;
    }
    function upload() {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bandImage());
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const af = gl.getExtension('EXT_texture_filter_anisotropic');
      if (af) gl.texParameterf(gl.TEXTURE_2D, af.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(af.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    }
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); ready = false; });
    canvas.addEventListener('webglcontextrestored', () => { init(); });
    if (!init()) return null;

    const I4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    function mesh(name, M, flat, shin, alpha = 1) {
      const b = bufs[name];
      gl.uniform1f(loc.uA, alpha);
      gl.uniformMatrix4fv(loc.uM, false, M);
      gl.uniform1f(loc.uFlat, flat ? 1 : 0);
      gl.uniform1f(loc.uShin, shin);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.vb);
      const S = STRIDE * 4;
      gl.vertexAttribPointer(loc.aP, 3, gl.FLOAT, false, S, 0);
      gl.vertexAttribPointer(loc.aN, 3, gl.FLOAT, false, S, 12);
      gl.vertexAttribPointer(loc.aC, 4, gl.FLOAT, false, S, 24);
      gl.vertexAttribPointer(loc.aT, 2, gl.FLOAT, false, S, 40);
      gl.vertexAttribPointer(loc.aS, 1, gl.FLOAT, false, S, 48);
      gl.vertexAttribPointer(loc.aM, 1, gl.FLOAT, false, S, 52);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.ib);
      gl.drawElements(gl.TRIANGLES, b.n, gl.UNSIGNED_SHORT, 0);
    }

    return {
      /** v: { W, H, dpr, yaw, tilt (rad), S (px na promień), oy, wy (px), fx, fy, theta, ball } – kamera jak w widoku 2D. */
      draw(v) {
        if (!ready || gl.isContextLost()) return;
        const w = Math.round(v.W * v.dpr), h = Math.round(v.H * v.dpr);
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0); gl.clearDepth(1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        // kamera: osie ekranu w świecie i rzut perspektywiczny z przesuniętym punktem zbiegu
        const PERSP = 900, cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), cx = Math.cos(v.tilt), sx = Math.sin(v.tilt);
        const R = [cy, -sy, 0], U = [-sy * cx, -cy * cx, sx], B = [sy * sx, cy * sx, cx], T = [v.fx, v.fy, 0];
        const k = (v.wy - v.oy) / v.S, Dd = PERSP / v.S;
        const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        const near = 0.04, far = Dd + 5, c = 1 - (2 * v.oy) / v.H;
        const Pm = [2 * PERSP / v.W, 0, 0, 0, 0, 2 * PERSP / v.H, -c, 0, 0, 0, -(far + near) / (far - near), (-2 * far * near) / (far - near), 0, 0, -1, 0];
        const Vm = [R[0], R[1], R[2], -dot(R, T), U[0], U[1], U[2], -dot(U, T) - k, B[0], B[1], B[2], -dot(B, T) - Dd, 0, 0, 0, 1];
        const VP = new Float32Array(16);                           // kolumnowo: VP = Pm · Vm (obie podane wierszami)
        for (let r = 0; r < 4; r++) for (let col = 0; col < 4; col++) {
          let s = 0; for (let q = 0; q < 4; q++) s += Pm[r * 4 + q] * Vm[q * 4 + col];
          VP[col * 4 + r] = s;
        }
        const eye = [T[0] + U[0] * k + B[0] * Dd, T[1] + U[1] * k + B[1] * Dd, T[2] + U[2] * k + B[2] * Dd];

        gl.useProgram(prog);
        for (const a of ['aP', 'aN', 'aC', 'aT', 'aS', 'aM']) if (loc[a] >= 0) gl.enableVertexAttribArray(loc[a]);
        gl.uniformMatrix4fv(loc.uVP, false, VP);
        gl.uniform3fv(loc.uEye, eye); gl.uniform3fv(loc.uL, L);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc.uTex, 0);
        gl.disable(gl.CULL_FACE);
        // stół i cień koła
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
        mesh('felt', I4, true, 1);
        // bryły
        gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
        mesh('st', I4, false, 40);
        const ct = Math.cos(v.theta), st = Math.sin(v.theta);
        mesh('ro', new Float32Array([ct, st, 0, 0, -st, ct, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), false, 40);
        const b = v.ball;
        if (b) {
          mesh('ball', new Float32Array([RB, 0, 0, 0, 0, RB, 0, 0, 0, 0, RB, 0, b.x, b.y, b.z, 1]), false, 180);
          // cień kulki na powierzchni pod nią (przesunięty od światła, zorientowany wg nachylenia)
          const r = Math.hypot(b.x, b.y) || 1e-6, [zs, nr0, nz0] = surfAt(r), nl = Math.hypot(nr0, nz0);
          const nr = nr0 / nl, nz = nz0 / nl, ux = b.x / r, uy = b.y / r;
          const n = [nr * ux, nr * uy, nz];
          const hgt = Math.max(0, b.z - RB - zs);
          const px = b.x - (L[0] / L[2]) * (hgt + RB * 0.6), py = b.y - (L[1] / L[2]) * (hgt + RB * 0.6);
          const pr = Math.hypot(px, py) || 1e-6, pz = surfAt(pr)[0] + 0.002;
          let t1 = [-uy, ux, 0];
          const t2 = [n[1] * t1[2] - n[2] * t1[1], n[2] * t1[0] - n[0] * t1[2], n[0] * t1[1] - n[1] * t1[0]];
          const sc = RB * (1.25 + hgt * 6), fade = Math.max(0.15, 1 - hgt * 12);
          t1 = t1.map((q) => q * sc);
          const M = new Float32Array([t1[0], t1[1], t1[2], 0, t2[0] * sc, t2[1] * sc, t2[2] * sc, 0, n[0], n[1], n[2], 0, px, py, pz, 1]);
          gl.enable(gl.BLEND); gl.depthMask(false);
          gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -2);
          mesh('shadow', M, true, 1, fade);
          gl.disable(gl.POLYGON_OFFSET_FILL);
          gl.depthMask(true);
        }
      },
    };
  }

  return { createBall, createRenderer, simulate, plan, R_TR, RB };
})();
