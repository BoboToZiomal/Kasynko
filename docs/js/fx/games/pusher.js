/* Diabełskie Kasyno – Coin Pusher w 3D (three.js, wspólny silnik efektów).
   Czysta prezentacja: położenia monet i nagród oraz każdy ruch spychacza liczy baza (dk_cp_drop); gra odtwarza je
   tweenami jak dotąd, a tu tylko rysujemy ten sam stan w 3D i dokładamy efekty, które niczego nie zmieniają:
   - metalowe monety (nominał = kolor i tłoczenie), nagrody jako bryły, spychacz, rynny, taca na wygrane,
   - wrzucana moneta koziołkuje w locie i lekko się chybocze po upadku,
   - monety zepchnięte z przodu zsuwają się z krawędzi i spadają na tacę (fizyka prezentacyjna), z boku – do rynny,
   - jackpot: fontanna złotych monet z tacy i błysk światła.
   Bez WebGL / przy efektach wyłączonych – null (gra rysuje dawny stół 2D). */
import * as THREE from '../../../vendor/three/three.module.min.js';
import { RoomEnvironment } from '../../../vendor/three/addons/RoomEnvironment.js';
import { QualityGovernor } from '../quality.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';

// świat jak w grze: x −1…1 (|x| > 1 – rynna), y −0,5 (tył spychacza) … D (przednia krawędź), z – wysokość
const D = 1.7, R = 0.11, RI = 0.13, PUSH = 0.3, CH = 0.85;
const ZS = 0.55;                 // z gry → wysokość w scenie
const T = 0.034;                 // grubość monety
const RAILZ = 0.9;               // wysokość szyny wrzutu (z gry)
const TRAY_Y = -0.42, TRAY_Z0 = D + 0.06, TRAY_Z1 = D + 0.44;
const COIN_COL = {
  10: ['#f4f7fb', '#b9c3cf', '#6c7787', '#5b6676'],
  100: ['#fff3b0', '#f6c544', '#a8731a', '#8a5a10'],
  1000: ['#ffd0c0', '#ff5a5a', '#8f1022', '#5a0612'],
};
const KINDS = [null, 'fire', 'gem', 'cup', 'skull'];
const MULT = { fire: 3, gem: 5, cup: 10, skull: 25 };
const GLOW = { fire: '#ff7a1a', gem: '#5ee7ff', cup: '#ffd54a', skull: '#ffd54a' };

/** Tłoczenie awersu: gradient, rant, kropki, trójząb i nominał. */
function capTexture(tier) {
  const [c1, c2, c3, c4] = COIN_COL[tier];
  const s = 256, cv = document.createElement('canvas'); cv.width = cv.height = s;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(s * 0.38, s * 0.34, s * 0.04, s / 2, s / 2, s * 0.52);
  gr.addColorStop(0, c1); gr.addColorStop(0.6, c2); gr.addColorStop(1, c3);
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
  g.strokeStyle = c3; g.lineWidth = s * 0.05; g.beginPath(); g.arc(s / 2, s / 2, s * 0.46, 0, 6.29); g.stroke();
  g.strokeStyle = c4; g.lineWidth = s * 0.018; g.beginPath(); g.arc(s / 2, s / 2, s * 0.36, 0, 6.29); g.stroke();
  g.fillStyle = c4;
  for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; g.beginPath(); g.arc(s / 2 + Math.cos(a) * s * 0.41, s / 2 + Math.sin(a) * s * 0.41, s * 0.011, 0, 6.29); g.fill(); }
  g.strokeStyle = c4; g.lineWidth = s * 0.035; g.lineCap = 'round';
  const k = s * 0.15, cx = s / 2, cy = s * 0.46;
  g.beginPath(); g.moveTo(cx, cy + k); g.lineTo(cx, cy - k * 0.8);
  g.moveTo(cx - k * 0.65, cy - k * 0.8); g.quadraticCurveTo(cx - k * 0.6, cy, cx, cy); g.quadraticCurveTo(cx + k * 0.6, cy, cx + k * 0.65, cy - k * 0.8); g.stroke();
  g.font = `900 ${s * 0.085}px Rubik, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(tier), s / 2, s * 0.7);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
/** Napis neonowy nad stołem i siatka sukna. */
function signTexture() {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 160;
  const g = cv.getContext('2d');
  g.fillStyle = '#12040a'; g.fillRect(0, 0, 1024, 160);
  g.font = '900 96px Anton, Impact, Rubik, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = '#ff2d4a'; g.shadowBlur = 26; g.fillStyle = '#ff8a9a';
  g.fillText('DIABELSKI PUSHER', 512, 84); g.shadowBlur = 0; g.fillStyle = '#ffd9de'; g.fillText('DIABELSKI PUSHER', 512, 84);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function feltTexture() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 512;
  const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, '#3d0a1a'); gr.addColorStop(1, '#7a1026');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 512);
  g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 2;
  for (let y = 0; y <= 512; y += 512 / 11) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke(); }
  for (let x = 0; x <= 256; x += 256 / 5) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 512); g.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function labelTexture(text) {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
  const g = cv.getContext('2d');
  g.font = '900 40px Rubik, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(text, 64, 34); g.fillStyle = '#fff'; g.fillText(text, 64, 34);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function glowTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

/** { wrap: .cp-wrap, base: płótno 2D gry (rozmiar i zdarzenia), tier }. */
export function createPusher({ wrap, base, tier = 10 }) {
  if (level() === 'off') return null;
  LOADER()?.load?.()?.then((m) => m?.warm?.()).catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.className = 'cp-gl'; canvas.setAttribute('aria-hidden', 'true');
  let renderer;
  try {
    if (!document.createElement('canvas').getContext('webgl2')) return null;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch { return null; }
  const lite = () => level() !== 'full';
  const phone = Math.min(screen.width, screen.height) < 700;
  const gov = new QualityGovernor({ target: phone ? 45 : 60, start: phone ? 1 : 0, devicePixelRatio: Math.min(devicePixelRatio || 1, 2), onChange: () => size(true) });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(0x0b0408, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0b0408, 6, 11);
  {
    const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
    for (const [x, y, z, c] of [[-5, 3, 3, '#ff3a2a'], [5, 2, -2, '#ff9a3a'], [0, 6, 2, '#ffe2b0']]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(4, 3), new THREE.MeshBasicMaterial({ color: c }));
      p.material.color.multiplyScalar(5); p.position.set(x, y, z); p.lookAt(0, 0, 0); room.add(p);
    }
    scene.environment = pmrem.fromScene(room, 0.04).texture;
    scene.environmentIntensity = 0.55;
    room.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    pmrem.dispose();
  }
  const cam = new THREE.PerspectiveCamera(46, 1, 0.1, 30);
  const target = new THREE.Vector3(0, 0.08, 0.7);
  scene.add(new THREE.HemisphereLight(0xffe8e0, 0x2a0810, 0.7));
  const key = new THREE.DirectionalLight(0xfff2e0, 2.3);
  key.position.set(-1.4, 3.6, 2.6); key.target.position.set(0, 0, 0.7);
  key.shadow.mapSize.set(phone ? 512 : 1024, phone ? 512 : 1024); key.shadow.bias = -0.0008; key.shadow.normalBias = 0.01;
  Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 1.8, bottom: -1.6, near: 0.5, far: 8 });
  scene.add(key, key.target);
  const rim = new THREE.PointLight(0xff2244, 3, 4, 1.6); rim.position.set(0, 0.75, -0.7); scene.add(rim);
  const flashL = new THREE.PointLight(0xffd54a, 0, 6, 1.5); flashL.position.set(0, 0.6, D + 0.4); scene.add(flashL);

  // ── automat ──
  const mats = [], geos = [], texs = [];
  const M = (o) => { const m = new THREE.MeshStandardMaterial(o); mats.push(m); return m; };
  const G = (g) => { geos.push(g); return g; };
  const box = (w, h, d, mat, x, y, z, shadow = true) => {
    const m = new THREE.Mesh(G(new THREE.BoxGeometry(w, h, d)), mat); m.position.set(x, y, z);
    m.receiveShadow = shadow; scene.add(m); return m;
  };
  const felt = feltTexture(); texs.push(felt);
  const L = (o) => { const m = new THREE.MeshLambertMaterial(o); mats.push(m); return m; };
  const mFelt = L({ map: felt });
  const mWall = L({ color: 0x3a0c18 });
  const mGold = M({ color: 0xf6c544, roughness: 0.28, metalness: 1 });
  const mDark = L({ color: 0x07020a });
  const table = new THREE.Mesh(G(new THREE.PlaneGeometry(2, D + 0.5)), mFelt);
  table.rotation.x = -Math.PI / 2; table.position.set(0, 0, (D - 0.5) / 2); table.receiveShadow = true; scene.add(table);
  for (const sx of [-1, 1]) {
    box(0.14, 0.02, D + 0.7, mDark, sx * 1.07, -0.07, (D - 0.7) / 2);                 // rynna
    box(0.05, 0.3, D + 0.9, mWall, sx * 1.165, 0.07, (D - 0.9) / 2);                   // ściana boczna
    box(0.06, 0.018, D + 0.9, mGold, sx * 1.165, 0.228, (D - 0.9) / 2, false);         // złota listwa
    box(0.012, 0.012, D + 0.5, mGold, sx * 1.0, 0.004, (D - 0.5) / 2, false);          // krawędź stołu
  }
  box(2.38, 0.95, 0.12, mWall, 0, 0.36, -0.86);                                          // tylna ściana
  const signTex = signTexture(); texs.push(signTex);
  const sign = new THREE.Mesh(G(new THREE.PlaneGeometry(1.75, 0.27)), new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false }));
  mats.push(sign.material); sign.position.set(0, 0.68, -0.795); scene.add(sign);
  box(2.38, 0.03, 0.06, mGold, 0, RAILZ * ZS, -0.62, false);                             // szyna wrzutu
  box(2.3, 0.035, 0.05, mGold, 0, 0.0, D + 0.025, false);                               // przednia krawędź
  box(2.3, 0.02, TRAY_Z1 - TRAY_Z0 + 0.02, mDark, 0, TRAY_Y - 0.01, (TRAY_Z0 + TRAY_Z1) / 2);   // dno tacy
  box(2.3, 0.4, 0.03, mWall, 0, TRAY_Y + 0.12, TRAY_Z1 + 0.015);                       // przód tacy
  box(2.3, 0.02, 0.05, mGold, 0, TRAY_Y + 0.33, TRAY_Z1 + 0.015, false);
  box(2.3, 0.42, 0.02, mDark, 0, TRAY_Y + 0.2, TRAY_Z0 - 0.02);                       // ścianka pod krawędzią

  // spychacz
  const PH = 0.11;
  const mPush = L({ color: 0x6a0f22 });
  const pusher = new THREE.Mesh(G(new THREE.BoxGeometry(2, PH, 1)), mPush);
  pusher.castShadow = true; pusher.receiveShadow = true; scene.add(pusher);
  const trim = new THREE.Mesh(G(new THREE.BoxGeometry(2, 0.014, 0.014)), mGold); scene.add(trim);
  const mLamp = M({ color: 0x3a2a10, emissive: 0xffc23a, emissiveIntensity: 0.6, roughness: 0.4 });
  const lamps = [];
  for (let i = 0; i < 7; i++) { const l = new THREE.Mesh(G(new THREE.SphereGeometry(0.018, 12, 8)), mLamp); l.userData.x = -0.85 + (1.7 * i) / 6; lamps.push(l); scene.add(l); }

  // ── monety ──
  const coinGeo = G(new THREE.CylinderGeometry(R, R, T, 28, 1));
  const mSide = M({ color: 0xffffff, metalness: 0.9, roughness: 0.34 });
  const mCap = M({ color: 0xffffff, metalness: 0.75, roughness: 0.3 });
  let capTex = null;
  function setTier(t) {
    tier = COIN_COL[t] ? t : 10;
    capTex?.dispose(); capTex = capTexture(tier);
    mCap.map = capTex; mCap.needsUpdate = true;
    mSide.color.set(COIN_COL[tier][1]);
    dirty = true;
  }
  const MAXC = 160;
  const coins = new THREE.InstancedMesh(coinGeo, [mSide, mCap, mCap], MAXC);
  coins.castShadow = true; coins.receiveShadow = true; coins.frustumCulled = false; coins.count = 0;
  scene.add(coins);
  // monety na tacy (zepchnięte z przodu) – ta sama bryła, fizyka prezentacyjna
  const MAXT = 70;
  const tray = new THREE.InstancedMesh(coinGeo, [mSide, mCap, mCap], MAXT);
  tray.castShadow = false; tray.frustumCulled = false; tray.count = 0; scene.add(tray);
  const tcs = [];
  // fontanna jackpotu: złote monety
  const fCap = capTexture(100); texs.push(fCap);
  const mFSide = M({ color: COIN_COL[100][1], metalness: 0.9, roughness: 0.3 });
  const mFCap = M({ map: fCap, metalness: 0.75, roughness: 0.28 });
  const MAXF = 180;
  const fount = new THREE.InstancedMesh(coinGeo, [mFSide, mFCap, mFCap], MAXF);
  fount.frustumCulled = false; fount.count = 0; scene.add(fount);
  const fcs = [];

  // ── nagrody ──
  const glowTex = glowTexture(); texs.push(glowTex);
  const itemMats = {
    fire: [M({ color: 0xff5a1a, emissive: 0xff3a0a, emissiveIntensity: 1.4, roughness: 0.5 }), M({ color: 0xffd54a, emissive: 0xffc23a, emissiveIntensity: 1.6, roughness: 0.5 })],
    gem: [M({ color: 0x5ee7ff, emissive: 0x1fa8d6, emissiveIntensity: 0.55, roughness: 0.08, metalness: 0.1, flatShading: true })],
    cup: [M({ color: 0xf6c544, roughness: 0.22, metalness: 1 }), M({ color: 0xd4142e, emissive: 0x8a0010, emissiveIntensity: 0.6, roughness: 0.2 })],
    skull: [M({ color: 0xf6c544, roughness: 0.25, metalness: 1 }), M({ color: 0x1a0800, roughness: 0.8 })],
  };
  const itemGeo = {
    flame: G(new THREE.ConeGeometry(RI * 0.75, RI * 2, 18)), flame2: G(new THREE.ConeGeometry(RI * 0.42, RI * 1.3, 14)),
    gem: G(new THREE.OctahedronGeometry(RI * 0.9, 0)),
    cup: G(new THREE.LatheGeometry([[0, 0], [0.6, 0], [0.6, 0.08], [0.15, 0.18], [0.12, 0.55], [0.55, 0.8], [0.75, 1.35], [0.7, 1.4], [0, 0.95]].map(([x, y]) => new THREE.Vector2(x * RI, y * RI)), 24)),
    ball: G(new THREE.SphereGeometry(RI * 0.16, 12, 10)),
    skull: G(new THREE.SphereGeometry(RI * 0.75, 22, 16)), jaw: G(new THREE.BoxGeometry(RI * 0.8, RI * 0.45, RI * 0.6)), eye: G(new THREE.SphereGeometry(RI * 0.2, 10, 8)),
  };
  const labels = {};
  for (const k of Object.keys(MULT)) { labels[k] = labelTexture(`×${MULT[k]}`); texs.push(labels[k]); }
  function makeItem(kind) {
    const g = new THREE.Group(), body = new THREE.Group();
    const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; body.add(m); return m; };
    const im = itemMats[kind];
    if (kind === 'fire') { add(itemGeo.flame, im[0], 0, RI, 0); add(itemGeo.flame2, im[1], 0, RI * 0.68, RI * 0.22); }
    else if (kind === 'gem') add(itemGeo.gem, im[0], 0, RI * 1.15, 0, 1, 1.3, 1).rotation.y = 0.4;
    else if (kind === 'cup') { add(itemGeo.cup, im[0], 0, 0, 0); add(itemGeo.ball, im[1], 0, RI * 1.0, RI * 0.66); }
    else { add(itemGeo.skull, im[0], 0, RI * 1.05, 0); add(itemGeo.jaw, im[0], 0, RI * 0.4, RI * 0.12); add(itemGeo.eye, im[1], -RI * 0.3, RI * 1.08, RI * 0.6); add(itemGeo.eye, im[1], RI * 0.3, RI * 1.08, RI * 0.6); }
    body.scale.setScalar(1.25);
    g.add(body);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: GLOW[kind], transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.set(RI * 4.2, RI * 4.2, 1); halo.position.y = RI * 0.9; g.add(halo);
    const lab = new THREE.Sprite(new THREE.SpriteMaterial({ map: labels[kind], transparent: true, depthWrite: false, depthTest: false }));
    lab.scale.set(0.22, 0.11, 1); lab.position.y = RI * 3.1; lab.renderOrder = 5; g.add(lab);
    g.userData = { body, halo, lab };
    return g;
  }
  const items = new Map();       // id → grupa

  // celownik: półprzezroczysta moneta na szynie i tor do krawędzi
  const ghost = new THREE.Mesh(coinGeo, M({ color: 0xffd54a, transparent: true, opacity: 0.45, emissive: 0x6a4a00, metalness: 0.4, roughness: 0.4 }));
  ghost.visible = false; scene.add(ghost);
  const track = new THREE.Mesh(G(new THREE.PlaneGeometry(R * 2, D - PUSH - R)), new THREE.MeshBasicMaterial({ color: 0xffd54a, transparent: true, opacity: 0.09, depthWrite: false }));
  mats.push(track.material);
  track.rotation.x = -Math.PI / 2; track.position.set(0, 0.003, (PUSH + R + D) / 2); track.visible = false; scene.add(track);

  // ── rozmiar i kamera ──
  let W = 0, H = 0, dirty = true, lost = false, dead = false, visible = true, frames = 0, lastSig = NaN, lastT = 0, flash = 0;
  const FIT = [[-1.19, 0, -0.5], [1.19, 0, -0.5], [-0.9, 0.84, -0.8], [0.9, 0.84, -0.8], [0, TRAY_Y + 0.2, TRAY_Z1], [-1.19, TRAY_Y + 0.33, TRAY_Z1], [1.19, TRAY_Y + 0.33, TRAY_Z1]].map((p) => new THREE.Vector3(...p));
  const DIR = new THREE.Vector3(0, 0.9, 1).normalize(), V = new THREE.Vector3();
  function size(force) {
    const w = base.clientWidth, h = base.clientHeight;
    if (!w || !h) return;
    if (!force && w === W && h === H) return;
    W = w; H = h;
    renderer.setPixelRatio(Math.min(gov.settings.pixelRatio, lite() ? 1.5 : 2)); renderer.setSize(W, H, false);
    const sh = !lite() && gov.settings.shadows;
    if (renderer.shadowMap.enabled !== sh) { renderer.shadowMap.enabled = sh; key.castShadow = sh; mats.forEach((m) => { m.needsUpdate = true; }); }
    cam.aspect = W / H;
    // odległość kamery: cały automat (napis, stół, taca) mieści się w kadrze
    let d = 1.5;
    for (let i = 0; i < 60; i++) {
      cam.position.copy(target).addScaledVector(DIR, d); cam.lookAt(target); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      const fits = FIT.every((p) => { V.copy(p).project(cam); return Math.abs(V.x) < 0.97 && Math.abs(V.y) < 0.95 && V.z < 1; });
      if (fits) break;
      d *= 1.03;
    }
    dirty = true;
  }

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; wrap.classList.remove('gl'); });
  canvas.addEventListener('webglcontextrestored', () => { if (dead) return; lost = false; wrap.classList.add('gl'); size(true); });
  const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; }) : null;
  io?.observe(wrap);
  wrap.classList.add('fxx', 'gl');
  base.before(canvas);
  setTier(tier);
  size(true);
  // shadery wszystkich brył kompilujemy od razu (inaczej pierwsza nagroda na stole przycina klatkę)
  {
    const tmp = Object.keys(MULT).map((k, i) => { const g = makeItem(k); g.position.set(-0.6 + i * 0.4, 0, 0.8); scene.add(g); return g; });
    coins.count = 1; tray.count = 1; fount.count = 1;
    try { renderer.compile(scene, cam); } catch { /* kompilacja wstępna nie jest konieczna */ }
    coins.count = 0; tray.count = 0; fount.count = 0;
    for (const g of tmp) { scene.remove(g); g.userData.halo.material.dispose(); g.userData.lab.material.dispose(); }
  }

  // ── kolejne klatki ──
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P3 = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1);
  const prevZ = new Map(), landAt = new Map();
  let prevFace = null;
  /** Obrót monety: koziołkowanie w locie, chybotanie po upadku, przechył przy spadaniu z krawędzi. */
  function pose(o, now) {
    let rx = 0, rz = 0;
    const pz = prevZ.get(o.id) ?? o.z;
    if (pz > 0.003 && o.z <= 0.003) landAt.set(o.id, now);
    prevZ.set(o.id, o.z);
    if (o.z > 0.003) { rx = o.z * 5.2 + (o.id % 7) * 0.3; rz = o.z * 1.6; }
    else if (o.z < -0.002) {
      if (Math.abs(o.x) > 1.0) rz = Math.sign(o.x) * o.z * 2.6;
      else rx = -o.z * 2.8;
    } else {
      const la = landAt.get(o.id);
      if (la != null) {
        const t = (now - la) / 1000;
        if (t < 0.9) { const a = 0.2 * Math.exp(-t * 6.5) * Math.sin(t * 30); rx = a; rz = a * 0.6; }
        else landAt.delete(o.id);
      }
    }
    return [rx, rz];
  }
  const busyFx = () => tcs.length > 0 || fcs.length > 0 || landAt.size > 0 || flash > 0.01;

  /** Klatka: bodies – ciała z gry ({id, k, x, y, z, a, rot}), face – położenie czoła spychacza, aim – x celu albo null. */
  function frame({ bodies, face = 0, aim = null, now = performance.now() }) {
    if (dead || lost) return;
    size(false);
    const dt = Math.min(0.05, lastT ? (now - lastT) / 1000 : 0.016); lastT = now;
    gov.tick(dt);
    // podpis stanu: rysujemy tylko, gdy coś się zmieniło (stół w spoczynku nie grzeje GPU)
    let sig = face * 977 + (aim ?? 9) * 131 + bodies.length;
    for (const b of bodies) sig += b.x * 31.7 + b.y * 17.3 + b.z * 13.1 + b.a * 3 + b.id * 0.001;
    if (sig !== lastSig || busyFx() || dirty) {
      lastSig = sig; dirty = false;
    } else return;
    if (!visible) return;
    // spychacz
    pusher.scale.z = face + 0.62; pusher.position.set(0, PH / 2, (face - 0.62) / 2);
    trim.position.set(0, PH, face);
    const moving = Math.abs(face - (prevFace ?? face)) > 1e-5; prevFace = face;
    mLamp.emissiveIntensity += ((moving ? 2.6 : 0.6) - mLamp.emissiveIntensity) * 0.25;
    for (const l of lamps) l.position.set(l.userData.x, PH * 0.5, face + 0.012);
    // monety i nagrody
    let n = 0;
    const seen = new Set();
    for (const o of bodies) {
      if (o.gone || o.a < 0.03) continue;
      const [rx, rz] = pose(o, now);
      if (!o.k) {
        if (n >= MAXC) continue;
        E.set(rx, o.rot || 0, rz); Q.setFromEuler(E);
        P3.set(o.x, o.z * ZS + T / 2, o.y);
        M4.compose(P3, Q, S1); coins.setMatrixAt(n++, M4);
      } else {
        seen.add(o.id);
        let g = items.get(o.id);
        if (!g) { g = makeItem(KINDS[o.k] || 'fire'); items.set(o.id, g); scene.add(g); }
        g.position.set(o.x, o.z * ZS, o.y);
        g.userData.body.rotation.set(rx * 0.6, 0, rz * 0.6);
        g.userData.lab.visible = o.z > -0.05 && o.a > 0.5;
        g.userData.halo.material.opacity = 0.55 * o.a;
      }
    }
    coins.count = n; coins.instanceMatrix.needsUpdate = true;
    for (const [id, g] of items) if (!seen.has(id)) { scene.remove(g); g.userData.halo.material.dispose(); g.userData.lab.material.dispose(); items.delete(id); }
    for (const id of prevZ.keys()) if (!bodies.some((b) => b.id === id)) { prevZ.delete(id); landAt.delete(id); }
    // celownik
    ghost.visible = track.visible = aim != null;
    if (aim != null) { ghost.position.set(aim, RAILZ * ZS * 0.92, 0.16); track.position.x = aim; }
    stepTray(dt); stepFount(dt);
    flash *= Math.pow(0.04, dt); flashL.intensity = flash * 7;
    renderer.render(scene, cam);
    frames++;
  }

  // ── taca: monety zepchnięte z przodu ──
  /** Ciało zniknęło za krawędzią: front – spada na tacę, side – do rynny (nic). */
  function fallOut(x, k, where) {
    if (where !== 'f' || k || dead) return;
    if (tcs.length >= MAXT) tcs.shift();
    tcs.push({ p: new THREE.Vector3(x, -0.28, D + 0.16), v: new THREE.Vector3((Math.random() - 0.5) * 0.4, -0.4, 0.55 + Math.random() * 0.35),
      r: new THREE.Euler(1.2, Math.random() * 6, 0), w: new THREE.Vector3(4 + Math.random() * 4, 0, (Math.random() - 0.5) * 3), rest: 0, life: 0 });
    dirty = true;
  }
  function stepTray(dt) {
    let n = 0;
    for (let i = tcs.length - 1; i >= 0; i--) {
      const c = tcs[i];
      c.life += dt;
      if (c.rest < 1) {
        c.v.y -= 9 * dt; c.p.addScaledVector(c.v, dt);
        c.r.x += c.w.x * dt; c.r.z += c.w.z * dt;
        if (c.p.z > TRAY_Z1 - R) { c.p.z = TRAY_Z1 - R; c.v.z *= -0.35; }
        if (c.p.y < TRAY_Y + T / 2) {
          c.p.y = TRAY_Y + T / 2; c.v.y *= -0.28; c.v.x *= 0.6; c.v.z *= 0.6;
          c.w.multiplyScalar(0.5); c.r.x *= 0.4; c.r.z *= 0.4;
          if (Math.abs(c.v.y) < 0.15) { c.rest = 1; c.r.x = 0; c.r.z = 0; c.v.set(0, 0, 0); }
        }
      } else c.rest += dt;
      const fade = c.rest > 2.2 ? Math.max(0, 1 - (c.rest - 2.2) / 0.6) : 1;
      if (fade <= 0 || c.life > 6) { tcs.splice(i, 1); continue; }
    }
    for (const c of tcs) {
      const fade = c.rest > 2.2 ? Math.max(0.001, 1 - (c.rest - 2.2) / 0.6) : 1;
      Q.setFromEuler(c.r); M4.compose(c.p, Q, P3.set(fade, fade, fade)); tray.setMatrixAt(n++, M4);
    }
    tray.count = n; tray.instanceMatrix.needsUpdate = true;
  }

  // ── jackpot: fontanna monet z tacy ──
  function jackpot() {
    if (dead) return;
    const n = Math.round((lite() ? 60 : MAXF) * Math.max(0.35, gov.settings.particles));
    for (let i = 0; i < n; i++) {
      if (fcs.length >= MAXF) break;
      const a = Math.random() * Math.PI * 2, sp = 0.4 + Math.random() * 0.9;
      fcs.push({ p: new THREE.Vector3((Math.random() - 0.5) * 1.2, TRAY_Y + 0.05, (TRAY_Z0 + TRAY_Z1) / 2), v: new THREE.Vector3(Math.cos(a) * sp, 3 + Math.random() * 1.8, Math.sin(a) * sp * 0.5 - 0.35),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6), w: new THREE.Vector3(Math.random() * 12 - 6, Math.random() * 4, Math.random() * 12 - 6), life: -i * 0.012 });
    }
    flash = 1;
    dirty = true;
  }
  function stepFount(dt) {
    let n = 0;
    for (let i = fcs.length - 1; i >= 0; i--) {
      const c = fcs[i];
      c.life += dt;
      if (c.life < 0) continue;
      c.v.y -= 6 * dt; c.p.addScaledVector(c.v, dt);
      c.r.x += c.w.x * dt; c.r.y += c.w.y * dt; c.r.z += c.w.z * dt;
      if (c.life > 2.8 || c.p.y < -1.2) fcs.splice(i, 1);
    }
    for (const c of fcs) {
      if (c.life < 0) continue;
      const s = c.life > 2.3 ? Math.max(0.001, 1 - (c.life - 2.3) / 0.5) : 1;
      Q.setFromEuler(c.r); M4.compose(c.p, Q, P3.set(s, s, s)); fount.setMatrixAt(n++, M4);
    }
    fount.count = n; fount.instanceMatrix.needsUpdate = true;
  }

  // ── wejście: celowanie i rzut punktów świata na ekran ──
  const ray = new THREE.Raycaster(), NDC = new THREE.Vector2();
  const PL_TABLE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), PL_BACK = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.16);
  /** x stołu (−CH…CH) pod kursorem albo null (poniżej przedniej krawędzi). */
  function pick(clientX, clientY) {
    const r = base.getBoundingClientRect();
    NDC.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(NDC, cam);
    if (ray.ray.intersectPlane(PL_TABLE, P3) && P3.z <= D + 0.03) return Math.max(-CH, Math.min(CH, P3.x));
    if (ray.ray.intersectPlane(PL_BACK, P3) && P3.y >= 0 && P3.y < 2) return Math.max(-CH, Math.min(CH, P3.x));
    return null;
  }
  /** Punkt gry (x, y, z) → piksele płótna: { X, Y, s } (s – skala perspektywy, 1 przy przedniej krawędzi). */
  const SREF = new THREE.Vector3();
  function project(x, y, z = 0) {
    P3.set(x, z * ZS, y).project(cam);
    const d0 = cam.position.distanceTo(SREF.set(0, 0, D)), d = cam.position.distanceTo(V.set(x, z * ZS, y));
    return { X: (P3.x + 1) / 2 * W, Y: (1 - P3.y) / 2 * H, s: d0 / d };
  }

  /** Miejsce na podpowiedź: ciemne pole między krawędzią stołu a złotą listwą tacy (piksele płótna). */
  const hintAt = () => {
    const a = project(0, D, 0), b = project(0, TRAY_Z1, (TRAY_Y + 0.33) / ZS);
    return { X: a.X, Y: (a.Y + b.Y) / 2 };
  };

  function dispose() {
    dead = true;
    io?.disconnect();
    renderer.forceContextLoss?.();       // najpierw kontekst (po odzyskaniu stare bufory należą do poprzedniego)
    for (const g of items.values()) { g.userData.halo.material.dispose(); g.userData.lab.material.dispose(); }
    geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); texs.forEach((t) => t.dispose()); capTex?.dispose();
    coins.dispose(); tray.dispose(); fount.dispose();
    scene.environment?.dispose();
    renderer.dispose();
    canvas.remove(); wrap.classList.remove('gl', 'fxx');
  }
  const ok = () => !dead && !lost;
  const stats = () => ({ coins: coins.count, items: items.size, tray: tcs.length, fountain: fcs.length, frames, shadows: renderer.shadowMap.enabled, quality: gov.level, wobble: landAt.size });
  return { frame, hintAt, setTier, fallOut, jackpot, pick, project, ok, dispose, stats, canvas, RAILZ, busy: busyFx };
}
