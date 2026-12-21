/* Piekielny Wyścig – tor: popękana ziemia, rzeka lawy, trybuny z demonami (instancje), kościane bramki startowe, meta,
   koksowniki, podium, niebo z krwawym księżycem. Wszystko statyczne poza: drzwiami bramek, lawą, płomieniami i tłumem
   (podskoki demonów liczone w shaderze – zero pracy CPU na klatkę). Prosta: start x = 0, meta x = D, konie biegną w +x. */
import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/addons/BufferGeometryUtils.js';
import { RACE, laneZ } from './sim.js';

const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
export const PODIUM = { x: RACE.D + 42, z: 0 };
export const STEP_H = [1.0, 0.7, 0.45];                         // wysokości stopni: 1., 2., 3. miejsce
export const STEP_X = [0, -2.3, 2.3];                          // ustawienie stopni wzdłuż x
const HALF = 5.6;                                              // pół szerokości toru (barierki)

const merge = (list) => {
  const out = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);
  list.forEach((g) => g.dispose());
  return out;
};
const placed = (g, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) => {
  g.scale(sx, sy, sz); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); g.translate(x, y, z); return g;
};
/** Kość między punktami (trzon + zgrubienia na końcach). */
function bone(a, b, r, knob = 1.6) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const g = new THREE.LatheGeometry([[0.001, 0], [r * knob, len * 0.03], [r * 1.1, len * 0.1], [r * 0.8, len * 0.5], [r * 1.1, len * 0.9], [r * knob, len * 0.97], [0.001, len]]
    .map(([x, y]) => new THREE.Vector2(x, y)), 7);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}
/** Mała czaszka (dekoracja słupków i bramek). */
function skull(x, y, z, s = 1, ry = 0) {
  return [placed(new THREE.SphereGeometry(0.16 * s, 9, 7), { x, y, z, sy: 0.9 }),
    placed(new THREE.BoxGeometry(0.18 * s, 0.1 * s, 0.2 * s), { x: x + Math.cos(ry) * 0.08 * s, y: y - 0.12 * s, z: z - Math.sin(ry) * 0.08 * s, ry })];
}

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  t.anisotropy = 4;
  return t;
}
/** Deterministyczny los dla dekoracji (ten sam tor u wszystkich). */
function rand(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

function crackDraw(x, w, h, r, glow = 1) {
  x.fillStyle = '#1b1210'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${40 + r() * 30},${25 + r() * 15},20,${r() * 0.35})`; x.fillRect(r() * w, r() * h, 3 + r() * 10, 2 + r() * 6); }
  const crack = (px, py, a, n, lw) => {
    x.beginPath(); x.moveTo(px, py);
    for (let i = 0; i < n; i++) { a += (r() - 0.5) * 0.9; px += Math.cos(a) * 14; py += Math.sin(a) * 14; x.lineTo(px, py); if (r() < 0.12 && lw > 1) crack(px, py, a + (r() - 0.5) * 2, n / 2, lw * 0.6); }
    x.lineWidth = lw + 3; x.strokeStyle = `rgba(255,90,20,${0.25 * glow})`; x.stroke();
    x.lineWidth = lw; x.strokeStyle = glow < 1 ? '#a8481c' : '#ff7a2a'; x.stroke();
  };
  for (let i = 0; i < 9; i++) crack(r() * w, r() * h, r() * 6.28, 18, 2.2);
}

/** Płomień (sprite) – języki ognia. */
function flameTexture() {
  return canvasTex(64, 128, (x) => {
    const g = x.createRadialGradient(32, 100, 2, 32, 80, 60);
    g.addColorStop(0, 'rgba(255,245,200,1)'); g.addColorStop(0.25, 'rgba(255,170,50,0.9)'); g.addColorStop(0.6, 'rgba(220,50,10,0.45)'); g.addColorStop(1, 'rgba(120,10,0,0)');
    x.fillStyle = g;
    x.beginPath(); x.moveTo(8, 120); x.quadraticCurveTo(0, 60, 26, 8); x.quadraticCurveTo(34, 40, 40, 24); x.quadraticCurveTo(64, 70, 56, 120); x.closePath(); x.fill();
  });
}

/**
 * Buduje tor. opts.low – mniej demonów i dekoracji (tryb niskiej jakości).
 * Zwraca { group, update(t, { gate, hype }), dispose }.
 */
export function createTrack(opts = {}) {
  const low = !!opts.low;
  const group = new THREE.Group();
  const disposables = [];
  const keep = (o) => { disposables.push(o); return o; };
  const R = rand(911);

  // ── niebo: kopuła z gradientem i krwawy księżyc
  const skyTex = keep(canvasTex(8, 256, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#020102'); g.addColorStop(0.35, '#12040a'); g.addColorStop(0.47, '#4a0e08'); g.addColorStop(0.5, '#8a2a0c'); g.addColorStop(0.53, '#2a0806'); g.addColorStop(1, '#0a0303');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  }));
  const sky = new THREE.Mesh(keep(new THREE.SphereGeometry(400, 24, 16)), keep(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false })));
  sky.position.x = RACE.D / 2; sky.renderOrder = -10;
  group.add(sky);
  const moonTex = keep(canvasTex(128, 128, (x) => {
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,190,150,1)'); g.addColorStop(0.42, 'rgba(230,90,50,1)'); g.addColorStop(0.5, 'rgba(200,40,20,0.5)'); g.addColorStop(1, 'rgba(120,10,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  }));
  const moon = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: moonTex, fog: false, depthWrite: false, blending: THREE.AdditiveBlending })));
  moon.position.set(RACE.D * 0.65, 85, -300); moon.scale.set(70, 70, 1);
  group.add(moon);
  // wulkany na horyzoncie
  const mt = [];
  for (let i = 0; i < 16; i++) {
    const h = 25 + R() * 45, r = h * (0.9 + R() * 0.8);
    mt.push(placed(new THREE.ConeGeometry(r, h, 7), { x: -120 + i * 26 + R() * 14, y: h / 2 - 2, z: -130 - R() * 60 }));
  }
  group.add(new THREE.Mesh(keep(merge(mt)), keep(new THREE.MeshBasicMaterial({ color: 0x1c0807 }))));

  // ── ziemia i nawierzchnia toru
  const groundTex = keep(canvasTex(512, 512, (x, w, h) => crackDraw(x, w, h, rand(5)), [40, 14]));
  // ziemia po obu stronach rzeki lawy (rzeka między z = −7,5 a −12,9 zostaje odkryta)
  const groundMat = keep(new THREE.MeshStandardMaterial({ map: groundTex, emissiveMap: groundTex, emissive: 0x8a3a18, emissiveIntensity: 0.5, roughness: 0.95 }));
  for (const [z0, z1] of [[-7.5, 110], [-60, -12.9]]) {
    const gm = new THREE.Mesh(keep(new THREE.PlaneGeometry(420, z1 - z0)), groundMat);
    gm.rotation.x = -Math.PI / 2; gm.position.set(RACE.D / 2, -0.01, (z0 + z1) / 2);
    group.add(gm);
  }
  const dirtTex = keep(canvasTex(512, 256, (x, w, h) => {
    const r = rand(77);
    x.fillStyle = '#2a1c16'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const c = 30 + r() * 40; x.fillStyle = `rgba(${c + 10},${c * 0.6},${c * 0.45},${0.25 + r() * 0.4})`; x.fillRect(r() * w, r() * h, 1 + r() * 4, 1 + r() * 3); }
    for (let i = 0; i < 140; i++) { x.fillStyle = 'rgba(10,6,5,0.45)'; x.beginPath(); x.ellipse(r() * w, r() * h, 5, 3.5, 0, 0, 7); x.fill(); }   // ślady kopyt
  }, [22, 2]));
  const dirt = new THREE.Mesh(keep(new THREE.PlaneGeometry(190, HALF * 2)), keep(new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 1 })));
  dirt.rotation.x = -Math.PI / 2; dirt.position.set(RACE.D / 2 + 20, 0.0, 0);
  group.add(dirt);

  // ── rzeka lawy za torem (po stronie trybun)
  const lavaTex = keep(canvasTex(256, 128, (x, w, h) => {
    const r = rand(13);
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#ff6a10'); g.addColorStop(0.5, '#ffb030'); g.addColorStop(1, '#ff5a0a');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {                               // skorupa zastygłej lawy
      x.fillStyle = `rgba(${60 + r() * 40},${12 + r() * 10},4,${0.55 + r() * 0.35})`;
      x.beginPath(); x.ellipse(r() * w, r() * h, 6 + r() * 22, 3 + r() * 8, r() * 3, 0, 7); x.fill();
    }
    for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(255,240,170,0.7)'; x.fillRect(r() * w, r() * h, 2 + r() * 6, 1 + r() * 2); }
  }, [36, 1.5]));
  lavaTex.wrapS = lavaTex.wrapT = THREE.RepeatWrapping;
  const lava = new THREE.Mesh(keep(new THREE.PlaneGeometry(420, 5.4)), keep(new THREE.MeshBasicMaterial({ map: lavaTex, color: 0xffb080 })));
  lava.rotation.x = -Math.PI / 2; lava.position.set(RACE.D / 2, -0.12, -10.2);
  group.add(lava);
  const banks = [];
  for (const z of [-7.4, -13.0]) for (let x = -150; x < 260; x += 2.2) banks.push(placed(new THREE.DodecahedronGeometry(0.7 + R() * 0.5, 0), { x: x + R(), y: -0.05, z: z + (R() - 0.5) * 0.6, sy: 0.55, ry: R() * 3 }));
  group.add(new THREE.Mesh(keep(merge(banks)), keep(new THREE.MeshStandardMaterial({ color: 0x1e1410, roughness: 1, emissive: 0x2a0802 }))));

  // ── barierki z kości: słupki co 3 m, poręcz; czaszki co 10 m (znaczniki odległości)
  const boneMat = keep(new THREE.MeshStandardMaterial({ color: 0xe2d4b4, roughness: 0.75, emissive: 0x120804 }));
  const rail = [];
  for (const z of [HALF, -HALF]) {
    for (let x = -12; x <= RACE.D + 34; x += 3) rail.push(bone(V(x, 0, z), V(x, 1.05, z), 0.05));
    rail.push(placed(new THREE.CylinderGeometry(0.045, 0.045, RACE.D + 46, 6), { rz: Math.PI / 2, x: RACE.D / 2 + 11, y: 1.02, z }));
    for (let x = 10; x < RACE.D; x += 10) rail.push(...skull(x, 1.22, z, 1, z > 0 ? -Math.PI / 2 : Math.PI / 2));
  }
  group.add(new THREE.Mesh(keep(merge(rail)), boneMat));

  // ── bramki startowe z kości: przegrody między torami, belki, czaszki; drzwi otwierają się na starcie
  const gate = [];
  const GX = 0.3, GB = -2.8;                                    // przód i tył boksów (chrapy koni na x = 0, tuż za drzwiami)
  for (let i = 0; i <= 6; i++) {
    const z = (3 - i) * RACE.LANE;
    gate.push(bone(V(GX, 0, z), V(GX, 2.3, z), 0.07), bone(V(GB, 0, z), V(GB, 2.3, z), 0.07));
    gate.push(bone(V(GB, 1.2, z), V(GX, 1.2, z), 0.05), bone(V(GB, 2.25, z), V(GX, 2.25, z), 0.05));
    gate.push(...skull(GX + 0.05, 2.48, z, 1.1, 0));
  }
  for (const x of [GX, GB]) gate.push(placed(new THREE.CylinderGeometry(0.08, 0.08, 9.6, 7), { rx: Math.PI / 2, x, y: 2.32 }));
  for (const s of [1, -1]) {                                    // wielkie piszczele po bokach z rogatą czaszką
    gate.push(bone(V(GX - 1.4, 0, 5.3 * s), V(GX - 1.4, 3.6, 5.3 * s), 0.17, 1.8));
    gate.push(...skull(GX - 1.3, 3.95, 5.3 * s, 2.2, 0));
    gate.push(placed(new THREE.ConeGeometry(0.09, 0.6, 6), { x: GX - 1.4, y: 4.35, z: 5.3 * s + 0.25, rx: 0.6 }), placed(new THREE.ConeGeometry(0.09, 0.6, 6), { x: GX - 1.4, y: 4.35, z: 5.3 * s - 0.25, rx: -0.6 }));
  }
  group.add(new THREE.Mesh(keep(merge(gate)), boneMat));
  // drzwi: po dwa skrzydła na tor, zawiasy przy przegrodach; obracają się do przodu
  const doorGeo = keep((() => {
    const w = RACE.LANE / 2 - 0.08, p = [];
    for (let k = 0; k < 3; k++) p.push(bone(V(0, 0.25, (k + 0.5) * (w / 3)), V(0, 1.6, (k + 0.5) * (w / 3)), 0.035, 1.3));
    p.push(bone(V(0, 0.5, 0), V(0, 0.5, w), 0.03, 1.2), bone(V(0, 1.4, 0), V(0, 1.4, w), 0.03, 1.2));
    return merge(p);
  })());
  const doors = [];
  for (let h = 1; h <= 6; h++) {
    const zc = laneZ(h);
    for (const s of [1, -1]) {
      const d = new THREE.Mesh(doorGeo, boneMat);
      d.position.set(GX + 0.02, 0, zc + s * (RACE.LANE / 2 - 0.04));
      d.rotation.y = s > 0 ? Math.PI : 0;                       // skrzydło sięga do środka toru
      d.userData.s = s;
      group.add(d); doors.push(d);
    }
  }

  // ── meta: świecąca linia, dwa słupy z belką i wisząca czaszka
  const fin = [];
  for (const s of [1, -1]) fin.push(bone(V(RACE.D, 0, 7.4 * s), V(RACE.D, 4.6, 7.4 * s), 0.16, 1.7), ...skull(RACE.D, 4.95, 7.4 * s, 1.8, 0));
  fin.push(placed(new THREE.CylinderGeometry(0.1, 0.1, 15, 8), { rx: Math.PI / 2, x: RACE.D, y: 4.45 }));
  fin.push(...skull(RACE.D, 3.6, 0, 2.6, 0), bone(V(RACE.D, 3.95, 0), V(RACE.D, 4.4, 0), 0.03));
  group.add(new THREE.Mesh(keep(merge(fin)), boneMat));
  const lineMat = keep(new THREE.MeshBasicMaterial({ color: 0xffc070 }));
  const line = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.22, HALF * 2)), lineMat);
  line.rotation.x = -Math.PI / 2; line.position.set(RACE.D, 0.012, 0);
  group.add(line);
  const lineGlow = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.2, HALF * 2)), keep(new THREE.MeshBasicMaterial({ color: 0xff4a10, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })));
  lineGlow.rotation.x = -Math.PI / 2; lineGlow.position.set(RACE.D, 0.014, 0);
  group.add(lineGlow);

  // ── koksowniki z ogniem (po stronie kamery i przy mecie)
  const flameTex = keep(flameTexture());
  const flameMat = keep(new THREE.SpriteMaterial({ map: flameTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  const braz = [], flames = [];
  const brazPos = [[-4, 8.6], [RACE.D - 4, 8.6], [RACE.D + 4, 8.6], [RACE.D - 3, -6.6], [RACE.D + 3, -6.6]];
  for (let x = 20; x < RACE.D - 5; x += 20) brazPos.push([x, 8.6]);
  for (const [x, z] of brazPos) {
    braz.push(placed(new THREE.CylinderGeometry(0.42, 0.22, 0.3, 10), { x, y: 1.35, z }));
    for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; braz.push(bone(V(x + Math.cos(a) * 0.4, 0, z + Math.sin(a) * 0.4), V(x, 1.25, z), 0.035)); }
    for (let k = 0; k < 2; k++) {
      const f = new THREE.Sprite(flameMat);
      f.position.set(x + (k - 0.5) * 0.15, 1.95, z); f.userData.ph = R() * 10; f.userData.base = 1.3 - k * 0.3;
      group.add(f); flames.push(f);
    }
  }
  group.add(new THREE.Mesh(keep(merge(braz)), keep(new THREE.MeshStandardMaterial({ color: 0x2a2220, roughness: 0.5, metalness: 0.6 }))));

  // ── trybuny: kamienne stopnie za rzeką lawy, na nich demony (instancje) z oczami świecącymi w mroku
  const TIERS = 5, TZ = -14.6;
  const st = [];
  for (let i = 0; i < TIERS; i++) st.push(placed(new THREE.BoxGeometry(150, 1, 2.0), { x: RACE.D / 2 + 10, y: (i + 1) * 0.5 + i * 0.5, z: TZ - i * 2, sy: i + 1 }));
  for (let x = -10; x <= RACE.D + 30; x += 14) st.push(bone(V(x, 0, TZ + 1.05), V(x, 6.2, TZ + 1.05), 0.16, 1.7), ...skull(x, 6.55, TZ + 1.05, 1.6, Math.PI / 2));
  st.push(placed(new THREE.BoxGeometry(150, 9, 0.6), { x: RACE.D / 2 + 10, y: 4.5, z: TZ - TIERS * 2 + 0.6 }));
  group.add(new THREE.Mesh(keep(merge(st)), keep(new THREE.MeshStandardMaterial({ color: 0x2a1c18, roughness: 0.95, emissive: 0x0e0403 }))));

  const demonGeo = keep(merge([
    placed(new THREE.CylinderGeometry(0.17, 0.27, 0.62, 6), { y: 0.31 }),
    placed(new THREE.SphereGeometry(0.17, 7, 5), { y: 0.76 }),
    placed(new THREE.ConeGeometry(0.045, 0.2, 4), { y: 0.94, x: 0.09, rz: -0.5 }), placed(new THREE.ConeGeometry(0.045, 0.2, 4), { y: 0.94, x: -0.09, rz: 0.5 }),   // rogi
    placed(new THREE.CylinderGeometry(0.04, 0.035, 0.46, 4), { y: 0.72, x: 0.24, rz: -0.5 }), placed(new THREE.CylinderGeometry(0.04, 0.035, 0.46, 4), { y: 0.72, x: -0.24, rz: 0.5 }),   // ręce w górze
  ]));
  const eyeG = keep(merge([-1, 1].map((s) => placed(new THREE.SphereGeometry(0.026, 4, 3), { x: 0.06 * s, y: 0.8, z: 0.15 }))));
  const crowdU = { uTime: { value: 0 }, uHype: { value: 0 } };
  const bob = (m) => {
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, crowdU);
      sh.vertexShader = 'uniform float uTime;\nuniform float uHype;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec4 ip = instanceMatrix[3];
          float ph = ip.x * 1.73 + ip.z * 3.11;
          transformed.y += (0.04 + 0.24 * uHype) * max(0.0, sin(uTime * (3.5 + mod(ph, 3.0)) + ph));
        #endif`);
    };
    return m;
  };
  const demonMat = keep(bob(new THREE.MeshLambertMaterial({ color: 0xffffff })));
  const eyeMat = keep(bob(new THREE.MeshBasicMaterial({ color: 0xffb030 })));
  const spots = [];
  const stepX = low ? 1.7 : 0.9;
  for (let i = 0; i < TIERS; i++) for (let x = -12; x <= RACE.D + 32; x += stepX * (0.85 + R() * 0.3)) spots.push({ x, y: (i + 1) * 1.0, z: TZ - i * 2 + (R() - 0.5) * 0.5, s: 0.85 + R() * 0.45 });
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }   // przerzedzanie tłumu (count) zabiera widzów równo z całych trybun
  const demons = new THREE.InstancedMesh(demonGeo, demonMat, spots.length);
  const eyes = new THREE.InstancedMesh(eyeG, eyeMat, spots.length);
  const cols = [0x6a1410, 0x8a2010, 0x3e0c18, 0x5a2a12, 0x2a1c22, 0x9a3a14].map((c) => new THREE.Color(c));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  spots.forEach((p, i) => {
    q.setFromAxisAngle(V(0, 1, 0), (R() - 0.5) * 0.6);                  // twarzą do toru (+z)
    m4.compose(V(p.x, p.y, p.z), q, V(p.s, p.s, p.s));
    demons.setMatrixAt(i, m4); eyes.setMatrixAt(i, m4);
    demons.setColorAt(i, cols[Math.floor(R() * cols.length)]);
  });
  demons.frustumCulled = eyes.frustumCulled = false;
  group.add(demons, eyes);

  // ── podium za metą: trzy obsydianowe stopnie z żarzącymi się krawędziami i numerami
  const podMat = keep(new THREE.MeshStandardMaterial({ color: 0x141012, roughness: 0.3, metalness: 0.4, emissive: 0x200604 }));
  const pod = [];
  for (let k = 0; k < 3; k++) pod.push(placed(new THREE.BoxGeometry(2.0, STEP_H[k], 3.2), { x: PODIUM.x + STEP_X[k], y: STEP_H[k] / 2, z: PODIUM.z }));
  group.add(new THREE.Mesh(keep(merge(pod)), podMat));
  const edge = [];
  for (let k = 0; k < 3; k++) edge.push(placed(new THREE.BoxGeometry(2.04, 0.05, 3.24), { x: PODIUM.x + STEP_X[k], y: STEP_H[k], z: PODIUM.z }));
  group.add(new THREE.Mesh(keep(merge(edge)), keep(new THREE.MeshBasicMaterial({ color: 0xff6a20 }))));
  for (let k = 0; k < 3; k++) {
    const t = keep(canvasTex(128, 128, (x) => {
      x.fillStyle = 'rgba(0,0,0,0)'; x.fillRect(0, 0, 128, 128);
      x.font = 'bold 100px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.shadowColor = '#ff5a10'; x.shadowBlur = 18; x.fillStyle = ['#ffd24a', '#e8e8f0', '#e09a5a'][k]; x.fillText(String(k + 1), 64, 70);
    }));
    const n = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.8, 0.8)), keep(new THREE.MeshBasicMaterial({ map: t, transparent: true })));
    n.position.set(PODIUM.x + STEP_X[k], STEP_H[k] / 2, PODIUM.z + 1.62);
    group.add(n);
  }
  const podFlames = [];
  for (const s of [-1, 1]) for (let k = 0; k < 2; k++) {
    const f = new THREE.Sprite(flameMat);
    f.position.set(PODIUM.x + s * (4.2 + k * 0.4), 1.4, PODIUM.z - 1 + k * 0.6); f.userData.ph = R() * 10; f.userData.base = 3.2;
    group.add(f); podFlames.push(f);
  }

  // ── światło: księżyc, łuna lawy od strony trybun, ogólne
  group.add(new THREE.HemisphereLight(0x9a7a70, 0x2a0804, 0.95));
  const moonL = new THREE.DirectionalLight(0xe6dcff, 1.25); moonL.position.set(30, 50, 40); moonL.target.position.set(RACE.D / 2, 0, 0);
  const lavaL = new THREE.DirectionalLight(0xff6a2a, 1.1); lavaL.position.set(RACE.D / 2, 3, -40); lavaL.target.position.set(RACE.D / 2, 0, 0);
  group.add(moonL, moonL.target, lavaL, lavaL.target);

  let lastT = 0;
  return {
    group,
    /** t – czas sceny (s), gate – 0 zamknięte … 1 otwarte, hype – emocje tłumu 0…1, podium – płomienie podium. */
    update(t, { gate = 0, hype = 0, podium = false } = {}) {
      const dt = Math.min(0.1, Math.max(0, t - lastT)); lastT = t;
      lavaTex.offset.x = (t * 0.012) % 1; lavaTex.offset.y = Math.sin(t * 0.3) * 0.03;
      crowdU.uTime.value = t; crowdU.uHype.value += (hype - crowdU.uHype.value) * Math.min(1, dt * 3);
      const a = (Math.PI / 2) * 0.92 * gate;
      for (const d of doors) d.rotation.y = (d.userData.s > 0 ? Math.PI : 0) + d.userData.s * a;
      for (const f of flames) { const k = f.userData.base * (0.85 + 0.15 * Math.sin(t * 9 + f.userData.ph) + 0.08 * Math.sin(t * 23 + f.userData.ph)); f.scale.set(k * 0.55, k, 1); }
      for (const f of podFlames) { const k = podium ? f.userData.base * (0.8 + 0.2 * Math.sin(t * 11 + f.userData.ph)) : 0.001; f.scale.set(k * 0.5, k, 1); f.position.y = 0.2 + k * 0.45; }
      lineMat.color.setHSL(0.08, 1, 0.68 + 0.08 * Math.sin(t * 4));
    },
    /** Regulator jakości: część widzów na trybunach (k = 1 – wszyscy). */
    setCrowd(k) { demons.count = eyes.count = Math.max(1, Math.round(spots.length * Math.max(0.3, Math.min(1, k)))); },
    dispose() {
      disposables.forEach((d) => d.dispose && d.dispose());
      demons.dispose(); eyes.dispose();
    },
  };
}
