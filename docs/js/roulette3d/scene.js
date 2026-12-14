/* Diabełskie Kasyno – ruletka 3D: modele i oświetlenie (three.js).
   Bryły budowane są z tych samych wymiarów co fizyka kulki (physics.js), więc kulka toczy się dokładnie po torze,
   który widać. Układ świata three.js: Y w górę. Punkt fizyki (x, y, z) → świat (x, z, −y); dzięki temu kąt a
   z fizyki odpowiada kątowi obrotu LatheGeometry, a obrót wirnika o θ to rotation.y = θ. */
import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/addons/BufferGeometryUtils.js';
import { RoomEnvironment } from '../../vendor/three/addons/RoomEnvironment.js';
import * as F from './physics.js';
import { CONFIG, WHEEL, colorOf } from './config.js';

const { TAU, P, SEG } = F;
/** Punkt z fizyki → świat. */
export const W = (x, y, z) => new THREE.Vector3(x, z, -y);
/** Numer w kieszeni o indeksie i (kąt i·SEG). Kąt rośnie przeciwnie do wskazówek zegara (patrząc z góry),
    więc numery idą od końca listy – na kole czytają się zgodnie z ruchem wskazówek: 0, 32, 15, 19… */
export const numAt = (i) => WHEEL[(P - (((i % P) + P) % P)) % P];
export const indexOf = (n) => (P - WHEEL.indexOf(n)) % P;

const V2 = (r, z) => new THREE.Vector2(r, z);
/** Bryła obrotowa z profilu [[r, z], …] (fizyka: r – promień, z – wysokość). */
function lathe(prof, seg = 160, phiStart = 0, phiLength = TAU) {
  return new THREE.LatheGeometry(prof.map(([r, z]) => V2(Math.max(r, 1e-4), z)), seg, phiStart, phiLength);
}

// ───────────────────────── tekstury z canvasu ─────────────────────────
function canvasTex(w, h, draw, { srgb = true, repeat = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
/** Słoje drewna: pasy biegnące wzdłuż osi u (wokół koła), lekko falujące. */
function woodTexture(base, dark, vertical = false) {
  return canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 140; k++) {
      const y0 = rnd() * h, amp = 1 + rnd() * 5, f = 1 + Math.floor(rnd() * 4), a = 0.04 + rnd() * 0.14, th = 0.6 + rnd() * 2.4;
      g.strokeStyle = rnd() < 0.7 ? `rgba(0,0,0,${a})` : `rgba(255,170,120,${a * 0.5})`;
      g.lineWidth = th;
      g.beginPath();
      for (let x = 0; x <= w; x += 8) {
        const y = y0 + Math.sin((x / w) * TAU * f + k) * amp;
        if (vertical) (x ? g.lineTo(y * 4, x / 4) : g.moveTo(y * 4, 0)); else (x ? g.lineTo(x, y) : g.moveTo(x, y));
      }
      g.stroke();
    }
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, dark + '55');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }, { repeat: true });
}
/** Pierścień z numerami: kolor pola, kremowy numer, ciemna linia między polami (bez złota – złoto tylko w kieszeniach).
    Kolumna i = kieszeń i; góra obrazka = wewnętrzna krawędź pierścienia, więc numery stoją „głową” do środka koła. */
function bandTexture(width) {
  return canvasTex(width, 512, (g, w, h) => {
    const cw = w / P;
    // proporcje pola na kole (łuk w połowie pierścienia : głębokość), żeby cyfry nie były rozciągnięte
    const physW = ((F.R_RING + F.R_PK) / 2) * SEG, physH = Math.hypot(F.R_RING - F.R_PK, F.ZR - F.ZR2);
    const sy = (physW / cw) / (physH / h);
    for (let i = 0; i < P; i++) {
      const n = numAt(i);
      g.fillStyle = CONFIG.colors.band[colorOf(n)]; g.fillRect(i * cw, 0, cw + 1, h);
      g.save();
      g.translate(i * cw + cw / 2, h * 0.5);
      g.scale(1, sy);
      g.fillStyle = CONFIG.colors.numeral;
      g.font = `700 ${Math.round(cw * 0.52)}px Outfit, Rubik, Arial, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 4; g.shadowOffsetY = 2;
      g.fillText(String(n), 0, cw * 0.03);
      g.restore();
      g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(Math.round(i * cw) - 2, 0, 4, h);
    }
    const og = g.createLinearGradient(0, 0, 0, h);
    og.addColorStop(0, 'rgba(0,0,0,0.25)'); og.addColorStop(0.35, 'rgba(0,0,0,0)'); og.addColorStop(1, 'rgba(255,255,255,0.05)');
    g.fillStyle = og; g.fillRect(0, 0, w, h);
  });
}
/** Okrągła plamka (iskry, poświata oczu). */
const dotTexture = () => canvasTex(64, 64, (g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,220,160,.85)'); gr.addColorStop(1, 'rgba(255,120,40,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
});
/** Żar na stole pod kołem. */
const emberTexture = () => canvasTex(512, 512, (g, w) => {
  const gr = g.createRadialGradient(w / 2, w / 2, w * 0.15, w / 2, w / 2, w / 2);
  gr.addColorStop(0, 'rgb(255,96,24)'); gr.addColorStop(0.2, 'rgb(150,26,8)'); gr.addColorStop(0.5, 'rgb(38,4,3)'); gr.addColorStop(1, 'rgb(0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, w);
});

// ───────────────────────── materiały ─────────────────────────
function materials(maxTex) {
  const C = CONFIG.colors;
  const wood = new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: woodTexture(C.wood, C.woodDark), roughness: CONFIG.wood.roughness,
    clearcoat: CONFIG.wood.clearcoat, clearcoatRoughness: CONFIG.wood.clearcoatRoughness, side: THREE.DoubleSide });
  wood.map.repeat.set(6, 1);
  const track = wood.clone(); track.map = woodTexture(C.track, C.woodDark); track.map.repeat.set(8, 1); track.clearcoatRoughness = 0.12;
  const apron = new THREE.MeshPhysicalMaterial({ color: C.apron, roughness: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide });
  const cone = new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: woodTexture(C.cone, C.woodDark, true), roughness: 0.42,
    clearcoat: 0.8, clearcoatRoughness: 0.16, side: THREE.DoubleSide });
  cone.map.repeat.set(12, 1);
  const gold = new THREE.MeshStandardMaterial({ color: C.gold, metalness: CONFIG.gold.metalness, roughness: CONFIG.gold.roughness });
  const goldSoft = gold.clone(); goldSoft.roughness = 0.32;
  const pocket = {};
  for (const k of ['red', 'black', 'green']) pocket[k] = new THREE.MeshPhysicalMaterial({ color: C.pocket[k], roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide });
  const band = new THREE.MeshPhysicalMaterial({ map: bandTexture(Math.min(8192, maxTex)), roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide });
  const ball = new THREE.MeshPhysicalMaterial({ color: C.ball, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.03, sheen: 0.3, sheenColor: '#fff4e0' });
  const devil = new THREE.MeshPhysicalMaterial({ color: C.devil, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });
  const horn = new THREE.MeshPhysicalMaterial({ color: '#2a0e08', roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.15 });
  const eye = new THREE.MeshStandardMaterial({ color: '#2a1400', emissive: C.devilEyes, emissiveIntensity: CONFIG.devil.eyeIdle });
  return { wood, track, apron, cone, gold, goldSoft, pocket, band, ball, devil, horn, eye };
}

// ───────────────────────── misa (część nieruchoma) ─────────────────────────
function buildBowl(M) {
  const g = new THREE.Group();
  const { ZT, ZB, ZB2, ZR, ZTAB, R_RIM, R_TR, R_RING } = F;
  const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  // obudowa: bok, zaokrąglona krawędź i skos do toru
  add(lathe([[1.0, ZTAB], [1.0, ZT - 0.01], [0.998, ZT + 0.012], [0.99, ZT + 0.026], [0.975, ZT + 0.031]]), M.wood);
  add(lathe([[0.975, ZT + 0.031], [R_RIM + 0.014, ZT + 0.006]]), M.wood);
  add(lathe([[R_RIM + 0.014, ZT + 0.006], [R_RIM + 0.006, ZT + 0.008], [R_RIM, ZT + 0.002]], 160), M.gold);   // złota listwa
  add(lathe([[R_RIM, ZT + 0.002], [R_RIM, ZB]]), M.wood);                                                  // ścianka toru
  add(lathe([[R_RIM, ZB], [R_TR, ZB2]]), M.track);                                                         // tor kulki
  add(lathe([[R_TR, ZB2], [R_RING, ZR]]), M.apron);                                                        // pochyłość
  add(lathe([[R_TR + 0.002, ZB2 + 0.001], [R_TR - 0.002, ZB2 - 0.001]], 160), M.goldSoft);               // złota linia na krawędzi toru
  add(lathe([[1.0, ZTAB], [0.6, ZTAB]], 96), M.wood);                                                      // spód
  // 8 diamentów leżących na pochyłości (podstawa dokładnie na powierzchni; fizyka: kapsuły DIAS)
  const nr = -(ZB2 - ZR), nz = F.R_TR - F.R_RING, nl = Math.hypot(nr, nz);
  for (const D of F.DIAS) {
    const a = D.a;
    const up = W(Math.sin(a) * nr / nl, -Math.cos(a) * nr / nl, nz / nl);                // normalna pochyłości
    const c = (r, da = 0, lift = 0) => { const p = W(Math.sin(a + da / r) * r, -Math.cos(a + da / r) * r, F.apronZ(r)); return p.addScaledVector(up, lift); };
    const L = F.DIA_L + 0.022, w = 0.021, hgt = 0.02;
    const pts = [c(F.DIA_RM - L), c(F.DIA_RM, w), c(F.DIA_RM + L), c(F.DIA_RM, -w), c(F.DIA_RM, 0, hgt), c(F.DIA_RM, 0, -0.002)];
    const tri = [[4, 0, 1], [4, 1, 2], [4, 2, 3], [4, 3, 0], [5, 1, 0], [5, 2, 1], [5, 3, 2], [5, 0, 3]];
    const pos = [];
    tri.forEach((t) => t.forEach((k) => pos.push(pts[k].x, pts[k].y, pts[k].z)));
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
    const m = add(geo, M.gold); m.material = M.gold;
  }
  return g;
}

// ───────────────────────── wirnik (obraca się) ─────────────────────────
function buildRotor(M) {
  const g = new THREE.Group();
  const { ZR, ZR2, ZP, ZF, ZFR, ZC, R_RING, R_PK, R_IN, R_TOP, FT } = F;
  const add = (geo, mat, parent = g) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
  const off = -SEG / 2;
  // pierścień z numerami: u = kąt od początku kieszeni 0
  add(lathe([[R_RING, ZR], [R_PK, ZR2]], P * 6, off), M.band);
  // kieszenie: ścianka i dno w kolorze numeru (osobne kawałki scalone wg koloru)
  const parts = { red: [], black: [], green: [] };
  for (let i = 0; i < P; i++) {
    const col = colorOf(numAt(i)), a0 = i * SEG - SEG / 2;
    parts[col].push(lathe([[R_PK, ZR2], [R_PK, ZP], [R_IN + 0.004, ZP], [R_IN, ZP + 0.004]], 6, a0, SEG));
  }
  for (const k of Object.keys(parts)) add(mergeGeometries(parts[k]), M.pocket[k]);
  // ścianka przy stożku, złota obwódka i kopuła z forniru
  add(lathe([[R_IN, ZP + 0.004], [R_IN, ZF]], 148), M.cone);
  add(lathe([[R_IN, ZF], [R_IN - 0.006, ZF + 0.004], [R_IN - 0.014, ZF + 0.005]], 148), M.gold);
  const dome = [];
  for (let k = 0; k <= 24; k++) { const r = (R_IN - 0.014) - ((R_IN - 0.014 - R_TOP) * k) / 24; dome.push([r, F.coneZ(r) + 0.004 * Math.sin((k / 24) * Math.PI)]); }
  add(lathe(dome, 128), M.cone);
  // przegródki: cienkie złote płytki tylko w strefie kieszeni, z zaokrąglonym grzbietem
  const zt = ZFR - FT / 2, len = R_PK - R_IN;
  const plate = new THREE.BoxGeometry(FT, zt - ZP, len);
  const ridge = new THREE.CylinderGeometry(FT / 2, FT / 2, len, 8); ridge.rotateX(Math.PI / 2);
  const fret = mergeGeometries([plate.translate(0, (zt + ZP) / 2, 0), ridge.translate(0, zt, 0)]);
  const im = new THREE.InstancedMesh(fret, M.gold, P);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < P; i++) {
    const a = (i - 0.5) * SEG, rm = (R_PK + R_IN) / 2;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
    m4.compose(new THREE.Vector3(Math.sin(a) * rm, 0, Math.cos(a) * rm), q, s1);
    im.setMatrixAt(i, m4);
  }
  im.castShadow = im.receiveShadow = true; g.add(im);
  // wieżyczka: piasta, toczony trzpień i cztery ramiona z gałkami
  add(lathe([[R_TOP, ZC], [R_TOP - 0.006, ZC + 0.009], [0.095, ZC + 0.016], [0.07, ZC + 0.021], [0.05, ZC + 0.023]], 64), M.gold);
  add(lathe([[0.05, ZC + 0.023], [0.041, ZC + 0.03], [0.027, ZC + 0.035], [0.022, ZC + 0.05], [0.026, ZC + 0.055], [0.036, ZC + 0.06], [0.036, ZC + 0.066],
    [0.024, ZC + 0.072], [0.017, ZC + 0.088], [0.015, ZC + 0.1], [0.03, ZC + 0.104], [0.032, ZC + 0.11], [0.0001, ZC + 0.112]], 48), M.gold);
  const armZ = (r) => Math.max(F.coneZ(Math.max(r, R_TOP)) + 0.024, ZC + 0.03 - (r - 0.045) * 0.05);
  for (let k = 0; k < 4; k++) {
    const a = (k * TAU) / 4 + TAU / 8;
    const pts = [0.04, 0.12, 0.2, 0.28, 0.36, 0.385].map((r) => W(Math.sin(a) * r, -Math.cos(a) * r, armZ(r)));
    const curve = new THREE.CatmullRomCurve3(pts);
    add(taperTube(curve, 0.012, 0.0075, 24, 12), M.gold);
    const tip = W(Math.sin(a) * 0.41, -Math.cos(a) * 0.41, armZ(0.385) + 0.008);
    const knob = add(new THREE.SphereGeometry(0.025, 24, 16), M.gold); knob.position.copy(tip);
    const collar = add(new THREE.SphereGeometry(0.015, 16, 10), M.gold); collar.position.copy(pts[pts.length - 1]);
  }
  return g;
}

/** Rura o zmiennym przekroju wzdłuż krzywej (ramiona wieżyczki, rogi i ogon diabełka). */
function taperTube(curve, r0, r1, seg = 20, rad = 10) {
  const frames = curve.computeFrenetFrames(seg, false), pos = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const u = i / seg, p = curve.getPointAt(u), N = frames.normals[i], B = frames.binormals[i], r = r0 + (r1 - r0) * u;
    for (let j = 0; j <= rad; j++) {
      const v = (j / rad) * TAU, cx = Math.cos(v), sx = Math.sin(v);
      pos.push(p.x + r * (cx * N.x + sx * B.x), p.y + r * (cx * N.y + sx * B.y), p.z + r * (cx * N.z + sx * B.z));
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) {
    const a = i * (rad + 1) + j, b = a + rad + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

// ───────────────────────── diabełek na wieżyczce ─────────────────────────
/** Stylizowany diabełek siedzący na szczycie wieżyczki: rogi, świecące oczy, ogon ze strzałką.
    Zwraca grupę, głowę (obraca się za kulką) i materiał oczu (jaśnieje w trakcie losowania). */
function buildDevil(M, dot) {
  const g = new THREE.Group();
  const add = (geo, mat, parent = g) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; parent.add(m); return m; };
  const body = add(new THREE.SphereGeometry(0.034, 28, 20), M.devil); body.scale.set(1, 1.15, 0.9); body.position.y = 0.034;
  for (const s of [-1, 1]) {                                                    // nóżki (siedzi z nogami do przodu)
    const leg = add(new THREE.CapsuleGeometry(0.009, 0.026, 6, 12), M.devil); leg.rotation.x = Math.PI / 2.2; leg.position.set(0.016 * s, 0.012, 0.03);
    const arm = add(new THREE.CapsuleGeometry(0.0065, 0.024, 6, 10), M.devil); arm.position.set(0.034 * s, 0.04, 0.008); arm.rotation.z = 0.5 * s; arm.rotation.x = -0.35;
  }
  // ogon: wygięty, z grotem
  const tail = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.02, -0.028), new THREE.Vector3(0, 0.0, -0.06), new THREE.Vector3(0.02, 0.03, -0.085), new THREE.Vector3(0.012, 0.07, -0.09)]);
  add(taperTube(tail, 0.005, 0.0028, 24, 8), M.devil);
  const tip = add(new THREE.ConeGeometry(0.011, 0.022, 4), M.devil); tip.position.set(0.012, 0.08, -0.09); tip.scale.z = 0.35;
  // głowa z rogami i oczami
  const head = new THREE.Group(); head.position.y = 0.088; g.add(head);
  const skull = add(new THREE.SphereGeometry(0.03, 28, 20), M.devil, head); skull.scale.set(1, 0.95, 0.95);
  for (const s of [-1, 1]) {
    const horn = new THREE.CatmullRomCurve3([new THREE.Vector3(0.016 * s, 0.018, 0), new THREE.Vector3(0.03 * s, 0.036, -0.004), new THREE.Vector3(0.033 * s, 0.056, -0.01), new THREE.Vector3(0.026 * s, 0.07, -0.016)]);
    add(taperTube(horn, 0.0075, 0.0008, 20, 10), M.horn, head);
    const eye = add(new THREE.SphereGeometry(0.0065, 16, 12), M.eye, head); eye.position.set(0.011 * s, 0.006, 0.026); eye.scale.z = 0.6; eye.castShadow = false;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: CONFIG.colors.devilEyes, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }));
    glow.scale.setScalar(0.05); glow.position.set(0.011 * s, 0.006, 0.03); head.add(glow);
    eye.userData.glow = glow;
  }
  const brow = add(new THREE.TorusGeometry(0.02, 0.0028, 8, 24, Math.PI * 0.7), M.horn, head);  // groźne brwi
  brow.position.set(0, 0.014, 0.022); brow.rotation.z = Math.PI * 0.15 + Math.PI; brow.rotation.x = -0.3;
  const grin = add(new THREE.TorusGeometry(0.012, 0.0022, 8, 20, Math.PI * 0.8), M.horn, head);  // uśmieszek
  grin.position.set(0, -0.01, 0.026); grin.rotation.z = Math.PI * 1.1;
  return { group: g, head, eyes: g.getObjectsByProperty('material', M.eye) };
}

// ───────────────────────── iskry ─────────────────────────
function buildSparks(count, dot) {
  const pos = new Float32Array(count * 3), vel = new Float32Array(count * 3), life = new Float32Array(count), col = new Float32Array(count * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size: 0.035, map: dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  const spawn = (i, fresh) => {
    const a = Math.random() * TAU, r = 1.05 + Math.random() * 0.6;
    pos[i * 3] = Math.sin(a) * r; pos[i * 3 + 1] = F.ZTAB + Math.random() * (fresh ? 1.4 : 0.05); pos[i * 3 + 2] = Math.cos(a) * r;
    vel[i * 3] = (Math.random() - 0.5) * 0.08; vel[i * 3 + 1] = 0.12 + Math.random() * 0.25; vel[i * 3 + 2] = (Math.random() - 0.5) * 0.08;
    life[i] = 1.5 + Math.random() * 3;
  };
  for (let i = 0; i < count; i++) spawn(i, true);
  return {
    points: pts,
    update(dt, t) {
      for (let i = 0; i < count; i++) {
        life[i] -= dt;
        if (life[i] <= 0) spawn(i, false);
        vel[i * 3] += Math.sin(t * 1.7 + i) * 0.02 * dt;                  // drganie powietrza nad ogniem
        pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        const k = Math.min(1, life[i] / 1.2);                               // wygasa pod koniec życia
        col[i * 3] = 1 * k; col[i * 3 + 1] = (0.35 + 0.3 * Math.sin(i)) * k; col[i * 3 + 2] = 0.08 * k;
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
    },
  };
}

// ───────────────────────── całość ─────────────────────────
/** Buduje scenę. Zwraca obiekty, które animuje roulette.js. */
export function buildScene(renderer, { mobile = false, reduced = false } = {}) {
  const scene = new THREE.Scene();
  // mapa otoczenia: studio (RoomEnvironment) z dodanymi rozżarzonymi panelami – złoto odbija ogień
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  for (const [x, y, z, c] of [[-6, 2, 4, '#ff3a0a'], [6, 1, -3, '#ff7a1a'], [0, -2, 7, '#b0100c']]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(4, 3), new THREE.MeshBasicMaterial({ color: c }));
    p.material.color.multiplyScalar(6); p.position.set(x, y, z); p.lookAt(0, 0, 0); room.add(p);
  }
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.42;
  room.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  pmrem.dispose();

  const M = materials(renderer.capabilities.maxTextureSize), dot = dotTexture();
  const bowl = buildBowl(M), rotor = buildRotor(M);
  scene.add(bowl, rotor);

  // stół: ciemny kamień z żarem pod kołem
  const table = new THREE.Mesh(new THREE.CircleGeometry(3.2, 96), new THREE.MeshStandardMaterial({ color: CONFIG.colors.table, roughness: 0.85, metalness: 0,
    emissive: '#ffffff', emissiveMap: emberTexture(), emissiveIntensity: CONFIG.fire.glow }));
  table.rotation.x = -Math.PI / 2; table.position.y = F.ZTAB - 0.001; table.receiveShadow = true;
  scene.add(table);

  const ball = new THREE.Mesh(new THREE.SphereGeometry(F.RB, 32, 24), M.ball);
  ball.castShadow = true; ball.visible = false; scene.add(ball);

  const devil = buildDevil(M, dot);
  devil.group.position.y = F.ZC + 0.112;                     // na szczycie trzpienia wieżyczki
  devil.group.scale.setScalar(1.45);
  scene.add(devil.group);

  // światła: ciepła lampa nad stołem (cienie), słaba poświata z dołu i migoczący ogień dookoła
  scene.add(new THREE.HemisphereLight('#ffd9b0', '#3a0505', 0.35));
  const key = new THREE.DirectionalLight('#fff0dd', 2.4);
  key.position.set(-1.2, 3.2, 1.6); key.castShadow = true;
  const sm = mobile ? CONFIG.shadowMap.mobile : CONFIG.shadowMap.desktop;
  key.shadow.mapSize.set(sm, sm); key.shadow.radius = 4; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.01;
  Object.assign(key.shadow.camera, { left: -1.3, right: 1.3, top: 1.3, bottom: -1.3, near: 0.5, far: 7 });
  scene.add(key);
  const fires = CONFIG.fire.lights.map((f) => {
    const l = new THREE.PointLight(f.color, f.power, 4, 1.6);
    const a = (f.angle * Math.PI) / 180; l.position.set(Math.sin(a) * f.d, f.h, Math.cos(a) * f.d);
    l.userData.base = f.power; scene.add(l); return l;
  });

  const sparks = buildSparks(reduced ? 20 : mobile ? CONFIG.sparks.mobile : CONFIG.sparks.desktop, dot);
  scene.add(sparks.points);

  return { scene, rotor, bowl, ball, devil, fires, sparks, materials: M };
}
