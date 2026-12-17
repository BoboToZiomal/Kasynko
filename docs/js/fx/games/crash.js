/* Diabełskie Kasyno – oprawa „Crasha” w 3D (three.js + GSAP, wspólny silnik efektów).
   Czysta prezentacja: punkt wybuchu losuje serwer; tu tylko pokazujemy lot do mnożnika, który podaje gra.
   - diabeł 3D (z brył, bez plików modeli) leci okrakiem na złotym trójzębie z dyszą – w czubku wykresu,
     pochylony zgodnie z krzywą,
   - smuga ognia z dyszy rośnie z mnożnikiem: więcej, większych i dłużej żyjących cząstek, od ~20× gorący,
     biało-fioletowy rdzeń,
   - odliczanie: dysza się rozgrzewa; start: kłąb ognia; wybuch: diabeł rozpada się na odłamki
     (+ w trybie pełnym wybuch na nakładce i wstrząs, siła rośnie z mnożnikiem),
   - wypłaty graczy: dymek „nick ×2,10” odlatujący od diabła (własny – złoty, z iskrami).
   Układ: piksele CSS elementu .crash-stage, kamera ortogonalna (0,0) = lewy górny róg, y w dół → w scenie -y.
   Bez WebGL albo przy efektach wyłączonych – null (gra rysuje dawnego diabełka na wykresie). */
import * as THREE from '../../../vendor/three/three.module.min.js';
import { gsap } from '../../../vendor/gsap/gsap.esm.min.js';
import { QualityGovernor } from '../quality.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';
/** Siła efektów 0…1 od mnożnika (1× → 0, 10× → 0,5, 100× → 1). */
export const heatOf = (m) => Math.max(0, Math.min(1, Math.log(Math.max(1, m)) / Math.log(100)));

// ───────── cząstki ognia: jeden obiekt Points, stała pula, zero alokacji w pętli ─────────
const PVERT = `
attribute float aAge; attribute float aSize; attribute float aHot;
uniform float uPr;
varying float vAge; varying float vHot;
void main() {
  vAge = aAge; vHot = aHot;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float grow = aAge < 0.2 ? mix(0.55, 1.0, aAge / 0.2) : mix(1.0, 0.35, (aAge - 0.2) / 0.8);
  gl_PointSize = aAge >= 1.0 ? 0.0 : aSize * grow * uPr;
}`;
const PFRAG = `
varying float vAge; varying float vHot;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q) * 2.0;
  if (d > 1.0) discard;
  float soft = smoothstep(1.0, 0.15, d);
  vec3 white = mix(vec3(1.0, 0.95, 0.72), vec3(0.85, 0.82, 1.0), vHot);
  vec3 c = vAge < 0.18 ? mix(white, vec3(1.0, 0.62, 0.12), vAge / 0.18)
         : vAge < 0.5 ? mix(vec3(1.0, 0.62, 0.12), mix(vec3(0.95, 0.16, 0.06), vec3(0.75, 0.12, 0.55), vHot), (vAge - 0.18) / 0.32)
         : mix(mix(vec3(0.95, 0.16, 0.06), vec3(0.75, 0.12, 0.55), vHot), vec3(0.25, 0.04, 0.03), (vAge - 0.5) / 0.5);
  float a = soft * (1.0 - smoothstep(0.55, 1.0, vAge));
  gl_FragColor = vec4(c * a, a);
}`;

// płomień dyszy: stożek z gradientem wzdłuż długości (addytywny)
const FVERT = `varying float vT; varying float vR;
void main() { vT = uv.y; vR = abs(uv.x - 0.5) * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FFRAG = `uniform float uHot; uniform float uPow; varying float vT; varying float vR;
void main() {
  float a = (1.0 - smoothstep(0.05, 1.0, vT)) * uPow;          // vT: 0 przy dyszy, 1 na końcu płomienia
  vec3 core = mix(vec3(1.0, 0.95, 0.75), vec3(0.85, 0.85, 1.0), uHot);
  vec3 c = mix(core, vec3(1.0, 0.35, 0.05), smoothstep(0.0, 0.65, vT));
  gl_FragColor = vec4(c * a, a);
}`;

function mat(color, o = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0, ...o }); }

/** Diabeł na trójzębie. Jednostki: ~1 px przy skali 1; trójząb wzdłuż osi +x, środek drzewca w (0,0). */
function buildRider() {
  const root = new THREE.Group();
  const red = mat(0xd3142e, { roughness: 0.45 });
  const darkRed = mat(0x6e0718, { roughness: 0.6, side: THREE.DoubleSide });
  const gold = mat(0xe0a92a, { metalness: 0.85, roughness: 0.28 });
  const iron = mat(0x3a2a2e, { metalness: 0.6, roughness: 0.4 });
  const ivory = mat(0xf3e7c6, { roughness: 0.4 });
  const white = mat(0xffffff, { roughness: 0.3 });
  const black = mat(0x14060a, { roughness: 0.3 });
  const parts = [];
  const add = (geo, m, x, y, z, parent = root) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); parent.add(o); parts.push(o); return o; };
  const X = new THREE.Euler(0, 0, -Math.PI / 2);         // cylinder/stożek z osi y na oś x

  // trójząb: drzewce, poprzeczka, trzy zęby z zadziorami, dysza z tyłu
  add(new THREE.CylinderGeometry(2.4, 2.4, 100, 12), gold, -2, 0, 0).rotation.copy(X);
  add(new THREE.BoxGeometry(4.5, 28, 4.5), gold, 48, 0, 0);
  add(new THREE.ConeGeometry(3.2, 24, 10), gold, 61, 0, 0).rotation.copy(X);
  for (const s of [-1, 1]) {
    const p = add(new THREE.ConeGeometry(2.8, 18, 10), gold, 56, s * 12, 0); p.rotation.set(0, 0, -Math.PI / 2 + s * 0.12);
    const b = add(new THREE.ConeGeometry(1.6, 6, 8), gold, 52, s * 15.5, 0); b.rotation.set(0, 0, s > 0 ? Math.PI * 0.85 : Math.PI * 0.15);
  }
  add(new THREE.SphereGeometry(4, 12, 10), gold, 44, 0, 0);
  const noz = add(new THREE.CylinderGeometry(3.4, 7.5, 12, 16, 1, true), iron, -57, 0, 0); noz.rotation.copy(X);
  noz.material = iron.clone(); noz.material.side = THREE.DoubleSide;
  add(new THREE.TorusGeometry(7.4, 1.3, 8, 18), mat(0x8a5a20, { metalness: 0.8, roughness: 0.35 }), -63, 0, 0).rotation.set(0, Math.PI / 2, 0);

  // diabeł (okrakiem, przodem do kierunku lotu, twarzą lekko do widza)
  const devil = new THREE.Group(); devil.position.set(-6, 0, 0); root.add(devil);
  const body = add(new THREE.SphereGeometry(11, 20, 16), red, 0, 14, 0, devil); body.scale.set(1, 1.15, 0.9);
  for (const s of [-1, 1]) {                                   // nogi okrakiem + kopytka
    const leg = add(new THREE.CapsuleGeometry(3, 10, 4, 10), red, 3, 3, s * 8, devil); leg.rotation.set(s * 0.5, 0, 0.9);
    add(new THREE.SphereGeometry(3.4, 10, 8), black, 9, -3, s * 11, devil).scale.set(1.3, 0.8, 1);
  }
  for (const s of [-1, 1]) {                                   // ręce na drzewcu
    const arm = add(new THREE.CapsuleGeometry(2.6, 13, 4, 10), red, 11, 13, s * 7, devil); arm.rotation.set(s * 0.35, 0, -1.05);
    add(new THREE.SphereGeometry(3.2, 10, 8), red, 18, 3.5, s * 4, devil);
  }
  const head = new THREE.Group(); head.position.set(2, 35, 0); head.rotation.y = -0.75; devil.add(head);
  add(new THREE.SphereGeometry(12.5, 24, 18), red, 0, 0, 0, head);
  for (const s of [-1, 1]) {
    const h1 = add(new THREE.ConeGeometry(3.4, 9, 10), ivory, 0, 12, s * 6.5, head); h1.rotation.set(s * 0.55, 0, 0);
    const h2 = add(new THREE.ConeGeometry(2, 7, 8), ivory, 0, 18.5, s * 10, head); h2.rotation.set(s * 0.15, 0, 0.35);
    // oczy na powierzchni głowy (promień 12,5), źrenice wysunięte do przodu
    add(new THREE.SphereGeometry(3.3, 14, 12), white, 8.6, 3, s * 4.6, head).scale.set(0.7, 1.05, 1);
    add(new THREE.SphereGeometry(1.7, 10, 8), black, 11.1, 2.6, s * 4.4, head);
    const brow = add(new THREE.BoxGeometry(1.8, 1.8, 6.5), black, 10.6, 7.6, s * 4.8, head); brow.rotation.set(s * 0.5, 0, 0);
  }
  const grin = add(new THREE.TorusGeometry(5, 1.2, 8, 16, Math.PI), black, 10.9, -2.8, 0, head); grin.rotation.set(Math.PI, Math.PI / 2, 0);
  add(new THREE.ConeGeometry(2.4, 6, 8), red, 2, -14, 0, head).rotation.set(0, 0, Math.PI);        // bródka
  // ogon ze szpicem
  const tail = new THREE.Group(); tail.position.set(-9, 9, 0); devil.add(tail);
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(-12, -2, 0), new THREE.Vector3(-22, 6, 0), new THREE.Vector3(-30, 16, 0)]);
  add(new THREE.TubeGeometry(curve, 20, 1.6, 8), red, 0, 0, 0, tail);
  const tip = add(new THREE.ConeGeometry(3.8, 8, 4), red, -32, 19.5, 0, tail); tip.rotation.set(0, 0, 0.75);
  // skrzydełka nietoperza
  const wsh = new THREE.Shape();
  wsh.moveTo(0, 0); wsh.lineTo(-6, 16); wsh.quadraticCurveTo(-13, 10, -18, 12); wsh.quadraticCurveTo(-18, 4, -24, 2); wsh.quadraticCurveTo(-14, -2, 0, 0);
  const wings = [-1, 1].map((s) => {
    const w = new THREE.Group(); w.position.set(-6, 20, s * 4); devil.add(w);
    const m = add(new THREE.ShapeGeometry(wsh), darkRed, 0, 0, 0, w); m.rotation.y = s * 0.5;
    return w;
  });
  root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return { root, devil, head, tail, wings, nozzle: new THREE.Vector3(-64, 0, 0), front: new THREE.Vector3(70, 0, 0), parts };
}

/** { stage: element .crash-stage }. */
export function createCrash({ stage }) {
  if (level() === 'off') return null;
  LOADER()?.load?.()?.then((m) => m?.warm?.()).catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.className = 'cr-gl'; canvas.setAttribute('aria-hidden', 'true');
  let renderer;
  try {
    if (!document.createElement('canvas').getContext('webgl2')) return null;
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
  } catch { return null; }
  renderer.setClearColor(0x000000, 0);
  const lite = () => level() !== 'full';
  const phone = Math.min(screen.width, screen.height) < 700;
  const gov = new QualityGovernor({ target: phone ? 45 : 60, start: phone ? 1 : 0, devicePixelRatio: Math.min(devicePixelRatio || 1, 2), onChange: () => size() });

  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(0, 1, 0, -1, 1, 2000);
  cam.position.z = 1000;
  scene.add(new THREE.HemisphereLight(0xffe0d0, 0x2a0610, 1.25));
  const sun = new THREE.DirectionalLight(0xffffff, 1.9); sun.position.set(-0.4, 1, 1.2); scene.add(sun);
  const glow = new THREE.PointLight(0xff7a20, 0, 0, 0); scene.add(glow);    // odblask ognia na diable

  const R = buildRider();
  scene.add(R.root);
  const flameMat = new THREE.ShaderMaterial({ vertexShader: FVERT, fragmentShader: FFRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uHot: { value: 0 }, uPow: { value: 0.6 } } });
  // stożek: podstawa w dyszy (y = 0), czubek w y = 1; obrót o 90° kieruje go do tyłu (−x). uv.y = 1 na czubku.
  const flameGeo = new THREE.ConeGeometry(6.5, 1, 14, 1, true); flameGeo.translate(0, 0.5, 0);
  const flame = new THREE.Mesh(flameGeo, flameMat);
  flame.rotation.z = Math.PI / 2;
  flame.position.copy(R.nozzle); R.root.add(flame);

  // cząstki
  const MAXP = 700;
  const pos = new Float32Array(MAXP * 3), vel = new Float32Array(MAXP * 2), age = new Float32Array(MAXP).fill(1),
    life = new Float32Array(MAXP).fill(1), psize = new Float32Array(MAXP), hot = new Float32Array(MAXP);
  const pgeo = new THREE.BufferGeometry();
  pgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pgeo.setAttribute('aAge', new THREE.BufferAttribute(age, 1));
  pgeo.setAttribute('aSize', new THREE.BufferAttribute(psize, 1));
  pgeo.setAttribute('aHot', new THREE.BufferAttribute(hot, 1));
  const pmat = new THREE.ShaderMaterial({ vertexShader: PVERT, fragmentShader: PFRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uPr: { value: 1 } } });
  const points = new THREE.Points(pgeo, pmat); points.frustumCulled = false;
  scene.add(points);
  let pNext = 0, alivePts = 0;
  // z: smuga za diabłem (−30), wybuch przed nim (+40); kamera patrzy z +z
  function emit(x, y, vx, vy, sz, lf, h, z = -30) {
    const i = pNext; pNext = (pNext + 1) % MAXP;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 2] = vx; vel[i * 2 + 1] = vy; age[i] = 0; life[i] = lf; psize[i] = sz; hot[i] = h;
  }
  const cap = () => Math.round(MAXP * (lite() ? 0.35 : 1) * gov.settings.particles);

  // odłamki po wybuchu: kopie części diabła i trójzęba
  const debris = R.parts.filter((_, i) => i % 2 === 0).slice(0, 18).map((p) => {
    const m = new THREE.Mesh(p.geometry, p.material); m.visible = false; scene.add(m);
    return { m, vx: 0, vy: 0, vr: 0, t: 1 };
  });

  // stan
  let W = 0, H = 0, S = 1, dead = false, lost = false, visible = true;
  let ph = null, roundId = null, anchor = { x: 0, y: 0, ang: 0 }, from = anchor, blend = 1, m = 1, last = 0, shown = true, ign = 0, emitAcc = 0;
  const v3 = new THREE.Vector3();

  function size() {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    W = r.width; H = r.height;
    const pr = Math.min(gov.settings.pixelRatio, lite() ? 1.5 : 2);
    renderer.setPixelRatio(pr); renderer.setSize(W, H, false);
    pmat.uniforms.uPr.value = pr;
    cam.left = 0; cam.right = W; cam.top = 0; cam.bottom = -H; cam.updateProjectionMatrix();
    S = Math.max(0.55, Math.min(1.1, Math.min(W / 900, H / 440) * 1.15));
    R.root.scale.setScalar(S);
  }

  stage.classList.add('fxx', 'gl');
  stage.querySelector('canvas')?.after(canvas);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; stage.classList.remove('gl'); canvas.style.visibility = 'hidden'; });
  canvas.addEventListener('webglcontextrestored', () => { if (dead) return; lost = false; stage.classList.add('gl'); canvas.style.visibility = ''; size(); });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => size()) : null;
  ro?.observe(stage);
  const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; }) : null;
  io?.observe(stage);
  size();

  /** Pozycja w scenie punktu lokalnego trójzęba (x, y). */
  function world(lx, ly, out = v3) {
    const c = Math.cos(R.root.rotation.z), s = Math.sin(R.root.rotation.z);
    out.set(R.root.position.x + (lx * c - ly * s) * S, R.root.position.y + (lx * s + ly * c) * S, 0);
    return out;
  }

  function place(t) {
    // kotwica (czubek wykresu) wypada między dyszą a diabłem: wykres jest śladem lotu, trójząb leci przed nim
    const ang = Math.max(0, Math.min(0.75, anchor.ang)), c = Math.cos(ang), s = Math.sin(ang);
    const ax = -40 * S, ay = -3 * S;
    R.root.position.set(anchor.x - (ax * c - ay * s), -anchor.y - (ax * s + ay * c), 0);
    R.root.rotation.z = ang;
    // drobny ruch: ogon i skrzydła (tylko w locie i przy odliczaniu), bez bujania całej postaci
    const flying = ph === 'flying';
    R.tail.rotation.z = Math.sin(t * (flying ? 9 : 3)) * (flying ? 0.18 : 0.08);
    R.wings.forEach((w, i) => { w.rotation.x = (i ? 1 : -1) * (flying ? 0.35 + Math.sin(t * 14) * 0.35 : 0.2); });
    R.head.rotation.z = flying ? Math.min(0.25, heatOf(m) * 0.4) : 0.1;
  }

  /** Ogień: dysza + smuga. f – siła 0…1. */
  function fire(dt, f, on) {
    const fl = 0.85 + Math.random() * 0.3;
    const lenTarget = on ? (16 + 46 * f) * fl : (4 + 14 * ign) * fl;
    flame.scale.set(1 + (on ? 0.5 * f : 0.4 * ign), lenTarget, 1 + (on ? 0.5 * f : 0.4 * ign));
    flame.visible = shown && lenTarget > 2;
    flameMat.uniforms.uPow.value = on ? 0.75 + 0.25 * f : 0.35 + 0.5 * ign;
    flameMat.uniforms.uHot.value = Math.max(0, (f - 0.62) / 0.38);
    world(R.nozzle.x - 6, 0, v3);
    glow.position.set(v3.x, v3.y, 60);
    glow.intensity = shown ? (on ? 2 + 4 * f : 1.2 * ign) : 0;
    glow.distance = 260 * S;
    if (!shown) return;
    const rate = on ? 45 + 300 * f : ign > 0 ? 25 * ign : 0;
    const k = lite() ? 0.4 : 1;
    emitAcc += rate * k * gov.settings.particles * dt;
    const max = cap(), c = Math.cos(R.root.rotation.z), s = Math.sin(R.root.rotation.z);
    const h = Math.max(0, (f - 0.62) / 0.38);
    while (emitAcc >= 1) {
      emitAcc -= 1;
      if (alivePts >= max) continue;
      const sp = (on ? 140 + 160 * f : 40) * (0.7 + Math.random() * 0.6);
      const spread = (Math.random() - 0.5) * (on ? 0.5 : 0.9);
      const vx = -(c * Math.cos(spread) - s * Math.sin(spread)) * sp, vy = -(s * Math.cos(spread) + c * Math.sin(spread)) * sp - 20;
      emit(v3.x + (Math.random() - 0.5) * 4, v3.y + (Math.random() - 0.5) * 4, vx, vy,
        (on ? 14 + 22 * f : 9 + 6 * ign) * S * (0.7 + Math.random() * 0.6), on ? 0.4 + 0.5 * f + Math.random() * 0.2 : 0.35, h);
    }
  }

  function stepParticles(dt) {
    alivePts = 0;
    for (let i = 0; i < MAXP; i++) {
      if (age[i] >= 1) continue;
      age[i] = Math.min(1, age[i] + dt / life[i]);
      if (age[i] >= 1) continue;
      alivePts++;
      const drag = 1 - 1.6 * dt;
      vel[i * 2] *= drag; vel[i * 2 + 1] = vel[i * 2 + 1] * drag + 40 * dt;     // ogień lekko się unosi
      pos[i * 3] += vel[i * 2] * dt; pos[i * 3 + 1] += vel[i * 2 + 1] * dt;
    }
    pgeo.attributes.position.needsUpdate = true; pgeo.attributes.aAge.needsUpdate = true;
    pgeo.attributes.aSize.needsUpdate = true; pgeo.attributes.aHot.needsUpdate = true;
  }

  function stepDebris(dt) {
    let any = false;
    for (const d of debris) {
      if (!d.m.visible) continue;
      d.t += dt / 2;
      if (d.t >= 1) { d.m.visible = false; continue; }
      any = true;
      d.vy -= 520 * dt;
      d.m.position.x += d.vx * dt; d.m.position.y += d.vy * dt;
      d.m.rotation.x += d.vr * dt; d.m.rotation.z += d.vr * 0.7 * dt;
      d.m.scale.setScalar(S * 1.3 * (1 - d.t * d.t));
    }
    return any;
  }

  /** Wybuch w miejscu diabła. */
  function boom(mult) {
    const f = heatOf(mult);
    shown = false; R.root.visible = false; flame.visible = false;
    world(10, 10, v3);
    const cx = v3.x, cy = v3.y;
    const n = Math.round((lite() ? 50 : 140 + 120 * f) * gov.settings.particles);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = (120 + Math.random() * 380) * (0.8 + f * 0.6);
      emit(cx, cy, Math.cos(a) * sp, Math.sin(a) * sp, (16 + Math.random() * 26) * S * (1 + f * 0.5), 0.5 + Math.random() * 0.6, Math.max(0, (f - 0.62) / 0.38), 40);
    }
    debris.forEach((d, i) => {
      const src = R.parts[i * 2];
      src.getWorldPosition(d.m.position); d.m.position.z = 40;
      const a = Math.random() * Math.PI * 2, sp = 140 + Math.random() * 260;
      d.vx = Math.cos(a) * sp; d.vy = Math.abs(Math.sin(a)) * sp + 80; d.vr = (Math.random() - 0.5) * 18; d.t = 0;
      d.m.rotation.copy(src.rotation); d.m.visible = true; d.m.scale.setScalar(S);
    });
    const r = stage.getBoundingClientRect(), sx = r.left + cx, sy = r.top - cy;
    if (level() === 'full') {
      LOADER()?.explosion?.(sx, sy, { size: 0.55 + 0.6 * f, sound: false });
      LOADER()?.shake?.(0.35 + 0.65 * f, { el: stage, duration: 0.35 + 0.2 * f });
    } else LOADER()?.sparks?.(sx, sy, { n: 22, color: '#ff5a3d' });
  }

  /** Diabeł wraca na start (nowa runda). */
  function respawn() {
    shown = true; R.root.visible = true;
    debris.forEach((d) => { d.m.visible = false; });
    gsap.fromTo(R.root.scale, { x: 0.01, y: 0.01, z: 0.01 }, { x: S, y: S, z: S, duration: 0.55, ease: 'back.out(2)', onComplete: () => R.root.scale.setScalar(S) });
  }

  /** Kłąb ognia przy starcie. */
  function liftoff() {
    world(R.nozzle.x, 0, v3);
    const n = Math.round((lite() ? 24 : 70) * gov.settings.particles);
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (Math.random() - 0.5) * 1.6, sp = 60 + Math.random() * 200;
      emit(v3.x, v3.y, Math.cos(a) * sp, Math.sin(a) * sp * 0.6 + 30, (14 + Math.random() * 14) * S, 0.55 + Math.random() * 0.35, 0);
    }
  }

  /** Co klatkę z gry: faza, mnożnik i czubek wykresu (piksele elementu, kąt w radianach, y do góry). */
  function frame({ phase, round, mult, x, y, ang, count = 0 }) {
    if (dead) return;
    const now = performance.now(), dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now;
    gov.tick(dt);
    if (roundId === null && phase === 'crashed') { shown = false; R.root.visible = false; }   // wejście w trakcie wybuchu
    roundId = round;
    if (phase !== ph) {
      if (ph === 'betting' && phase === 'flying') { liftoff(); from = { ...anchor }; blend = 0; }
      if (ph === 'flying' && phase === 'crashed') boom(mult);
      if (ph === 'crashed' && phase !== 'crashed' && !shown) respawn();
      ph = phase;
    }
    m = mult;
    // przed startem diabeł czeka trochę na prawo od osi, żeby nie zasłaniać opisu 1,00×
    if (shown) {
      const to = phase === 'betting' ? { x: x + 46 * S, y: y - 6, ang: 0.16 } : { x, y, ang };
      if (blend < 1) {                                       // płynne przejście z pozycji startowej na czubek wykresu
        blend = Math.min(1, blend + dt / 0.45);
        const e = 1 - (1 - blend) ** 3;
        anchor = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, ang: from.ang + (to.ang - from.ang) * e };
      } else anchor = to;
    }
    ign = phase === 'betting' ? Math.max(0, Math.min(1, (3000 - count) / 3000)) : 0;
    if (!visible || lost || !W) return;
    const t = now / 1000;
    place(t);
    fire(dt, heatOf(m), phase === 'flying');
    stepParticles(dt);
    stepDebris(dt);
    renderer.render(scene, cam);
  }

  /** Dymek wypłaty „nick ×2,10” odlatujący od diabła (mine – własna wypłata). */
  const tags = [];
  function cashTag(text, mine = false) {
    if (dead || level() === 'off') return;
    const el = document.createElement('div');
    el.className = 'cr-tag' + (mine ? ' mine' : '');
    el.textContent = text;
    stage.append(el);
    tags.push(el);
    while (tags.length > 6) tags.shift().remove();
    const x = Math.min(W - 70, Math.max(70, anchor.x - 20)), y = anchor.y - 30;
    gsap.fromTo(el, { x, y, xPercent: -50, yPercent: -50, opacity: 0, scale: 0.6 },
      { y: y - 70 - Math.random() * 30, x: x - 30 - Math.random() * 60, opacity: 1, scale: 1, duration: 1.6, ease: 'power2.out',
        onComplete: () => gsap.to(el, { opacity: 0, duration: 0.4, onComplete: () => { el.remove(); const i = tags.indexOf(el); if (i >= 0) tags.splice(i, 1); } }) });
    if (mine) {
      const r = stage.getBoundingClientRect();
      LOADER()?.sparks?.(r.left + anchor.x, r.top + anchor.y, { n: lite() ? 14 : 40, color: '#ffd23d' });
    }
  }

  function dispose() {
    dead = true;
    ro?.disconnect(); io?.disconnect();
    tags.forEach((e) => e.remove());
    gsap.killTweensOf(R.root.scale);
    // najpierw zwalniamy kontekst: po jego odzyskaniu stare bufory należą do poprzedniego kontekstu
    // i ich kasowanie na nowym sypie ostrzeżeniami WebGL; na utraconym kontekście jest bezgłośne
    renderer.forceContextLoss?.();
    scene.traverse((o) => { if (o.isMesh || o.isPoints) { o.geometry?.dispose?.(); } });
    pmat.dispose(); flameMat.dispose();
    renderer.dispose();
    canvas.remove(); stage.classList.remove('gl', 'fxx');
  }

  const ok = () => !dead && !lost;
  const stats = () => ({ particles: alivePts, shown, debris: debris.filter((d) => d.m.visible).length, quality: gov.level, S });
  return { frame, cashTag, dispose, ok, stats, canvas };
}
