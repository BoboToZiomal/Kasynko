/* Piekielny Wyścig – tor: popękana ziemia, rzeka lawy, trybuny z demonami (instancje), kościane bramki startowe, meta,
   koksowniki, podium, niebo z krwawym księżycem. Wszystko statyczne poza: drzwiami bramek, lawą, płomieniami i tłumem
   (podskoki demonów liczone w shaderze – zero pracy CPU na klatkę). Prosta: start x = 0, meta x = D, konie biegną w +x. */
import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/addons/BufferGeometryUtils.js';
import { createCrowd } from './crowd.js';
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
  const at = (u,v,w) => ({ x: x+s*(u*Math.cos(ry)+w*Math.sin(ry)), y:y+s*v, z:z+s*(w*Math.cos(ry)-u*Math.sin(ry)), ry });
  const parts = [
    placed(new THREE.SphereGeometry(0.16*s,12,8), { x,y,z,sy:0.9 }),
    placed(new THREE.SphereGeometry(0.103*s,10,6), { ...at(0.078,-0.085,0), sy:0.69, sz:1.04 }),
  ];
  for (let i=-2; i<=2; i++) parts.push(placed(new THREE.CylinderGeometry(0.02*s,0.014*s,0.064*s,6),
    at(0.15-0.007*i*i,-0.143,i*0.032)));
  return parts;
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
    const r = rand(104);
    const g = x.createLinearGradient(0,120,0,0);
    g.addColorStop(0,'rgba(255,244,126,0)');
    g.addColorStop(0.12,'#ffb32a');
    g.addColorStop(0.43,'rgba(255,77,8,.69)');
    g.addColorStop(1,'rgba(225,26,0,0)');
    x.fillStyle = g;
    x.globalCompositeOperation = 'lighter';
    for (let i=0; i<10; i++) {
      const px = 12+r()*40, tip = 10+r()*42, y = 8+r()*48;
      x.beginPath(); x.moveTo(px-9,118);
      x.bezierCurveTo(px-16,82,tip+10,72,tip,y);
      x.bezierCurveTo(tip+3,68,px+17,85,px+6,117);
      x.fill();
    }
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
  // Dwa grzbiety o poszarpanej linii horyzontu. Każdy ma osobny kolor mgły.
  const rockRand = rand(367);
  for (const [depth, height, color] of [[115, 25, 0x50151a], [61, 11, 0x2d0b12]]) {
    const ridge = [];
    for (let x = -150; x < 340; x += 8) {
      const h = height * (0.5 + 0.33*Math.sin(x*0.12) + rockRand()*0.72);
      ridge.push(placed(new THREE.DodecahedronGeometry(1), { x, y: -3, z: -depth - rockRand()*14,
        sx: 5 + rockRand()*13, sy: h, sz: 13, rz: rockRand()*0.52 - 0.26, ry: rockRand()*3 }));
    }
    group.add(new THREE.Mesh(keep(merge(ridge)), keep(new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.45 }))));
  }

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
    x.fillStyle = '#412f2d'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 7400; i++) { const c = 30 + r() * 40; x.fillStyle = `rgba(${c + 10},${c * 0.6},${c * 0.45},${0.25 + r() * 0.4})`; x.fillRect(r() * w, r() * h, 1 + r() * 4, 1 + r() * 3); }
    for (let i = 0; i < 140; i++) { x.fillStyle = 'rgba(10,6,5,0.23)'; x.beginPath(); x.ellipse(r() * w, r() * h, 3.5, 2.5, r()*0.5, -2, 2); x.strokeStyle = x.fillStyle; x.stroke(); }   // ślady kopyt
  }, [22, 2]));
  const dirt = new THREE.Mesh(keep(new THREE.PlaneGeometry(190, HALF * 2)), keep(new THREE.MeshStandardMaterial({ map: dirtTex, bumpMap: low ? null : dirtTex, bumpScale: 0.018, roughness: 0.91 })));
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
  const boneMat = keep(new THREE.MeshStandardMaterial({ map: opts.patina || null, color: 0xcbb594, roughness: 0.75, emissive: 0x120804 }));
  const sockets = [], pupils = [], standSockets = [], standPupils = [];
  function mask(x,y,z,scale,ry) {
    for (const sign of [-1,1]) {
      const a = ry + sign*0.46;
      for (const [parts, radius, offset] of [[sockets, 0.058, 0.126], [pupils, 0.021, 0.175]]) {
        const batch = z < -12 ? (parts === sockets ? standSockets : standPupils) : parts;
        batch.push(placed(new THREE.SphereGeometry(radius*scale,7,5), {
          x: x + Math.cos(a)*offset*scale, y, z: z - Math.sin(a)*offset*scale, sy: 0.84 }));
      }
    }
    return skull(x,y,z,scale,ry);
  }
  const rail = [];
  for (const z of [HALF, -HALF]) {
    for (let x = -12; x <= RACE.D + 34; x += 3) rail.push(bone(V(x, 0, z), V(x, 1.05, z), 0.05));
    rail.push(placed(new THREE.CylinderGeometry(0.045, 0.045, RACE.D + 46, 6), { rz: Math.PI / 2, x: RACE.D / 2 + 11, y: 1.02, z }));
    for (let x = 10; x < RACE.D; x += 10) rail.push(...mask(x, 1.22, z, 1, z > 0 ? -Math.PI / 2 : Math.PI / 2));
  }
  group.add(new THREE.Mesh(keep(merge(rail)), boneMat));

  // ── bramki startowe z kości: przegrody między torami, belki, czaszki; drzwi otwierają się na starcie
  const gate = [];
  const GX = 0.3, GB = -2.8;                                    // przód i tył boksów (chrapy koni na x = 0, tuż za drzwiami)
  for (let i = 0; i <= 6; i++) {
    const z = (3 - i) * RACE.LANE;
    gate.push(bone(V(GX, 0, z), V(GX, 2.3, z), 0.07), bone(V(GB, 0, z), V(GB, 2.3, z), 0.07));
    gate.push(bone(V(GB, 1.2, z), V(GX, 1.2, z), 0.05), bone(V(GB, 2.25, z), V(GX, 2.25, z), 0.05));
    gate.push(...mask(GX + 0.05, 2.48, z, 1.1, 0));
  }
  for (const x of [GX, GB]) gate.push(placed(new THREE.CylinderGeometry(0.08, 0.08, 9.6, 7), { rx: Math.PI / 2, x, y: 2.32 }));
  for (const s of [1, -1]) {                                    // wielkie piszczele po bokach z rogatą czaszką
    gate.push(bone(V(GX - 1.4, 0, 5.3 * s), V(GX - 1.4, 3.6, 5.3 * s), 0.17, 1.8));
    gate.push(...mask(GX - 1.3, 3.95, 5.3 * s, 2.2, 0));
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

  // Wysięgnik mety od strony trybun zostawia linię widoczną dla kamery.
  const fin = [
    bone(V(RACE.D,0,-7.4), V(RACE.D,4.6,-7.4), 0.19,1.7),
    bone(V(RACE.D,2.4,-7.4), V(RACE.D,4.45,-4.8), 0.09),
    ...mask(RACE.D,4.95,-7.4,1.8,-Math.PI/2),
    bone(V(RACE.D,4.45,-7.4), V(RACE.D,4.45,0), 0.13,1.25),
  ];
  fin.push(...mask(RACE.D, 3.6, 0, 2.6, 0), bone(V(RACE.D, 3.95, 0), V(RACE.D, 4.4, 0), 0.03));
  group.add(new THREE.Mesh(keep(merge(fin)), boneMat));
  const socketMat = keep(new THREE.MeshBasicMaterial({ color: 0x180907 }));
  const pupilMat = keep(new THREE.MeshBasicMaterial({ color: 0xff7621, toneMapped: false }));
  group.add(new THREE.Mesh(keep(merge(sockets)), socketMat), new THREE.Mesh(keep(merge(pupils)), pupilMat));
  const lineMat = keep(new THREE.MeshBasicMaterial({ color: 0xffc070 }));
  const line = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.22, HALF * 2)), lineMat);
  line.rotation.x = -Math.PI / 2; line.position.set(RACE.D, 0.012, 0);
  group.add(line);
  const lineGlow = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.2, HALF * 2)), keep(new THREE.MeshBasicMaterial({ color: 0xff4a10, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })));
  lineGlow.rotation.x = -Math.PI / 2; lineGlow.position.set(RACE.D, 0.014, 0);
  group.add(lineGlow);

  // ── koksowniki z ogniem (przy lawie i mecie)
  const flameTex = keep(flameTexture());
  const flameMat = keep(new THREE.SpriteMaterial({ map: flameTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  const braz = [], flames = [];
  const brazPos = [[-4, -6.6], [RACE.D - 3, -6.6], [RACE.D + 3, -6.6]];
  for (let x = 20; x < RACE.D - 5; x += 20) brazPos.push([x, -6.6]);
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

  // Siedem rzędów pod arkadami. Schody biegną w przerwach między sektorami.
  const stands = new THREE.Group();
  group.add(stands);
  const masonry = [], gilding = [], fire = [], flags = [], terraces = [], seats = [];
  const tiers = 7, depth = 1.33, rise = .76, front = -13.6, width = 14;
  const bayCount = Math.ceil((RACE.D+48)/width);
  const block = (w,h,d,x,y,z) => new THREE.BoxGeometry(w,h,d).translate(x,y,z);
  const audienceRand = rand(103);
  for (let bay=0; bay<bayCount; bay++) {
    const x = -14 + bay*width, center = x+width/2;
    for (let row=0;row<tiers;row++) {
      const z = front-row*depth, y = 1.12+row*rise;
      terraces.push(block(width-1.6,y,depth,center,y/2,z-depth/2));
      masonry.push(block(width-1.55,.105,depth+.06,center,y-.055,z-depth/2));
      for (let j=0;j<3;j++) {
        const h = y-(2-j)*rise/3;
        masonry.push(block(1.59,h,depth/3,x,h/2,z-(j+.5)*depth/3));
        if (j===2) gilding.push(block(1.46,.036,.035,x,h-.035,z-j*depth/3));
      }
      const n = low ? 12 : 16;
      for (let i=0;i<n;i++) {
        const lateral = (i+.5+(row%2-.5)*.37+(audienceRand()-.5)*.18)/n;
        seats.push({x:x+1.05+lateral*(width-2.1),y,z:z-.58+(.5-audienceRand())*.28});
      }
    }
    // Cokoły z płonącymi szczelinami, barierka i kamienne filary na końcu schodów.
    for (let j=0;j<8;j++) {
      const px=x+1.24+j*1.65;
      masonry.push(block(.11,.56,.11,px,1.4,front+.04));
      if (j%2===0) gilding.push(placed(new THREE.OctahedronGeometry(.155), {x:px,y:.68,z:front+.09,sy:1.55}));
    }
    gilding.push(block(11.9,.063,.1,center,1.68,front+.045));
    fire.push(block(12.32,.035,.038,center,1.013,front+.047));
    masonry.push(block(.8,2.4,.74,x,1.2,front+.22),block(1.03,.22,1,x,2.38,front+.22));
    gilding.push(block(.9,.13,.86,x,2.17,front+.22),block(.98,.1,.94,x,.48,front+.22));
    masonry.push(...mask(x,2.79,front+.22,2,-Math.PI/2));
    for (const sign of [-1,1]) {
      masonry.push(placed(new THREE.ConeGeometry(.095,.55,7), {x:x+sign*.258,y:3.068,z:front+.2,rz:-sign*.52}));
      fire.push(block(.052,1.24,.05,x+sign*.24,1.34,front+.605));
    }
    flags.push(placed(new THREE.PlaneGeometry(1.85,3.98),{x,y:8.06,z:-22.27}));
    for (const dx of [0,7]) {
      const px=x+dx;
      masonry.push(block(.73,10.15,1.08,px,5.075,-23.65),
        block(1.04,.36,1.42,px,9.97,-23.65),
        placed(new THREE.ConeGeometry(.69,dx ? 1.56 : 2.55,4),{x:px,y:dx ? 10.92 : 11.42,z:-23.65,ry:Math.PI/4}));
      gilding.push(block(1.08,.12,1.48,px,9.76,-23.65),block(1,.17,1.35,px,6.32,-23.65));
      // Kliny łuku ze szczelinami pomiędzy kamieniami.
      const segments = low ? 9 : 15;
      for (let k=0;k<segments;k++) {
        const a = (k+.5)*Math.PI/segments;
        masonry.push(placed(new THREE.BoxGeometry(10.47/segments,k === Math.floor(segments/2) ? .92 : .61,.88),
          {x:px+3.5+3.48*Math.cos(a),y:6.14+3.48*Math.sin(a),z:-23.64,rz:a-Math.PI/2}));
      }
      fire.push(placed(new THREE.TorusGeometry(3.13,.037,5,20,Math.PI),{x:px+3.5,y:6.14,z:-23.21}));
    }
  }
  const basaltWall = keep(canvasTex(512,256,(ctx,w,h) => {
    const rnd = rand(616);
    ctx.fillStyle = '#190f18'; ctx.fillRect(0,0,w,h);
    for (let row=0;row<4;row++) for (let j=-1;j<4;j++) {
      const x=j*128+(row%2)*64, y=row*64;
      ctx.fillStyle = ['#463543','#493442','#392935','#543e48'][Math.floor(rnd()*4)];
      ctx.fillRect(x+2,y+2,124,60);
      ctx.fillStyle = '#715154'; ctx.fillRect(x+2,y+2,124,3);
    }
  },[3,1]));
  stands.add(new THREE.Mesh(keep(merge(terraces)),keep(new THREE.MeshStandardMaterial({map:basaltWall,roughness:.94}))),
    new THREE.Mesh(keep(merge(standSockets)),socketMat),new THREE.Mesh(keep(merge(standPupils)),pupilMat));
  const crowd = createCrowd({stands,seats,random:audienceRand,low,keep});
  const banner = keep(canvasTex(128,256,(ctx,w,h) => {
    const silk = ctx.createLinearGradient(0,0,w,0);
    for (const [t,c] of [[0,'#5b0d1e'],[0.3,'#b82229'],[0.56,'#710e16'],[0.8,'#aa161e'],[1,'#440912']]) silk.addColorStop(t,c);
    ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(w,0); ctx.lineTo(w,205); ctx.lineTo(64,h); ctx.lineTo(0,205); ctx.closePath();
    ctx.fillStyle = silk; ctx.fill(); ctx.strokeStyle = '#e69947'; ctx.lineWidth = 9; ctx.stroke();
    ctx.translate(64,110);
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0,0,39,0,Math.PI*2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-44,-62); ctx.lineTo(0,58); ctx.lineTo(44,-62); ctx.lineTo(0,-12); ctx.closePath();
    ctx.fillStyle = '#ffc66a'; ctx.fill();
  }));
  // ── podium za metą: trzy obsydianowe stopnie z żarzącymi się krawędziami i numerami
  const stage = new THREE.Group();
  stage.position.set(PODIUM.x,0,PODIUM.z);
  group.add(stage);
  const plinths = [], trim = [], seams = [], standards = [];
  const basalt = keep(canvasTex(256,256,(ctx,w,h) => {
    const r = rand(112);
    ctx.fillStyle = '#423643'; ctx.fillRect(0,0,w,h);
    for (let i=0; i<1600; i++) {
      ctx.fillStyle = i%2 ? 'rgba(255,230,202,.13)' : 'rgba(20,7,9,.27)';
      ctx.fillRect(r()*w,r()*h,1+r()*7,1+r()*3);
    }
    ctx.lineWidth = 4; ctx.strokeStyle = '#271721'; ctx.strokeRect(0,0,w,h);
  }));
  const stone = keep(new THREE.MeshStandardMaterial({ map: basalt, roughness: 0.65, metalness: 0.17 }));
  const gold = keep(new THREE.MeshStandardMaterial({ color: 0xffb451, emissive: 0x642908, roughness: 0.4, metalness: 0.55 }));
  const hot = keep(new THREE.MeshBasicMaterial({ color: 0xff771f, toneMapped: false }));
  const cloth = keep(new THREE.MeshBasicMaterial({ map: banner, alphaTest: 0.45, side: THREE.DoubleSide }));
  for (let k = 0; k < 3; k++) {
    const x = STEP_X[k], h = STEP_H[k];
    plinths.push(placed(new THREE.BoxGeometry(2.06,h,3.3), { x,y:h/2 }));
    trim.push(placed(new THREE.BoxGeometry(2.1,0.065,3.35), { x,y:h-0.09 }),
      placed(new THREE.BoxGeometry(2.15,0.08,3.4), { x,y:0.045 }),
      placed(new THREE.TorusGeometry(0.89,0.014,5,48), { x,y:h+0.002,rx:Math.PI/2,sy:1.55 }));
    seams.push(placed(new THREE.BoxGeometry(2.09,0.025,3.33), { x,y:h-0.035 }));
    for (const side of [-1,1]) {
      trim.push(placed(new THREE.BoxGeometry(0.08,h,0.1), { x:x+side*0.94,y:h/2,z:1.64 }));
      for (let j=0; j<3; j++) trim.push(placed(new THREE.OctahedronGeometry(0.055), {
        x:x+side*(0.45+j*0.155), y:h*0.49,z:1.65,sy:1.5 }));
    }
  }
  // Rozeta i promienie za zwycięzcą. Złoto odbija światło, szczeliny pozostają jasne.
  for (const r of [1.73,1.93]) trim.push(placed(new THREE.TorusGeometry(r,0.035,6,72), { y:2.26,z:-3.3 }));
  seams.push(placed(new THREE.TorusGeometry(1.82,0.018,5,72), { y:2.26,z:-3.3 }));
  for (let i=0; i<48; i++) {
    const a = i*Math.PI/24;
    trim.push(placed(new THREE.ConeGeometry(0.075,i%4 === 0 ? 0.69 : 0.28,5), {
      x:-2.06*Math.sin(a),y:2.26+2.06*Math.cos(a),z:-3.3,rz:a }));
  }
  for (const sign of [-1,1]) {
    const x = 3.78*sign;
    const bx = 4.5*sign;
    plinths.push(placed(new THREE.CylinderGeometry(0.19,0.34,0.74,8), {x:bx,y:0.37,z:-0.7}),
      placed(new THREE.CylinderGeometry(0.55,0.2,0.34,10), {x:bx,y:0.87,z:-0.7}));
    trim.push(placed(new THREE.CylinderGeometry(0.57,0.54,0.08,10), {x:bx,y:1.04,z:-0.7}));
    seams.push(placed(new THREE.CylinderGeometry(0.46,0.45,0.03,10), {x:bx,y:1.09,z:-0.7}));
    plinths.push(placed(new THREE.CylinderGeometry(0.39,0.58,4.6,8), { x,y:2.3,z:-2.65 }));
    standards.push(placed(new THREE.PlaneGeometry(1.16,2.7), { x,y:3.12,z:-2.02 }));
    for (const y of [0.35,1.33,4.5]) trim.push(placed(new THREE.CylinderGeometry(0.61,0.64,0.12,8), { x,y,z:-2.65 }));
  }
  for (const [parts,mat] of [[masonry,stone],[gilding,gold],[fire,hot],[flags,cloth]]) stands.add(new THREE.Mesh(keep(merge(parts)),mat));
  for (const [parts,mat] of [[plinths,stone],[trim,gold],[seams,hot],[standards,cloth]]) stage.add(new THREE.Mesh(keep(merge(parts)),mat));
  for (let k = 0; k < 3; k++) {
    const t = keep(canvasTex(128, 128, (x) => {
      x.fillStyle = 'rgba(0,0,0,0)'; x.fillRect(0, 0, 128, 128);
      x.font = 'bold 100px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.shadowColor = '#ff5a10'; x.shadowBlur = 18; x.fillStyle = ['#ffd24a', '#e8e8f0', '#e09a5a'][k]; x.fillText(String(k + 1), 64, 70);
    }));
    const n = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.62, 0.62)), keep(new THREE.MeshBasicMaterial({ map: t, transparent: true })));
    n.position.set(STEP_X[k], STEP_H[k] * 0.49, 1.67);
    stage.add(n);
  }
  const podFlames = [];
  for (const s of [-1, 1]) for (let k = 0; k < 2; k++) {
    const f = new THREE.Sprite(flameMat);
    f.position.set(PODIUM.x + s * (4.41 + k * 0.18), 1.4, PODIUM.z - 0.76 + k * 0.12); f.userData.ph = R() * 10; f.userData.base = 2.45;
    group.add(f); podFlames.push(f);
  }

  // ── światło: księżyc, łuna lawy od strony trybun, ogólne
  group.add(new THREE.HemisphereLight(0xb6abcd, 0x9c3920, 1.25));
  const moonL = new THREE.DirectionalLight(0xfff1de, 1.85); moonL.position.set(30, 50, 40); moonL.target.position.set(RACE.D / 2, 0, 0);
  const lavaL = new THREE.DirectionalLight(0xff6a2a, 1.1); lavaL.position.set(RACE.D / 2, 3, -40); lavaL.target.position.set(RACE.D / 2, 0, 0);
  group.add(moonL, moonL.target, lavaL, lavaL.target);

  const reflected = low ? null : new THREE.PointLight(0xff5115, 65, 16, 1.7);
  if (reflected) group.add(reflected);

  return {
    group,
    /** t – czas sceny (s), gate – 0 zamknięte … 1 otwarte, hype – emocje tłumu 0…1, podium – płomienie podium. */
    update(t, { gate = 0, hype = 0, podium = false, focus = 0, standView = false } = {}) {

      stage.visible = !!podium;
      stands.visible = !podium;
      const pulse = 0.12*Math.sin(5.1*t) + 0.07*Math.sin(12.7*t);
      lavaL.intensity = 1.75 + pulse;
      if (reflected) {
        reflected.position.set(podium ? PODIUM.x : focus, 0.72, podium ? -3.4 : -7.7);
        reflected.intensity = (podium ? 24 : 76)*(1+pulse);
      }
      lavaTex.offset.x = (t * 0.012) % 1; lavaTex.offset.y = Math.sin(t * 0.3) * 0.03;
      crowd.update(t, hype, focus, standView);
      const a = (Math.PI / 2) * 0.92 * gate;
      for (const d of doors) d.rotation.y = (d.userData.s > 0 ? Math.PI : 0) + d.userData.s * a;
      for (const f of flames) { const k = f.userData.base * (0.85 + 0.15 * Math.sin(t * 9 + f.userData.ph) + 0.08 * Math.sin(t * 23 + f.userData.ph)); f.scale.set(k * 0.55, k, 1); }
      for (const f of podFlames) { const k = podium ? f.userData.base * (0.8 + 0.2 * Math.sin(t * 11 + f.userData.ph)) : 0.001; f.scale.set(k * 0.43, k, 1); f.position.y = 1.06 + k * 0.43; }
      lineMat.color.setHSL(0.08, 1, 0.68 + 0.08 * Math.sin(t * 4));
    },
    /** Regulator jakości: część widzów na trybunach (k = 1 – wszyscy). */
    setCrowd(k) { crowd.setDensity(Math.max(.3, Math.min(1,k))); },
    dispose() {
      disposables.forEach((d) => d.dispose && d.dispose());
    },
  };
}
