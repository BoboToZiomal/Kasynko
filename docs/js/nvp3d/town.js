/* Drezdenko kontra Chybice – tło: małe miasteczko nocą.
   Chodnik z płytami, krawężnik, ulica, przystanek PKS z ławką i rozkładem jazdy, market z neonem „MARKET”,
   kiosk, ławka, latarnie ze stożkami światła i mgłą, bloki z wielkiej płyty, wieża kościoła, drzewa, księżyc, gwiazdy.
   Jednostka: wysokość postaci = 1. Wszystko statyczne (bez migania). Geometrie łączone wg materiału – mało wywołań rysowania. */
import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/addons/BufferGeometryUtils.js';
import * as TX from './textures.js';

const lambert = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
const basic = (o) => new THREE.MeshBasicMaterial(o);
const additive = (map, color, opacity) => basic({ map, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });

/** Zbiera siatki (z ich bieżącymi przekształceniami) i łączy w jedną siatkę na materiał. */
function merged(parts, { cast = false, receive = false } = {}) {
  const byMat = new Map();
  for (const m of parts) {
    m.updateMatrix();
    const g = m.geometry.clone().applyMatrix4(m.matrix);
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!byMat.has(m.material)) byMat.set(m.material, []);
    byMat.get(m.material).push(g);
  }
  const grp = new THREE.Group();
  for (const [mat, gs] of byMat) {
    const mesh = new THREE.Mesh(mergeGeometries(gs, false), mat);
    mesh.castShadow = cast; mesh.receiveShadow = receive;
    grp.add(mesh);
  }
  return grp;
}
const box = (w, h, d, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.y = ry; return m; };
const plane = (w, h, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.y = ry; return m; };
/** Box z UV skalowanym do rozmiaru (powtarzalna tekstura elewacji: kafel = tile × tile). */
function facadeBox(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  // kolejność ścian BoxGeometry: +x, -x, +y, -y, +z, -z (po 4 wierzchołki)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
  }
  return g;
}

export function buildTown({ lights = 2 } = {}) {
  const root = new THREE.Group();
  const T = { root, lamps: [], parts: {} };
  const R = TX.rng(42);
  const glowT = TX.glow(), coneT = TX.cone(), fogT = TX.fogBand();
  const M = {
    metal: lambert('#2a2d34'), metalLight: lambert('#5a606c'), wood: lambert('#8a5a2a'), woodDark: lambert('#5e3b1a'),
    curb: lambert('#8a8a90'), dash: lambert('#c9c6b2'), roof: lambert('#1b1c22'), crate: lambert('#7a5530'),
    tree: lambert('#0e1712'), treeDark: lambert('#0a110d'), church: lambert('#8a8278'), copper: lambert('#2f5a4a'),
  };

  // ── ziemia: chodnik (tu stoją zawodnicy), krawężnik, ulica, chodnik naprzeciwko ──
  const pav = TX.paving(); pav.repeat.set(80 / 0.9, 8 / 0.9);
  const side = new THREE.Mesh(new THREE.PlaneGeometry(80, 8), lambert('#ffffff', { map: pav }));
  side.rotation.x = -Math.PI / 2; side.position.set(0, 0, 2.9); side.receiveShadow = true;
  const asp = TX.asphalt(); asp.repeat.set(80 / 2, 4.2 / 2);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(80, 4.2), lambert('#ffffff', { map: asp }));
  road.rotation.x = -Math.PI / 2; road.position.set(0, -0.06, -3.2);
  const pav2 = pav.clone(); pav2.repeat.set(80 / 0.9, 1.4 / 0.9); pav2.needsUpdate = true;
  const side2 = new THREE.Mesh(new THREE.PlaneGeometry(80, 1.4), lambert('#ffffff', { map: pav2 }));
  side2.rotation.x = -Math.PI / 2; side2.position.set(0, 0, -6);
  const far = new THREE.Mesh(new THREE.PlaneGeometry(200, 70), lambert('#121218'));
  far.rotation.x = -Math.PI / 2; far.position.set(0, -0.01, -41.5);
  root.add(side, road, side2, far);
  const curbs = [box(80, 0.07, 0.14, M.curb, 0, -0.025, -1.1), box(80, 0.07, 0.14, M.curb, 0, -0.025, -5.3)];
  for (let x = -40; x < 40; x += 1.6) { const d = plane(0.7, 0.07, M.dash, x, -0.055, -3.2); d.rotation.x = -Math.PI / 2; curbs.push(d); }
  root.add(merged(curbs));

  // ── lampa uliczna: słup, ramię, klosz, halo, stożek światła, plama światła na chodniku ──
  function lamp(flip) {
    const g = new THREE.Group();
    const s = flip ? -1 : 1;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 2.4, 10), M.metal); pole.position.y = 1.2;
    const arm = box(0.46, 0.035, 0.035, M.metal, s * 0.21, 2.37, 0);
    const head = box(0.3, 0.07, 0.16, M.metal, s * 0.42, 2.35, 0);
    const bulb = plane(0.24, 0.1, basic({ color: '#ffe2b0', toneMapped: false }), s * 0.42, 2.31, 0); bulb.rotation.x = Math.PI / 2;
    g.add(merged([pole, arm, head]), bulb);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: '#ffbe73', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    halo.position.set(s * 0.42, 2.28, 0.05); halo.scale.set(0.95, 0.95, 1);
    // stożek: płaski trapez zwrócony do kamery (z przodu wygląda jak snop światła)
    const cg = new THREE.PlaneGeometry(1, 2.25, 1, 1), p = cg.attributes.position;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (p.getY(i) > 0 ? 0.22 : 1.5));
    const coneM = new THREE.Mesh(cg, additive(coneT, '#ffcf8a', 0.2)); coneM.position.set(s * 0.42, 1.18, 0.02);
    const pool = plane(1.9, 1.25, additive(glowT, '#ffb060', 0.42), s * 0.42, 0.006, 0.05); pool.rotation.x = -Math.PI / 2;
    g.add(halo, coneM, pool);
    const light = new THREE.PointLight('#ffbe73', 5.5, 5.5, 1.6); light.position.set(s * 0.42, 2.15, 0.15);
    g.add(light);
    g.userData.light = light;
    return g;
  }
  T.lampL = lamp(false); T.lampR = lamp(true);
  root.add(T.lampL, T.lampR);

  // ── przystanek PKS: wiata, ławka, rozkład jazdy, znak ──
  {
    const g = new THREE.Group();
    const glass = basic({ color: '#9fc0e0', transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false });
    const parts = [];
    for (const [x, z] of [[-0.98, 0], [0.98, 0], [-0.98, -0.58], [0.98, -0.58]]) parts.push(box(0.05, 1.5, 0.05, M.metal, x, 0.75, z));
    parts.push(box(2.2, 0.07, 0.8, M.roof, 0, 1.53, -0.27), box(2.2, 0.03, 0.03, M.metal, 0, 0.32, -0.58), box(2.2, 0.03, 0.03, M.metal, 0, 1.42, -0.58));
    // ławka w wiacie
    parts.push(box(1.3, 0.035, 0.11, M.wood, 0, 0.42, -0.38), box(1.3, 0.035, 0.11, M.wood, 0, 0.42, -0.25),
      box(1.3, 0.1, 0.03, M.wood, 0, 0.62, -0.5), box(0.04, 0.42, 0.04, M.metal, -0.55, 0.21, -0.3), box(0.04, 0.42, 0.04, M.metal, 0.55, 0.21, -0.3));
    // słupek ze znakiem
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.95, 8), M.metalLight); pole.position.set(1.3, 0.975, 0.08);
    parts.push(pole);
    g.add(merged(parts, { cast: true }));
    g.add(plane(1.92, 1.08, glass, 0, 0.87, -0.585), plane(0.56, 1.08, glass, -0.98, 0.87, -0.29, Math.PI / 2));
    g.add(plane(0.24, 0.36, lambert('#ffffff', { map: TX.timetable() }), 0.72, 0.98, -0.565));
    const fascia = plane(2.2, 0.2, lambert('#ffffff', { map: TX.plate('PRZYSTANEK PKS', { fg: '#ffd23d', bg: '#163a8a', w: 1024, h: 96, size: 72 }) }), 0, 1.43, 0.135);
    g.add(box(2.2, 0.22, 0.04, M.roof, 0, 1.43, 0.11), fascia);
    g.add(plane(0.34, 0.34, lambert('#ffffff', { map: TX.busStopSign() }), 1.3, 1.76, 0.105));
    g.add(plane(0.34, 0.12, lambert('#ffffff', { map: TX.plate('PKS', { fg: '#111', bg: '#ffd23d', w: 256, h: 90, size: 70 }) }), 1.3, 1.52, 0.105));
    T.shelter = g; root.add(g);
  }

  // ── ławka parkowa ──
  {
    const parts = [box(1.15, 0.04, 0.12, M.wood, 0, 0.4, 0.06), box(1.15, 0.04, 0.12, M.wood, 0, 0.4, -0.08), box(1.15, 0.11, 0.035, M.wood, 0, 0.58, -0.16), box(1.15, 0.11, 0.035, M.wood, 0, 0.73, -0.17)];
    for (const x of [-0.48, 0.48]) parts.push(box(0.05, 0.4, 0.05, M.metal, x, 0.2, 0.04), box(0.05, 0.75, 0.05, M.metal, x, 0.37, -0.15));
    T.bench = merged(parts, { cast: true }); root.add(T.bench);
  }

  // ── market z neonem + sąsiednie budynki ──
  {
    const g = new THREE.Group();
    const wall = lambert('#bdb5a2');
    const parts = [box(3.8, 1.95, 2.2, wall, 0, 0.975, -1.1), box(3.95, 0.12, 2.35, M.roof, 0, 2.0, -1.1), box(3.2, 0.46, 0.08, lambert('#1a1018'), 0, 1.6, 0.04)];
    parts.push(box(0.36, 0.3, 0.3, M.crate, -1.62, 0.15, 0.25), box(0.36, 0.3, 0.3, M.crate, -1.6, 0.45, 0.24), box(0.36, 0.3, 0.3, M.crate, 1.66, 0.15, 0.3));
    g.add(merged(parts));
    const win = basic({ map: TX.shopWindow(), color: '#e8e0d0', toneMapped: false });
    g.add(plane(2.3, 0.95, win, -0.4, 0.78, 0.006));
    g.add(plane(0.62, 1.18, basic({ color: '#f6dfae', toneMapped: false }), 1.2, 0.6, 0.006));
    g.add(box(0.66, 0.04, 0.03, M.metal, 1.2, 1.2, 0.02));
    const neon = plane(3.1, 0.78, basic({ map: TX.neon('MARKET', '#ff2f8f'), transparent: true, depthWrite: false, toneMapped: false }), 0, 1.6, 0.09);
    const neonGlow = plane(4.6, 1.9, additive(glowT, '#ff3b9a', 0.32), 0, 1.6, 0.08);
    g.add(neonGlow, neon);
    const nl = new THREE.PointLight('#ff4fa0', 4, 6, 1.5); nl.position.set(0, 1.5, 1.0); g.add(nl);
    T.neonLight = nl;
    // sąsiedzi: niższy dom i blok
    const fac = TX.facade(9, { wall: '#4a4850', lit: 0.3 }), fac2 = TX.facade(21, { wall: '#585044', lit: 0.2 });
    const n1 = new THREE.Mesh(facadeBox(3.6, 3.3, 2.4, 1.6), lambert('#ffffff', { map: fac })); n1.position.set(-3.9, 1.65, -1.5);
    const n2 = new THREE.Mesh(facadeBox(3.2, 2.5, 2.4, 1.6), lambert('#ffffff', { map: fac2 })); n2.position.set(3.75, 1.25, -1.4);
    g.add(n1, n2, merged([box(3.7, 0.1, 2.5, M.roof, -3.9, 3.34, -1.5), box(3.3, 0.1, 2.5, M.roof, 3.75, 2.54, -1.4)]));
    T.market = g; root.add(g);
  }

  // ── kiosk ──
  {
    const g = new THREE.Group();
    g.add(merged([box(1.1, 1.05, 0.9, lambert('#d8d0bc'), 0, 0.525, -0.45), box(1.25, 0.1, 1.05, lambert('#1f4fa8'), 0, 1.1, -0.45)]));
    g.add(plane(0.8, 0.45, basic({ map: TX.shopWindow(), color: '#d8ccb8', toneMapped: false }), 0, 0.68, 0.006));
    g.add(plane(0.9, 0.2, lambert('#ffffff', { map: TX.plate('KIOSK', { fg: '#fff', bg: '#1f4fa8', w: 512, h: 112, size: 84 }) }), 0, 0.98, 0.01));
    T.kiosk = g; root.add(g);
  }

  // ── tło: bloki z wielkiej płyty, wieża kościoła, drzewa ──
  {
    const fac = TX.facade(3), mat = lambert('#ffffff', { map: fac });
    const blocks = [], roofs = [];
    for (let x = -24; x < 24;) {
      const w = 2.6 + R() * 2.4, h = 3 + R() * 2.6, z = -13 - R() * 3;
      const b = new THREE.Mesh(facadeBox(w, h, 2.2, 2.4), mat); b.position.set(x + w / 2, h / 2, z); blocks.push(b);
      roofs.push(box(w + 0.1, 0.1, 2.3, M.roof, x + w / 2, h + 0.05, z));
      x += w + 0.4 + R() * 1.6;
    }
    root.add(merged(blocks), merged(roofs));
    const tower = [box(1.3, 5.2, 1.3, M.church, -7.5, 2.6, -18)];
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.0, 2.2, 4), M.copper); spire.position.set(-7.5, 6.3, -18); spire.rotation.y = Math.PI / 4;
    tower.push(spire, box(0.06, 0.6, 0.06, M.metal, -7.5, 7.65, -18), box(0.32, 0.06, 0.06, M.metal, -7.5, 7.7, -18));
    root.add(merged(tower));
    const trees = [], ico = new THREE.IcosahedronGeometry(1, 1);
    for (let x = -22; x < 22; x += 1.1 + R() * 1.6) {
      const s = 0.7 + R() * 0.7, z = -9 - R() * 1.5;
      const t = new THREE.Mesh(ico, R() < 0.5 ? M.tree : M.treeDark); t.position.set(x, 0.9 + s * 0.8, z); t.scale.set(s, s * 1.25, s); trees.push(t);
      const tr = box(0.1, 1.0, 0.1, M.treeDark, x, 0.5, z); trees.push(tr);
    }
    root.add(merged(trees));
  }

  // ── niebo: księżyc i gwiazdy (nieruchome), mgła przy ziemi ──
  {
    const moon = new THREE.Mesh(new THREE.CircleGeometry(1.1, 32), basic({ color: '#f3ead0', fog: false, toneMapped: false }));
    moon.position.set(9, 10, -38);
    const mg = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: '#9fb0ff', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    mg.position.copy(moon.position); mg.scale.set(7, 7, 1);
    const n = 280, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (R() - 0.5) * 90; pos[i * 3 + 1] = 5 + R() * 22; pos[i * 3 + 2] = -39.5; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#cdd6ff', size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 }));
    T.moon = moon; root.add(moon, mg, stars);
    for (const [z, y, o, w] of [[-2.0, 0.35, 0.1, 40], [-6.8, 0.5, 0.16, 50], [-11, 0.8, 0.22, 60]]) {
      const f = plane(w, 1.6 + (y * 2), basic({ map: fogT, color: '#8890c4', transparent: true, opacity: o, depthWrite: false, fog: false }), 0, y, z);
      root.add(f);
    }
  }

  /**
   * Ustawia rekwizyty względem zawodników. scr(x, z) – położenie x na głębokości z, które na ekranie wypada
   * tam, gdzie punkt (x, 0) na głębokości 0. L/R – x Menelacha i Binka, center – czy środek sceny jest widoczny
   * (telefon: plansza jest pod sceną; komputer: środek zasłania plansza).
   */
  T.layout = ({ L, R: Rx, scr, center }) => {
    T.shelter.position.set(scr(L - 0.1, -0.95), 0, -0.95);
    T.lampL.position.set(scr(L - 0.72, -1.35), 0, -1.35);
    T.lampR.position.set(scr(Rx + 0.72, -1.35), 0, -1.35);
    T.bench.position.set(scr(Rx + 0.35, -0.7), 0, -0.7);
    if (center) {
      T.market.position.set(scr((L + Rx) / 2, -6.2), 0, -6.2);
      T.kiosk.position.set(scr(L - 1.6, -5.9), 0, -5.9);
    } else {
      T.market.position.set(scr(Rx, -6.2), 0, -6.2);
      T.kiosk.position.set(scr(L, -5.9), 0, -5.9);
    }
  };
  T.lights = [T.lampL.userData.light, T.lampR.userData.light, T.neonLight];
  return T;
}
