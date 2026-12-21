/* Diabełskie Kasyno – Piekielny Wyścig: szkielet konia z dżokejem, złożony z prostych kości (bez gotowego modelu).
   Źródło modelu: własny, proceduralny (geometrie three.js) – bez zewnętrznych plików i licencji.
   Pozy liczy gait.js; tu tylko siatki i ich ustawianie. Statyczne części (klatka żeber, miednica, czaszka, dżokej)
   są scalone w pojedyncze siatki, kręgi to InstancedMesh – mało wywołań rysowania na konia. */
import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/addons/BufferGeometryUtils.js';
import { pose, DIM, GAITS, halfAngle, toRoot, strideOf } from './gait.js';
import { VARIANTS } from './variants.js';

const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);

/** Kość długa wzdłuż +Y (0…len): trzon zwężający się do środka i zgrubienia stawowe na końcach. */
function longBone(len, r0, r1, knob = 1.45) {
  const mid = Math.min(r0, r1) * 0.72;
  const shaft = new THREE.LatheGeometry([
    new THREE.Vector2(0.001, 0), new THREE.Vector2(r0 * knob, len * 0.04), new THREE.Vector2(r0 * 1.05, len * 0.14),
    new THREE.Vector2(mid, len * 0.5), new THREE.Vector2(r1 * 1.05, len * 0.86), new THREE.Vector2(r1 * knob, len * 0.96),
    new THREE.Vector2(0.001, len),
  ], 8);
  return shaft;
}
/** Geometria przesunięta i obrócona (pomocnik do scalania). */
function placed(g, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  g.scale(sx, sy, sz);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}
/** Kość między dwoma punktami (do statycznych części scalanych). */
function boneBetween(a, b, r0, r1, knob) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const g = longBone(len, r0, r1, knob);
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize());
  g.applyQuaternion(q);
  g.translate(a.x, a.y, a.z);
  return g;
}
/** Płaska kość (łopatka, talerz biodrowy) od a do b: szerokość w0 → w1, grubość th, płaszczyzna xy. */
function plateBetween(a, b, w0, w1, th) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const g = new THREE.BoxGeometry(1, len, th, 1, 4, 1);
  g.translate(0, len / 2, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / len, w = w0 + (w1 - w0) * t;
    pos.setX(i, pos.getX(i) * w * (1 - 0.25 * Math.sin(Math.PI * t)));   // przewężenie w środku
  }
  g.computeVertexNormals();
  g.rotateZ(Math.atan2(d.y, d.x) - Math.PI / 2);
  g.translate(a.x, a.y, a.z);
  return g;
}
const merge = (list) => {
  const out = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);
  list.forEach((g) => g.dispose());
  return out;
};

/** Klatka żeber (układ przedniej połówki tułowia): łuki od kręgosłupa w dół, z przodu połączone mostkiem. */
function ribcageGeo() {
  const parts = [];
  for (let i = 0; i < 10; i++) {
    const x = 0.50 - i * 0.082;
    const r = 0.17 + 0.13 * Math.sin(Math.PI * (i + 1.4) / 11.5);
    const gap = i < 7 ? 0.5 : 1.3 + (i - 7) * 0.5;                 // tylne żebra „wolne”
    const g = new THREE.TorusGeometry(r, 0.013, 5, 26, Math.PI * 2 - gap);
    g.rotateZ(-Math.PI / 2 + gap / 2);                             // przerwa na dole
    g.rotateY(Math.PI / 2);                                       // łuk w płaszczyźnie yz
    g.scale(1, 1, 0.82);
    g.translate(0, -r, 0);                                        // góra łuku przy kręgosłupie
    g.rotateZ(-0.24);                                             // dolne końce odchylone do tyłu
    g.translate(x, 0.06 - Math.max(0, x - 0.15) * 0.26, 0);   // przód kręgosłupa piersiowego opada ku nasadzie szyi
    parts.push(g);
  }
  parts.push(boneBetween(V(0.56, -0.36), V(0.06, -0.50), 0.03, 0.022, 1.1));   // mostek
  return merge(parts);
}

/** Miednica (układ tylnej połówki): talerze kości biodrowych, kulszowe, łonowe; stawy biodrowe. */
function pelvisGeo() {
  const parts = [];
  for (const s of [1, -1]) {
    parts.push(plateBetween(V(-0.62, -0.20, 0.16 * s), V(-0.38, 0.09, 0.19 * s), 0.07, 0.17, 0.03));     // talerz biodrowy
    parts.push(placed(new THREE.SphereGeometry(0.04, 8, 6), { x: -0.38, y: 0.09, z: 0.19 * s, sx: 1.6 }));  // guz biodrowy
    parts.push(plateBetween(V(-0.62, -0.20, 0.15 * s), V(-0.86, -0.06, 0.10 * s), 0.07, 0.05, 0.03));     // kość kulszowa
    parts.push(placed(new THREE.SphereGeometry(0.035, 8, 6), { x: -0.87, y: -0.05, z: 0.10 * s }));
    parts.push(placed(new THREE.SphereGeometry(0.052, 10, 8), { x: DIM.hind.hip.x, y: DIM.hind.hip.y, z: 0.155 * s }));
  }
  parts.push(boneBetween(V(-0.62, -0.24, 0.15), V(-0.62, -0.24, -0.15), 0.025, 0.025, 1.1));              // spojenie łonowe
  return merge(parts);
}

/** Czaszka konia: początek w potylicy, linia twarzy wzdłuż +x (do chrap), długość ok. 0,63 m.
    Duża puszka i oczodoły z tyłu, długa zwężająca się twarz, głęboka żuchwa z szeroką okrągłą gałęzią. */
function skullGeo() {
  const face = new THREE.LatheGeometry([[0.001, 0.03], [0.05, 0.04], [0.10, 0.12], [0.097, 0.22], [0.077, 0.34], [0.057, 0.48], [0.047, 0.58], [0.02, 0.63], [0.001, 0.635]]
    .map(([r, y]) => new THREE.Vector2(r, y)), 16);
  const bone = [
    placed(new THREE.SphereGeometry(0.085, 16, 12), { x: 0.06, y: -0.015, sx: 1.3, sy: 1.0, sz: 1.05 }),       // puszka mózgowa
    placed(face, { y: -0.035, rz: -Math.PI / 2, sz: 0.82 }),                                                  // część twarzowa
    placed(new THREE.SphereGeometry(0.03, 8, 6), { x: -0.02, y: 0.01, sx: 1.4, sz: 2.2 }),                      // guzowatość potyliczna
  ];
  for (const s of [1, -1]) {
    const rim = new THREE.TorusGeometry(0.046, 0.013, 6, 18);                                                  // obwódka oczodołu
    bone.push(placed(rim, { x: 0.165, y: 0.015, z: 0.088 * s, ry: 0.35 * s }));
    bone.push(boneBetween(V(0.10, -0.05, 0.09 * s), V(0.34, -0.075, 0.072 * s), 0.017, 0.014, 1.3));         // grzebień twarzowy
    // żuchwa: szeroka zaokrąglona gałąź pod okiem + trzon do siekaczy
    bone.push(placed(new THREE.CylinderGeometry(0.09, 0.09, 0.022, 22), { rx: Math.PI / 2, x: 0.12, y: -0.135, z: 0.068 * s, sx: 0.9, sz: 1.2 }));
    bone.push(plateBetween(V(0.15, -0.20, 0.062 * s), V(0.60, -0.10, 0.028 * s), 0.08, 0.04, 0.022));
  }
  bone.push(placed(new THREE.SphereGeometry(0.032, 10, 8), { x: 0.60, y: -0.10, sx: 1.2, sz: 1.3 }));          // bródka
  for (let i = 0; i < 6; i++) {                                                                                 // zęby trzonowe (góra/dół)
    bone.push(placed(new THREE.BoxGeometry(0.026, 0.05, 0.1), { x: 0.25 + i * 0.03, y: -0.125 + i * 0.007 }));
  }
  for (let i = 0; i < 3; i++) bone.push(placed(new THREE.BoxGeometry(0.03, 0.05, 0.016), { x: 0.625, y: -0.075, z: (i - 1) * 0.02, rz: -0.25 }));   // siekacze
  const dark = [], eyes = [];
  for (const s of [1, -1]) {
    dark.push(placed(new THREE.SphereGeometry(0.04, 12, 10), { x: 0.165, y: 0.015, z: 0.08 * s }));         // oczodoły
    eyes.push(placed(new THREE.SphereGeometry(0.019, 8, 6), { x: 0.17, y: 0.015, z: 0.1 * s }));              // żar w oczach
    dark.push(placed(new THREE.SphereGeometry(0.026, 8, 6), { x: 0.555, y: -0.005, z: 0.03 * s, sx: 1.8 }));  // otwór nosowy
  }
  return { bone: merge(bone), dark: merge(dark), eyes: merge(eyes) };
}

/** Tekstura płomieni/włosia: języki od podstawy (v=0) do końców (v=1), powtarzalna w poziomie. */
function hairTexture(fire) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.globalCompositeOperation = 'lighter';
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 26; k++) {
    const cx = (k + 0.5) * 256 / 26 + (rnd() - 0.5) * 6, w = 9 + rnd() * 9, h = 70 + rnd() * 56, bend = (rnd() - 0.5) * 22;
    const g = x.createLinearGradient(0, 128, 0, 128 - h);
    if (fire) { g.addColorStop(0, 'rgba(255,236,170,0.95)'); g.addColorStop(0.35, 'rgba(255,140,30,0.75)'); g.addColorStop(1, 'rgba(170,20,0,0)'); }
    else { g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.7, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)'); }
    x.fillStyle = g;
    for (const off of [-256, 0, 256]) {
      x.beginPath(); x.moveTo(cx + off - w, 128);
      x.quadraticCurveTo(cx + off - w * 0.4 + bend * 0.3, 128 - h * 0.5, cx + off + bend, 128 - h);
      x.quadraticCurveTo(cx + off + w * 0.4 + bend * 0.3, 128 - h * 0.5, cx + off + w, 128);
      x.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** Pasek włosia z n punktów podstawy: wierzchołki [podstawa, koniec] na punkt; uv.x wzdłuż, uv.y od podstawy. */
function hairStrip(n, rep) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
  const uv = new Float32Array(n * 4), idx = [];
  for (let i = 0; i < n; i++) {
    uv.set([(i / (n - 1)) * rep, 0, (i / (n - 1)) * rep, 1], i * 4);
    if (i < n - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Dżokej w przysiadzie (układ siodła: x do przodu, y w górę). Ręce osobno – pracują z głową konia.
    type: skeleton | imp (diabełek z rogami i ogonem) | hood (zakapturzony) | plague (maska z dziobem) | ice (sople) | crutch (z kulą).
    Zwraca: bone (ciało), vest (barwy stajni), dark, eyes (świecące), extra (drugi materiał: rogi, kaptur, kapelusz, sople, kula), beak. */
function jockeyGeo(type = 'skeleton') {
  const b = [];
  const hip = V(-0.04, 0.12), sh = V(0.30, 0.27);
  b.push(boneBetween(hip, sh, 0.03, 0.03, 1.1));                                         // kręgosłup
  for (let i = 0; i < 4; i++) {                                                          // małe żebra
    const t = 0.35 + i * 0.15, p = hip.clone().lerp(sh, t);
    const g = new THREE.TorusGeometry(0.075 - i * 0.006, 0.008, 4, 14, Math.PI * 1.6);
    g.rotateZ(-Math.PI / 2 + 0.2 * Math.PI); g.rotateY(Math.PI / 2); g.rotateZ(-0.55);
    g.translate(p.x, p.y - 0.06, 0);
    b.push(g);
  }
  b.push(placed(new THREE.BoxGeometry(0.1, 0.05, 0.2), { x: hip.x, y: hip.y }));          // miednica
  for (const s of [1, -1]) {                                                             // nogi w krótkich strzemionach
    const H = V(hip.x, hip.y, 0.09 * s), K = V(0.2, 0.02, 0.24 * s), A = V(0.04, -0.27, 0.25 * s), T = V(0.14, -0.29, 0.25 * s);
    b.push(boneBetween(H, K, 0.025, 0.022, 1.3), boneBetween(K, A, 0.02, 0.016, 1.3), boneBetween(A, T, 0.016, 0.012, 1.2));
  }
  b.push(boneBetween(V(0.28, 0.27, 0.12), V(0.28, 0.27, -0.12), 0.016, 0.016, 1.2));      // obojczyki
  b.push(boneBetween(sh, V(0.38, 0.33), 0.022, 0.02, 1.2));                              // kark
  b.push(placed(new THREE.SphereGeometry(0.07, 12, 10), { x: 0.44, y: 0.37, sx: 1.15 })); // czaszka
  b.push(placed(new THREE.BoxGeometry(0.06, 0.025, 0.065), { x: 0.47, y: 0.318, rz: -0.2 }));   // żuchwa
  // kurtka w barwach stajni i czapka
  const vest = [boneBetween(V(0.0, 0.14), V(0.29, 0.27), 0.085, 0.10, 1.0)];
  for (const s of [1, -1]) vest.push(boneBetween(V(0.28, 0.27, 0.12 * s), V(0.32, 0.13, 0.15 * s), 0.035, 0.03, 1.0));   // rękawy
  const capParts = () => [placed(new THREE.SphereGeometry(0.076, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), { x: 0.43, y: 0.39, sx: 1.2 }),
    placed(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 12), { x: 0.52, y: 0.39, sx: 1.3, rz: -0.25 })];
  const dark = [-1, 1].map((s) => placed(new THREE.SphereGeometry(0.019, 8, 6), { x: 0.50, y: 0.37, z: 0.035 * s }));
  const eyes = [], extra = [], beak = [];
  if (type === 'imp') {
    for (const s of [1, -1]) {
      extra.push(placed(new THREE.ConeGeometry(0.024, 0.12, 8), { x: 0.41, y: 0.46, z: 0.045 * s, rz: 0.55, rx: -0.35 * s }));   // rogi
      b.push(placed(new THREE.ConeGeometry(0.02, 0.07, 6), { x: 0.41, y: 0.39, z: 0.08 * s, rx: (Math.PI / 2 + 0.3) * -s }));      // spiczaste uszy
    }
    b.push(boneBetween(V(-0.08, 0.10), V(-0.28, 0.0), 0.014, 0.01, 1.0), boneBetween(V(-0.28, 0.0), V(-0.40, 0.09), 0.01, 0.008, 1.0));  // ogon
    extra.push(placed(new THREE.ConeGeometry(0.03, 0.06, 4), { x: -0.42, y: 0.12, rz: 0.9 }));
    eyes.push(...[-1, 1].map((s) => placed(new THREE.SphereGeometry(0.012, 6, 5), { x: 0.51, y: 0.375, z: 0.035 * s })));
  } else if (type === 'hood') {
    extra.push(placed(new THREE.SphereGeometry(0.1, 14, 10), { x: 0.43, y: 0.385, sx: 1.12, sy: 1.08, sz: 1.0 }));   // kaptur
    extra.push(placed(new THREE.ConeGeometry(0.06, 0.14, 10), { x: 0.33, y: 0.43, rz: 1.9 }));                       // szpic kaptura
    extra.push(boneBetween(V(0.26, 0.30), V(-0.12, 0.02), 0.11, 0.14, 1.0));                                         // płaszcz na plecach
    dark.length = 0;
    dark.push(placed(new THREE.SphereGeometry(0.07, 12, 10), { x: 0.495, y: 0.37, sx: 0.45, sy: 0.9, sz: 0.85 }));   // cień w kapturze
    eyes.push(...[-1, 1].map((s) => placed(new THREE.SphereGeometry(0.012, 6, 5), { x: 0.522, y: 0.38, z: 0.026 * s })));
  } else if (type === 'plague') {
    extra.push(placed(new THREE.CylinderGeometry(0.13, 0.13, 0.012, 20), { x: 0.42, y: 0.435, rz: -0.12 }));       // rondo kapelusza
    extra.push(placed(new THREE.CylinderGeometry(0.058, 0.068, 0.1, 16), { x: 0.42, y: 0.49, rz: -0.12 }));         // główka kapelusza
    extra.push(boneBetween(V(0.26, 0.30), V(-0.12, 0.02), 0.1, 0.13, 1.0));                                         // czarna peleryna
    beak.push(placed(new THREE.ConeGeometry(0.04, 0.2, 12), { x: 0.58, y: 0.32, rz: -Math.PI / 2 - 0.45 }));         // dziób maski
    eyes.push(...[-1, 1].map((s) => placed(new THREE.SphereGeometry(0.02, 10, 8), { x: 0.505, y: 0.385, z: 0.036 * s, sx: 0.5 })));   // szkła
  } else if (type === 'ice') {
    for (let i = 0; i < 5; i++) {                                                                                     // sople na plecach
      const p = hip.clone().lerp(sh, 0.15 + i * 0.18);
      extra.push(placed(new THREE.ConeGeometry(0.02, 0.09 + (i % 2) * 0.05, 6), { x: p.x - 0.02, y: p.y + 0.1, rz: 0.55 }));
    }
    for (let i = 0; i < 6; i++) {                                                                                     // korona z sopli
      const a = (i / 6) * Math.PI * 2;
      extra.push(placed(new THREE.ConeGeometry(0.014, 0.08, 6), { x: 0.42 + Math.cos(a) * 0.05, y: 0.45, z: Math.sin(a) * 0.05, rz: Math.cos(a) * -0.4 + 0.3, rx: Math.sin(a) * 0.4 }));
    }
    for (const s of [1, -1]) extra.push(placed(new THREE.ConeGeometry(0.015, 0.08, 6), { x: 0.32, y: 0.32, z: 0.13 * s, rz: 0.4, rx: -0.5 * s }));
  } else if (type === 'crutch') {
    extra.push(boneBetween(V(-0.16, -0.02, -0.15), V(0.36, 0.52, -0.15), 0.012, 0.012, 1.1));                        // kula na plecach
    extra.push(boneBetween(V(-0.14, -0.02, -0.12), V(0.36, 0.50, -0.12), 0.01, 0.01, 1.1));
    extra.push(placed(new THREE.BoxGeometry(0.03, 0.03, 0.1), { x: 0.37, y: 0.53, z: -0.135, rz: 0.8 }));             // podpórka pod pachę
    extra.push(placed(new THREE.BoxGeometry(0.02, 0.02, 0.06), { x: 0.14, y: 0.26, z: -0.135 }));                     // uchwyt
    b.push(placed(new THREE.TorusGeometry(0.03, 0.01, 5, 10), { x: 0.06, y: -0.12, z: 0.245, ry: Math.PI / 2 }));     // bandaż na nodze
  }
  const hat = type === 'skeleton' || type === 'crutch' ? capParts() : [];
  const out = { bone: merge(b), vest: merge([...vest, ...hat]), dark: dark.length ? merge(dark) : null };
  out.eyes = eyes.length ? merge(eyes) : null;
  out.extra = extra.length ? merge(extra) : null;
  out.beak = beak.length ? merge(beak) : null;
  return out;
}
/** Ręka dżokeja od barku (0,0): ramię, przedramię, dłoń z wodzami. */
function armGeo(s) {
  const S = V(0, 0, 0.12 * s), E = V(0.05, -0.17, 0.15 * s), W = V(0.26, -0.22, 0.09 * s);
  return merge([boneBetween(S, E, 0.018, 0.016, 1.3), boneBetween(E, W, 0.015, 0.013, 1.3),
    placed(new THREE.SphereGeometry(0.024, 8, 6), { x: W.x, y: W.y, z: W.z })]);
}

/** Tekstura derki z numerem (barwy stajni). */
function clothTexture(num, silk) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 96;
  const x = c.getContext('2d');
  x.fillStyle = silk; x.fillRect(0, 0, 128, 96);
  x.strokeStyle = 'rgba(255,240,210,0.9)'; x.lineWidth = 6; x.strokeRect(5, 5, 118, 86);
  x.fillStyle = '#fff7e6'; x.font = 'bold 66px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = 'rgba(0,0,0,0.6)'; x.shadowBlur = 6; x.fillText(String(num), 64, 52);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** Miękka plama światła (poświata wariantu). */
function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.4, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * Koń z dżokejem. opts: { variant: 1…6 (wygląd z variants.js), number – numer na derce, look – nadpisanie kolorów }.
 * update(ph, { L, amp, t, stand }) ustawia pozę z fazy galopu. root – grupa do ustawienia na torze (koń patrzy w +x).
 * stride – metry na pełny cykl (faza = droga / stride, kopyta bez poślizgu).
 */
export function createHorse(opts = {}) {
  const V0 = VARIANTS[opts.variant] || VARIANTS[1];
  const look = { bone: 0xf2e6c9, emissive: 0x160904, rough: 0.72, metal: 0.02, hoof: 0x2a221d, dark: 0x0b0605, eyes: 0xff5a1e, cap: 0xc8102e,
    hair: { mode: 'fire', color: 0xffffff }, jockey: 'skeleton', gait: 'gallop', ...V0.look, ...(opts.look || {}) };
  const gait = GAITS[look.gait] || GAITS.gallop;
  const boneMat = new THREE.MeshStandardMaterial({ color: look.bone, roughness: look.rough, metalness: look.metal, emissive: look.emissive });
  const hoofMat = new THREE.MeshStandardMaterial({ color: look.hoof, roughness: 0.5, metalness: 0.15 });
  const darkMat = new THREE.MeshBasicMaterial({ color: look.dark });
  const eyeMat = new THREE.MeshBasicMaterial({ color: look.eyes });
  const capMat = new THREE.MeshStandardMaterial({ color: look.cap, roughness: 0.45, metalness: 0.1 });
  const mats = [boneMat, hoofMat, darkMat, eyeMat, capMat];
  const texs = [];
  const geos = [];
  const mesh = (g, m) => { geos.push(g); const o = new THREE.Mesh(g, m); o.frustumCulled = false; return o; };

  const root = new THREE.Group();
  const bodyG = new THREE.Group(), foreG = new THREE.Group(), hindG = new THREE.Group();
  root.add(bodyG); bodyG.add(foreG, hindG);
  foreG.add(mesh(ribcageGeo(), boneMat));
  hindG.add(mesh(pelvisGeo(), boneMat));

  // łopatki (układ przodu: obracają się wokół górnego końca przy kłębie)
  const scap = [1, -1].map((s) => {
    const g = plateBetween(V(0, 0), V(0, -DIM.fore.scapLen), 0.12, 0.05, 0.02);
    const m = mesh(merge([g, placed(new THREE.SphereGeometry(0.045, 10, 8), { y: -DIM.fore.scapLen })]), boneMat);
    m.position.set(DIM.fore.scapTop.x, DIM.fore.scapTop.y, 0.205 * s);
    foreG.add(m);
    return m;
  });

  // nogi: 4 kości + kopyto, w układzie konia (root)
  const legs = gait.legs.map((leg) => {
    const D = leg.fore ? DIM.fore : DIM.hind;
    const k = leg.fore ? 1 : 1.1;
    const bones = [
      mesh(longBone(D.l1, 0.056 * k, 0.046 * k), boneMat),
      mesh(longBone(D.l2, 0.044 * k, 0.034 * k), boneMat),
      mesh(longBone(D.lc, 0.031, 0.028, 1.55), boneMat),
      mesh(longBone(D.lp, 0.027, 0.029, 1.4), boneMat),
    ];
    const hg = new THREE.CylinderGeometry(0.044, 0.062, DIM.hoofH, 12);
    hg.translate(0.008, -DIM.hoofH / 2, 0);
    const hoof = mesh(hg, hoofMat);
    bones.forEach((b) => root.add(b));
    root.add(hoof);
    return { leg, bones, hoof };
  });

  // kręgosłup, szyja i ogon: kręgi jako InstancedMesh (jedno wywołanie rysowania)
  const NSP = 17, NNECK = 7, NTAIL = 7, NV = NSP + NNECK + NTAIL;
  const vg = new THREE.CylinderGeometry(0.034, 0.034, 0.05, 8);
  vg.rotateZ(Math.PI / 2);
  const vert = new THREE.InstancedMesh(vg, boneMat, NV);
  const pg = new THREE.BoxGeometry(0.022, 1, 0.016);
  pg.translate(0, 0.5, 0);
  const proc = new THREE.InstancedMesh(pg, boneMat, NSP + NNECK);   // wyrostki kolczyste
  geos.push(vg, pg);
  vert.frustumCulled = proc.frustumCulled = false;
  root.add(vert, proc);

  // grzywa i ogon: paski „płomieni” (fire), świecącego włosia (glow) albo zwykłego włosia (hair), falujące z czasem
  const hm = look.hair.mode;
  const hairTex = hairTexture(hm === 'fire');
  texs.push(hairTex);
  const hairMat = new THREE.MeshBasicMaterial({ map: hairTex, color: look.hair.color, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: hm === 'hair' ? THREE.NormalBlending : THREE.AdditiveBlending, opacity: hm === 'hair' ? 0.95 : 1 });
  mats.push(hairMat);
  const NM = 16, NT = 12;
  const mane = [0, 1, 2].map(() => hairStrip(NM, 2.2)), tailH = [0, 1, 2].map(() => hairStrip(NT, 1.2));
  [...mane, ...tailH].forEach((g) => { const m = mesh(g, hairMat); m.renderOrder = 2; root.add(m); });

  // czaszka
  const sk = skullGeo();
  const skull = new THREE.Group();
  skull.add(mesh(sk.bone, boneMat), mesh(sk.dark, darkMat), mesh(sk.eyes, eyeMat));
  root.add(skull);

  // dżokej
  const jt = look.jockey;
  const jg = jockeyGeo(jt);
  const jockey = new THREE.Group();
  const skinMat = jt === 'imp' ? new THREE.MeshStandardMaterial({ color: 0xb3261c, roughness: 0.55, emissive: 0x2a0402 }) : boneMat;
  if (skinMat !== boneMat) mats.push(skinMat);
  jockey.add(mesh(jg.bone, skinMat), mesh(jg.vest, capMat));
  if (jg.dark) jockey.add(mesh(jg.dark, darkMat));
  if (jg.eyes) jockey.add(mesh(jg.eyes, eyeMat));
  if (jg.extra) {
    const em = {
      imp: () => new THREE.MeshStandardMaterial({ color: 0x1c0d08, roughness: 0.4 }),
      hood: () => new THREE.MeshStandardMaterial({ color: 0x4a382c, roughness: 0.9, emissive: 0x0c0604 }),
      plague: () => new THREE.MeshStandardMaterial({ color: 0x121012, roughness: 0.8 }),
      ice: () => new THREE.MeshStandardMaterial({ color: 0xc6ecff, roughness: 0.15, metalness: 0.2, emissive: 0x1a4c7a, transparent: true, opacity: 0.88 }),
      crutch: () => new THREE.MeshStandardMaterial({ color: 0x7a4a24, roughness: 0.7 }),
    }[jt]?.() || boneMat;
    if (em !== boneMat) mats.push(em);
    jockey.add(mesh(jg.extra, em));
  }
  if (jg.beak) {
    const bm = new THREE.MeshStandardMaterial({ color: 0xd8c49a, roughness: 0.6 });
    mats.push(bm);
    jockey.add(mesh(jg.beak, bm));
  }
  const arms = new THREE.Group();
  arms.position.set(0.28, 0.27, 0);
  arms.add(mesh(armGeo(1), skinMat), mesh(armGeo(-1), skinMat));
  jockey.add(arms);
  jockey.scale.setScalar(1.3);
  root.add(jockey);
  // wodze: od dłoni dżokeja do pyska
  const reinGeo = new THREE.BufferGeometry();
  reinGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  geos.push(reinGeo);
  const reins = new THREE.LineSegments(reinGeo, new THREE.LineBasicMaterial({ color: 0x3a1d12 }));
  mats.push(reins.material);
  reins.frustumCulled = false;
  root.add(reins);

  // derka z numerem (po obu stronach, pod nogami dżokeja)
  if (opts.number) {
    const ct = clothTexture(opts.number, V0.silk);
    texs.push(ct);
    const cm = new THREE.MeshStandardMaterial({ map: ct, roughness: 0.8, side: THREE.DoubleSide });
    mats.push(cm);
    for (const s of [1, -1]) {
      const m = mesh(new THREE.PlaneGeometry(0.36, 0.27), cm);
      m.position.set(0.0, -0.08, 0.27 * s);
      m.rotation.set(0, s > 0 ? 0 : Math.PI, -0.05);
      foreG.add(m);
    }
  }
  // żar między żebrami (Popielec): migoczące okruchy w klatce piersiowej
  let embers = null;
  if (look.embers) {
    const N = 16;
    embers = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.024), new THREE.MeshBasicMaterial({ color: 0xffa040 }), N);
    geos.push(embers.geometry); mats.push(embers.material);
    embers.frustumCulled = false;
    let sd = 3; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    embers.userData.p = Array.from({ length: N }, () => ({ x: -0.25 + rnd() * 0.7, y: -0.42 + rnd() * 0.3, z: (rnd() - 0.5) * 0.3, k: 4 + rnd() * 6, o: rnd() * 6 }));
    foreG.add(embers);
    const inner = new THREE.Sprite(new THREE.SpriteMaterial({ map: null, color: 0xff5a10, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.5 }));
    inner.userData.glow = true;
    foreG.add(inner); inner.position.set(0.1, -0.25, 0); inner.scale.set(0.9, 0.7, 1);
    embers.userData.inner = inner;
  }
  // rdzawe łańcuchy opasujące tułów (Łańcuchowy)
  if (look.chains) {
    const loops = [{ g: foreG, x: 0.34, cy: -0.255, ry: 0.305, rz: 0.255, n: 24 }, { g: foreG, x: 0.06, cy: -0.235, ry: 0.33, rz: 0.27, n: 26 }, { g: hindG, x: -0.50, cy: -0.10, ry: 0.2, rz: 0.235, n: 18 }];
    const lg = new THREE.TorusGeometry(0.03, 0.01, 5, 10); lg.scale(1.5, 1, 1);
    const lm = new THREE.MeshStandardMaterial({ color: 0xb0592a, roughness: 0.55, metalness: 0.45, emissive: 0x2a0c04 });
    geos.push(lg); mats.push(lm);
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), mm = new THREE.Matrix4(), one = V(1, 1, 1);
    for (const L of loops) {
      const im = new THREE.InstancedMesh(lg, lm, L.n);
      im.frustumCulled = false;
      for (let i = 0; i < L.n; i++) {
        const th = (i / L.n) * Math.PI * 2;
        const pos = V(L.x - Math.cos(th) * 0.06, L.cy + Math.cos(th) * L.ry, Math.sin(th) * L.rz);
        const tan = V(0, -Math.sin(th) * L.ry, Math.cos(th) * L.rz).normalize();
        qa.setFromUnitVectors(V(1, 0, 0), tan);
        qb.setFromAxisAngle(tan, (i % 2) * Math.PI / 2);
        im.setMatrixAt(i, mm.compose(pos, qb.multiply(qa), one));
      }
      L.g.add(im);
    }
  }
  // poświata wariantu (Zaraza, Mróz z Dna) i złoty ząb (Trzynoga)
  const glowTex = glowTexture(); texs.push(glowTex);
  let glow = null;
  if (look.glow) {
    glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: look.glow, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.45 }));
    glow.scale.set(3.4, 2.4, 1); glow.position.set(0.1, 1.15, 0);
    mats.push(glow.material);
    root.add(glow);
  }
  if (embers) { embers.userData.inner.material.map = glowTex; mats.push(embers.userData.inner.material); }
  if (look.goldTooth) {
    const gm = new THREE.MeshStandardMaterial({ color: 0xffc83a, metalness: 1, roughness: 0.25, emissive: 0x5a3a00 });
    mats.push(gm);
    const t = mesh(new THREE.BoxGeometry(0.03, 0.055, 0.02), gm);
    t.position.set(0.37, -0.12, 0.052);
    skull.add(t);
  }
  if (!gait.legs.some((l) => l.id === 'LH')) {                      // kikut po brakującej lewej tylnej nodze
    hindG.add(mesh(boneBetween(V(DIM.hind.hip.x, DIM.hind.hip.y, 0.16), V(-0.70, -0.36, 0.17), 0.058, 0.04, 1.2), boneMat));
  }

  // cień pod koniem (miękka plama – tańsza niż mapy cieni)
  const shadowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const shMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
  mats.push(shMat);
  const sg = new THREE.PlaneGeometry(2.4, 0.9); sg.rotateX(-Math.PI / 2);
  const shadow = mesh(sg, shMat);
  shadow.position.y = 0.004; shadow.renderOrder = -1;
  root.add(shadow);

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), euler = new THREE.Euler();
  const zAxis = V(0, 0, 1);
  /** Kość wzdłuż +Y od punktu a do b (płaszczyzna xz = z nogi). */
  const aim = (o, a, b, z) => {
    o.position.set(a.x, a.y, z);
    o.rotation.set(0, 0, Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2);
  };
  /** Krzywa Catmulla–Roma przez punkty (2D) → n punktów z kątami stycznych. */
  function chain(pts, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(t)), f = t - k;
      const p0 = pts[Math.max(0, k - 1)], p1 = pts[k], p2 = pts[k + 1], p3 = pts[Math.min(pts.length - 1, k + 2)];
      const cr = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (-a + 3 * b - 3 * c + d) * f * f * f);
      out.push({ x: cr(p0.x, p1.x, p2.x, p3.x), y: cr(p0.y, p1.y, p2.y, p3.y) });
    }
    return out.map((p, i) => { const a = out[Math.max(0, i - 1)], b = out[Math.min(n - 1, i + 1)]; return { ...p, ang: Math.atan2(b.y - a.y, b.x - a.x) }; });
  }
  const setInst = (im, i, x, y, ang, s = 1, sy = 1, sx = s) => {
    e.set(0, 0, ang); q.setFromEuler(e); ps.set(x, y, 0); sc.set(sx, sy, s);
    im.setMatrixAt(i, m4.compose(ps, q, sc));
  };

  let lastPose = null;
  const wasStance = {};
  const idleOff = (opts.number || 1) * 1.37;
  function update(ph, o = {}) {
    const stand = o.stand || 0;
    const P = pose(ph, { L: o.L, amp: o.amp, gait, stand });
    lastPose = P;
    const B = P.body, fa = halfAngle(true, B), ha = halfAngle(false, B);
    const T = o.t ?? ph * 0.45;
    if (stand > 0) B.neck += stand * (0.05 * Math.sin(T * 1.6 + idleOff) - 0.06);   // spokojne kiwanie głową w miejscu
    bodyG.position.set(0, B.y, 0);
    bodyG.rotation.z = B.pitch;
    bodyG.rotation.x = B.roll;
    foreG.rotation.z = -B.flex;
    hindG.rotation.z = B.flex;

    const contacts = [];
    for (const L of legs) {
      const g = P.legs.find((x) => x.id === L.leg.id);
      const pts = [g.root, g.knee, g.mid, g.fet, g.hoof];
      for (let i = 0; i < 4; i++) aim(L.bones[i], pts[i], pts[i + 1], g.z);
      L.hoof.position.set(g.hoof.x, g.hoof.y, g.z);
      L.hoof.rotation.set(0, 0, g.hoofAng);
      if (L.leg.fore) scap[L.leg.z > 0 ? 0 : 1].rotation.z = g.scap;   // ten sam kąt, co w gait.js (układ przodu)
      // postawienie kopyta (początek podpory) – do iskier spod kopyt
      const st = g.stance && stand < 0.5;
      if (st && !wasStance[g.id]) contacts.push({ x: g.hoof.x, z: g.z });
      wasStance[g.id] = st;
    }
    if (embers) {
      embers.userData.p.forEach((em, i) => {
        const k = 0.55 + 0.5 * Math.abs(Math.sin(T * em.k + em.o));        // migotanie
        const rise = ((T * 0.12 + em.o) % 1) * 0.12;                       // powolne unoszenie
        euler.set(T + em.o, T * 0.7, 0);
        embers.setMatrixAt(i, m4.compose(ps.set(em.x, em.y + rise, em.z), q.setFromEuler(euler), sc.set(k, k, k)));
      });
      embers.instanceMatrix.needsUpdate = true;
      embers.userData.inner.material.opacity = 0.38 + 0.14 * Math.sin(T * 7.3) + 0.08 * Math.sin(T * 17.1);
    }
    if (glow) glow.material.opacity = 0.36 + 0.06 * Math.sin(T * 2.1 + idleOff);

    // kręgosłup: krzyż → lędźwie → grzbiet → kłąb; z przodu trzony kręgów opadają ku nasadzie szyi (przed pierwszym żebrem)
    const R = (fore, x, y) => toRoot(fore, B, { x, y });
    const mid = { x: -Math.sin(B.pitch) * 0.06, y: B.y + Math.cos(B.pitch) * 0.06 };
    const sp = chain([R(false, -0.80, 0.02), R(false, -0.56, 0.10), R(false, -0.28, 0.09), mid, R(true, 0.22, 0.05), R(true, 0.40, 0.0), R(true, 0.56, -0.05)], NSP);
    const gapX = (arr, i) => { const a = arr[Math.max(0, i - 1)], b = arr[Math.min(arr.length - 1, i + 1)]; return Math.hypot(b.x - a.x, b.y - a.y) / (i === 0 || i === arr.length - 1 ? 1 : 2) / 0.05 * 0.78; };
    const withers = [];
    sp.forEach((p, i) => {
      const t = i / (NSP - 1);
      setInst(vert, i, p.x, p.y, p.ang, 1.05, 1.05, gapX(sp, i));
      // wyrostki kolczyste: niskie w lędźwiach, wysoki kłąb (Th3–Th8) pochylony do tyłu
      const hgt = (t < 0.45 ? 0.055 : 0.075) + 0.05 * Math.max(0, t - 0.45) + 0.2 * Math.exp(-(((t - 0.83) / 0.1) ** 2));
      const tilt = t < 0.45 ? -0.12 : 0.25 + 0.3 * Math.exp(-(((t - 0.83) / 0.12) ** 2));
      setInst(proc, i, p.x, p.y + 0.02, p.ang + tilt, 1.6, hgt, 1.5);
      if (t > 0.6) withers.push({ x: p.x - Math.sin(p.ang + tilt) * hgt, y: p.y + 0.02 + Math.cos(p.ang + tilt) * hgt });
    });
    // szyja: zaczyna się nisko przed klatką (Th1 → C7 na wysokości stawu barkowego) i wznosi łukiem „S” do potylicy
    const nb = { x: 0.66, y: -0.10 }, cn = Math.cos(B.neck * 0.8), snk = Math.sin(B.neck * 0.8);
    const NP = [[0, 0], [0.17, 0.04], [0.31, 0.17], [0.42, 0.35], [0.49, 0.52]].map(([x, y]) => R(true, nb.x + x * cn - y * snk, nb.y + x * snk + y * cn));
    const nk = chain([sp[NSP - 1], ...NP], NNECK + 1).slice(1);
    nk.forEach((p, i) => {
      const k = i === NNECK - 1 ? 1.45 : 1.75 - i * 0.06;
      setInst(vert, NSP + i, p.x, p.y, p.ang, i === NNECK - 1 ? 2.6 : k, k, gapX(nk, i));   // C1 – szerokie skrzydła atlasu
      setInst(proc, NSP + i, p.x, p.y + 0.03, p.ang + 0.3, 1.6, i === NNECK - 2 ? 0.07 : 0.035, 1.5);
    });
    const poll = NP[4];
    // głowa: linia twarzy ok. 40° w dół; przy wyciąganiu szyi głowa częściowo kontruje ruch
    const headAng = fa - 0.72 - B.neck * 0.45;
    skull.position.set(poll.x, poll.y, 0);
    skull.rotation.z = headAng;
    // ogon: krótka nasada (kości) uniesiona w galopie, opadająca łukiem
    const tb = R(false, -0.82, 0.01);
    let tx = tb.x, ty = tb.y, ta = Math.PI + ha + 0.15;
    const dock = [{ x: tx, y: ty }];
    for (let i = 0; i < NTAIL; i++) {
      ta += 0.13 + Math.sin(ph * Math.PI * 2 - i * 0.6) * 0.035 * (o.amp ?? 1);
      const l = 0.062 - i * 0.004;
      tx += Math.cos(ta) * l; ty += Math.sin(ta) * l;
      dock.push({ x: tx, y: ty });
      setInst(vert, NSP + NNECK + i, tx - Math.cos(ta) * l / 2, ty - Math.sin(ta) * l / 2, ta, 0.95 - i * 0.08, 0.95 - i * 0.08, (l / 0.05) * 0.8);
    }
    // włosie: grzywa wzdłuż karku (od potylicy do kłębu), ogon od nasady – rozwiane wiatrem biegu
    const crest = chain([poll, NP[3], NP[2], NP[1], withers[withers.length - 1] || NP[0], withers[Math.floor(withers.length / 2)] || NP[0]], NM);
    mane.forEach((g, k) => {
      const arr = g.attributes.position.array, zs = (k - 1) * 0.045;
      crest.forEach((p, i) => {
        const u = i / (NM - 1), nx = -Math.sin(p.ang), ny = Math.cos(p.ang);
        const sgn = nx < 0 ? 1 : -1;                                     // normalna w górę
        const bx = p.x + sgn * nx * 0.035, by = p.y + sgn * ny * 0.035;
        const len = (0.13 + 0.12 * Math.sin(Math.PI * Math.min(1, u * 1.15))) * (1 + 0.12 * Math.sin(T * 13 + i * 1.7 + k * 2));
        const fl = 2.55 + 0.25 * Math.sin(T * 9 + i * 0.9 + k * 1.3) - u * 0.25;   // do tyłu i w górę
        arr.set([bx, by, zs * 0.4, bx + Math.cos(fl) * len, by + Math.sin(fl) * len * 0.85, zs * 1.6], i * 6);
      });
      g.attributes.position.needsUpdate = true;
    });
    tailH.forEach((g, k) => {
      // pęk włosia od nasady: rozszerza się ku końcowi jak miotła, opada do tyłu i faluje
      const arr = g.attributes.position.array, zs = (k - 1) * 0.055;
      let hx = dock[1].x, hy = dock[1].y;
      for (let i = 0; i < NT; i++) {
        const u = i / (NT - 1);
        const hang = Math.PI + ha + 0.45 + 0.5 * u + 0.12 * Math.sin(T * 7 - i * 0.6 + k * 1.9) * u;
        if (i > 0) { hx += Math.cos(hang) * 0.072; hy += Math.sin(hang) * 0.072; }
        const w = 0.05 + 0.16 * u * (1 + 0.15 * Math.sin(T * 11 + i + k * 2.3));
        let nx = -Math.sin(hang), ny = Math.cos(hang);                         // prostopadle do linii ogona
        if (ny < 0) { nx = -nx; ny = -ny; }                                     // zwrot w górę
        arr.set([hx + nx * w * 0.45, hy + ny * w * 0.45, zs * 0.4, hx - nx * w * 0.65, hy - ny * w * 0.65, zs * (1 + u * 1.6)], i * 6);
      }
      g.attributes.position.needsUpdate = true;
    });
    vert.instanceMatrix.needsUpdate = true;
    proc.instanceMatrix.needsUpdate = true;

    // dżokej: siedzi nad kłębem, nogi amortyzują – głowa spokojniejsza niż grzbiet konia
    const seat = R(true, 0.02, 0.16);
    jockey.position.set(seat.x, DIM.pivotY + 0.20 + (seat.y - DIM.pivotY - 0.20) * 0.45, 0);
    jockey.rotation.z = halfAngle(true, B) * 0.35 + B.pitch * 0.1;
    arms.rotation.z = -0.15 - B.neck * 0.9 + (fa - jockey.rotation.z) * 0.5;         // ręce idą za głową konia
    // wodze: dłonie → kąciki pyska
    jockey.updateMatrixWorld(); skull.updateMatrixWorld(); root.updateMatrixWorld();
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const arr = reinGeo.attributes.position.array;
    [1, -1].forEach((s, i) => {
      const h = V(0.26, -0.22, 0.09 * s).applyMatrix4(arms.matrixWorld).applyMatrix4(inv);
      const m = V(0.50, -0.10, 0.05 * s).applyMatrix4(skull.matrixWorld).applyMatrix4(inv);
      arr.set([h.x, h.y, h.z, m.x, m.y, m.z], i * 6);
    });
    reinGeo.attributes.position.needsUpdate = true;
    shadow.position.x = 0.0;
    shadow.scale.setScalar(1 - (B.y - DIM.pivotY) * 2);
    P.contacts = contacts;
    return P;
  }
  update(0);
  return {
    root, update, mats, stride: strideOf(gait), gait: look.gait,
    get pose() { return lastPose; },
    dispose() { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); texs.forEach((t) => t.dispose()); shadowTex.dispose(); vert.dispose(); proc.dispose(); },
  };
}
