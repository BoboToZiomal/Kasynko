/* Diabełskie Kasyno – Ruletka Live: wspólny stół i koło 3D. */
'use strict';

(() => {
  const { toast, fmt, amt, esc, $, $$, route, onLeave, requireLogin, state } = App;
  const G = Games;
  const { syncUser, secs, liveBadge, resultsList, liveExtras } = window.Live;

  // ═════════════════════════ RULETKA NA ŻYWO ═════════════════════════
  /** Koło ruletki w 3D – własny rysunek na canvasie (rzut perspektywiczny + cieniowanie):
      prawdziwa misa – wysoki drewniany tor kulki, pochyły zjazd z odbijaczami, wirnik z polami numerów,
      zagłębione kieszenie z przegródkami i stożek z krzyżakiem. Kulka toczy się po torze, zjeżdża w dół
      i wpada do kieszeni; kamera krąży i najeżdża na nią. Elementy rysujemy od najniższych do najwyższych
      (misa oglądana z góry), więc bliższe, wyższe części zasłaniają kieszenie tak jak w prawdziwym kole. */
  function wheel3d(root, wheel) {
    const vw = $('#lr-wheelview', root), boardView = $('#lr-boardview', root);
    const cv = $('#w3-cv', root);
    const gl3 = Wheel3D.createRenderer(cv);                 // WebGL: prawdziwa bryła z buforem głębi
    const ctx = gl3 ? null : cv.getContext('2d');           // bez WebGL – zastępczy rysunek na canvasie 2D
    const reveal = $('#w3-reveal', root), caption = $('#w3-caption', root);
    const P = 37, TAU = Math.PI * 2, SEG = TAU / P, PERSP = 900;
    // wysokości i promienie (ułamki promienia koła)
    const ZT = 0.17, ZB = 0.1, ZB2 = 0.088, ZR = 0.03, ZP = -0.024, ZF = 0, ZFR = 0.014, ZC = 0.15, ZTAB = -0.13;
    const R_RIM = 0.93;
    const R_TR = 0.84, R_RING = 0.8, R_PK = 0.69, R_IN = 0.56, R_TOP = 0.12, R_BALL = 0.037;
    const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    /** Wysokość powierzchni misy w odległości r od środka (tor → zjazd → pola → kieszeń). */
    const zSurf = (r) => (r >= R_TR ? ZB2 + ((ZB - ZB2) * (Math.min(r, R_RIM) - R_TR)) / (R_RIM - R_TR) : r >= R_RING ? ZR + ((ZB2 - ZR) * (r - R_RING)) / (R_TR - R_RING)
      : ZR + (ZP - ZR) * smooth(R_PK + 0.012, R_PK - 0.025, r));
    const LIGHT = (() => { const v = [-0.42, 0.5, 0.76], l = Math.hypot(...v); return v.map((x) => x / l); })();
    const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const C = {
      wall: hex('#7a4520'), wood: hex('#8e5a2c'), track: hex('#3a2414'), gold: hex('#d9b052'), apron: hex('#2c1a0e'),
      inner: hex('#6a4522'), cone: hex('#93602f'), fret: hex('#c9a24a'),
      band: { green: hex('#16a35c'), red: hex('#d81f45'), black: hex('#1d242b') },
      pk: { green: hex('#0b6e3c'), red: hex('#8f0f29'), black: hex('#0e1216') },
    };
    let W = 0, H = 0, dpr = 1, on = false, raf = 0, alive = true, visible = true, last = 0, landed = false, orbit = 0;
    const BASE = { tilt: 52, yaw: -14, zoom: 1, ty: 0 };
    const IDLE = { tilt: 46, zoom: 0.96 };              // koło między rundami: całe w kadrze, wirnik się kręci
    const cam = { tilt: IDLE.tilt, yaw: BASE.yaw, zoom: IDLE.zoom, fx: 0, fy: 0, ty: 0 };

    // ── siatka (w jednostkach promienia koła; x w prawo, y w dół, z w górę) ──
    const at = (a, r, z) => [Math.sin(a) * r, -Math.cos(a) * r, z];
    const polys = [];
    /** Pierścień z n czworokątów od (r1, z1) do (r2, z2); side odwraca stronę widoczną. */
    function ring(n, r1, z1, r2, z2, o) {
      const dr = r2 - r1, dz = z2 - z1, nl = Math.hypot(dr, dz) || 1;
      const nr = (dz / nl) * (o.side || 1), nz = (-dr / nl) * (o.side || 1);
      for (let i = 0; i < n; i++) {
        const a0 = (i - 0.5) * (TAU / n) + (o.off || 0), a1 = a0 + TAU / n, am = (a0 + a1) / 2;
        polys.push({
          pts: [at(a0, r1, z1), at(a1, r1, z1), at(a1, r2, z2), at(a0, r2, z2)],
          n: [Math.sin(am) * nr, -Math.cos(am) * nr, nz],
          key: o.key ?? (z1 + z2) / 2, cull: !!o.cull, rot: !!o.rot, col: typeof o.col === 'function' ? o.col(i) : o.col,
          num: o.num ? G.WHEEL[i] : null, am, sep: !!o.sep, split: !!o.split,
          cx: Math.sin(am) * (r1 + r2) / 2, cy: -Math.cos(am) * (r1 + r2) / 2,
        });
      }
    }
    const colOf = (i) => { const n = G.WHEEL[i]; return n === 0 ? 'green' : App.colorOf(n); };
    ring(56, 1, ZT, 1, ZTAB, { side: -1, cull: true, col: C.wall, key: -0.5 });                   // zewnętrzna ściana obudowy
    ring(56, 1.012, ZT + 0.03, 1, ZT, { side: -1, cull: true, col: C.wood, key: ZT + 0.02 });      // kant obudowy (na zewnątrz)
    ring(56, 1, ZT + 0.03, 0.965, ZT, { col: C.wood, key: ZT + 0.025 });                          // kant obudowy (do środka)
    ring(56, 0.965, ZT, R_RIM + 0.008, ZT, { col: C.wood, key: ZT });                             // obudowa
    ring(56, R_RIM + 0.008, ZT, R_RIM, ZT, { col: C.gold, key: ZT + 0.001 });                     // złota linia
    ring(56, R_RIM, ZT, R_RIM, ZB, { cull: true, col: C.wall, key: ZB - 0.002 });                 // wewnętrzna ścianka obudowy (o nią toczy się kulka)
    ring(56, R_RIM, ZB, R_TR, ZB2, { col: C.track, key: ZB2 });                                   // tor kulki
    ring(56, R_TR, ZB2, R_RING, ZR, { col: C.apron, key: (ZB2 + ZR) / 2 });                        // zjazd
    ring(P, R_PK, ZR, R_PK, ZP, { rot: true, cull: true, split: true, col: (i) => C.pk[colOf(i)], key: (ZR + ZP) / 2 + 0.001 });   // ścianka kieszeni pod numerem
    ring(P, R_PK + 0.004, ZP, R_IN - 0.004, ZP, { rot: true, col: (i) => C.pk[colOf(i)], key: ZP });                  // dno kieszeni
    ring(P, R_IN, ZP, R_IN, ZF, { cull: true, col: C.inner, key: (ZP + ZF) / 2 });                // wewnętrzna ścianka
    ring(P, R_RING, ZR, R_PK, ZR, { rot: true, split: true, col: (i) => C.band[colOf(i)], key: ZR, num: true, sep: true });        // pola z numerami
    ring(40, R_IN, ZF, R_TOP, ZC, { col: C.cone, key: (ZF + ZC) / 2 });                            // stożek
    ring(40, R_TOP, ZC, 0, ZC, { col: C.gold, key: ZC });                                          // czubek
    // przegródki między kieszeniami (dwustronne pionowe płytki)
    for (let i = 0; i < P; i++) {
      const a = (i - 0.5) * SEG;
      polys.push({ pts: [at(a, R_PK, ZFR), at(a, R_IN, ZFR), at(a, R_IN, ZP), at(a, R_PK, ZP)], n: [Math.cos(a), Math.sin(a), 0], two: true,
        key: (ZFR + ZP) / 2 + 0.0005, rot: true, col: C.fret, split: true, cx: Math.sin(a) * (R_PK + R_IN) / 2, cy: -Math.cos(a) * (R_PK + R_IN) / 2 });
    }
    // odbijacze (romby) na zjeździe
    for (let k = 0; k < 8; k++) {
      const a = (k * TAU) / 8 + TAU / 16, w = 0.03, r0 = R_RING + 0.006, r1 = R_TR - 0.002, rm = (r0 + r1) / 2;
      const z = (r) => zSurf(r) + 0.006;   // romb leży na zjeździe
      polys.push({ pts: [at(a, r1, z(r1)), at(a + w / rm, rm, z(rm)), at(a, r0, z(r0)), at(a - w / rm, rm, z(rm))], n: [0, 0, 1], key: (ZB2 + ZR) / 2 + 0.01, col: C.gold, shine: true });
    }
    // krzyżak na stożku
    const coneZ = (r) => ZF + ((ZC - ZF) * (R_IN - r)) / (R_IN - R_TOP) + 0.012;
    for (let k = 0; k < 4; k++) {
      const a = (k * TAU) / 4, w = 0.016, r0 = R_TOP, r1 = 0.4;
      polys.push({ pts: [at(a - w / r1, r1, coneZ(r1)), at(a + w / r1, r1, coneZ(r1)), at(a + w / r0, r0, coneZ(r0)), at(a - w / r0, r0, coneZ(r0))],
        n: [0, 0, 1], key: ZC - 0.01, rot: true, col: C.gold, shine: true });
      polys.push({ knob: at(a, 0.41, coneZ(0.41) + 0.02), rad: 0.034, key: ZC - 0.005, rot: true });
    }
    polys.push({ knob: [0, 0, ZC + 0.04], rad: 0.045, key: ZC + 0.01 });                            // gałka na środku
    polys.sort((p, q) => p.key - q.key);
    const ballKeyAt = (k) => { let i = 0; while (i < polys.length && polys[i].key <= k) i++; return i; };

    function size() {
      const w = vw.clientWidth || 600, h = Math.max(vw.clientHeight, 200);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (w === W && h === H) return;
      W = w; H = h;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      cv.style.width = `${W}px`; cv.style.height = `${H}px`;
    }

    function frame(now) {
      raf = 0;
      if (!alive || !visible) return;
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      const b = wheel.ball(now), p = on ? wheel.progress(now) || 0 : 0;
      const Dd = Math.round(Math.max(200, Math.min(W * 0.78, H * 1.12, 480))), Rr = Dd / 2;
      // między rundami: spokojny widok całego koła; w czasie kręcenia kamera powoli krąży,
      // a gdy kulka schodzi z toru i wpada do kieszeni – najeżdża na nią
      const w = on ? (landed ? 1 : wheel.focus(now)) : 0;
      if (on) orbit += dt * 3.5;
      const target = {
        tilt: on ? BASE.tilt + w * 6 : IDLE.tilt,
        yaw: BASE.yaw + orbit,
        zoom: on ? BASE.zoom + p * 0.08 + w * 0.85 * Math.min(1, Dd / 420) : IDLE.zoom,
        ty: 0,
        fx: b ? b.x * w : 0,
        fy: b ? b.y * w : 0,
      };
      const k = 1 - Math.exp(-dt * (on ? 5 : 2.2));   // wygładzanie – drgania kulki nie trzęsą kamerą, powrót jest łagodny
      for (const key of Object.keys(target)) cam[key] += (target[key] - cam[key]) * k;
      draw(b, Rr);
      raf = requestAnimationFrame(frame);
    }
    const run = () => { if (!raf && alive && visible) { last = 0; raf = requestAnimationFrame(frame); } };

    function draw(b, Rr) {
      const yaw = (cam.yaw * Math.PI) / 180, tl = (cam.tilt * Math.PI) / 180;
      if (gl3) {
        gl3.draw({ W, H, dpr, yaw, tilt: tl, S: Rr * cam.zoom, oy: H * 0.22, wy: H * 0.52 + cam.ty, fx: cam.fx, fy: cam.fy, theta: wheel.angle(), ball: b });
        return;
      }
      const th = wheel.angle(), ct = Math.cos(th), st = Math.sin(th);
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(tl), sx = Math.sin(tl);
      const S = Rr * cam.zoom, ox = W / 2, oy = H * 0.22, wx = W / 2, wy = H * 0.52 + cam.ty;
      // świat → ekran (zwraca [x, y, głębokość, skala])
      const proj = (q, rot) => {
        let x = q[0], y = q[1];
        if (rot) { const x1 = x * ct - y * st; y = x * st + y * ct; x = x1; }
        x = (x - cam.fx) * S; y = (y - cam.fy) * S; const z = q[2] * S;
        const x1 = x * cy - y * sy, y1 = x * sy + y * cy;
        const y2 = y1 * cx - z * sx, z2 = y1 * sx + z * cx;
        const X = wx + x1, Y = wy + y2, s = PERSP / (PERSP - z2);
        return [ox + (X - ox) * s, oy + (Y - oy) * s, z2, s, X, Y];
      };
      const nrm = (n, rot) => {
        let x = n[0], y = n[1];
        if (rot) { const x1 = x * ct - y * st; y = x * st + y * ct; x = x1; }
        return [x, y, n[2]];
      };
      const toCam = (n) => { const x1 = n[0] * cy - n[1] * sy, y1 = n[0] * sy + n[1] * cy; return [x1, y1 * cx - n[2] * sx, y1 * sx + n[2] * cx]; };
      const shade = (col, n, two, shine) => {
        let d = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
        if (two) d = Math.abs(d);
        let k = 0.36 + 0.64 * Math.max(0, d);
        if (shine) k += 0.25 * Math.pow(Math.max(0, d), 8);
        return `rgb(${Math.min(255, col[0] * k) | 0},${Math.min(255, col[1] * k) | 0},${Math.min(255, col[2] * k) | 0})`;
      };
      const g = ctx;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      // stół i cień koła
      const c0 = proj([0, 0, ZTAB]);
      const tab = (r) => { g.beginPath(); for (let i = 0; i <= 48; i++) { const q = proj(at((i * TAU) / 48, r, ZTAB)); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } };
      let gr = g.createRadialGradient(c0[0], c0[1], 0, c0[0], c0[1], S * 2.2 * c0[3]);
      gr.addColorStop(0, 'rgba(27,106,69,1)'); gr.addColorStop(0.55, 'rgba(15,74,48,.9)'); gr.addColorStop(1, 'rgba(10,40,26,0)');
      tab(2.2); g.fillStyle = gr; g.fill();
      tab(1.08); g.fillStyle = 'rgba(0,0,0,.55)'; g.fill();

      // kulka i jej cień – wstawiane między elementy według wysokości
      let ball = null;
      if (b) {
        const zs = zSurf(b.r);
        ball = { x: b.x, y: b.y, z: zs + R_BALL * 1.02, zs, key: zs + R_BALL * 0.5 };
        // w kieszeni (i przy wpadaniu): pola numerów, przegródki i ścianki leżące ZA kulką rysujemy przed nią,
        // a te PRZED kulką (bliżej kamery) – po niej, więc zasłaniają tylko jej dół i kulka nie „przenika” przez pola
        ball.split = b.r < R_PK + 0.014;
        ball.at = ballKeyAt(ball.split ? ZR + 0.0005 : ball.key);
        ball.y1 = ball.x * sy + ball.y * cy;
      }
      const drawBall = () => {
        // cień na podłożu
        const sh = proj([ball.x + 0.012, ball.y + 0.016, ball.zs + 0.002]);
        const rr = R_BALL * 1.25 * S * sh[3];
        const sg = g.createRadialGradient(sh[0], sh[1], 0, sh[0], sh[1], rr);
        sg.addColorStop(0, 'rgba(0,0,0,.55)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = sg; g.beginPath(); g.ellipse(sh[0], sh[1], rr, rr * (0.35 + 0.65 * Math.sin(tl)), 0, 0, TAU); g.fill();
        const q = proj([ball.x, ball.y, ball.z]), r = R_BALL * S * q[3];
        const bg = g.createRadialGradient(q[0] - r * 0.35, q[1] - r * 0.4, r * 0.08, q[0], q[1], r);
        bg.addColorStop(0, '#ffffff'); bg.addColorStop(0.55, '#e3e8ef'); bg.addColorStop(1, '#7d899a');
        g.fillStyle = bg; g.beginPath(); g.arc(q[0], q[1], r, 0, TAU); g.fill();
      };
      const font = `700 ${(0.066 * Rr).toFixed(1)}px Rubik, Arial, sans-serif`;
      g.lineJoin = 'round';
      const front = [];
      const isFront = (pl) => {
        let x = pl.cx, y = pl.cy;
        if (pl.rot) { const x1 = x * ct - y * st; y = x * st + y * ct; x = x1; }
        return x * sy + y * cy > ball.y1;
      };
      for (let i = 0; i < polys.length; i++) {
        if (ball && i === ball.at) { drawBall(); front.forEach(drawPoly); front.length = 0; }
        const pl = polys[i];
        if (ball && ball.split && pl.split && i < ball.at && isFront(pl)) { front.push(pl); continue; }
        drawPoly(pl);
      }
      if (ball && ball.at >= polys.length) { drawBall(); front.forEach(drawPoly); }

      function drawPoly(pl) {
        if (pl.knob) {                                   // złota kulka (gałka)
          const q = proj(pl.knob, pl.rot), r = pl.rad * S * q[3];
          const kg = g.createRadialGradient(q[0] - r * 0.35, q[1] - r * 0.4, r * 0.1, q[0], q[1], r);
          kg.addColorStop(0, '#fff6cf'); kg.addColorStop(0.5, '#e3b552'); kg.addColorStop(1, '#7a5214');
          g.fillStyle = kg; g.beginPath(); g.arc(q[0], q[1], r, 0, TAU); g.fill();
          return;
        }
        const n = nrm(pl.n, pl.rot);
        const pts = pl.pts.map((q) => proj(q, pl.rot));
        if (pl.cull) {                                    // ściana odwrócona tyłem do kamery
          const nc = toCam(n), m = pts[0];
          const vx = ox - m[4], vy = oy - m[5], vz = PERSP - m[2];
          if (nc[0] * vx + nc[1] * vy + nc[2] * vz <= 0) return;
        }
        const col = shade(pl.col, n, pl.two, pl.shine);
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        for (let j = 1; j < pts.length; j++) g.lineTo(pts[j][0], pts[j][1]);
        g.closePath();
        g.fillStyle = col; g.fill();
        g.strokeStyle = col; g.lineWidth = 0.7; g.stroke();   // bez szczelin między ściankami
        if (pl.sep) {                                     // złote linie: między polami i obwódki pierścienia
          g.strokeStyle = 'rgba(226,191,104,.95)';
          g.lineWidth = Math.max(0.6, 0.006 * S);
          g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); g.lineTo(pts[3][0], pts[3][1]); g.stroke();
          g.lineWidth = Math.max(0.8, 0.01 * S);
          g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); g.lineTo(pts[1][0], pts[1][1]); g.moveTo(pts[2][0], pts[2][1]); g.lineTo(pts[3][0], pts[3][1]); g.stroke();
        }
        if (pl.num !== null && pl.num !== undefined) {   // numer w perspektywie (lokalne osie: styczna i promień)
          const rm = (R_RING + R_PK) / 2, e = 0.01;
          const c = proj(at(pl.am, rm, ZR + 0.001), true);
          const tx = proj(at(pl.am + e / rm, rm, ZR + 0.001), true), ry = proj(at(pl.am, rm - e, ZR + 0.001), true);
          const k1 = 1 / (e * Rr);
          g.save();
          g.setTransform(dpr * (tx[0] - c[0]) * k1, dpr * (tx[1] - c[1]) * k1, dpr * (ry[0] - c[0]) * k1, dpr * (ry[1] - c[1]) * k1, dpr * c[0], dpr * c[1]);
          g.fillStyle = '#fff'; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(String(pl.num), 0, 0);
          g.restore();
        }
      }
    }

    const ro = new ResizeObserver(() => { size(); if (!raf && alive && visible) draw(wheel.ball(), Math.round(Math.max(200, Math.min(W * 0.78, H * 1.12, 480))) / 2); });
    ro.observe(vw);
    // koło poza ekranem nie zużywa procesora
    const io = new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; run(); });
    io.observe(vw);
    size(); run();

    return {
      /** Zamknięcie zakładów: baner, plansza przygasa, kamera zbliża się do koła. */
      show() {
        if (on) return;
        on = true; landed = false;
        size();
        boardView.classList.add('closed');
        vw.classList.remove('banner'); void vw.offsetWidth; vw.classList.add('banner');
        reveal.className = 'w3-reveal'; reveal.innerHTML = '';
        caption.classList.add('on');
        run();
        Sound.play('whoosh');
      },
      /** Kulka w kieszeni: duży numer na ekranie. */
      reveal(n) {
        if (!on) return;
        landed = true;
        const col = n === 0 ? 'green' : App.colorOf(n);
        const lbl = n === 0 ? 'Zero' : [col === 'red' ? 'Czerwone' : 'Czarne', n % 2 ? 'Nieparzyste' : 'Parzyste', n <= 18 ? '1–18' : '19–36'].join(' · ');
        caption.classList.remove('on');
        reveal.innerHTML = `<div class="w3-num ${col}"><b>${n}</b></div><div class="w3-lbl">${lbl}</div>`;
        reveal.className = 'w3-reveal on';
      },
      /** Koniec rundy: numer znika, kamera wraca do widoku całego koła. */
      hide() {
        boardView.classList.remove('closed');
        if (!on) return;
        on = false; landed = false;
        vw.classList.remove('banner');
        caption.classList.remove('on');
        reveal.className = 'w3-reveal'; reveal.innerHTML = '';
      },
      destroy() {
        alive = false; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
        if (gl3) {
          const gl = cv.getContext('webgl') || cv.getContext('experimental-webgl');
          if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
        }
      },
    };
  }

  /**
   * Koło Ruletki Live: three.js (js/roulette3d/), ładowane w tle. Zwraca parę { wheel, view } z tym samym API co
   * stare koło (wheel: setRest, prepare, spin(n, ms), destroy; view: show, reveal, hide, destroy).
   * Bez WebGL2 albo gdy moduł się nie załaduje – dotychczasowe koło (Wheel3D + wheel3d).
   */
  function liveWheel(root) {
    const oldPair = () => { const w = Wheel3D.createBall(); return { wheel: w, view: wheel3d(root, w) }; };
    if (typeof Roulette3D === 'undefined' || !Roulette3D.supported()) return oldPair();
    const vw = $('#lr-wheelview', root), boardView = $('#lr-boardview', root), scene = $('.w3-scene', root);
    const reveal = $('#w3-reveal', root), caption = $('#w3-caption', root);
    vw.classList.add('r3-three');
    let impl = null, old = null, dead = false, rest = null, on = false, ui3 = null;
    const ready = Roulette3D.mount(scene, {
      label: 'Koło ruletki na żywo', createWheel2D: G.createWheel, isClosed: () => dead,
    })
      .then((r) => {
        if (dead) { r?.dispose(); return null; }
        impl = r;
        if (rest !== null) r.setRest(rest);
        // znaczek wyniku i puls pola na osi czasu losowania (GSAP); wynik tylko, gdy widok koła jest „włączony”
        ui3 = Roulette3D.attachUi(r, { reveal, board: $('#board', root), show: () => on });
        return r;
      })
      .catch((e) => {
        impl?.dispose(); impl = null;
        console.warn('Ruletka 3D: zostaje dotychczasowe koło', e);
        $$('.r3d-canvas', scene).forEach((c) => c.remove());
        vw.classList.remove('r3-three');
        if (dead) return null;
        old = oldPair();
        if (rest !== null) old.wheel.setRest(rest);
        if (on) { on = false; old.view.show(); }
        return null;
      });
    const clearReveal = () => { reveal.className = 'w3-reveal'; reveal.innerHTML = ''; };
    const wheel = {
      setRest(n) {
        rest = n;
        if (impl) { if (impl.spinning) impl.settle(); impl.setRest(n); } else old?.wheel.setRest(n);
      },
      prepare(sec) { old?.wheel.prepare(sec); },        // three.js liczy rzut przy starcie (w czasie wyjścia kulki z kieszeni)
      /** Kulka ma wylądować za ms milisekund (koniec fazy kręcenia na serwerze). */
      async spin(n, ms) {
        const t0 = performance.now();
        const r = await ready;
        if (dead) return;
        const left = ms - (performance.now() - t0);
        if (!r) return old ? old.wheel.spin(n, left) : undefined;
        if (r.spinning) r.settle();                          // poprzedni rzut nie skończył się (karta była w tle)
        if (!on) r.begin();                                  // START bez zamknięcia zakładów na ekranie (np. wejście w trakcie)
        const spinMs = left - 500;                         // zapas przed ogłoszeniem wyniku
        if (spinMs < 2100) { r.cancel(); r.setRest(n); return; }
        try { await r.spin(n, spinMs); } catch (e) { console.warn('Ruletka 3D:', e); r.cancel(); r.setRest(n); }
      },
      destroy() { dead = true; impl?.dispose(); old?.wheel.destroy(); },
      get animated() { return !!impl; },
    };
    const view = {
      /** Zamknięcie zakładów: baner i podpis; kamera sama zbliża się do kulki, gdy ta schodzi z toru. */
      show() {
        if (old) return old.view.show();
        if (on) return;
        on = true;
        boardView.classList.add('closed');
        vw.classList.remove('banner'); void vw.offsetWidth; vw.classList.add('banner');
        if (impl && !impl.spinning) impl.begin(); else clearReveal();    // START: poprzedni wynik gaśnie (GSAP)
        caption.classList.add('on');
        Sound.play('whoosh');
      },
      reveal(n) {
        if (old) return old.view.reveal(n);
        if (!on) return;
        caption.classList.remove('on');
        if (ui3) { if (!ui3.shown(n)) ui3.showResult(n); return; }      // zwykle już pokazany na osi czasu w fazie „result”
        reveal.innerHTML = Roulette3D.revealHtml(n);
        reveal.className = 'w3-reveal on';
      },
      hide() {
        if (old) return old.view.hide();
        boardView.classList.remove('closed');
        if (!on) return;
        on = false;
        vw.classList.remove('banner');
        caption.classList.remove('on');
        if (ui3) ui3.clear(); else clearReveal();
      },
      destroy() { old?.view.destroy(); },
    };
    return { wheel, view };
  }

  const betKey = (b) => (b.type === 'straight' ? `straight:${b.value}`
    : G.INSIDE.has(b.type) ? `${b.type}:${[...b.numbers].sort((x, y) => x - y).join('-')}` : `${b.type}:${b.value ?? ''}`);
  const keyToBet = (k, cents) => {
    const [type, val] = k.split(':');
    if (G.INSIDE.has(type)) return { type, numbers: val.split('-').map(Number), amount: cents / 100 };
    return { type, value: val === '' ? null : +val, amount: cents / 100 };
  };

  route('live_roulette', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="live-status" id="lr-status"><div class="ls-text">Łączenie…</div><div class="ls-bar"><i id="lr-bar"></i></div></div>
          <div class="field" style="margin:0"><label>Wartość żetonu</label>
            <div class="chips" id="chips" role="group" aria-label="Wartość żetonu">${G.CHIPS.map((c) => `<button class="chip-btn" data-v="${c.v}" style="--chip-c:${c.c}" aria-label="Żeton ${fmt(c.v)} ŻK">${G.shortAmt(c.v)}</button>`).join('')}</div>
          </div>
          <div class="stat-pill"><span class="muted">Moje zakłady w rundzie</span><span id="lr-mine">${amt(0)}</span></div>
          <div class="lr-actions">
            <button class="btn btn-sm" id="lr-undo" data-dock-action="undo" title="Cofnij ostatnie dołożenie żetonów" hidden>Cofnij</button>
            <button class="btn btn-sm" id="lr-double" aria-label="2× moje zakłady" title="Podwój moje zakłady">2×</button>
            <button class="btn btn-sm" id="lr-clear">Wycofaj moje</button>
          </div>
          <div id="lr-presets"></div>
          <div class="live-results"><div class="label" id="lr-res-title">Wyniki</div><div id="lr-results"></div></div>
          <p class="dim" style="font-size:13px;margin:0">Wszyscy gracze obstawiają ten sam spin. Runda trwa 35 s: 22 s na zakłady, potem kręcenie i wyniki. Twoje żetony mają złotą obwódkę, żetony innych są szare.</p>
        </div>
        <div class="game-stage" id="lr-stage">
          <div class="recent-results"></div>
          <div class="lr-top">
            ${liveBadge}
            <div class="lr-last"><span class="label">Ostatnie numery</span><div class="last-nums" id="r-last"><span class="muted">Brak</span></div></div>
            <div class="muted lr-players" id="lr-players"></div>
          </div>
          <div class="lr-wheelview" id="lr-wheelview" aria-hidden="true">
            <div class="w3-scene"><canvas id="w3-cv"></canvas></div>
            <div class="lr-banner" id="lr-banner">Zakłady zamknięte</div>
            <div class="w3-caption" id="w3-caption">Kręcimy…</div>
            <div class="w3-reveal" id="w3-reveal"></div>
          </div>
          <div class="lr-views" id="lr-views">
            <div class="lr-boardview" id="lr-boardview">
              <div class="board-scroll"><div class="board" id="board">${G.boardHtml()}</div></div>
              <div class="lr-mobbar" id="lr-mobbar">
                <div class="lr-mtop"><span class="lr-mstatus" id="lr-mstatus"></span><span class="lr-mmine" id="lr-mmine"></span></div>
                <div class="ls-bar"><i id="lr-mbar"></i></div>
                <div class="lr-mchips">${G.CHIPS.map((c) => `<button class="chip-btn" data-v="${c.v}" style="--chip-c:${c.c}">${G.shortAmt(c.v)}</button>`).join('')}</div>
              </div>
              ${G.boardHint}
              <div class="chip-legend"><span><i class="lg mine"></i>Twoje żetony</span><span><i class="lg other"></i>Żetony innych graczy</span></div>
            </div>
          </div>
        </div>
      </div>
      ${G.gameFooter('Ruletka na żywo', 'live_roulette', ' (łącznie w rundzie)')}`;

    const { wheel, view: view3d } = liveWheel(view);   // koło three.js (albo dotychczasowe, gdy się nie da)
    let alive = true, CROWD = null, crowdRound = null;
    onLeave(() => { alive = false; wheel.destroy(); view3d.destroy(); CROWD?.dispose(); CROWD = null; });
    // wspólna reakcja stołu na wynik (ten sam spis wyników u wszystkich graczy) – pasek u dołu widoku koła
    if (typeof FX !== 'undefined' && FX.level() !== 'off') {
      FX.game('crowd').then((m) => { if (m && alive) { CROWD = m.createCrowd({ host: $('#lr-wheelview', view) }); $('#lr-stage').fxCrowd = CROWD; } }).catch(() => {});
    }
    const board = $('#board'), stage = $('#lr-stage');
    let restSet = false;
    let st = null, preparedRound = null, spunRound = null, poppedRound = null, backRound = null, histKey = '';
    const pending = [];                   // ruchy jeszcze niewysłane, każdy ma własny zestaw pól
    const undoBtn = $('#lr-undo');
    let inFlight = [];                    // wysłane, czekają na potwierdzenie
    const chipStack = new Map();          // pole → kolejne żetony położone w tej rundzie (do zdejmowania prawym przyciskiem)
    let sendTimer = 0, sending = null, removing = false;

    let chip = G.stake.chip('live_roulette');     // wspólna ostatnia stawka
    const drawChipBtns = () => $$('.chip-btn[data-v]', view).forEach((b) => {
      const active = +b.dataset.v === chip;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', active);
    });
    $$('.chip-btn[data-v]', view).forEach((b) => (b.onclick = () => { chip = +b.dataset.v; G.stake.set(chip / 100); drawChipBtns(); }));
    drawChipBtns();

    const mineConfirmed = () => (st?.bets || []).filter((b) => b.mine).reduce((a, b) => a + b.amount, 0);
    const unconfirmed = () => inFlight.concat(pending.flatMap((move) => move.chips));
    const pendingSum = () => unconfirmed().reduce((a, [, v]) => a + v, 0);
    const bettingLeft = () => (st && st.phase === 'betting' ? st.roundStart + st.betMs - srvNow() : 0);

    function drawBoard() {
      const agg = new Map();               // klucz → { mine, others, names[] }
      for (const b of st?.bets || []) {
        const k = betKey(b);
        const a = agg.get(k) || { mine: 0, others: 0, names: [] };
        if (b.mine) a.mine += b.amount; else { a.others += b.amount; a.names.push(`${b.username}: ${fmt(b.amount)}`); }
        agg.set(k, a);
      }
      for (const [k, v] of unconfirmed()) {
        const a = agg.get(k) || { mine: 0, others: 0, names: [] };
        a.pend = (a.pend || 0) + v;
        agg.set(k, a);
      }
      $$('[data-k]', board).forEach((el) => {
        const a = agg.get(el.dataset.k);
        G.labelBet(el, a?.mine, a?.pend, a?.others);
        let html = '';
        if (a) {
          if (a.others) html += `<span class="chip-on other ${a.mine || a.pend ? 'under' : ''}" title="${esc(a.names.join('\n'))}">${G.shortAmt(a.others)}</span>`;
          const mine = a.mine + (a.pend || 0);
          if (mine) html += `<span class="chip-on mine ${a.mine ? '' : 'pending'}" style="--chip-c:${G.chipColor(mine)}">${G.shortAmt(mine)}</span>`;
        }
        // Przerysowujemy żetony tylko wtedy, gdy na polu coś się zmieniło – inaczej migałyby co sekundę.
        if ((el.dataset.chips || '') === html) return;
        const fresh = !el.dataset.chips;
        el.dataset.chips = html;
        $$('.chip-on', el).forEach((c) => c.remove());
        if (!html) return;
        el.insertAdjacentHTML('beforeend', html);
        // animacja „wskoczenia” tylko dla nowego żetonu, nie przy zmianie kwoty czy podglądzie
        if (!fresh) $$('.chip-on', el).forEach((c) => c.classList.add('still'));
      });
      const m = mineConfirmed() + pendingSum();
      $('#lr-mine').innerHTML = amt(m);
      // Starsza wersja serwera nie zna cofania. Nie rozbijamy ruchu na osobne zwroty.
      undoBtn.hidden = !st || !('lastMove' in st);
      undoBtn.disabled = link.paused || removing || st?.phase !== 'betting' ||
        !(pending.length || inFlight.length || st?.lastMove);
      $('#lr-double').dataset.cost = 'Suma: ' + fmt(m) + ' ŻK';
      $('#lr-mmine').innerHTML = m ? `Moje: ${amt(m)}` : '';
    }

    function drawStatus() {
      if (!st || link.paused) return;
      const now = srvNow();
      let text, pct;
      if (st.phase === 'betting') {
        const left = bettingLeft();
        text = `<b>Obstawiaj!</b> Zakłady zamkną się za <b>${secs(left)} s</b>`;
        pct = Math.max(0, Math.min(100, (left / st.betMs) * 100));
      } else if (st.phase === 'spinning') {
        text = '<b>Kręcimy…</b> zakłady zamknięte';
        pct = Math.max(0, Math.min(100, ((st.roundStart + st.betMs + st.spinMs - now) / st.spinMs) * 100));
      } else {
        const left = st.roundStart + st.cycleMs - now;
        text = `Wypadło <b>${st.number}</b> · następna runda za <b>${secs(left)} s</b>`;
        pct = Math.max(0, Math.min(100, (left / (st.cycleMs - st.betMs - st.spinMs)) * 100));
      }
      $('#lr-status .ls-text').innerHTML = text;
      $('#lr-bar').style.width = pct + '%';
      $('#lr-status').className = `live-status ${st.phase}`;
      // krótka wersja na pasek pod planszą (telefon)
      $('#lr-mstatus').innerHTML = st.phase === 'betting' ? `<b>Obstawiaj</b> · ${secs(bettingLeft())} s`
        : st.phase === 'spinning' ? '<b>Kręcimy…</b>' : `Wypadło <b>${st.number}</b> · nowa runda za ${secs(st.roundStart + st.cycleMs - now)} s`;
      $('#lr-mbar').style.width = pct + '%';
      $('#lr-mobbar').className = `lr-mobbar ${st.phase}`;
    }
    const statusTimer = setInterval(drawStatus, 200);
    onLeave(() => clearInterval(statusTimer));

    function drawResults() {
      let res = st.phase === 'results' && st.results ? st.results : st.lastResults;
      if (res && res.number == null) res = null;          // runda bez wylosowanego numeru (nikt nie grał) – bez „wypadło null”
      $('#lr-res-title').innerHTML = res ? (res === st.results ? `Wyniki rundy · wypadło ${App.numChip(res.number)}` : `Poprzednia runda · wypadło ${App.numChip(res.number)}`) : 'Wyniki';
      $('#lr-results').innerHTML = res ? resultsList(res.players) : '<div class="empty" style="padding:14px">Wyniki pojawią się po pierwszej rundzie.</div>';
      const key = (st.history || []).join(',');
      if (key !== histKey) {
        const fresh = histKey !== '';
        histKey = key;
        const box = $('#r-last'), gs = fresh && wheel.animated && Roulette3D.ready;
        // GSAP: nowe kółko wsuwa się z lewej, reszta przesuwa się o jedno miejsce (położenia sprzed zmiany → indeks + 1)
        const before = gs ? [undefined, ...[...box.children].map((e) => e.getBoundingClientRect().left)] : [];
        box.innerHTML = st.history.length ? st.history.map(App.numChip).join('') : '<span class="muted">Brak</span>';
        if (gs) Roulette3D.slideHistory([...box.children], before, box.firstElementChild);
        else if (fresh) box.firstElementChild?.classList.add('lr-new');
      }
      $('#lr-players').textContent = st.players ? `Graczy w tej rundzie: ${st.players}` : 'W tej rundzie nikt jeszcze nie obstawił.';
    }

    /** Plansza po wyniku: wygrywające pola świecą, żetony na nich podskakują, przegrane żetony znikają. */
    function markBoard(n) {
      $$('.win, .lose', board).forEach((c) => c.classList.remove('win', 'lose'));
      $$('.rc', board).forEach((c) => { if (G.covers(c.dataset.k, n)) c.classList.add('win'); });
      $$('[data-k]', board).forEach((el) => {
        if (!$('.chip-on', el)) return;
        el.classList.add(G.covers(el.dataset.k, n) ? 'win' : 'lose');
      });
    }
    function popResult() {
      if (!st || !st.results || poppedRound === st.roundId || backRound !== st.roundId || st.phase === 'betting') return;
      poppedRound = st.roundId;
      const me = st.results.players.find((p) => p.mine);
      if (!me) return;
      const mine = (st.bets || []).filter((b) => b.mine);
      const wins = G.rouletteBreakdown ? G.rouletteBreakdown(st.number, mine).filter((x) => x.won) : [];
      G.resultPop(stage, {
        mult: me.payout / me.bet, payout: me.payout, bet: me.bet, kind: me.payout > me.bet ? 'win' : me.payout > 0 ? 'push' : 'lose',
        note: wins.length && mine.length > 1 ? `łącznie za ${fmt(me.bet)} ŻK` : '',
        lines: wins.slice(0, 4).map(G.bdRow),
      });
    }
    /** Powrót z koła na planszę – i dopiero wtedy wynik gracza. */
    function backToBoard(roundId) {
      if (!alive || backRound === roundId) return;
      backRound = roundId;
      view3d.hide();
      if (st && st.roundId === roundId && st.number !== null) markBoard(st.number);
      setTimeout(() => { if (alive) popResult(); }, 650);
    }
    /** Wyniki tej rundy – albo już poprzedniej (lastResults), gdy karta nie nadążyła i serwer zaczął nową rundę. */
    function crowdReact(roundId) {
      if (!CROWD || crowdRound === roundId || !st) return;
      const res = st.roundId === roundId ? st.results : st.roundId === roundId + 1 ? st.lastResults : null;
      if (!res || res.number == null) return;
      crowdRound = roundId;
      CROWD.react({ number: res.number, players: res.players });
    }
    let ballDown = null;                 // runda, w której kulka już leży w kieszeni
    function landed(roundId, show = true) {
      if (!alive || !st) return;
      ballDown = roundId;
      if (!link.paused) crowdReact(roundId);
      if (st.roundId !== roundId) return;
      G.pushRecent(stage, String(st.number), false, 'n-' + App.colorOf(st.number), wheel.animated);
      if (!show) { backToBoard(roundId); return; }
      view3d.reveal(st.number);
      setTimeout(() => { if (alive && st && st.roundId === roundId) backToBoard(roundId); }, 2600);
    }

    let setFair = null;
    function apply(r, resumed) {
      const prevRound = st?.roundId;
      if (resumed && prevRound !== r.roundId) { crowdRound = prevRound; ballDown = null; }
      if (prevRound !== r.roundId || r.phase !== 'betting') { clearTimeout(sendTimer); sendTimer = 0; pending.length = 0; }
      // Inna karta mogła zmienić stół. Kolejności jej żetonów nie znamy.
      if (!sending && !removing && r.lastMove !== st?.lastMove) chipStack.clear();
      inFlight = []; // podczas wysyłania odczyty są wstrzymane, odpowiedź zawiera już te zakłady
      st = r;
      (setFair ||= liveExtras(view, 'live_roulette'))(r.fair);
      syncUser(r.user);
      if (prevRound !== undefined && prevRound !== st.roundId) { $$('.win, .lose', board).forEach((c) => c.classList.remove('win', 'lose')); chipStack.clear(); view3d.hide(); }
      drawBoard(); drawStatus(); drawResults();
      // pierwsze wejście: kulka leży w kieszeni ostatniego wylosowanego numeru
      if (!restSet) { restSet = true; if (st.history?.length) wheel.setRest(Number(st.history[0])); }
      // w czasie zakładów fizyka kulki liczy w tle rzuty pasujące do długości kręcenia
      if (st.phase === 'betting' && preparedRound !== st.roundId) { preparedRound = st.roundId; wheel.prepare((st.spinMs - 300) / 1000); }
      // zamknięcie zakładów: kamera najeżdża na koło 3D, plansza przygasa; kulka ląduje na koniec fazy kręcenia
      if (st.phase !== 'betting' && st.number !== null && spunRound !== st.roundId) {
        spunRound = st.roundId;
        const rid = st.roundId;
        const remaining = st.roundStart + st.betMs + st.spinMs - 300 - srvNow();
        if (remaining > 2500) {
          view3d.show(remaining);
          wheel.spin(st.number, remaining).then(() => landed(rid));
        } else { wheel.setRest(st.number); landed(rid, false); }
      }
      if (ballDown !== null && crowdRound !== ballDown) crowdReact(ballDown);
      popResult();
    }

    const link = liveConnection(view, '/live/roulette', apply, {
      lock(paused) {
        board.inert = $('#lr-presets').inert = paused;
        $('#lr-clear').disabled = $('#lr-double').disabled = paused;
        if (paused) {
          clearTimeout(sendTimer);
          sendTimer = 0;
          pending.length = 0;
          inFlight = [];
          drawBoard();
        }
      },
    });
    const { now: srvNow, load } = link;
    link.poll(1000, () => sending || removing);
    onLeave(() => { clearTimeout(sendTimer); pending.length = 0; });
    G.wireBoard(board, place, (k, whole) => withdraw(whole ? 'field' : 'chip', k));

    function myBets() {
      const mine = new Map();
      for (const b of st?.bets || []) {
        if (b.mine) mine.set(betKey(b), (mine.get(betKey(b)) || 0) + b.amount);
      }
      for (const [k, v] of unconfirmed()) mine.set(k, (mine.get(k) || 0) + v);
      return mine;
    }

    // Jedno wysłanie to jeden ruch. „2×” nigdy nie łączy się z żetonami, które
    // były na stole wcześniej, nawet gdy gracz podwoi stawkę przed ich wysłaniem.
    async function flush() {
      clearTimeout(sendTimer);
      sendTimer = 0;
      if (!alive || link.paused || !pending.length || sending || removing) return;
      if (bettingLeft() < 300) {
        pending.length = 0;
        drawBoard();
        return toast('Zakłady zamknięte – poczekaj na następną rundę', 'err');
      }
      const { chips, message } = pending.shift();
      // Jeżeli minimum stołu przewyższa żeton, pierwsze drobne wpłaty
      // muszą razem spełnić limit, tak jak przed dodaniem cofania.
      const min = Math.round(G.limitsFor('live_roulette').minBet * 100);
      let total = mineConfirmed() + chips.reduce((sum, [, v]) => sum + v, 0);
      while (total < min && pending.length) {
        const next = pending.shift();
        chips.push(...next.chips);
        total += next.chips.reduce((sum, [, v]) => sum + v, 0);
      }
      inFlight = chips;
      const round = st.roundId;
      const bets = chips.map(([k, v]) => keyToBet(k, v));
      bets[0].roundId = round;
      try {
        sending = load('/live/roulette/bet', { bets });
        await sending;
        if (!alive || st.roundId !== round) return;
        for (const [k, v] of chips) {
          if (!chipStack.has(k)) chipStack.set(k, []);
          chipStack.get(k).push(v);
        }
        if (message) toast(message, 'ok');
      } catch (e) {
        // Kolejne ruchy (zwłaszcza „2×”) mogły zależeć od odrzuconej stawki.
        inFlight = [];
        const skipped = pending.length;
        pending.length = 0;
        if (alive) {
          toast(e.message + (skipped ? ' Nie wysłano kolejnych zakładów.' : ''), 'err');
          drawBoard();
        }
      } finally {
        sending = null;
        if (pending.length) flush();
      }
    }

    function room() {
      const { maxBet } = G.limitsFor('live_roulette');
      const byLimit = Math.round(maxBet * 100) - mineConfirmed();
      const available = (state.user?.balance ?? 0) + (state.user?.tokens?.live_roulette ?? 0);
      return Math.min(byLimit, available) - pendingSum();
    }

    function place(k) {
      if (!st || link.paused || !requireLogin()) return;
      if (removing) return toast('Poczekaj na potwierdzenie wycofania', 'err');
      if (st.phase !== 'betting' || bettingLeft() < 800) return toast('Zakłady zamknięte – poczekaj na następną rundę', 'err');
      const r = room();
      if (r <= 0) return toast('Nie masz więcej żetonów albo osiągnięto limit stawki w rundzie', 'err');
      pending.push({ chips: [[k, Math.min(chip, r)]] });
      Sound.play('chip');
      drawBoard();
      clearTimeout(sendTimer);
      sendTimer = setTimeout(flush, 350);
    }

    // Najpierw anulujemy odpowiednie żetony lokalne, potem czekamy na wysłany
    // ruch. Saldo i potwierdzony stół zmienia wyłącznie odpowiedź serwera.
    async function withdraw(kind, k) {
      if (link.paused || !st || !requireLogin()) return;
      if (removing) return toast('Poczekaj na potwierdzenie wycofania', 'err');
      if (st.phase !== 'betting' || bettingLeft() <= 0) {
        return toast('Zakłady zamknięte – nie można zdjąć żetonu', 'err');
      }
      if (kind === 'undo' && pending.length) {
        pending.pop();
        drawBoard();
        Sound.play('chip');
        return;
      }
      if (kind === 'all') pending.length = 0;
      if (kind === 'field' || kind === 'chip') {
        for (let i = pending.length - 1; i >= 0; i--) {
          const move = pending[i], index = move.chips.findIndex(([key]) => key === k);
          if (index < 0) continue;
          move.chips.splice(index, 1);
          move.message = null;
          if (!move.chips.length) pending.splice(i, 1);
          if (kind === 'chip') { drawBoard(); Sound.play('chip'); return; }
        }
      }
      const round = st.roundId;
      removing = true;
      drawBoard();
      try {
        if (sending) {
          try { await sending; }
          catch { return; } // nie cofaj wcześniejszego ruchu po odmowie przyjęcia tego ostatniego
          if (!alive || link.paused || st.roundId !== round) return;
          if (bettingLeft() <= 0) return toast('Zakłady są już zamknięte – nie można ich wycofać', 'err');
        }
        if (kind === 'undo') {
          if (!st.lastMove) return;
          const before = myBets();
          await load('/live/roulette/remove', { bet: { undoMove: st.lastMove, roundId: round } });
          if (!alive || st.roundId !== round) return;
          const after = myBets();
          for (const [key, amount] of before) {
            if (amount > (after.get(key) || 0)) chipStack.get(key)?.pop();
          }
          Sound.play('chip');
          return;
        }
        if (kind === 'all') {
          if (!mineConfirmed()) return;
          await load('/live/roulette/clear', {});
          chipStack.clear();
          if (alive) toast('Wycofano Twoje zakłady', 'ok');
          return;
        }
        const mineOn = st.bets.filter((b) => b.mine && betKey(b) === k).reduce((s, b) => s + b.amount, 0);
        if (!mineOn) return;
        const stack = chipStack.get(k);
        const a = kind === 'field' ? mineOn : Math.min(stack?.length ? stack[stack.length - 1] : chip, mineOn);
        await load('/live/roulette/remove', { bet: { ...keyToBet(k, a), roundId: round } });
        if (a === mineOn) chipStack.delete(k); else stack?.pop();
        if (alive) Sound.play('chip');
      } catch (err) {
        if (alive) toast(err.message, 'err');
      } finally {
        removing = false;
        if (alive) {
          drawBoard();
          if (pending.length && !sendTimer) flush();
        }
      }
    }

    undoBtn.onclick = () => withdraw('undo');
    $('#lr-clear').onclick = () => withdraw('all');
    G.presetPanel($('#lr-presets'), {
      chip: () => chip,
      getBets: myBets,
      apply(map, name) {
        if (link.paused || !requireLogin() || !st) return;
        if (removing) return toast('Poczekaj na potwierdzenie wycofania', 'err');
        if (st.phase !== 'betting' || bettingLeft() < 800) return toast('Zakłady zamknięte – poczekaj na następną rundę', 'err');
        const sum = [...map.values()].reduce((a, v) => a + v, 0);
        if (sum > room()) return toast('Ten preset przekroczyłby Twoje saldo albo limit stawki w rundzie', 'err');
        pending.push({ chips: [...map], message: `Postawiono: ${name} (${fmt(sum)} ŻK)` });
        Sound.play('chip');
        drawBoard();
        flush();
      },
    });
    $('#lr-double').onclick = () => {
      if (link.paused || !requireLogin() || !st) return;
      if (removing) return toast('Poczekaj na potwierdzenie wycofania', 'err');
      if (st.phase !== 'betting' || bettingLeft() < 800) return toast('Zakłady zamknięte – poczekaj na następną rundę', 'err');
      const mine = myBets();
      const total = [...mine.values()].reduce((a, b) => a + b, 0);
      if (!total) return toast('Najpierw postaw żetony na stole', 'err');
      if (total < Math.round(G.limitsFor('live_roulette').minBet * 100)) return toast('Najpierw postaw minimalną stawkę w rundzie', 'err');
      if (total > room()) return toast('Podwojenie przekroczyłoby Twoje saldo albo limit stawki', 'err');
      pending.push({ chips: [...mine] });
      drawBoard();
      flush();
    };
  });
})();
