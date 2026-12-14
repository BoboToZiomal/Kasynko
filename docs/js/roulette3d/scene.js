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
/** Filc stołu: drobne włókna (szum) – bez wzoru, który by migotał. */
const feltTexture = () => canvasTex(512, 512, (g, w) => {
  g.fillStyle = CONFIG.colors.felt; g.fillRect(0, 0, w, w);
  const img = g.getImageData(0, 0, w, w), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const k = (Math.random() - 0.5) * 22; d[i] += k; d[i + 1] += k * 0.4; d[i + 2] += k * 0.5; }
  g.putImageData(img, 0, 0);
}, { repeat: true });
/** Miękki cień kontaktowy pod misą (ciemny środek, rozmyty brzeg). */
const contactTexture = () => canvasTex(256, 256, (g, w) => {
  const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.72, 'rgba(0,0,0,0.92)'); gr.addColorStop(0.84, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, w);
}, { srgb: false });

// ───────────────────────── materiały ─────────────────────────
function materials(maxTex) {
  const C = CONFIG.colors;
  const wood = new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: woodTexture(C.wood, C.woodDark), roughness: CONFIG.wood.roughness,
    clearcoat: CONFIG.wood.clearcoat, clearcoatRoughness: CONFIG.wood.clearcoatRoughness, side: THREE.DoubleSide });
  wood.map.repeat.set(6, 1);
  const track = wood.clone(); track.map = woodTexture(C.track, C.woodDark); track.map.repeat.set(8, 1); track.clearcoatRoughness = 0.12;
  const apron = new THREE.MeshPhysicalMaterial({ color: C.apron, roughness: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide });
  const cone = new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: woodTexture(C.cone, C.woodDark, true), roughness: 0.5,
    clearcoat: 0.85, clearcoatRoughness: CONFIG.wood.clearcoatRoughness + 0.06, side: THREE.DoubleSide });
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
  const cape = new THREE.MeshPhysicalMaterial({ color: C.devilCape, roughness: 0.55, sheen: 1, sheenColor: '#7a0d1a', sheenRoughness: 0.4, side: THREE.DoubleSide });
  const fang = new THREE.MeshStandardMaterial({ color: '#f4ecd8', roughness: 0.3 });
  // romby: polerowane złoto jak reszta, odrobinę jaśniejsze odbicie, żeby było je widać na ciemnej pochyłości
  const diamond = gold.clone(); diamond.envMapIntensity = 1.6;
  return { wood, track, apron, cone, gold, goldSoft, pocket, band, ball, devil, horn, eye, cape, fang, diamond };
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
  // 8 rombów leżących na pochyłości: wydłużony romb (długa oś wzdłuż promienia) ze ściętym grzbietem,
  // podstawa dokładnie na powierzchni. Fizyka: kapsuły DIAS (physics.js) w tym samym miejscu.
  const nr = -(ZB2 - ZR), nz = F.R_TR - F.R_RING, nl = Math.hypot(nr, nz);
  const { DIA_RM } = F, L = 0.032, w = 0.02, hgt = 0.0085, ridge = 0.013;
  for (const D of F.DIAS) {
    const a = D.a;
    const up = W((Math.sin(a) * nr) / nl, (-Math.cos(a) * nr) / nl, nz / nl);                       // normalna pochyłości
    const c = (r, side = 0, lift = 0) => W(Math.sin(a + side / r) * r, -Math.cos(a + side / r) * r, F.apronZ(r)).addScaledVector(up, lift);
    // 0–3: obwód rombu na powierzchni, 4–5: grzbiet (krótki odcinek wzdłuż długiej osi)
    const pts = [c(DIA_RM - L, 0, 0.001), c(DIA_RM, w, 0.001), c(DIA_RM + L, 0, 0.001), c(DIA_RM, -w, 0.001), c(DIA_RM - ridge, 0, hgt), c(DIA_RM + ridge, 0, hgt)];
    const tris = [[4, 0, 1], [4, 1, 5], [5, 1, 2], [5, 2, 3], [5, 3, 4], [4, 3, 0], [0, 3, 2], [0, 2, 1]];
    const mid = pts.reduce((m, p) => m.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
    const pos = [], e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3(), cen = new THREE.Vector3();
    for (let [i, j, k] of tris) {
      // ściany zawsze na zewnątrz bryły (inaczej odbijają „od środka” i romb wychodzi czarny)
      n.crossVectors(e1.subVectors(pts[j], pts[i]), e2.subVectors(pts[k], pts[i]));
      cen.copy(pts[i]).add(pts[j]).add(pts[k]).multiplyScalar(1 / 3).sub(mid);
      if (n.dot(cen) < 0) [j, k] = [k, j];
      for (const q of [i, j, k]) pos.push(pts[q].x, pts[q].y, pts[q].z);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
    add(geo, M.diamond);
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
  // wieżyczka: piasta, toczony trzpień i cztery krótkie ramiona z gałkami
  add(lathe([[R_TOP, ZC], [R_TOP - 0.006, ZC + 0.009], [0.095, ZC + 0.016], [0.07, ZC + 0.021], [0.05, ZC + 0.023]], 64), M.gold);
  add(lathe([[0.05, ZC + 0.023], [0.041, ZC + 0.03], [0.027, ZC + 0.035], [0.022, ZC + 0.05], [0.026, ZC + 0.055], [0.036, ZC + 0.06], [0.036, ZC + 0.066],
    [0.024, ZC + 0.072], [0.017, ZC + 0.088], [0.015, ZC + 0.1], [0.03, ZC + 0.104], [0.032, ZC + 0.11], [0.0001, ZC + 0.112]], 48), M.gold);
  const armZ = (r) => Math.max(F.coneZ(Math.max(r, R_TOP)) + 0.024, ZC + 0.03 - (r - 0.045) * 0.05);
  for (let k = 0; k < 4; k++) {
    const a = (k * TAU) / 4 + TAU / 8;
    const pts = [0.035, 0.075, 0.115, 0.15].map((r) => W(Math.sin(a) * r, -Math.cos(a) * r, armZ(r)));
    const curve = new THREE.CatmullRomCurve3(pts);
    add(taperTube(curve, 0.011, 0.0075, 16, 12), M.gold);
    const tip = W(Math.sin(a) * 0.168, -Math.cos(a) * 0.168, armZ(0.15) + 0.004);
    const knob = add(new THREE.SphereGeometry(0.02, 24, 16), M.gold); knob.position.copy(tip);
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
/** Własna, stylizowana postać: smukły diabeł stojący na szczycie wieżyczki, z trójzębem w prawej ręce,
    lewą ręką wspartą na biodrze i krótką peleryną ze stójką. Głowa w kształcie odwróconego jajka z ostrą
    bródką, spiczaste uszy, zakrzywione rogi, skośne świecące oczy i złośliwy uśmiech. Ogon to jedna ciągła rura
    (TubeGeometry po CatmullRomCurve3) wychodząca z bioder i zakończona grotem.
    Zwraca grupę, głowę (obraca się za kulką) i oczy (jaśnieją w trakcie losowania). Wymiary w jednostkach koła. */
function buildDevil(M, dot) {
  const g = new THREE.Group();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const add = (geo, mat, parent = g) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; parent.add(m); return m; };
  const limb = (pts, r0, r1, mat, parent = g) => add(taperTube(new THREE.CatmullRomCurve3(pts), r0, r1, 20, 10), mat, parent);
  const joint = (p, r, mat, parent = g) => { const m = add(new THREE.SphereGeometry(r, 14, 10), mat, parent); m.position.copy(p); return m; };

  // tułów: toczony profil – szeroka klatka, wąska talia (spłaszczony z przodu na tył)
  const torso = add(lathe([[0.0001, 0.05], [0.011, 0.052], [0.013, 0.06], [0.0102, 0.073], [0.014, 0.088], [0.018, 0.1], [0.016, 0.108], [0.008, 0.115], [0.0055, 0.122], [0.0001, 0.124]], 28), M.devil);
  torso.scale.z = 0.72;

  // nogi z lekko ugiętymi kolanami i kopytkami
  for (const s of [-1, 1]) {
    const hip = V(0.007 * s, 0.056, 0), knee = V(0.011 * s, 0.03, 0.006), ankle = V(0.012 * s, 0.008, -0.001);
    limb([hip, V(0.009 * s, 0.043, 0.004), knee, V(0.0118 * s, 0.018, 0.002), ankle], 0.0062, 0.0036, M.devil);
    const hoof = add(new THREE.CylinderGeometry(0.0035, 0.0052, 0.008, 10), M.horn); hoof.position.set(0.012 * s, 0.004, 0.001);
  }
  // ręce: lewa na biodrze, prawa trzyma trójząb
  limb([V(-0.016, 0.104, 0), V(-0.027, 0.094, -0.003), V(-0.032, 0.082, -0.004), V(-0.022, 0.072, 0.002), V(-0.013, 0.068, 0.004)], 0.0045, 0.003, M.devil);
  joint(V(-0.013, 0.068, 0.004), 0.0042, M.devil);
  const hand = V(0.037, 0.088, 0.014);
  limb([V(0.016, 0.104, 0), V(0.026, 0.096, 0.002), V(0.031, 0.086, 0.006), hand], 0.0045, 0.003, M.devil);
  joint(hand, 0.0045, M.devil);
  // trójząb (złoty): drzewce, poprzeczka, trzy zęby z grotami
  const shaft = add(new THREE.CylinderGeometry(0.0022, 0.0022, 0.19, 10), M.gold); shaft.position.set(hand.x, 0.095, hand.z);
  const top = 0.19, bar = add(new THREE.CylinderGeometry(0.0022, 0.0022, 0.026, 8), M.gold); bar.rotation.z = Math.PI / 2; bar.position.set(hand.x, top, hand.z);
  for (const s of [-1, 0, 1]) {
    const x = hand.x + s * 0.012;
    const prong = s ? limb([V(x, top, hand.z), V(x + s * 0.002, top + 0.012, hand.z), V(x + s * 0.001, top + 0.026, hand.z)], 0.002, 0.0016, M.gold)
      : add(new THREE.CylinderGeometry(0.002, 0.002, 0.03, 8), M.gold);
    if (!s) prong.position.set(x, top + 0.015, hand.z);
    const tip = add(new THREE.ConeGeometry(0.0042, 0.011, 4), M.gold); tip.position.set(x + s * 0.001, top + 0.03 + (s ? -0.002 : 0.002), hand.z);
  }

  // peleryna ze stójką (tylko z tyłu, do pasa – spod niej wychodzi ogon)
  const capeProf = [[0.0175, 0.108], [0.024, 0.098], [0.029, 0.084], [0.033, 0.068]];
  const capeGeo = lathe(capeProf, 12, Math.PI / 2 + 0.12, Math.PI - 0.24), cp = capeGeo.attributes.position;
  for (let i = 1; i < 12; i += 2) cp.setY(i * capeProf.length + capeProf.length - 1, capeProf[capeProf.length - 1][1] - 0.014);  // poszarpany brzeg w ząbki
  capeGeo.computeVertexNormals();
  const cape = add(capeGeo, M.cape); cape.scale.z = 0.95;
  const collar = add(lathe([[0.0165, 0.11], [0.02, 0.122], [0.026, 0.138], [0.029, 0.146]], 20, Math.PI / 2 + 0.25, Math.PI - 0.5), M.cape); collar.scale.z = 0.9;

  // ogon: jedna ciągła krzywa od bioder, łukiem w bok i w górę; grot osadzony na końcu wzdłuż stycznej
  const tailCurve = new THREE.CatmullRomCurve3([V(0, 0.06, -0.003), V(0, 0.05, -0.018), V(0.01, 0.036, -0.036), V(0.03, 0.038, -0.05), V(0.043, 0.06, -0.048), V(0.044, 0.088, -0.038), V(0.036, 0.104, -0.03)]);
  add(new THREE.TubeGeometry(tailCurve, 64, 0.0032, 10, false), M.devil);
  joint(tailCurve.getPoint(0), 0.0034, M.devil);
  const spadeGeo = new THREE.ConeGeometry(0.0085, 0.017, 4); spadeGeo.translate(0, 0.0085, 0); spadeGeo.scale(1, 1, 0.32);
  const spade = add(spadeGeo, M.devil);
  spade.position.copy(tailCurve.getPoint(1));
  spade.quaternion.setFromUnitVectors(V(0, 1, 0), tailCurve.getTangent(1).normalize());

  // ── głowa (obraca się za kulką) ──
  const head = new THREE.Group(); head.position.y = 0.152; g.add(head);
  const neck = add(new THREE.CylinderGeometry(0.0055, 0.0065, 0.014, 12), M.devil); neck.position.y = 0.125;
  const skull = add(lathe([[0.0001, -0.03], [0.006, -0.026], [0.014, -0.016], [0.02, -0.002], [0.021, 0.01], [0.018, 0.022], [0.01, 0.03], [0.0001, 0.033]], 32), M.devil, head);
  skull.scale.z = 0.9;
  const goatee = add(new THREE.ConeGeometry(0.0052, 0.02, 10), M.horn, head); goatee.position.set(0, -0.036, 0.006); goatee.rotation.x = Math.PI - 0.35;
  const eyes = [];
  for (const s of [-1, 1]) {
    // spiczaste uszy
    const ear = add(new THREE.ConeGeometry(0.006, 0.021, 8), M.devil, head); ear.position.set(0.021 * s, 0.003, -0.002); ear.rotation.z = -s * (Math.PI / 2 - 0.45); ear.scale.z = 0.45;
    // rogi: od czubka głowy na boki, w górę i z powrotem do przodu
    limb([V(0.009 * s, 0.025, 0), V(0.02 * s, 0.034, -0.002), V(0.03 * s, 0.048, -0.002), V(0.029 * s, 0.062, 0.004), V(0.021 * s, 0.07, 0.011)], 0.0056, 0.0006, M.horn, head);
    // skośne oczy (wewnętrzny kącik niżej) i brwi
    const eye = add(new THREE.SphereGeometry(0.0045, 16, 10), M.eye, head); eye.position.set(0.0082 * s, 0.006, 0.0165); eye.scale.set(1.55, 0.62, 0.5); eye.rotation.z = s * 0.4; eye.castShadow = false;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: CONFIG.colors.devilEyes, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.5 }));
    glow.scale.setScalar(0.022); glow.position.set(0.0082 * s, 0.006, 0.019); head.add(glow);
    eye.userData.glow = glow; eyes.push(eye);
    const brow = add(new THREE.BoxGeometry(0.012, 0.0022, 0.003), M.horn, head); brow.position.set(0.0085 * s, 0.0128, 0.0172); brow.rotation.z = s * 0.5;
  }
  // złośliwy uśmiech z kłem
  const grin = add(new THREE.TorusGeometry(0.0078, 0.0013, 8, 24, Math.PI * 0.75), M.horn, head);
  grin.position.set(0, -0.008, 0.0152); grin.rotation.set(-0.2, 0, Math.PI * 1.125);
  const fang = add(new THREE.ConeGeometry(0.0013, 0.0042, 6), M.fang, head); fang.position.set(0.0042, -0.0148, 0.0148); fang.rotation.x = Math.PI;
  return { group: g, head, eyes };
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
  // drewno dostaje mapę otoczenia wprost (tylko wtedy działa envMapIntensity) – słabsze odbicia = lakier, nie plastik
  for (const m of [M.wood, M.track, M.apron, M.cone]) { m.envMap = scene.environment; m.envMapIntensity = CONFIG.wood.envMapIntensity; }
  M.diamond.envMap = scene.environment;
  const bowl = buildBowl(M), rotor = buildRotor(M);
  scene.add(bowl, rotor);

  // stół z bordowym filcem i miękki cień kontaktowy pod misą – koło stoi na stole, a nie wisi w próżni
  const felt = feltTexture(); felt.repeat.set(10, 10);
  const table = new THREE.Mesh(new THREE.CircleGeometry(4, 96), new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: felt, roughness: 0.95,
    sheen: 1, sheenColor: '#c2283c', sheenRoughness: 0.6 }));
  table.rotation.x = -Math.PI / 2; table.position.y = F.ZTAB - 0.001; table.receiveShadow = true;
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5), new THREE.MeshBasicMaterial({ map: contactTexture(), transparent: true, depthWrite: false, opacity: CONFIG.contactShadow }));
  contact.rotation.x = -Math.PI / 2; contact.position.y = F.ZTAB + 0.0015; contact.renderOrder = 1;
  scene.add(table, contact);

  const ball = new THREE.Mesh(new THREE.SphereGeometry(F.RB, 32, 24), M.ball);
  ball.castShadow = true; ball.visible = false; scene.add(ball);

  const devil = buildDevil(M, dot);
  devil.group.position.y = F.ZC + 0.112;                     // na szczycie trzpienia wieżyczki
  devil.group.scale.setScalar(CONFIG.devil.scale);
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
    // zasięg kończy się przed wirnikiem: ogień oświetla misę z zewnątrz i stół, ale nie daje odblasku na kopule
    const l = new THREE.PointLight(f.color, f.power, f.d - F.R_IN - 0.05, 1.2);
    const a = (f.angle * Math.PI) / 180; l.position.set(Math.sin(a) * f.d, f.h, Math.cos(a) * f.d);
    l.userData.base = f.power; scene.add(l); return l;
  });

  const sparks = buildSparks(reduced ? 20 : mobile ? CONFIG.sparks.mobile : CONFIG.sparks.desktop, dot);
  scene.add(sparks.points);

  return { scene, rotor, bowl, ball, devil, fires, sparks, materials: M };
}
