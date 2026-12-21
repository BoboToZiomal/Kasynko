/* Diabełskie Kasyno – oprawa Plinko w 3D (three.js, wspólny silnik efektów).
   Czysta prezentacja: trasę kulki (lewo/prawo na każdym rzędzie) i przegródkę losuje serwer; gra liczy, gdzie kulka
   jest w danej chwili (jak dotąd), a tu tylko to rysujemy:
   - kołki: metalowe słupki wystające z planszy (perspektywa, światło); uderzony kołek rozżarza się i gaśnie,
   - kulka: żarzący się węgielek z cieniem na planszy i smugą iskier (tryb pełny),
   - uderzenie: kilka iskier z kołka (tryb pełny),
   - przegródka: wybuch iskier i słup światła – tym większy, im większy mnożnik (poniżej 1× tylko szary pył).
   Płótno leży dokładnie na dawnym płótnie 2D (piksele CSS 1:1 w płaszczyźnie planszy). Bez WebGL / przy
   efektach wyłączonych – null (gra rysuje dawną planszę 2D). */
import * as THREE from '../../../vendor/three/three.module.min.js';
import { QualityGovernor } from '../quality.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';
/** Siła efektu przegródki 0…1 od mnożnika (1× → 0, 10× → 0,5, 100× → 1). */
export const powerOf = (m) => Math.max(0, Math.min(1, Math.log10(Math.max(1, m)) / 2));

const PVERT = `
attribute float aAge; attribute float aSize; attribute vec3 aCol;
uniform float uPr;
varying float vAge; varying vec3 vCol;
void main() {
  vAge = aAge; vCol = aCol;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aAge >= 1.0 ? 0.0 : aSize * (1.0 - 0.6 * aAge) * uPr;
}`;
const PFRAG = `
varying float vAge; varying vec3 vCol;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = smoothstep(1.0, 0.1, d) * (1.0 - smoothstep(0.45, 1.0, vAge));
  vec3 c = mix(vec3(1.0, 0.97, 0.85), vCol, smoothstep(0.0, 0.35, vAge));
  gl_FragColor = vec4(c * a, a);
}`;
// słup światła nad przegródką: pionowy gradient, addytywny
const BVERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const BFRAG = `uniform vec3 uCol; uniform float uA; varying vec2 vUv;
void main() { float a = uA * (1.0 - vUv.y) * (1.0 - vUv.y) * smoothstep(0.0, 0.35, 1.0 - abs(vUv.x - 0.5) * 2.0);
  gl_FragColor = vec4(uCol * a, a); }`;

/** { wrap: element .plinko-stage, base: dawne płótno 2D (pozycja i rozmiar) }. */
export function createPlinko({ wrap, base }) {
  if (level() === 'off') return null;
  LOADER()?.load?.()?.then((m) => m?.warm?.()).catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.className = 'pk-gl'; canvas.setAttribute('aria-hidden', 'true');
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
  const FOV = 18;
  const cam = new THREE.PerspectiveCamera(FOV, 1, 10, 10000);
  scene.add(new THREE.HemisphereLight(0xfff0e8, 0x301018, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(-0.5, 0.8, 1); scene.add(sun);

  // kołki (do 16 rzędów: 3 + … + 18 = 168)
  const MAXPEG = 200;
  const pegMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.35, roughness: 0.28 });
  let pegs = null;
  const pegKey = new Int32Array(MAXPEG), pegHot = new Float32Array(MAXPEG);
  const cBase = new THREE.Color(0xd9d2df), cHot = new THREE.Color(0xff6a2a), cTmp = new THREE.Color();
  // poświata rozżarzonych kołków (addytywne plamy, skala 0 = zgaszony)
  const halo = document.createElement('canvas'); halo.width = halo.height = 64;
  { const g = halo.getContext('2d'); const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,190,120,1)'); r.addColorStop(0.35, 'rgba(255,110,40,.55)'); r.addColorStop(1, 'rgba(255,60,20,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }
  const haloTex = new THREE.CanvasTexture(halo);
  const haloMat = new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const halos = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), haloMat, MAXPEG);
  halos.count = 0; halos.frustumCulled = false; scene.add(halos);
  const pegXY = new Float32Array(MAXPEG * 2);
  // kulki
  const MAXB = 24;
  const ballMat = new THREE.MeshStandardMaterial({ color: 0xff3b4f, emissive: 0x8a0a18, emissiveIntensity: 0.8, metalness: 0.1, roughness: 0.22 });
  const balls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 24, 16), ballMat, MAXB);
  balls.count = 0; balls.frustumCulled = false; scene.add(balls);
  // cienie kulek na planszy (miękkie plamy)
  const sh = document.createElement('canvas'); sh.width = sh.height = 64;
  { const g = sh.getContext('2d'); const r = g.createRadialGradient(32, 32, 2, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }
  const shTex = new THREE.CanvasTexture(sh);
  const shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false }), MAXB);
  shadows.count = 0; shadows.frustumCulled = false; shadows.renderOrder = -2; scene.add(shadows);

  // cząstki: smugi, iskry z kołków, wybuchy w przegródkach
  const MAXP = 900;
  const pos = new Float32Array(MAXP * 3), vel = new Float32Array(MAXP * 2), age = new Float32Array(MAXP).fill(1),
    life = new Float32Array(MAXP).fill(1), psize = new Float32Array(MAXP), col = new Float32Array(MAXP * 3), grav = new Float32Array(MAXP);
  const pgeo = new THREE.BufferGeometry();
  pgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pgeo.setAttribute('aAge', new THREE.BufferAttribute(age, 1));
  pgeo.setAttribute('aSize', new THREE.BufferAttribute(psize, 1));
  pgeo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  const pmat = new THREE.ShaderMaterial({ vertexShader: PVERT, fragmentShader: PFRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uPr: { value: 1 } } });
  const points = new THREE.Points(pgeo, pmat); points.frustumCulled = false; scene.add(points);
  let pNext = 0, alivePts = 0;
  const cap = () => Math.round(MAXP * (lite() ? 0.35 : 1) * gov.settings.particles);
  function emit(x, y, z, vx, vy, sz, lf, c, g = 900) {
    if (alivePts >= cap()) return;
    const i = pNext; pNext = (pNext + 1) % MAXP;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 2] = vx; vel[i * 2 + 1] = vy; age[i] = 0; life[i] = lf; psize[i] = sz; grav[i] = g;
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    alivePts++;
  }
  const GOLD = new THREE.Color(1, 0.72, 0.15), EMBER = new THREE.Color(1, 0.32, 0.08), ASH = new THREE.Color(0.45, 0.4, 0.42),
    HELL = new THREE.Color(0.85, 0.25, 1);

  // słupy światła nad przegródkami (pula 6)
  const beams = Array.from({ length: 6 }, () => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: BVERT, fragmentShader: BFRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uCol: { value: new THREE.Color() }, uA: { value: 0 } } }));
    m.visible = false; m.geometry.translate(0, 0.5, 0); scene.add(m);
    return { m, t: 1, dur: 1, h: 0 };
  });
  let beamNext = 0;

  let W = 0, H = 0, L = null, dead = false, lost = false, visible = true, last = 0;
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), SC = new THREE.Vector3();
  const QX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  const wx = (px) => px - W / 2, wy = (py) => H / 2 - py;

  function place() {
    // płótno 3D dokładnie na płótnie 2D (to samo miejsce i rozmiar)
    canvas.style.left = base.offsetLeft + 'px'; canvas.style.top = base.offsetTop + 'px';
    canvas.style.width = base.offsetWidth + 'px'; canvas.style.height = base.offsetHeight + 'px';
  }
  function size() {
    if (!L) return;
    W = L.width; H = L.height;
    const pr = Math.min(gov.settings.pixelRatio, lite() ? 1.5 : 2);
    renderer.setPixelRatio(pr); renderer.setSize(W, H, false);
    pmat.uniforms.uPr.value = pr;
    const D = (H / 2) / Math.tan((FOV * Math.PI) / 360);
    cam.aspect = W / H; cam.position.set(0, 0, D); cam.near = D * 0.3; cam.far = D * 3; cam.updateProjectionMatrix();
    place();
  }

  /** Nowa geometria planszy z gry (L: s, h, top, cx, width, height, n, pegR, ballR; pegX/pegY – pozycje kołków). */
  function layout(geom, pegX, pegY) {
    L = geom;
    size();
    if (pegs) { scene.remove(pegs); pegs.geometry.dispose(); }
    const len = L.pegR * 3.2;
    const g = new THREE.CylinderGeometry(L.pegR, L.pegR * 1.15, len, 14);
    g.translate(0, len / 2, 0);
    pegs = new THREE.InstancedMesh(g, pegMat, MAXPEG);
    pegs.frustumCulled = false;
    pegHot.fill(0); // także kołki usunięte przy zmniejszeniu liczby rzędów
    let k = 0;
    for (let r = 0; r < L.n; r++) for (let j = 0; j < r + 3; j++) {
      if (k >= MAXPEG) break;
      M4.compose(V.set(wx(pegX(r, j)), wy(pegY(r)), 0), QX, SC.set(1, 1, 1));
      pegs.setMatrixAt(k, M4); pegs.setColorAt(k, cBase);
      pegXY[k * 2] = wx(pegX(r, j)); pegXY[k * 2 + 1] = wy(pegY(r));
      halos.setMatrixAt(k, M4.makeScale(0, 0, 0));
      pegKey[k] = r * 100 + j; k++;
    }
    pegs.count = k; halos.count = k; halos.instanceMatrix.needsUpdate = true;
    scene.add(pegs);
    for (const b of beams) { b.m.visible = false; b.t = 1; }
  }

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; wrap.classList.remove('gl'); canvas.style.visibility = 'hidden'; });
  canvas.addEventListener('webglcontextrestored', () => { if (dead) return; lost = false; wrap.classList.add('gl'); canvas.style.visibility = ''; size(); });
  const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; }) : null;
  io?.observe(wrap);
  wrap.classList.add('fxx', 'gl');
  base.after(canvas);

  /** Uderzenie w kołek (r, j) w punkcie (px, py) płótna; t – 0…1 jak daleko w dół. */
  function hit(r, j, px, py, t) {
    if (dead || lite()) return;
    const n = 3 + Math.round(t * 3);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, sp = 60 + Math.random() * 120;
      emit(wx(px), wy(py), L.pegR * 2, Math.cos(a) * sp, -Math.sin(a) * sp, (3 + Math.random() * 3) * Math.max(1, L.ballR / 7), 0.35 + Math.random() * 0.2, t > 0.6 ? EMBER : GOLD);
    }
  }

  /** Kulka w przegródce: px – środek przegródki na płótnie, m – mnożnik. */
  function land(px, m) {
    if (dead) return;
    const f = powerOf(m), x = wx(px), y = -H / 2 + L.ballR;
    const k = lite() ? 0.35 : 1;
    if (m < 1) {                                            // przegrana część stawki: szary pył
      for (let i = 0; i < Math.round(6 * k + 2); i++) emit(x + (Math.random() - 0.5) * L.s * 0.5, y, 4, (Math.random() - 0.5) * 60, 30 + Math.random() * 60, 4, 0.5, ASH, 200);
      return;
    }
    const c = m >= 100 ? HELL : m >= 10 ? EMBER : GOLD;
    const n = Math.round((10 + 140 * f) * k * gov.settings.particles);
    for (let i = 0; i < n; i++) {
      const a = Math.PI / 2 + (Math.random() - 0.5) * (1.2 + f), sp = (120 + Math.random() * 260) * (0.7 + f);
      emit(x + (Math.random() - 0.5) * L.s * 0.6, y, 6, Math.cos(a) * sp, Math.sin(a) * sp, (4 + Math.random() * 5) * (1 + f) * Math.max(1, L.ballR / 8), 0.5 + Math.random() * 0.5 + f * 0.4, c);
    }
    if (m >= 2) {                                           // słup światła – wysokość i czas wg mnożnika
      const b = beams[beamNext]; beamNext = (beamNext + 1) % beams.length;
      b.m.visible = true; b.t = 0; b.dur = 0.6 + f * 0.9; b.h = H * (0.25 + 0.75 * f);
      b.m.position.set(x, -H / 2, 2);
      b.m.scale.set(L.s * (0.9 + f * 0.8), b.h, 1);
      b.m.material.uniforms.uCol.value.copy(c);
    }
  }

  /** Klatka: list – kulki [{x, y}] w pikselach płótna, glow – Map(kluczKołka → czas uderzenia), now – performance.now(). */
  function draw(list, glow, now) {
    if (dead || !L) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now;
    gov.tick(dt);
    if (lost || !W) return;
    // kołki: rozżarzenie po uderzeniu (gaśnie w ~0,5 s)
    if (pegs) {
      let dirty = false;
      for (let k = 0; k < pegs.count; k++) {
        const g = glow.get(pegKey[k]);
        const a = g ? Math.max(0, 1 - (now - g) / 520) : 0;
        if (g !== undefined && a === 0) glow.delete(pegKey[k]);
        if (a !== pegHot[k]) {
          pegHot[k] = a; pegs.setColorAt(k, cTmp.copy(cBase).lerp(cHot, a).multiplyScalar(1 + a * 1.4)); dirty = true;
          const hs = a > 0 ? L.pegR * (4 + 5 * a) : 0;
          M4.compose(V.set(pegXY[k * 2], pegXY[k * 2 + 1], L.pegR * 3.3), Q.identity(), SC.set(hs, hs, 1)); halos.setMatrixAt(k, M4);
        }
      }
      if (dirty) { pegs.instanceColor.needsUpdate = true; halos.instanceMatrix.needsUpdate = true; }
    }
    // kulki i ich cienie; smuga w trybie pełnym
    const n = Math.min(list.length, MAXB), R = L.ballR, z = L.pegR * 1.6;
    for (let i = 0; i < n; i++) {
      const p = list[i];
      M4.compose(V.set(wx(p.x), wy(p.y), z), Q.identity(), SC.set(R, R, R)); balls.setMatrixAt(i, M4);
      M4.compose(V.set(wx(p.x) + R * 0.35, wy(p.y) - R * 0.5, 0.5), Q, SC.set(R * 2.6, R * 2.2, 1)); shadows.setMatrixAt(i, M4);
      if (!lite() && Math.random() < 0.7) emit(wx(p.x) + (Math.random() - 0.5) * R * 0.6, wy(p.y) + (Math.random() - 0.5) * R * 0.6, z - 2, (Math.random() - 0.5) * 20, 10 + Math.random() * 20, R * (0.7 + Math.random() * 0.5), 0.28, EMBER, 0);
    }
    balls.count = n; shadows.count = n;
    balls.instanceMatrix.needsUpdate = true; shadows.instanceMatrix.needsUpdate = true;
    // cząstki
    alivePts = 0;
    for (let i = 0; i < MAXP; i++) {
      if (age[i] >= 1) continue;
      age[i] = Math.min(1, age[i] + dt / life[i]);
      if (age[i] >= 1) continue;
      alivePts++;
      vel[i * 2] *= 1 - 1.2 * dt; vel[i * 2 + 1] = vel[i * 2 + 1] * (1 - 1.2 * dt) - grav[i] * dt;
      pos[i * 3] += vel[i * 2] * dt; pos[i * 3 + 1] += vel[i * 2 + 1] * dt;
    }
    pgeo.attributes.position.needsUpdate = true; pgeo.attributes.aAge.needsUpdate = true;
    pgeo.attributes.aSize.needsUpdate = true; pgeo.attributes.aCol.needsUpdate = true;
    for (const b of beams) {
      if (!b.m.visible) continue;
      b.t += dt / b.dur;
      if (b.t >= 1) { b.m.visible = false; continue; }
      b.m.material.uniforms.uA.value = (b.t < 0.15 ? b.t / 0.15 : 1 - (b.t - 0.15) / 0.85) * 0.85;
    }
    // Poza ekranem wygaszamy efekty i zostawiamy gotową ostatnią klatkę.
    if (visible || (!n && !busy())) renderer.render(scene, cam);
  }
  /** Czy trzeba jeszcze rysować (cząstki, słupy, rozżarzone kołki), choć kulek już nie ma. */
  const busy = () => alivePts > 0 || beams.some((b) => b.m.visible) || pegHot.some((v) => v > 0);

  function dispose() {
    dead = true;
    io?.disconnect();
    renderer.forceContextLoss?.();       // najpierw kontekst (po odzyskaniu stare bufory należą do poprzedniego)
    scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isInstancedMesh) o.geometry?.dispose?.(); });
    pegMat.dispose(); ballMat.dispose(); pmat.dispose(); shTex.dispose(); haloTex.dispose(); haloMat.dispose(); beams.forEach((b) => b.m.material.dispose());
    renderer.dispose();
    canvas.remove(); wrap.classList.remove('gl', 'fxx');
  }
  const ok = () => !dead && !lost;
  const stats = () => ({ pegs: pegs?.count ?? 0, particles: alivePts, balls: balls.count, beams: beams.filter((b) => b.m.visible).length, hot: pegHot.filter((v) => v > 0).length, quality: gov.level });
  return { layout, place, draw, hit, land, busy, ok, dispose, stats, canvas };
}
