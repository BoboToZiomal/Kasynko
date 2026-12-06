/* Diabełskie Kasyno – Coin Pusher. Własny automat gracza dla każdego nominału (10 / 100 / 1000 ŻK), stół w perspektywie.
   Wynik każdej monety (ile monet spada, nagrody, jackpot) losuje baza – dk_cp_drop; tu tylko animacja spychania. */
'use strict';

(() => {
  const { I, api, toast, coin, fmt, esc, $, $$, route, onLeave, state, setUser, showBalance, requireLogin } = App;
  const G = Games;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const CR = 0.1, KY = 2.6;               // promień monety (szerokość stołu = 2) i skala głębi stołu
  const DEPTH = 1.25;                     // siła perspektywy
  const sOf = (y) => 1 / (1 + (1 - y) * DEPTH);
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
    let tier = [10, 100, 1000].includes(Number(S.get('coinpush.tier', 10))) ? Number(S.get('coinpush.tier', 10)) : 10;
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
          <p class="dim" style="font-size:13px;margin:0">Wrzucasz monetę (kliknij nad stołem albo przycisk), spychacz pcha monety do krawędzi – co spadnie z przodu, jest Twoje.
            Na stole pojawiają się <b>nagrody</b>: przesuwają się z każdą monetą i gdy spadną, dostajesz ich mnożnik × nominał.
            Każdy nominał to osobny automat – monety i nagrody czekają na stole do Twojego powrotu.
            1% każdej monety idzie do <b>wspólnego jackpotu</b> – każda moneta ma szansę go zgarnąć (moneta 1000 ŻK – 100× większą niż 10 ŻK).
            Wynik każdej monety losuje baza (strona Uczciwość); automat oddaje średnio ok. 96%.</p>
        </div>
        <div class="game-stage" id="cp-stage">
          <div class="cp-wrap"><canvas id="cp-canvas" aria-label="Stół coin pushera – kliknij, aby wrzucić monetę"></canvas>
            <div class="cp-win" id="cp-win"></div></div>
          <div class="live-results"><div class="label">Ostatnie duże wygrane</div><div id="cp-big"></div></div>
        </div>
      </div>
      ${G.gameFooter('Coin Pusher', 'coinpush')}`;

    const canvas = $('#cp-canvas'), ctx = canvas.getContext('2d'), stage = $('#cp-stage'), dropBtn = $('#cp-drop');
    let st = null, table = null, coins = [], items = [], fx = [], L = null, raf = 0, aimX = null, lastX = 0.5;
    let inflight = false, queue = 0, autoLeft = 0, unrevealed = 0, alive = true, session = 0;
    onLeave(() => { alive = false; autoLeft = 0; queue = 0; });

    // ── rzut perspektywiczny: x ∈ [−1, 1] (szerokość), y ∈ [0, 1] (0 = spychacz, 1 = krawędź), z – wysokość ──
    function layout() {
      const W = canvas.clientWidth, H = canvas.clientHeight;
      const portrait = H > W * 0.95;
      L = { W, H, cx: W / 2, halfW: W * (portrait ? 0.47 : 0.43), yFront: H * 0.84, yBack: H * 0.3, rail: H * 0.18, title: H * 0.085 };
      L.depth = L.yFront - L.yBack;
      L.touch = matchMedia('(pointer: coarse)').matches;
      L.zPx = L.depth * 0.9;
    }
    function P(x, y, z = 0) {
      const s = sOf(y), t = (s - S0) / (1 - S0);
      return { X: L.cx + x * L.halfW * s, Y: L.yBack + L.depth * t - z * L.zPx * s, s };
    }

    // ── monety na stole ──
    const rnd = (a, b) => a + Math.random() * (b - a);
    function fits(x, y, list) {
      for (const c of list) if ((c.x - x) ** 2 + ((c.y - y) * KY) ** 2 < (CR * 1.7) ** 2) return false;
      return true;
    }
    function freeSpot(list, y0 = 0.2, y1 = 0.97) {
      for (let i = 0; i < 40; i++) { const x = rnd(-0.86, 0.86), y = rnd(y0, y1); if (fits(x, y, list)) return { x, y }; }
      return { x: rnd(-0.86, 0.86), y: rnd(y0, y1) };
    }
    function genLayout(n) {
      const list = [];
      for (let i = 0; i < n; i++) { const p = freeSpot(list, 0.2, 0.975); list.push({ x: p.x, y: p.y, z: 0, rot: rnd(0, 6.28), a: 1 }); }
      return list;
    }
    const itemY = (p) => 0.27 + (Math.min(100, p) / 100) * 0.69;
    const itemX = (x) => -0.75 + (x / 1000) * 1.5;
    const keyOf = () => `cp.layout.${state.user?.id ?? 'guest'}.${tier}`;
    function saveLayout() {
      if (!table) return;
      try { localStorage.setItem(keyOf(), JSON.stringify({ drops: table.drops, c: coins.filter((c) => !c.tw && c.a === 1).map((c) => [+c.x.toFixed(3), +c.y.toFixed(3)]) })); } catch { /* bez zapisu */ }
    }
    function loadTable(t) {
      table = t || { tier, coins: 40, items: [], drops: 0, spent: 0, won: 0 };
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(keyOf()) || 'null'); } catch { saved = null; }
      coins = saved && saved.drops === table.drops && saved.c.length === table.coins
        ? saved.c.map(([x, y]) => ({ x, y, z: 0, rot: rnd(0, 6.28), a: 1 })) : genLayout(table.coins);
      items = table.items.map((it) => ({ ...it, X: itemX(it.x), y: itemY(it.p), z: 0, a: 1 }));
      fx = [];
      renderSide();
    }
    /** Liczba monet na stole jak w bazie (gdy baza dorzuciła albo animacja się rozjechała). */
    function reconcile(n) {
      const live = coins.filter((c) => !c.gone && !c.falling);
      while (live.length < n) { const p = freeSpot(live, 0.2, 0.6); const c = { x: p.x, y: p.y, z: 0, rot: rnd(0, 6.28), a: 1 }; coins.push(c); live.push(c); }
      while (live.length > n) { const c = live.sort((a, b) => a.y - b.y).shift(); coins.splice(coins.indexOf(c), 1); }
    }

    // ── animacje (tweeny) ──
    const ease = { out: (t) => 1 - (1 - t) ** 3, in: (t) => t * t, lin: (t) => t, bounce: (t) => (t < 0.7 ? (t / 0.7) ** 2 : 1 - Math.sin(((t - 0.7) / 0.3) * Math.PI) * 0.08) };
    function tween(o, to, dur, e = 'out', delay = 0) {
      return new Promise((res) => {
        o.tw = { from: { x: o.x, y: o.y, z: o.z, a: o.a }, to: { x: o.x, y: o.y, z: o.z, a: o.a, ...to }, t0: performance.now() + delay, dur, e, res };
      });
    }
    function stepTweens(now) {
      for (const o of [...coins, ...items, ...fx]) {
        const t = o.tw;
        if (!t || now < t.t0) continue;
        const p = Math.min(1, (now - t.t0) / t.dur), k = ease[t.e](p);
        for (const key of ['x', 'y', 'z', 'a']) o[key] = t.from[key] + (t.to[key] - t.from[key]) * k;
        if (p >= 1) { o.tw = null; t.res(); }
      }
    }
    /** Monety na siebie nie wchodzą: lekkie rozsuwanie (tylko w bok i do przodu). */
    function relax() {
      const live = coins.filter((c) => !c.tw && !c.falling && !c.gone);
      for (let i = 0; i < live.length; i++) {
        for (let j = i + 1; j < live.length; j++) {
          const a = live[i], b = live[j];
          const dx = b.x - a.x, dy = (b.y - a.y) * KY, d2 = dx * dx + dy * dy, m = CR * 1.55;
          if (d2 > 0 && d2 < m * m) {
            const d = Math.sqrt(d2), push = (m - d) * 0.08;
            a.x -= (dx / d) * push; b.x += (dx / d) * push;
            a.y -= (dy / d) * push / KY; b.y += (dy / d) * push / KY;
          }
        }
      }
      for (const c of live) { c.x = Math.max(-0.88, Math.min(0.88, c.x)); c.y = Math.max(0.2, Math.min(0.978, c.y)); }
    }

    // ── rysowanie ──
    function drawCoin(c) {
      const p = P(c.x, c.y, c.z), rx = CR * L.halfW * p.s;
      const top = P(c.x, c.y - CR / KY, c.z).Y, bot = P(c.x, c.y + CR / KY, c.z).Y;
      const ry = Math.max(rx * 0.25, (bot - top) / 2), th = rx * 0.22;
      const [c1, c2, c3, c4] = COIN_COL[c.tier || tier];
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
      const p = P(it.X, it.y, it.z), size = CR * 1.55 * L.halfW * p.s;
      ctx.globalAlpha = it.a;
      const sh = P(it.X, it.y, 0);
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(sh.X, sh.Y, size * 0.75, size * 0.25, 0, 0, 6.29); ctx.fill();
      const glow = 0.5 + 0.5 * Math.sin(now / 300 + it.id);
      ctx.shadowColor = it.t === 'gem' ? '#5ee7ff' : it.t === 'fire' ? '#ff7a1a' : '#ffd54a'; ctx.shadowBlur = 8 + glow * 10;
      ctx.save(); ctx.translate(p.X, p.Y + size * 0.1); itemShape(it.t, size); ctx.restore();
      ctx.shadowBlur = 0;
      if (size > 10 && it.a > 0.5) {
        ctx.font = `800 ${Math.max(10, size * 0.45)}px Rubik, Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(`×${ITEMS[it.t].mult}`, p.X, p.Y - size * 1.75);
        ctx.fillStyle = '#fff'; ctx.fillText(`×${ITEMS[it.t].mult}`, p.X, p.Y - size * 1.75);
      }
      ctx.globalAlpha = 1;
    }
    let pz = 0;
    function drawMachine(now) {
      const { W, H } = L;
      // tło automatu i tylna ściana
      const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#2a0812'); bg.addColorStop(0.5, '#170610'); bg.addColorStop(1, '#0b0408');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      const bl = P(-1.08, 0), br = P(1.08, 0);
      ctx.fillStyle = '#3a0c18'; ctx.fillRect(bl.X, L.rail - L.depth * 0.08, br.X - bl.X, bl.Y - L.rail + L.depth * 0.08);
      // napis na tylnej ścianie
      ctx.save();
      ctx.font = `900 ${Math.max(14, Math.min(L.halfW * 0.12, L.H * 0.075))}px Anton, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const neon = 0.75 + 0.25 * Math.sin(now / 420);
      ctx.shadowColor = '#ff2d4a'; ctx.shadowBlur = 18 * neon; ctx.fillStyle = `rgba(255,${80 + 60 * neon},${90 + 40 * neon},1)`;
      ctx.fillText('DIABELSKI PUSHER', L.cx, L.title);
      ctx.restore();
      // szyna wrzutu
      ctx.strokeStyle = 'rgba(255,213,74,.35)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(bl.X + 10, L.rail); ctx.lineTo(br.X - 10, L.rail); ctx.stroke();
      // stół
      const a = P(-1.08, 0), b = P(1.08, 0), c = P(1.08, 1), d = P(-1.08, 1);
      const tg = ctx.createLinearGradient(0, a.Y, 0, d.Y); tg.addColorStop(0, '#3d0a1a'); tg.addColorStop(1, '#7a1026');
      ctx.fillStyle = tg; ctx.beginPath(); ctx.moveTo(a.X, a.Y); ctx.lineTo(b.X, b.Y); ctx.lineTo(c.X, c.Y); ctx.lineTo(d.X, d.Y); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.04)'; ctx.lineWidth = 1;
      for (let y = 0.1; y < 1; y += 0.1) { const l = P(-1.08, y), r = P(1.08, y); ctx.beginPath(); ctx.moveTo(l.X, l.Y); ctx.lineTo(r.X, r.Y); ctx.stroke(); }
      for (let x = -0.8; x <= 0.81; x += 0.4) { const t = P(x, 0), f = P(x, 1); ctx.beginPath(); ctx.moveTo(t.X, t.Y); ctx.lineTo(f.X, f.Y); ctx.stroke(); }
      // boczne rynny (monety spadające tam idą do kasyna)
      for (const sg of [-1, 1]) {
        const p1 = P(sg * 0.95, 0), p2 = P(sg * 1.08, 0), p3 = P(sg * 1.08, 1), p4 = P(sg * 0.95, 1);
        ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.moveTo(p1.X, p1.Y); ctx.lineTo(p2.X, p2.Y); ctx.lineTo(p3.X, p3.Y); ctx.lineTo(p4.X, p4.Y); ctx.closePath(); ctx.fill();
      }
      // przednia krawędź i taca na wygrane
      const fl = P(-1.08, 1), fr = P(1.08, 1);
      const eg = ctx.createLinearGradient(0, fl.Y, 0, fl.Y + 8); eg.addColorStop(0, '#ffd54a'); eg.addColorStop(1, '#a8731a');
      ctx.fillStyle = eg; ctx.fillRect(fl.X, fl.Y, fr.X - fl.X, 6);
      const tr = ctx.createLinearGradient(0, fl.Y + 6, 0, H); tr.addColorStop(0, '#05020a'); tr.addColorStop(1, '#1a0610');
      ctx.fillStyle = tr; ctx.fillRect(fl.X, fl.Y + 6, fr.X - fl.X, H - fl.Y - 6);
      ctx.font = `700 ${Math.max(11, Math.min(15, W * 0.03))}px Rubik, Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,213,74,.45)';
      ctx.fillText(L.touch ? 'Dotknij stołu, aby wrzucić monetę w to miejsce' : 'Kliknij nad stołem, aby wrzucić monetę w to miejsce', L.cx, (fl.Y + 6 + H) / 2);
    }
    function drawPusher(now) {
      pz = 0.04 + 0.07 * (0.5 - 0.5 * Math.cos((now / 2400) * Math.PI * 2));
      const h = 0.16, yb = -0.25;
      const fl = P(-1, pz, 0), fr = P(1, pz, 0), tl = P(-1, pz, h), tr = P(1, pz, h), bl = P(-1, yb, h), br = P(1, yb, h);
      const top = ctx.createLinearGradient(0, bl.Y, 0, tl.Y); top.addColorStop(0, '#4a1020'); top.addColorStop(1, '#8a1a32');
      ctx.fillStyle = top; ctx.beginPath(); ctx.moveTo(bl.X, bl.Y); ctx.lineTo(br.X, br.Y); ctx.lineTo(tr.X, tr.Y); ctx.lineTo(tl.X, tl.Y); ctx.closePath(); ctx.fill();
      const fg = ctx.createLinearGradient(0, tl.Y, 0, fl.Y); fg.addColorStop(0, '#c8173d'); fg.addColorStop(1, '#5a0a1c');
      ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(tl.X, tl.Y); ctx.lineTo(tr.X, tr.Y); ctx.lineTo(fr.X, fr.Y); ctx.lineTo(fl.X, fl.Y); ctx.closePath(); ctx.fill();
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
      if (aimX == null || !st) return;
      const p = P(aimX * 0.85, 0.22, 0), x = p.X;
      ctx.globalAlpha = 0.55;
      drawCoin({ x: aimX * 0.85, y: 0.22, z: (p.Y - L.rail) / (L.zPx * p.s), a: 0.55, rot: 0 });
      ctx.globalAlpha = 1;
      ctx.setLineDash([3, 5]); ctx.strokeStyle = 'rgba(255,213,74,.4)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, L.rail); ctx.lineTo(x, p.Y); ctx.stroke(); ctx.setLineDash([]);
    }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr) || !L) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      }
      if (!L || L.W !== w || L.H !== h) layout();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stepTweens(now);
      relax();
      drawMachine(now);
      // monety i nagrody od tyłu do przodu; spychacz zasłania to, co za nim
      const list = [...coins.filter((c) => !c.gone), ...items.filter((i) => !i.gone).map((i) => ({ ...i, isItem: true, ref: i }))].sort((a, b) => a.y - b.y || a.z - b.z);
      let pusherDone = false;
      for (const o of list) {
        if (!pusherDone && o.y > pz + 0.02 && o.z < 0.3) { drawPusher(now); pusherDone = true; }
        if (o.isItem) drawItem(o.ref, now); else drawCoin(o);
      }
      if (!pusherDone) drawPusher(now);
      drawAim();
      // napisy wygranych
      for (const f of fx) {
        if (f.gone) continue;
        const p = P(f.x, f.y, f.z);
        ctx.globalAlpha = f.a; ctx.font = `900 ${f.size}px Rubik, Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(f.text, p.X, p.Y); ctx.fillStyle = f.col; ctx.fillText(f.text, p.X, p.Y);
        ctx.globalAlpha = 1;
      }
      fx = fx.filter((f) => !f.gone);
      coins = coins.filter((c) => !c.gone);
      items = items.filter((i) => !i.gone);
    }
    raf = requestAnimationFrame(frame);
    onLeave(() => cancelAnimationFrame(raf));

    function floatText(x, y, text, col = '#ffd54a', size = 18) {
      const f = { x, y, z: 0.05, a: 1, text, col, size };
      fx.push(f);
      tween(f, { z: 0.5, a: 0 }, 1300, 'out').then(() => { f.gone = true; });
    }
    function winBanner(text, big = false) {
      const el = $('#cp-win');
      el.innerHTML = text; el.className = `cp-win show${big ? ' big' : ''}`;
      clearTimeout(winBanner.t);
      winBanner.t = setTimeout(() => { el.className = 'cp-win'; }, big ? 4200 : 1600);
    }

    /** Animacja jednej monety: wrzut, pchnięcie, spadające monety i nagrody. */
    async function animate(d, tb, my) {
      const x = (d.x * 2 - 1) * 0.85;
      const landY = 0.22;
      const start = P(x, landY, 0);
      const nc = { x, y: landY, z: (start.Y - L.rail) / (L.zPx * start.s), rot: rnd(0, 6.28), a: 1, tier: tb.tier, falling: true };
      coins.push(nc);
      await tween(nc, { z: 0 }, 420, 'bounce');
      nc.falling = false;
      Sound.play('tick', 0.6);
      if (!alive || my !== session) return;
      // nowa nagroda spada na stół z góry
      if (d.spawn) {
        const it = { ...d.spawn, X: itemX(d.spawn.x), y: itemY(0), z: 1.2, a: 1 };
        items.push(it);
        tween(it, { z: 0 }, 520, 'bounce').then(() => { Sound.play('gem', 2); floatText(it.X, it.y, `${ITEMS[it.t].name}!`, '#ffd54a', 15); });
      }
      // które monety spadają: z przodu (do gracza) i z boków (do kasyna)
      const live = coins.filter((c) => !c.falling && !c.gone && c !== nc).sort((a, b) => b.y - a.y);
      const front = [], side = [];
      for (const c of live) { if (front.length >= d.coins) break; if (Math.abs(c.x) < 0.84) front.push(c); }
      const rest = live.filter((c) => !front.includes(c)).sort((a, b) => Math.abs(b.x) * (0.5 + b.y) - Math.abs(a.x) * (0.5 + a.y));
      for (const c of rest) { if (side.length >= d.side) break; side.push(c); }
      const push = 0.018 + Math.min(0.06, 0.01 * d.coins) + rnd(0, 0.012);
      const moving = [];
      for (const c of coins) {
        if (c.falling || c.gone || front.includes(c) || side.includes(c)) continue;
        moving.push(tween(c, { y: Math.min(0.975 - rnd(0, 0.01), c.y + push * (0.3 + 0.9 * (1 - c.y)) + rnd(0, 0.008)), x: c.x + rnd(-0.01, 0.01) }, 650, 'out'));
      }
      // nagrody: nowe miejsca z bazy, spadające – przez krawędź
      const fallen = new Map((d.fallen || []).map((f) => [f.id, f]));
      for (const it of items) {
        if (it.gone || (d.spawn && it.id === d.spawn.id)) continue;
        const f = fallen.get(it.id), next = tb.items.find((x) => x.id === it.id);
        if (f) {
          it.falling = true;
          tween(it, { y: 1.04 }, 650, 'out').then(() => tween(it, { y: 1.12, z: -0.7, a: 0 }, 550, 'in')).then(() => {
            it.gone = true;
            Sound.play('bigwin');
            floatText(0, 0.98, `${ITEMS[f.t].name} +${fmt(f.win)}`, '#ffd54a', 22);
          });
        } else if (next) tween(it, { y: itemY(next.p) }, 650, 'out');
      }
      let won = 0;
      const fall = (c, i, sideDir) => {
        c.falling = true;
        const first = sideDir ? { x: sideDir * 1.0, y: c.y + 0.02 } : { y: 1.03, x: c.x * 0.97 };
        return tween(c, first, 520 + i * 60, 'out').then(() => tween(c, sideDir ? { x: sideDir * 1.06, z: -0.5, a: 0 } : { y: 1.1, z: -0.65, a: 0 }, 420, 'in')).then(() => {
          c.gone = true;
          if (!sideDir) {
            won += d.bet;
            Sound.play('tick', 1);
            floatText(c.x, 0.99, `+${fmt(d.bet)}`, '#3dff8a', 15);
          }
        });
      };
      await Promise.all([...front.map((c, i) => fall(c, i, 0)), ...side.map((c, i) => fall(c, i, Math.sign(c.x) || 1)), ...moving]);
      if (!alive || my !== session) return;
      await wait(fallen.size ? 650 : 50);
      reconcile(tb.coins);
      saveLayout();
      return won;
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
      if (!table) return;
      const net = table.won - table.spent;
      $('#cp-stats').innerHTML = `<div><span>Monety na stole</span><b>${table.coins}</b></div>
        <div><span>Wrzucone</span><b>${table.drops}</b></div>
        <div><span>Wynik automatu</span><b class="${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : '−'}${fmt(Math.abs(net))} ŻK</b></div>
        ${autoLeft > 0 ? `<div><span>Auto – zostało</span><b>${autoLeft}</b></div>` : ''}`;
      const its = table.items;
      $('#cp-items').innerHTML = `<div class="label">Nagrody na stole</div>${its.length ? its.map((it) => `<div class="cp-item">${ITEM_SVG[it.t]}
          <div class="cp-item-m"><div><b>${ITEMS[it.t].name}</b> <span class="dim">×${ITEMS[it.t].mult} = ${fmt(ITEMS[it.t].mult * tier * 100)} ŻK</span></div>
          <div class="cp-bar"><i style="width:${Math.min(100, it.p)}%"></i></div></div></div>`).join('')
        : '<div class="dim" style="font-size:13px">Brak – pojawiają się losowo po wrzuceniu monety.</div>'}`;
    }
    function renderJack() {
      if (!st) return;
      const j = st.jackpot;
      $('#cp-jack').innerHTML = `${coin()}${fmt(j.pool)}`;
      $('#cp-jack-s').textContent = j.lastAmount ? `Ostatnio: ${j.lastUser || 'Gracz'} – ${fmt(j.lastAmount)} ŻK` : 'Jeszcze nikt go nie trafił';
      $('#cp-big').innerHTML = !st.big.length ? '<div class="empty" style="padding:14px">Jeszcze nikt nie wygrał dużo – może Ty?</div>'
        : `<table class="tbl live-tbl"><thead><tr><th>Gracz</th><th>Co spadło</th><th class="num">Moneta</th><th class="num">Wygrana</th></tr></thead><tbody>
          ${st.big.map((b) => `<tr class="${b.mine ? 'me' : ''}"><td><b>${esc(b.username)}</b></td>
            <td>${b.jackpot ? '<b class="cp-jp-t">JACKPOT</b>' : (b.items || []).map((t) => `<span class="cp-ico">${ITEM_SVG[t] || ''}</span>`).join('') || 'monety'}</td>
            <td class="num">${fmt(b.bet)}</td><td class="num pos">${fmt(b.payout)}</td></tr>`).join('')}</tbody></table>`;
    }

    // ── wrzucanie monet ──
    async function dropOne(x) {
      const my = session;
      const r = await api('/games/coinpush/drop', { tier, x });
      if (my !== session) return r;
      unrevealed += r.drop.payout;
      setUser(r.user);
      showBalance(r.user.balance - unrevealed);
      st.jackpot.pool = r.jackpot.pool;
      renderJack();
      const tb = r.table;
      table = { ...tb, items: table.items };      // nagrody w panelu zmieniamy po animacji
      renderSide();
      animate(r.drop, tb, my).then(() => {
        unrevealed -= r.drop.payout;
        if (state.user) showBalance(state.user.balance - unrevealed);
        if (my !== session) return;
        table = tb; renderSide();
        const d = r.drop;
        if (d.jackpot > 0) {
          winBanner(`<div class="cp-win-t">JACKPOT!</div><div>${coin()}${fmt(d.jackpot)} ŻK</div>`, true);
          Sound.play('bonus'); Sound.later(400, 'bigwin');
          for (let i = 0; i < 24; i++) setTimeout(() => floatText(rnd(-0.9, 0.9), rnd(0.3, 0.95), '★', '#ffd54a', 26), i * 60);
          autoLeft = 0; renderSide();
          refreshState();
        } else if (d.payout >= d.bet * 10) winBanner(`<div class="cp-win-t">Wielka wygrana!</div><div>+${fmt(d.payout)} ŻK</div>`, true);
        else if (d.payout > 0) winBanner(`+${fmt(d.payout)} ŻK`);
      });
      return r;
    }
    async function pump() {
      if (inflight) return;
      inflight = true;
      try {
        while (alive && (queue > 0 || autoLeft > 0)) {
          const fromAuto = queue === 0;
          if (fromAuto) autoLeft--; else queue--;
          const x = fromAuto ? Math.min(1, Math.max(0, lastX + rnd(-0.25, 0.25))) : lastX;
          const t0 = performance.now();
          await dropOne(x);
          renderSide();
          const gap = fromAuto ? 650 : 160;
          const el = performance.now() - t0;
          if (el < gap) await wait(gap - el);
        }
      } catch (e) {
        toast(e.message, 'err'); autoLeft = 0; queue = 0;
      } finally { inflight = false; renderSide(); }
    }
    function requestDrop(x) {
      if (!requireLogin()) return;
      if (x != null) lastX = x;
      if (queue < 8) queue++;
      Sound.play('click');
      pump();
    }
    let autoN = 0;
    $$('#cp-auto button').forEach((b) => {
      b.onclick = () => {
        const n = Number(b.dataset.n);
        if (!n) { autoLeft = 0; renderSide(); return; }
        if (!requireLogin()) return;
        autoN = n; autoLeft = n; renderSide(); pump();
      };
    });
    dropBtn.onclick = () => requestDrop(null);
    const xOf = (e) => {
      if (!L) return null;
      const r = canvas.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
      if (py > L.yFront) return null;
      const half = P(1, 0.22).X - L.cx;
      return Math.max(0, Math.min(1, ((px - L.cx) / half / 0.85 + 1) / 2));
    };
    canvas.addEventListener('pointermove', (e) => { const x = xOf(e); aimX = x == null ? null : x * 2 - 1; });
    canvas.addEventListener('pointerleave', () => { aimX = null; });
    canvas.addEventListener('pointerdown', (e) => { const x = xOf(e); if (x != null) { e.preventDefault(); requestDrop(x); } });
    $$('#cp-tiers button').forEach((b) => {
      b.onclick = () => {
        const t = Number(b.dataset.t);
        if (t === tier || b.disabled) return;
        saveLayout();
        session++; queue = 0; autoLeft = 0;
        tier = t; S.set('coinpush.tier', t);
        loadTable(st?.tables?.[String(t)] || null);
      };
    });

    async function refreshState(first = false) {
      try {
        const r = await api('/games/coinpush', {});
        if (!alive) return;
        const had = st;
        st = r;
        if (first || !had) loadTable(r.tables[String(tier)] || null);
        renderJack(); renderSide();
      } catch (e) { if (first) toast(e.message, 'err'); }
    }
    refreshState(true);
    const timer = setInterval(() => { if (!document.hidden && !inflight) refreshState(); }, 6000);
    onLeave(() => { clearInterval(timer); saveLayout(); });
  });
})();
