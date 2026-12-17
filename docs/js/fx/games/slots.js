/* Diabełskie Kasyno – „Siódemki” na bębnach WebGL (three.js).
   Czysta prezentacja: układ symboli przychodzi z serwera (r.grid), tu tylko go pokazujemy.
   - trzy walce 3D (płaskie kafle wyginane w shaderze na łuk bębna), cieniowanie walca, odblask szyby,
   - symbole rysowane od zera na płótnie (atlas: ostre + rozmyte w pionie do kręcenia),
   - „taśma” bębna jest wirtualna: kafel, który chowa się z tyłu walca, dostaje kolejny symbol,
     a trzy ostatnie pozycje to wynik z serwera,
   - oczekiwanie na trzeci bęben (gdy dwa pierwsze na linii są takie same): dłuższe kręcenie i ciepła poświata,
   - wygrana: wygrywające symbole podskakują i świecą, reszta przygasa; w trybie pełnym – iskry.
   Rysuje tylko, gdy coś się rusza. Bez WebGL albo przy efektach wyłączonych – null (gra zostaje przy bębnach CSS).
   Układ: piksele CSS elementu .reels, (0,0) = środek, y w górę. */
import * as THREE from '../../../vendor/three/three.module.min.js';
import { gsap } from '../../../vendor/gsap/gsap.esm.min.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';

export const SYMS = ['cherry', 'lemon', 'grape', 'bell', 'star', 'diamond', 'seven'];
const FILL = ['cherry', 'cherry', 'lemon', 'lemon', 'grape', 'grape', 'bell', 'bell', 'star', 'diamond', 'seven'];   // tylko wygląd taśmy
const T = 256, COLS = 4;                                   // atlas 1024 × 1024: 7 ostrych + 7 rozmytych
const N = 12, A = (Math.PI * 2) / N;                       // 12 kafli na obwodzie, 30° na kafel

// ───────── symbole (rysowane w kaflu 256 × 256) ─────────
function grad(g, x0, y0, x1, y1, stops) { const l = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => l.addColorStop(o, c)); return l; }
function rgrad(g, x, y, r, stops) { const l = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r); stops.forEach(([o, c]) => l.addColorStop(o, c)); return l; }
function shadow(g, on = true) { g.shadowColor = on ? 'rgba(40,0,10,.35)' : 'transparent'; g.shadowBlur = on ? 10 : 0; g.shadowOffsetY = on ? 5 : 0; }
const DRAW = {
  cherry(g) {
    g.lineCap = 'round';
    g.strokeStyle = '#3f6b1c'; g.lineWidth = 9;
    g.beginPath(); g.moveTo(92, 150); g.quadraticCurveTo(110, 90, 156, 54); g.stroke();
    g.beginPath(); g.moveTo(170, 160); g.quadraticCurveTo(168, 100, 156, 54); g.stroke();
    g.fillStyle = grad(g, 150, 40, 210, 80, [[0, '#7fd34a'], [1, '#2f7a1a']]);
    g.beginPath(); g.moveTo(156, 54); g.quadraticCurveTo(190, 26, 222, 46); g.quadraticCurveTo(192, 74, 156, 54); g.fill();
    shadow(g);
    for (const [x, y, r] of [[88, 176, 50], [172, 184, 46]]) {
      g.fillStyle = rgrad(g, x, y, r, [[0, '#ff6b78'], [0.45, '#e0112b'], [1, '#6e0010']]);
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    shadow(g, false);
    g.fillStyle = 'rgba(255,255,255,.75)';
    for (const [x, y, r] of [[70, 156, 12], [156, 166, 10]]) { g.beginPath(); g.ellipse(x, y, r, r * 0.65, -0.6, 0, Math.PI * 2); g.fill(); }
  },
  lemon(g) {
    shadow(g);
    g.save(); g.translate(128, 136); g.rotate(-0.35);
    g.fillStyle = rgrad(g, 0, 0, 98, [[0, '#fff6a0'], [0.5, '#ffd61f'], [1, '#c98a00']]);
    g.beginPath(); g.moveTo(-104, 0); g.bezierCurveTo(-80, -86, 80, -86, 104, 0); g.bezierCurveTo(80, 86, -80, 86, -104, 0); g.fill();
    shadow(g, false);
    g.fillStyle = '#e0a800'; g.beginPath(); g.ellipse(-104, 0, 12, 9, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(104, 0, 12, 9, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,.6)'; g.beginPath(); g.ellipse(-24, -34, 38, 12, -0.15, 0, Math.PI * 2); g.fill();
    g.restore();
  },
  grape(g) {
    g.strokeStyle = '#5a3a12'; g.lineWidth = 8; g.lineCap = 'round';
    g.beginPath(); g.moveTo(128, 64); g.quadraticCurveTo(134, 40, 150, 28); g.stroke();
    g.fillStyle = grad(g, 130, 40, 200, 80, [[0, '#7fd34a'], [1, '#2f7a1a']]);
    g.beginPath(); g.moveTo(136, 56); g.quadraticCurveTo(176, 22, 206, 52); g.quadraticCurveTo(170, 82, 136, 56); g.fill();
    shadow(g);
    const pts = [[96, 86], [128, 82], [160, 86], [80, 118], [112, 116], [144, 116], [176, 118], [96, 150], [128, 148], [160, 150], [112, 182], [144, 182], [128, 212]];
    for (const [x, y] of pts) {
      g.fillStyle = rgrad(g, x, y, 22, [[0, '#d08cff'], [0.5, '#8a2be2'], [1, '#3a0a66']]);
      g.beginPath(); g.arc(x, y, 22, 0, Math.PI * 2); g.fill();
    }
    shadow(g, false);
    g.fillStyle = 'rgba(255,255,255,.55)';
    for (const [x, y] of pts) { g.beginPath(); g.arc(x - 8, y - 8, 5, 0, Math.PI * 2); g.fill(); }
  },
  bell(g) {
    shadow(g);
    g.fillStyle = grad(g, 50, 0, 210, 0, [[0, '#9a5a00'], [0.3, '#ffd23d'], [0.55, '#fff1a8'], [0.8, '#e0a000'], [1, '#8a4a00']]);
    g.beginPath();
    g.moveTo(128, 34); g.bezierCurveTo(76, 34, 70, 90, 66, 140); g.quadraticCurveTo(62, 176, 36, 192);
    g.lineTo(220, 192); g.quadraticCurveTo(194, 176, 190, 140); g.bezierCurveTo(186, 90, 180, 34, 128, 34); g.fill();
    shadow(g, false);
    g.fillStyle = grad(g, 30, 0, 226, 0, [[0, '#7a3a00'], [0.5, '#ffcf3a'], [1, '#7a3a00']]);
    g.beginPath(); g.roundRect(30, 186, 196, 20, 10); g.fill();
    g.fillStyle = '#7a3a00'; g.beginPath(); g.arc(128, 220, 16, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#b8860b'; g.beginPath(); g.arc(128, 28, 12, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(100, 92, 10, 40, 0.12, 0, Math.PI * 2); g.fill();
  },
  star(g) {
    const pts = (r1, r2) => { const p = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? r2 : r1; p.push([128 + Math.cos(a) * r, 136 + Math.sin(a) * r]); } return p; };
    const path = (p) => { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
    shadow(g);
    g.fillStyle = grad(g, 30, 30, 226, 230, [[0, '#fff3a6'], [0.45, '#ffc21a'], [1, '#b35f00']]);
    path(pts(112, 48)); g.fill();
    shadow(g, false);
    g.lineJoin = 'round'; g.strokeStyle = '#8a4500'; g.lineWidth = 6; path(pts(112, 48)); g.stroke();
    // fazowanie: jaśniejsze trójkąty od środka do ramion
    const o = pts(112, 48);
    for (let i = 0; i < 10; i += 2) {
      g.fillStyle = 'rgba(255,255,255,.28)';
      g.beginPath(); g.moveTo(128, 136); g.lineTo(o[i][0], o[i][1]); g.lineTo(o[(i + 9) % 10][0], o[(i + 9) % 10][1]); g.closePath(); g.fill();
    }
  },
  diamond(g) {
    shadow(g);
    const top = 70, mid = 112, bot = 222;
    g.fillStyle = '#1fb6d8';
    g.beginPath(); g.moveTo(70, top); g.lineTo(186, top); g.lineTo(226, mid); g.lineTo(128, bot); g.lineTo(30, mid); g.closePath(); g.fill();
    shadow(g, false);
    const F = (pts, c) => { g.fillStyle = c; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
    F([[70, top], [100, mid], [30, mid]], '#9ff1ff');
    F([[70, top], [128, top], [100, mid]], '#e6fdff');
    F([[128, top], [156, mid], [100, mid]], '#7fe2f7');
    F([[128, top], [186, top], [156, mid]], '#c8f7ff');
    F([[186, top], [226, mid], [156, mid]], '#3cc8e6');
    F([[30, mid], [100, mid], [128, bot]], '#28b0d2');
    F([[100, mid], [156, mid], [128, bot]], '#5cd6f0');
    F([[156, mid], [226, mid], [128, bot]], '#0f8fb6');
    g.strokeStyle = 'rgba(0,60,90,.55)'; g.lineWidth = 3; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(70, top); g.lineTo(186, top); g.lineTo(226, mid); g.lineTo(128, bot); g.lineTo(30, mid); g.closePath(); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(84, 86); g.lineTo(90, 78); g.lineTo(96, 86); g.lineTo(90, 94); g.closePath(); g.fill();
  },
  seven(g) {
    // diabelska siódemka: gruba „7” z różkami na belce
    const path = () => {
      g.beginPath();
      g.moveTo(52, 58); g.lineTo(210, 58); g.lineTo(212, 92);
      g.bezierCurveTo(168, 132, 142, 172, 132, 226); g.lineTo(84, 226);
      g.bezierCurveTo(92, 172, 122, 130, 158, 100); g.lineTo(52, 100); g.closePath();
    };
    g.fillStyle = '#5a0010';                               // różki
    for (const s of [-1, 1]) {
      const x = 128 + s * 58;
      g.fillStyle = grad(g, x, 20, x, 60, [[0, '#ff4d5e'], [1, '#7a0010']]);
      g.beginPath(); g.moveTo(x - 16, 60); g.quadraticCurveTo(x - 6 * s, 34, x + 14 * s, 18); g.quadraticCurveTo(x + 4 * s, 40, x + 16, 60); g.closePath(); g.fill();
    }
    shadow(g);
    g.lineJoin = 'round'; g.strokeStyle = '#ffcf3a'; g.lineWidth = 16; path(); g.stroke();
    shadow(g, false);
    g.strokeStyle = '#7a3a00'; g.lineWidth = 4; path(); g.stroke();
    g.fillStyle = grad(g, 0, 58, 0, 226, [[0, '#ff5a6a'], [0.45, '#e0112b'], [1, '#7a0010']]);
    path(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.45)';
    g.beginPath(); g.moveTo(60, 64); g.lineTo(204, 64); g.lineTo(204, 72); g.lineTo(60, 72); g.closePath(); g.fill();
  },
};

/** Atlas symboli: kafel i = ostry, 7 + i = rozmyty w pionie. Zwraca płótno. */
function buildAtlas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = T * COLS;
  const g = cv.getContext('2d');
  const tmp = document.createElement('canvas'); tmp.width = tmp.height = T; const tg = tmp.getContext('2d');
  SYMS.forEach((s, i) => {
    tg.clearRect(0, 0, T, T); tg.save(); DRAW[s](tg); tg.restore();
    let x = (i % COLS) * T, y = Math.floor(i / COLS) * T;
    g.drawImage(tmp, x, y);
    const j = i + SYMS.length; x = (j % COLS) * T; y = Math.floor(j / COLS) * T;
    // rozmycie ruchu: średnia z 32 przesuniętych w pionie kopii (sumowanie „lighter” z wagą 1/n) –
    // gęsto i równo, bez widocznych „schodków” z kilku półprzezroczystych kopii
    g.save(); g.beginPath(); g.rect(x, y, T, T); g.clip();
    const n = 32; g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < n; k++) { g.globalAlpha = (1 - Math.cos((2 * Math.PI * (k + 0.5)) / n)) / n; g.drawImage(tmp, x, y + (k / (n - 1) - 0.5) * T * 0.5); }   // okno Hanna: końce smugi wygasają miękko
    g.restore();
  });
  return cv;
}
let atlasCv = null;
const atlas = () => (atlasCv ||= buildAtlas());
/** Ikony symboli (data:URL) – np. do tabeli wypłat, żeby wyglądały jak na bębnach. */
export function icons(size = 48) {
  const a = atlas(), out = {};
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  SYMS.forEach((s, i) => { g.clearRect(0, 0, size, size); g.drawImage(a, (i % COLS) * T, Math.floor(i / COLS) * T, T, T, 0, 0, size, size); out[s] = c.toDataURL('image/png'); });
  return out;
}

// ───────── shader bębna ─────────
const VERT = `
  attribute float aPhi; attribute float aTile; attribute float aGlow; attribute float aPop;
  uniform float uR; uniform float uD;
  varying vec2 vUv; varying float vTile; varying float vGlow; varying float vCos; varying float vY;
  void main() {
    vUv = uv; vTile = aTile; vGlow = aGlow;
    vec3 p = position;
    float phi = aPhi + p.y / uR;                       // kafel wygięty po łuku walca (z zakładką 1,5 px – bez szwów)
    // podskok wygranej: powiększenie kafla wokół jego środka (w płaszczyźnie ekranu)
    float s = aPop;
    float y = uR * sin(aPhi) + (uR * sin(phi) - uR * sin(aPhi)) * s;
    float z = uR * cos(phi) - uR + (s - 1.0) * 24.0;
    vec3 w = vec3(p.x * s, y, z);
    vCos = cos(phi);
    if (cos(aPhi) < -0.1) w = vec3(0.0, 0.0, -1e5);     // tylna strona walca – nie rysujemy
    vec4 mv = modelViewMatrix * vec4(w, 1.0);
    gl_Position = projectionMatrix * mv;
    vY = w.y * uD / (uD - w.z);                        // wysokość na ekranie (px od środka bębna)
  }`;
const FRAG = `
  uniform sampler2D uMap; uniform float uBlur; uniform float uHalf; uniform float uDim; uniform float uWarm; uniform float uCols;
  varying vec2 vUv; varying float vTile; varying float vGlow; varying float vCos; varying float vY;
  vec4 tile(float i, vec2 uv) {
    // numer kafla zaokrąglony: vTile po interpolacji bywa 3,9999 albo 4,0001 i mod/floor dawały wtedy
    // na przemian sąsiedni kafel – poziome paski („kod kreskowy”) na gwiazdce (indeks 4) nawet po zatrzymaniu
    i = floor(i + 0.5);
    float row = floor((i + 0.5) / uCols);
    vec2 cell = vec2(i - row * uCols, row);
    vec2 st = (cell + vec2(uv.x, 1.0 - uv.y)) / uCols;
    return texture2D(uMap, vec2(st.x, 1.0 - st.y));
  }
  void main() {
    if (abs(vY) > uHalf || vCos < 0.0) discard;
    vec2 uv = (vUv - 0.5) / 0.84 + 0.5;                // symbol zajmuje 84% kafla
    vec4 sy = vec4(0.0);
    if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) sy = uBlur < 0.003 ? tile(vTile, uv) : mix(tile(vTile, uv), tile(vTile + 7.0, uv), uBlur);
    vec3 base = mix(vec3(0.86, 0.84, 0.88), vec3(1.0, 0.985, 0.96), smoothstep(-0.2, 1.0, vCos));
    vec3 col = mix(base, sy.rgb, sy.a);
    col *= mix(1.0, 0.42, uDim * (1.0 - vGlow));
    col += vGlow * vec3(1.0, 0.72, 0.18) * 0.22 * (1.0 - sy.a * 0.5);
    float shade = 0.28 + 0.72 * pow(max(vCos, 0.0), 1.6);  // cieniowanie walca – ciemniej u góry i u dołu
    col *= shade;
    float t = vY / uHalf;                              // odblask szyby: miękki pas nad linią wygrywającą
    col += vec3(1.0) * 0.10 * smoothstep(0.62, 0.30, abs(t - 0.42)) * (1.0 - uBlur * 0.5);
    col = mix(col, col * vec3(1.18, 0.86, 0.62) + vec3(0.10, 0.02, 0.0), uWarm * 0.55);
    gl_FragColor = vec4(col, 1.0);
  }`;

/** { reels: element .reels (z trzema .reel w środku), grid: początkowy układ [[góra, środek, dół] × 3] }. */
export function createSlots({ reels, grid }) {
  if (level() === 'off') return null;
  LOADER()?.load?.()?.then((m) => m?.warm?.()).catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.className = 'sl-gl'; canvas.setAttribute('aria-hidden', 'true');
  let renderer;
  try {
    if (!document.createElement('canvas').getContext('webgl2')) return null;
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
  } catch { return null; }
  renderer.setClearColor(0x000000, 0);
  // kolory jak na płótnie atlasu: bez konwersji sRGB↔liniowe (własny shader i tak nie liczy światła)
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const tex = new THREE.CanvasTexture(atlas());
  tex.colorSpace = THREE.NoColorSpace; tex.anisotropy = 4; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  const scene = new THREE.Scene();
  const FOV = 20;
  const cam = new THREE.PerspectiveCamera(FOV, 1, 10, 10000);
  const cols = [0, 1, 2].map(() => {
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: false,
      uniforms: { uMap: { value: tex }, uR: { value: 190 }, uD: { value: 1000 }, uBlur: { value: 0 }, uHalf: { value: 150 }, uDim: { value: 0 }, uWarm: { value: 0 }, uCols: { value: COLS } },
    });
    return { mat, mesh: null, p: 0, strip: new Map(), stopAt: null, stopCb: null, lastP: 0, v: 0, x: 0, w: 110, h: 300, phi: new Float32Array(N), tileA: new Float32Array(N), glow: new Float32Array(N), pop: new Float32Array(N).fill(1) };
  });
  const rnd = () => SYMS.indexOf(FILL[Math.floor(Math.random() * FILL.length)]);
  const idx = (s) => Math.max(0, SYMS.indexOf(s));
  cols.forEach((c, i) => { c.strip.set(1, idx(grid[i][0])); c.strip.set(0, idx(grid[i][1])); c.strip.set(-1, idx(grid[i][2])); });

  function build(c) {
    if (c.mesh) { scene.remove(c.mesh); c.mesh.geometry.dispose(); }
    const R = c.h / 3 / A;                              // kafel = jeden rząd (łuk R·A)
    const geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(c.w, R * A + 1.5, 1, 10));
    geo.instanceCount = N;
    geo.setAttribute('aPhi', new THREE.InstancedBufferAttribute(c.phi, 1));
    geo.setAttribute('aTile', new THREE.InstancedBufferAttribute(c.tileA, 1));
    geo.setAttribute('aGlow', new THREE.InstancedBufferAttribute(c.glow, 1));
    geo.setAttribute('aPop', new THREE.InstancedBufferAttribute(c.pop, 1));
    const mesh = new THREE.Mesh(geo, c.mat);
    mesh.frustumCulled = false;
    mesh.position.x = c.x;
    c.mat.uniforms.uR.value = R; c.mat.uniforms.uHalf.value = c.h / 2;
    c.mesh = mesh; scene.add(mesh);
  }
  /** Kafle walca: kafel k pokazuje pozycję taśmy j ≡ k (mod N) najbliższą bieżącej p. */
  function place(c) {
    const geo = c.mesh.geometry;
    for (let k = 0; k < N; k++) {
      const j = k + N * Math.round((c.p - k) / N);
      if (!c.strip.has(j)) c.strip.set(j, rnd());
      c.phi[k] = (j - c.p) * A;
      c.tileA[k] = c.strip.get(j);
    }
    geo.attributes.aPhi.needsUpdate = true; geo.attributes.aTile.needsUpdate = true;
    geo.attributes.aGlow.needsUpdate = true; geo.attributes.aPop.needsUpdate = true;
  }

  let W = 0, H = 0, D = 1000, dead = false;
  function layout() {
    const r = reels.getBoundingClientRect();
    if (!r.width || !r.height) return;
    W = r.width; H = r.height;
    const pr = Math.min(devicePixelRatio || 1, level() === 'full' ? 2 : 1.5);
    renderer.setPixelRatio(pr); renderer.setSize(W, H, false);
    D = (H / 2) / Math.tan((FOV * Math.PI) / 360);
    cam.aspect = W / H; cam.position.set(0, 0, D); cam.near = D * 0.3; cam.far = D * 3; cam.updateProjectionMatrix();
    const els = [...reels.querySelectorAll('.reel')];
    cols.forEach((c, i) => {
      const e = els[i]?.getBoundingClientRect(); if (!e) return;
      c.x = e.left + e.width / 2 - (r.left + r.width / 2); c.w = e.width; c.h = e.height;
      // środek bębna w pionie (bęben może nie być na środku .reels)
      c.y = (r.top + r.height / 2) - (e.top + e.height / 2);
      c.mat.uniforms.uD.value = D;
      build(c); c.mesh.position.y = c.y; place(c);
    });
    render();
  }
  function render() { if (!dead && W) renderer.render(scene, cam); }

  // pętla tylko w czasie ruchu
  let active = 0, last = 0;
  function frame() {
    const now = performance.now(), dt = last ? Math.max(1 / 240, (now - last) / 1000) : 1 / 60; last = now;
    cols.forEach((c) => {
      // prędkość wygładzana w czasie (nie w klatkach – tak samo przy 60 i 144 Hz); rozmycie rośnie i gaśnie
      // płynnie z prędkością: pełne powyżej 12 symboli/s, zero poniżej 3 – przy hamowaniu symbol wyostrza się stopniowo
      c.v += (Math.abs(c.p - c.lastP) / dt - c.v) * (1 - Math.exp(-dt / 0.035)); c.lastP = c.p;
      const u = Math.min(1, Math.max(0, (c.v - 3) / 9));
      c.mat.uniforms.uBlur.value = u * u * (3 - 2 * u);
      if (c.stopAt !== null && c.p >= c.stopAt) { const cb = c.stopCb; c.stopAt = null; c.stopCb = null; cb?.(); }
      place(c);
    });
    render();
  }
  const on = () => { if (!active++) { last = 0; gsap.ticker.add(frame); } };
  const off = () => { if (active > 0 && !--active) { gsap.ticker.remove(frame); frame(); } };

  reels.classList.add('gl');
  reels.prepend(canvas);
  // utrata kontekstu (np. telefon zwalnia GPU w tle): do czasu odzyskania widać bębny CSS z wynikiem
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); reels.classList.remove('gl'); canvas.style.visibility = 'hidden'; });
  canvas.addEventListener('webglcontextrestored', () => { if (dead) return; tex.needsUpdate = true; reels.classList.add('gl'); canvas.style.visibility = ''; layout(); });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => layout()) : null;
  ro?.observe(reels);
  layout();

  let spinTl = null, winTl = null, settle = null, guard = 0;
  /** Kręcenie do układu z serwera. durs – czas każdego bębna [s], steps – ile symboli przewinąć,
      antic – oczekiwanie na trzeci bęben, onStop(i) – bęben i stanął (dźwięk). Zwraca Promise. */
  function spin(result, { durs = [1.7, 2.25, 2.8], steps = [24, 32, 40], antic = false, onStop = null } = {}) {
    clear();
    finish();
    spinTl = gsap.timeline({ onComplete: () => done() });
    cols.forEach((c, i) => {
      const p0 = Math.round(c.p), end = p0 + Math.max(6, steps[i]);
      // stare pozycje poza widokiem – świeże wypełnienie; trzy ostatnie = wynik
      [...c.strip.keys()].forEach((j) => { if (j > p0 + 2 || j < p0 - 8) c.strip.delete(j); });
      c.strip.set(end + 1, idx(result[i][0])); c.strip.set(end, idx(result[i][1])); c.strip.set(end - 1, idx(result[i][2]));
      c.stopAt = end; c.stopCb = () => onStop?.(i);
      const d = durs[i];
      spinTl.to(c, { p: p0 - 0.18, duration: Math.min(0.14, d * 0.1), ease: 'power1.out' }, 0)   // lekkie cofnięcie przed startem
        .to(c, { p: end, duration: d - Math.min(0.14, d * 0.1), ease: 'back.out(0.9)' }, Math.min(0.14, d * 0.1));
    });
    if (antic) {
      const c = cols[2], t0 = Math.max(0, durs[1] - 0.1), t1 = durs[2];
      spinTl.to(c.mat.uniforms.uWarm, { value: 1, duration: Math.min(0.4, (t1 - t0) * 0.4), ease: 'power1.out' }, t0)
        .to(c.mat.uniforms.uWarm, { value: 0, duration: 0.35, ease: 'power1.in' }, t1);
    }
    on();
    const total = spinTl.duration();
    return new Promise((res) => {
      settle = res;
      // karta w tle: rAF stoi, więc domykamy na zegarze
      clearTimeout(guard); guard = setTimeout(() => finish(), total * 1000 + 400);
    });
  }
  function done() {
    clearTimeout(guard);
    cols.forEach((c) => { c.p = Math.round(c.p); if (c.stopAt !== null) { const cb = c.stopCb; c.stopAt = null; c.stopCb = null; cb?.(); } c.v = 0; c.mat.uniforms.uBlur.value = 0; c.mat.uniforms.uWarm.value = 0; });
    if (spinTl) { spinTl = null; off(); }
    const s = settle; settle = null; s?.();
  }
  /** Natychmiast do końca (wyjście, karta w tle). */
  function finish() { if (spinTl) { spinTl.progress(1); spinTl?.kill(); done(); } }

  /** Środek komórki (bęben i, rząd 0 = góra … 2 = dół) w pikselach okna. */
  function cellCenter(i, row = 1) {
    const r = reels.getBoundingClientRect(), c = cols[i];
    return [r.left + r.width / 2 + c.x, r.top + r.height / 2 - c.y + (row - 1) * (c.h / 3)];
  }
  /** Wygrana: cells – lista [bęben, rząd]; mult – mnożnik (siła efektu). */
  function win(cells, mult = 1) {
    if (!cells.length || level() === 'off') return;
    clear(true);
    const k = (i, row) => { const c = cols[i]; const j = Math.round(c.p) + (1 - row); return ((j % N) + N) % N; };
    winTl = gsap.timeline({ onComplete: () => { winTl = null; off(); } });
    cols.forEach((c) => winTl.to(c.mat.uniforms.uDim, { value: 1, duration: 0.3, ease: 'power1.out' }, 0));
    cells.forEach(([i, row], n) => {
      const c = cols[i], f = k(i, row);
      const o = { g: 0, s: 1 };
      const sync = () => { c.glow[f] = o.g; c.pop[f] = o.s; };
      winTl.to(o, { g: 1, duration: 0.25, onUpdate: sync }, n * 0.08)
        .to(o, { s: 1.14, duration: 0.18, ease: 'power2.out', onUpdate: sync }, n * 0.08)
        .to(o, { s: 1, duration: 0.6, ease: 'elastic.out(1, 0.45)', onUpdate: sync }, n * 0.08 + 0.18);
    });
    // przygaszenie i poświata zostają do następnego spinu (bez migania)
    on();
    if (level() === 'full') {
      const n = Math.min(70, 14 + Math.round(Math.log10(Math.max(1, mult)) * 22));
      cells.forEach(([i, row], m) => setTimeout(() => { if (!dead) { const [x, y] = cellCenter(i, row); LOADER()?.sparks?.(x, y, { n, color: mult >= 50 ? '#ff7a1a' : '#ffd23d' }); } }, 80 * m + 120));
    }
  }
  /** Zdejmuje podświetlenie wygranej. */
  function clear(keepTl = false) {
    if (winTl && !keepTl) { winTl.kill(); winTl = null; off(); }
    cols.forEach((c) => { c.glow.fill(0); c.pop.fill(1); c.mat.uniforms.uDim.value = 0; });
    if (W) { cols.forEach(place); render(); }
  }
  function dispose() {
    finish(); clear();
    dead = true;
    while (active > 0) off();
    gsap.ticker.remove(frame);
    ro?.disconnect();
    renderer.forceContextLoss?.();      // najpierw kontekst: po jego odzyskaniu kasowanie starych buforów sypie ostrzeżeniami
    cols.forEach((c) => { c.mesh?.geometry.dispose(); c.mat.dispose(); });
    tex.dispose(); renderer.dispose();
    canvas.remove(); reels.classList.remove('gl');
  }
  /** Do testów: bieżący układ widoczny na bębnach (nazwy symboli). */
  function shown() { return cols.map((c) => { const p = Math.round(c.p); return [p + 1, p, p - 1].map((j) => SYMS[c.strip.get(j)]); }); }
  const blur = () => cols.map((c) => c.mat.uniforms.uBlur.value);
  return { spin, win, clear, finish, dispose, layout, cellCenter, shown, blur, canvas };
}
