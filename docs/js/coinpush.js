/* Diabełskie Kasyno – Coin Pusher. Własny automat gracza dla każdego nominału (10 / 100 / 1000 ŻK), stół w perspektywie.
   Położenia monet i nagród trzyma baza (dk_cp_drop liczy fizykę spychania); strona odtwarza dokładnie te ruchy. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, esc, nk, $, $$, route, onLeave, state, setUser, showBalance, requireLogin } = App;
  const G = Games;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const KINDS = [null, 'fire', 'gem', 'cup', 'skull'];
  const ITEMS = {
    fire: { name: 'Płomień', mult: 3 },
    gem: { name: 'Diament', mult: 5 },
    cup: { name: 'Diabelski Puchar', mult: 10 },
    skull: { name: 'Złota Czaszka', mult: 25 },
  };
  const COIN_COL = {        // kolor monety wg nominału: [jasny, średni, ciemny, napis]
    10: ['#f4f7fb', '#b9c3cf', '#6c7787', '#5b6676'],
    100: ['#fff3b0', '#f6c544', '#a8731a', '#8a5a10'],
    1000: ['#ffd0c0', '#ff5a5a', '#8f1022', '#5a0612'],
  };
  // świat jak w bazie: x −1…1 (|x| > 1 – boczna rynna), y 0 (spychacz cofnięty) … 1,7 (przednia krawędź)
  const D = 1.7, R = 0.11, RI = 0.13, PUSH = 0.3, CH = 0.85;
  const PERSP = 1.25;
  const sOf = (yn) => 1 / (1 + (1 - yn) * PERSP);
  const S0 = sOf(0);

  /** Małe obrazki nagród do panelu (SVG). */
  const ITEM_SVG = {
    fire: '<svg viewBox="0 0 24 24"><path d="M12 22a7 7 0 0 0 7-7c0-5-5-6-4-12-4 2-6 5-6 9-1-1-1.5-2-1.5-3C5 11 5 13 5 15a7 7 0 0 0 7 7z" fill="#ff7a1a"/><path d="M12 22a3.5 3.5 0 0 0 3.5-3.5c0-2.5-2.5-3-2-6-2 1-3 2.5-3 4.5-.5-.5-.8-1-.8-1.5-1 1-1.2 2-1.2 3A3.5 3.5 0 0 0 12 22z" fill="#ffd54a"/></svg>',
    gem: '<svg viewBox="0 0 24 24"><path d="M6 4h12l4 6-10 11L2 10z" fill="#5ee7ff"/><path d="M2 10h20L12 21z" fill="#1fa8d6"/><path d="M6 4l3 6 3-6 3 6 3-6" fill="none" stroke="#e8fbff" stroke-width="1"/></svg>',
    cup: '<svg viewBox="0 0 24 24"><path d="M5 3h14v4a7 7 0 0 1-14 0z" fill="#f6c544"/><path d="M10 13h4v4h3v4H7v-4h3z" fill="#d49a1e"/><path d="M5 5H2v2a4 4 0 0 0 4 4M19 5h3v2a4 4 0 0 1-4 4" fill="none" stroke="#f6c544" stroke-width="1.6"/></svg>',
    skull: '<svg viewBox="0 0 24 24"><path d="M12 2a9 9 0 0 0-9 9c0 3 1.5 5 3 6v4h12v-4c1.5-1 3-3 3-6a9 9 0 0 0-9-9z" fill="#ffd54a"/><circle cx="8.5" cy="11" r="2.6" fill="#3a1a00"/><circle cx="15.5" cy="11" r="2.6" fill="#3a1a00"/><path d="M11 15h2l-1 2zM9 19v2M12 19v2M15 19v2" stroke="#3a1a00" stroke-width="1.3" fill="#3a1a00"/></svg>',
  };

  route('coinpush', (view) => {
    const S = G.store;
    // nominał monety = wspólna ostatnia stawka: największy nominał nie większy niż ona i saldo, inaczej najmniejszy (10 ŻK)
    const lastStake = Math.min(G.stake.get() ?? 0, state.user ? state.user.balance / 100 : Infinity);
    let tier = [10, 100, 1000].reduce((best, t) => (t <= lastStake ? t : best), 10);
    view.innerHTML = `
      <div class="game-shell">
        <div class="game-side">
          <div class="cp-jack"><div class="cp-jack-l">Wspólny jackpot</div><div class="cp-jack-v" id="cp-jack">–</div><div class="cp-jack-s dim" id="cp-jack-s"></div></div>
          <div><div class="label">Nominał monety</div>
            <div class="seg cp-tiers" id="cp-tiers">${[10, 100, 1000].map((t) => `<button type="button" data-t="${t}">${t} ŻK</button>`).join('')}</div></div>
          <button class="btn btn-green btn-lg btn-block" id="cp-drop">${I.play}Wrzuć monetę</button>
          <div class="cp-auto"><span class="label" style="margin:0">Auto</span>
            <div class="seg" id="cp-auto">${[10, 25, 50].map((n) => `<button type="button" data-n="${n}">×${n}</button>`).join('')}<button type="button" data-n="0" id="cp-stop">Stop</button></div></div>
          <div class="cp-stats" id="cp-stats"></div>
          <div class="cp-items" id="cp-items"></div>
          <div class="cp-legend">${Object.entries(ITEMS).map(([k, v]) => `<div>${ITEM_SVG[k]}<span>${v.name}</span><b>×${v.mult}</b></div>`).join('')}</div>
          <p class="dim" style="font-size:13px;margin:0">Kliknij nad stołem – moneta wpada <b>dokładnie tam</b>, gdzie celujesz. Spychacz pcha ją do przodu, a ona popycha
            monety, w które trafi, te kolejne i tak dalej. Co wypadnie za <b>przednią krawędź</b>, jest Twoje; za <b>boczną</b> – wpada do rynny kasyna.
            <b>Nagrody</b> (mnożnik × nominał) też trzeba zepchnąć – celuj w ich tor. Przycisk i auto celują w najbliższą krawędzi nagrodę, a gdy jej nie ma – w środek.
            Każdy nominał to osobny automat – stół czeka na Twój powrót. 1% każdej monety idzie do <b>wspólnego jackpotu</b>
            (moneta 1000 ŻK ma 100× większą szansę niż 10 ŻK). Losowe jest tylko lekkie odchylenie monety, nowe nagrody i jackpot (strona Uczciwość);
            przy celowaniu w nagrody automat oddaje ok. 95%.</p>
        </div>
        <div class="game-stage" id="cp-stage">
          <div class="cp-wrap"><canvas id="cp-canvas" aria-label="Stół coin pushera – kliknij, aby wrzucić monetę"></canvas>
            <div class="cp-win" id="cp-win"></div></div>
          <div class="live-results"><div class="label">Ostatnie duże wygrane</div><div id="cp-big"></div></div>
        </div>
      </div>
      ${G.gameFooter('Coin Pusher', 'coinpush')}`;

    const canvas = $('#cp-canvas'), ctx = canvas.getContext('2d'), dropBtn = $('#cp-drop');
    let st = null, table = null, bodies = [], fx = [], L = null, raf = 0, aim = null, face = 0;
    let busy = false, queue = [], autoLeft = 0, autoN = 0, alive = true, session = 0;
    onLeave(() => { alive = false; autoLeft = 0; queue = []; });
    // oprawa 3D (three.js): ten sam stan stołu w 3D, monety na tacy, fontanna jackpotu – bez niej dawny stół 2D
    let GL = null, lastWinFx = 0;
    const cpWrap = $('.cp-wrap', view);
    if (typeof FX !== 'undefined' && FX.level() !== 'off') FX.game('pusher').then((m) => { if (m && alive) { GL = m.createPusher({ wrap: cpWrap, base: canvas, tier }); if (GL) cpWrap.fxPusher = GL; } }).catch(() => {});
    onLeave(() => { GL?.dispose(); GL = null; });
    const gl = () => GL && GL.ok();

    // ── rzut perspektywiczny ──
    function layout() {
      const W = canvas.clientWidth, H = canvas.clientHeight;
      const portrait = H > W * 0.95;
      L = { W, H, cx: W / 2, halfW: W * (portrait ? 0.44 : 0.4), yFront: H * 0.84, yBack: H * 0.33, rail: H * 0.2, title: H * 0.085 };
      L.depth = L.yFront - L.yBack;
      L.touch = matchMedia('(pointer: coarse)').matches;
      L.zPx = L.depth * 0.9;
    }
    function P(x, y, z = 0) {
      const s = sOf(y / D), t = (s - S0) / (1 - S0);
      return { X: L.cx + x * L.halfW * s, Y: L.yBack + L.depth * t - z * L.zPx * s, s };
    }

    // ── ciała na stole ──
    const mk = ([id, k, x, y]) => ({ id, k, x, y, z: 0, a: 1, rot: ((id * 2.399) % 6.28) });
    function setBodies(list) { bodies = (list || []).map(mk); }
    const byId = (id) => bodies.find((b) => b.id === id);
    function loadTable(t) {
      table = t || null;
      setBodies(t ? t.bodies : st?.start);
      fx = [];
      renderSide();
    }

    // ── animacje (tweeny) ──
    const ease = { out: (t) => 1 - (1 - t) ** 3, in: (t) => t * t, lin: (t) => t, io: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2), bounce: (t) => (t < 0.7 ? (t / 0.7) ** 2 : 1 - Math.sin(((t - 0.7) / 0.3) * Math.PI) * 0.08) };
    function tween(o, to, dur, e = 'out', delay = 0) {
      return new Promise((res) => {
        o.tw = { from: { x: o.x, y: o.y, z: o.z, a: o.a }, to: { x: o.x, y: o.y, z: o.z, a: o.a, ...to }, t0: performance.now() + delay, dur, e, res };
      });
    }
    const faceT = { v: 0, tw: null, x: 0, y: 0, z: 0, a: 1 };
    function stepTweens(now) {
      for (const o of [...bodies, ...fx, faceT]) {
        const t = o.tw;
        if (!t || now < t.t0) continue;
        const p = Math.min(1, (now - t.t0) / t.dur), k = ease[t.e](p);
        for (const key of ['x', 'y', 'z', 'a']) o[key] = t.from[key] + (t.to[key] - t.from[key]) * k;
        if (p >= 1) { o.tw = null; t.res(); }
      }
      face = faceT.y;
    }

    // ── rysowanie ──
    function drawCoin(c) {
      const p = P(c.x, c.y, c.z), rx = R * L.halfW * p.s;
      const top = P(c.x, c.y - R, c.z).Y, bot = P(c.x, c.y + R, c.z).Y;
      const ry = Math.max(rx * 0.25, (bot - top) / 2), th = rx * 0.22;
      const [c1, c2, c3, c4] = COIN_COL[tier];
      ctx.globalAlpha = c.a;
      if (c.z > 0.01) {                  // cień spadającej monety
        const sh = P(c.x, c.y, 0);
        ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(sh.X, sh.Y, rx * 0.9, ry * 0.9, 0, 0, 6.29); ctx.fill();
      }
      ctx.fillStyle = c3;
      ctx.beginPath(); ctx.ellipse(p.X, p.Y + th, rx, ry, 0, 0, Math.PI); ctx.lineTo(p.X - rx, p.Y); ctx.ellipse(p.X, p.Y, rx, ry, 0, Math.PI, 0, true); ctx.fill();
      const g = ctx.createRadialGradient(p.X - rx * 0.35, p.Y - ry * 0.45, rx * 0.1, p.X, p.Y, rx * 1.05);
      g.addColorStop(0, c1); g.addColorStop(0.55, c2); g.addColorStop(1, c3);
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(p.X, p.Y, rx, ry, 0, 0, 6.29); ctx.fill();
      ctx.strokeStyle = c4; ctx.lineWidth = Math.max(0.6, rx * 0.08);
      ctx.beginPath(); ctx.ellipse(p.X, p.Y, rx * 0.72, ry * 0.72, 0, 0, 6.29); ctx.stroke();
      if (rx > 9) {                      // trójząb na monecie
        ctx.save(); ctx.translate(p.X, p.Y); ctx.scale(1, ry / rx); ctx.rotate(c.rot || 0);
        ctx.strokeStyle = c4; ctx.lineWidth = rx * 0.09; ctx.lineCap = 'round';
        const k = rx * 0.38;
        ctx.beginPath(); ctx.moveTo(0, k); ctx.lineTo(0, -k * 0.7); ctx.moveTo(-k * 0.6, -k * 0.75); ctx.quadraticCurveTo(-k * 0.55, 0, 0, 0); ctx.quadraticCurveTo(k * 0.55, 0, k * 0.6, -k * 0.75); ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
    function itemShape(t, size) {       // nagroda stojąca na stole, środek podstawy w (0, 0)
      const s = size;
      ctx.lineJoin = 'round';
      if (t === 'fire') {
        const g = ctx.createLinearGradient(0, -s * 1.6, 0, 0); g.addColorStop(0, '#ffd54a'); g.addColorStop(0.5, '#ff7a1a'); g.addColorStop(1, '#d4142e');
        ctx.fillStyle = g; ctx.beginPath();
        ctx.moveTo(0, 0); ctx.bezierCurveTo(-s * 0.9, 0, -s * 0.9, -s * 0.8, -s * 0.3, -s * 1.1); ctx.bezierCurveTo(-s * 0.3, -s * 0.7, -s * 0.05, -s * 0.6, 0, -s * 0.55);
        ctx.bezierCurveTo(-s * 0.1, -s * 1, s * 0.2, -s * 1.3, s * 0.1, -s * 1.7); ctx.bezierCurveTo(s * 0.7, -s * 1.3, s * 0.95, -s * 0.6, s * 0.7, -s * 0.25); ctx.bezierCurveTo(s * 0.6, 0, s * 0.3, 0, 0, 0); ctx.fill();
        ctx.fillStyle = '#fff3b0'; ctx.beginPath(); ctx.ellipse(0, -s * 0.3, s * 0.22, s * 0.3, 0, 0, 6.29); ctx.fill();
      } else if (t === 'gem') {
        ctx.fillStyle = '#1fa8d6'; ctx.beginPath(); ctx.moveTo(-s * 0.8, -s * 0.9); ctx.lineTo(s * 0.8, -s * 0.9); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#5ee7ff'; ctx.beginPath(); ctx.moveTo(-s * 0.5, -s * 1.3); ctx.lineTo(s * 0.5, -s * 1.3); ctx.lineTo(s * 0.8, -s * 0.9); ctx.lineTo(-s * 0.8, -s * 0.9); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = Math.max(1, s * 0.06);
        ctx.beginPath(); ctx.moveTo(-s * 0.3, -s * 0.9); ctx.lineTo(0, 0); ctx.lineTo(s * 0.3, -s * 0.9); ctx.stroke();
      } else if (t === 'cup') {
        const g = ctx.createLinearGradient(-s, 0, s, 0); g.addColorStop(0, '#a8731a'); g.addColorStop(0.45, '#ffe58a'); g.addColorStop(1, '#a8731a');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(-s * 0.55, 0); ctx.lineTo(s * 0.55, 0); ctx.lineTo(s * 0.4, -s * 0.15); ctx.lineTo(s * 0.12, -s * 0.2); ctx.lineTo(s * 0.12, -s * 0.6);
        ctx.quadraticCurveTo(s * 0.8, -s * 0.75, s * 0.8, -s * 1.5); ctx.lineTo(-s * 0.8, -s * 1.5); ctx.quadraticCurveTo(-s * 0.8, -s * 0.75, -s * 0.12, -s * 0.6);
        ctx.lineTo(-s * 0.12, -s * 0.2); ctx.lineTo(-s * 0.4, -s * 0.15); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#d4142e'; ctx.beginPath(); ctx.arc(0, -s * 1.05, s * 0.18, 0, 6.29); ctx.fill();
      } else {
        const g = ctx.createRadialGradient(-s * 0.3, -s * 1.2, s * 0.1, 0, -s * 0.9, s * 1.1); g.addColorStop(0, '#fff3b0'); g.addColorStop(1, '#c8901e');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -s * 1.0, s * 0.75, Math.PI * 0.85, Math.PI * 2.15);
        ctx.lineTo(s * 0.45, -s * 0.05); ctx.lineTo(-s * 0.45, -s * 0.05); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#3a1a00';
        ctx.beginPath(); ctx.ellipse(-s * 0.28, -s * 0.95, s * 0.17, s * 0.2, 0, 0, 6.29); ctx.ellipse(s * 0.28, -s * 0.95, s * 0.17, s * 0.2, 0, 0, 6.29); ctx.fill();
        ctx.beginPath(); ctx.moveTo(0, -s * 0.7); ctx.lineTo(-s * 0.08, -s * 0.55); ctx.lineTo(s * 0.08, -s * 0.55); ctx.fill();
        ctx.fillRect(-s * 0.25, -s * 0.3, s * 0.06, s * 0.2); ctx.fillRect(-s * 0.03, -s * 0.3, s * 0.06, s * 0.2); ctx.fillRect(s * 0.19, -s * 0.3, s * 0.06, s * 0.2);
      }
    }
    function drawItem(it, now) {
      const t = KINDS[it.k], p = P(it.x, it.y, it.z), size = RI * 1.25 * L.halfW * p.s;
      ctx.globalAlpha = it.a;
      const sh = P(it.x, it.y, 0), top = P(it.x, it.y - RI).Y, bot = P(it.x, it.y + RI).Y;
      ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.beginPath(); ctx.ellipse(sh.X, sh.Y, RI * L.halfW * p.s, Math.max(3, (bot - top) / 2), 0, 0, 6.29); ctx.fill();
      const glow = 0.5 + 0.5 * Math.sin(now / 300 + it.id);
      ctx.shadowColor = t === 'gem' ? '#5ee7ff' : t === 'fire' ? '#ff7a1a' : '#ffd54a'; ctx.shadowBlur = 8 + glow * 10;
      ctx.save(); ctx.translate(p.X, p.Y + size * 0.25); itemShape(t, size); ctx.restore();
      ctx.shadowBlur = 0;
      if (size > 9 && it.a > 0.5) {
        ctx.font = `800 ${Math.max(10, size * 0.5)}px Rubik, Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(`×${ITEMS[t].mult}`, p.X, p.Y - size * 1.6);
        ctx.fillStyle = '#fff'; ctx.fillText(`×${ITEMS[t].mult}`, p.X, p.Y - size * 1.6);
      }
      ctx.globalAlpha = 1;
    }
    const quad = (a, b, c, d) => { ctx.beginPath(); ctx.moveTo(a.X, a.Y); ctx.lineTo(b.X, b.Y); ctx.lineTo(c.X, c.Y); ctx.lineTo(d.X, d.Y); ctx.closePath(); ctx.fill(); };
    function drawMachine(now) {
      const { W, H } = L;
      const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#2a0812'); bg.addColorStop(0.5, '#170610'); bg.addColorStop(1, '#0b0408');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      const bl = P(-1.14, -0.5), br = P(1.14, -0.5);
      ctx.fillStyle = '#3a0c18'; ctx.fillRect(bl.X, L.rail - L.depth * 0.06, br.X - bl.X, bl.Y - L.rail + L.depth * 0.06);
      ctx.save();
      ctx.font = `900 ${Math.max(14, Math.min(L.halfW * 0.12, L.H * 0.075))}px Anton, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const neon = 0.75 + 0.25 * Math.sin(now / 420);
      ctx.shadowColor = '#ff2d4a'; ctx.shadowBlur = 18 * neon; ctx.fillStyle = `rgba(255,${80 + 60 * neon},${90 + 40 * neon},1)`;
      ctx.fillText('DIABELSKI PUSHER', L.cx, L.title);
      ctx.restore();
      // szyna wrzutu z zakresem celowania
      const rl = P(-CH, 0.16).X, rr = P(CH, 0.16).X;
      ctx.strokeStyle = 'rgba(255,213,74,.35)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(rl, L.rail); ctx.lineTo(rr, L.rail); ctx.stroke();
      // rynny po bokach i stół
      ctx.fillStyle = 'rgba(0,0,0,.6)';
      quad(P(-1.14, -0.5), P(-1, -0.5), P(-1, D), P(-1.14, D)); quad(P(1, -0.5), P(1.14, -0.5), P(1.14, D), P(1, D));
      const tg = ctx.createLinearGradient(0, P(0, -0.5).Y, 0, P(0, D).Y); tg.addColorStop(0, '#3d0a1a'); tg.addColorStop(1, '#7a1026');
      ctx.fillStyle = tg; quad(P(-1, -0.5), P(1, -0.5), P(1, D), P(-1, D));
      ctx.strokeStyle = 'rgba(255,255,255,.05)'; ctx.lineWidth = 1;
      for (let y = 0.2; y < D; y += 0.2) { const l = P(-1, y), r = P(1, y); ctx.beginPath(); ctx.moveTo(l.X, l.Y); ctx.lineTo(r.X, r.Y); ctx.stroke(); }
      for (let x = -0.8; x <= 0.81; x += 0.4) { const t = P(x, 0), f = P(x, D); ctx.beginPath(); ctx.moveTo(t.X, t.Y); ctx.lineTo(f.X, f.Y); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(255,213,74,.25)'; ctx.lineWidth = 2;
      for (const sx of [-1, 1]) { const t = P(sx, 0), f = P(sx, D); ctx.beginPath(); ctx.moveTo(t.X, t.Y); ctx.lineTo(f.X, f.Y); ctx.stroke(); }
      // przednia krawędź i taca na wygrane
      const fl = P(-1.14, D), fr = P(1.14, D);
      const eg = ctx.createLinearGradient(0, fl.Y, 0, fl.Y + 8); eg.addColorStop(0, '#ffd54a'); eg.addColorStop(1, '#a8731a');
      ctx.fillStyle = eg; ctx.fillRect(fl.X, fl.Y, fr.X - fl.X, 6);
      const tr = ctx.createLinearGradient(0, fl.Y + 6, 0, H); tr.addColorStop(0, '#05020a'); tr.addColorStop(1, '#1a0610');
      ctx.fillStyle = tr; ctx.fillRect(fl.X, fl.Y + 6, fr.X - fl.X, H - fl.Y - 6);
      ctx.font = `700 ${Math.max(11, Math.min(15, W * 0.03))}px Rubik, Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,213,74,.45)';
      ctx.fillText(L.touch ? 'Dotknij stołu, aby wrzucić monetę w to miejsce' : 'Kliknij nad stołem, aby wrzucić monetę w to miejsce', L.cx, (fl.Y + 6 + H) / 2);
    }
    function drawPusher(now) {
      const h = 0.2, yb = -0.5, pz = face;
      const fl = P(-1, pz, 0), fr = P(1, pz, 0), tl = P(-1, pz, h), tr = P(1, pz, h), bl = P(-1, yb, h), br = P(1, yb, h);
      const top = ctx.createLinearGradient(0, bl.Y, 0, tl.Y); top.addColorStop(0, '#4a1020'); top.addColorStop(1, '#8a1a32');
      ctx.fillStyle = top; quad(bl, br, tr, tl);
      const fg = ctx.createLinearGradient(0, tl.Y, 0, fl.Y); fg.addColorStop(0, '#c8173d'); fg.addColorStop(1, '#5a0a1c');
      ctx.fillStyle = fg; quad(tl, tr, fr, fl);
      ctx.strokeStyle = '#ffd54a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(tl.X, tl.Y); ctx.lineTo(tr.X, tr.Y); ctx.stroke();
      ctx.fillStyle = 'rgba(255,213,74,.85)';
      const n = 7;
      for (let i = 0; i < n; i++) {          // światełka na spychaczu
        const x = -0.85 + (1.7 * i) / (n - 1), q = P(x, pz, h * 0.5), on = Math.floor(now / 180) % n === i;
        ctx.globalAlpha = on ? 1 : 0.35; ctx.beginPath(); ctx.arc(q.X, q.Y, Math.max(2, L.halfW * 0.012), 0, 6.29); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    function drawAim() {
      if (aim == null || !L) return;
      const x = (aim * 2 - 1) * CH, p = P(x, 0.16, 0);
      drawCoin({ x, y: 0.16, z: (p.Y - L.rail) / (L.zPx * p.s), a: 0.5, rot: 0 });
      ctx.setLineDash([3, 5]); ctx.strokeStyle = 'rgba(255,213,74,.45)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(p.X, L.rail); ctx.lineTo(p.X, p.Y); ctx.stroke();
      // tor monety do krawędzi
      const a = P(x - R, PUSH + R), b = P(x + R, PUSH + R), c = P(x + R, D), d = P(x - R, D);
      ctx.fillStyle = 'rgba(255,213,74,.07)'; quad(a, b, c, d);
      ctx.setLineDash([]);
    }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      if (!L || L.W !== w || L.H !== h) layout();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stepTweens(now);
      if (gl()) {
        ctx.clearRect(0, 0, w, h);
        GL.frame({ bodies, face, aim: aim == null ? null : (aim * 2 - 1) * CH, now });
        drawTexts(GL.project);
        const hp = GL.hintAt();
        ctx.font = `700 ${Math.max(11, Math.min(15, w * 0.03))}px Rubik, Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(255,213,74,.5)';
        ctx.fillText(L.touch ? 'Dotknij stołu, aby wrzucić monetę w to miejsce' : 'Kliknij nad stołem, aby wrzucić monetę w to miejsce', w / 2, Math.min(h - 10, hp.Y));
        fx = fx.filter((f) => !f.gone);
        bodies = bodies.filter((b) => !b.gone);
        return;
      }
      drawMachine(now);
      drawPusher(now);
      drawAim();
      const list = bodies.filter((b) => !b.gone).sort((a, b) => (a.z < -0.01) - (b.z < -0.01) || a.y - b.y || a.z - b.z);
      for (const o of list) { if (o.k) drawItem(o, now); else drawCoin(o); }
      drawTexts(P);
      fx = fx.filter((f) => !f.gone);
      bodies = bodies.filter((b) => !b.gone);
    }
    /** Napisy nad stołem (+wygrana, nazwy nagród); proj – rzut punktu stołu na płótno (2D albo kamera 3D). */
    function drawTexts(proj) {
      for (const f of fx) {
        if (f.gone) continue;
        const p = proj(f.x, f.y, f.z);
        ctx.globalAlpha = Math.max(0, f.a); ctx.font = `900 ${f.size}px Rubik, Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(f.text, p.X, p.Y); ctx.fillStyle = f.col; ctx.fillText(f.text, p.X, p.Y);
        ctx.globalAlpha = 1;
      }
    }
    raf = requestAnimationFrame(frame);
    onLeave(() => cancelAnimationFrame(raf));

    function floatText(x, y, text, col = '#ffd54a', size = 18) {
      const f = { x, y, z: 0.05, a: 1, text, col, size };
      fx.push(f);
      tween(f, { z: 0.45, a: 0 }, 1300, 'out').then(() => { f.gone = true; });
    }
    function winBanner(text, big = false) {
      const el = $('#cp-win');
      el.innerHTML = text; el.className = `cp-win show${big ? ' big' : ''}`;
      clearTimeout(winBanner.t);
      winBanner.t = setTimeout(() => { el.className = 'cp-win'; }, big ? 4200 : 1600);
    }

    /** Odtworzenie jednego wrzutu dokładnie według bazy: spadek monety, ruch spychacza krok po kroku, co wypadło. */
    async function animate(d, tb, my) {
      const fast = autoLeft > 0 || queue.length > 0;
      const tFall = fast ? 260 : 360, tStep = fast ? 50 : 70;
      const nc = { id: d.id, k: 0, x: d.x, y: d.y, a: 1, rot: ((d.id * 2.399) % 6.28) };
      const p0 = P(d.x, d.y, 0);
      nc.z = gl() ? GL.RAILZ : L ? (p0.Y - L.rail) / (L.zPx * p0.s) : 1;
      bodies.push(nc);
      const falls = [tween(nc, { z: 0 }, tFall, 'bounce')];
      if (d.spawn) {
        const it = { id: d.spawn.id, k: d.spawn.k, x: d.spawn.x, y: d.spawn.y, z: 1.4, a: 1 };
        bodies.push(it);
        falls.push(tween(it, { z: 0 }, tFall + 120, 'bounce').then(() => { Sound.play('gem', 2); floatText(it.x, it.y + 0.2, `${ITEMS[KINDS[it.k]].name}!`, '#ffd54a', 15); }));
      }
      await Promise.all(falls);
      Sound.play('tick', 0.7);
      if (!alive || my !== session) return;
      // ruch spychacza: 8 kroków jak w bazie
      for (let s = 0; s < d.frames.length; s++) {
        const moves = [tween(faceT, { y: (PUSH * (s + 1)) / 8 }, tStep, 'lin')];
        for (const [id, x, y] of d.frames[s]) { const b = byId(id); if (b) moves.push(tween(b, { x, y }, tStep, 'lin')); }
        await Promise.all(moves);
      }
      if (!alive || my !== session) return;
      // co wypadło: z przodu – do gracza, z boku – do rynny
      const outs = (d.out || []).map(([id, k, x, y, w]) => {
        const b = byId(id);
        if (!b) return null;
        b.x = x; b.y = y;
        if (w === 'f') {
          return tween(b, { y: D + 0.18, z: -0.5, a: gl() ? 1 : 0 }, 420, 'in').then(() => {
            b.gone = true;
            GL?.fallOut(b.x, k, 'f');
            if (k) { Sound.play('bigwin'); floatText(b.x, D - 0.05, `${ITEMS[KINDS[k]].name} +${fmt(ITEMS[KINDS[k]].mult * d.bet)}`, '#ffd54a', 22); }
            else { Sound.play('tick', 1); floatText(b.x, D - 0.05, `+${fmt(d.bet)}`, '#3dff8a', 15); }
          });
        }
        return tween(b, { x: Math.sign(x) * 1.16, z: -0.5, a: 0 }, 420, 'in').then(() => {
          b.gone = true;
          if (k) floatText(Math.sign(x) * 0.8, b.y, 'do rynny…', '#ff8a8a', 14);
        });
      }).filter(Boolean);
      const back = tween(faceT, { y: 0 }, fast ? 220 : 380, 'io');
      await Promise.all([...outs, back]);
      if (!alive || my !== session) return;
      setBodies(tb.bodies);                   // dokładnie stan z bazy
    }

    // ── panel ──
    function renderSide() {
      $$('#cp-tiers button').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.t) === tier);
        const lim = st?.limits;
        b.disabled = !!(lim && (Number(b.dataset.t) > Number(lim.max) || Number(b.dataset.t) < Number(lim.min)));
      });
      dropBtn.innerHTML = `${I.play}Wrzuć monetę <b>${tier} ŻK</b>`;
      $('#cp-stop').style.display = autoLeft > 0 ? '' : 'none';
      $$('#cp-auto button[data-n]').forEach((b) => { if (b.id !== 'cp-stop') b.classList.toggle('active', autoLeft > 0 && Number(b.dataset.n) === autoN); });
      const t = table || { coins: (st?.start || []).length, drops: 0, spent: 0, won: 0, items: [] };
      const net = t.won - t.spent;
      $('#cp-stats').innerHTML = `<div><span>Monety na stole</span><b>${t.coins}</b></div>
        <div><span>Wrzucone</span><b>${t.drops}</b></div>
        <div><span>Wynik automatu</span><b class="${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : '−'}${fmt(Math.abs(net))} ŻK</b></div>
        ${autoLeft > 0 ? `<div><span>Auto – zostało</span><b>${autoLeft}</b></div>` : ''}`;
      const its = t.items || [];
      $('#cp-items').innerHTML = `<div class="label">Nagrody na stole</div>${its.length ? its.map((it) => `<div class="cp-item">${ITEM_SVG[it.t]}
          <div class="cp-item-m"><div><b>${ITEMS[it.t].name}</b> <span class="dim">×${ITEMS[it.t].mult} = ${fmt(ITEMS[it.t].mult * tier * 100)} ŻK</span></div>
          <div class="cp-bar" title="Odległość do krawędzi"><i style="width:${Math.min(100, it.p)}%"></i></div></div></div>`).join('')
        : '<div class="dim" style="font-size:13px">Brak – pojawiają się losowo po wrzuceniu monety.</div>'}`;
    }
    function renderJack() {
      if (!st) return;
      const j = st.jackpot;
      $('#cp-jack').innerHTML = `${coin()}${fmt(j.pool)}`;
      $('#cp-jack-s').textContent = j.lastAmount ? `Ostatnio: ${j.lastUser || 'Gracz'} – ${fmt(j.lastAmount)} ŻK` : 'Jeszcze nikt go nie trafił';
      $('#cp-big').innerHTML = !st.big.length ? '<div class="empty" style="padding:14px">Jeszcze nikt nie wygrał dużo – może Ty?</div>'
        : `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th>Co spadło</th><th class="num">Moneta</th><th class="num">Wygrana</th></tr></thead><tbody>
          ${st.big.map((b) => `<tr class="${b.mine ? 'me' : ''}"><td><b>${nk(b.username)}</b></td>
            <td>${b.jackpot ? '<b class="cp-jp-t">JACKPOT</b>' : (b.items || []).map((t) => `<span class="cp-ico">${ITEM_SVG[t] || ''}</span>`).join('') || 'monety'}</td>
            <td class="num">${fmt(b.bet)}</td><td class="num pos">${fmt(b.payout)}</td></tr>`).join('')}</tbody></table>`;
    }

    // ── wrzucanie monet (po kolei: każdy ruch zależy od poprzedniego) ──
    /** Auto i przycisk: najbliższa krawędzi nagroda, a gdy jej nie ma – środek. */
    function autoAim() {
      const it = bodies.filter((b) => b.k && !b.gone).sort((a, b) => b.y - a.y)[0];
      const x = it ? Math.max(-CH, Math.min(CH, it.x)) : 0;
      return (x / CH + 1) / 2;
    }
    async function dropOne(x) {
      const my = session;
      const r = await api('/games/coinpush/drop', { tier, x });
      if (my !== session) return;
      setUser(r.user);
      showBalance(r.user.balance - r.drop.payout);
      st.jackpot.pool = r.jackpot.pool;
      st.tables[String(tier)] = r.table;
      renderJack();
      await animate(r.drop, r.table, my);
      if (state.user) showBalance(state.user.balance);
      if (my !== session) return;
      table = r.table; renderSide();
      const d = r.drop;
      const wrapEl = $('.cp-wrap', view);
      if (d.jackpot > 0) GL?.jackpot();
      const fxBig = typeof FX !== 'undefined' && FX.enabled() && d.payout >= d.bet * FX.BIG;
      if (typeof FX !== 'undefined' && FX.enabled() && d.payout > d.bet && (d.payout >= d.bet * 2 || d.jackpot > 0)) {
        const t = performance.now();
        if (fxBig || d.jackpot > 0 || t - lastWinFx > 700) {
          lastWinFx = t;
          FX.win({ payout: d.payout, bet: d.bet, el: wrapEl }).then(() => FX.toBalance({ from: wrapEl, payout: d.payout, bet: d.bet }));
        }
      }
      if (d.jackpot > 0) {
        winBanner(`<div class="cp-win-t">JACKPOT!</div><div>${coin()}${fmt(d.jackpot)} ŻK</div>`, true);
        Sound.play('bonus'); Sound.later(400, 'bigwin');
        for (let i = 0; i < 24; i++) setTimeout(() => floatText((Math.random() * 2 - 1) * 0.9, 0.4 + Math.random() * 1.2, '★', '#ffd54a', 26), i * 60);
        autoLeft = 0; renderSide();
        refreshState();
      } else if (d.payout >= d.bet * 10 && !fxBig) winBanner(`<div class="cp-win-t">Wielka wygrana!</div><div>+${fmt(d.payout)} ŻK</div>`, true);
      else if (d.payout > 0) winBanner(`+${fmt(d.payout)} ŻK`);
    }
    async function pump() {
      if (busy) return;
      busy = true;
      try {
        while (alive && (queue.length || autoLeft > 0)) {
          let x;
          if (queue.length) x = queue.shift(); else { autoLeft--; renderSide(); x = autoAim(); }
          await dropOne(x == null ? autoAim() : x);
          renderSide();
        }
      } catch (e) {
        toast(e.message, 'err'); autoLeft = 0; queue = [];
      } finally { busy = false; renderSide(); }
    }
    function requestDrop(x) {
      if (!requireLogin()) return;
      if (queue.length < 6) queue.push(x);
      Sound.play('click');
      pump();
    }
    $$('#cp-auto button').forEach((b) => {
      b.onclick = () => {
        const n = Number(b.dataset.n);
        if (!n) { autoLeft = 0; renderSide(); return; }
        if (!requireLogin()) return;
        autoN = n; autoLeft = n; renderSide(); pump();
      };
    });
    dropBtn.onclick = () => requestDrop(null);
    const aimOf = (e) => {
      if (gl()) { const x = GL.pick(e.clientX, e.clientY); return x == null ? null : (x / CH + 1) / 2; }
      if (!L) return null;
      const r = canvas.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
      if (py > L.yFront) return null;
      const half = P(1, 0.16).X - L.cx;
      return Math.max(0, Math.min(1, ((px - L.cx) / half / CH + 1) / 2));
    };
    canvas.addEventListener('pointermove', (e) => { aim = aimOf(e); });
    canvas.addEventListener('pointerleave', () => { aim = null; });
    canvas.addEventListener('pointerdown', (e) => { const x = aimOf(e); if (x != null) { e.preventDefault(); aim = x; requestDrop(x); } });
    $$('#cp-tiers button').forEach((b) => {
      b.onclick = () => {
        const t = Number(b.dataset.t);
        if (t === tier || b.disabled || busy) return;
        session++; queue = []; autoLeft = 0;
        tier = t; G.stake.set(t); GL?.setTier(t);
        faceT.tw = null; faceT.y = 0;
        loadTable(st?.tables?.[String(t)] || null);
      };
    });

    async function refreshState(first = false) {
      try {
        const r = await api('/games/coinpush', {});
        if (!alive) return;
        st = r;
        if (first) loadTable(r.tables[String(tier)] || null);
        renderJack(); renderSide();
      } catch (e) { if (first) toast(e.message, 'err'); }
    }
    refreshState(true);
    const timer = setInterval(() => { if (!document.hidden && !busy) refreshState(); }, 6000);
    onLeave(() => clearInterval(timer));
  });
})();
