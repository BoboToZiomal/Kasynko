/* Diabełskie Kasyno – ruletka 3D: modele i oświetlenie (three.js).
   Bryły budowane są z tych samych wymiarów co fizyka kulki (physics.js), więc kulka toczy się dokładnie po torze,
   który widać. Układ świata three.js: Y w górę. Punkt fizyki (x, y, z) → świat (x, z, −y); dzięki temu kąt a
   z fizyki odpowiada kątowi obrotu LatheGeometry, a obrót wirnika o θ to rotation.y = θ. */
import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/addons/BufferGeometryUtils.js';
import { RoomEnvironment } from '../../vendor/three/addons/RoomEnvironment.js';
import * as F from './physics.js';
import { CONFIG, WHEEL, colorOf } from './config.js?v=136';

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
    // Włókna dzielą wspólny falisty przebieg, z drobnymi odchyleniami.
    for (let k = 0; k < 380; k++) {
      const y0 = rnd()*h, phase = y0*.056, grain = rnd();
      g.strokeStyle = grain < .52 ? dark+'76' : grain < .95 ? '#ffa15e28' : '#ffbd8548';
      g.lineWidth = .3 + rnd()*1.45;
      g.beginPath();
      for (let x=0; x<=w; x+=8) {
        const a = TAU*x/w;
        const y = y0 + 8*Math.sin(a+phase*.5) + 3*Math.sin(3*a+phase) + 1.2*Math.sin(7*a+phase*2+grain);
        if (vertical) g.lineTo(y*4,x/4); else g.lineTo(x,y);
      }
      g.stroke();
    }
    for (let k=0;k<200;k++) {
      const x = rnd()*w, y = rnd()*h;
      g.strokeStyle = '#ffdbaf32'; g.lineWidth = .48;
      g.beginPath(); g.moveTo(x,y); g.lineTo(x+rnd()*23,y+rnd()*2-1); g.stroke();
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
      g.font = `700 ${Math.round(cw * 0.57)}px Outfit, Rubik, Arial, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 4; g.shadowOffsetY = 2;
      g.fillText(String(n), 0, cw * 0.03);
      g.restore();
      g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(Math.round(i * cw) - 2, 0, 4, h);
    }
    const og = g.createLinearGradient(0, 0, 0, h);
    og.addColorStop(0, 'rgba(0,0,0,0.25)'); og.addColorStop(0.35, 'rgba(0,0,0,0)'); og.addColorStop(1, 'rgba(255,255,255,0.015)');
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
const feltTexture = () => canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = CONFIG.colors.felt; g.fillRect(0, 0, w, w);
  const img = g.getImageData(0, 0, w, w), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const k = (Math.random() - 0.5) * 22; d[i] += k; d[i + 1] += k * 0.4; d[i + 2] += k * 0.5; }
  g.putImageData(img, 0, 0);
  for (let i=0;i<24000;i++) {
    const x=Math.random()*w,y=Math.random()*h;
    g.strokeStyle = i%2 ? '#f8906918' : '#0a00094a';
    g.beginPath(); g.moveTo(x,y); g.lineTo(x+Math.random()*4-2,y+2); g.stroke();
  }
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
  wood.map.repeat.set(4, 1);
  const track = wood.clone(); track.map = woodTexture(C.track, C.woodDark); track.map.repeat.set(8, 1); track.clearcoatRoughness = 0.24;
  const apron = new THREE.MeshPhysicalMaterial({ color: C.apron, roughness: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide });
  // środkowa tarcza: najmocniej widoczna z kamery – bardziej matowy lakier i słabszy połysk niż reszta drewna
  const cone = new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: woodTexture(C.cone, C.woodDark, true), roughness: 0.6,
    clearcoat: 0.6, clearcoatRoughness: CONFIG.wood.discClearcoatRoughness, specularIntensity: 0.45, side: THREE.DoubleSide });
  cone.map.repeat.set(5, 1);
  const gold = new THREE.MeshStandardMaterial({ color: C.gold, metalness: CONFIG.gold.metalness, roughness: CONFIG.gold.roughness });
  const goldSoft = gold.clone(); goldSoft.roughness = 0.32;
  const pocket = {};
  for (const k of ['red', 'black', 'green']) pocket[k] = new THREE.MeshPhysicalMaterial({ color: C.pocket[k], roughness: 0.46, clearcoat: 0.55, clearcoatRoughness: 0.27, side: THREE.DoubleSide });
  const band = new THREE.MeshPhysicalMaterial({ map: bandTexture(Math.min(8192, maxTex)), roughness: 0.65, specularIntensity: 0.18, clearcoat: 0.12, clearcoatRoughness: 0.36, side: THREE.DoubleSide });
  const ball = new THREE.MeshPhysicalMaterial({ color: C.ball, roughness: 0.24, clearcoat: 0.8, clearcoatRoughness: 0.12,
    map: canvasTex(256,128,(g,w,h) => {
      g.fillStyle='#fffcf4'; g.fillRect(0,0,w,h);
      for (let i=0;i<4500;i++) {
        g.fillStyle='rgba(121,66,21,.065)';
        g.fillRect(Math.random()*w,Math.random()*h,1.3,1);
      }
    }) });
  const devil = new THREE.MeshPhysicalMaterial({ color: C.devil, roughness: 0.49, clearcoat: 0.38, clearcoatRoughness: 0.23 });
  const horn = new THREE.MeshPhysicalMaterial({ color: '#2a0e08', roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.15 });
  const eye = new THREE.MeshStandardMaterial({ color: '#2a1400', emissive: C.devilEyes, emissiveIntensity: CONFIG.devil.eyeIdle });
  // peleryna: zewnątrz prawie czarna, w środku ciemnoczerwona; stójka obustronna
  const cape = new THREE.MeshPhysicalMaterial({ color: C.devilCape, roughness: 0.55, sheen: 1, sheenColor: '#7a0d1a', sheenRoughness: 0.4, side: THREE.FrontSide });
  const capeInner = new THREE.MeshPhysicalMaterial({ color: C.devilCapeInner, roughness: 0.6, sheen: 1, sheenColor: '#d0203a', sheenRoughness: 0.5, side: THREE.BackSide });
  const capeCollar = new THREE.MeshPhysicalMaterial({ color: C.devilCape, roughness: 0.55, sheen: 1, sheenColor: '#7a0d1a', sheenRoughness: 0.4, side: THREE.DoubleSide });
  const fang = new THREE.MeshStandardMaterial({ color: '#f4ecd8', roughness: 0.3 });
  // romby: polerowane złoto jak reszta, odrobinę jaśniejsze odbicie, żeby było je widać na ciemnej pochyłości
  const diamond = gold.clone(); diamond.envMapIntensity = 1.6;
  return { wood, track, apron, cone, gold, goldSoft, pocket, band, ball, devil, horn, eye, cape, capeInner, capeCollar, fang, diamond };
}

// ───────────────────────── misa (część nieruchoma) ─────────────────────────
function buildBowl(M) {
  const g = new THREE.Group();
  const { ZT, ZB, ZB2, ZR, ZTAB, R_RIM, R_TR, R_RING } = F;
  const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  // Profilowana stopa i dwa mosiężne pierścienie wpuszczone w obudowę.
  add(lathe([[1, ZTAB],[1.022, ZTAB+.013],[1.022, ZTAB+.032],[1, ZTAB+.055]]), M.wood);
  add(mergeGeometries([ZT-.056,ZT-.078,ZTAB+.024].map((y,i) =>
    lathe([[1,y-.005],[i===2?1.026:1.005,y],[1,y+.005]]))),M.goldSoft);
  // obudowa: bok, zaokrąglona krawędź i skos do toru
  add(lathe([[1.0, ZTAB], [1.0, ZT - 0.01], [0.998, ZT + 0.012], [0.99, ZT + 0.026], [0.975, ZT + 0.031]]), M.wood);
  add(lathe([[0.975, ZT + 0.031], [R_RIM + 0.014, ZT + 0.006]]), M.wood);
  add(lathe([[R_RIM + 0.014, ZT + 0.006], [R_RIM + 0.006, ZT + 0.008], [R_RIM, ZT + 0.002]], 160), M.gold);   // złota listwa
  add(lathe([[R_RIM, ZT + 0.002], [R_RIM, ZB]]), M.wood);                                                  // ścianka toru
  add(lathe([[R_RIM, ZB], [R_TR, ZB2]]), M.track);                                                         // tor kulki
  add(lathe([[R_TR, ZB2], [R_RING, ZR]]), M.apron);                                                        // pochyłość
  add(lathe([[R_TR + 0.002, ZB2 + 0.001], [R_TR - 0.002, ZB2 - 0.001]], 160), M.goldSoft);               // złota linia na krawędzi toru
  add(lathe([[1.0, ZTAB], [0.6, ZTAB]], 96), M.wood);                                                      // spód
  // 8 rombów leżących płasko na pochyłości (równolegle do niej), dłuższą osią wzdłuż obwodu.
  // Ta sama oś i długość co kapsuły DIAS w physics.js, więc kulka odbija się od tego, co widać.
  const nr = -(ZB2 - ZR), nz = F.R_TR - F.R_RING, nl = Math.hypot(nr, nz);
  const { DIA_RM } = F, L = F.DIA_L + F.DIA_R, w = 0.0135, hgt = F.DIA_R - 0.002, ridge = F.DIA_L * 0.55;
  for (const D of F.DIAS) {
    const a = D.a;
    const up = W((Math.sin(a) * nr) / nl, (-Math.cos(a) * nr) / nl, nz / nl);                       // normalna pochyłości
    // punkt na pochyłości: dr – przesunięcie wzdłuż spadku (w płaszczyźnie r–z), along – wzdłuż obwodu, lift – nad powierzchnię
    const sr = (F.R_TR - F.R_RING) / Math.hypot(F.R_TR - F.R_RING, ZB2 - ZR);
    const c = (dr, along = 0, lift = 0) => { const r = DIA_RM + dr * sr; return W(Math.sin(a + along / r) * r, -Math.cos(a + along / r) * r, F.apronZ(r)).addScaledVector(up, lift); };
    // 0–3: obwód rombu (końce wzdłuż obwodu, boki w dół i w górę pochyłości), 4–5: niski grzbiet
    const pts = [c(0, -L, 0.0008), c(w, 0, 0.0008), c(0, L, 0.0008), c(-w, 0, 0.0008), c(0, -ridge, hgt), c(0, ridge, hgt)];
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
  // Inkrustacja na kopule, tuż nad powierzchnią forniru.
  const inlay = [];
  for (const r of [.166,.173,.458,.497,.507]) {
    const height = F.coneZ(r)+.006;
    inlay.push(lathe([[r+.002,height-.001],[r-.002,height+.001]]));
  }
  for (let i=0;i<32;i++) {
    const a=TAU*i/32, r=.477;
    const gem = new THREE.OctahedronGeometry(1).scale(.009,.002,.017)
      .rotateX(.42).rotateY(a).translate(Math.sin(a)*r,F.coneZ(r)+.005,Math.cos(a)*r);
    inlay.push(gem);
  }
  add(mergeGeometries(inlay.map(g => g.index ? g.toNonIndexed() : g)),M.goldSoft);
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
/** Diabełek w stylu „chibi” – kolekcjonerska figurka-zabawka. Wszystko z gładkich brył toczonych (LatheGeometry
    z wygładzonego profilu), bez kul w stawach:
    - głowa ~40% wysokości, osadzona wprost na tułowiu (bez szyi);
    - tułów krótki, krępy, lekko gruszkowaty – jedna bryła, nogi i ręce to pulchne stożki wychodzące z jej wnętrza;
    - dłonie są zaokrąglonym końcem ręki; jedna obejmuje drzewce krótkiego trójzębu;
    - krótka peleryna idzie po profilu tułowia (zawsze z odstępem), lekko faluje; niski, miękki kołnierz;
    - ogon wychodzi spod dolnego brzegu peleryny, zawija się z boku, grot na wysokości bioder.
    Odstępy policzone tak, żeby nic się nie przenikało także przy obrocie głowy (rogi kontra trójząb, uszy, kołnierz).
    Wymiary w jednostkach koła, przed CONFIG.devil.scale; stopy na y = 0. */
function buildDevil(M, dot) {
  // zaokrąglone końce łuków z TorusGeometry (bez tego widać otwartą „rurkę”)
  const capArc = (m, R, r, arc) => {
    for (const a of [0, arc]) { const c = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 12), m.material); c.position.set(Math.cos(a) * R, Math.sin(a) * R, 0); c.castShadow = true; c.name = m.name; m.add(c); }
  };
  const g = new THREE.Group();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const add = (geo, mat, parent = g) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; parent.add(m); return m; };
  /** Profil [[r, y], …] wygładzony krzywą → gładka bryła toczona. */
  const smoothProfile = (prof, n = 48) => new THREE.SplineCurve(prof.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(n).map((p) => new THREE.Vector2(Math.max(p.x, 1e-4), p.y));
  const smoothLathe = (prof, n = 48, seg = 64) => new THREE.LatheGeometry(smoothProfile(prof, n), seg);
  /** Pulchna kończyna od a (wnętrze tułowia) do b: stożek zakończony zaokrągleniem (dłoń / stopa) o promieniu end. */
  const limb = (a, b, r0, r1, end, mat) => {
    const d = new THREE.Vector3().subVectors(b, a), L = d.length();
    const geo = smoothLathe([[r0 * 0.7, -0.004], [r0, 0.002], [(r0 + r1) / 2, L * 0.45], [r1, L - end * 1.9], [end, L - end], [end * 0.72, L - end * 0.3], [0.0001, L]], 40, 40);
    const m = add(geo, mat); m.name = 'limb';
    m.position.copy(a); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
    return m;
  };

  // ── tułów: gruszka – szeroko u dołu, wąsko pod głową ──
  const torsoProf = [[0.0001, 0.016], [0.02, 0.019], [0.029, 0.03], [0.031, 0.042], [0.028, 0.057], [0.022, 0.071], [0.017, 0.083], [0.012, 0.092], [0.0001, 0.097]];
  const TZ = 0.86;                                                                            // spłaszczenie przód–tył
  const torso = add(smoothLathe(torsoProf, 56, 72), M.devil); torso.name = 'torso'; torso.scale.z = TZ;
  const tp = smoothProfile(torsoProf, 120);
  const torsoR = (y) => {                                                                     // promień tułowia na wysokości y
    for (let i = 1; i < tp.length; i++) if (tp[i].y >= y) { const a = tp[i - 1], b = tp[i]; return a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y || 1); }
    return 0;
  };

  // ── nogi (krótkie, wychodzą z dołu tułowia) i kopytka ──
  for (const s of [-1, 1]) {
    limb(V(0.012 * s, 0.032, 0), V(0.016 * s, 0.006, 0.004), 0.0115, 0.0092, 0.0092, M.devil);
    const hoof = add(new THREE.SphereGeometry(0.0105, 40, 24), M.horn); hoof.name = 'hoof'; hoof.position.set(0.016 * s, 0.0045, 0.006); hoof.scale.set(1, 0.5, 1.3);
  }
  // ── ręce: jedna lekko odstawiona, druga (po prawej, patrząc od przodu) trzyma trójząb ──
  const shaft = { x: 0.059, z: 0.027 }, handY = 0.056;
  limb(V(-0.018, 0.07, 0), V(-0.044, 0.047, 0.01), 0.0088, 0.0066, 0.0084, M.devil);
  { // dłoń: środek zaokrąglenia dokładnie na osi drzewca (koniec kończyny wysunięty o promień dłoni)
    const sh = V(0.018, 0.07, 0), grip = V(shaft.x, handY, shaft.z), dir = grip.clone().sub(sh).normalize();
    limb(sh, grip.clone().addScaledVector(dir, 0.0088), 0.0088, 0.0066, 0.0088, M.devil);
  }
  const tri0 = g.children.length;
  // trójząb: krótki, drzewce przechodzi przez dłoń; zęby w płaszczyźnie przodem do gracza, poniżej zasięgu rogów
  const T = 0.134;
  const pole = add(new THREE.CylinderGeometry(0.0024, 0.0024, T - 0.006, 24), M.gold); pole.position.set(shaft.x, 0.006 + (T - 0.006) / 2, shaft.z);
  const knob = add(new THREE.SphereGeometry(0.0034, 24, 16), M.gold); knob.position.set(shaft.x, 0.006, shaft.z);
  const bar = add(new THREE.CylinderGeometry(0.0021, 0.0021, 0.022, 16), M.gold); bar.rotation.z = Math.PI / 2; bar.position.set(shaft.x, T, shaft.z);
  for (const s of [-1, 0, 1]) {
    const x = shaft.x + s * 0.01;
    if (s) add(taperTube(new THREE.CatmullRomCurve3([V(x, T, shaft.z), V(x + s * 0.0018, T + 0.009, shaft.z), V(x + s * 0.0008, T + 0.019, shaft.z)]), 0.0021, 0.0017, 20, 16), M.gold);
    else { const p = add(new THREE.CylinderGeometry(0.0021, 0.0021, 0.02, 16), M.gold); p.position.set(x, T + 0.01, shaft.z); }
    const tip = add(new THREE.ConeGeometry(0.0042, 0.009, 4), M.gold); tip.position.set(x + s * 0.0008, T + 0.0235 - (s ? 0.001 : 0), shaft.z);
  }

  const jewel = add(new THREE.OctahedronGeometry(.005), M.eye);
  jewel.position.set(shaft.x,T,shaft.z);
  for (let i = tri0; i < g.children.length; i++) g.children[i].name = 'trident';

  // Skrzydła obracają się u nasady, za kołnierzem. Żebra podtrzymują błonę.
  const wings = [-1,1].map(side => {
    const wing = new THREE.Group();
    wing.position.set(.017*side,.074,-.021);
    wing.scale.x = side;
    g.add(wing);
    const shape = new THREE.Shape();
    shape.moveTo(0,0);
    shape.bezierCurveTo(.019,.046,.054,.064,.097,.066);
    shape.quadraticCurveTo(.075,.035,.092,.008);
    shape.quadraticCurveTo(.063,.024,.059,-.012);
    shape.quadraticCurveTo(.035,.008,.032,-.023);
    shape.quadraticCurveTo(.014,-.012,0,0);
    add(new THREE.ShapeGeometry(shape,10),M.capeCollar,wing);
    const ribs = [
      [[0,0],[.027,.039],[.062,.058],[.097,.066]],
      [[.027,.039],[.062,.035],[.092,.008]],
      [[.027,.039],[.047,.018],[.059,-.012]],
      [[.027,.039],[.034,.013],[.032,-.023]],
    ].map((line,i) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line.map(([x,y])=>V(x,y,0))),12,i ? .0016 : .0035,6));
    add(mergeGeometries(ribs),M.devil,wing);
    const claw = add(new THREE.ConeGeometry(.004,.016,7),M.goldSoft,wing);
    claw.position.set(.029,.046,0);
    claw.rotation.z = -.32;
    return wing;
  });

  // ── peleryna: siatka wokół pleców; promień = tułów + odstęp, więc nigdy go nie przebija; delikatna fala ──
  const CU = 32, CV = 16, capeGeo = new THREE.PlaneGeometry(1, 1, CU, CV), cpos = capeGeo.attributes.position;
  const PH0 = Math.PI / 2 + 0.5, PH1 = (3 * Math.PI) / 2 - 0.5;                               // tylko plecy, z dala od rąk
  const CY0 = 0.0795, CY1 = 0.039;                                                             // od ramion do bioder
  const capeAt = (u, v, t, out) => {
    const phi = PH0 + u * (PH1 - PH0), y0 = CY0 + (CY1 - CY0) * v;
    const hem = v * v * 0.0028 * (1 - Math.cos(u * Math.PI * 10)) * 0.5;                       // miękko pofalowany dół
    const y = y0 - hem, R = torsoR(y0);
    const off = 0.0042 + v * 0.0045                                                          // przylega u góry, lekko odstaje u dołu
      + v * 0.0012 * Math.sin(u * Math.PI * 8)                                                // fałdy
      + v * v * 0.0014 * (1 + Math.sin(t * 1.4 + u * 5 - v * 2));                             // powolna fala (zawsze ≥ 0)
    return out.set(Math.sin(phi) * (R + off), y, Math.cos(phi) * (R * TZ + off));
  };
  const tmp = new THREE.Vector3();
  const updateCape = (t) => {
    for (let j = 0; j <= CV; j++) for (let i = 0; i <= CU; i++) { capeAt(i / CU, j / CV, t, tmp); cpos.setXYZ(j * (CU + 1) + i, tmp.x, tmp.y, tmp.z); }
    cpos.needsUpdate = true; capeGeo.computeVertexNormals();
  };
  updateCape(0);
  const mid = Math.floor(CV / 2) * (CU + 1) + Math.floor(CU / 2), nrm = capeGeo.attributes.normal;
  const outward = nrm.getX(mid) * cpos.getX(mid) + nrm.getZ(mid) * cpos.getZ(mid) > 0;
  M.cape.side = outward ? THREE.FrontSide : THREE.BackSide;                                  // zewnątrz prawie czarna
  M.capeInner.side = outward ? THREE.BackSide : THREE.FrontSide;                             // w środku ciemnoczerwona
  add(capeGeo, M.cape).name = 'cape'; add(capeGeo, M.capeInner).name = 'cape';
  // kołnierz: niski, miękki wałek na karku (nad górnym brzegiem peleryny)
  // (tuż pod głową, nad barkami i nad górnym brzegiem peleryny; tylko na karku)
  const collarR = torsoR(0.0845) + 0.0045;
  const ARC = Math.PI - 0.6;
  const collar = add(new THREE.TorusGeometry(collarR, 0.0035, 20, 64, ARC), M.capeCollar); collar.name = 'collar';
  collar.position.y = 0.0845; collar.rotation.set(Math.PI / 2, ARC / 2 + Math.PI / 2, 0, 'YXZ');  // poziomy łuk, środek z tyłu
  capArc(collar, collarR, 0.0035, ARC);

  // ── ogon: z dołu pleców, pod brzegiem peleryny, zawija się z boku; grot na wysokości bioder ──
  const tailCurve = new THREE.CatmullRomCurve3([V(0, 0.028, -0.016), V(0.003, 0.021, -0.032), V(0.018, 0.016, -0.046), V(0.039, 0.017, -0.044),
    V(0.055, 0.022, -0.032), V(0.064, 0.03, -0.021), V(0.066, 0.04, -0.016)]);
  const tail = new THREE.Group();
  tail.position.copy(tailCurve.getPoint(0));
  g.add(tail);
  const tube = new THREE.TubeGeometry(tailCurve,64,.0036,12);
  add(tube.translate(0,-tail.position.y,-tail.position.z),M.devil,tail).name = 'tail';
  const spadeGeo = new THREE.ConeGeometry(0.0095, 0.018, 4, 1); spadeGeo.translate(0, 0.009, 0); spadeGeo.scale(1, 1, 0.34);
  const spade = add(spadeGeo, M.devil, tail); spade.name = 'spade';
  spade.position.copy(tailCurve.getPoint(1)).sub(tail.position).addScaledVector(tailCurve.getTangent(1), -0.0012);
  spade.quaternion.setFromUnitVectors(V(0, 1, 0), tailCurve.getTangent(1).normalize());

  // ── głowa (obraca się za kulką): duża, okrągła, z małą bródką ──
  const head = new THREE.Group(); head.position.y = 0.127; g.add(head);
  const HZ = 0.92;
  const skull = add(smoothLathe([[0.0001, -0.041], [0.011, -0.038], [0.027, -0.028], [0.038, -0.011], [0.041, 0.005], [0.038, 0.022], [0.026, 0.035], [0.0001, 0.041]], 56, 80), M.devil, head);
  skull.scale.z = HZ; skull.name = 'skull';
  const goatee = add(new THREE.ConeGeometry(0.0062, 0.017, 32), M.horn, head); goatee.position.set(0, -0.045, 0.012); goatee.rotation.x = Math.PI - 0.45;
  const eyes = [], brows = [];
  for (const s of [-1, 1]) {
    const ear = add(new THREE.ConeGeometry(0.0085, 0.028, 32), M.devil, head); ear.name = 'ear'; ear.position.set(0.04 * s, 0.002, -0.003); ear.rotation.z = -s * (Math.PI / 2 - 0.5); ear.scale.z = 0.45;
    // rogi: duże, zakrzywione – od czubka głowy na boki, w górę i z powrotem do przodu
    add(taperTube(new THREE.CatmullRomCurve3([V(0.016 * s, 0.03, 0.002), V(0.032 * s, 0.043, -0.003), V(0.046 * s, 0.062, -0.003), V(0.045 * s, 0.082, 0.006), V(0.034 * s, 0.092, 0.017)]), 0.0102, 0.0011, 48, 24), M.horn, head).name = 'horn';
    const cuff = add(new THREE.TorusGeometry(.0095,.0019,7,18),M.goldSoft,head);
    cuff.position.set(.027*s,.039,-.002);
    cuff.rotation.set(Math.PI/2,0,-s*.79,'ZXY');
    const eye = add(new THREE.SphereGeometry(0.0082, 40, 24), M.eye, head); eye.position.set(0.0158 * s, 0.003, 0.0318); eye.scale.set(1.5, 0.64, 0.5); eye.rotation.z = s * 0.38; eye.castShadow = false;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: CONFIG.colors.devilEyes, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.5 }));
    glow.scale.setScalar(0.034); glow.position.set(0.0158 * s, 0.003, 0.036); head.add(glow);
    const pupil = add(new THREE.SphereGeometry(.0031,10,8),M.horn,eye);
    pupil.position.set(0,0,.008);
    pupil.scale.set(.5,1.65,.65);
    pupil.castShadow = false;
    eye.userData.pupil = pupil;
    eye.userData.glow = glow; eyes.push(eye);
    const brow = add(new THREE.CapsuleGeometry(0.0022, 0.017, 12, 24), M.horn, head); brows.push(brow); brow.position.set(0.0162 * s, 0.0165, 0.0315); brow.rotation.set(-0.35, 0, Math.PI / 2 + s * 0.5);
  }
  const grin = add(new THREE.TorusGeometry(0.0135, 0.0021, 20, 64, Math.PI * 0.72), M.horn, head);
  grin.position.set(0, -0.0105, 0.0292); grin.rotation.set(-0.32, 0, Math.PI * 1.14); capArc(grin, 0.0135, 0.0021, Math.PI * 0.72);
  // kieł: wystaje spod kącika uśmiechu i zachodzi na brodę (widoczny z przodu)
  const fang = add(new THREE.ConeGeometry(0.0026, 0.0092, 24), M.fang, head); fang.position.set(0.0072, -0.026, 0.0277); fang.rotation.x = Math.PI + 0.3;
  for (const e of eyes) e.userData.sy = e.scale.y;                   // do mrugania
  function gesture(time, beat, mood, gaze) {
    wings.forEach((wing,i) => {
      const side = i*2-1;
      wing.rotation.y = side*(.49 + .19*Math.sin(time*3.4) - .33*beat);
      wing.rotation.z = side*(.07*Math.sin(time*3.4+.8) + .21*beat);
      brows[i].rotation.z = Math.PI/2+side*(.5-.33*beat*mood);
      brows[i].position.y = .0165 + .003*beat;
      eyes[i].userData.pupil.position.x = .0028*gaze;
    });
    tail.rotation.x = .14*Math.sin(time*2.7)+.3*beat;
    tail.rotation.y = .24*Math.sin(time*2.1+.4);
    grin.scale.y = 1+.28*beat*mood;
  }
  return { group: g, head, eyes, torso, updateCape, gesture };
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

// ───────────────────────── iskry przy odbiciu kulki ─────────────────────────
function buildBurst(count, dot) {
  const pos = new Float32Array(count * 3), vel = new Float32Array(count * 3), life = new Float32Array(count), col = new Float32Array(count * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.022, map: dot, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true }));
  pts.frustumCulled = false;
  let next = 0, alive = 0;
  return {
    points: pts,
    /** n iskier z punktu p (świat), siła k (0–1) – wyskakują w górę i opadają. */
    emit(p, n, k = 1) {
      for (let j = 0; j < n; j++) {
        const i = next; next = (next + 1) % count;
        const a = Math.random() * TAU, h = (0.25 + Math.random() * 0.45) * (0.5 + 0.5 * k);
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y + 0.01; pos[i * 3 + 2] = p.z;
        vel[i * 3] = Math.sin(a) * h * 0.6; vel[i * 3 + 1] = 0.35 + Math.random() * 0.5 * k; vel[i * 3 + 2] = Math.cos(a) * h * 0.6;
        life[i] = 0.35 + Math.random() * 0.3;
      }
      alive = 1;
    },
    update(dt) {
      if (!alive) return;
      let any = 0;
      for (let i = 0; i < count; i++) {
        if (life[i] <= 0) { col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0; continue; }
        any = 1;
        life[i] -= dt;
        vel[i * 3 + 1] -= 2.6 * dt;
        pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        const k = Math.max(0, Math.min(1, life[i] / 0.3));
        col[i * 3] = k; col[i * 3 + 1] = 0.72 * k; col[i * 3 + 2] = 0.3 * k;
      }
      alive = any;
      geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
    },
  };
}

/** Złota poświata jednej kieszeni (dno + ścianki), część wirnika; rotation.y = indeks kieszeni · SEG. */
function buildPocketGlow() {
  const { ZR2, ZP, R_PK, R_IN } = F;
  const mat = new THREE.MeshBasicMaterial({ color: '#ffc75a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const m = new THREE.Mesh(lathe([[R_PK - 0.0015, ZR2 - 0.002], [R_PK - 0.0015, ZP + 0.0012], [R_IN + 0.005, ZP + 0.0012], [R_IN + 0.0015, ZP + 0.004]], 8, -SEG / 2 + 0.004, SEG - 0.008), mat);
  m.renderOrder = 2; m.visible = false;
  return m;
}

// ───────────────────────── całość ─────────────────────────
/** Buduje scenę. Zwraca obiekty, które animuje roulette.js. */
// Cień układa się na stycznej do toru. Krótkie próbki ruchu zajmują
// ułamek czasu klatki i znikają przed zejściem kulki do kieszeni.
function ballEffects(scene,ball,reduced) {
  const gradient = canvasTex(64,64,ctx => {
    const alpha = ctx.createRadialGradient(32,32,1,32,32,32);
    alpha.addColorStop(0,'#000'); alpha.addColorStop(.46,'#0009'); alpha.addColorStop(1,'#0000');
    ctx.fillStyle=alpha; ctx.fillRect(0,0,64,64);
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1,1),
    new THREE.MeshBasicMaterial({map:gradient,transparent:true,depthWrite:false}));
  shadow.renderOrder=3;
  scene.add(shadow);
  const blur = new THREE.InstancedMesh(ball.geometry,new THREE.MeshBasicMaterial({
    transparent:true,opacity:.105,color:CONFIG.colors.ball,depthWrite:false}),4);
  blur.frustumCulled=false;
  scene.add(blur);
  const axis = new THREE.Vector3(0,0,1), normal = new THREE.Vector3(), matrix = new THREE.Matrix4();
  return (previous,dt,rolling) => {
    const p = ball.position, r = Math.hypot(p.x,p.z);
    const [y,slope,up] = F.surfAt(Math.max(F.R_TOP,r));
    normal.set(slope*p.x/r,up,slope*p.z/r).normalize();
    const height = Math.max(0,(p.y-y)*normal.y-F.RB);
    shadow.material.opacity = .76*Math.exp(-32*height);
    shadow.scale.setScalar(3.2*F.RB+height);
    shadow.quaternion.setFromUnitVectors(axis,normal);
    shadow.position.copy(p).addScaledVector(normal,-(F.RB+height)).addScaledVector(normal,.002);
    shadow.visible = ball.visible && height < .11;
    const distance = previous.distanceTo(p);
    blur.visible = !reduced && rolling && r>F.R_RING && distance>dt*3 && dt>0;
    if (!blur.visible) return;
    const fraction = Math.min(.95,.006/dt,.085/distance);
    for(let i=0;i<4;i++) {
      const f = fraction*(i+1)/4, scale = .96-i*.095;
      matrix.makeScale(scale,scale,scale).setPosition(
        p.x+(previous.x-p.x)*f,p.y+(previous.y-p.y)*f,p.z+(previous.z-p.z)*f);
      blur.setMatrixAt(i,matrix);
    }
    blur.instanceMatrix.needsUpdate=true;
  };
}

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
  M.cone.envMapIntensity = CONFIG.wood.discEnvMapIntensity;
  M.diamond.envMap = scene.environment;
  const bowl = buildBowl(M), rotor = buildRotor(M);
  scene.add(bowl, rotor);

  // stół z bordowym filcem i miękki cień kontaktowy pod misą – koło stoi na stole, a nie wisi w próżni
  const felt = feltTexture(); felt.repeat.set(10, 10);
  const table = new THREE.Mesh(new THREE.CircleGeometry(4, 96), new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: felt, roughness: 0.95,
    sheen: 0.46, sheenColor: '#942038', sheenRoughness: 0.78, bumpMap: felt, bumpScale: 0.0007 }));
  table.rotation.x = -Math.PI / 2; table.position.y = F.ZTAB - 0.001; table.receiveShadow = true;
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5), new THREE.MeshBasicMaterial({ map: contactTexture(), transparent: true, depthWrite: false, opacity: CONFIG.contactShadow }));
  contact.rotation.x = -Math.PI / 2; contact.position.y = F.ZTAB + 0.0015; contact.renderOrder = 1;
  scene.add(table, contact);
  // Haft na filcu i delikatne przeszycie wokół misy.
  const edging = canvasTex(1024,64,(ctx,w,h) => {
    ctx.strokeStyle='#d5a35b'; ctx.lineWidth=2;
    ctx.setLineDash([9,5]); ctx.beginPath(); ctx.moveTo(0,6); ctx.lineTo(w,6); ctx.stroke();
    ctx.setLineDash([]); ctx.strokeStyle='#a2723a'; ctx.strokeRect(-2,17,w+4,38);
    for(let i=0;i<16;i++) {
      ctx.save(); ctx.translate(32+i*64,36); ctx.scale(1.7,1);
      ctx.rotate(Math.PI/4); ctx.strokeRect(-8,-8,16,16); ctx.fillStyle='#d5a35b'; ctx.fillRect(-3,-3,6,6); ctx.restore();
    }
  },{repeat:true});
  edging.repeat.set(6,1);
  const stitch = new THREE.Mesh(lathe([[1.204,F.ZTAB+.003],[1.108,F.ZTAB+.003]],240),
    new THREE.MeshBasicMaterial({map:edging,transparent:true,opacity:.77,depthWrite:false,side:THREE.DoubleSide}));
  stitch.renderOrder=2;
  scene.add(stitch);

  const ball = new THREE.Mesh(new THREE.SphereGeometry(F.RB, 32, 24), M.ball);
  ball.castShadow = true; ball.visible = false; scene.add(ball);

  const shadeBall = ballEffects(scene,ball,reduced);
  const devil = buildDevil(M, dot);
  devil.group.position.y = F.ZC + 0.112;                     // na szczycie trzpienia wieżyczki
  devil.group.scale.setScalar(CONFIG.devil.scale);
  scene.add(devil.group);

  // światła: ciepła lampa nad stołem (cienie), słaba poświata z dołu i migoczący ogień dookoła
  scene.add(new THREE.HemisphereLight('#ffd9b0', '#3a0505', 0.35));
  const key = new THREE.DirectionalLight('#fff2db', 2.05);
  key.position.set(-1.2, 3.2, 1.6); key.castShadow = true;
  const sm = mobile ? CONFIG.shadowMap.mobile : CONFIG.shadowMap.desktop;
  key.shadow.mapSize.set(sm, sm); key.shadow.radius = 4; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.003;
  Object.assign(key.shadow.camera, { left: -1.3, right: 1.3, top: 1.3, bottom: -1.3, near: 0.5, far: 7 });
  const rim = new THREE.DirectionalLight('#ffbb78',.72);
  rim.position.set(1.4,1.15,-2.4);
  scene.add(key,rim);
  const fires = CONFIG.fire.lights.map((f) => {
    // zasięg kończy się przed wirnikiem: ogień oświetla misę z zewnątrz i stół, ale nie daje odblasku na kopule
    const l = new THREE.PointLight(f.color, f.power, f.d - F.R_IN - 0.05, 1.2);
    const a = (f.angle * Math.PI) / 180; l.position.set(Math.sin(a) * f.d, f.h, Math.cos(a) * f.d);
    l.userData.base = f.power; scene.add(l); return l;
  });

  const sparks = buildSparks(reduced ? 20 : mobile ? CONFIG.sparks.mobile : CONFIG.sparks.desktop, dot);
  scene.add(sparks.points);

  const burst = buildBurst(reduced ? 8 : 64, dot);
  scene.add(burst.points);
  const pocketGlow = buildPocketGlow();
  rotor.add(pocketGlow);

  return { scene, rotor, bowl, ball, shadeBall, devil, fires, sparks, burst, pocketGlow, materials: M };
}
