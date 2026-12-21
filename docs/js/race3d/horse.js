/* Diabełskie Kasyno – Piekielny Wyścig: szkielet konia z dżokejem, złożony z prostych kości (bez gotowego modelu).
   Źródło modelu: własny, proceduralny (geometrie three.js) – bez zewnętrznych plików i licencji.
   Pozy liczy gait.js; tu tylko siatki i ich ustawianie. Statyczne części (klatka żeber, miednica, czaszka, dżokej)
   są scalone w pojedyncze siatki, kręgi to InstancedMesh – mało wywołań rysowania na konia. */
import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/addons/BufferGeometryUtils.js';
import { pose, DIM, LEGS, halfAngle, toRoot } from './gait.js';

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
    g.translate(x, 0.06, 0);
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

/** Czaszka konia wzdłuż +x (pysk do przodu), początek w potylicy. Zwraca { bone, dark, eyes }. */
function skullGeo() {
  const face = new THREE.LatheGeometry([[0.001, 0], [0.06, 0.02], [0.088, 0.12], [0.08, 0.26], [0.06, 0.42], [0.05, 0.52], [0.001, 0.56]]
    .map(([r, y]) => new THREE.Vector2(r, y)), 14);
  const bone = [
    placed(new THREE.SphereGeometry(0.1, 16, 12), { x: 0.04, y: 0.02, sx: 1.25, sy: 1.05, sz: 0.92 }),       // puszka mózgowa
    placed(face, { x: 0.0, y: 0.0, rz: -Math.PI / 2 - 0.08, sz: 0.82, sx: 0.95 }),                         // część twarzowa
    placed(new THREE.BoxGeometry(0.46, 0.03, 0.09), { x: 0.30, y: -0.115, rz: 0.10 }),                       // żuchwa
    placed(new THREE.BoxGeometry(0.11, 0.13, 0.085), { x: 0.10, y: -0.08, rz: -0.35 }),                      // gałąź żuchwy
  ];
  for (const s of [1, -1]) bone.push(boneBetween(V(0.02, 0.0, 0.085 * s), V(0.22, -0.02, 0.07 * s), 0.016, 0.016, 1.4));   // łuk jarzmowy
  for (let i = 0; i < 7; i++) bone.push(placed(new THREE.BoxGeometry(0.02, 0.034, 0.05), { x: 0.30 + i * 0.03, y: -0.09 + i * 0.004 }));   // zęby
  for (let i = 0; i < 3; i++) bone.push(placed(new THREE.BoxGeometry(0.03, 0.022, 0.014), { x: 0.555, y: -0.055, z: (i - 1) * 0.018 })); // siekacze
  const dark = [], eyes = [];
  for (const s of [1, -1]) {
    dark.push(placed(new THREE.SphereGeometry(0.04, 10, 8), { x: 0.13, y: 0.045, z: 0.066 * s }));          // oczodoły
    eyes.push(placed(new THREE.SphereGeometry(0.02, 8, 6), { x: 0.135, y: 0.045, z: 0.084 * s }));           // żar w oczach
    dark.push(placed(new THREE.SphereGeometry(0.024, 8, 6), { x: 0.50, y: 0.012, z: 0.025 * s }));           // nozdrza
  }
  return { bone: merge(bone), dark: merge(dark), eyes: merge(eyes) };
}

/** Dżokej-szkielet w przysiadzie (układ siodła: x do przodu, y w górę). Ręce osobno – pracują z głową konia. */
function jockeyGeo() {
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
  // kurtka w barwach stajni (na szkielecie) i czapka
  const cap = [placed(new THREE.SphereGeometry(0.076, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), { x: 0.43, y: 0.39, sx: 1.2 }),
    placed(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 12), { x: 0.52, y: 0.39, sx: 1.3, rz: -0.25 }),
    boneBetween(V(0.0, 0.14), V(0.29, 0.27), 0.085, 0.10, 1.0)];
  for (const s of [1, -1]) cap.push(boneBetween(V(0.28, 0.27, 0.12 * s), V(0.32, 0.13, 0.15 * s), 0.035, 0.03, 1.0));   // rękawy
  const sockets = [-1, 1].map((s) => placed(new THREE.SphereGeometry(0.019, 8, 6), { x: 0.50, y: 0.37, z: 0.035 * s }));
  return { bone: merge(b), cap: merge(cap), dark: merge(sockets) };
}
/** Ręka dżokeja od barku (0,0): ramię, przedramię, dłoń z wodzami. */
function armGeo(s) {
  const S = V(0, 0, 0.12 * s), E = V(0.05, -0.17, 0.15 * s), W = V(0.26, -0.22, 0.09 * s);
  return merge([boneBetween(S, E, 0.018, 0.016, 1.3), boneBetween(E, W, 0.015, 0.013, 1.3),
    placed(new THREE.SphereGeometry(0.024, 8, 6), { x: W.x, y: W.y, z: W.z })]);
}

/**
 * Koń z dżokejem. opts: { look: { bone, cap, eyes } – kolory wariantu }.
 * update(ph, { L, amp }) ustawia pozę z fazy galopu. root – grupa do ustawienia na torze (koń patrzy w +x).
 */
export function createHorse(opts = {}) {
  const look = { bone: 0xf2e6c9, hoof: 0x2a221d, dark: 0x0b0605, eyes: 0xff5a1e, cap: 0xc8102e, ...(opts.look || {}) };
  const boneMat = new THREE.MeshStandardMaterial({ color: look.bone, roughness: 0.72, metalness: 0.02, emissive: 0x160904 });
  const hoofMat = new THREE.MeshStandardMaterial({ color: look.hoof, roughness: 0.5, metalness: 0.15 });
  const darkMat = new THREE.MeshBasicMaterial({ color: look.dark });
  const eyeMat = new THREE.MeshBasicMaterial({ color: look.eyes });
  const capMat = new THREE.MeshStandardMaterial({ color: look.cap, roughness: 0.45, metalness: 0.1 });
  const mats = [boneMat, hoofMat, darkMat, eyeMat, capMat];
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
  const legs = LEGS.map((leg) => {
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
  const NSP = 17, NNECK = 7, NTAIL = 10, NV = NSP + NNECK + NTAIL;
  const vg = new THREE.CylinderGeometry(0.034, 0.034, 0.05, 8);
  vg.rotateZ(Math.PI / 2);
  const vert = new THREE.InstancedMesh(vg, boneMat, NV);
  const pg = new THREE.BoxGeometry(0.022, 1, 0.016);
  pg.translate(0, 0.5, 0);
  const proc = new THREE.InstancedMesh(pg, boneMat, NSP + NNECK);   // wyrostki kolczyste
  geos.push(vg, pg);
  vert.frustumCulled = proc.frustumCulled = false;
  root.add(vert, proc);

  // czaszka
  const sk = skullGeo();
  const skull = new THREE.Group();
  skull.add(mesh(sk.bone, boneMat), mesh(sk.dark, darkMat), mesh(sk.eyes, eyeMat));
  root.add(skull);

  // dżokej
  const jg = jockeyGeo();
  const jockey = new THREE.Group();
  jockey.add(mesh(jg.bone, boneMat), mesh(jg.cap, capMat), mesh(jg.dark, darkMat));
  const arms = new THREE.Group();
  arms.position.set(0.28, 0.27, 0);
  arms.add(mesh(armGeo(1), boneMat), mesh(armGeo(-1), boneMat));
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

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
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
  function update(ph, o = {}) {
    const P = pose(ph, o);
    lastPose = P;
    const B = P.body, fa = halfAngle(true, B), ha = halfAngle(false, B);
    bodyG.position.set(0, B.y, 0);
    bodyG.rotation.z = B.pitch;
    foreG.rotation.z = -B.flex;
    hindG.rotation.z = B.flex;

    for (const L of legs) {
      const g = P.legs.find((x) => x.id === L.leg.id);
      const pts = [g.root, g.knee, g.mid, g.fet, g.hoof];
      for (let i = 0; i < 4; i++) aim(L.bones[i], pts[i], pts[i + 1], g.z);
      L.hoof.position.set(g.hoof.x, g.hoof.y, g.z);
      L.hoof.rotation.set(0, 0, g.hoofAng);
      if (L.leg.fore) scap[L.leg.z > 0 ? 0 : 1].rotation.z = g.scap;   // ten sam kąt, co w gait.js (układ przodu)
    }

    // kręgosłup: od nasady ogona przez krzyż, lędźwie, środek grzbietu do kłębu i nasady szyi
    const R = (fore, x, y) => toRoot(fore, B, { x, y });
    const mid = { x: -Math.sin(B.pitch) * 0.06, y: B.y + Math.cos(B.pitch) * 0.06 };
    const sp = chain([R(false, -0.84, 0.04), R(false, -0.56, 0.10), R(false, -0.28, 0.08), mid, R(true, 0.24, 0.11), R(true, 0.42, 0.17), R(true, 0.70, 0.08)], NSP);
    const gapX = (arr, i) => { const a = arr[Math.max(0, i - 1)], b = arr[Math.min(arr.length - 1, i + 1)]; return Math.hypot(b.x - a.x, b.y - a.y) / (i === 0 || i === arr.length - 1 ? 1 : 2) / 0.05 * 0.78; };
    sp.forEach((p, i) => {
      setInst(vert, i, p.x, p.y, p.ang, 1.05 - Math.abs(i / NSP - 0.5) * 0.3, 1.05 - Math.abs(i / NSP - 0.5) * 0.3, gapX(sp, i));
      const hgt = i > 11 && i < 16 ? 0.16 - (i - 12) * 0.01 : i < 3 ? 0.05 : 0.09;           // wysoki kłąb
      setInst(proc, i, p.x, p.y + 0.02, p.ang - (i > 11 ? 0.35 : 0.15), 1, hgt);
    });
    // szyja: od nasady do potylicy, lekko wygięta
    const na = fa + 0.62 + B.neck;
    const n0 = R(true, 0.70, 0.08), poll = { x: n0.x + Math.cos(na) * 0.9, y: n0.y + Math.sin(na) * 0.9 };
    const nc = { x: (n0.x + poll.x) / 2 - Math.sin(na) * 0.07, y: (n0.y + poll.y) / 2 + Math.cos(na) * 0.07 };
    const nk = chain([n0, nc, poll], NNECK);
    nk.forEach((p, i) => {
      setInst(vert, NSP + i, p.x, p.y, p.ang, 1.55 - i * 0.07, 1.55 - i * 0.07, gapX(nk, i));
      setInst(proc, NSP + i, p.x, p.y + 0.02, p.ang + 0.25, 1, 0.05);
    });
    // głowa wyciągnięta do przodu, pysk w dół
    skull.position.set(poll.x, poll.y, 0);
    skull.rotation.z = na - 1.18 - B.neck * 0.6;
    // ogon: rozwiany do tyłu, faluje z rytmem galopu
    const tb = R(false, -0.84, 0.04);
    let tx = tb.x, ty = tb.y, ta = Math.PI + ha - 0.32;
    for (let i = 0; i < NTAIL; i++) {
      ta += Math.sin(ph * Math.PI * 2 - i * 0.7) * 0.07 * (o.amp ?? 1) + 0.025;
      const l = 0.085 - i * 0.004;
      tx += Math.cos(ta) * l; ty += Math.sin(ta) * l;
      setInst(vert, NSP + NNECK + i, tx - Math.cos(ta) * l / 2, ty - Math.sin(ta) * l / 2, ta, 0.85 - i * 0.06, 0.85 - i * 0.06, (l / 0.05) * 0.8);
    }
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
      const m = V(0.40, -0.06, 0.045 * s).applyMatrix4(skull.matrixWorld).applyMatrix4(inv);
      arr.set([h.x, h.y, h.z, m.x, m.y, m.z], i * 6);
    });
    reinGeo.attributes.position.needsUpdate = true;
    shadow.position.x = 0.0;
    shadow.scale.setScalar(1 - (B.y - DIM.pivotY) * 2);
    return P;
  }
  update(0);
  return {
    root, update, mats,
    get pose() { return lastPose; },
    dispose() { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); shadowTex.dispose(); vert.dispose(); proc.dispose(); },
  };
}
