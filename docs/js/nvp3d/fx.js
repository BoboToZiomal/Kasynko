/* Drezdenko kontra Chybice – efekty wielkich wygranych w WebGL (trzeci przebieg, na całym płótnie, nad bębnami):
   przyciemnienie z winietą, promienie światła, deszcz złotych monet i żetonów ŻK z fizyką (obrót, odbicia od dołu,
   stos na dole), fajerwerki. Monety i żetony to dwa InstancedMesh z pulą obiektów – zero tworzenia obiektów w pętli.
   Liczba monet zależy od poziomu jakości (QualityGovernor.particles) i od prefers-reduced-motion.
   Układ współrzędnych: piksele CSS płótna, x w prawo, y w dół (kamera ortogonalna). Czysta prezentacja. */
import * as THREE from '../../vendor/three/three.module.min.js';

const CAP_COINS = 460, CAP_CHIPS = 180, CAP_SPARKS = 1600;

function canvasTex(size, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** Matcap: kula oświetlona z lewej góry – metaliczny połysk bez świateł w scenie. */
const matcap = (stops) => canvasTex(256, (g, s) => {
  const gr = g.createRadialGradient(s * 0.36, s * 0.3, s * 0.02, s * 0.5, s * 0.5, s * 0.52);
  stops.forEach(([o, c]) => gr.addColorStop(o, c));
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
});
/** Awers monety: rant, perełki, wypukłe „ŻK” (jasne/ciemne – mnożone przez złoty matcap). */
const coinFace = () => canvasTex(256, (g, s) => {
  const c = s / 2;
  g.fillStyle = '#c9c9c9'; g.fillRect(0, 0, s, s);
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(c, c, c, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#b4b4b4'; g.beginPath(); g.arc(c, c, c * 0.86, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#dcdcdc'; g.beginPath(); g.arc(c, c, c * 0.8, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; g.fillStyle = '#f4f4f4'; g.beginPath(); g.arc(c + Math.cos(a) * c * 0.83, c + Math.sin(a) * c * 0.83, s * 0.011, 0, Math.PI * 2); g.fill(); }
  g.font = `${Math.round(s * 0.36)}px Anton, Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#8a8a8a'; g.fillText('ŻK', c + s * 0.012, c + s * 0.03);
  g.fillStyle = '#ffffff'; g.fillText('ŻK', c - s * 0.008, c + s * 0.012);
});
/** Rant monety: ząbkowanie. */
const coinEdge = () => canvasTex(128, (g, s) => {
  g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 32; i++) { g.fillStyle = '#f0f0f0'; g.fillRect((i / 32) * s, 0, s / 64, s); }
});
/** Żeton kasynowy ŻK: wino z białymi wstawkami na brzegu, złoty środek z napisem. */
const CHIP = '#a3122a';
const chipFace = () => canvasTex(256, (g, s) => {
  const c = s / 2;
  g.fillStyle = CHIP; g.fillRect(0, 0, s, s);
  g.fillStyle = '#f5efe6';
  for (let i = 0; i < 6; i++) {
    g.save(); g.translate(c, c); g.rotate((i / 6) * Math.PI * 2);
    g.fillRect(-s * 0.07, -c, s * 0.14, c * 0.24); g.restore();
  }
  g.strokeStyle = '#f5efe6'; g.lineWidth = s * 0.018; g.setLineDash([s * 0.04, s * 0.03]);
  g.beginPath(); g.arc(c, c, c * 0.66, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#e9b740'; g.beginPath(); g.arc(c, c, c * 0.55, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffe28a'; g.beginPath(); g.arc(c, c, c * 0.5, 0, Math.PI * 2); g.fill();
  g.font = `${Math.round(s * 0.3)}px Anton, Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#6d0a1a'; g.fillText('ŻK', c, c + s * 0.015);
});
const chipEdge = () => canvasTex(128, (g, s) => {
  g.fillStyle = CHIP; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 6; i++) { g.fillStyle = '#f5efe6'; g.fillRect(((i + 0.25) / 6) * s, 0, s / 14, s); }
});

/** Walec monety/żetonu: oś w stronę kamery; rant = grupa 0, oba denka = grupa 1 (jeden draw call na grupę). */
function discGeometry(thick) {
  const g = new THREE.CylinderGeometry(1, 1, thick, 28, 1);
  g.rotateX(Math.PI / 2);
  const [side, top, bottom] = g.groups;
  g.clearGroups();
  g.addGroup(side.start, side.count, 0);
  g.addGroup(top.start, top.count + bottom.count, 1);
  return g;
}

const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export function createFx({ reduced = false, particles = () => 1 } = {}) {
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(0, 1, 0, -1, -2000, 2000);
  let W = 1, H = 1, R = 20, PR = 1;
  const state = { dim: 0, rays: 0, rate: 0, chips: 0.3, pile: true };

  // ── przyciemnienie z winietą + promienie światła (pełnoekranowe kwadraty) ──
  const uC = { value: new THREE.Vector2(0.5, 0.5) }, uAsp = { value: 1 };
  // jeden pełnoekranowy przebieg: winieta przyciemnia (alfa), promienie dodają światło (rgb) – mieszanie premultiplied
  const uDim = { value: 0 };
  const rays = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { uK: { value: 0 }, uDim, uC, uAsp, uT: { value: 0 }, uCol: { value: new THREE.Color('#ffc83a') }, uN: { value: 9 } },
    vertexShader: QUAD_VS,
    fragmentShader: `uniform float uK, uDim, uAsp, uT, uN; uniform vec2 uC; uniform vec3 uCol; varying vec2 vUv;
      void main(){
        vec2 p = (vUv - uC) * vec2(uAsp, 1.0);
        float r = length(p), a = atan(p.y, p.x);
        float ray = pow(0.5 + 0.5 * sin(a * uN + uT), 7.0) + 0.55 * pow(0.5 + 0.5 * sin(a * (uN + 4.0) - uT * 0.6 + 1.7), 10.0);
        float v = ray * exp(-r * 1.6) * smoothstep(0.03, 0.2, r) + 0.85 * exp(-r * r * 9.0);
        gl_FragColor = vec4(uCol * v * uK, uDim * (0.55 + 0.45 * smoothstep(0.15, 0.95, r)));
      }`,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  rays.frustumCulled = false; rays.renderOrder = 1; scene.add(rays);

  // ── monety i żetony ──
  const coinMat = [
    new THREE.MeshMatcapMaterial({ matcap: matcap([[0, '#fff8d6'], [0.22, '#ffe17a'], [0.55, '#d79a1c'], [0.82, '#7d4b06'], [1, '#3a2000']]), map: coinEdge() }),
    new THREE.MeshMatcapMaterial({ matcap: matcap([[0, '#fff8d6'], [0.22, '#ffe17a'], [0.55, '#d79a1c'], [0.82, '#7d4b06'], [1, '#3a2000']]), map: coinFace() }),
  ];
  const chipMat = [
    new THREE.MeshMatcapMaterial({ matcap: matcap([[0, '#ffffff'], [0.4, '#eeeeee'], [0.8, '#8c8c8c'], [1, '#444444']]), map: chipEdge() }),
    new THREE.MeshMatcapMaterial({ matcap: matcap([[0, '#ffffff'], [0.4, '#f2f2f2'], [0.8, '#9a9a9a'], [1, '#505050']]), map: chipFace() }),
  ];
  [...coinMat, ...chipMat].forEach((m) => { m.toneMapped = false; });
  const kinds = [
    { mesh: new THREE.InstancedMesh(discGeometry(0.17), coinMat, CAP_COINS), list: [], cap: CAP_COINS, size: 1 },
    { mesh: new THREE.InstancedMesh(discGeometry(0.22), chipMat, CAP_CHIPS), list: [], cap: CAP_CHIPS, size: 1.12 },
  ];
  for (const k of kinds) { k.mesh.count = 0; k.mesh.frustumCulled = false; k.mesh.renderOrder = 2; k.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(k.mesh); }
  const free = kinds.map((k) => Array.from({ length: k.cap }, () => ({})));   // pula obiektów

  // stos na dole: wysokość w „koszykach” szerokości ~monety
  let bins = new Float32Array(1), binW = 20, pileMax = 100;
  const G = () => 2.1 * H;                                                     // grawitacja (px/s²) – skaluje się z ekranem
  function spawn(kindIdx, init) {
    const k = kinds[kindIdx];
    if (!free[kindIdx].length) return null;
    const c = free[kindIdx].pop();
    Object.assign(c, { x: 0, y: 0, z: (Math.random() - 0.5) * 600, vx: 0, vy: 0, rx: Math.random() * 6.28, ry: Math.random() * 6.28, rz: Math.random() * 6.28,
      wx: (Math.random() - 0.5) * 16, wy: (Math.random() - 0.5) * 16, wz: (Math.random() - 0.5) * 4, r: R * k.size * (0.85 + Math.random() * 0.3), rest: false, s: 1, die: false, bounces: 0 }, init);
    if (reduced) { c.wx *= 0.3; c.wy *= 0.3; }
    k.list.push(c);
    return c;
  }
  const pickKind = () => (Math.random() < state.chips ? 1 : 0);
  function rain() {
    const c = spawn(pickKind(), {});
    if (!c) return;
    c.x = c.r + Math.random() * (W - 2 * c.r); c.y = -c.r * 2 - Math.random() * H * 0.15;
    c.vx = (Math.random() - 0.5) * W * 0.12; c.vy = Math.random() * H * 0.25;
  }
  /** Fontanna monet z punktu (x, y) w górę. */
  function burst(n, x = W / 2, y = H, { spread = 0.55, power = 1 } = {}) {
    n = Math.round(n * factor());
    const v0 = Math.sqrt(2 * G() * H * 0.85) * power;
    for (let i = 0; i < n; i++) {
      const c = spawn(pickKind(), {});
      if (!c) return;
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2 * spread, v = v0 * (0.6 + Math.random() * 0.45);
      c.x = x + (Math.random() - 0.5) * R * 2; c.y = y + R; c.vx = Math.cos(a) * v; c.vy = Math.sin(a) * v;
    }
  }
  const factor = () => Math.max(0.15, particles()) * (reduced ? 0.35 : 1);
  let clinkAt = 0;
  const fx = { onClink: null };
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();
  let spawnAcc = 0;

  function stepCoins(dt) {
    if (state.rate > 0) {
      spawnAcc += state.rate * factor() * dt;
      while (spawnAcc >= 1) { rain(); spawnAcc--; }
    } else spawnAcc = 0;
    const g = G(), vSettle = H * 0.32, now = performance.now();
    kinds.forEach((k, ki) => {
      const L = k.list;
      for (let i = L.length - 1; i >= 0; i--) {
        const c = L[i];
        if (c.die) { c.s -= dt * 4; if (c.s <= 0) { L[i] = L[L.length - 1]; L.pop(); free[ki].push(c); continue; } }
        if (!c.rest) {
          c.vy += g * dt; c.vx *= 1 - 0.25 * dt;
          c.x += c.vx * dt; c.y += c.vy * dt;
          c.rx += c.wx * dt; c.ry += c.wy * dt; c.rz += c.wz * dt;
          if (c.x < c.r && c.vx < 0) c.vx = -c.vx * 0.5; else if (c.x > W - c.r && c.vx > 0) c.vx = -c.vx * 0.5;
          if (state.pile) {
            const b = Math.max(0, Math.min(bins.length - 1, Math.floor(c.x / binW)));
            const floor = H - bins[b];
            if (c.y + c.r * 0.45 > floor && c.vy > 0) {
              if (c.vy > vSettle && c.bounces < 3) {
                c.vy = -c.vy * (0.3 + Math.random() * 0.12); c.vx = c.vx * 0.7 + (Math.random() - 0.5) * H * 0.15;
                c.wx *= 0.7; c.wy *= 0.7; c.bounces++; c.y = floor - c.r * 0.45;
                if (fx.onClink && now - clinkAt > 55) { clinkAt = now; fx.onClink(Math.min(1, c.vy / -H)); }
              } else if (bins[b] < pileMax) {
                // moneta kładzie się na stosie (lekko pochylona – widać awers) i podnosi stos
                const tilt = 0.32 + Math.random() * 0.3;
                c.rest = true; c.y = floor - c.r * Math.sin(tilt) * 0.9;
                c.rx = -(Math.PI / 2 - tilt); c.ry = 0; c.rz = (Math.random() - 0.5) * 0.5;
                c.z = 300 - (c.y / H) * 50 + Math.random() * 20;
                const h = c.r * 0.3;
                for (let d = -2; d <= 2; d++) { const j = b + d; if (j >= 0 && j < bins.length) bins[j] = Math.min(pileMax * 1.15, bins[j] + h * [0.2, 0.55, 1, 0.55, 0.2][d + 2]); }
              } else c.die = true;
            }
          } else if (c.y > H + c.r * 3) { L[i] = L[L.length - 1]; L.pop(); free[ki].push(c); continue; }
        }
      }
      for (let i = 0; i < L.length; i++) {
        const c = L[i];
        _e.set(c.rx, c.ry, c.rz); _q.setFromEuler(_e);
        _p.set(c.x, -c.y, c.z); _s.setScalar(c.r * Math.max(0, c.s));
        k.mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
      }
      k.mesh.count = L.length;
      if (L.length) k.mesh.instanceMatrix.needsUpdate = true;
    });
  }

  // ── fajerwerki: jedna chmura punktów (pula), mieszanie addytywne ──
  const pg = new THREE.BufferGeometry();
  const pPos = new Float32Array(CAP_SPARKS * 3), pCol = new Float32Array(CAP_SPARKS * 3), pA = new Float32Array(CAP_SPARKS), pS = new Float32Array(CAP_SPARKS);
  pg.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('color', new THREE.BufferAttribute(pCol, 3).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aA', new THREE.BufferAttribute(pA, 1).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aS', new THREE.BufferAttribute(pS, 1).setUsage(THREE.DynamicDrawUsage));
  const uPR = { value: 1 };
  const points = new THREE.Points(pg, new THREE.ShaderMaterial({
    uniforms: { uPR },
    vertexShader: `uniform float uPR; attribute float aA, aS; attribute vec3 color; varying vec3 vC; varying float vA;
      void main(){ vC = color; vA = aA; gl_PointSize = aS * uPR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vC; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC * (0.6 + 0.8 * a * a), a * vA); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false,
  }));
  points.frustumCulled = false; points.renderOrder = 3; scene.add(points);
  const sparks = [], sparkFree = Array.from({ length: CAP_SPARKS }, () => ({}));
  const _c = new THREE.Color();
  /** Fajerwerk w (x, y): kula iskier w kolorze tieru + biały brokat i krótki błysk w środku. */
  function firework(x, y, color = '#ffd23d', n = 90) {
    n = Math.round(n * Math.max(0.3, factor()));
    const V = H * 0.42 * (0.8 + Math.random() * 0.4);
    _c.set(color);
    const core = sparkFree.pop();
    if (core) { Object.assign(core, { x, y, vx: 0, vy: 0, life: 0.18, max: 0.18, s: H * 0.2, r: 1, g: 0.95, b: 0.8, grav: 0 }); sparks.push(core); }
    for (let i = 0; i < n && sparkFree.length; i++) {
      const p = sparkFree.pop(), a = Math.random() * Math.PI * 2, v = V * Math.sqrt(Math.random()) * (0.9 + Math.random() * 0.2), white = Math.random() < 0.18;
      const max = 0.9 + Math.random() * 0.7;
      Object.assign(p, { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, s: (white ? 3 : 4.5 + Math.random() * 3) * (H / 700),
        r: white ? 1 : _c.r, g: white ? 1 : _c.g, b: white ? 1 : _c.b, grav: 0.32, tw: white });
      sparks.push(p);
    }
  }
  function stepSparks(dt) {
    const g = G();
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.life -= dt;
      if (p.life <= 0) { sparks[i] = sparks[sparks.length - 1]; sparks.pop(); sparkFree.push(p); continue; }
      p.vy += g * p.grav * dt; p.vx *= 1 - 1.6 * dt; p.vy *= 1 - 1.6 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    for (let i = 0; i < sparks.length; i++) {
      const p = sparks[i], u = p.life / p.max;
      pPos[i * 3] = p.x; pPos[i * 3 + 1] = -p.y; pPos[i * 3 + 2] = 500;
      pCol[i * 3] = p.r; pCol[i * 3 + 1] = p.g; pCol[i * 3 + 2] = p.b;
      pA[i] = Math.pow(u, 1.3) * (p.tw ? 0.5 + 0.5 * Math.sin(p.life * 40) : 1);
      pS[i] = p.s * (0.6 + 0.4 * u);
    }
    pg.setDrawRange(0, sparks.length);
    if (sparks.length) for (const n of ['position', 'color', 'aA', 'aS']) pg.attributes[n].needsUpdate = true;
  }

  return Object.assign(fx, {
    scene, cam, state,
    layout(w, h, pixelRatio = 1) {
      W = Math.max(1, w); H = Math.max(1, h); PR = pixelRatio;
      cam.left = 0; cam.right = W; cam.top = 0; cam.bottom = -H; cam.updateProjectionMatrix();
      uAsp.value = W / H; uPR.value = PR;
      R = Math.max(11, Math.min(30, Math.min(W, H) * 0.034));
      binW = R * 1.3; bins = new Float32Array(Math.ceil(W / binW) + 1);
      pileMax = H * (W / H < 0.8 ? 0.1 : 0.15);
    },
    setPixelRatio(pr) { PR = pr; uPR.value = pr; },
    /** Środek promieni i winiety (piksele płótna). */
    center(x, y) { uC.value.set(x / W, 1 - y / H); },
    rayColor(c) { rays.material.uniforms.uCol.value.set(c); },
    burst, firework,
    /** Koniec: podłoga „otwiera się”, monety spadają poza ekran. */
    drain() {
      state.pile = false; state.rate = 0;
      for (const k of kinds) for (const c of k.list) if (c.rest) { c.rest = false; c.vy = Math.random() * H * 0.1; c.vx = (Math.random() - 0.5) * H * 0.1; c.wx = (Math.random() - 0.5) * 6; }
    },
    /** Natychmiastowe sprzątnięcie (np. wyjście z gry). */
    clear() {
      kinds.forEach((k, ki) => { k.list.forEach((c) => free[ki].push(c)); k.list.length = 0; k.mesh.count = 0; });
      sparks.forEach((p) => sparkFree.push(p)); sparks.length = 0; pg.setDrawRange(0, 0);
      bins.fill(0); Object.assign(state, { dim: 0, rays: 0, rate: 0, pile: true });
    },
    /** Nowa sekwencja: pusty stos, podłoga na miejscu. */
    reset() { bins.fill(0); state.pile = true; },
    update(dt) {
      uDim.value = state.dim;
      rays.material.uniforms.uK.value = state.rays;
      rays.material.uniforms.uT.value += dt * (reduced ? 0.08 : 0.35);
      rays.visible = state.dim > 0.002 || state.rays > 0.002;
      stepCoins(dt); stepSparks(dt);
    },
    active() { return state.dim > 0.002 || state.rays > 0.002 || state.rate > 0 || kinds[0].list.length > 0 || kinds[1].list.length > 0 || sparks.length > 0; },
    stats() { return { coins: kinds[0].list.length, chips: kinds[1].list.length, sparks: sparks.length, resting: kinds.reduce((a, k) => a + k.list.filter((c) => c.rest).length, 0), pile: Math.max(0, ...bins) }; },
    dispose() {
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of ms) { for (const key in m) if (m[key] && m[key].isTexture) m[key].dispose(); m.dispose(); }
      });
    },
  });
}
