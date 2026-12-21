/* Drezdenko kontra Chybice – NOCNA USTAWKA (scena bonusu / darmowych spinów).
   Dokładane do miasteczka, gdy zaczyna się bitka: płonące beczki przy zawodnikach (i ognisko na środku, gdy środek
   sceny jest widoczny – telefon), girlanda żarówek między latarniami, publiczność, która schodzi się z boków
   i wiwatuje przy wygranych. k = 0 – zwykła scena (nic nie jest rysowane), 1 – pełna ustawka.
   Wydajność: ogień, iskry i poświata żarówek to jedna chmura punktów; publiczność i żarówki – InstancedMesh.
   Ogień „żyje” płynnie (cząsteczki, łagodne falowanie światła) – bez migania. Czysta prezentacja. */
import * as THREE from '../../vendor/three/three.module.min.js';

const N_PEOPLE = 26, N_BULBS = 26, CAP = 520;
const FIRE = [[1, 0.9, 0.45], [1, 0.55, 0.12], [0.85, 0.18, 0.04]];
const BULB = ['#ff4a3a', '#ffd23d', '#4cd964', '#5ab4ff', '#ff9a1e', '#ff5ad2'];
const JACKETS = ['#2b2f3a', '#3a2a22', '#20303a', '#3b3b3b', '#4a1f24', '#1f3a2a', '#2c2440', '#3a3320', '#5a2a1a'];
const sm = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

export function createUstawka({ reduced = false } = {}) {
  const root = new THREE.Group();
  root.visible = false;
  const state = { k: 0 };
  let t = 0, center = false, pxScale = 500, partQ = 1, lightsOn = true;
  const R = (() => { let a = 1234567; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();

  // ── beczki z ogniem ──
  const rust = new THREE.MeshLambertMaterial({ color: '#5a2e1c' }), band = new THREE.MeshLambertMaterial({ color: '#2a1810' });
  const glowTop = new THREE.MeshBasicMaterial({ color: '#ff8a2a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  function barrel() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.15, 0.42, 18, 1, true), rust); body.position.y = 0.21;
    rust.side = THREE.DoubleSide;
    for (const y of [0.08, 0.34]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.158, 0.012, 6, 24), band); r.rotation.x = Math.PI / 2; r.position.y = y; g.add(r); }
    const top = new THREE.Mesh(new THREE.CircleGeometry(0.15, 18), glowTop); top.rotation.x = -Math.PI / 2; top.position.y = 0.4;
    g.add(body, top);
    g.traverse((o) => { if (o.isMesh && o !== top) o.castShadow = true; });
    return g;
  }
  // ognisko na środku: polana w stożek
  function campfire() {
    const g = new THREE.Group(), wood = new THREE.MeshLambertMaterial({ color: '#4a2c16' });
    for (let i = 0; i < 6; i++) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.42, 6), wood);
      const a = (i / 6) * Math.PI * 2; l.position.set(Math.cos(a) * 0.08, 0.15, Math.sin(a) * 0.08);
      l.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); g.add(l);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.04, 6, 14), new THREE.MeshLambertMaterial({ color: '#555259' })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.03; g.add(ring);
    return g;
  }
  const fires = [
    { obj: barrel(), base: 0.42, light: new THREE.PointLight('#ff7a2a', 0, 3.6, 1.5) },
    { obj: barrel(), base: 0.42, light: new THREE.PointLight('#ff7a2a', 0, 3.6, 1.5) },
    { obj: campfire(), base: 0.12, light: null },
  ];
  fires.forEach((f, i) => { root.add(f.obj); if (f.light) { f.light.position.set(0, 0.75, 0.05); f.obj.add(f.light); } f.ph = i * 1.7; });

  // ── girlanda żarówek ──
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.026, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), N_BULBS);
  bulbs.frustumCulled = false; root.add(bulbs);
  const bulbCol = BULB.map((c) => new THREE.Color(c)), bulbPos = Array.from({ length: N_BULBS }, () => new THREE.Vector3());
  const wireGeo = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 40 }, () => new THREE.Vector3()));
  const wire = new THREE.Line(wireGeo, new THREE.LineBasicMaterial({ color: '#15120f' }));
  wire.frustumCulled = false; root.add(wire);

  // ── publiczność: wspólne geometrie ubrań, głów i twarzy ──
  const pMat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const bodies = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.115, 0.3, 4, 10), pMat, N_PEOPLE);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 14, 10), pMat, N_PEOPLE);
  const armG = new THREE.CapsuleGeometry(0.034, 0.24, 3, 6); armG.translate(0, -0.14, 0);
  const arms = new THREE.InstancedMesh(armG, pMat, N_PEOPLE * 2);
  const caps = new THREE.InstancedMesh(new THREE.SphereGeometry(.111,12,8,0,Math.PI*2,0,1.34),pMat,N_PEOPLE);
  const faces = new THREE.InstancedMesh(new THREE.SphereGeometry(1,8,6),new THREE.MeshLambertMaterial({color:'#201721'}),N_PEOPLE*3);
  const scarves = new THREE.InstancedMesh(new THREE.CylinderGeometry(.113,.122,.055,12),pMat,N_PEOPLE);
  const crowd = [bodies, heads, arms, caps, faces, scarves];
  const people = [];
  for (let i = 0; i < N_PEOPLE; i++) {
    const p = { u: R(), z: -1.45 - R() * 0.95, s: 0.82 + R() * 0.22, ph: R() * 6.28, delay: R() * 0.45, c: 0, cs: 0, ce: 0, x: 0, side: 1 };
    const jc = new THREE.Color(JACKETS[Math.floor(R() * JACKETS.length)]);
    bodies.setColorAt(i, jc); arms.setColorAt(i * 2, jc); arms.setColorAt(i * 2 + 1, jc);
    heads.setColorAt(i, new THREE.Color().setHSL(0.06, 0.38, 0.32 + R() * 0.16));
    caps.setColorAt(i,new THREE.Color(['#203048','#732334','#3b281a','#df9852','#406147'][i%5]));
    scarves.setColorAt(i,new THREE.Color(i%2 ? '#f5ae46' : '#7bcb7e'));
    people.push(p);
  }
  for (const m of crowd) { m.frustumCulled = false; m.castShadow = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(m); }

  // ── ogień, iskry, poświata żarówek: jedna chmura punktów ──
  const pg = new THREE.BufferGeometry();
  const aPos = new Float32Array(CAP * 3), aCol = new Float32Array(CAP * 3), aA = new Float32Array(CAP), aS = new Float32Array(CAP);
  pg.setAttribute('position', new THREE.BufferAttribute(aPos, 3).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('color', new THREE.BufferAttribute(aCol, 3).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aA', new THREE.BufferAttribute(aA, 1).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aS', new THREE.BufferAttribute(aS, 1).setUsage(THREE.DynamicDrawUsage));
  const uScale = { value: 500 };
  const pts = new THREE.Points(pg, new THREE.ShaderMaterial({
    uniforms: { uScale },
    vertexShader: `uniform float uScale; attribute float aA, aS; attribute vec3 color; varying vec3 vC; varying float vA;
      void main(){ vC = color; vA = aA; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aS * uScale / max(0.2, -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vC; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC, a * a * vA); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  pts.frustumCulled = false; pts.renderOrder = 5; root.add(pts);
  const flames = [];   // {fi, x, y, z, vx, vy, life, max, ember}
  let acc = 0;

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
  let L = -2, Rx = 2, scr = (x) => x;
  const T = { bx: 0.4, bz: -0.3, bs: 1.15, c0: 0.55, c1: 0.5, z0: -1.4, z1: 0.7, ps: 1.4 };   // układ na komputerze

  function layout(o) {
    L = o.L; Rx = o.R; scr = o.scr; center = !!o.center;
    if (o.pxScale) pxScale = o.pxScale;
    uScale.value = pxScale;
    // komputer: zawodnicy stoją przy krawędziach sceny, więc beczki tuż za nimi, wysunięte ku brzegom (ogień widać nad ramieniem)
    const bx = center ? 0.52 : T.bx, bz = center ? -0.55 : T.bz;
    fires[0].obj.position.set(scr(L - bx, bz), 0, bz);
    fires[1].obj.position.set(scr(Rx + bx, bz), 0, bz);
    for (const f of fires.slice(0, 2)) f.obj.scale.setScalar(center ? 1 : T.bs);
    fires[2].obj.position.set(scr((L + Rx) / 2, -0.9), 0, -0.9);
    fires[2].obj.visible = center;
    // publiczność: komputer – wokół zawodników (środek zasłania plansza), telefon – cała szerokość
    const spans = center ? [[L - 1.25, Rx + 1.25]] : [[L - T.c0, L + T.c1], [Rx - T.c1, Rx + T.c0]];
    const tot = spans.reduce((a, [x0, x1]) => a + x1 - x0, 0);
    people.forEach((p) => {
      p.zz = center ? p.z : T.z0 - (p.z + 1.45) / 0.95 * T.z1; p.ss = center ? p.s : p.s * T.ps;
      let u = p.u * tot, sx = spans[0][0];
      for (const [x0, x1] of spans) { if (u <= x1 - x0) { sx = x0 + u; break; } u -= x1 - x0; }
      p.x = scr(sx, p.zz); p.side = sx < (L + Rx) / 2 ? -1 : 1;
    });
    // girlanda: między latarniami, nad zawodnikami
    const a = new THREE.Vector3(scr(L - 0.72, -1.35) + 0.42, 2.02, -1.3), b = new THREE.Vector3(scr(Rx + 0.72, -1.35) - 0.42, 2.02, -1.3);
    const at = (u) => new THREE.Vector3(a.x + (b.x - a.x) * u, a.y - Math.sin(u * Math.PI) * 0.32, a.z);
    const wp = wireGeo.attributes.position;
    for (let i = 0; i < 40; i++) { const v = at(i / 39); wp.setXYZ(i, v.x, v.y, v.z); }
    wp.needsUpdate = true;
    bulbPos.forEach((v, i) => v.copy(at((i + 0.5) / N_BULBS)).add(_p.set(0, -0.035, 0)));
  }

  function spawn(fi, ember) {
    if (flames.length >= CAP - N_BULBS) return;
    const f = fires[fi], o = f.obj.position, max = ember ? 1.4 + R() * 1.2 : 0.45 + R() * 0.4, r = fi === 2 ? 0.09 : 0.1;
    flames.push({ fi, x: o.x + (R() - 0.5) * r * 2, y: f.base, z: o.z + (R() - 0.5) * r * 1.2, vx: (R() - 0.5) * 0.08, vy: ember ? 0.45 + R() * 0.4 : 0.55 + R() * 0.35, life: max, max, ember, s: ember ? 0.03 : (fi === 2 ? 0.26 : 0.3) * (0.7 + R() * 0.5) });
  }

  function update(dt) {
    t += dt;
    const k = state.k;
    root.visible = k > 0.002 || flames.length > 0;
    if (!root.visible) return;
    // ogień: cząsteczki rosną z beczek, kurczą się i czerwienieją; iskry lecą wyżej
    const rate = (reduced ? 40 : 80) * k * (0.5 + 0.5 * partQ);   // mniej płomieni przy niższej jakości
    acc += rate * dt;
    while (acc >= 1) { acc--; const fi = center ? Math.floor(R() * 3) : Math.floor(R() * 2); spawn(fi, R() < 0.16); }
    for (let i = flames.length - 1; i >= 0; i--) {
      const f = flames[i];
      f.life -= dt;
      if (f.life <= 0) { flames[i] = flames[flames.length - 1]; flames.pop(); continue; }
      f.vx += Math.sin(t * 3 + f.y * 9) * 0.25 * dt;
      f.x += f.vx * dt; f.y += f.vy * dt;
    }
    let n = 0;
    for (const f of flames) {
      const u = f.life / f.max, c = f.ember ? FIRE[1] : u > 0.6 ? FIRE[0] : u > 0.3 ? FIRE[1] : FIRE[2];
      aPos[n * 3] = f.x; aPos[n * 3 + 1] = f.y; aPos[n * 3 + 2] = f.z;
      aCol[n * 3] = c[0]; aCol[n * 3 + 1] = c[1]; aCol[n * 3 + 2] = c[2];
      aA[n] = (f.ember ? u : Math.sin(u * Math.PI) * 0.9) * Math.min(1, k * 1.5);
      aS[n] = f.ember ? f.s : f.s * (0.35 + 0.65 * u);
      n++;
    }
    // żarówki zapalają się po kolei
    for (let i = 0; i < N_BULBS; i++) {
      const on = sm((k * 1.4 - (i / N_BULBS) * 0.4) / 0.6);
      bulbs.setMatrixAt(i, _m.compose(bulbPos[i], _q.identity(), _s.setScalar(on > 0 ? 1 : 0.001)));
      _c.copy(bulbCol[i % bulbCol.length]).multiplyScalar(0.25 + 0.75 * on);
      bulbs.setColorAt(i, _c);
      const v = bulbPos[i];
      aPos[n * 3] = v.x; aPos[n * 3 + 1] = v.y; aPos[n * 3 + 2] = v.z;
      aCol[n * 3] = _c.r; aCol[n * 3 + 1] = _c.g; aCol[n * 3 + 2] = _c.b;
      aA[n] = 0.5 * on; aS[n] = 0.17; n++;
    }
    bulbs.instanceMatrix.needsUpdate = true; bulbs.instanceColor.needsUpdate = true;
    wire.visible = k > 0.05;
    pg.setDrawRange(0, n);
    for (const a of ['position', 'color', 'aA', 'aS']) pg.attributes[a].needsUpdate = true;
    // światło ognia: łagodne falowanie (suma wolnych sinusów, bez migania)
    fires.forEach((f) => {
      const w = reduced ? 1 : 0.88 + 0.07 * Math.sin(t * 5.3 + f.ph) + 0.05 * Math.sin(t * 8.1 + f.ph * 2);
      if (f.light) { f.light.visible = lightsOn; f.light.intensity = 3.2 * k * w; }
    });
    glowTop.opacity = 0.85 * k;
    // publiczność: schodzi się z boków (k), lekko się kołysze, przy wiwatach ręce w górę
    for (let i = 0; i < N_PEOPLE; i++) {
      const p = people[i], walk = sm((k * 1.5 - p.delay) / 1);
      const target = t >= p.cs && t < p.ce ? 1 : 0;
      p.c += (target - p.c) * Math.min(1, dt * 7);
      const bob = (1 - walk) * Math.abs(Math.sin(t * 9 + p.ph)) * 0.05 + 0.012 * Math.sin(t * 2.1 + p.ph) + p.c * Math.abs(Math.sin(t * 7 + p.ph)) * 0.04;
      const x = p.x + p.side * 4.5 * (1 - walk), y = bob, s = p.ss, z = p.zz;
      const vis = walk > 0.001 ? s : 0.0001;
      bodies.setMatrixAt(i, _m.compose(_p.set(x, y + 0.27 * s, z), _q.identity(), _s.setScalar(vis)));
      heads.setMatrixAt(i, _m.compose(_p.set(x, y + 0.6 * s, z), _q.identity(), _s.setScalar(vis)));
      const yaw = -.35*Math.tanh(x) + (reduced ? 0 : .15*Math.sin(t*1.6+p.ph));
      caps.setMatrixAt(i,_m.compose(_p.set(x,y+.6*s,z),_q.identity(),_s.set(vis,vis*(1+i%3*.15),vis)));
      scarves.setMatrixAt(i,_m.compose(_p.set(x,y+.514*s,z),_q.identity(),_s.setScalar(vis)));
      for (let j=-1;j<=1;j++) {
        const a = yaw + j*.38;
        const open = j ? .016 : .006+p.c*.015;
        faces.setMatrixAt(i*3+j+1,_m.compose(_p.set(x+Math.sin(a)*.098*s,y+(j ? .596 : .56)*s,z+Math.cos(a)*.098*s),
          _q.setFromEuler(_e.set(0,a,0)),_s.set((j ? .011 : .022)*vis,open*vis,.009*vis)));
      }
      for (const sd of [-1, 1]) {
        const ang = 0.22 + p.c * (2.35 + 0.25 * Math.sin(t * 9 + p.ph + sd));
        _e.set(0, 0, sd * ang); _q.setFromEuler(_e);
        arms.setMatrixAt(i * 2 + (sd > 0 ? 1 : 0), _m.compose(_p.set(x + sd * 0.125 * s, y + 0.46 * s, z), _q, _s.setScalar(vis)));
      }
    }
    for (const m of crowd) m.instanceMatrix.needsUpdate = true;
  }

  /** Wiwaty: część publiczności podnosi ręce (siła 0–1, czas w s). */
  function cheer(strength = 1, dur = 1.6) {
    for (const p of people) if (R() < 0.35 + 0.6 * strength) { p.cs = t + R() * 0.3; p.ce = p.cs + dur * (0.7 + R() * 0.5); }
  }

  /** Jakość (z automatycznego dostosowania): particles – mnożnik cząsteczek, lights – światła ognia (każde światło
      podnosi koszt wszystkich materiałów, więc na niskiej jakości ogień świeci tylko cząsteczkami i ciepłym tłem). */
  function setQuality({ particles = 1, lights = true } = {}) { partQ = particles; lightsOn = lights; }

  return {
    root, state, layout, update, cheer, setQuality, tune: T,
    /** Piksele na jednostkę świata w odległości 1 (rozmiar cząsteczek ognia). */
    px(v) { uScale.value = v; },
    lights: fires.filter((f) => f.light).map((f) => f.light),
    stats: () => ({ k: state.k, particles: flames.length, people: N_PEOPLE }),
    dispose() {
      root.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        ms.forEach((m) => m.dispose());
      });
    },
  };
}
