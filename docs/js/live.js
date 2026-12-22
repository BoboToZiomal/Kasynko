/* Diabełskie Kasyno – gry wieloosobowe: ruletka na żywo, crash, giełda i blackjack przy stole.
   Rundy prowadzi baza według własnego zegara; strona co chwilę pobiera stan stołu. */
'use strict';

// Osobny zegar i jedna pętla odczytu na ekran. Wznowienie nigdy nie powtarza ruchu gracza.
function liveConnection(view, statePath, apply, options = {}) {
  const note = document.createElement('div');
  note.className = 'live-connection';
  note.setAttribute('role', 'alert');
  note.textContent = 'Brak połączenia. Czekamy na aktualne dane z gry.';
  note.hidden = true;
  (document.querySelector('.topbar') || view).append(note);

  let offset = null, frozen = null, stopped = false;
  let reads = 0;
  let issued = 0, accepted = 0, generation = 0, timer = 0, cycle = 0;
  const now = () => frozen ?? (Date.now() + (offset || 0));
  function pause() {
    if (stopped) return;
    generation++; // odpowiedź sprzed przerwy nie może wznowić gry
    if (frozen !== null) return;
    frozen = now();
    note.hidden = false;
    options.lock?.(true);
  }

  async function load(path, body) {
    const read = path === statePath;
    if (stopped || (!read && frozen !== null)) throw new Error('Brak połączenia z grą.');
    const id = ++issued, start = Date.now(), gen = generation;
    // App.api ponawia nieudane odczyty. Ograniczamy też czas wskazań z ostatniej rundy,
    // gdy sieć milczy bez błędu i przeglądarka nie zgłosiła zdarzenia offline.
    const current = () => !stopped && gen === generation && id > accepted && (!read || id === issued);
    if (read) reads++;
    // Po zmianie wykresu w trakcie przerwy wolny odczyt nie może zatrzymać pętli.
    // Dopuszczamy tylko jeden równoległy odczyt, nigdy ponowienie zlecenia.
    const recover = read && frozen !== null && reads === 1 && options.recoverAfter;
    const guard = setTimeout(() => {
      if (!current()) return;
      if (recover && reads === 1 && navigator.onLine) {
        schedule(0);
        return;
      }
      // Jeden dodatkowy odczyt na początku przerwy. Nie czekaj na długi timeout
      // poprzedniego, ale też nie dokładaj kolejnych zapytań, gdy sieć milczy.
      const first = frozen === null;
      pause();
      if (first && read) schedule(1000);
    }, recover || 5000);
    let r, params;
    try {
      params = options.params ? options.params(body, read) : body;
      r = await App.api(path, params);
      if (!Number.isFinite(r?.now)) throw new Error('Brak aktualnych danych z gry.');
    } catch (e) {
      if (current() && read) pause();
      throw e;
    } finally {
      clearTimeout(guard);
      if (read) reads--;
    }

    if (!current()) {
      if (!read && gen !== generation) throw new Error('Połączenie przerwane. Sprawdź wynik przed kolejnym ruchem.');
      return r;
    }
    if (read && options.outdated?.(params)) {
      schedule(100);
      return r;
    }
    accepted = id;
    const resumed = frozen !== null;
    const off = r.now - Math.round((start + Date.now()) / 2);
    offset = options.smooth && !resumed && offset !== null && Math.abs(off - offset) <= 2000
      ? Math.round(offset * 0.8 + off * 0.2) : off;
    frozen = null;
    if (resumed) options.lock?.(false);
    apply(r, resumed);
    note.hidden = true;
    return r;
  }

  let interval, busy;
  function schedule(ms) {
    clearTimeout(timer);
    cycle++;
    if (!stopped) timer = setTimeout(refresh, ms);
  }
  async function refresh() {
    clearTimeout(timer);
    if (stopped) return;
    const n = ++cycle;
    if (!document.hidden && !busy() && (!options.recoverAfter || reads < 2)) {
      try { await load(statePath); } catch { /* kolejna próba tylko dla odczytu */ }
    }
    if (!stopped && n === cycle) timer = setTimeout(refresh, typeof interval === 'function' ? interval() : interval);
  }
  function poll(ms, isBusy) {
    interval = ms;
    busy = isBusy;
    window.addEventListener('offline', pause);
    window.addEventListener('online', refresh);
    if (!navigator.onLine) pause();
    refresh();
  }
  App.onLeave(() => {
    stopped = true;
    clearTimeout(timer);
    window.removeEventListener('offline', pause);
    window.removeEventListener('online', refresh);
    note.remove();
  });
  return { now, load, poll, refresh, schedule, get reading() { return reads > 0; }, get paused() { return frozen !== null; } };
}

(() => {
  const { I, api, toast, coin, fmt, amt, esc, nk, $, $$, route, onLeave, setUser, requireLogin, state } = App;
  const G = Games;
  const fmtX = (m) => Number(m).toFixed(2).replace('.', ',') + '×';

  /** Odświeża saldo w nagłówku tylko, gdy się zmieniło. */
  function syncUser(u) {
    if (u && state.user && (u.balance !== state.user.balance || u.wagered !== state.user.wagered || u.approved !== state.user.approved
      || JSON.stringify(u.tokens || {}) !== JSON.stringify(state.user.tokens || {}))) setUser(u);
  }
  const secs = (ms) => Math.max(0, Math.ceil(ms / 1000));
  const liveBadge = '<span class="live-badge"><i></i>NA ŻYWO</span>';

  function resultsList(players, opts = {}) {
    if (!players || !players.length) return `<div class="empty" style="padding:14px">${opts.empty || 'Nikt nie grał w tej rundzie.'}</div>`;
    return `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th class="num">Stawka</th>${opts.mult ? '<th class="num">Wypłata</th>' : ''}<th class="num">Wygrana</th></tr></thead><tbody>
      ${players.map((p) => `<tr class="${p.mine ? 'me' : ''}"><td><b>${nk(p.username)}</b>${p.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
        <td class="num">${fmt(p.bet)}</td>
        ${opts.mult ? `<td class="num">${p.status === 'cashed' ? fmtX(p.cashout) : p.status === 'lost' ? `<span class="neg">${opts.lost || 'wybuch'}</span>` : '<span class="dim">w grze…</span>'}</td>` : ''}
        <td class="num ${p.payout > 0 ? 'pos' : 'dim'}">${p.payout > 0 ? '+' + fmt(p.payout) : '–'}</td></tr>`).join('')}
      </tbody></table>`;
  }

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

  /** Czat stołu i hash rundy w panelu bocznym gry na żywo. Zwraca funkcję aktualizującą hash. */
  function liveExtras(view, room) {
    const side = $('.game-side', view);
    const fairEl = document.createElement('div');
    fairEl.className = 'fair-mini';
    side.appendChild(fairEl);
    const host = document.createElement('div');
    side.appendChild(host);
    if (typeof Social !== 'undefined') onLeave(Social.chat(host, room));
    let last = '';
    return (f) => {
      const key = JSON.stringify(f || null);
      if (!f || key === last) return;
      last = key;
      const p = f.prev;
      const link = p && p.seed ? `#/fair?${new URLSearchParams({ game: room, seed: p.seed, client: room, nonce: p.round, hash: p.hash })}` : '';
      fairEl.innerHTML = `${I.shield}<div>${f.hash ? `Hash rundy ${f.round}: <code class="mono">${f.hash.slice(0, 18)}…</code>` : 'Hash rundy pojawi się przy pierwszym zakładzie'}
        ${link ? `<br><span class="dim">Poprzednia runda: ziarno ujawnione –</span> <a href="${link}">sprawdź</a>` : ''}</div>`;
    };
  }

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

  // ═════════════════════════ CRASH (na żywo) ═════════════════════════
  const crashMult = (ms) => Math.floor(100 * Math.exp(0.00006 * Math.max(0, ms))) / 100;
  const crashTime = (m) => Math.log(m) / 0.00006;
  function niceStep(x) {
    const p = Math.pow(10, Math.floor(Math.log10(x)));
    const n = x / p;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
  }

  route('crash', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          ${G.betField('cr-bet', 'crash')}
          <div class="field" style="margin:0"><label for="cr-auto">Auto-wypłata <span class="dim">puste = wyłączona</span></label>
            <div class="input-wrap"><input class="input" id="cr-auto" type="number" inputmode="decimal" min="1.01" max="1000" step="0.01" placeholder="np. 2,00" value="${esc(G.store.get('crash.auto', ''))}"><span class="suffix muted" style="font-weight:700">×</span></div></div>
          <button class="btn btn-green btn-lg btn-block" id="cr-btn">${I.rocket}Graj</button>
          <div class="profit-line"><span>Wygrana przy auto-wypłacie</span><span id="cr-profit">–</span></div>
          <p class="dim" style="font-size:13px;margin:0">Rundy idą bez przerwy i wszyscy grają tę samą rundę: 7 s na zakłady, potem mnożnik rośnie aż do wybuchu. Kliknij „Wypłać”, zanim wybuchnie. W trakcie lotu możesz postawić zakład na następną rundę. Przewaga kasyna: 1%.</p>
        </div>
        <div class="game-stage" id="cr-stage">
          <div class="recent-results" id="cr-recent"></div>
          <div class="crash-stage">
            <canvas id="cr-canvas"></canvas>
            <div class="cr-center"><div class="cr-mult" id="cr-mult">1,00×</div><div class="cr-sub" id="cr-sub">Łączenie…</div></div>
            <div class="cr-live">${liveBadge}</div>
          </div>
          <div class="live-results crash-players"><div class="label" id="cr-pl-title">Gracze w tej rundzie</div><div id="cr-players"></div></div>
        </div>
      </div>
      ${G.gameFooter('Crash', 'crash')}`;

    const getBet = G.wireBet(view, 'cr-bet', 'crash');
    const autoIn = $('#cr-auto'), btn = $('#cr-btn'), multEl = $('#cr-mult'), subEl = $('#cr-sub');
    const canvas = $('#cr-canvas'), ctx = canvas.getContext('2d'), stage = $('#cr-stage'), crStage = $('.crash-stage', view);
    let st = null, busy = false, raf = 0, histKey = '', lastRound = null, myPrev = null, alive = true;
    // oprawa 3D (diabeł na trójzębie, smuga ognia, wybuch) – tylko przy włączonych efektach i z WebGL;
    // bez niej wykres rysuje dawnego diabełka
    let GL = null;
    const fxLevel = () => (typeof FX !== 'undefined' ? FX.level() : 'off');
    if (fxLevel() !== 'off') FX.game('crash').then((m) => { if (m && alive) { GL = m.createCrash({ stage: crStage }); crStage.fxCrash = GL; } }).catch(() => {});
    onLeave(() => { alive = false; GL?.dispose(); GL = null; });
    const gl = () => GL && GL.ok();
    let heatCls = '';
    /** Rozgrzanie sceny wg mnożnika: poświata tła i kolor licznika (zmiana tylko na progach, bez pętli). */
    function setHeat(m, on) {
      const c = !on || fxLevel() === 'off' ? '' : m >= 100 ? 'h3' : m >= 10 ? 'h2' : m >= 2 ? 'h1' : '';
      if (c === heatCls) return;
      if (heatCls) crStage.classList.remove(heatCls);
      if (c) crStage.classList.add(c);
      heatCls = c;
    }

    const autoVal = () => {
      const v = parseFloat(String(autoIn.value).replace(',', '.'));
      return v >= 1.01 ? Math.min(1000, Math.round(v * 100) / 100) : null;
    };
    const updProfit = () => { const a = autoVal(); $('#cr-profit').innerHTML = a ? amt(Math.floor(getBet() * a)) : '–'; };
    autoIn.oninput = () => { G.store.set('crash.auto', autoIn.value); updProfit(); };
    $('#cr-bet').addEventListener('input', updProfit);
    updProfit();

    const phase = () => {
      if (!st) return 'loading';
      if (st.round.phase === 'crashed') return 'crashed';
      return srvNow() < st.round.flyStart ? 'betting' : 'flying';
    };
    const me = () => st?.players.find((p) => p.mine);

    const head = { x: 0, y: 0, ang: 0 };
    function draw(ms, m, exploded, cashedAt) {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const padL = 56, padR = 24, padT = 24, padB = 34;
      // przy oprawie 3D więcej miejsca przed czubkiem – diabeł na trójzębie leci przed wykresem
      const g3 = gl();
      const xMax = Math.max(8000, ms * (g3 ? 1.4 : 1.15));
      const yMax = Math.max(2, g3 ? 1 + (m - 1) * 1.5 : m * 1.25, (cashedAt ?? 1) * 1.1);
      const X = (t) => padL + (t / xMax) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - 1) / (yMax - 1)) * (h - padT - padB);
      ctx.font = '600 12px Rubik, Arial, sans-serif';
      ctx.fillStyle = '#a08a91'; ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1;
      const ys = niceStep((yMax - 1) / 4);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = 1; v <= yMax + 1e-9; v += ys) { ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke(); ctx.fillText(fmtX(v), padL - 8, Y(v)); }
      const xs = niceStep(xMax / 1000 / 5) * 1000;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let t = 0; t <= xMax; t += xs) ctx.fillText(`${Math.round(t / 1000)}s`, X(t), h - padB + 10);
      head.x = X(0); head.y = Y(1); head.ang = 0;
      if (cashedAt) {
        ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(61,220,132,.7)';
        ctx.beginPath(); ctx.moveTo(padL, Y(cashedAt)); ctx.lineTo(w - padR, Y(cashedAt)); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#3ddc84'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`Twoja wypłata ${fmtX(cashedAt)}`, padL + 8, Y(cashedAt) - 4);
      }
      if (ms <= 0) return;
      const N = 80;
      ctx.beginPath();
      for (let i = 0; i <= N; i++) { const t = (ms * i) / N; const v = Math.exp(0.00006 * t); if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v)); }
      const hx = X(ms), hy = Y(Math.exp(0.00006 * ms));
      ctx.strokeStyle = exploded ? '#ed4163' : '#f6c544'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      if (g3) { ctx.shadowColor = exploded ? 'rgba(237,65,99,.8)' : 'rgba(255,170,40,.85)'; ctx.shadowBlur = 14; }
      ctx.stroke(); ctx.shadowBlur = 0;
      ctx.lineTo(hx, Y(1)); ctx.lineTo(X(0), Y(1)); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, exploded ? 'rgba(237,65,99,.35)' : 'rgba(246,197,68,.35)'); g.addColorStop(1, 'rgba(246,197,68,0)');
      ctx.fillStyle = g; ctx.fill();
      head.x = hx; head.y = hy;
      // kąt krzywej w czubku (y do góry): dv/dt = 0,00006·v
      const dx = (w - padL - padR) / xMax, dy = (0.00006 * Math.exp(0.00006 * ms)) * (h - padT - padB) / (yMax - 1);
      head.ang = Math.atan2(dy, dx);
      if (g3) return;
      ctx.font = '30px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(exploded ? '💥' : '😈', hx, hy);
    }

    let lastPh = null, lastCount = null;
    function frame() {
      raf = requestAnimationFrame(frame);
      if (!st || link.paused) return;
      const ph = phase();
      if (lastPh && ph !== lastPh) {
        if (ph === 'flying') Sound.play('launch');
        if (ph === 'crashed') Sound.play('bomb');
      }
      lastPh = ph;
      if (ph === 'betting') {
        const c = secs(st.round.flyStart - srvNow());
        if (c !== lastCount && c <= 3 && c > 0) Sound.play('countdown');
        lastCount = c;
      }
      const mine = me();
      const cashedAt = mine?.status === 'cashed' ? Number(mine.cashout) : null;
      if (ph === 'betting') {
        draw(0, 1, false, null);
        multEl.textContent = `${secs(st.round.flyStart - srvNow())} s`;
        multEl.className = 'cr-mult wait';
        subEl.innerHTML = 'Start rundy za chwilę – postaw zakład!';
        subEl.className = 'cr-sub';
      } else if (ph === 'flying') {
        const ms = srvNow() - st.round.flyStart;
        const m = crashMult(ms);
        draw(ms, m, false, cashedAt);
        multEl.textContent = fmtX(m);
        multEl.className = 'cr-mult';
        if (mine?.status === 'active') {
          subEl.innerHTML = `W grze: ${fmt(mine.bet)} ŻK → teraz ${fmt(Math.floor(mine.bet * m))} ŻK`;
          subEl.className = 'cr-sub';
          cashLabel(Math.floor(mine.bet * m));
        } else if (cashedAt) {
          subEl.innerHTML = `Wypłacono przy ${fmtX(cashedAt)} · <span class="pos">+${fmt(mine.payout)} ŻK</span>`;
          subEl.className = 'cr-sub ok';
        } else {
          subEl.textContent = st.queued ? 'Twój zakład czeka na następną rundę' : 'Runda trwa – możesz postawić na następną';
          subEl.className = 'cr-sub';
        }
      } else if (ph === 'crashed') {
        const cp = Number(st.round.crashPoint);
        draw(crashTime(cp), cp, true, cashedAt);
        multEl.textContent = fmtX(cp);
        multEl.className = 'cr-mult crashed';
        subEl.innerHTML = `Wybuch przy ${fmtX(cp)} · następna runda za ${secs((st.round.nextAt || 0) - srvNow())} s`;
        subEl.className = 'cr-sub bad';
      }
      const mNow = ph === 'flying' ? crashMult(srvNow() - st.round.flyStart) : ph === 'crashed' ? Number(st.round.crashPoint) : 1;
      setHeat(mNow, ph === 'flying');
      if (GL) GL.frame({ phase: ph, round: st.round.id, mult: mNow, x: head.x, y: head.y, ang: head.ang, count: st.round.flyStart - srvNow() });
    }
    raf = requestAnimationFrame(frame);
    onLeave(() => cancelAnimationFrame(raf));

    // Napis „Wypłać X” zmieniamy tylko gdy zmieni się kwota i bez podmiany elementów –
    // wcześniej przycisk był przebudowywany co klatkę i przeglądarka gubiła kliknięcia.
    let cashShown = null;
    function cashLabel(v) {
      let el = btn.querySelector('.cb-v');
      if (!el) { btn.innerHTML = 'Wypłać <b class="cb-v"></b>&nbsp;ŻK'; el = btn.querySelector('.cb-v'); cashShown = null; }
      if (v !== cashShown) { cashShown = v; el.textContent = fmt(v); }
    }
    function setBtn() {
      const ph = phase();
      const mine = me();
      btn.disabled = link.paused || busy;
      btn.classList.remove('btn-green', 'btn-orange', 'btn-red');
      if (ph === 'betting') {
        if (mine) { btn.innerHTML = 'Wycofaj zakład'; btn.classList.add('btn-red'); btn.dataset.act = 'cancel'; }
        else { btn.innerHTML = `${I.rocket}Graj w tej rundzie`; btn.classList.add('btn-green'); btn.dataset.act = 'bet'; }
      } else if (ph === 'flying' && mine?.status === 'active') {
        btn.classList.add('btn-orange'); btn.dataset.act = 'cashout';
        if (!btn.querySelector('.cb-v')) cashLabel(Math.floor(mine.bet * crashMult(srvNow() - st.round.flyStart)));
      } else if (st?.queued) {
        btn.innerHTML = 'Wycofaj zakład na następną rundę'; btn.classList.add('btn-red'); btn.dataset.act = 'cancel';
      } else {
        btn.innerHTML = `${I.rocket}Graj w następnej rundzie`; btn.classList.add('btn-green'); btn.dataset.act = 'bet';
      }
      autoIn.disabled = $('#cr-bet').disabled = !!mine && ph !== 'crashed' && mine.status === 'active';
    }

    let setFair = null, prevStatus = new Map();
    function apply(r, resumed) {
      if (resumed) { lastPh = null; prevStatus.clear(); }
      st = r;
      (setFair ||= liveExtras(view, 'crash'))(r.fair);
      syncUser(r.user);
      const mine = me();
      // koniec mojej rundy
      if (lastRound === st.round.id && myPrev && myPrev.status === 'active' && mine && mine.status !== 'active') {
        if (mine.status === 'cashed') G.resultPop(stage, { mult: Number(mine.cashout), payout: mine.payout, kind: 'win', bet: mine.bet });
        else if (!gl()) { stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake'); }
      }
      // dymki wypłat nad diabłem: kto wypłacił od poprzedniego odczytu (w tej samej rundzie, w locie)
      if (GL && lastRound === st.round.id && phase() === 'flying') {
        for (const p of st.players) {
          if (p.status === 'cashed' && prevStatus.get(p.username) === 'active') GL.cashTag(`${p.mine ? 'Ty' : p.username} ${fmtX(p.cashout)}`, p.mine);
        }
      }
      prevStatus = new Map(st.players.map((p) => [p.username, p.status]));
      lastRound = st.round.id; myPrev = mine ? { ...mine } : null;
      const key = st.history.join(',');
      if (key !== histKey) {
        // historia przychodzi od najnowszej; pokazujemy od najstarszej, więc najnowszy wynik jest po prawej,
        // starsze przesuwają się w lewo, a najstarsze znikają za lewą krawędzią
        const animate = histKey !== '';
        histKey = key;
        const list = st.history.slice().reverse();
        $('#cr-recent').innerHTML = list.map((c, i) => `<span class="${Number(c) >= 2 ? 'w' : ''}${animate && i === list.length - 1 ? ' new' : ''}">${fmtX(c)}</span>`).join('');
      }
      const crashed = st.round.phase === 'crashed';
      const showPrev = !crashed && phase() === 'betting' && !st.players.length && st.lastResults;
      $('#cr-pl-title').innerHTML = showPrev ? `Poprzednia runda · wybuch przy ${fmtX(st.lastResults.crashPoint)}`
        : crashed ? `Wyniki rundy · wybuch przy ${fmtX(st.round.crashPoint)}` : `Gracze w tej rundzie (${st.players.length})`;
      $('#cr-players').innerHTML = resultsList(showPrev ? st.lastResults.players : st.players, { mult: true, empty: 'Nikt jeszcze nie gra w tej rundzie.' });
      setBtn();
    }

    const link = liveConnection(view, '/live/crash', apply, { lock: setBtn });
    const { now: srvNow, load } = link;
    link.poll(() => phase() === 'flying' ? 350 : 1000, () => busy);
    const btnTimer = setInterval(() => { if (!busy) setBtn(); }, 250);
    onLeave(() => clearInterval(btnTimer));

    async function act(a) {
      if (link.paused || busy || !requireLogin() || !st) return;
      busy = true; setBtn();
      try {
        if (a === 'bet') { await load('/live/crash/bet', { amount: getBet() / 100, auto: autoVal() }); Sound.play('chip'); }
        else if (a === 'cancel') { await load('/live/crash/cancel', {}); toast('Zakład wycofany', 'ok'); }
        else if (a === 'cashout') await load('/live/crash/cashout', {});
      } catch (e) { toast(e.message, 'err'); } finally { busy = false; setBtn(); }
    }
    // Wypłata już w chwili wciśnięcia (liczy się każdy ułamek sekundy). Kliknięcie, które potem przyjdzie
    // z tego samego wciśnięcia, pomijamy – inaczej po wypłacie od razu postawiłoby zakład na następną rundę.
    let skipClickUntil = 0;
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || btn.dataset.act !== 'cashout') return;
      e.preventDefault();
      skipClickUntil = Date.now() + 1500;
      act('cashout');
    });
    btn.onclick = () => {
      if (Date.now() < skipClickUntil) { skipClickUntil = 0; return; }
      act(btn.dataset.act);
    };
  });

  // ═════════════════════════ DIABELSKA GIEŁDA ═════════════════════════
  // Rundy jak w Crashu: 10 s zakupów po kursie startowym 100, potem kurs skacze w górę i w dół,
  // aż w losowej chwili (najpóźniej po 3 min) przychodzi krach. W trakcie można dokupić albo sprzedać.
  // Przyszłych kursów strona nie zna – baza wysyła notowania tylko do bieżącego ticku.
  // Odczyty kursu mogą odświeżać przyciski także w trakcie blokady.
  function orderCooldown(render) {
    const timers = new Map();
    function start(kind) {
      timers.set(kind, setTimeout(() => {
        timers.delete(kind);
        render();
      }, 600));
    }
    onLeave(() => timers.forEach(clearTimeout));
    return { start, active: (kind) => timers.has(kind) };
  }

  route('stock', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div id="sx-pos-card" class="sx-card" hidden></div>
          ${G.betField('sx-bet', 'stock')}
          <div class="sx-auto">
            <div class="label">Auto-sprzedaż <span class="dim">(puste = wyłączona)</span></div>
            <div class="sx-auto-row">
              <div class="input-wrap"><span class="prefix pos" style="font-weight:800">▲</span><input class="input" id="sx-tp" aria-label="Auto-sprzedaż przy zysku w procentach" type="number" inputmode="decimal" min="1" max="100000" step="1" placeholder="zysk" value="${esc(G.store.get('stock.tp', ''))}"><span class="suffix muted" style="font-weight:700">%</span></div>
              <div class="input-wrap"><span class="prefix neg" style="font-weight:800">▼</span><input class="input" id="sx-sl" aria-label="Auto-sprzedaż przy stracie w procentach" type="number" inputmode="decimal" min="1" max="99" step="1" placeholder="strata" value="${esc(G.store.get('stock.sl', ''))}"><span class="suffix muted" style="font-weight:700">%</span></div>
            </div>
            <button class="btn btn-ghost btn-sm btn-block" id="sx-auto-save" style="display:none">Zmień auto-sprzedaż</button>
          </div>
          <button class="btn btn-orange btn-lg btn-block" id="sx-sell" data-dock-action="sell" style="display:none"></button>
          <div class="sx-btns">
            <button class="btn btn-green btn-lg btn-block" id="sx-buy" disabled>${I.chart}Kup akcje</button>
            <button class="btn btn-lg" id="sx-half" data-dock-action="sell" style="display:none">Sprzedaj połowę</button>
          </div>
          <p class="dim" style="font-size:13px;margin:0">Każda runda zaczyna się od kursu <b>100</b> – przez 10 s przed startem kupujesz akcje po tej cenie.
            Potem kurs co 0,4 s skacze w górę i w dół – po równo, bez trendu – a w losowej chwili, przy dowolnym kursie, przychodzi <b>krach</b> (najpóźniej po 3 minutach). Niesprzedane akcje przepadają i startuje następna runda.
            Im dłużej trzymasz akcje, tym większe ryzyko, że krach Cię złapie. W trakcie rundy możesz w każdej chwili <b>dokupić</b> akcji po aktualnym kursie albo <b>sprzedać</b> wszystkie lub połowę (prowizja 1% przy sprzedaży).</p>
        </div>
        <div class="game-stage" id="sx-stage">
          <div class="recent-results" id="sx-recent" title="Kurs w chwili ostatnich krachów"></div>
          <div class="crash-stage stock-stage">
            <canvas id="sx-canvas"></canvas>
            <div class="st-head">
              <div class="st-ticker"><b>DIAB</b><span>Diabeł S.A.</span><span class="st-chg" id="sx-chg"></span></div>
              <div class="cr-mult" id="sx-price">–</div>
              <div class="cr-sub" id="sx-sub">Łączenie…</div>
            </div>
            <div class="sx-center" id="sx-center" hidden></div>
            <div class="cr-live">${liveBadge}</div>
          </div>
          <div class="live-results crash-players"><div class="label" id="sx-pl-title">Inwestorzy w tej rundzie</div><div id="sx-players"></div></div>
        </div>
      </div>
      ${G.gameFooter('Giełda', 'stock')}`;

    const getBet = G.wireBet(view, 'sx-bet', 'stock');
    const buyBtn = $('#sx-buy'), sellBtn = $('#sx-sell'), halfBtn = $('#sx-half');
    const priceEl = $('#sx-price'), subEl = $('#sx-sub'), chgEl = $('#sx-chg'), centerEl = $('#sx-center');
    const tpIn = $('#sx-tp'), slIn = $('#sx-sl'), autoSave = $('#sx-auto-save'), posCard = $('#sx-pos-card');
    const canvas = $('#sx-canvas'), ctx = canvas.getContext('2d'), stage = $('#sx-stage');
    let st = null, ticks = [], round = null, busy = false, raf = 0, shown = 0, histKey = '';
    let crashView = null;          // { ticks, price, at } – ostatnia runda do pokazania krachu
    let myCost = null;             // ile miałem w akcjach w poprzednim stanie (do komunikatu o krachu)
    // oprawa: świecąca linia, byk i diabeł-niedźwiedź, alarm krachu, deszcz monet (bez niej – dawny wykres)
    let FXS = null, alive = true, strong = 0;
    const sxStage = $('.stock-stage', view);
    if (typeof FX !== 'undefined' && FX.level() !== 'off') FX.game('stock').then((m) => { if (m && alive) { FXS = m.createStock({ stage: sxStage, canvas, priceEl }); sxStage.fxStock = FXS; } }).catch(() => {});
    onLeave(() => { alive = false; FXS?.dispose(); FXS = null; });

    const pctVal = (el, max) => {
      const v = parseFloat(String(el.value).replace(',', '.'));
      return v >= 1 ? Math.min(max, Math.round(v * 100) / 100) : null;
    };
    tpIn.oninput = () => { G.store.set('stock.tp', tpIn.value); setBtns(); };
    slIn.oninput = () => { G.store.set('stock.sl', slIn.value); setBtns(); };
    const fmtP = (v) => Number(v).toFixed(2).replace('.', ',');
    const pct = (v, d = 2) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d).replace('.', ',')}%`;
    const me = () => st?.positions.find((p) => p.mine);
    const betting = () => st && srvNow() < st.startAt;
    const cur = () => (ticks.length ? ticks[ticks.length - 1][1] : 100);
    const secs = (ms) => Math.max(0, Math.ceil(ms / 1000));

    /** Dokleja nowe notowania; nowa runda = wykres od zera (stara zostaje do pokazania krachu). */
    function merge(r) {
      if (round !== null && r.round !== round) {
        if (r.prev && r.prev.round === round) crashView = { ticks, price: r.prev.crash, at: r.prev.at, lost: 0 };
        ticks = []; shown = 0;
      }
      round = r.round;
      const last = ticks.length ? ticks[ticks.length - 1][0] : 0;
      for (const t of r.ticks) if (t[0] > last) ticks.push(t);
    }

    function draw() {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const now = srvNow();
      // przez 4,5 s po krachu pokazujemy zakończoną rundę
      const showCrash = crashView && now - crashView.at < 4500 && crashView.ticks.length > 0;
      const T = showCrash ? crashView.ticks : ticks;
      const t0 = showCrash ? T[0][0] : st?.startAt ?? now;
      const tEnd = showCrash ? crashView.at : Math.max(now, t0);
      const mine = showCrash ? null : me();
      let lo = 100, hi = 100;
      for (const [, v] of T) { if (v < lo) lo = v; if (v > hi) hi = v; }
      if (mine) { lo = Math.min(lo, mine.buy); hi = Math.max(hi, mine.buy); }
      if (showCrash) lo = 0;
      const span = Math.max(hi * 0.06, hi - lo);
      hi += span * 0.2; lo = Math.max(0, lo - span * 0.12);
      const head = $('.st-head', view);
      const padL = w < 500 ? 44 : 58, padR = w < 500 ? 66 : 78, padB = 34;
      const padT = Math.min(h * 0.45, Math.max(head ? head.offsetTop + head.offsetHeight + 14 : 140, FXS ? FXS.bottom() + 22 : 0));
      const dur = Math.max(30000, (tEnd - t0) * 1.12);
      const X = (t) => padL + ((t - t0) / dur) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - lo) / (hi - lo)) * (h - padT - padB);
      ctx.font = '600 12px Rubik, Arial, sans-serif'; ctx.lineWidth = 1;
      const ys = niceStep((hi - lo) / 4);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = Math.ceil(lo / ys) * ys; v <= hi + 1e-9; v += ys) {
        ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke();
        ctx.fillStyle = '#a08a91'; ctx.fillText(v.toFixed(ys < 1 ? 1 : 0).replace('.', ','), padL - 8, Y(v));
      }
      const xs = niceStep(dur / 1000 / 5);
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let s = 0; s * 1000 <= dur; s += xs) ctx.fillText(s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`, X(t0 + s * 1000), h - padB + 10);
      // kurs startowy 100
      ctx.setLineDash([3, 5]); ctx.strokeStyle = 'rgba(255,255,255,.22)';
      ctx.beginPath(); ctx.moveTo(padL, Y(100)); ctx.lineTo(w - padR, Y(100)); ctx.stroke(); ctx.setLineDash([]);
      if (!T.length) return;
      const last = T[T.length - 1][1];
      const up = mine ? mine.value >= mine.cost : last >= 100;
      const col = showCrash ? '#ff3b55' : up ? '#3ddc84' : '#ff5a78';
      ctx.save();
      ctx.beginPath(); ctx.rect(padL, 0, w - padL - padR, h); ctx.clip();
      ctx.beginPath();
      T.forEach(([t, v], i) => { if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v)); });
      ctx.lineTo(X(tEnd), Y(last));
      if (showCrash) { const f = FXS ? FXS.crashFall() : 1; ctx.lineTo(X(tEnd) + 4 * f, Y(last * (1 - f))); }
      if (FXS) FXS.glowStroke(ctx, col, 2.5);
      ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      ctx.lineTo(X(tEnd), h - padB); ctx.lineTo(X(T[0][0]), h - padB); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, showCrash ? 'rgba(255,59,85,.2)' : up ? 'rgba(61,220,132,.22)' : 'rgba(255,90,120,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fill();
      ctx.restore();
      if (mine) {
        const by = Y(mine.buy);
        ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(255,213,74,.75)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(padL, by); ctx.lineTo(w - padR, by); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#ffd54a'; ctx.font = '700 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`${mine.buys > 1 ? 'Średni kurs zakupu' : 'Twój zakup'} ${fmtP(mine.buy)}`, padL + 6, by - 4);
      }
      if (showCrash) { FXS?.mark(X(tEnd), Y(last)); return; }
      const hx = X(tEnd), hy = Y(last);
      if (FXS) FXS.headGlow(ctx, hx, hy, col);
      ctx.shadowColor = col; ctx.shadowBlur = 14; ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(hx, hy, 5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillRect(w - padR + 4, hy - 11, padR - 8, 22);
      ctx.fillStyle = '#04140a'; ctx.font = '800 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(fmtP(last), w - padR / 2 + 2, hy + 1);
    }

    let lastTickT = 0, lastCount = null, wasBetting = null, centerHtml = '';
    const setCenter = (html) => { if (html !== centerHtml) { centerHtml = html; centerEl.innerHTML = html; } centerEl.hidden = !html; };
    function frame() {
      raf = requestAnimationFrame(frame);
      if (!st || link.paused) return;
      draw();
      const now = srvNow();
      const crashing = crashView && now - crashView.at < 4500;
      const bet = betting();
      if (wasBetting === true && !bet) { Sound.play('launch'); FXS?.bell(); }
      wasBetting = bet;
      if (crashing) {
        priceEl.textContent = fmtP(crashView.price); priceEl.className = 'cr-mult crashed';
        chgEl.textContent = '';
        FXS?.setMood(-1);
        setCenter(`<div class="sx-boom">KRACH!</div><div class="dim">przy kursie ${fmtP(crashView.price)}</div>${crashView.lost ? `<div class="sx-lost">Twoje akcje za ${fmt(crashView.lost)} ŻK przepadły</div>` : ''}`);
        return;
      }
      FXS?.rise();
      if (bet) {
        FXS?.setMood(0); strong = 0;
        const left = st.startAt - now, c = secs(left);
        if (c !== lastCount && c <= 3 && c > 0) Sound.play('countdown');
        lastCount = c;
        priceEl.textContent = '100,00'; priceEl.className = 'cr-mult wait'; chgEl.textContent = '';
        setCenter(`<div class="sx-count">Start za <b>${c} s</b></div><div class="dim">Kupuj teraz po kursie startowym 100,00</div><div class="sx-bar"><i></i></div>`);
        const bar = centerEl.querySelector('.sx-bar i');
        if (bar) bar.style.width = Math.max(0, Math.min(100, (left / 10000) * 100)) + '%';
        return;
      }
      setCenter('');
      const c = cur();
      shown = shown ? shown + (c - shown) * 0.35 : c;
      if (Math.abs(c - shown) < 0.005) shown = c;
      priceEl.textContent = fmtP(shown);
      const n = ticks.length;
      if (n >= 2 && ticks[n - 1][0] !== lastTickT) {
        lastTickT = ticks[n - 1][0];
        const d = (ticks[n - 1][1] / ticks[n - 2][1] - 1) * 100;
        priceEl.className = `cr-mult ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`;
        chgEl.textContent = `${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(2).replace('.', ',')}%`;
        chgEl.className = `st-chg ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`;
        if (FXS) {
          // trend z ostatnich ~4 s (10 ticków); mocny ruch (ok. ±9%) – reakcja byka albo diabła-niedźwiedzia
          const m = Math.log(c / ticks[Math.max(0, n - 11)][1]) / 0.1;
          FXS.setMood(m);
          const sd = Math.abs(m) >= 0.9 ? Math.sign(m) : 0;
          if (sd && sd !== strong) { FXS.react(sd); FXS.burst(sd, 0.8); }
          strong = Math.abs(m) < 0.5 ? 0 : sd || strong;
        }
      }
    }
    raf = requestAnimationFrame(frame);
    onLeave(() => cancelAnimationFrame(raf));

    // Napisy na przyciskach zmieniamy bez podmiany elementów (inaczej przeglądarka gubi kliknięcia).
    const label = (b, key, html) => { if (b.dataset.k !== key) { b.dataset.k = key; b.innerHTML = html; } };
    const setTxt = (b, sel, v) => { const el = b.querySelector(sel); if (el && el.textContent !== v) el.textContent = v; };
    function setBtns() {
      const mine = me(), bet = betting();
      const p = bet ? 100 : cur();
      buyBtn.disabled = link.paused || busy || cooldown.active('buy') || !st;
      label(buyBtn, mine ? 'more' : 'buy', `${I.chart}${mine ? 'Dokup' : 'Kup akcje'} po <b class="v"></b>`);
      setTxt(buyBtn, '.v', fmtP(p));
      sellBtn.style.display = mine ? '' : 'none';
      sellBtn.disabled = link.paused || busy || cooldown.active('sell');
      halfBtn.style.display = !mine || bet ? 'none' : '';
      halfBtn.disabled = link.paused || busy || cooldown.active('sell');
      if (mine) {
        if (bet) { label(sellBtn, 'undo', 'Wycofaj zakup (zwrot <b class="v"></b>&nbsp;ŻK)'); setTxt(sellBtn, '.v', fmt(mine.cost)); }
        else { label(sellBtn, 'sell', 'Sprzedaj wszystko za <b class="v"></b>&nbsp;ŻK'); setTxt(sellBtn, '.v', fmt(mine.value)); }
      }
      const changed = mine && (pctVal(tpIn, 100000) !== (mine.tp == null ? null : Number(mine.tp)) || pctVal(slIn, 99) !== (mine.sl == null ? null : Number(mine.sl)));
      autoSave.style.display = changed ? '' : 'none';
      autoSave.disabled = link.paused || busy;
    }

    function renderPos() {
      const mine = me(), bet = betting();
      posCard.hidden = !mine;
      if (bet) {
        const ps = st.positions.length;
        subEl.innerHTML = mine ? `Masz akcje za <b>${fmt(mine.cost)} ŻK</b> – start za ${secs(st.startAt - srvNow())} s` : `Runda #${st.round} · ${ps ? `${ps} ${ps === 1 ? 'inwestor kupił' : 'inwestorów kupiło'} akcje` : 'kup akcje po 100,00'}`;
        subEl.className = 'cr-sub';
      } else if (!mine) {
        const t = Math.max(0, (srvNow() - st.startAt) / 1000);
        subEl.innerHTML = `Runda #${st.round} · ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')} · od startu <b class="${cur() >= 100 ? 'pos' : 'neg'}">${pct(cur() - 100)}</b>`;
        subEl.className = 'cr-sub';
      }
      if (!mine) return;
      const d = mine.value - mine.cost, p = (mine.value / mine.cost - 1) * 100, cls = d >= 0 ? 'pos' : 'neg';
      if (!bet) { subEl.innerHTML = `Twoje akcje: ${fmt(mine.cost)} ŻK → <b class="${cls}">${fmt(mine.value)} ŻK</b> (${pct(p)})`; subEl.className = 'cr-sub'; }
      const n0 = (v) => String(Number(v)).replace('.', ',');
      const auto = [mine.tp != null ? `+${n0(mine.tp)}%` : '', mine.sl != null ? `−${n0(mine.sl)}%` : ''].filter(Boolean).join(' / ');
      posCard.innerHTML = `<div class="sx-card-top"><span class="label">Twoje akcje</span><span class="dim">${mine.buys > 1 ? `${mine.buys} zakupy` : bet ? 'przed startem' : ''}</span></div>
        <div class="sx-val ${bet ? '' : cls}">${fmt(mine.value)} ŻK</div>
        <div class="sx-pl ${bet ? 'dim' : cls}">${bet ? 'kurs ruszy po starcie rundy' : `${d >= 0 ? '+' : '−'}${fmt(Math.abs(d))} ŻK · ${pct(p)}`}</div>
        <div class="sx-rows"><span>Wkład</span><b>${fmt(mine.cost)} ŻK</b><span>${mine.buys > 1 ? 'Średni kurs zakupu' : 'Kurs zakupu'}</span><b>${fmtP(mine.buy)}</b>
          ${bet ? '' : `<span>Kurs teraz</span><b>${fmtP(cur())}</b>`}${auto ? `<span>Auto-sprzedaż</span><b>${auto}</b>` : ''}</div>`;
    }

    function renderPlayers() {
      const ps = st.positions, done = st.done;
      $('#sx-pl-title').textContent = `Inwestorzy w rundzie #${st.round} (${ps.length} z akcjami${done.length ? `, ${done.length} ${done.length === 1 ? 'sprzedaż' : 'sprzedaży'}` : ''})`;
      const rows = ps.map((p) => { const d = p.value - p.cost; return `<tr class="${p.mine ? 'me' : ''}"><td><b>${nk(p.username)}</b>${p.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
          <td class="num">${fmt(p.cost)}</td><td class="num sx-col">${fmtP(p.buy)}</td><td class="num">${fmt(p.value)}</td>
          <td class="num ${betting() ? 'dim' : d >= 0 ? 'pos' : 'neg'}">${betting() ? 'czeka' : pct((p.value / p.cost - 1) * 100, 1)}</td></tr>`; })
        .concat(done.map((x) => `<tr class="${x.mine ? 'me' : ''} sx-done"><td><b>${nk(x.username)}</b>${x.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
          <td class="num">${fmt(x.bet)}</td><td class="num sx-col dim">sprzedaż ${fmtP(x.sell)}${Number(x.part) < 1 ? ' (½)' : ''}${x.auto ? ' · auto' : ''}</td><td class="num">${fmt(x.payout)}</td>
          <td class="num ${x.payout >= x.bet ? 'pos' : 'neg'}">${pct((x.payout / x.bet - 1) * 100, 1)}</td></tr>`));
      $('#sx-players').innerHTML = !rows.length ? `<div class="empty" style="padding:14px">${betting() ? 'Nikt jeszcze nie kupił akcji – bądź pierwszy!' : 'W tej rundzie nikt nie ma akcji – możesz dokupić w każdej chwili.'}</div>`
        : `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th class="num">Wkład</th><th class="num sx-col">Kurs zakupu</th><th class="num">Wartość</th><th class="num">Zysk</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
    }

    let setFair = null, firstApply = true, lastRoundSeen = null;
    function apply(r, resumed) {
      const prevRound = round;
      merge(r);
      if (resumed) { crashView = null; shown = 0; wasBetting = null; }
      st = r;
      (setFair ||= liveExtras(view, 'stock'))(r.fair);
      syncUser(r.user);
      const mine = me();
      // krach zabrał moje akcje albo auto-sprzedaż je sprzedała
      if (myCost && !mine && !r.sold && !r.refunded) {
        const t = r.done.find((x) => x.mine && x.auto);
        if (t && t.payout > t.bet) FXS?.profit(t.payout / t.bet);
        if (t) G.resultPop(stage, { mult: t.payout / t.bet, payout: t.payout, bet: t.bet, kind: t.payout >= t.bet ? 'win' : 'push', note: t.auto === 'tp' ? 'Auto-sprzedaż: zysk' : 'Auto-sprzedaż: strata' });
        else if (prevRound !== null && r.round !== prevRound && crashView) { crashView.lost = myCost; Sound.later(250, 'lose'); }
      }
      if (!resumed && prevRound !== null && r.round !== prevRound && lastRoundSeen !== r.round) {
        Sound.play('bomb');
        if (crashView && srvNow() - crashView.at < 3000) FXS?.crash({ mine: !!crashView.lost });
      }
      lastRoundSeen = r.round;
      if (mine && (firstApply || !myCost)) { tpIn.value = mine.tp ?? ''; slIn.value = mine.sl ?? ''; }
      myCost = mine ? mine.cost : null; firstApply = false;
      const key = JSON.stringify(r.history.map((x) => x.round));
      if (key !== histKey) {
        const animate = histKey !== '';
        histKey = key;
        const list = r.history.slice().reverse();
        $('#sx-recent').innerHTML = list.map((x, i) => `<span class="${x.crash >= 100 ? 'w' : 'l'}${animate && i === list.length - 1 ? ' new' : ''}" title="Runda #${x.round}: krach po ${String(x.sec).replace('.', ',')} s, najwyżej ${fmtP(x.peak)}">${fmtP(x.crash)}</span>`).join('')
          || '<span class="dim" style="background:none">Pierwsza runda</span>';
      }
      renderPos(); renderPlayers(); setBtns();
    }

    const cooldown = orderCooldown(setBtns);
    const link = liveConnection(view, '/live/stock', apply, {
      params: (body) => ({ since: ticks.at(-1)?.[0] ?? 0, ...body }),
      lock: setBtns,
    });
    const { now: srvNow, load, refresh } = link;
    link.poll(500, () => busy);
    const timer = setInterval(() => { if (st && !link.paused && !busy) { renderPos(); setBtns(); } }, 250);
    onLeave(() => clearInterval(timer));

    async function act(a) {
      const kind = a === 'auto' ? null : a === 'buy' ? 'buy' : 'sell';
      if (link.paused || busy || cooldown.active(kind) || !requireLogin() || !st) return;
      busy = true; setBtns();
      try {
        if (a === 'buy') {
          await load('/live/stock/buy', { amount: getBet() / 100, tp: pctVal(tpIn, 100000), sl: pctVal(slIn, 99) });
          cooldown.start(kind);
          Sound.play('chip');
        } else if (a === 'sell' || a === 'half') {
          const r = await load('/live/stock/sell', { part: a === 'half' ? 0.5 : 1 });
          if (r.refunded) toast(`Zakup wycofany – ${fmt(r.refunded)} ŻK wróciło na saldo`, 'ok');
          cooldown.start(kind);
          const s = r.sold;
          if (s && s.payout > s.amount) FXS?.profit(s.payout / s.amount);
          if (s) G.resultPop(stage, { mult: s.payout / s.amount, payout: s.payout, bet: s.amount, kind: s.payout >= s.amount ? 'win' : 'push', note: s.full ? 'Sprzedane' : 'Sprzedana połowa' });
        } else if (a === 'auto') {
          await load('/live/stock/auto', { tp: pctVal(tpIn, 100000), sl: pctVal(slIn, 99) });
          toast('Auto-sprzedaż zmieniona', 'ok');
        }
      } catch (e) { toast(e.message, 'err'); refresh(); } finally { busy = false; setBtns(); }
    }
    autoSave.onclick = () => act('auto');
    buyBtn.onclick = () => act('buy');
    // sprzedaż już w chwili wciśnięcia – liczy się każdy ułamek sekundy
    for (const [b, a] of [[sellBtn, 'sell'], [halfBtn, 'half']]) {
      let skipUntil = 0;
      b.addEventListener('pointerdown', (e) => { if (e.button !== 0 || b.disabled) return; e.preventDefault(); skipUntil = Date.now() + 1500; act(a); });
      b.onclick = () => { if (Date.now() < skipUntil) { skipUntil = 0; return; } act(a); };
    }
  });

  // ═════════════════════════ GIEŁDA 24/7 ═════════════════════════
  // 8 spółek na 4 rynkach, kursy zmieniają się co ~15 s o ułamki procenta. Plotki: najpierw wiadomość bez kierunku, po 20–60 s wynik – skok kursu w górę albo w dół.
  // Portfel wielu spółek, gra na wzrost i na spadek. Przyszłych kursów strona nie zna – baza wysyła notowania tylko do bieżącego ticku.
  const GX_MARKETS = { tech: 'Technologia', energy: 'Energia', finance: 'Finanse', consumer: 'Konsumpcja', idx: 'Indeks' };
  // [plotka, wynik w górę, wynik w dół]; {n} = nazwa spółki
  const GX_NEWS = {
    company: [
      ['Krążą plotki o wielkim kontrakcie spółki {n} z Ministerstwem Mąk Wiecznych.', 'Spółka {n} podpisuje kontrakt stulecia z Ministerstwem Mąk Wiecznych!', 'Kontrakt przepadł – Ministerstwo wybrało konkurencję spółki {n}.'],
      ['Spółka {n} za chwilę publikuje wyniki kwartalne.', 'Wyniki spółki {n} dużo powyżej oczekiwań!', 'Wyniki spółki {n} rozczarowały – strata w kwartale.'],
      ['Urząd Skarbowy Piekła wszedł na kontrolę do spółki {n}.', 'Kontrola w spółce {n} bez zastrzeżeń – urząd zwraca nadpłatę podatku!', 'Kontrola wykryła w księgach spółki {n} dziurę jak Otchłań.'],
      ['Prezes spółki {n} zwołuje nadzwyczajną konferencję prasową.', 'Prezes spółki {n} pokazuje przełomowy produkt!', 'Prezes spółki {n} podaje się do dymisji.'],
      ['Mówi się, że fundusz z Czyśćca chce przejąć spółkę {n}.', 'Fundusz przejmuje spółkę {n} z wysoką premią!', 'Fundusz wycofuje się z przejęcia spółki {n}.'],
      ['W centrali spółki {n} ktoś widział dym. Pożar czy grillowanie?', 'To tylko grill – spółka {n} dostaje nagrodę BHP i nowe zamówienia.', 'Pożar w spółce {n} potwierdzony – produkcja wstrzymana.'],
    ],
    market: {
      tech: [['Sejm Piekła debatuje nad ustawą o sztucznej inteligencji.', 'Ustawa łagodna – spółki technologiczne świętują!', 'Surowe przepisy – technologia pod presją.'],
        ['Plotki o awarii piekielnego internetu.', 'Awaria zażegnana, a popyt na usługi technologiczne rośnie!', 'Internet padł na pół dnia – technologia traci.']],
      energy: [['OPEC Piekła (Organizacja Producentów Ekstra Ciepła) zbiera się na naradę.', 'OPEC tnie wydobycie – energia drożeje!', 'OPEC zalewa rynek siarką – ceny energii spadają.'],
        ['Synoptycy zapowiadają sezon smażenia grzeszników.', 'Rekordowy sezon smażenia – popyt na ogień rośnie!', 'Grzesznicy się poprawiają – popyt na ogień spada.']],
      finance: [['Rada Polityki Piekielnej obraduje w sprawie stóp procentowych.', 'RPP podnosi stopy – banki zarabiają więcej!', 'RPP tnie stopy – marże banków topnieją.'],
        ['Wycieka raport o złych długach w bankach Piekła.', 'Raport okazał się fałszywy – banki odbijają!', 'Raport prawdziwy – banki tracą zaufanie.']],
      consumer: [['Za chwilę dane o sprzedaży detalicznej w Piekle.', 'Sprzedaż rośnie – grzesznicy kupują na potęgę!', 'Sprzedaż spada – grzesznicy zaciskają pasa.'],
        ['Plotki o nowym podatku od smoły i siarki.', 'Podatku nie będzie – ulga dla konsumentów!', 'Podatek od smoły wchodzi w życie.']],
    },
    all: [
      ['Lucyfer za chwilę wygłosi orędzie do narodu.', 'Lucyfer ogłasza program „500 dusz plus” – hossa na całej giełdzie!', 'Lucyfer zapowiada zaciskanie pasa – bessa na całej giełdzie.'],
      ['Napięcie na granicy z Niebem rośnie.', 'Pokój z Niebem podpisany – rynki szaleją z radości!', 'Wojna z Niebem! Panika na całej giełdzie.'],
      ['Agencja ratingowa Smoody’s ocenia wiarygodność Piekła.', 'Rating Piekła podniesiony do AAA!', 'Rating Piekła obniżony do poziomu śmieciowego.'],
    ],
  };
  function gxNewsText(n, names) {
    const t = n.kind === 'company' ? GX_NEWS.company[n.tpl] : n.kind === 'market' ? GX_NEWS.market[n.target]?.[n.tpl] : GX_NEWS.all[n.tpl];
    if (!t) return { rumor: 'Na rynku krąży plotka…', result: '' };
    const f = (s) => s.replaceAll('{n}', names[n.target] || n.target || '');
    return { rumor: f(t[0]), result: n.done ? f(n.up ? t[1] : t[2]) : '' };
  }

  route('stock24', (view) => {
    const S = G.store;
    let vw = String(S.get('stock24.view', 'WIG'));            // wykres: 'WIG' (indeks) albo symbol spółki
    let tsym = String(S.get('stock24.sym', 'DIAB'));           // spółka w panelu zlecenia
    let side = S.get('stock24.side', 'long') === 'short' ? 'short' : 'long';
    let range = Number(S.get('stock24.range2', 300)) || 300;
    let tab = String(S.get('stock24.tab', 'inv'));
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="gx-order">
            <select class="select" id="gx-sym" aria-label="Spółka"></select>
            <div class="seg gx-side" id="gx-side"><button type="button" data-s="long">▲ Na wzrost</button><button type="button" data-s="short">▼ Na spadek</button></div>
          </div>
          <div id="gx-pos-card" class="sx-card" hidden></div>
          ${G.betField('gx-bet', 'stock24')}
          <div class="sx-auto">
            <div class="label">Auto-sprzedaż <span class="dim">(puste = wyłączona)</span></div>
            <div class="sx-auto-row">
              <div class="input-wrap"><span class="prefix pos" style="font-weight:800">▲</span><input class="input" id="gx-tp" aria-label="Auto-sprzedaż przy zysku w procentach" type="number" inputmode="decimal" min="1" step="1" placeholder="zysk"><span class="suffix muted" style="font-weight:700">%</span></div>
              <div class="input-wrap"><span class="prefix neg" style="font-weight:800">▼</span><input class="input" id="gx-sl" aria-label="Auto-sprzedaż przy stracie w procentach" type="number" inputmode="decimal" min="1" max="99" step="1" placeholder="strata"><span class="suffix muted" style="font-weight:700">%</span></div>
            </div>
            <button class="btn btn-ghost btn-sm btn-block" id="gx-auto-save" style="display:none">Zmień auto-sprzedaż</button>
          </div>
          <button class="btn btn-green btn-lg btn-block" id="gx-btn" disabled>Łączenie…</button>
          <div class="gx-note" id="gx-note" hidden></div>
          <div id="gx-port" class="gx-port" hidden></div>
          <p class="dim" style="font-size:13px;margin:0">Giełda 24/7: 8 spółek z 4 rynków, kursy zmieniają się spokojnie – co ok. 15 s o dziesiąte części procenta; duże skoki przynoszą tylko plotki.
            <b>Na wzrost</b> – kupujesz akcje i zarabiasz, gdy kurs rośnie. <b>Na spadek</b> – zarabiasz, gdy kurs spada; gdy kurs urośnie prawie 2×, pozycja jest likwidowana (tracisz wkład).
            Możesz mieć kilka spółek naraz, dokupować i sprzedawać połowę albo całość. <b>Plotki</b> w wiadomościach zapowiadają ruch kursu – po 20–60 s okazuje się, czy w górę, czy w dół (tak samo prawdopodobne).
            Kupno jest o 0,5% droższe, a sprzedaż o 0,5% tańsza od kursu na wykresie – to jedyna przewaga kasyna.</p>
        </div>
        <div class="game-stage" id="gx-stage">
          <div class="recent-results" id="gx-recent" title="Ostatnie transakcje graczy"></div>
          <div class="crash-stage stock-stage s24-stage">
            <canvas id="gx-canvas"></canvas>
            <div class="st-head">
              <div class="st-ticker"><b id="gx-tk">WIG</b><span id="gx-name">WIG-Piekło</span><span class="st-chg" id="gx-chg"></span></div>
              <div class="cr-mult" id="gx-price">–</div>
              <div class="cr-sub" id="gx-sub">Łączenie…</div>
            </div>
            <div class="sx-range" id="gx-range">${[[60, '1 min'], [300, '5 min'], [900, '15 min'], [3600, '1 h']].map(([s, t]) => `<button type="button" data-s="${s}">${t}</button>`).join('')}</div>
            <div class="cr-live">${liveBadge}</div>
          </div>
          <div class="gx-grid">
            <div class="live-results"><div class="label">Notowania <span class="dim" style="font-weight:600">· kliknij, aby zobaczyć wykres</span></div>
              <table class="tbl live-tbl gx-qt"><thead><tr><th>Spółka</th><th class="num">Kurs</th><th class="num gx-c5">5 min</th><th class="num">1 h</th><th class="gx-sp"></th></tr></thead><tbody id="gx-qbody"></tbody></table></div>
            <div class="live-results"><div class="label">Wiadomości z rynku</div><div id="gx-news" class="gx-news"></div></div>
          </div>
          <div class="live-results">
            <div class="tabs gx-tabs" id="gx-tabs"><button type="button" data-t="inv">Inwestorzy</button><button type="button" data-t="trades">Transakcje</button><button type="button" data-t="rank">Ranking tygodnia</button></div>
            <div id="gx-tab"></div>
          </div>
        </div>
      </div>
      ${G.gameFooter('Giełda 24/7', 'stock24')}`;

    const getBet = G.wireBet(view, 'gx-bet', 'stock24');
    const btn = $('#gx-btn'), priceEl = $('#gx-price'), subEl = $('#gx-sub'), chgEl = $('#gx-chg'), noteEl = $('#gx-note');
    const tpIn = $('#gx-tp'), slIn = $('#gx-sl'), autoSave = $('#gx-auto-save'), posCard = $('#gx-pos-card'), symSel = $('#gx-sym');
    const canvas = $('#gx-canvas'), ctx = canvas.getContext('2d'), stage = $('#gx-stage');
    let st = null, ticks = [], hist = [], split = null, busy = false, raf = 0, shown = 0, built = false;
    let btnKey = '', cardKey = '', tabKey = '', rank = null, rankAt = 0;
    const names = {};
    // oprawa: świecąca linia, byk i diabeł-niedźwiedź (trend 5 min, wyniki plotek), alarm likwidacji, deszcz monet
    let FXS = null, alive = true;
    const gxStage = $('.s24-stage', view);
    if (typeof FX !== 'undefined' && FX.level() !== 'off') FX.game('stock').then((m) => { if (m && alive) { FXS = m.createStock({ stage: gxStage, canvas, priceEl }); gxStage.fxStock = FXS; } }).catch(() => {});
    onLeave(() => { alive = false; FXS?.dispose(); FXS = null; });

    const pctVal = (el, max) => {
      const v = parseFloat(String(el.value).replace(',', '.'));
      return v >= 1 ? Math.min(max, Math.round(v * 100) / 100) : null;
    };
    const fmtP = (v) => Number(v).toFixed(2).replace('.', ',');
    const pct = (v, d = 2) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d).replace('.', ',')}%`;
    const pcls = (v) => (v >= 0 ? 'pos' : 'neg');
    const quote = (s) => st?.quotes.find((x) => x.sym === s);
    const myPos = (s) => st?.positions.find((p) => p.mine && p.sym === s);
    const mineAll = () => (st ? st.positions.filter((p) => p.mine) : []);
    const tpMax = () => (side === 'short' ? 99 : 100000);
    const cur = () => (ticks.length ? ticks[ticks.length - 1][1] : 0);
    const sideTxt = (s) => (s === 'short' ? 'na spadek' : 'na wzrost');
    function secsAgo(t) {
      const s = Math.max(0, Math.round((srvNow() - t) / 1000));
      return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
    }
    /** Przycisk reaguje już przy wciśnięciu – przy sprzedaży liczy się każdy ułamek sekundy. */
    function fastBtn(b, fn) {
      let skip = 0;
      b.addEventListener('pointerdown', (e) => { if (e.button !== 0 || b.disabled) return; e.preventDefault(); skip = Date.now() + 1500; fn(); });
      b.onclick = () => { if (Date.now() < skip) { skip = 0; return; } fn(); };
    }

    // ── wybór wykresu, spółki, kierunku, zakresu ──
    function setView(v) {
      if (v === vw) return;
      vw = v; S.set('stock24.view', v);
      ticks = []; hist = []; split = null; shown = 0;
      $$('#gx-qbody tr').forEach((tr) => tr.classList.toggle('on', tr.dataset.v === vw));
      renderHead();
      renderSide();
      // Trwający odczyt sam zleci pobranie ostatnio wybranego wykresu.
      if (!link.reading) link.schedule(100);
    }
    function selectSym(s) {
      if (!names[s]) return;
      tsym = s; S.set('stock24.sym', s); symSel.value = s;
      const p = myPos(s);
      if (p && p.side !== side) setSide(p.side);
      syncAuto(true); renderSide();
    }
    function setSide(s) {
      side = s; S.set('stock24.side', s);
      $$('#gx-side button').forEach((b) => b.classList.toggle('active', b.dataset.s === s));
      $('#gx-side').dataset.s = s;
      tpIn.max = tpMax();
      renderSide();
    }
    $$('#gx-side button').forEach((b) => { b.onclick = () => setSide(b.dataset.s); });
    const cooldown = orderCooldown(renderSide);
    const link = liveConnection(view, '/live/stock24', apply, {
      recoverAfter: 1400,
      // Przy powrocie A → B → A potrzebna jest pełna historia, nie przyrost A.
      outdated: ({ view, since }) => view !== vw || (!ticks.length && since > 0),
      params: (body) => ({ view: vw, since: ticks.at(-1)?.[0] ?? 0, ...body }),
      lock: renderSide,
    });
    const { now: srvNow, load, refresh } = link;
    setSide(side);
    symSel.onchange = () => { selectSym(symSel.value); setView(symSel.value); };
    $$('#gx-range button').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.s) === range);
      b.onclick = () => { range = Number(b.dataset.s); S.set('stock24.range2', range); $$('#gx-range button').forEach((x) => x.classList.toggle('on', x === b)); };
    });
    $$('#gx-tabs button').forEach((b) => {
      b.classList.toggle('active', b.dataset.t === tab);
      b.onclick = () => { tab = b.dataset.t; S.set('stock24.tab', tab); $$('#gx-tabs button').forEach((x) => x.classList.toggle('active', x === b)); tabKey = ''; renderTab(); };
    });
    tpIn.oninput = () => { if (!myPos(tsym)) S.set('stock24.tp', tpIn.value); renderSide(); };
    slIn.oninput = () => { if (!myPos(tsym)) S.set('stock24.sl', slIn.value); renderSide(); };
    /** Pola auto-sprzedaży: przy otwartej pozycji – jej progi, bez pozycji – zapamiętane ustawienie zlecenia. */
    let autoFor = null;
    function syncAuto(force) {
      const p = myPos(tsym), key = p ? `${p.sym}:${p.side}:${p.at}` : `new:${tsym}`;
      if (!force && key === autoFor) return;
      autoFor = key;
      if (p) { tpIn.value = p.tp ?? ''; slIn.value = p.sl ?? ''; } else { tpIn.value = S.get('stock24.tp', ''); slIn.value = S.get('stock24.sl', ''); }
    }

    /** Tabela notowań i lista spółek – budowane raz, potem zmieniamy tylko liczby (kliknięcia nie giną). */
    function build(r) {
      if (built) return;
      built = true;
      for (const q of r.quotes) names[q.sym] = q.name;
      if (!names[tsym]) tsym = 'DIAB';
      if (vw !== 'WIG' && !names[vw]) vw = 'WIG';
      const groups = {};
      for (const q of r.quotes) (groups[q.market] ||= []).push(q);
      symSel.innerHTML = Object.entries(groups).map(([m, qs]) => `<optgroup label="${esc(GX_MARKETS[m] || m)}">${qs.map((q) => `<option value="${q.sym}">${q.sym} – ${esc(q.name)}</option>`).join('')}</optgroup>`).join('');
      symSel.value = tsym;
      const row = (v, nm, mk) => `<tr data-v="${v}" class="${v === vw ? 'on' : ''}"><td><div class="gx-co"><div><b class="gx-tk">${v}</b><i class="gx-own" hidden></i></div><div class="gx-co2"><span class="gx-nm">${esc(nm)}</span>${mk ? `<span class="gx-mk gx-mk-${mk}">${esc(GX_MARKETS[mk] || mk)}</span>` : ''}</div></div></td>
        <td class="num gx-p"></td><td class="num gx-c5"></td><td class="num gx-c60"></td><td class="gx-sp"></td></tr>`;
      $('#gx-qbody').innerHTML = row('WIG', 'WIG-Piekło', 'idx') + r.quotes.map((q) => row(q.sym, q.name, q.market)).join('');
      $('#gx-qbody').addEventListener('pointerdown', (e) => {
        const tr = e.target.closest('tr[data-v]');
        if (!tr) return;
        if (tr.dataset.v !== 'WIG') selectSym(tr.dataset.v);
        setView(tr.dataset.v);
      });
      syncAuto(true);
    }
    function spark(vals, last) {
      const v = (vals || []).concat(last != null ? [last] : []);
      if (v.length < 2) return '';
      let lo = Math.min(...v), hi = Math.max(...v);
      if (hi - lo < hi * 0.002) { hi += hi * 0.001; lo -= hi * 0.001; }
      const pts = v.map((x, i) => `${(i / (v.length - 1) * 78 + 1).toFixed(1)},${(23 - (x - lo) / (hi - lo) * 22).toFixed(1)}`).join(' ');
      return `<svg viewBox="0 0 80 24" width="80" height="24" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${v[v.length - 1] >= v[0] ? '#3ddc84' : '#ff5a78'}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
    }
    function renderQuotes() {
      const mine = new Map(mineAll().map((p) => [p.sym, p.side]));
      const rows = [['WIG', st.index.value, st.index.ch5, st.index.ch60, st.index.spark]].concat(st.quotes.map((q) => [q.sym, q.price, q.ch5, q.ch60, q.spark]));
      for (const [v, p, c5, c60, sp] of rows) {
        const tr = $(`#gx-qbody tr[data-v="${v}"]`);
        if (!tr) continue;
        const cells = tr.children;
        const prev = Number(tr.dataset.p || 0);
        if (prev && p !== prev) { tr.classList.remove('up', 'down'); void tr.offsetWidth; tr.classList.add(p > prev ? 'up' : 'down'); }
        tr.dataset.p = p;
        cells[1].textContent = fmtP(p);
        cells[2].innerHTML = c5 == null ? '–' : `<span class="${pcls(c5)}">${pct(c5)}</span>`;
        cells[3].innerHTML = c60 == null ? '–' : `<span class="${pcls(c60)}">${pct(c60)}</span>`;
        cells[4].innerHTML = spark(sp, p);
        const own = tr.querySelector('.gx-own');
        if (own) {
          const s = mine.get(v);
          own.hidden = !s;
          own.className = `gx-own ${s === 'short' ? 'short' : 'long'}`;
          own.title = s ? `Masz pozycję ${sideTxt(s)}` : '';
          own.textContent = s === 'short' ? '▼' : '▲';
        }
      }
    }

    let newsKey = '';
    function renderNews() {
      const key = JSON.stringify([st.news.map((n) => [n.id, n.done]), !st.news.length || Date.now() - Math.max(...st.news.map((n) => n.at)) > 5 * 60000]);
      if (key === newsKey) { updateNewsTimes(); return; }
      const fresh = newsKey !== '';
      const old = new Set(newsKey ? JSON.parse(newsKey)[0].map((x) => `${x[0]}:${x[1]}`) : []);
      newsKey = key;
      const quiet = !st.news.length || Date.now() - Math.max(...st.news.map((n) => n.at)) > 5 * 60000;
      $('#gx-news').innerHTML = (quiet && st.news.length ? '<div class="gx-quiet dim">Cisza na rynku – nowa plotka pojawia się średnio co ok. 2 minuty, gdy ktoś jest na giełdzie.</div>' : '') + (st.news.length ? st.news.map((n) => {
        const t = gxNewsText(n, names);
        const who = n.kind === 'company' ? `<b class="gx-tk">${esc(n.target)}</b>` : n.kind === 'market' ? `<span class="gx-mk gx-mk-${esc(n.target)}">${esc(GX_MARKETS[n.target] || n.target)}</span>` : '<span class="gx-mk gx-mk-all">Cała giełda</span>';
        const isNew = fresh && !old.has(`${n.id}:${n.done}`);
        return `<div class="gx-ni ${n.done ? (n.up ? 'up' : 'down') : 'wait'}${isNew ? ' new' : ''}">
          <div class="gx-nh">${who}<span class="dim gx-nt" data-at="${n.at}"></span></div>
          <div class="gx-nr">${n.done ? '' : '<span class="gx-q">PLOTKA</span> '}${esc(t.rumor)}</div>
          ${n.done ? `<div class="gx-nres"><b>${n.up ? '▲' : '▼'} ${n.up ? '+' : '−'}${n.size}%</b> ${esc(t.result)}</div>` : '<div class="gx-nres dim">Czekamy na potwierdzenie… (20–60 s)</div>'}
        </div>`;
      }).join('') : '<div class="empty" style="padding:14px">Na razie cisza na rynku – nowa plotka pojawia się średnio co ok. 2 minuty.</div>');
      updateNewsTimes();
      if (fresh && st.news.some((n) => !old.has(`${n.id}:${n.done}`) && n.done)) Sound.play('chip');
      // wynik plotki dla oglądanego wykresu: byk albo diabeł-niedźwiedź reaguje, iskry przy kursie
      const hit = fresh && st.news.find((n) => n.done && !old.has(`${n.id}:${n.done}`) && (vw === 'WIG' || (n.syms || []).includes(vw)));
      if (hit && FXS) { FXS.react(hit.up ? 1 : -1, { force: true }); FXS.burst(hit.up ? 1 : -1, Math.min(1.6, 0.6 + Number(hit.size || 0) / 4)); }
    }
    function updateNewsTimes() {
      $$('#gx-news .gx-nt').forEach((el) => { el.textContent = `${secsAgo(Number(el.dataset.at))} temu`; });
    }

    function renderHead() {
      const isIdx = vw === 'WIG';
      $('#gx-tk').textContent = vw;
      $('#gx-name').textContent = isIdx ? 'WIG-Piekło – indeks 8 spółek' : `${names[vw] || ''} · ${GX_MARKETS[quote(vw)?.market] || ''}`;
      if (!st) return;
      if (!ticks.length) {
        shown = lastTickT = 0;
        priceEl.textContent = subEl.textContent = '–';
        priceEl.className = 'cr-mult';
        chgEl.textContent = '';
        draw();
        return;
      }
      const q = isIdx ? st.index : quote(vw);
      if (!q) return;
      const p = isIdx ? null : myPos(vw);
      let extra = '';
      if (p) {
        const d = p.value - p.cost;
        extra = ` · Twoja pozycja ${sideTxt(p.side)}: <b class="${pcls(d)}">${pct((p.value / p.cost - 1) * 100)}</b>`;
      } else if (!isIdx) extra = ` · kupno ${fmtP(cur() * 1.005)} · sprzedaż ${fmtP(cur() * 0.995)}`;
      subEl.innerHTML = `5 min: <b class="${pcls(q.ch5 ?? 0)}">${pct(q.ch5 ?? 0)}</b> · 1 h: <b class="${pcls(q.ch60 ?? 0)}">${pct(q.ch60 ?? 0)}</b>${extra}`;
      subEl.className = 'cr-sub';
    }

    /** Dokleja notowania wykresu; po zmianie spółki albo „splicie” wykres jest pobierany od nowa. */
    function merge(r) {
      if (r.view !== vw) return 'skip';
      if (split !== null && r.split !== split) { ticks = []; hist = []; split = null; return 'reset'; }
      split = r.split;
      if (r.hist) hist = r.hist.slice();
      const last = ticks.length ? ticks[ticks.length - 1][0] : 0;
      for (const t of r.ticks) if (t[0] > last) ticks.push(t);
      const from = r.now - 5 * 60000 - 5000;
      let k = 0;
      while (k < ticks.length && ticks[k][0] < from) k++;
      if (k) {
        for (let i = 0; i < k; i++) if (!hist.length || ticks[i][0] >= hist[hist.length - 1][0] + 4000) hist.push(ticks[i]);
        ticks.splice(0, k);
      }
      const h0 = r.now - 3600000 - 10000;
      k = 0;
      while (k < hist.length && hist[k][0] < h0) k++;
      if (k) hist.splice(0, k);
      return 'ok';
    }

    function draw() {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!ticks.length) return;
      const now = srvNow(), t0 = now - range * 1000;
      const src = range > 300 ? hist.concat(ticks) : ticks;
      const vis = [];
      for (let i = 0; i < src.length; i++) if (src[i][0] >= t0 || (i + 1 < src.length && src[i + 1][0] >= t0)) vis.push(src[i]);
      if (!vis.length) return;
      const mine = vw === 'WIG' ? null : myPos(vw);
      let lo = Infinity, hi = -Infinity;
      for (const [, v] of vis) { if (v < lo) lo = v; if (v > hi) hi = v; }
      if (mine) { lo = Math.min(lo, mine.entry); hi = Math.max(hi, mine.entry); }
      const span = Math.max(hi * 0.004, hi - lo);
      hi += span * 0.18; lo -= span * 0.12;
      const head = $('.st-head', view);
      ctx.font = '600 12px Rubik, Arial, sans-serif'; ctx.lineWidth = 1;
      const ys = niceStep((hi - lo) / 4), yTxt = (v) => v.toFixed(ys < 0.1 ? 2 : ys < 1 ? 1 : 0).replace('.', ',');
      // margines z lewej rośnie z długością etykiet („1067,75” przy indeksie WIG nie mieści się w 44 px)
      const padL = Math.max(w < 500 ? 44 : 58, Math.ceil(ctx.measureText(yTxt(hi)).width) + 14), padR = w < 500 ? 66 : 78, padB = 34;
      const padT = Math.min(h * 0.45, Math.max(head ? head.offsetTop + head.offsetHeight + 14 : 140, FXS ? FXS.bottom() + 22 : 0));
      const X = (t) => padL + ((t - t0) / (range * 1000)) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - lo) / (hi - lo)) * (h - padT - padB);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = Math.ceil(lo / ys) * ys; v <= hi + 1e-9; v += ys) {
        ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke();
        ctx.fillStyle = '#a08a91'; ctx.fillText(yTxt(v), padL - 8, Y(v));
      }
      // na wąskim ekranie opisy czasu stają się rzadsze, żeby się nie stykały
      const every = { 60: [15, 30], 300: [60, 120], 900: [180, 300], 3600: [600, 1200] }[range] || [60, 120];
      const xs = every.find((s) => (s / range) * (w - padL - padR) >= ctx.measureText('−60 min').width + 14) || every[1];
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let s = 0; s <= range; s += xs) {
        ctx.fillStyle = '#a08a91';
        ctx.fillText(s ? `−${s >= 60 && s % 60 === 0 ? s / 60 + ' min' : s + 's'}` : 'teraz', X(now - s * 1000), h - padB + 10);
      }
      // plotki i ich wyniki na osi czasu (etykiety, które by na siebie nachodziły, pomijamy)
      ctx.save();
      const labels = [];
      const label = (x, txt, col) => { if (!labels.some((l) => Math.abs(l - x) < 30)) { labels.push(x); ctx.fillStyle = col; ctx.fillText(txt, x, padT - 6); } };
      for (const n of st.news) {
        if (vw !== 'WIG' && !n.syms.includes(vw)) continue;
        const at = n.done ? n.doneAt : n.at;
        if (at < t0) continue;
        const x = X(at);
        ctx.setLineDash(n.done ? [] : [3, 4]);
        ctx.strokeStyle = n.done ? (n.up ? 'rgba(61,220,132,.35)' : 'rgba(255,90,120,.35)') : 'rgba(255,213,74,.45)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, padT - 6); ctx.lineTo(x, h - padB); ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '800 12px Rubik, Arial, sans-serif'; ctx.textBaseline = 'bottom';
        label(x, n.done ? `${n.up ? '▲' : '▼'}${n.size}%` : '?', n.done ? (n.up ? '#3ddc84' : '#ff5a78') : '#ffd54a');
        if (n.done && n.at >= t0) {        // plotka, która zapowiedziała ten ruch
          const xr = X(n.at);
          ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(255,213,74,.3)';
          ctx.beginPath(); ctx.moveTo(xr, padT - 6); ctx.lineTo(xr, h - padB); ctx.stroke(); ctx.setLineDash([]);
          label(xr, '?', 'rgba(255,213,74,.7)');
        }
      }
      ctx.restore();
      const last = vis[vis.length - 1][1];
      const ref = mine ? mine.value >= mine.cost : last >= vis[0][1];
      const col = ref ? '#3ddc84' : '#ff5a78';
      ctx.save();
      ctx.beginPath(); ctx.rect(padL, 0, w - padL - padR, h); ctx.clip();
      ctx.beginPath();
      vis.forEach(([t, v], i) => { if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v)); });
      ctx.lineTo(X(now), Y(last));
      if (FXS) FXS.glowStroke(ctx, col, range > 300 ? 2 : 2.5);
      ctx.strokeStyle = col; ctx.lineWidth = range > 300 ? 2 : 2.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      ctx.lineTo(X(now), h - padB); ctx.lineTo(X(vis[0][0]), h - padB); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, ref ? 'rgba(61,220,132,.22)' : 'rgba(255,90,120,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fill();
      ctx.restore();
      if (mine) {
        const by = Y(mine.entry);
        ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(255,213,74,.75)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(padL, by); ctx.lineTo(w - padR, by); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#ffd54a'; ctx.font = '700 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`${mine.side === 'short' ? 'Twoja gra na spadek od' : 'Twój zakup'} ${fmtP(mine.entry)}`, padL + 6, by - 4);
        if (mine.at >= t0) {
          ctx.beginPath(); ctx.arc(X(mine.at), by, 5.5, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#04140a'; ctx.lineWidth = 2; ctx.stroke();
        }
        if (mine.liq && Y(mine.liq) > padT - 20) {
          const ly = Y(mine.liq);
          ctx.setLineDash([2, 5]); ctx.strokeStyle = 'rgba(255,90,120,.8)'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(padL, ly); ctx.lineTo(w - padR, ly); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = '#ff8aa2'; ctx.fillText(`Likwidacja ${fmtP(mine.liq)}`, padL + 6, ly - 4);
        }
      }
      const hx = X(now), hy = Y(last);
      if (FXS) FXS.headGlow(ctx, hx, hy, col);
      ctx.shadowColor = col; ctx.shadowBlur = 14; ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(hx, hy, 5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillRect(w - padR + 4, hy - 11, padR - 8, 22);
      ctx.fillStyle = '#04140a'; ctx.font = '800 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(fmtP(last), w - padR / 2 + 2, hy + 1);
    }

    let lastTickT = 0;
    function frame() {
      raf = requestAnimationFrame(frame);
      if (!st || link.paused) return;
      draw();
      if (!ticks.length) return;
      const c = cur();
      shown = shown ? shown + (c - shown) * 0.35 : c;
      if (Math.abs(c - shown) < 0.005) shown = c;
      priceEl.textContent = fmtP(shown);
      const n = ticks.length;
      if (n >= 2 && ticks[n - 1][0] !== lastTickT) {
        lastTickT = ticks[n - 1][0];
        const d = (ticks[n - 1][1] / ticks[n - 2][1] - 1) * 100;
        priceEl.className = `cr-mult ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`;
        chgEl.textContent = `${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(2).replace('.', ',')}%`;
        chgEl.className = `st-chg ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`;
      }
    }
    raf = requestAnimationFrame(frame);
    onLeave(() => cancelAnimationFrame(raf));

    const betInput = $('#gx-bet');
    function showAmount() {
      const amount = btn.querySelector('.gx-amount');
      if (amount) amount.textContent = getBet() > 0 ? fmt(getBet()) + ' ŻK' : '–';
    }
    betInput.addEventListener('input', renderSide);
    betInput.closest('.input-group').addEventListener('click', renderSide);

    // ── panel zlecenia i pozycji ──
    function renderSide() {
      const q = st && quote(tsym), p = st && myPos(tsym);
      const conflict = p && p.side !== side;
      // przycisk zlecenia
      const key = `${side}:${tsym}:${conflict ? 'conflict' : p ? 'add' : 'new'}`;
      if (key !== btnKey) {
        btnKey = key;
        btn.className = `btn btn-lg btn-block ${side === 'short' ? 'btn-red' : 'btn-green'}`;
        btn.innerHTML = conflict ? `${tsym} · ${sideTxt(p.side)}` : side === 'short'
          ? `▼ ${p ? 'Dołóż' : 'Graj'} na spadek ${tsym} <span class="dock-symbol">za <b class="gx-amount"></b></span><span class="gx-course"> po <b class="cb-p"></b></span>`
          : `${I.chart}${p ? 'Dokup' : 'Kup'} ${tsym} <span class="dock-symbol">za <b class="gx-amount"></b></span><span class="gx-course"> po <b class="cb-p"></b></span>`;
      }
      showAmount();
      const ready = q && (vw !== tsym || ticks.length);
      if (!conflict) btn.querySelector('.cb-p').textContent = ready ? fmtP(q.price * (side === 'short' ? 0.995 : 1.005)) : '–';
      btn.disabled = link.paused || busy || cooldown.active('buy') || !ready || !!conflict || !(getBet() > 0);
      noteEl.hidden = !conflict;
      if (conflict) noteEl.innerHTML = `Masz w ${tsym} grę <b>${sideTxt(p.side)}</b> – żeby grać ${sideTxt(side)}, najpierw ją sprzedaj.`;
      // karta pozycji wybranej spółki
      posCard.hidden = !p;
      if (p) {
        const ck = `${p.sym}:${p.side}`;
        if (ck !== cardKey) {
          cardKey = ck;
          const sh = p.side === 'short';
          posCard.innerHTML = `<div class="sx-card-top"><span class="gx-ph"><b class="gx-tk">${p.sym}</b> ${sh ? '<span class="neg">▼ na spadek</span>' : '<span class="pos">▲ na wzrost</span>'}</span><span class="dim" data-f="age"></span></div>
            <div class="sx-val" data-f="val"></div><div class="sx-pl" data-f="pl"></div>
            <div class="sx-rows"><span>Wkład</span><b data-f="cost"></b><span>${sh ? 'Sprzedane po (śr.)' : 'Kupione po (śr.)'}</span><b data-f="entry"></b>
              <span>${sh ? 'Odkupienie teraz' : 'Sprzedaż teraz'}</span><b data-f="now"></b>${sh ? '<span>Likwidacja przy</span><b class="neg" data-f="liq"></b>' : ''}
              <span data-f="autoL">Auto-sprzedaż</span><b data-f="auto"></b></div>
            <div class="gx-btns"><button class="btn btn-ghost" data-dock-action="sell" data-part="0.5">Sprzedaj połowę</button><button class="btn btn-orange" data-dock-action="sell" data-part="1">Sprzedaj wszystko</button></div>`;
          posCard.querySelectorAll('[data-part]').forEach((b) => {
            const symbol = document.createElement('span');
            symbol.className = 'dock-symbol';
            symbol.textContent = p.sym;
            b.append(symbol);
            fastBtn(b, () => act('close', Number(b.dataset.part)));
          });
        }
        const d = p.value - p.cost, f = (k) => posCard.querySelector(`[data-f="${k}"]`);
        f('age').textContent = `od ${secsAgo(p.at)}`;
        f('val').textContent = `${fmt(p.value)} ŻK`; f('val').className = `sx-val ${pcls(d)}`;
        f('pl').textContent = `${d >= 0 ? '+' : '−'}${fmt(Math.abs(d))} ŻK · ${pct((p.value / p.cost - 1) * 100)}`; f('pl').className = `sx-pl ${pcls(d)}`;
        f('cost').textContent = `${fmt(p.cost)} ŻK${p.buys > 1 ? ` (${p.buys}×)` : ''}`;
        f('entry').textContent = fmtP(p.entry);
        f('now').textContent = ready ? fmtP(q.price * (p.side === 'short' ? 1.005 : 0.995)) : '–';
        if (f('liq')) f('liq').textContent = fmtP(p.liq);
        const n0 = (v) => String(Number(v)).replace('.', ',');
        const auto = [p.tp != null ? `+${n0(p.tp)}%` : '', p.sl != null ? `−${n0(p.sl)}%` : ''].filter(Boolean).join(' / ');
        f('auto').textContent = auto || 'wyłączona';
        posCard.querySelectorAll('[data-part]').forEach((b) => { b.disabled = link.paused || busy || cooldown.active('sell'); });
      } else cardKey = '';
      const changed = p && (pctVal(tpIn, p.side === 'short' ? 99 : 100000) !== (p.tp == null ? null : Number(p.tp)) || pctVal(slIn, 99) !== (p.sl == null ? null : Number(p.sl)));
      autoSave.style.display = changed ? '' : 'none';
      autoSave.disabled = link.paused || busy;
      renderPort();
    }

    function renderPort() {
      const ps = mineAll(), el = $('#gx-port');
      el.hidden = !ps.length;
      if (!ps.length) {
        if (el.firstChild) el.replaceChildren();
        return;
      }
      const cost = ps.reduce((a, p) => a + p.cost, 0), val = ps.reduce((a, p) => a + p.value, 0), d = val - cost;
      el.innerHTML = `<div class="gx-port-head"><span class="label" style="margin:0">Twój portfel (${ps.length})</span><b class="${pcls(d)}">${fmt(val)} ŻK</b></div>
        <div class="gx-port-sum dim">Wkład ${fmt(cost)} ŻK · wynik <b class="${pcls(d)}">${d >= 0 ? '+' : '−'}${fmt(Math.abs(d))} ŻK (${pct((val / cost - 1) * 100, 1)})</b></div>
        ${ps.map((p) => `<div class="gx-prow${p.sym === tsym ? ' on' : ''}" data-s="${p.sym}"><b class="gx-tk">${p.sym}</b><span class="${p.side === 'short' ? 'neg' : 'pos'}">${p.side === 'short' ? '▼' : '▲'}</span>
          <span class="gx-pv">${fmt(p.value)} ŻK</span><span class="${pcls(p.value - p.cost)}">${pct((p.value / p.cost - 1) * 100, 1)}</span></div>`).join('')}`;
    }
    $('#gx-port').addEventListener('pointerdown', (e) => {
      const r = e.target.closest('[data-s]');
      if (r) { selectSym(r.dataset.s); setView(r.dataset.s); }
    });

    // ── zakładki: inwestorzy, transakcje, ranking tygodnia ──
    async function loadRank() {
      rankAt = Date.now();
      try { rank = await api('/live/stock24/rank', {}); tabKey = ''; renderTab(); } catch (e) { /* spróbujemy przy następnym odświeżeniu */ }
    }
    function renderTab() {
      if (!st) return;
      if (tab === 'rank' && Date.now() - rankAt > 30000) loadRank();
      const data = tab === 'inv' ? st.positions : tab === 'trades' ? st.trades : rank;
      const key = tab + JSON.stringify(data);
      if (key === tabKey) return;
      tabKey = key;
      const el = $('#gx-tab');
      const sd = (s) => (s === 'short' ? '<span class="neg">▼ spadek</span>' : '<span class="pos">▲ wzrost</span>');
      if (tab === 'inv') {
        const ps = st.positions;
        el.innerHTML = !ps.length ? '<div class="empty" style="padding:14px">Nikt teraz nie ma akcji – zainwestuj jako pierwszy!</div>'
          : `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th>Spółka</th><th class="sx-col">Kierunek</th><th class="num">Wkład</th><th class="num">Teraz</th><th class="num">Zysk</th></tr></thead><tbody>
          ${ps.map((p) => `<tr class="${p.mine ? 'me' : ''}"><td><b>${nk(p.username)}</b>${p.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
            <td><b class="gx-tk">${p.sym}</b></td><td class="sx-col">${sd(p.side)}</td><td class="num">${fmt(p.cost)}</td><td class="num">${fmt(p.value)}</td>
            <td class="num ${pcls(p.value - p.cost)}">${pct((p.value / p.cost - 1) * 100, 1)}</td></tr>`).join('')}</tbody></table>`;
      } else if (tab === 'trades') {
        const ts = st.trades;
        el.innerHTML = !ts.length ? '<div class="empty" style="padding:14px">Jeszcze nikt nic nie sprzedał.</div>'
          : `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th>Spółka</th><th class="sx-col">Kierunek</th><th class="num">Wkład</th><th class="num">Wypłata</th><th class="num">Zysk</th></tr></thead><tbody>
          ${ts.map((t) => `<tr class="${t.mine ? 'me' : ''}"><td><b>${nk(t.username)}</b>${t.auto ? ` <span class="dim" style="font-size:12px">${t.auto === 'liq' ? 'likwidacja' : 'auto'}</span>` : ''}<div class="dim" style="font-size:12px">${secsAgo(t.at)} temu</div></td>
            <td><b class="gx-tk">${esc(t.sym || 'DIAB')}</b></td><td class="sx-col">${sd(t.side)}</td><td class="num">${fmt(t.bet)}</td><td class="num">${fmt(t.payout)}</td>
            <td class="num ${pcls(Number(t.pct ?? 0))}">${pct(Number(t.pct ?? 0), 1)}</td></tr>`).join('')}</tbody></table>`;
      } else {
        el.innerHTML = !rank ? '<div class="empty" style="padding:14px">Ładowanie…</div>' : !rank.rows.length ? '<div class="empty" style="padding:14px">W tym tygodniu nikt jeszcze nie zamknął pozycji.</div>'
          : `<div class="dim" style="font-size:12px;padding:0 12px 6px">Zrealizowany zysk ze sprzedanych pozycji od poniedziałku.</div>
          <table class="tbl live-tbl"><thead><tr><th>#</th><th>Inwestor</th><th class="num sx-col">Transakcje</th><th class="num sx-col">Obrót</th><th class="num">Zysk</th></tr></thead><tbody>
          ${rank.rows.map((x, i) => `<tr class="${x.mine ? 'me' : ''}"><td>${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</td><td><b>${nk(x.username)}</b>${x.mine ? ' <span class="badge admin">Ty</span>' : ''}</td>
            <td class="num sx-col">${x.trades}</td><td class="num sx-col">${fmt(x.volume)}</td><td class="num ${pcls(x.profit)}">${x.profit >= 0 ? '+' : '−'}${fmt(Math.abs(x.profit))}</td></tr>`).join('')}</tbody></table>`;
      }
    }

    let tradesKey = '';
    function renderRecent() {
      const key = JSON.stringify(st.trades.map((x) => x.id));
      if (key === tradesKey) return;
      const animate = tradesKey !== '';
      tradesKey = key;
      const list = st.trades.slice(0, 12).reverse();
      $('#gx-recent').innerHTML = list.map((x, i) => `<span class="${Number(x.pct) >= 0 ? 'w' : 'l'}${animate && i === list.length - 1 ? ' new' : ''}" title="${esc(x.username)}: ${esc(x.sym || '')} ${fmt(x.bet)} → ${fmt(x.payout)} ŻK">${esc(x.sym || '')} ${pct(Number(x.pct), 1)}</span>`).join('')
        || '<span class="dim" style="background:none">Jeszcze nikt nie sprzedał akcji</span>';
    }

    let setFair = null, prevMine = null, justClosed = new Set();
    function apply(r) {
      const m = merge(r);
      st = r;
      build(r);
      (setFair ||= liveExtras(view, 'stock24'))(r.fair);
      syncUser(r.user);
      // auto-sprzedaż albo likwidacja zamknęła moją pozycję
      const now = new Map(mineAll().map((p) => [`${p.sym}:${p.side}`, p]));
      if (prevMine) {
        for (const [k] of prevMine) {
          if (now.has(k) || justClosed.has(k)) continue;
          const [sym] = k.split(':');
          const t = r.trades.find((x) => x.mine && x.sym === sym && x.auto);
          if (t) {
            if (t.auto === 'liq') FXS?.liquidated(); else if (t.payout > t.bet) FXS?.profit(t.payout / t.bet);
            G.resultPop(btn.hasAttribute('data-slot') ? gxStage : stage, { mult: t.payout / t.bet, payout: t.payout, bet: t.bet, kind: t.payout >= t.bet ? 'win' : 'push',
              note: t.auto === 'liq' ? `${sym}: likwidacja` : t.auto === 'tp' ? `${sym}: auto-sprzedaż z zyskiem` : `${sym}: auto-sprzedaż ze stratą` });
          }
        }
      }
      prevMine = now; justClosed.clear();
      syncAuto(false);
      renderQuotes(); renderNews(); renderHead(); renderSide(); renderTab(); renderRecent();
      const vq = vw === 'WIG' ? r.index : quote(vw);
      FXS?.setMood((vq?.ch5 ?? 0) / 1.5);
      if (m === 'reset' || (m === 'skip' && r.view !== vw)) link.schedule(100);
    }

    link.poll(500, () => busy);
    const timer = setInterval(() => { if (st && !link.paused && !busy) { renderSide(); updateNewsTimes(); } }, 1000);
    onLeave(() => clearInterval(timer));

    async function act(a, part) {
      const kind = a === 'auto' ? null : a === 'open' ? 'buy' : 'sell';
      if (link.paused || busy || cooldown.active(kind) || !requireLogin() || !st) return;
      busy = true; renderSide();
      try {
        if (a === 'open') {
          if (!(getBet() > 0)) return;
          const mx = tpMax();
          await load('/live/stock24/open', { sym: tsym, side, amount: getBet() / 100, tp: pctVal(tpIn, mx), sl: pctVal(slIn, 99) });
          cooldown.start(kind);
          Sound.play('chip');
        } else if (a === 'close') {
          const p = myPos(tsym);
          if (!p) return;
          if (part >= 1) justClosed.add(`${p.sym}:${p.side}`);
          const r = await load('/live/stock24/close', { sym: p.sym, side: p.side, part });
          cooldown.start(kind);
          const s = r.sold;
          if (s && s.payout > s.amount) FXS?.profit(s.payout / s.amount);
          if (s) G.resultPop(btn.hasAttribute('data-slot') ? gxStage : stage, { mult: s.payout / s.amount, payout: s.payout, bet: s.amount, kind: s.payout >= s.amount ? 'win' : 'push', note: `${s.sym}: ${s.full ? 'sprzedane' : 'sprzedana połowa'}` });
        } else if (a === 'auto') {
          const p = myPos(tsym);
          if (!p) return;
          await load('/live/stock24/auto', { sym: p.sym, side: p.side, tp: pctVal(tpIn, p.side === 'short' ? 99 : 100000), sl: pctVal(slIn, 99) });
          toast('Auto-sprzedaż zmieniona', 'ok');
        }
      } catch (e) { toast(e.message, 'err'); refresh(); } finally { busy = false; renderSide(); }
    }
    autoSave.onclick = () => act('auto');
    btn.onclick = () => act('open');
    renderHead();
  });

  // ═════════════════════════ BLACKJACK PRZY STOLE ═════════════════════════
  // Najpierw zajmujesz miejsce (kliknięcie wolnego miejsca), potem obstawiasz.
  route('live_blackjack', (view) => {
    view.innerHTML = `
      <div class="game-shell fit">
        <div class="game-side">
          <div class="live-status" id="mb-status"><div class="ls-text">Łączenie…</div><div class="ls-bar"><i id="mb-bar"></i></div></div>
          <div class="mb-hint" id="mb-hint">${I.spade}<span><b>Kliknij wolne miejsce</b> przy stole, aby usiąść.</span></div>
          ${G.betField('mb-bet', 'live_blackjack')}
          <button class="btn btn-green btn-lg btn-block" id="mb-betbtn" disabled>${I.spade}Postaw zakład</button>
          <div class="bj-actions">
            <button class="btn" data-a="hit" disabled>Dobierz</button>
            <button class="btn" data-a="stand" disabled>Stój</button>
            <button class="btn" data-a="double" disabled>Podwój</button>
            <button class="btn" data-a="split" disabled>Rozdziel</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button class="btn btn-sm" id="mb-cancel" disabled>Wycofaj zakład</button>
            <button class="btn btn-sm btn-ghost" id="mb-leave" disabled>Wstań od stołu</button>
          </div>
          <p class="dim" style="font-size:13px;margin:0">Usiądź na wolnym miejscu, a potem postaw zakład. Rozdanie startuje 10 s po pierwszym zakładzie. Gracze grają po kolei – na ruch jest 20 s, potem automatycznie „Stój”. Parę kart o tej samej wartości możesz rozdzielić na dwie ręce. Krupier stoi na 17, blackjack płaci 3:2.</p>
        </div>
        <div class="game-stage" id="mb-stage">
          <div class="bj-table live">
            <div class="cr-live">${liveBadge}</div>
            <div class="bj-area" id="mb-dealer"></div>
            <div class="bj-rules"><b>BLACKJACK PŁACI 3 DO 2</b>Krupier musi dobierać do 16 i stać na 17</div>
            <div class="mb-seats" id="mb-seats"></div>
          </div>
        </div>
      </div>
      ${G.gameFooter('Blackjack przy stole', 'live_blackjack')}`;

    const getBet = G.wireBet(view, 'mb-bet', 'live_blackjack');
    const betBtn = $('#mb-betbtn'), cancelBtn = $('#mb-cancel'), leaveBtn = $('#mb-leave');
    const actBtns = $$('.bj-actions [data-a]'), stage = $('#mb-stage'), seatsEl = $('#mb-seats');
    let st = null, busy = false, shown = { dealer: 0, hidden: false, hands: {} }, poppedRound = null, myTurnKey = null;

    const seated = () => st && st.mySeat != null;
    const bettingOpen = () => st && (st.phase === 'waiting' || st.phase === 'betting');

    function drawStatus() {
      if (!st || link.paused) return;
      const left = st.deadline ? st.deadline - srvNow() : 0;
      const turn = st.seats.find((s) => s.seat === st.turnSeat);
      let text, pct = 0;
      if (st.phase === 'waiting') text = seated() ? '<b>Postaw zakład</b>, aby rozpocząć rozdanie' : 'Stół czeka na graczy – <b>kliknij wolne miejsce</b>';
      else if (st.phase === 'betting') { text = `Rozdanie za <b>${secs(left)} s</b> – obstawiaj!`; pct = (left / 10000) * 100; }
      else if (st.phase === 'playing') {
        const hand = turn && turn.hands.length > 1 ? ` (ręka ${turn.activeHand})` : '';
        text = turn?.mine ? `<b>Twój ruch${hand}!</b> Zostało ${secs(left)} s` : `Ruch gracza <b>${esc(turn?.username ?? '')}</b>${hand} · ${secs(left)} s`;
        pct = (left / 20000) * 100;
      } else text = `<b>Wyniki rozdania</b> · następne za ${secs(left)} s`;
      $('#mb-status .ls-text').innerHTML = text;
      $('#mb-bar').style.width = Math.max(0, Math.min(100, pct)) + '%';
      $('#mb-status').className = `live-status ${st.phase === 'playing' && turn?.mine ? 'myturn' : st.phase}`;
    }
    const statusTimer = setInterval(drawStatus, 200);
    // oprawa kart (js/fx/games/cards.js: rozdanie z buta, obrót 3D); bez niej – animacje CSS
    let C = null;
    if (typeof FX !== 'undefined') FX.game('cards').then((m) => { if (m && stage.isConnected) C = m.createCards({ table: $('.bj-table', stage) || stage, key: 'live_blackjack' }); });
    onLeave(() => { clearInterval(statusTimer); C?.reset(); });

    const RES = G.RESULT_TXT;
    const SHORT = { win: 'Wygr.', blackjack: 'BJ', push: 'Remis', lose: 'Przegr.', bust: 'Fura' };   // dla dwóch rąk po splicie
    let STEP = 400;
    // Kolejka rozdania liczona w czasie (nie w odświeżeniach): każda nowa karta dostaje stałą chwilę startu.
    // Stół odświeża się co sekundę – wcześniej przerysowanie w trakcie rozdania pokazywało od razu karty,
    // które jeszcze czekały na swoją kolej, i całe rozdanie wyglądało na ok. 2× szybsze.
    let dealAt = new Map(), queueEnd = 0, staticKey = '';
    const DEAL_MS = 700;                                   // ile trwa lot jednej karty (karta w locie nie jest przerysowywana)
    /** Klasa i opóźnienie animacji karty o kluczu id; kind: 'deal' | 'flip'. Nowa karta trafia na koniec kolejki. */
    function cardAnim(id, kind, k) {
      const now = performance.now();
      let at = dealAt.get(id);
      if (at === undefined) {
        at = Math.max(now, queueEnd);
        queueEnd = at + STEP;
        dealAt.set(id, at);
        k.fresh = true;
        Sound.later(at - now, kind === 'flip' ? 'flip' : 'card');
      }
      k.end = Math.max(k.end, at + STEP);
      if (at > now) { k.pending = true; return { cls: kind, delay: at - now }; }
      if (now - at < DEAL_MS) k.flying = true;
      return { cls: '', delay: 0 };
    }

    function handHtml(s, h, idx, k) {
      const keyId = `${s.seat}-${idx}`;
      const before = shown.hands[keyId] ?? 0;
      const cards = h.cards.map((c, i) => {
        if (i < before && !dealAt.has(`${keyId}-${i}`)) return G.cardHtml(c, '', 0);     // karta sprzed wejścia na stronę
        const a = cardAnim(`${keyId}-${i}`, 'deal', k);
        return G.cardHtml(c, a.cls, a.delay);
      }).join('');
      const resCls = h.result ? (h.result === 'win' || h.result === 'blackjack' ? 'win' : h.result === 'push' ? 'push' : 'lose') : '';
      // wynik na kartach (stały wygląd – stół odświeża się co sekundę, więc bez animacji)
      const cardsRes = h.result === 'blackjack' ? 'res-bj' : h.result === 'win' ? 'res-win' : h.result === 'bust' ? 'res-bust' : '';
      const active = st.phase === 'playing' && st.turnSeat === s.seat && s.hands.length > 1 && s.activeHand === idx + 1;
      return `<div class="mb-hand ${active ? 'active' : ''}">
        <div class="bj-cards ${cardsRes}">${cards}</div>
        <div class="bj-total ${resCls}">${h.result ? (s.hands.length > 1 ? SHORT[h.result] : RES[h.result]) + ' · ' : ''}${h.soft && h.total < 21 && !h.result ? `${h.total - 10}/${h.total}` : h.total}</div>
        ${s.hands.length > 1 ? `<div class="mb-hbet">${fmt(h.bet)}${h.doubled ? ' ×2' : ''}</div>` : ''}
      </div>`;
    }

    function draw() {
      // Nowe rozdanie poznajemy po kartach krupiera (numer rundy zmienia się już przy wynikach,
      // więc nie nadaje się do tego – inaczej karty "rozdawały się" drugi raz razem z dźwiękiem).
      const d = st.dealer.cards;
      if (!d.length || d.length < shown.dealer || (shown.d0 && d[0] !== shown.d0)) { shown = { dealer: 0, hidden: false, hands: {} }; dealAt = new Map(); queueEnd = 0; }
      shown.d0 = d[0] || null;
      const k = { end: performance.now(), fresh: false, pending: false, flying: false };
      STEP = C?.fast() ? 260 : 400;
      const seatsHtml = [];
      for (let n = 1; n <= st.maxSeats; n++) {
        const s = st.seats.find((x) => x.seat === n);
        if (!s) {
          const can = !seated();
          seatsHtml.push(`<button class="mb-seat empty ${can ? 'joinable' : ''}" data-seat="${n}" ${can ? '' : 'disabled'}>
            <div class="mb-free">${can ? `${I.plus}<span>Usiądź tutaj</span><small>miejsce ${n}</small>` : `<span>Wolne miejsce ${n}</span>`}</div></button>`);
          continue;
        }
        const turn = st.phase === 'playing' && st.turnSeat === n;
        const totalBet = s.hands.reduce((a, h) => a + h.bet, 0) || s.bet || 0;
        const pushOnly = s.hands.length && s.hands.every((h) => h.result === 'push');
        let body;
        if (s.hands.some((h) => h.cards.length)) body = `<div class="mb-hands">${s.hands.map((h, i) => handHtml(s, h, i, k)).join('')}</div>`;
        else if (s.hasBet) body = '<div class="mb-wait">czeka na karty</div>';
        else if (st.phase === 'playing' || st.phase === 'results') body = '<div class="mb-wait">gra od następnego rozdania</div>';
        else body = `<div class="mb-wait">${s.mine ? 'postaw zakład' : 'bez zakładu'}</div>`;
        seatsHtml.push(`<div class="mb-seat ${s.mine ? 'mine' : ''} ${turn ? 'turn' : ''} ${s.hands.length > 1 ? 'split' : ''}">
          ${body}
          <div class="mb-name">${s.mine ? '<b>Ty</b>' : nk(s.username)}</div>
          <div class="mb-bet">${s.hasBet ? `${coin()}${fmt(totalBet)}` : '<span class="dim">—</span>'}${s.payout ? (pushOnly ? ` <span class="dim">zwrot ${fmt(s.payout)}</span>` : ` <span class="pos">+${fmt(s.payout)}</span>`) : ''}</div>
        </div>`);
      }
      // krupier: karty po kartach graczy; odkrycie zakrytej karty = odwrócenie
      const dealerHtml = st.dealer.cards.map((c, i) => {
        // odkrycie zakrytej karty to osobna animacja (klucz d-1-flip), zwykła karta krupiera – d-i
        const flip = (shown.hidden || dealAt.has('d-1-flip')) && i === 1 && c !== '??';
        if (!flip && i < shown.dealer && !dealAt.has(`d-${i}`)) return G.cardHtml(c, '', 0);
        const a = cardAnim(flip ? 'd-1-flip' : `d-${i}`, flip ? 'flip' : 'deal', k);
        return G.cardHtml(c, a.cls, a.delay);
      }).join('');
      const dealerBox = st.dealer.cards.length
        ? `<div class="bj-cards ${st.phase === 'results' && st.dealer.total > 21 ? 'res-bust' : ''}">${dealerHtml}</div><div class="bj-total">Krupier · ${st.dealer.total}</div>`
        : '<div class="mb-empty-dealer">Krupier czeka na rozdanie</div>';
      const seatsBox = seatsHtml.join('');
      // Bez zmian na stole (te same karty, sumy, zakłady) nie ruszamy DOM – trwające animacje lecą dalej.
      // Przy zmianie przerysowujemy, ale karty w kolejce dostają resztę swojego opóźnienia, a karta w locie
      // czeka na koniec lotu (przerysujemy ją przy następnym odświeżeniu).
      const key = (dealerBox + '|' + seatsBox).replace(/ style="animation-delay:[\d.]+ms"/g, '').replace(/\b(deal|flip)\b/g, '').replace(/\s+/g, ' ').replace(/ "/g, '"');
      const changed = key !== staticKey;
      if (changed && !(k.flying && !k.fresh)) {
        staticKey = key;
        $('#mb-dealer').innerHTML = dealerBox;
        seatsEl.innerHTML = seatsBox;
        C?.run(stage);
      }
      shown.dealer = st.dealer.cards.length;
      shown.hidden = st.dealer.cards.includes('??');
      for (const s of st.seats) s.hands.forEach((h, i) => { shown.hands[`${s.seat}-${i}`] = h.cards.length; });
      return Math.max(0, k.end - performance.now());
    }

    function setButtons() {
      const me = st?.seats.find((s) => s.mine);
      $$('.mb-seat.joinable', seatsEl).forEach((seat) => { seat.disabled = link.paused; });
      betBtn.disabled = link.paused || busy || !seated() || !bettingOpen() || !!me?.hasBet;
      betBtn.toggleAttribute('data-no-cost', !!me?.hasBet);
      betBtn.innerHTML = me?.hasBet ? `${I.spade}Zakład postawiony` : `${I.spade}Postaw zakład`;
      cancelBtn.disabled = link.paused || busy || !(me?.hasBet && bettingOpen());
      leaveBtn.disabled = link.paused || busy || !seated() || (me?.hasBet && st.phase === 'playing');
      actBtns.forEach((b) => (b.disabled = link.paused || busy || !st || !st.actions.includes(b.dataset.a)));
      $('#mb-bet').disabled = !!me?.hasBet;
      $('#mb-hint').innerHTML = seated()
        ? `${I.spade}<span>Siedzisz na miejscu <b>${st.mySeat}</b>. ${me?.hasBet ? 'Zakład przyjęty.' : bettingOpen() ? 'Ustaw stawkę i kliknij <b>Postaw zakład</b>.' : 'Zakład postawisz w następnym rozdaniu.'}</span>`
        : `${I.spade}<span><b>Kliknij wolne miejsce</b> przy stole, aby usiąść.</span>`;
    }

    let setFair = null;
    function apply(r) {
      st = r;
      (setFair ||= liveExtras(view, 'live_blackjack'))(r.fair);
      syncUser(r.user);
      const dealWait = draw();
      drawStatus(); setButtons();
      const turnKey = st.phase === 'playing' ? `${st.roundNo}-${st.turnSeat}` : null;
      const turn = st.seats.find((s) => s.seat === st.turnSeat);
      if (turnKey && turn?.mine && myTurnKey !== turnKey) Sound.later(dealWait, 'myturn');
      myTurnKey = turnKey;
      if (st.phase === 'results' && poppedRound !== st.roundNo) {
        poppedRound = st.roundNo;
        const mine = st.seats.find((s) => s.mine && s.hasBet);
        if (mine) {
          const bet = mine.hands.reduce((a, h) => a + h.bet, 0);
          setTimeout(() => {
            if (stage.isConnected && !link.paused && st.roundNo === r.roundNo && st.phase === 'results')
              G.resultPop(stage, { mult: mine.payout / bet, payout: mine.payout, kind: mine.payout > bet ? 'win' : mine.payout === bet ? 'push' : 'lose' });
          }, dealWait + 500);
        }
      }
    }

    const link = liveConnection(view, '/live/blackjack', apply, { lock: setButtons });
    const { now: srvNow, load } = link;
    link.poll(1000, () => busy);

    async function act(path, body, sound) {
      if (link.paused || busy) return;
      busy = true; setButtons();
      try { await load(path, body); if (sound) Sound.play(sound); } catch (e) { toast(e.message, 'err'); } finally { busy = false; if (st) setButtons(); }
    }
    seatsEl.addEventListener('click', (e) => {
      const seat = e.target.closest('.mb-seat.joinable');
      if (link.paused || !seat || !requireLogin()) return;
      act('/live/blackjack/sit', { seat: +seat.dataset.seat }, 'click');
    });
    betBtn.onclick = () => act('/live/blackjack/bet', { amount: getBet() / 100 }, 'chip');
    cancelBtn.onclick = () => act('/live/blackjack/cancel', {});
    leaveBtn.onclick = () => act('/live/blackjack/leave', {});
    actBtns.forEach((b) => (b.onclick = () => act('/live/blackjack/action', { action: b.dataset.a })));
  });

  // wspólne narzędzia gier na żywo dla osobnych plików (race.js – Piekielny Wyścig)
  window.Live = { syncUser, secs, liveBadge, resultsList, liveExtras, fmtX };
})();
