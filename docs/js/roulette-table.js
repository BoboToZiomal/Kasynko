/* Diabełskie Kasyno – stół wspólny dla obu ruletek: koło, plansza i presety. Dopisuje swoje funkcje do Games. */
'use strict';

(() => {
  const { I, api, toast, fmt, esc, $, $$, onLeave, requireLogin, state } = App;
  const { longPress, WHEEL, INSIDE, shortAmt, covers, betLabel } = Games;

  const BET_NAMES = { split: 'Split 17:1', street: 'Street 11:1', trio: 'Trio 11:1', corner: 'Corner 8:1', basket: 'Pierwsza czwórka 8:1', line: 'Linia 5:1' };

  /**
   * Koło ruletki rysowane na canvasie w każdej klatce.
   * Koło kręci się bez przerwy; kulka toczy się po torze w przeciwną stronę, zwalnia,
   * spada, odbija się od przegródek i ląduje w wylosowanej kieszeni (wynik zna już baza).
   */
  /** Koło ruletki na canvasie. opts.ball3d: kulki nie rysujemy (tylko jej cień) – rysuje ją widok 3D na podstawie ball(). */
  function createWheel(canvas, wrap, opts = {}) {
    const ctx = canvas.getContext('2d');
    const TAU = Math.PI * 2;
    const SEG = TAU / 37;
    const OMEGA = 0.55;                 // prędkość koła [rad/s], zgodnie z ruchem wskazówek zegara
    const R_TRACK = 0.865, R_REST = 0.625, R_BALL = 0.037;
    const SPIN_MS = 7200, TURNS = 6;
    const off = (s) => { const c = document.createElement('canvas'); c.width = c.height = s; return c; };
    const mod = (a, m) => ((a % m) + m) % m;
    const bounce = (p) => {
      const n = 7.5625, d = 2.75;
      if (p < 1 / d) return n * p * p;
      if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
      if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
      return n * (p -= 2.625 / d) * p + 0.984375;
    };

    let size = 0, R = 0, stat = null, rotor = null, glare = null;
    let theta = Math.random() * TAU;    // kąt koła
    let rest = null;                    // indeks kieszeni, w której leży kulka
    let spin = null;                    // trwający rzut kulki
    let last = performance.now(), raf = 0, alive = true, paused = false;

    function render() {
      const width = opts.mirror ? Math.min(wrap.clientWidth, wrap.clientHeight) : wrap.clientWidth;
      const css = (width || 300) * (opts.res || 1);     // res > 1: ostrzejszy obraz przy najeździe kamery
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      size = Math.min(2048, Math.round(css * dpr));
      R = size / 2;
      canvas.width = canvas.height = size;

      // część nieruchoma: drewniana obudowa, tor kulki, rombowe odbijacze
      stat = off(size);
      let c = stat.getContext('2d');
      c.translate(R, R);
      let g = c.createRadialGradient(0, 0, R * 0.9, 0, 0, R);
      g.addColorStop(0, '#5a3418'); g.addColorStop(0.5, '#8a5428'); g.addColorStop(1, '#2a160a');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fill();
      g = c.createRadialGradient(0, 0, R * 0.79, 0, 0, R * 0.93);
      g.addColorStop(0, '#1c120b'); g.addColorStop(0.55, '#4b2f1b'); g.addColorStop(1, '#20130a');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R * 0.93, 0, TAU); c.fill();
      c.strokeStyle = '#d6b05a'; c.lineWidth = R * 0.014; c.beginPath(); c.arc(0, 0, R * 0.93, 0, TAU); c.stroke();
      for (let k = 0; k < 8; k++) {
        c.save(); c.rotate((k * TAU) / 8 + TAU / 16);
        c.translate(0, -R * 0.83);
        c.fillStyle = '#e8c56a';
        c.beginPath(); c.moveTo(0, -R * 0.035); c.lineTo(R * 0.018, 0); c.lineTo(0, R * 0.035); c.lineTo(-R * 0.018, 0); c.closePath(); c.fill();
        c.restore();
      }

      // część obrotowa: pola z numerami, kieszenie, przegródki, stożek i krzyżak
      rotor = off(size);
      c = rotor.getContext('2d');
      c.translate(R, R);
      c.fillStyle = '#d6b05a'; c.beginPath(); c.arc(0, 0, R * 0.8, 0, TAU); c.fill();
      WHEEL.forEach((n, i) => {
        const a0 = -Math.PI / 2 + i * SEG - SEG / 2, a1 = a0 + SEG;
        const col = n === 0 ? 'green' : App.colorOf(n);
        const band = { green: '#16a35c', red: '#d81f45', black: '#1d242b' }[col];
        const pocket = { green: '#0c7a43', red: '#a3122f', black: '#11161b' }[col];
        c.fillStyle = band;
        c.beginPath(); c.arc(0, 0, R * 0.79, a0, a1); c.arc(0, 0, R * 0.69, a1, a0, true); c.closePath(); c.fill();
        c.fillStyle = pocket;
        c.beginPath(); c.arc(0, 0, R * 0.69, a0, a1); c.arc(0, 0, R * 0.56, a1, a0, true); c.closePath(); c.fill();
        c.save();
        c.rotate(a0 + SEG / 2 + Math.PI / 2);
        c.fillStyle = '#fff';
        c.font = `700 ${Math.round(R * 0.066)}px Rubik, Arial, sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(String(n), 0, -R * 0.742);
        c.restore();
      });
      c.strokeStyle = '#e2bf68';
      for (let i = 0; i < 37; i++) {
        const a = -Math.PI / 2 + i * SEG - SEG / 2;
        const cs = Math.cos(a), sn = Math.sin(a);
        c.lineWidth = R * 0.006;
        c.beginPath(); c.moveTo(cs * R * 0.69, sn * R * 0.69); c.lineTo(cs * R * 0.79, sn * R * 0.79); c.stroke();
        c.lineWidth = R * 0.013;
        c.beginPath(); c.moveTo(cs * R * 0.56, sn * R * 0.56); c.lineTo(cs * R * 0.69, sn * R * 0.69); c.stroke();
      }
      c.lineWidth = R * 0.01; c.beginPath(); c.arc(0, 0, R * 0.69, 0, TAU); c.stroke();
      c.lineWidth = R * 0.016; c.beginPath(); c.arc(0, 0, R * 0.56, 0, TAU); c.stroke();
      g = c.createRadialGradient(-R * 0.15, -R * 0.2, R * 0.05, 0, 0, R * 0.56);
      g.addColorStop(0, '#c48a4e'); g.addColorStop(0.6, '#7a4622'); g.addColorStop(1, '#3d2210');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R * 0.552, 0, TAU); c.fill();
      for (let k = 0; k < 4; k++) {
        c.save(); c.rotate((k * TAU) / 4);
        c.strokeStyle = '#e8c56a'; c.lineWidth = R * 0.032; c.lineCap = 'round';
        c.beginPath(); c.moveTo(0, -R * 0.1); c.lineTo(0, -R * 0.36); c.stroke();
        c.fillStyle = '#f3d98a'; c.beginPath(); c.arc(0, -R * 0.38, R * 0.04, 0, TAU); c.fill();
        c.restore();
      }
      g = c.createRadialGradient(-R * 0.03, -R * 0.03, R * 0.01, 0, 0, R * 0.11);
      g.addColorStop(0, '#fff3c4'); g.addColorStop(1, '#b8862e');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R * 0.11, 0, TAU); c.fill();

      // odblask i cień krawędzi
      glare = off(size);
      c = glare.getContext('2d');
      c.translate(R, R);
      g = c.createRadialGradient(-R * 0.4, -R * 0.5, 0, -R * 0.4, -R * 0.5, R * 1.1);
      g.addColorStop(0, 'rgba(255,255,255,.14)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fill();
      g = c.createRadialGradient(0, 0, R * 0.88, 0, 0, R);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.45)');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fill();
    }

    /** Położenie kulki względem koła: phi (kąt względem koła) i r (promień jako ułamek R). */
    function ballState(now) {
      if (spin) {
        const u = (now - spin.t0) / spin.T;
        if (u >= 1) {
          rest = spin.pocket;
          Sound.play('ballDrop');
          const done = spin.resolve;
          spin = null;
          done();
        } else {
          let phi = spin.phi0 + spin.D * (1 - Math.pow(1 - u, 3));
          let r;
          const UP = 0.07, DROP = 0.6;
          if (u < UP) {
            const p = u / UP;
            r = spin.r0 + (R_TRACK - spin.r0) * (1 - (1 - p) * (1 - p));
          } else if (u < DROP) {
            r = R_TRACK + Math.sin(u * 40) * 0.004;          // drobne drgania na torze
          } else {
            const p = (u - DROP) / (1 - DROP);
            r = R_TRACK - (R_TRACK - R_REST) * bounce(p);
            phi += SEG * 0.7 * Math.sin(p * Math.PI * 7) * (1 - p) * (1 - p); // odbicia od przegródek
            const pk = Math.floor(mod(phi, TAU) / SEG + 0.5);
            if (pk !== spin.lastPk) { spin.lastPk = pk; Sound.play('fret', 1 - p * 0.7); }   // kulka przeskakuje przegródki
          }
          return { phi, r };
        }
      }
      return rest === null ? null : { phi: rest * SEG, r: R_REST };
    }

    function drawBall(b) {
      if (!b) return;
      const a = theta + b.phi;
      const x = R + Math.sin(a) * b.r * R;
      const y = R - Math.cos(a) * b.r * R;
      const br = R * R_BALL;
      ctx.fillStyle = 'rgba(0,0,0,.4)';
      ctx.beginPath(); ctx.arc(x + br * 0.35, y + br * 0.5, br * 1.05, 0, TAU); ctx.fill();
      if (opts.ball3d) return;
      const g = ctx.createRadialGradient(x - br * 0.35, y - br * 0.4, br * 0.1, x, y, br);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.6, '#dfe5ee'); g.addColorStop(1, '#8e9aab');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, br, 0, TAU); ctx.fill();
    }

    function paint(b) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(stat, 0, 0);
      ctx.save(); ctx.translate(R, R); ctx.rotate(theta); ctx.drawImage(rotor, -R, -R); ctx.restore();
      drawBall(b);
      ctx.drawImage(glare, 0, 0);
    }

    // Podczas utraty WebGL to koło tylko rysuje położenia z tej samej symulacji 3D.
    // Patrzymy z góry: zero jest na dole, a kąt wirnika rośnie w lewo.
    if (opts.mirror) {
      render();
      return {
        resize: render,
        draw(angle, { x, z }) {
          theta = Math.PI - angle;
          paint({ phi: angle - Math.atan2(x, z), r: Math.hypot(x, z) });
        },
        destroy() {
          for (const c of [canvas, stat, rotor, glare]) c.width = c.height = 0;
          canvas.remove();
        },
      };
    }

    function frame(now) {
      if (!alive) return;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      theta = (theta + OMEGA * dt) % TAU;
      if (paused) { if (spin) ballState(now); raf = requestAnimationFrame(frame); return; }
      paint(ballState(now));
      raf = requestAnimationFrame(frame);
    }

    const ro = new ResizeObserver(() => { if (Math.min(2048, Math.round((wrap.clientWidth || 300) * (opts.res || 1) * Math.min(window.devicePixelRatio || 1, 2))) !== size) render(); });
    ro.observe(wrap);
    render();
    raf = requestAnimationFrame(frame);

    return {
      /** Położenie kulki w układzie koła (−1…1 względem promienia, y w dół) albo null. */
      ball(now = performance.now()) {
        const b = spin || rest !== null ? ballState(now) : null;
        if (!b) return null;
        const a = theta + b.phi;
        return { x: Math.sin(a) * b.r, y: -Math.cos(a) * b.r, r: b.r, size: R_BALL };
      },
      /** Kąt obrotu wirnika (rad, zgodnie z ruchem wskazówek zegara) i stan kulki względem wirnika. */
      angle() { return theta; },
      /** Postęp rzutu 0…1 (null, gdy kulka nie leci). */
      progress(now = performance.now()) { return spin ? Math.min(1, (now - spin.t0) / spin.T) : null; },
      /** Wstrzymuje rysowanie (np. gdy koło jest schowane); koło i kulka „kręcą się” dalej w tle. */
      pause(v) { paused = !!v; },
      /** Kładzie kulkę od razu w kieszeni z danym numerem. */
      setRest(number) { if (!spin) rest = WHEEL.indexOf(number); },
      /** Rzuca kulkę; obietnica spełnia się, gdy kulka wyląduje w kieszeni z numerem `number`. */
      spin(number, ms = SPIN_MS) {
        return new Promise((resolve) => {
          const now = performance.now();
          const cur = ballState(now);
          const phi0 = cur ? cur.phi : Math.random() * TAU;
          const r0 = cur ? cur.r : R_TRACK;
          const pocket = WHEEL.indexOf(number);
          const turns = Math.max(2, Math.round(TURNS * Math.min(1, ms / SPIN_MS)));
          spin = { t0: now, T: ms, phi0, r0, D: mod(pocket * SEG - phi0, TAU) - TAU * turns, pocket, resolve, lastPk: null };
          Sound.play('roll', ms);
        });
      },
      destroy() {
        alive = false;
        cancelAnimationFrame(raf);
        ro.disconnect();
        if (spin) { const done = spin.resolve; spin = null; done(); }
      },
    };
  }

  /**
   * Koło 3D (ten sam model i fizyka kulki co w Ruletce Live) dla ruletki solo.
   * Ma to samo API co koło 2D (setRest, spin, destroy); bez WebGL zwraca null i gra zostaje przy kole 2D.
   */
  function createWheel3D(stage) {
    if (typeof Wheel3D === 'undefined') return null;
    const box = document.createElement('div');
    box.className = 'r3-view';
    box.innerHTML = '<canvas></canvas><div class="w3-reveal"></div>';
    const cv = box.querySelector('canvas'), reveal = box.querySelector('.w3-reveal');
    const gl3 = Wheel3D.createRenderer(cv);
    if (!gl3) return null;
    stage.prepend(box);
    const ball = Wheel3D.createBall();
    const MS = 7200;
    const IDLE = { tilt: 46, zoom: 0.96 }, BASE = { tilt: 52, yaw: -14, zoom: 1 };
    const cam = { tilt: IDLE.tilt, yaw: BASE.yaw, zoom: IDLE.zoom, fx: 0, fy: 0 };
    let W = 0, H = 0, dpr = 1, raf = 0, last = 0, alive = true, visible = true, on = false, landed = false, orbit = 0, backTimer = 0;
    const size = () => {
      const w = box.clientWidth || 600, h = Math.max(box.clientHeight, 200);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (w === W && h === H) return;
      W = w; H = h;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      cv.style.width = `${W}px`; cv.style.height = `${H}px`;
    };
    const draw = (b) => {
      const Rr = Math.round(Math.max(200, Math.min(W * 0.78, H * 1.12, 480))) / 2;
      gl3.draw({ W, H, dpr, yaw: (cam.yaw * Math.PI) / 180, tilt: (cam.tilt * Math.PI) / 180, S: Rr * cam.zoom, oy: H * 0.22, wy: H * 0.52,
        fx: cam.fx, fy: cam.fy, theta: ball.angle(), ball: b });
    };
    const frame = (now) => {
      raf = 0;
      if (!alive || !visible || document.hidden) return;
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      const b = ball.ball(now), p = on ? ball.progress(now) || 0 : 0;
      const Dd = Math.max(200, Math.min(W * 0.78, H * 1.12, 480));
      // spokojny widok całego koła; w czasie kręcenia kamera krąży, a gdy kulka schodzi z toru – najeżdża na nią
      const w = on ? (landed ? 1 : ball.focus(now)) : 0;
      if (on) orbit += dt * 3.5;
      const target = {
        tilt: on ? BASE.tilt + w * 6 : IDLE.tilt, yaw: BASE.yaw + orbit,
        zoom: on ? BASE.zoom + p * 0.08 + w * 0.85 * Math.min(1, Dd / 420) : IDLE.zoom,
        fx: b ? b.x * w : 0, fy: b ? b.y * w : 0,
      };
      const k = 1 - Math.exp(-dt * (on ? 5 : 2.2));
      for (const key of Object.keys(target)) cam[key] += (target[key] - cam[key]) * k;
      draw(b);
      raf = requestAnimationFrame(frame);
    };
    const run = () => { if (!raf && alive && visible && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
    const ro = new ResizeObserver(() => { size(); if (!raf && alive) draw(ball.ball()); });
    ro.observe(box);
    const io = new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; run(); });
    io.observe(box);
    document.addEventListener('visibilitychange', run);
    size(); run();
    ball.prepare(MS / 1000);   // rzut liczony w tle, zanim gracz zakręci
    return {
      setRest(n) { ball.setRest(n); },
      spin(n) {
        clearTimeout(backTimer);
        on = true; landed = false;
        reveal.className = 'w3-reveal'; reveal.innerHTML = '';
        return ball.spin(n, MS).then(() => {
          if (!alive) return;
          landed = true;
          const col = n === 0 ? 'green' : App.colorOf(n);
          const lbl = n === 0 ? 'Zero' : [col === 'red' ? 'Czerwone' : 'Czarne', n % 2 ? 'Nieparzyste' : 'Parzyste', n <= 18 ? '1–18' : '19–36'].join(' · ');
          reveal.innerHTML = `<div class="w3-num ${col}"><b>${n}</b></div><div class="w3-lbl">${lbl}</div>`;
          reveal.className = 'w3-reveal on';
          backTimer = setTimeout(() => { on = false; landed = false; }, 2600);   // po chwili kamera wraca do całego koła
          ball.prepare(MS / 1000);
        });
      },
      destroy() {
        alive = false; clearTimeout(backTimer); cancelAnimationFrame(raf);
        ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', run); ball.destroy();
        const gl = cv.getContext('webgl') || cv.getContext('experimental-webgl');
        if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
      },
    };
  }

  /**
   * Koło ruletki three.js (js/roulette3d/) – ładowane w tle. To samo API co pozostałe koła (setRest, spin, destroy).
   * Bez WebGL2 zwraca null; gdy moduł się nie załaduje, w jego miejsce wchodzi fallback() (stare koło 3D albo 2D).
   */
  function createWheelThree(stage, fallback, ui = {}) {
    if (typeof Roulette3D === 'undefined' || !Roulette3D.supported()) return null;
    const box = document.createElement('div');
    box.className = 'r3-view r3-three';
    box.innerHTML = '<div class="w3-reveal"></div>';
    const reveal = box.querySelector('.w3-reveal');
    stage.prepend(box);
    let impl = null, old = null, dead = false, rest = null, ui3 = null;
    // „Szybkie animacje” z profilu (silnik efektów): krótsze losowanie, wynik ten sam
    const fast = typeof FX !== 'undefined' && FX.turbo();
    const ready = Roulette3D.mount(box, {
      label: 'Koło ruletki', createWheel2D: createWheel, isClosed: () => dead,
      ...(fast ? { spinMs: 2600 } : {}),
    })
      .then((r) => {
        if (dead) { r?.dispose(); return null; }
        impl = r;
        if (rest !== null) r.setRest(rest);
        // animacje UI (przycisk, znaczek wyniku, puls pola) na osi czasu losowania – GSAP
        ui3 = Roulette3D.attachUi(r, { button: ui.button, board: ui.board, reveal });
        return r;
      })
      .catch((e) => {
        impl?.dispose(); impl = null;
        console.warn('Ruletka 3D: zostaje dotychczasowe koło', e);
        box.remove();
        if (dead) return null;
        old = fallback();
        if (rest !== null) old.setRest(rest);
        return null;
      });
    return {
      setRest(n) { rest = n; if (impl) impl.setRest(n); else if (old) old.setRest(n); },
      /** Klik „Zakręć”: START od razu, zanim serwer odpowie (przycisk, wygaszenie poprzedniego wyniku). */
      begin() { impl?.begin(); },
      /** Serwer odrzucił losowanie: wracają animacje spoczynku. */
      cancel() { impl?.cancel(); },
      /** Czy UI animuje GSAP (koło three.js działa) – np. historia wyników. */
      get animated() { return !!impl; },
      async spin(n) {
        const r = await ready;
        if (dead) return;
        if (!r) return old ? old.spin(n) : undefined;
        try { await r.spin(n); } catch (e) { console.warn('Ruletka 3D:', e); r.cancel(); r.setRest(n); if (!ui3.shown(n)) ui3.showResult(n); }
      },
      destroy() { dead = true; impl?.dispose(); old?.destroy(); },
    };
  }

  /**
   * Plansza ruletki. Każde pole ma dwie pozycje w siatce: --ha (plansza pozioma, komputer)
   * i --va (plansza pionowa na wąskim ekranie telefonu: zero na górze, numery w 3 kolumnach,
   * tuziny i zakłady zewnętrzne z boku). Którą użyć, wybiera CSS – obrót telefonu nie wymaga przebudowy.
   */
  function boardHtml() {
    const cell = (cls, k, ha, va, txt) => `<button type="button" class="rc ${cls}" tabindex="-1" data-k="${k}" style="--ha:${ha};--va:${va}">${txt}</button>`;
    let h = cell('green zero', 'straight:0', '1/1/4/2', '1/3/2/6', '0');
    for (let c = 0; c < 12; c++) {
      for (let r = 0; r < 3; r++) {
        const n = c * 3 + (3 - r);
        h += cell(`${App.colorOf(n)}${c === 4 || c === 8 ? ' dz' : ''}`, `straight:${n}`, `${r + 1}/${c + 2}`, `${c + 2}/${5 - r}`, n);
      }
    }
    [3, 2, 1].forEach((col, r) => { h += cell('outside col-cell', `column:${col}`, `${r + 1}/14`, `14/${2 + col}`, '2:1'); });
    ['1–12', '13–24', '25–36'].forEach((t, i) => {
      h += cell(`outside dozen-cell${i ? ' dz' : ''}`, `dozen:${i + 1}`, `4/${2 + i * 4}/5/${6 + i * 4}`, `${2 + i * 4}/2/${6 + i * 4}/3`, `<span>${t}</span>`);
    });
    const outs = [['low', '1–18'], ['even', 'Parzyste'], ['red', 'Czerwone'], ['black', 'Czarne'], ['odd', 'Nieparzyste'], ['high', '19–36']];
    outs.forEach(([k, t], i) => {
      const cls = k === 'red' ? 'red-bet' : k === 'black' ? 'black-bet' : '';
      h += cell(`outside ${cls}${i === 2 || i === 4 ? ' dz' : ''}`, `${k}:`, `5/${2 + i * 2}/6/${4 + i * 2}`, `${2 + i * 2}/1/${4 + i * 2}/2`, t ? `<span>${t}</span>` : '');
    });
    return h;
  }

  /**
   * Strefy zakładów na kilka pól: krawędź między 2 numerami (split), róg 4 numerów (corner),
   * krawędź rzędu 3 numerów (street), róg między dwoma rzędami = 6 numerów (linia), oraz zakłady z zerem.
   * Pozycje liczone z rzeczywistego układu pól – działa dla planszy poziomej i pionowej.
   */
  function buildHotspots(board) {
    const box = (n) => {
      const el = $(`.rc[data-k="straight:${n}"]`, board);
      const b = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
      b.cx = b.x + b.w / 2; b.cy = b.y + b.h / 2;
      return b;
    };
    const B = [];
    for (let n = 0; n <= 36; n++) B[n] = box(n);
    const vert = B[4].cy - B[1].cy > B[4].cx - B[1].cx;      // pionowa: następny rząd numerów jest niżej, nie obok
    const T = 16; // grubość strefy
    const spots = [];
    const add = (type, nums, cx, cy, w, h) => spots.push({ key: `${type}:${[...nums].sort((a, b) => a - b).join('-')}`, cx, cy, w, h });
    /** Strefa na granicy dwóch sąsiednich pól. */
    const edge = (a, b) => {
      const A = B[a], C = B[b];
      if (Math.abs(A.cx - C.cx) > Math.abs(A.cy - C.cy)) {
        const [l, r] = A.cx < C.cx ? [A, C] : [C, A];
        return { cx: (l.x + l.w + r.x) / 2, cy: A.cy, w: T, h: A.h * 0.5 };
      }
      const [t, u] = A.cy < C.cy ? [A, C] : [C, A];
      return { cx: A.cx, cy: (t.y + t.h + u.y) / 2, w: A.w * 0.5, h: T };
    };
    /** Punkt na zewnętrznej krawędzi rzędu (od strony tuzinów) przy polu n z „pierwszej” kolumny (1, 4, 7…). */
    const outer = (n) => (vert ? { x: B[n].x - 2, y: B[n].cy } : { x: B[n].cx, y: B[n].y + B[n].h + 2 });
    for (let row = 0; row < 12; row++) {
      const f = row * 3 + 1;                                   // 1, 4, 7 … – pole przy tuzinach
      for (let n = f; n < f + 3; n++) {
        if (row < 11) { const e = edge(n, n + 3); add('split', [n, n + 3], e.cx, e.cy, e.w, e.h); }
        if (n < f + 2) {
          const e = edge(n, n + 1); add('split', [n, n + 1], e.cx, e.cy, e.w, e.h);
          if (row < 11) {
            // środek rogu = przecięcie szczelin: między rzędami (n | n+3) i między kolumnami (n | n+1)
            const r1 = edge(n, n + 3), c1 = edge(n, n + 1), across = r1.w === T;
            add('corner', [n, n + 1, n + 3, n + 4], across ? r1.cx : c1.cx, across ? c1.cy : r1.cy, T + 6, T + 6);
          }
        }
      }
      const o = outer(f);
      add('street', [f, f + 1, f + 2], o.x, o.y, vert ? T : B[f].w * 0.6, vert ? B[f].h * 0.6 : T);
      if (row < 11) {
        const g = edge(f, f + 3);                              // szczelina między tym a następnym rzędem
        add('line', [f, f + 1, f + 2, f + 3, f + 4, f + 5], vert ? o.x : g.cx, vert ? g.cy : o.y, vert ? T : T + 6, vert ? T + 6 : T);
      }
    }
    const Z = B[0];
    const zgap = (n) => (vert ? { x: B[n].cx, y: (Z.y + Z.h + B[n].y) / 2 } : { x: (Z.x + Z.w + B[n].x) / 2, y: B[n].cy });
    [3, 2, 1].forEach((n) => { const g = zgap(n); add('split', [0, n], g.x, g.y, vert ? B[n].w * 0.5 : T, vert ? T : B[n].h * 0.5); });
    const mid = (a, b) => { const p = zgap(a), q = zgap(b); return [(p.x + q.x) / 2, (p.y + q.y) / 2]; };
    add('trio', [0, 2, 3], ...mid(2, 3), T + 6, T + 6);
    add('trio', [0, 1, 2], ...mid(1, 2), T + 6, T + 6);
    const g1 = zgap(1), o1 = outer(1);
    add('basket', [0, 1, 2, 3], vert ? o1.x : g1.x, vert ? g1.y : o1.y, vert ? T : T + 6, vert ? T + 6 : T);
    // Ten sam zestaw stref przy każdej szerokości. Zmieniamy tylko pozycje,
    // żeby obrót telefonu nie usuwał aktywnego przycisku ani żetonów.
    const fields = $$('.hs', board);
    spots.forEach(({ key, cx, cy, w, h }, i) => {
      let el = fields[i];
      if (!el) {
        el = document.createElement('button');
        el.type = 'button';
        el.tabIndex = -1;
        el.className = 'hs';
        el.dataset.k = key;
        const [type, nums] = key.split(':');
        el.title = `${BET_NAMES[type]}: ${nums.replace(/-/g, ', ')}`;
        board.append(el);
      }
      el.style.cssText = `left:${cx - w / 2}px;top:${cy - h / 2}px;width:${w}px;height:${h}px`;
    });
  }

  const boardHint = `<p class="board-hint dim">
    <span class="hint-mouse">Lewy przycisk – postaw żeton · <b>prawy przycisk – zdejmij ostatni żeton z pola</b></span><span class="hint-touch">Stuknij – postaw żeton · <b>przytrzymaj palec – zdejmij ostatni żeton z pola</b></span>
    <span class="hint-keys" id="board-keys">Strzałki wybierają pole, krawędź lub róg. Enter lub spacja stawia żeton. Delete lub Backspace zdejmuje cały zakład z pola.</span>
  </p>`;

  function fieldName(key) {
    const [type, val] = key.split(':');
    if (type === 'straight') return val + ' ' + ({ green: 'zielone', red: 'czerwone', black: 'czarne' })[App.colorOf(+val)];
    if (INSIDE.has(type)) {
      const names = { split: 'Para', street: 'Rząd', trio: 'Trójka', corner: 'Róg', basket: 'Pierwsza czwórka', line: 'Linia' };
      return names[type] + ' ' + val.replace(/-/g, ', ');
    }
    return betLabel({ type, value: +val });
  }

  // W Live osobno czytamy kwotę przyjętą, oczekującą i żetony innych graczy.
  function labelBet(el, mine = 0, pending = 0, others = 0) {
    const amounts = `${mine}/${pending}/${others}`;
    if (el.dataset.amounts === amounts) return;
    el.dataset.amounts = amounts;
    const money = (v) => fmt(v).replace(/,00$/, '') + ' ŻK';
    let label = `${fieldName(el.dataset.k)}, postawiono ${money(mine)}`;
    if (pending) label += ', oczekuje ' + money(pending);
    if (others) label += ', inni gracze ' + money(others);
    el.setAttribute('aria-label', label);
  }

  // Szukamy najbliższego pola na drodze strzałki, również na pionowym stole.
  // Tolerancja uwzględnia szczeliny między tuzinami i różne szerokości pól.
  function nextField(board, from, dx, dy) {
    const x = from.offsetLeft + from.offsetWidth / 2, y = from.offsetTop + from.offsetHeight / 2;
    let best, distance = Infinity;
    for (const el of board.children) {
      const w = el.offsetWidth, h = el.offsetHeight;
      const a = el.offsetLeft + w / 2 - x, b = el.offsetTop + h / 2 - y;
      const along = dx * a + dy * b, across = Math.abs(dx ? b : a);
      const span = (dx ? h : w) / 2 + 8;
      if (along < 8 || across > span) continue;
      // Liczy się odchylenie względem rozmiaru celu. Dużego tuzina nie przeskakujemy
      // tylko dlatego, że jego środek jest daleko od środka mniejszego pola.
      const score = along + 12 * across / span;
      if (score < distance) { best = el; distance = score; }
    }
    return best;
  }

  function wireBoard(board, place, remove) {
    buildHotspots(board);
    const ro = new ResizeObserver(() => buildHotspots(board));
    ro.observe(board);
    onLeave(() => ro.disconnect());
    board.setAttribute('role', 'toolbar');
    board.setAttribute('aria-label', 'Stół ruletki');
    board.setAttribute('aria-describedby', 'board-keys');
    let current = $('.zero', board);
    current.tabIndex = 0;
    for (const el of board.children) labelBet(el);

    const highlight = (el) => {
      $$('.rc.hl', board).forEach((c) => c.classList.remove('hl'));
      if (!el?.matches('.hs, .rc.outside')) return;
      $$('.rc:not(.outside)', board).forEach((c) => {
        if (covers(el.dataset.k, +c.dataset.k.split(':')[1])) c.classList.add('hl');
      });
    };
    board.addEventListener('focusin', (e) => {
      current.tabIndex = -1;
      current = e.target;
      current.tabIndex = 0;
      if (current.matches(':focus-visible')) {
        highlight(current);
        current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
    board.addEventListener('focusout', () => highlight(null));
    board.addEventListener('mouseover', (e) => highlight(e.target.closest('[data-k]')));
    board.addEventListener('mouseleave', () => highlight(current.matches(':focus-visible') ? current : null));

    // Enter i spacja uruchamiają zwykłe kliknięcie przycisku. Przytrzymanie nie dokłada kolejnych żetonów.
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    board.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || !e.target.matches('button[data-k]')) return;
      const dir = arrows[e.key];
      if (dir) {
        e.preventDefault();
        nextField(board, e.target, ...dir)?.focus({ preventScroll: true });
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (!e.repeat) remove(e.target.dataset.k, true);
      } else if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
    });
    longPress(board);
    board.addEventListener('click', (e) => {
      const el = e.target.closest('[data-k]');
      if (el) place(el.dataset.k);
    });
    board.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('[data-k]');
      if (!el) return;
      e.preventDefault();
      remove(el.dataset.k, false);
    });
  }

  // ───────────────────────── PRESETY RULETKI ─────────────────────────
  /** Gotowe zakłady „z toru” (w żetonach – mnożone przez wybraną wartość żetonu). */
  const ROULETTE_PRESETS = [
    { id: 'voisins', name: 'Sąsiedzi zera', desc: '17 numerów wokół zera na kole · 9 żetonów',
      units: { 'trio:0-2-3': 2, 'split:4-7': 1, 'split:12-15': 1, 'split:18-21': 1, 'split:19-22': 1, 'split:32-35': 1, 'corner:25-26-28-29': 2 } },
    { id: 'tiers', name: 'Trzecia część koła', desc: '12 numerów naprzeciw zera · 6 żetonów',
      units: { 'split:5-8': 1, 'split:10-11': 1, 'split:13-16': 1, 'split:23-24': 1, 'split:27-30': 1, 'split:33-36': 1 } },
    { id: 'orphelins', name: 'Sieroty', desc: '8 numerów z boków koła · 5 żetonów',
      units: { 'straight:1': 1, 'split:6-9': 1, 'split:14-17': 1, 'split:17-20': 1, 'split:31-34': 1 } },
    { id: 'zero', name: 'Gra zero', desc: '7 numerów najbliżej zera · 4 żetony',
      units: { 'split:0-3': 1, 'split:12-15': 1, 'straight:26': 1, 'split:32-35': 1 } },
  ];
  let ownPresets = null, ownPresetsFor = null;   // zapisane presety gracza (wspólne dla obu ruletek)
  /**
   * Panel presetów: gotowe zakłady z toru + własne układy (zapisywane w bazie).
   * opts.getBets() → Map pole → setne ŻK (obecny układ gracza), opts.apply(Map) dokłada żetony, opts.chip() → wartość żetonu.
   */
  function presetPanel(host, opts) {
    host.innerHTML = `<div class="field" style="margin:0"><label><span>Presety</span><button type="button" class="link-btn" data-ps="save">+ Zapisz układ</button></label>
      <div class="presets" data-ps="list"></div></div>`;
    const list = $('[data-ps="list"]', host);
    const draw = () => {
      list.innerHTML = ROULETTE_PRESETS.map((p) => `<button type="button" class="preset" data-b="${p.id}" title="${p.desc}">${p.name}</button>`).join('')
        + (ownPresets || []).map((p, i) => `<span class="preset own"><button type="button" data-o="${i}" title="Postaw zapisany układ (${fmt(p.total)} ŻK)">${esc(p.name)} <small>${shortAmt(p.total)}</small></button>`
          + `<button type="button" class="x" data-del="${i}" title="Usuń preset" aria-label="Usuń preset ${esc(p.name)}">×</button></span>`).join('');
    };
    draw();
    if (!state.user) ownPresets = null;
    else if (ownPresets === null || ownPresetsFor !== state.user.username) {
      ownPresets = []; ownPresetsFor = state.user.username;
      api('/roulette/presets').then((r) => { ownPresets = r.presets; if (host.isConnected) draw(); }).catch(() => {});
    }
    list.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.b) {
        const p = ROULETTE_PRESETS.find((x) => x.id === b.dataset.b), c = opts.chip();
        opts.apply(new Map(Object.entries(p.units).map(([k, u]) => [k, u * c])), p.name);
      } else if (b.dataset.o !== undefined) {
        const p = ownPresets[+b.dataset.o];
        if (p) opts.apply(new Map(Object.entries(p.bets).map(([k, v]) => [k, Number(v)])), p.name);
      } else if (b.dataset.del !== undefined) {
        if (!b.classList.contains('sure')) {                 // pierwsze kliknięcie – potwierdzenie
          b.classList.add('sure'); b.textContent = 'Usuń?';
          setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.textContent = '×'; } }, 2500);
          return;
        }
        const p = ownPresets[+b.dataset.del];
        try { ownPresets = (await api('/roulette/presets/delete', { name: p.name })).presets; draw(); toast(`Usunięto preset „${p.name}”`, 'ok'); }
        catch (err) { toast(err.message, 'err'); }
      }
    });
    $('[data-ps="save"]', host).onclick = () => {
      if (!requireLogin()) return;
      const bets = opts.getBets();
      const total = [...bets.values()].reduce((a, v) => a + v, 0);
      if (!total) return toast('Najpierw postaw żetony na stole – zapiszesz ich układ', 'err');
      App.openModal({
        title: 'Zapisz układ jako preset', icon: I.roulette,
        body: `<p class="muted" style="margin-top:0">Zapisujesz ${bets.size} ${bets.size === 1 ? 'pole' : bets.size < 5 ? 'pola' : 'pól'} za łącznie <b>${fmt(total)} ŻK</b>.
          Preset postawi dokładnie te kwoty. Ta sama nazwa nadpisze stary preset.</p>
          <form id="ps-form"><div class="field"><label for="ps-name">Nazwa</label><input class="input" id="ps-name" maxlength="24" required placeholder="np. Moje szczęśliwe"></div>
          <button class="btn btn-green btn-block" type="submit">Zapisz preset</button></form>`,
        onMount(m, close) {
          $('#ps-form', m).onsubmit = async (ev) => {
            ev.preventDefault();
            try {
              ownPresets = (await api('/roulette/presets/save', { name: $('#ps-name', m).value, bets: Object.fromEntries(bets) })).presets;
              close(); draw(); toast('Preset zapisany', 'ok');
            } catch (err) { toast(err.message, 'err'); }
          };
        },
      });
    };
  }

  Object.assign(Games, { createWheel, createWheel3D, createWheelThree, boardHtml, boardHint, labelBet, wireBoard, presetPanel });
})();
