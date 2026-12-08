/* Diabełskie Kasyno – gry wieloosobowe: ruletka na żywo, crash, giełda i blackjack przy stole.
   Rundy prowadzi baza według własnego zegara; strona co chwilę pobiera stan stołu. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, amt, esc, nk, $, $$, route, onLeave, setUser, requireLogin, state } = App;
  const G = Games;
  const fmtX = (m) => Number(m).toFixed(2).replace('.', ',') + '×';

  // ── zegar bazy (żeby wszyscy widzieli te same odliczania) ──
  let clockOffset = 0;
  const srvNow = () => Date.now() + clockOffset;
  async function fetchState(path, body) {
    const sent = Date.now();
    const r = await api(path, body);
    if (r && r.now) clockOffset = r.now - Math.round((sent + Date.now()) / 2);
    return r;
  }
  /** Odświeża saldo w nagłówku tylko, gdy się zmieniło. */
  function syncUser(u) {
    if (u && state.user && (u.balance !== state.user.balance || u.wagered !== state.user.wagered || u.approved !== state.user.approved
      || JSON.stringify(u.tokens || {}) !== JSON.stringify(state.user.tokens || {}))) setUser(u);
  }
  /** Powtarzane pobieranie stanu; kończy się po opuszczeniu strony. */
  function poller(fn, interval, onError) {
    let stopped = false, timer = 0, fails = 0;
    const run = async () => {
      if (stopped) return;
      if (!document.hidden) {
        try { await fn(); fails = 0; } catch (e) { fails++; if (onError && fails >= 2) onError(e); }
      }
      if (!stopped) timer = setTimeout(run, typeof interval === 'function' ? interval() : interval);
    };
    run();
    onLeave(() => { stopped = true; clearTimeout(timer); });
    return () => { clearTimeout(timer); run(); };       // natychmiastowe odświeżenie
  }
  const secs = (ms) => Math.max(0, Math.ceil(ms / 1000));
  /** Komunikat w polu statusu, gdy gra nie może połączyć się z bazą. */
  const connError = (el) => (e) => {
    if (!el) return;
    el.innerHTML = `<b class="neg">Brak połączenia z grą.</b> ${esc(e.message)}`;
  };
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
  /** Koło ruletki w 3D (CSS 3D): prawdziwa misa – wysoki drewniany tor kulki, pochyły zjazd z odbijaczami,
      wirnik z polami numerów, zagłębione kieszenie z przegródkami i stożek z krzyżakiem pośrodku.
      Kulka toczy się po torze, zjeżdża w dół i wpada do kieszeni; kamera krąży i najeżdża na nią. */
  function wheel3d(root, wheel) {
    const vw = $('#lr-wheelview', root), views = $('#lr-views', root), boardView = $('#lr-boardview', root);
    const world = $('#w3-world', root), ballEl = $('#w3-ball', root), shadowEl = $('#w3-shadow', root);
    const statG = $('#w3-static', root), rotor = $('#w3-rotor', root), table = $('#w3-table', root);
    const reveal = $('#w3-reveal', root), caption = $('#w3-caption', root);
    const N = 72, P = 37, SEG = 360 / P;
    // wysokości i promienie (ułamki promienia koła): tor u góry, zjazd, pola numerów, dno kieszeni, stożek
    const ZT = 0.16, ZR = 0.03, ZP = -0.055, ZF = 0.005, ZC = 0.14, ZTAB = -0.13;
    const R_TR = 0.84, R_RING = 0.8, R_PK = 0.69, R_IN = 0.56, R_TOP = 0.12, R_BALL = 0.037;
    const ease = (x) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
    const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const light = (a) => 0.38 + 0.62 * (0.5 - 0.5 * Math.cos(((a - 25) * Math.PI) / 180));   // światło z przodu, z lewej
    /** Wysokość powierzchni misy w odległości r od środka (tor → zjazd → pola → kieszeń). */
    const zSurf = (r) => (r >= R_TR ? ZT : r >= R_RING ? ZR + ((ZT - ZR) * (r - R_RING)) / (R_TR - R_RING)
      : ZR + (ZP - ZR) * smooth(R_PK + 0.012, R_PK - 0.02, r));
    let D = 0, Rr = 0, on = false, raf = 0, alive = true, t0 = 0, offAt = 0, last = 0, landed = false;
    const cam = { tilt: 12, yaw: -75, zoom: 0.45, fx: 0, fy: 0, ty: -40 };
    const BASE = { tilt: 54, yaw: -14, zoom: 1, ty: 0 };

    /** Pierścień z N paneli: górna krawędź na (r1, z1), dolna na (r2, z2) – ściana, stożek albo pochylnia. */
    function ring(cls, n, r1, z1, r2, z2, style = () => '', off = 0) {
      const L = Math.hypot(r1 - r2, z2 - z1) * Rr;
      const th = (Math.atan2(z2 - z1, r1 - r2) * 180) / Math.PI;
      const w1 = (2 * Math.PI * r1 * Rr) / n + 1.2, w2 = (2 * Math.PI * r2 * Rr) / n + 1.2, w = Math.max(w1, w2);
      const clip = Math.abs(w1 - w2) > 0.6 ? `clip-path:polygon(${((w - w1) / 2).toFixed(2)}px 0,${((w + w1) / 2).toFixed(2)}px 0,${((w + w2) / 2).toFixed(2)}px 100%,${((w - w2) / 2).toFixed(2)}px 100%);` : '';
      return Array.from({ length: n }, (_, i) => {
        const a = (i * 360) / n + off;
        return `<i class="${cls}" style="width:${w.toFixed(2)}px;height:${L.toFixed(2)}px;margin-left:${(-w / 2).toFixed(2)}px;${clip}transform:rotateZ(${a}deg) translate3d(0,${(-r1 * Rr).toFixed(2)}px,${(z1 * Rr).toFixed(2)}px) rotateX(${th.toFixed(2)}deg);${style(i, a)}"></i>`;
      }).join('');
    }
    /** Płaski pierścień z canvasa na wysokości z. */
    function disc(cls, z, draw) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const S = Math.min(2048, Math.round(D * dpr * 1.5)), R = S / 2;
      const c = document.createElement('canvas');
      c.width = c.height = S;
      const g = c.getContext('2d');
      g.translate(R, R);
      draw(g, R);
      c.className = cls;
      c.style.cssText = `width:${D}px;height:${D}px;margin:${-D / 2}px 0 0 ${-D / 2}px;transform:translateZ(${(z * Rr).toFixed(2)}px)`;
      return c;
    }
    const annulus = (g, R, r1, r2) => { g.beginPath(); g.arc(0, 0, R * r1, 0, Math.PI * 2); g.arc(0, 0, R * r2, 0, Math.PI * 2, true); };

    function build() {
      const w = views.clientWidth || 600, h = Math.max(views.clientHeight, 320);
      const d = Math.round(Math.max(220, Math.min(w * 0.78, h * 1.12, 480)));
      if (d === D) return;
      D = d; Rr = D / 2;
      world.style.setProperty('--d', `${D}px`);
      table.style.transform = `translateZ(${(ZTAB * Rr).toFixed(1)}px)`;
      const colOf = (i) => { const n = G.WHEEL[i]; return n === 0 ? 'green' : App.colorOf(n); };
      const BAND = { green: '#16a35c', red: '#d81f45', black: '#1d242b' }, PK = { green: '#0b6e3c', red: '#8f0f29', black: '#0d1115' };

      // ── część nieruchoma ──
      statG.innerHTML = [
        ring('w3-wall', N, 1, ZT, 1, ZTAB, (i, a) => `filter:brightness(${light(a).toFixed(2)})`),                    // zewnętrzna ściana obudowy
        ring('w3-lipp', N, 1, ZT, 1, ZT + 0.035, (i, a) => `filter:brightness(${(0.55 + 0.45 * light(a + 180)).toFixed(2)})`),   // kant obudowy
        ring('w3-apron', N, R_TR, ZT, R_RING, ZR, (i, a) => `filter:brightness(${(0.45 + 0.55 * light(a + 180)).toFixed(2)})`),   // zjazd z toru do wirnika
        ring('w3-inner', P, R_IN, ZP, R_IN, ZF, (i, a) => `filter:brightness(${(0.5 + 0.5 * light(a + 180)).toFixed(2)})`),     // wewnętrzna ścianka kieszeni
        ring('w3-cone', 48, R_IN, ZF, R_TOP, ZC, (i, a) => `filter:brightness(${light(a).toFixed(2)})`),                       // stożek
        // odbijacze (romby) na zjeździe
        Array.from({ length: 8 }, (_, k) => {
          const a = k * 45 + 22.5, th = (Math.atan2(ZR - ZT, R_TR - R_RING) * 180) / Math.PI, L = Math.hypot(R_TR - R_RING, ZT - ZR) * Rr;
          return `<b class="w3-dia" style="width:${(0.05 * Rr).toFixed(1)}px;height:${(0.08 * Rr).toFixed(1)}px;margin-left:${(-0.025 * Rr).toFixed(1)}px;transform:rotateZ(${a}deg) translate3d(0,${(-R_TR * Rr).toFixed(1)}px,${(ZT * Rr).toFixed(1)}px) rotateX(${th.toFixed(1)}deg) translate3d(0,${(L * 0.3).toFixed(1)}px,1.5px)"></b>`;
        }).join(''),
        `<b class="w3-spindle" id="w3-spindle"></b>`,
      ].join('');
      statG.prepend(disc('w3-flat', ZT, (g, R) => {                                                                     // obudowa i tor kulki
        let gr = g.createRadialGradient(0, 0, R * 0.92, 0, 0, R);
        gr.addColorStop(0, '#5a3418'); gr.addColorStop(0.55, '#9a6230'); gr.addColorStop(1, '#3a1e0a');
        g.fillStyle = gr; annulus(g, R, 1, 0.93); g.fill();
        gr = g.createRadialGradient(0, 0, R * R_TR, 0, 0, R * 0.93);
        gr.addColorStop(0, '#1a100a'); gr.addColorStop(0.5, '#4e301b'); gr.addColorStop(1, '#24150b');
        g.fillStyle = gr; annulus(g, R, 0.93, R_TR); g.fill();
        g.strokeStyle = '#d6b05a'; g.lineWidth = R * 0.012; g.beginPath(); g.arc(0, 0, R * 0.93, 0, Math.PI * 2); g.stroke();
        gr = g.createLinearGradient(-R, -R, R, R);                                                                     // odblask lakieru
        gr.addColorStop(0, 'rgba(255,255,255,.16)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,.25)');
        g.fillStyle = gr; annulus(g, R, 1, R_TR); g.fill();
      }));
      const top = disc('w3-flat', ZC, (g, R) => {                                                                        // czubek stożka
        const gr = g.createRadialGradient(-R * 0.04, -R * 0.05, R * 0.01, 0, 0, R * R_TOP);
        gr.addColorStop(0, '#fff1b8'); gr.addColorStop(0.6, '#d8a845'); gr.addColorStop(1, '#8a5f1c');
        g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R * (R_TOP + 0.004), 0, Math.PI * 2); g.fill();
      });
      statG.appendChild(top);

      // ── wirnik (obraca się) ──
      rotor.innerHTML = [
        ring('w3-pwall', P, R_PK, ZR, R_PK, ZP, (i) => `background:linear-gradient(180deg,${BAND[colOf(i)]},${PK[colOf(i)]} 60%,#05080a)`, 0),   // ścianka kieszeni pod polem numeru
        // przegródki między kieszeniami
        Array.from({ length: P }, (_, i) => `<b class="w3-fret" style="width:${((ZF - ZP) * Rr).toFixed(2)}px;height:${((R_PK - R_IN) * Rr).toFixed(2)}px;transform:rotateZ(${(i * SEG - SEG / 2).toFixed(3)}deg) translate3d(0,${(-R_PK * Rr).toFixed(2)}px,${(ZF * Rr).toFixed(2)}px) rotateY(90deg)"></b>`).join(''),
        // krzyżak na stożku
        Array.from({ length: 4 }, (_, k) => {
          const r1 = 0.4, z1 = ZF + ((ZC - ZF) * (R_IN - r1)) / (R_IN - R_TOP) + 0.012;
          const th = (Math.atan2(ZC + 0.012 - z1, r1 - R_TOP) * 180) / Math.PI, L = Math.hypot(r1 - R_TOP, ZC + 0.012 - z1) * Rr, bw = 0.035 * Rr;
          return `<b class="w3-spoke" style="width:${bw.toFixed(1)}px;height:${L.toFixed(1)}px;margin-left:${(-bw / 2).toFixed(1)}px;transform:rotateZ(${k * 90}deg) translate3d(0,${(-r1 * Rr).toFixed(1)}px,${(z1 * Rr).toFixed(1)}px) rotateX(${th.toFixed(1)}deg)"></b>
            <b class="w3-knob" style="width:${(0.075 * Rr).toFixed(1)}px;height:${(0.075 * Rr).toFixed(1)}px;margin:${(-0.0375 * Rr).toFixed(1)}px 0 0 ${(-0.0375 * Rr).toFixed(1)}px;transform:rotateZ(${k * 90}deg) translate3d(0,${(-r1 * Rr).toFixed(1)}px,${(z1 * Rr + 1).toFixed(1)}px) rotateX(${th.toFixed(1)}deg)"></b>`;
        }).join(''),
      ].join('');
      rotor.prepend(disc('w3-flat', ZP, (g, R) => {                                                                     // dno kieszeni
        G.WHEEL.forEach((n, i) => {
          const a0 = -Math.PI / 2 + ((i - 0.5) * 2 * Math.PI) / P, a1 = a0 + (2 * Math.PI) / P;
          g.fillStyle = PK[colOf(i)];
          g.beginPath(); g.arc(0, 0, R * (R_PK + 0.01), a0, a1); g.arc(0, 0, R * (R_IN - 0.01), a1, a0, true); g.closePath(); g.fill();
        });
        const gr = g.createRadialGradient(0, 0, R * R_IN, 0, 0, R * R_PK);                                            // cień przy ściankach
        gr.addColorStop(0, 'rgba(0,0,0,.45)'); gr.addColorStop(0.35, 'rgba(0,0,0,0)'); gr.addColorStop(0.7, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.55)');
        g.fillStyle = gr; annulus(g, R, R_PK + 0.01, R_IN - 0.01); g.fill();
      }));
      rotor.appendChild(disc('w3-flat', ZR, (g, R) => {                                                                  // pola z numerami
        G.WHEEL.forEach((n, i) => {
          const a0 = -Math.PI / 2 + ((i - 0.5) * 2 * Math.PI) / P, a1 = a0 + (2 * Math.PI) / P;
          g.fillStyle = BAND[colOf(i)];
          g.beginPath(); g.arc(0, 0, R * R_RING, a0, a1); g.arc(0, 0, R * R_PK, a1, a0, true); g.closePath(); g.fill();
          g.save(); g.rotate(a0 + Math.PI / P + Math.PI / 2);
          g.fillStyle = '#fff'; g.font = `700 ${Math.round(R * 0.068)}px Rubik, Arial, sans-serif`;
          g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(String(n), 0, -R * ((R_RING + R_PK) / 2));
          g.restore();
          g.strokeStyle = '#e2bf68'; g.lineWidth = R * 0.006;
          const cs = Math.cos(a0), sn = Math.sin(a0);
          g.beginPath(); g.moveTo(cs * R * R_PK, sn * R * R_PK); g.lineTo(cs * R * R_RING, sn * R * R_RING); g.stroke();
        });
        g.strokeStyle = '#e2bf68'; g.lineWidth = R * 0.012;
        g.beginPath(); g.arc(0, 0, R * (R_PK + 0.004), 0, Math.PI * 2); g.stroke();
        g.lineWidth = R * 0.008; g.beginPath(); g.arc(0, 0, R * (R_RING - 0.004), 0, Math.PI * 2); g.stroke();
      }));
    }

    function frame(now) {
      if (!alive) return;
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      const t = now - t0;
      const b = wheel.ball(now), p = wheel.progress(now);
      // cel kamery: wjazd (pierwsza sekunda), powolne krążenie, a przy wpadaniu kulki do kieszeni – najazd na nią
      const intro = ease(t / 1100);
      const w = landed ? 1 : p === null ? 0 : smooth(0.64, 0.93, p);   // najazd dopiero, gdy kulka schodzi z toru
      const target = {
        tilt: 12 + (BASE.tilt - 12) * intro + w * 9,
        yaw: -75 + (BASE.yaw + 75) * intro + Math.max(0, t - 1100) * 0.0035,
        zoom: 0.45 + (BASE.zoom - 0.45) * intro + (p || 0) * 0.08 + w * 0.85 * Math.min(1, D / 420),
        ty: -40 * (1 - intro),
        fx: b ? b.x * (D / 2) * w : 0,
        fy: b ? b.y * (D / 2) * w : 0,
      };
      if (offAt) {                                       // wyjazd: oddalenie i zanik
        const o = ease((now - offAt) / 650);
        target.zoom = cam.zoom * (1 - o) + 0.5 * o; target.tilt = cam.tilt * (1 - o) + 18 * o;
        if (now - offAt > 700) { stop(); return; }
      }
      const k = t < 1100 && !offAt ? 1 : 1 - Math.exp(-dt * 5);   // wygładzanie – drgania kulki nie trzęsą kamerą
      for (const key of Object.keys(target)) cam[key] += (target[key] - cam[key]) * (key === 'fx' || key === 'fy' || key === 'zoom' ? k : 1);
      world.style.transform = `translateY(${cam.ty}px) rotateX(${cam.tilt}deg) rotateZ(${cam.yaw}deg) scale3d(${cam.zoom},${cam.zoom},${cam.zoom}) translate3d(${-cam.fx}px,${-cam.fy}px,0)`;
      rotor.style.transform = `rotateZ(${wheel.angle()}rad)`;
      const bill = `rotateZ(${-cam.yaw}deg) rotateX(${-cam.tilt}deg)`;   // zwrócone do kamery
      const sp = $('#w3-spindle', statG), ss = 0.075 * Rr;
      if (sp) sp.style.cssText = `width:${ss}px;height:${ss}px;margin:${-ss / 2}px 0 0 ${-ss / 2}px;transform:translate3d(0,0,${(ZC * Rr + ss * 0.42).toFixed(1)}px) ${bill}`;
      if (b) {
        const d = R_BALL * D, z = zSurf(b.r) * Rr;      // średnica kulki, wysokość podłoża pod nią
        const x = b.x * Rr, y = b.y * Rr;
        ballEl.style.cssText = `width:${d}px;height:${d}px;margin:${-d / 2}px 0 0 ${-d / 2}px;opacity:1;transform:translate3d(${x}px,${y}px,${z + d * 0.53}px) ${bill}`;
        shadowEl.style.cssText = `width:${d * 1.3}px;height:${d * 1.3}px;margin:${-d * 0.65}px 0 0 ${-d * 0.65}px;opacity:1;transform:translate3d(${x + d * 0.18}px,${y + d * 0.22}px,${z + 0.6}px)`;
      } else { ballEl.style.opacity = 0; shadowEl.style.opacity = 0; }
      raf = requestAnimationFrame(frame);
    }
    function stop() {
      cancelAnimationFrame(raf); raf = 0; offAt = 0;
      wheel.pause(true);
    }
    const ro = new ResizeObserver(() => { if (on) build(); });
    ro.observe(views);
    wheel.pause(true);

    return {
      /** Zamknięcie zakładów: baner, plansza odjeżdża w głąb, wjeżdża koło. */
      show() {
        if (on) return;
        on = true; landed = false; offAt = 0;
        build();
        Object.assign(cam, { tilt: 12, yaw: -75, zoom: 0.45, fx: 0, fy: 0, ty: -40 });
        boardView.classList.add('away');
        views.classList.remove('banner'); void views.offsetWidth; views.classList.add('banner');
        vw.classList.add('on');
        reveal.className = 'w3-reveal'; reveal.innerHTML = '';
        caption.classList.add('on');
        t0 = performance.now() + 450; last = 0;            // kamera rusza, gdy plansza już odjeżdża
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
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
      /** Powrót na planszę. */
      hide() {
        if (!on) return;
        on = false;
        vw.classList.remove('on');
        views.classList.remove('banner');
        boardView.classList.remove('away');
        caption.classList.remove('on');
        offAt = performance.now();
        if (!raf) stop();
      },
      destroy() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); },
    };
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
            <div class="chips" id="chips">${G.CHIPS.map((c) => `<button class="chip-btn" data-v="${c.v}" style="--chip-c:${c.c}">${G.shortAmt(c.v)}</button>`).join('')}</div>
          </div>
          <div class="stat-pill"><span class="muted">Moje zakłady w rundzie</span><span id="lr-mine">${amt(0)}</span></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button class="btn btn-sm" id="lr-double">2× moje zakłady</button>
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
          <div class="lr-views" id="lr-views">
            <div class="lr-banner" id="lr-banner">Zakłady zamknięte</div>
            <div class="lr-boardview" id="lr-boardview">
              <div class="board-scroll"><div class="board" id="board">${G.boardHtml()}</div></div>
              <p class="board-hint dim"><span class="hint-mouse">Lewy przycisk – postaw żeton · <b>prawy przycisk – zdejmij ostatni żeton z pola</b></span><span class="hint-touch">Stuknij – postaw żeton · <b>przytrzymaj palec – zdejmij ostatni żeton z pola</b></span></p>
              <div class="chip-legend"><span><i class="lg mine"></i>Twoje żetony</span><span><i class="lg other"></i>Żetony innych graczy</span></div>
            </div>
            <div class="lr-wheelview" id="lr-wheelview" aria-hidden="true">
              <div class="w3-scene"><div class="w3-world" id="w3-world">
                <div class="w3-table" id="w3-table"></div>
                <div class="w3-g" id="w3-static"></div>
                <div class="w3-g" id="w3-rotor"></div>
                <div class="w3-shadow" id="w3-shadow"></div>
                <div class="w3-ball" id="w3-ball"></div>
                <div class="wheel-wrap w3-disc" id="wheel-wrap"><canvas id="wheel"></canvas></div>
              </div></div>
              <div class="w3-caption" id="w3-caption">Kręcimy…</div>
              <div class="w3-reveal" id="w3-reveal"></div>
            </div>
          </div>
        </div>
      </div>
      ${G.gameFooter('Ruletka na żywo', 'live_roulette', ' (łącznie w rundzie)')}`;

    const wheel = G.createWheel($('#wheel'), $('#wheel-wrap'), { ball3d: true });
    let alive = true;
    const view3d = wheel3d(view, wheel);
    onLeave(() => { alive = false; wheel.destroy(); view3d.destroy(); });
    const board = $('#board'), stage = $('#lr-stage');
    let st = null, spunRound = null, landedRound = null, poppedRound = null, backRound = null, histKey = '';
    const pending = new Map();
    const chipStack = new Map();          // pole → kolejne żetony położone w tej rundzie (do zdejmowania prawym przyciskiem)
    let sendTimer = 0, sending = false;

    let chip = G.store.get('chip', 100);
    if (!G.CHIPS.some((c) => c.v === chip)) chip = 100;
    const drawChipBtns = () => $$('#chips .chip-btn').forEach((b) => b.classList.toggle('active', +b.dataset.v === chip));
    $$('#chips .chip-btn').forEach((b) => (b.onclick = () => { chip = +b.dataset.v; G.store.set('chip', chip); drawChipBtns(); }));
    drawChipBtns();

    const mineConfirmed = () => (st?.bets || []).filter((b) => b.mine).reduce((a, b) => a + b.amount, 0);
    const pendingSum = () => [...pending.values()].reduce((a, b) => a + b, 0);
    const bettingLeft = () => (st && st.phase === 'betting' ? st.roundStart + st.betMs - srvNow() : 0);

    function drawBoard() {
      const agg = new Map();               // klucz → { mine, others, names[] }
      for (const b of st?.bets || []) {
        const k = betKey(b);
        const a = agg.get(k) || { mine: 0, others: 0, names: [] };
        if (b.mine) a.mine += b.amount; else { a.others += b.amount; a.names.push(`${b.username}: ${fmt(b.amount)}`); }
        agg.set(k, a);
      }
      for (const [k, v] of pending) {
        const a = agg.get(k) || { mine: 0, others: 0, names: [] };
        a.pend = (a.pend || 0) + v;
        agg.set(k, a);
      }
      $$('[data-k]', board).forEach((el) => {
        const a = agg.get(el.dataset.k);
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
      $('#lr-mine').innerHTML = amt(mineConfirmed() + pendingSum());
    }

    function drawStatus() {
      if (!st) return;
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
    }
    const statusTimer = setInterval(drawStatus, 200);
    onLeave(() => clearInterval(statusTimer));

    function drawResults() {
      const res = st.phase === 'results' && st.results ? st.results : st.lastResults;
      $('#lr-res-title').innerHTML = res ? (res === st.results ? `Wyniki rundy · wypadło ${App.numChip(res.number)}` : `Poprzednia runda · wypadło ${App.numChip(res.number)}`) : 'Wyniki';
      $('#lr-results').innerHTML = res ? resultsList(res.players) : '<div class="empty" style="padding:14px">Wyniki pojawią się po pierwszej rundzie.</div>';
      const key = (st.history || []).join(',');
      if (key !== histKey) {
        const fresh = histKey !== '';
        histKey = key;
        $('#r-last').innerHTML = st.history.length ? st.history.map(App.numChip).join('') : '<span class="muted">Brak</span>';
        if (fresh) $('#r-last').firstElementChild?.classList.add('lr-new');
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
      if (me) G.resultPop(stage, { mult: me.payout / me.bet, payout: me.payout, kind: me.payout > me.bet ? 'win' : me.payout > 0 ? 'push' : 'lose' });
    }
    /** Powrót z koła na planszę – i dopiero wtedy wynik gracza. */
    function backToBoard(roundId) {
      if (!alive || backRound === roundId) return;
      backRound = roundId;
      view3d.hide();
      if (st && st.roundId === roundId && st.number !== null) markBoard(st.number);
      setTimeout(() => { if (alive) popResult(); }, 650);
    }
    function landed(roundId, show = true) {
      if (!alive || !st || st.roundId !== roundId) return;
      landedRound = roundId;
      G.pushRecent(stage, String(st.number), false);
      if (!show) { backToBoard(roundId); return; }
      view3d.reveal(st.number);
      setTimeout(() => { if (alive && st && st.roundId === roundId) backToBoard(roundId); }, 2600);
    }

    let setFair = null;
    function apply(r) {
      const prevRound = st?.roundId;
      st = r;
      (setFair ||= liveExtras(view, 'live_roulette'))(r.fair);
      syncUser(r.user);
      if (prevRound !== undefined && prevRound !== st.roundId) { $$('.win, .lose', board).forEach((c) => c.classList.remove('win', 'lose')); chipStack.clear(); view3d.hide(); }
      drawBoard(); drawStatus(); drawResults();
      // zamknięcie zakładów: plansza odjeżdża, wjeżdża koło 3D; kulka ląduje na koniec fazy kręcenia
      if (st.phase !== 'betting' && st.number !== null && spunRound !== st.roundId) {
        spunRound = st.roundId;
        const rid = st.roundId;
        const remaining = st.roundStart + st.betMs + st.spinMs - 300 - srvNow();
        if (remaining > 2500) {
          view3d.show(remaining);
          wheel.spin(st.number, remaining).then(() => landed(rid));
        } else { wheel.setRest(st.number); landed(rid, false); }
      }
      popResult();
    }

    const refresh = poller(async () => { if (!sending) apply(await fetchState('/live/roulette')); }, 1000, connError($('#lr-status .ls-text')));
    G.buildHotspots(board);
    const ro = new ResizeObserver(() => {
      G.buildHotspots(board);                                   // strefy narysowane od nowa – żetony też
      $$('[data-k]', board).forEach((el) => { el.dataset.chips = ''; });
      if (st) drawBoard();
    });
    ro.observe(board);
    onLeave(() => ro.disconnect());

    async function flush() {
      sendTimer = 0;
      if (!pending.size || sending) return;
      const bets = [...pending].map(([k, v]) => keyToBet(k, v));
      pending.clear();
      sending = true;
      try { apply(await fetchState('/live/roulette/bet', { bets })); } catch (e) { toast(e.message, 'err'); drawBoard(); }
      finally { sending = false; if (pending.size) flush(); }
    }

    function room() {
      const { maxBet } = G.limitsFor('live_roulette');
      const byLimit = Math.round(maxBet * 100) - mineConfirmed() - pendingSum();
      const byBalance = (state.user?.balance ?? 0) - pendingSum();
      return Math.min(byLimit, byBalance);
    }

    board.addEventListener('click', (e) => {
      const el = e.target.closest('[data-k]');
      if (!el || !st) return;
      if (!requireLogin()) return;
      if (st.phase !== 'betting' || bettingLeft() < 800) return toast('Zakłady zamknięte – poczekaj na następną rundę', 'err');
      let a = chip;
      const r = room();
      if (r <= 0) return toast('Nie masz więcej żetonów albo osiągnięto limit stawki w rundzie', 'err');
      a = Math.min(a, r);
      pending.set(el.dataset.k, (pending.get(el.dataset.k) || 0) + a);
      if (!chipStack.has(el.dataset.k)) chipStack.set(el.dataset.k, []);
      chipStack.get(el.dataset.k).push(a);
      Sound.play('chip');
      drawBoard();
      clearTimeout(sendTimer);
      sendTimer = setTimeout(flush, 350);
    });
    // prawy przycisk albo przytrzymanie palcem: zdejmuje ostatni żeton z pola (niewysłany – od razu, wysłany – przez serwer)
    G.longPress(board);
    let removing = false;
    board.addEventListener('contextmenu', async (e) => {
      const el = e.target.closest('[data-k]');
      if (!el) return;
      e.preventDefault();
      if (!st || removing || !requireLogin()) return;
      if (st.phase !== 'betting' || bettingLeft() < 800) return toast('Zakłady zamknięte – nie można zdjąć żetonu', 'err');
      const k = el.dataset.k, stack = chipStack.get(k) || [];
      const p = pending.get(k) || 0;
      if (p > 0) {
        const a = Math.min(stack.length ? stack.pop() : chip, p);
        if (p - a > 0) pending.set(k, p - a); else pending.delete(k);
        Sound.play('chip');
        drawBoard();
        return;
      }
      const mineOn = (st.bets || []).filter((b) => b.mine && betKey(b) === k).reduce((s, b) => s + b.amount, 0);
      if (!mineOn) return;
      const a = Math.min(stack.length ? stack.pop() : chip, mineOn);
      removing = true;
      try { apply(await fetchState('/live/roulette/remove', { bet: keyToBet(k, a) })); Sound.play('chip'); }
      catch (err) { toast(err.message, 'err'); stack.push(a); }
      finally { removing = false; }
    });
    const clearHl = () => $$('.rc.hl', board).forEach((c) => c.classList.remove('hl'));
    board.addEventListener('mouseover', (e) => {
      clearHl();
      const el = e.target.closest('.hs, .rc.outside');
      if (!el) return;
      $$('.rc:not(.outside)', board).forEach((c) => { if (G.covers(el.dataset.k, +c.dataset.k.split(':')[1])) c.classList.add('hl'); });
    });
    board.addEventListener('mouseleave', clearHl);

    $('#lr-clear').onclick = async () => {
      if (!requireLogin() || !st) return;
      pending.clear();
      if (!mineConfirmed()) { drawBoard(); return; }
      try { apply(await fetchState('/live/roulette/clear', {})); toast('Wycofano Twoje zakłady', 'ok'); } catch (e) { toast(e.message, 'err'); }
    };
    G.presetPanel($('#lr-presets'), {
      chip: () => chip,
      getBets() {
        const mine = new Map();
        for (const b of (st?.bets || []).filter((x) => x.mine)) mine.set(betKey(b), (mine.get(betKey(b)) || 0) + b.amount);
        for (const [k, v] of pending) mine.set(k, (mine.get(k) || 0) + v);
        return mine;
      },
      apply(map, name) {
        if (!requireLogin() || !st) return;
        if (st.phase !== 'betting' || bettingLeft() < 800) return toast('Zakłady zamknięte – poczekaj na następną rundę', 'err');
        const sum = [...map.values()].reduce((a, v) => a + v, 0);
        if (sum > room()) return toast('Ten preset przekroczyłby Twoje saldo albo limit stawki w rundzie', 'err');
        for (const [k, v] of map) {
          pending.set(k, (pending.get(k) || 0) + v);
          if (!chipStack.has(k)) chipStack.set(k, []);
          chipStack.get(k).push(v);
        }
        Sound.play('chip');
        drawBoard();
        flush();
        toast(`Postawiono: ${name} (${fmt(sum)} ŻK)`, 'ok');
      },
    });
    $('#lr-double').onclick = () => {
      if (!requireLogin() || !st) return;
      if (st.phase !== 'betting' || bettingLeft() < 800) return toast('Zakłady zamknięte – poczekaj na następną rundę', 'err');
      const mine = new Map();
      for (const b of st.bets.filter((x) => x.mine)) mine.set(betKey(b), (mine.get(betKey(b)) || 0) + b.amount);
      for (const [k, v] of pending) mine.set(k, (mine.get(k) || 0) + v);
      const total = [...mine.values()].reduce((a, b) => a + b, 0);
      if (!total) return toast('Najpierw postaw żetony na stole', 'err');
      if (total > room()) return toast('Podwojenie przekroczyłoby Twoje saldo albo limit stawki', 'err');
      for (const [k, v] of mine) pending.set(k, (pending.get(k) || 0) + v);
      drawBoard();
      flush();
    };
    void refresh;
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
          ${G.betField('cr-bet', G.store.get('bet.crash', 1))}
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
    const canvas = $('#cr-canvas'), ctx = canvas.getContext('2d'), stage = $('#cr-stage');
    let st = null, busy = false, raf = 0, histKey = '', lastRound = null, myPrev = null;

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

    function draw(ms, m, exploded, cashedAt) {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const padL = 56, padR = 24, padT = 24, padB = 34;
      const xMax = Math.max(8000, ms * 1.15);
      const yMax = Math.max(2, m * 1.25, (cashedAt ?? 1) * 1.1);
      const X = (t) => padL + (t / xMax) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - 1) / (yMax - 1)) * (h - padT - padB);
      ctx.font = '600 12px Rubik, Arial, sans-serif';
      ctx.fillStyle = '#7f8ea3'; ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1;
      const ys = niceStep((yMax - 1) / 4);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = 1; v <= yMax + 1e-9; v += ys) { ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke(); ctx.fillText(fmtX(v), padL - 8, Y(v)); }
      const xs = niceStep(xMax / 1000 / 5) * 1000;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let t = 0; t <= xMax; t += xs) ctx.fillText(`${Math.round(t / 1000)}s`, X(t), h - padB + 10);
      if (cashedAt) {
        ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(0,231,1,.7)';
        ctx.beginPath(); ctx.moveTo(padL, Y(cashedAt)); ctx.lineTo(w - padR, Y(cashedAt)); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#00e701'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`Twoja wypłata ${fmtX(cashedAt)}`, padL + 8, Y(cashedAt) - 4);
      }
      if (ms <= 0) return;
      const N = 80;
      ctx.beginPath();
      for (let i = 0; i <= N; i++) { const t = (ms * i) / N; const v = Math.exp(0.00006 * t); if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v)); }
      const hx = X(ms), hy = Y(Math.exp(0.00006 * ms));
      ctx.strokeStyle = exploded ? '#ed4163' : '#f6c544'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
      ctx.lineTo(hx, Y(1)); ctx.lineTo(X(0), Y(1)); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, exploded ? 'rgba(237,65,99,.35)' : 'rgba(246,197,68,.35)'); g.addColorStop(1, 'rgba(246,197,68,0)');
      ctx.fillStyle = g; ctx.fill();
      ctx.font = '30px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(exploded ? '💥' : '😈', hx, hy);
    }

    let lastPh = null, lastCount = null;
    function frame() {
      raf = requestAnimationFrame(frame);
      if (!st) return;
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
      btn.disabled = busy;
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

    let setFair = null;
    function apply(r) {
      st = r;
      (setFair ||= liveExtras(view, 'crash'))(r.fair);
      syncUser(r.user);
      const mine = me();
      // koniec mojej rundy
      if (lastRound === st.round.id && myPrev && myPrev.status === 'active' && mine && mine.status !== 'active') {
        if (mine.status === 'cashed') G.resultPop(stage, { mult: Number(mine.cashout), payout: mine.payout, kind: 'win' });
        else { stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake'); }
      }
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

    // numerujemy zapytania: odpowiedź starsza niż już pokazana (np. odświeżenie wysłane przed wypłatą) jest pomijana
    let reqNo = 0, appliedNo = 0;
    const load = async (path, body) => { const n = ++reqNo; const r = await fetchState(path, body); if (n > appliedNo) { appliedNo = n; apply(r); } };
    poller(async () => { if (!busy) await load('/live/crash'); }, () => (phase() === 'flying' ? 350 : 1000), (e) => {
      multEl.textContent = '—'; multEl.className = 'cr-mult wait';
      subEl.innerHTML = `<b>Brak połączenia z grą.</b> ${esc(e.message)}`; subEl.className = 'cr-sub bad';
    });
    const btnTimer = setInterval(() => { if (!busy) setBtn(); }, 250);
    onLeave(() => clearInterval(btnTimer));

    async function act(a) {
      if (busy || !requireLogin() || !st) return;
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
  route('stock', (view) => {
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div id="sx-pos-card" class="sx-card" hidden></div>
          ${G.betField('sx-bet', G.store.get('bet.stock', 1))}
          <div class="sx-auto">
            <div class="label">Auto-sprzedaż <span class="dim">(puste = wyłączona)</span></div>
            <div class="sx-auto-row">
              <div class="input-wrap"><span class="prefix pos" style="font-weight:800">▲</span><input class="input" id="sx-tp" type="number" inputmode="decimal" min="1" max="100000" step="1" placeholder="zysk" value="${esc(G.store.get('stock.tp', ''))}"><span class="suffix muted" style="font-weight:700">%</span></div>
              <div class="input-wrap"><span class="prefix neg" style="font-weight:800">▼</span><input class="input" id="sx-sl" type="number" inputmode="decimal" min="1" max="99" step="1" placeholder="strata" value="${esc(G.store.get('stock.sl', ''))}"><span class="suffix muted" style="font-weight:700">%</span></div>
            </div>
            <button class="btn btn-ghost btn-sm btn-block" id="sx-auto-save" style="display:none">Zmień auto-sprzedaż</button>
          </div>
          <button class="btn btn-orange btn-lg btn-block" id="sx-sell" style="display:none"></button>
          <div class="sx-btns">
            <button class="btn btn-green btn-lg btn-block" id="sx-buy" disabled>${I.chart}Kup akcje</button>
            <button class="btn btn-lg" id="sx-half" style="display:none">Sprzedaj połowę</button>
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
      ${G.gameFooter('Diabelska Giełda', 'stock')}`;

    const getBet = G.wireBet(view, 'sx-bet', 'stock');
    const buyBtn = $('#sx-buy'), sellBtn = $('#sx-sell'), halfBtn = $('#sx-half');
    const priceEl = $('#sx-price'), subEl = $('#sx-sub'), chgEl = $('#sx-chg'), centerEl = $('#sx-center');
    const tpIn = $('#sx-tp'), slIn = $('#sx-sl'), autoSave = $('#sx-auto-save'), posCard = $('#sx-pos-card');
    const canvas = $('#sx-canvas'), ctx = canvas.getContext('2d'), stage = $('#sx-stage');
    let st = null, ticks = [], round = null, busy = false, raf = 0, shown = 0, histKey = '';
    let crashView = null;          // { ticks, price, at } – ostatnia runda do pokazania krachu
    let myCost = null;             // ile miałem w akcjach w poprzednim stanie (do komunikatu o krachu)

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
      const padT = Math.min(h * 0.45, head ? head.offsetTop + head.offsetHeight + 14 : 140);
      const dur = Math.max(30000, (tEnd - t0) * 1.12);
      const X = (t) => padL + ((t - t0) / dur) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - lo) / (hi - lo)) * (h - padT - padB);
      ctx.font = '600 12px Rubik, Arial, sans-serif'; ctx.lineWidth = 1;
      const ys = niceStep((hi - lo) / 4);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = Math.ceil(lo / ys) * ys; v <= hi + 1e-9; v += ys) {
        ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke();
        ctx.fillStyle = '#7f8ea3'; ctx.fillText(v.toFixed(ys < 1 ? 1 : 0).replace('.', ','), padL - 8, Y(v));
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
      const col = showCrash ? '#ff3b55' : up ? '#3dff8a' : '#ff5a78';
      ctx.save();
      ctx.beginPath(); ctx.rect(padL, 0, w - padL - padR, h); ctx.clip();
      ctx.beginPath();
      T.forEach(([t, v], i) => { if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v)); });
      ctx.lineTo(X(tEnd), Y(last));
      if (showCrash) ctx.lineTo(X(tEnd) + 4, Y(0));
      ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      ctx.lineTo(X(tEnd), h - padB); ctx.lineTo(X(T[0][0]), h - padB); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, showCrash ? 'rgba(255,59,85,.2)' : up ? 'rgba(61,255,138,.22)' : 'rgba(255,90,120,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fill();
      ctx.restore();
      if (mine) {
        const by = Y(mine.buy);
        ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(255,213,74,.75)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(padL, by); ctx.lineTo(w - padR, by); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#ffd54a'; ctx.font = '700 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(`${mine.buys > 1 ? 'Średni kurs zakupu' : 'Twój zakup'} ${fmtP(mine.buy)}`, padL + 6, by - 4);
      }
      if (showCrash) return;
      const hx = X(tEnd), hy = Y(last);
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
      if (!st) return;
      draw();
      const now = srvNow();
      const crashing = crashView && now - crashView.at < 4500;
      const bet = betting();
      if (wasBetting === true && !bet) Sound.play('launch');
      wasBetting = bet;
      if (crashing) {
        priceEl.textContent = fmtP(crashView.price); priceEl.className = 'cr-mult crashed';
        chgEl.textContent = '';
        setCenter(`<div class="sx-boom">KRACH!</div><div class="dim">przy kursie ${fmtP(crashView.price)}</div>${crashView.lost ? `<div class="sx-lost">Twoje akcje za ${fmt(crashView.lost)} ŻK przepadły</div>` : ''}`);
        return;
      }
      if (bet) {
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
        priceEl.className = `cr-mult ${d >= 0 ? 'up' : 'down'}`;
        chgEl.textContent = `${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(2).replace('.', ',')}%`;
        chgEl.className = `st-chg ${d >= 0 ? 'up' : 'down'}`;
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
      buyBtn.disabled = busy || !st;
      label(buyBtn, mine ? 'more' : 'buy', `${I.chart}${mine ? 'Dokup' : 'Kup akcje'} po <b class="v"></b>`);
      setTxt(buyBtn, '.v', fmtP(p));
      sellBtn.style.display = mine ? '' : 'none';
      sellBtn.disabled = busy;
      halfBtn.style.display = !mine || bet ? 'none' : '';
      halfBtn.disabled = busy;
      if (mine) {
        if (bet) { label(sellBtn, 'undo', 'Wycofaj zakup (zwrot <b class="v"></b>&nbsp;ŻK)'); setTxt(sellBtn, '.v', fmt(mine.cost)); }
        else { label(sellBtn, 'sell', 'Sprzedaj wszystko za <b class="v"></b>&nbsp;ŻK'); setTxt(sellBtn, '.v', fmt(mine.value)); }
      }
      const changed = mine && (pctVal(tpIn, 100000) !== (mine.tp == null ? null : Number(mine.tp)) || pctVal(slIn, 99) !== (mine.sl == null ? null : Number(mine.sl)));
      autoSave.style.display = changed ? '' : 'none';
      autoSave.disabled = busy;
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
    function apply(r) {
      const prevRound = round;
      merge(r);
      st = r;
      (setFair ||= liveExtras(view, 'stock'))(r.fair);
      syncUser(r.user);
      const mine = me();
      // krach zabrał moje akcje albo auto-sprzedaż je sprzedała
      if (myCost && !mine && !r.sold && !r.refunded) {
        const t = r.done.find((x) => x.mine && x.auto);
        if (t) G.resultPop(stage, { mult: t.payout / t.bet, payout: t.payout, kind: t.payout >= t.bet ? 'win' : 'push', note: t.auto === 'tp' ? 'Auto-sprzedaż: zysk' : 'Auto-sprzedaż: strata' });
        else if (prevRound !== null && r.round !== prevRound && crashView) { crashView.lost = myCost; Sound.later(250, 'lose'); }
      }
      if (prevRound !== null && r.round !== prevRound && lastRoundSeen !== r.round) Sound.play('bomb');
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

    let reqNo = 0, appliedNo = 0;
    const since = () => (ticks.length ? ticks[ticks.length - 1][0] : 0);
    const load = async (p, body) => { const n = ++reqNo; const r = await fetchState(p, { since: since(), ...body }); if (n > appliedNo) { appliedNo = n; apply(r); } return r; };
    const refresh = poller(async () => { if (!busy) await load('/live/stock'); }, 500, (e) => {
      subEl.innerHTML = `<b>Brak połączenia z giełdą.</b> ${esc(e.message)}`; subEl.className = 'cr-sub bad';
    });
    const timer = setInterval(() => { if (st && !busy) { renderPos(); setBtns(); } }, 250);
    onLeave(() => clearInterval(timer));

    async function act(a) {
      if (busy || !requireLogin() || !st) return;
      busy = true; setBtns();
      try {
        if (a === 'buy') {
          await load('/live/stock/buy', { amount: getBet() / 100, tp: pctVal(tpIn, 100000), sl: pctVal(slIn, 99) });
          Sound.play('chip');
        } else if (a === 'sell' || a === 'half') {
          const r = await load('/live/stock/sell', { part: a === 'half' ? 0.5 : 1 });
          if (r.refunded) toast(`Zakup wycofany – ${fmt(r.refunded)} ŻK wróciło na saldo`, 'ok');
          const s = r.sold;
          if (s) G.resultPop(stage, { mult: s.payout / s.amount, payout: s.payout, kind: s.payout >= s.amount ? 'win' : 'push', note: s.full ? 'Sprzedane' : 'Sprzedana połowa' });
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
      b.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); skipUntil = Date.now() + 1500; act(a); });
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
          ${G.betField('gx-bet', S.get('bet.stock24', 1))}
          <div class="sx-auto">
            <div class="label">Auto-sprzedaż <span class="dim">(puste = wyłączona)</span></div>
            <div class="sx-auto-row">
              <div class="input-wrap"><span class="prefix pos" style="font-weight:800">▲</span><input class="input" id="gx-tp" type="number" inputmode="decimal" min="1" step="1" placeholder="zysk"><span class="suffix muted" style="font-weight:700">%</span></div>
              <div class="input-wrap"><span class="prefix neg" style="font-weight:800">▼</span><input class="input" id="gx-sl" type="number" inputmode="decimal" min="1" max="99" step="1" placeholder="strata"><span class="suffix muted" style="font-weight:700">%</span></div>
            </div>
            <button class="btn btn-ghost btn-sm btn-block" id="gx-auto-save" style="display:none">Zmień auto-sprzedaż</button>
          </div>
          <button class="btn btn-green btn-lg btn-block" id="gx-btn" disabled>Łączenie…</button>
          <div class="gx-note" id="gx-note" hidden></div>
          <div id="gx-port" class="gx-port" hidden></div>
          <p class="dim" style="font-size:13px;margin:0">Giełda czynna 24/7: 8 spółek z 4 rynków, kursy zmieniają się spokojnie – co ok. 15 s o dziesiąte części procenta; duże skoki przynoszą tylko plotki.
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
      refresh();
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
      return `<svg viewBox="0 0 80 24" width="80" height="24" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${v[v.length - 1] >= v[0] ? '#3dff8a' : '#ff5a78'}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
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
    }
    function updateNewsTimes() {
      $$('#gx-news .gx-nt').forEach((el) => { el.textContent = `${secsAgo(Number(el.dataset.at))} temu`; });
    }

    function renderHead() {
      const isIdx = vw === 'WIG';
      $('#gx-tk').textContent = vw;
      $('#gx-name').textContent = isIdx ? 'WIG-Piekło – indeks 8 spółek' : `${names[vw] || ''} · ${GX_MARKETS[quote(vw)?.market] || ''}`;
      if (!st) return;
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
      const padL = w < 500 ? 44 : 58, padR = w < 500 ? 66 : 78, padB = 34;
      const padT = Math.min(h * 0.45, head ? head.offsetTop + head.offsetHeight + 14 : 140);
      const X = (t) => padL + ((t - t0) / (range * 1000)) * (w - padL - padR);
      const Y = (v) => h - padB - ((v - lo) / (hi - lo)) * (h - padT - padB);
      ctx.font = '600 12px Rubik, Arial, sans-serif'; ctx.lineWidth = 1;
      const ys = niceStep((hi - lo) / 4);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = Math.ceil(lo / ys) * ys; v <= hi + 1e-9; v += ys) {
        ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(w - padR, Y(v)); ctx.stroke();
        ctx.fillStyle = '#7f8ea3'; ctx.fillText(v.toFixed(ys < 0.1 ? 2 : ys < 1 ? 1 : 0).replace('.', ','), padL - 8, Y(v));
      }
      const xs = { 60: 15, 300: 60, 900: 180, 3600: 600 }[range] || 60;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let s = 0; s <= range; s += xs) {
        ctx.fillStyle = '#7f8ea3';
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
        ctx.strokeStyle = n.done ? (n.up ? 'rgba(61,255,138,.35)' : 'rgba(255,90,120,.35)') : 'rgba(255,213,74,.45)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, padT - 6); ctx.lineTo(x, h - padB); ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '800 12px Rubik, Arial, sans-serif'; ctx.textBaseline = 'bottom';
        label(x, n.done ? `${n.up ? '▲' : '▼'}${n.size}%` : '?', n.done ? (n.up ? '#3dff8a' : '#ff5a78') : '#ffd54a');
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
      const col = ref ? '#3dff8a' : '#ff5a78';
      ctx.save();
      ctx.beginPath(); ctx.rect(padL, 0, w - padL - padR, h); ctx.clip();
      ctx.beginPath();
      vis.forEach(([t, v], i) => { if (i === 0) ctx.moveTo(X(t), Y(v)); else ctx.lineTo(X(t), Y(v)); });
      ctx.lineTo(X(now), Y(last));
      ctx.strokeStyle = col; ctx.lineWidth = range > 300 ? 2 : 2.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      ctx.lineTo(X(now), h - padB); ctx.lineTo(X(vis[0][0]), h - padB); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, ref ? 'rgba(61,255,138,.22)' : 'rgba(255,90,120,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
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
      ctx.shadowColor = col; ctx.shadowBlur = 14; ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(hx, hy, 5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillRect(w - padR + 4, hy - 11, padR - 8, 22);
      ctx.fillStyle = '#04140a'; ctx.font = '800 12px Rubik, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(fmtP(last), w - padR / 2 + 2, hy + 1);
    }

    let lastTickT = 0;
    function frame() {
      raf = requestAnimationFrame(frame);
      if (!st) return;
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
        priceEl.className = `cr-mult ${d >= 0 ? 'up' : 'down'}`;
        chgEl.textContent = `${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(2).replace('.', ',')}%`;
        chgEl.className = `st-chg ${d >= 0 ? 'up' : 'down'}`;
      }
    }
    raf = requestAnimationFrame(frame);
    onLeave(() => cancelAnimationFrame(raf));

    // ── panel zlecenia i pozycji ──
    function renderSide() {
      const q = st && quote(tsym), p = st && myPos(tsym);
      const conflict = p && p.side !== side;
      // przycisk zlecenia
      const key = `${side}:${tsym}:${p ? 'add' : 'new'}`;
      if (key !== btnKey) {
        btnKey = key;
        btn.className = `btn btn-lg btn-block ${side === 'short' ? 'btn-red' : 'btn-green'}`;
        btn.innerHTML = side === 'short'
          ? `▼ ${p ? 'Dołóż' : 'Graj'} na spadek ${tsym} po <b class="cb-p"></b>`
          : `${I.chart}${p ? 'Dokup' : 'Kup'} ${tsym} po <b class="cb-p"></b>`;
      }
      if (q) btn.querySelector('.cb-p').textContent = fmtP(q.price * (side === 'short' ? 0.995 : 1.005));
      btn.disabled = busy || !st || !!conflict;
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
            <div class="gx-btns"><button class="btn btn-ghost" data-part="0.5">Sprzedaj połowę</button><button class="btn btn-orange" data-part="1">Sprzedaj wszystko</button></div>`;
          posCard.querySelectorAll('[data-part]').forEach((b) => fastBtn(b, () => act('close', Number(b.dataset.part))));
        }
        const d = p.value - p.cost, f = (k) => posCard.querySelector(`[data-f="${k}"]`);
        f('age').textContent = `od ${secsAgo(p.at)}`;
        f('val').textContent = `${fmt(p.value)} ŻK`; f('val').className = `sx-val ${pcls(d)}`;
        f('pl').textContent = `${d >= 0 ? '+' : '−'}${fmt(Math.abs(d))} ŻK · ${pct((p.value / p.cost - 1) * 100)}`; f('pl').className = `sx-pl ${pcls(d)}`;
        f('cost').textContent = `${fmt(p.cost)} ŻK${p.buys > 1 ? ` (${p.buys}×)` : ''}`;
        f('entry').textContent = fmtP(p.entry);
        if (q) f('now').textContent = fmtP(q.price * (p.side === 'short' ? 1.005 : 0.995));
        if (f('liq')) f('liq').textContent = fmtP(p.liq);
        const n0 = (v) => String(Number(v)).replace('.', ',');
        const auto = [p.tp != null ? `+${n0(p.tp)}%` : '', p.sl != null ? `−${n0(p.sl)}%` : ''].filter(Boolean).join(' / ');
        f('auto').textContent = auto || 'wyłączona';
        posCard.querySelectorAll('[data-part]').forEach((b) => { b.disabled = busy; });
      } else cardKey = '';
      const changed = p && (pctVal(tpIn, p.side === 'short' ? 99 : 100000) !== (p.tp == null ? null : Number(p.tp)) || pctVal(slIn, 99) !== (p.sl == null ? null : Number(p.sl)));
      autoSave.style.display = changed ? '' : 'none';
      autoSave.disabled = busy;
      renderPort();
    }

    function renderPort() {
      const ps = mineAll(), el = $('#gx-port');
      el.hidden = !ps.length;
      if (!ps.length) return;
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
            G.resultPop(stage, { mult: t.payout / t.bet, payout: t.payout, kind: t.payout >= t.bet ? 'win' : 'push',
              note: t.auto === 'liq' ? `${sym}: likwidacja` : t.auto === 'tp' ? `${sym}: auto-sprzedaż z zyskiem` : `${sym}: auto-sprzedaż ze stratą` });
          }
        }
      }
      prevMine = now; justClosed.clear();
      syncAuto(false);
      renderQuotes(); renderNews(); renderHead(); renderSide(); renderTab(); renderRecent();
      if (m === 'reset') refresh();
    }

    // numerujemy zapytania: odpowiedź starsza niż już pokazana jest pomijana
    let reqNo = 0, appliedNo = 0;
    const since = () => (ticks.length ? ticks[ticks.length - 1][0] : 0);
    const load = async (p, body) => {
      const n = ++reqNo;
      const r = await fetchState(p, { view: vw, since: since(), ...body });
      if (n > appliedNo) { appliedNo = n; apply(r); }
      return r;
    };
    const refresh = poller(async () => { if (!busy) await load('/live/stock24'); }, 500, (e) => {
      subEl.innerHTML = `<b>Brak połączenia z giełdą.</b> ${esc(e.message)}`; subEl.className = 'cr-sub bad';
    });
    const timer = setInterval(() => { if (st && !busy) { renderSide(); updateNewsTimes(); } }, 1000);
    onLeave(() => clearInterval(timer));

    async function act(a, part) {
      if (busy || !requireLogin() || !st) return;
      busy = true; renderSide();
      try {
        if (a === 'open') {
          const mx = tpMax();
          await load('/live/stock24/open', { sym: tsym, side, amount: getBet() / 100, tp: pctVal(tpIn, mx), sl: pctVal(slIn, 99) });
          Sound.play('chip');
        } else if (a === 'close') {
          const p = myPos(tsym);
          if (!p) return;
          if (part >= 1) justClosed.add(`${p.sym}:${p.side}`);
          const r = await load('/live/stock24/close', { sym: p.sym, side: p.side, part });
          const s = r.sold;
          if (s) G.resultPop(stage, { mult: s.payout / s.amount, payout: s.payout, kind: s.payout >= s.amount ? 'win' : 'push', note: `${s.sym}: ${s.full ? 'sprzedane' : 'sprzedana połowa'}` });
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
          ${G.betField('mb-bet', G.store.get('bet.live_blackjack', 10))}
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
      if (!st) return;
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
    onLeave(() => clearInterval(statusTimer));

    const RES = G.RESULT_TXT;
    const SHORT = { win: 'Wygr.', blackjack: 'BJ', push: 'Remis', lose: 'Przegr.', bust: 'Fura' };   // dla dwóch rąk po splicie
    const STEP = 400;

    function handHtml(s, h, idx, k) {
      const keyId = `${s.seat}-${idx}`;
      const before = shown.hands[keyId] ?? 0;
      const cards = h.cards.map((c, i) => {
        const isNew = i >= before;
        const delay = isNew ? (k.n++) * STEP : 0;
        if (isNew) Sound.later(delay, 'card');
        return G.cardHtml(c, isNew ? 'deal' : '', delay);
      }).join('');
      const resCls = h.result ? (h.result === 'win' || h.result === 'blackjack' ? 'win' : h.result === 'push' ? 'push' : 'lose') : '';
      const active = st.phase === 'playing' && st.turnSeat === s.seat && s.hands.length > 1 && s.activeHand === idx + 1;
      return `<div class="mb-hand ${active ? 'active' : ''}">
        <div class="bj-cards">${cards}</div>
        <div class="bj-total ${resCls}">${h.result ? (s.hands.length > 1 ? SHORT[h.result] : RES[h.result]) + ' · ' : ''}${h.soft && h.total < 21 && !h.result ? `${h.total - 10}/${h.total}` : h.total}</div>
        ${s.hands.length > 1 ? `<div class="mb-hbet">${fmt(h.bet)}${h.doubled ? ' ×2' : ''}</div>` : ''}
      </div>`;
    }

    function draw() {
      // Nowe rozdanie poznajemy po kartach krupiera (numer rundy zmienia się już przy wynikach,
      // więc nie nadaje się do tego – inaczej karty "rozdawały się" drugi raz razem z dźwiękiem).
      const d = st.dealer.cards;
      if (!d.length || d.length < shown.dealer || (shown.d0 && d[0] !== shown.d0)) shown = { dealer: 0, hidden: false, hands: {} };
      shown.d0 = d[0] || null;
      const k = { n: 0 };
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
        const flip = shown.hidden && i === 1 && c !== '??';
        const isNew = i >= shown.dealer || flip;
        const delay = isNew ? (k.n++) * STEP : 0;
        if (isNew) Sound.later(delay, flip ? 'flip' : 'card');
        return G.cardHtml(c, isNew ? (flip ? 'flip' : 'deal') : '', delay);
      }).join('');
      $('#mb-dealer').innerHTML = st.dealer.cards.length
        ? `<div class="bj-cards">${dealerHtml}</div><div class="bj-total">Krupier · ${st.dealer.total}</div>`
        : '<div class="mb-empty-dealer">Krupier czeka na rozdanie</div>';
      seatsEl.innerHTML = seatsHtml.join('');
      shown.dealer = st.dealer.cards.length;
      shown.hidden = st.dealer.cards.includes('??');
      for (const s of st.seats) s.hands.forEach((h, i) => { shown.hands[`${s.seat}-${i}`] = h.cards.length; });
      return k.n * STEP;
    }

    function setButtons() {
      const me = st?.seats.find((s) => s.mine);
      betBtn.disabled = busy || !seated() || !bettingOpen() || !!me?.hasBet;
      betBtn.innerHTML = me?.hasBet ? `${I.spade}Zakład postawiony` : `${I.spade}Postaw zakład`;
      cancelBtn.disabled = busy || !(me?.hasBet && bettingOpen());
      leaveBtn.disabled = busy || !seated() || (me?.hasBet && st.phase === 'playing');
      actBtns.forEach((b) => (b.disabled = busy || !st || !st.actions.includes(b.dataset.a)));
      $('#mb-bet').disabled = !!me?.hasBet;
      $('#mb-hint').innerHTML = seated()
        ? `${I.spade}<span>Siedzisz na miejscu <b>${st.mySeat}</b>. ${me?.hasBet ? 'Zakład przyjęty.' : bettingOpen() ? 'Ustaw stawkę i kliknij <b>Postaw zakład</b>.' : 'Zakład postawisz w następnym rozdaniu.'}</span>`
        : `${I.spade}<span><b>Kliknij wolne miejsce</b> przy stole, aby usiąść.</span>`;
    }

    // Odpowiedzi mogą wrócić w innej kolejności (odpytywanie + ruch gracza). Starszy stan cofnąłby karty
    // i animacja z dźwiękiem rozdania odtworzyłaby się drugi raz – dlatego stosujemy tylko najnowszy.
    let reqNo = 0, appliedNo = 0;
    const load = async (path, body) => {
      const no = ++reqNo;
      const r = await fetchState(path, body);
      if (no > appliedNo) { appliedNo = no; apply(r); }
    };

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
          setTimeout(() => G.resultPop(stage, { mult: mine.payout / bet, payout: mine.payout, kind: mine.payout > bet ? 'win' : mine.payout === bet ? 'push' : 'lose' }), dealWait + 500);
        }
      }
    }

    poller(async () => { if (!busy) await load('/live/blackjack'); }, 1000, connError($('#mb-status .ls-text')));

    async function act(path, body, sound) {
      if (busy) return;
      busy = true; setButtons();
      try { await load(path, body); if (sound) Sound.play(sound); } catch (e) { toast(e.message, 'err'); } finally { busy = false; if (st) setButtons(); }
    }
    seatsEl.addEventListener('click', (e) => {
      const seat = e.target.closest('.mb-seat.joinable');
      if (!seat || !requireLogin()) return;
      act('/live/blackjack/sit', { seat: +seat.dataset.seat }, 'click');
    });
    betBtn.onclick = () => act('/live/blackjack/bet', { amount: getBet() / 100 }, 'chip');
    cancelBtn.onclick = () => act('/live/blackjack/cancel', {});
    leaveBtn.onclick = () => act('/live/blackjack/leave', {});
    actBtns.forEach((b) => (b.onclick = () => act('/live/blackjack/action', { action: b.dataset.a })));
  });
})();
