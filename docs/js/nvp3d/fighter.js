/* Drezdenko kontra Chybice – zawodnicy.
   1) Model .glb (assets/nvp/mietek.glb, rysiek.glb) z klipami: idle, taunt, punch, hit, dodge, ko, victory, cheer.
   2) Gdy pliku brak: postać zastępcza – chibi z gładkich brył (kapsuły tej samej grubości, bez kulek w stawach)
      i proste animacje proceduralne o tych samych nazwach.
   Oba rodzaje mają to samo API: play(nazwa, {fade, then, hold}) → czas klipu [s], update(dt), setDim(k), object.
   Postać stoi stopami w (0,0,0), patrzy w +z, ma wysokość 1. */
import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/addons/BufferGeometryUtils.js';

export const CLIPS = ['idle', 'taunt', 'punch', 'hit', 'dodge', 'ko', 'victory', 'cheer', 'dance', 'despair'];
/** Gdy model .glb nie ma klipu – zastępczy (taniec → radość, rozpacz → zwykłe stanie). */
const FALLBACK = { dance: 'cheer', despair: 'idle' };
const LOOP = new Set(['idle', 'dance', 'despair']);   // klipy w pętli – grają, dopóki nie przyjdzie następny

// ───────── wygląd zawodników ─────────
export const LOOKS = {
  D: { name: 'Menelach', suit: '#2f8a4a', suit2: '#1f5e32', stripe: '#f2f2f2', pants: '#1f5e32', shoe: '#e8e8e8', hat: 'cap', hatCol: '#6b6f78', weapon: '#2f6fd6', saw: true, stache: false, stubble: true, accent: '#9be27a' },
  C: { name: 'Binek', suit: '#d9731f', suit2: '#8a4410', stripe: null, pants: '#5a3a20', shoe: '#3a2a1a', hat: 'ushanka', hatCol: '#7a5a3a', weapon: '#d4142e', patch: true, stache: true, stubble: false, accent: '#ffb23d' },
};

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0, ...o });
/** Kapsuła wisząca z punktu obrotu w dół (górny środek zaokrąglenia = pivot). */
function limb(r, len, mat) {
  const g = new THREE.CapsuleGeometry(r, len, 6, 14);
  g.translate(0, -len / 2, 0);
  return new THREE.Mesh(g, mat);
}
function mesh(geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); return m;
}
/** Łączy statyczne dzieci grupy (bez podgrup) w jedną siatkę na materiał – mniej wywołań rysowania. */
function bake(group) {
  const kids = group.children.filter((c) => c.isMesh && !c.userData.keep);
  const byMat = new Map();
  for (const m of kids) {
    m.updateMatrix();
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.applyMatrix4(m.matrix);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!byMat.has(m.material)) byMat.set(m.material, []);
    byMat.get(m.material).push(g);
    group.remove(m);
  }
  for (const [mat, gs] of byMat) { const mm = new THREE.Mesh(mergeGeometries(gs, false), mat); mm.castShadow = true; group.add(mm); }
}

// Wzór kaszkietu i futerko uszanki. Mała mapa z mipmapami także do portretów bębnów.
function hatFabric(tweed) {
  const size = 128, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const row = (x & 8) ? y + x : y - x;
      const grain = Math.sin(x * 47 + y * 31 + x * y * 0.13);
      const shade = tweed ? 195 + 40 * Math.sin(row * Math.PI / 3.2) + 18 * grain : 200 + 55 * grain;
      data.set([shade, shade, shade, 255], (y * size + x) * 4);
    }
  }
  const map = new THREE.DataTexture(data, size, size);
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

/** Buduje postać zastępczą. Zwraca { root, bones, materials }. */
function buildChibi(look) {
  const mats = {
    skin: std('#f1ae81'), nose: std('#e78063'), suit: std(look.suit, { roughness: 0.53 }), suit2: std(look.suit2), pants: std(look.pants), shoe: std(look.shoe, { roughness: 0.5 }),
    hat: std(look.hatCol, { roughness: 0.9, map: hatFabric(look.hat === 'cap') }), dark: std('#1a1210', { roughness: 0.4 }), blush: std('#e0707a', { transparent: true, opacity: 0.55 }),
    mouth: std('#7a2a1a'), weapon: std(look.weapon, { roughness: 0.5 }), white: std(look.stripe || '#f2f2f2'),
    stache: std('#5a3a1a', { roughness: 0.95 }), stubble: std('#6a5a4a', { transparent: true, opacity: 0.45, roughness: 1 }),
  };
  if (look.saw) Object.assign(mats, { saw: std('#f4c20d', { roughness: 0.45 }), steel: std('#c4cad2', { roughness: 0.35, metalness: 0.3 }), grip: std('#26262b', { roughness: 0.85 }) });
  if (look.patch) mats.patch = std('#111014', { roughness: 0.6 });
  const B = { eyes: [], saw: !!look.saw };
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body); B.body = body;            // przesunięcia/obroty całej postaci (skok, upadek)
  const hips = new THREE.Group(); hips.position.y = 0.3; body.add(hips); B.hips = hips;
  // nogi
  for (const s of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(s * 0.068, 0, 0); hips.add(leg);
    leg.add(limb(0.056, 0.1, mats.pants));
    if (look.stripe) { const st = limb(0.012, 0.1, mats.white); st.position.x = s * 0.05; leg.add(st); }
    bake(leg);
    const knee = new THREE.Group(); knee.position.y = -0.12; leg.add(knee);
    knee.add(limb(0.052, 0.08, mats.pants));
    if (look.stripe) { const st = limb(0.012, 0.08, mats.white); st.position.x = s * 0.047; knee.add(st); }
    const foot = new THREE.Group();
    foot.position.y = -0.14;
    knee.add(foot);
    B[s < 0 ? 'footL' : 'footR'] = foot;
    foot.add(mesh(new THREE.SphereGeometry(1, 16, 10), mats.shoe, 0, 0, 0.03, 0.062, 0.04, 0.095));
    foot.add(mesh(new THREE.SphereGeometry(1, 12, 6), mats.dark, 0, -0.022, 0.032, 0.063, 0.017, 0.094));
    // Przeszycia cholewki i sznurówki na podbiciu.
    foot.add(mesh(new THREE.CylinderGeometry(0.055, 0.058, 0.023, 12), mats.shoe, 0, 0.035, 0));
    for (const z of [0.062, 0.082]) {
      const lace = mesh(new THREE.CapsuleGeometry(0.0045, 0.054, 2, 6), look.stripe ? mats.suit2 : mats.suit, 0, 0.036, z);
      lace.rotation.z = Math.PI / 2;
      foot.add(lace);
    }
    bake(foot);
    bake(knee);
    B[s < 0 ? 'legL' : 'legR'] = leg; B[s < 0 ? 'kneeL' : 'kneeR'] = knee;
  }
  // tułów (lathe: gruszka), obrót od bioder
  const spine = new THREE.Group(); hips.add(spine); B.spine = spine;
  // Odmienny profil sylwetek – dres ze ściągaczem i cztery wypukłe panele puchówki.
  const profile = look.stripe
    ? [[0, -0.07], [0.105, -0.06], [0.135, -0.01], [0.148, 0.07], [0.143, 0.15], [0.125, 0.22], [0.08, 0.255], [0, 0.265]]
    : [[0, -0.07], [0.122, -0.055], [0.155, -0.03], [0.152, 0.018], [0.143, 0.025],
      [0.163, 0.037], [0.164, 0.08], [0.15, 0.09], [0.157, 0.1], [0.153, 0.146], [0.138, 0.155],
      [0.15, 0.164], [0.143, 0.2], [0.104, 0.245], [0, 0.26]];
  const prof = profile.map(([x, y]) => new THREE.Vector2(x, y));
  const torso = mesh(new THREE.LatheGeometry(prof, 24), mats.suit, 0, 0, 0, 1, 1, 0.82);
  spine.add(torso);
  if (look.stripe) {   // dres: zamek i białe lampasy po bokach
    spine.add(mesh(new THREE.BoxGeometry(0.012, 0.25, 0.01), mats.white, 0, 0.1, 0.118));
    for (const s of [-1, 1]) spine.add(mesh(new THREE.BoxGeometry(0.014, 0.2, 0.06), mats.white, s * 0.142, 0.07, 0));
  } else {             // kurtka: guziki i ciemniejsze kieszenie
    for (const [y, z] of [[0.185, 0.12], [0.121, 0.127], [0.055, 0.134], [-0.015, 0.126]]) {
      spine.add(mesh(new THREE.SphereGeometry(0.011, 8, 6), mats.dark, 0, y, z));
    }
    for (const s of [-1, 1]) {
      const pocket = mesh(new THREE.BoxGeometry(0.063, 0.014, 0.012), mats.suit2, s * 0.084, 0.052, 0.116);
      pocket.rotation.set(0, s * 0.48, s * 0.45); spine.add(pocket);
    }
  }
  spine.add(mesh(new THREE.CylinderGeometry(0.105, 0.14, 0.05, 20), mats.suit2, 0, -0.055, 0, 1, 1, 0.82));   // pasek / ściągacz
  // Kołnierz i stebnowanie kurtki.
  const collar = mesh(new THREE.TorusGeometry(0.083, 0.023, 6, 20), mats.suit2, 0, 0.239, 0);
  collar.rotation.x = Math.PI / 2;
  spine.add(collar);
  if (!look.stripe) {
    for (const [y, r] of [[0.025, 0.148], [0.09, 0.152], [0.155, 0.142]]) {
      const seam = mesh(new THREE.TorusGeometry(r, 0.005, 5, 24), mats.suit2, 0, y, 0, 1, 0.82, 1);
      seam.rotation.x = Math.PI / 2;
      spine.add(seam);
    }
  }
  bake(spine);
  // ręce: ramię i przedramię jako kapsuły tej samej grubości (płynne zgięcie, bez kulek)
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * 0.125, 0.2, 0); spine.add(sh);
    sh.add(limb(0.046, 0.085, mats.suit));
    if (look.stripe) { const st = limb(0.011, 0.085, mats.white); st.position.x = s * 0.04; sh.add(st); }
    if (!look.stripe) {
      for (const y of [0, -0.067]) sh.add(mesh(new THREE.SphereGeometry(1, 12, 8), mats.suit, 0, y, 0, 0.061, 0.055, 0.06));
    }
    bake(sh);
    const el = new THREE.Group(); el.position.y = -0.125; sh.add(el);
    el.add(limb(0.044, 0.07, mats.suit));
    el.add(mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.02, 14), mats.suit2, 0, -0.1, 0));     // mankiet
    el.add(mesh(new THREE.SphereGeometry(1, 14, 10), mats.skin, 0, -0.135, 0.004, 0.05, 0.055, 0.048));
    if (!look.stripe) el.add(limb(0.054, 0.052, mats.suit));
    // Kciuk od strony tułowia i zagięte palce na rękojeści.
    el.add(mesh(new THREE.SphereGeometry(1, 10, 6), mats.skin, -s * 0.035, -0.136, 0.031, 0.023, 0.031, 0.023));
    for (let i = -1; i <= 1; i++) {
      el.add(mesh(new THREE.SphereGeometry(1, 8, 6), mats.skin, s * 0.027, -0.141 + i * 0.021, 0.024, 0.022, 0.014, 0.02));
    }
    bake(el);
    B[s < 0 ? 'armL' : 'armR'] = sh; B[s < 0 ? 'elbowL' : 'elbowR'] = el;
  }
  // w prawej ręce: piła mechaniczna (Menelach) albo klapek
  if (look.saw) {
    // układ piły: uchwyt tylny w pięści (0,0,0), korpus i prowadnica łańcucha do przodu (+z)
    const w = new THREE.Group();
    const rear = mesh(new THREE.TorusGeometry(0.056, 0.013, 8, 18), mats.grip); rear.rotation.y = Math.PI / 2; w.add(rear);   // uchwyt tylny wokół pięści
    w.add(mesh(new THREE.BoxGeometry(0.088, 0.096, 0.13), mats.saw, 0, 0.005, 0.11));                                          // korpus
    w.add(mesh(new THREE.BoxGeometry(0.078, 0.022, 0.112), mats.grip, 0, 0.062, 0.105));                                       // pokrywa silnika
    for (const z of [0.07, 0.095, 0.12, 0.145]) w.add(mesh(new THREE.BoxGeometry(0.092, 0.05, 0.006), mats.grip, 0, -0.005, z)); // żeberka
    w.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.012, 16), mats.grip, 0.048, 0.005, 0.1, 1, 1, 1));                      // rozrusznik
    w.children.at(-1).rotation.z = Math.PI / 2;
    const front = mesh(new THREE.TorusGeometry(0.078, 0.011, 8, 20, Math.PI), mats.grip, 0, 0.005, 0.15); w.add(front);           // uchwyt przedni (kabłąk)
    // prowadnica z łańcuchem i zębami
    w.add(mesh(new THREE.BoxGeometry(0.012, 0.046, 0.24), mats.steel, 0, -0.01, 0.29));
    const tip = mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.012, 18), mats.steel, 0, -0.01, 0.41); tip.rotation.z = Math.PI / 2; w.add(tip);
    w.add(mesh(new THREE.BoxGeometry(0.008, 0.058, 0.25), mats.dark, 0, -0.01, 0.288));
    const ctip = mesh(new THREE.CylinderGeometry(0.029, 0.029, 0.008, 18), mats.dark, 0, -0.01, 0.413); ctip.rotation.z = Math.PI / 2; w.add(ctip);
    // Zęby przesuwają się po obu krawędziach w przeciwne strony.
    const chain = new THREE.Group();
    for (let k = 0; k < 9; k++) {
      chain.add(mesh(new THREE.BoxGeometry(0.011, 0.012, 0.014), mats.dark, 0, 0, 0.185 + k * 0.025));
    }
    bake(chain);
    const lower = chain.clone();
    chain.position.y = 0.023; lower.position.y = -0.043;
    w.add(chain, lower);
    B.chain = [chain, lower];
    for (const s of [-1, 1]) {
      for (const z of [0.205, 0.23, 0.393]) {
        w.add(mesh(new THREE.SphereGeometry(0.007, 6, 4), mats.grip, s * 0.007, -0.01, z));
      }
    }
    bake(w);
    w.position.set(0, -0.135, 0.004); w.scale.setScalar(1.35);
    w.rotation.z = 0.8;   // obrót wokół prowadnicy: bok piły widać i z przodu (scena), i z boku (bitka)
    w.userData.tilt = -0.75; w.rotation.x = w.userData.tilt;   // w spoczynku prowadnica prawie pionowo w górę (z kamery widać całą piłę); przy ciosie pose.wx ją opuszcza
    B.elbowR.add(w); B.weapon = w;
  } else {
    const sh = new THREE.Shape();
    sh.moveTo(0, -0.07); sh.bezierCurveTo(0.045, -0.07, 0.05, 0.0, 0.04, 0.045); sh.bezierCurveTo(0.03, 0.08, -0.03, 0.08, -0.04, 0.045); sh.bezierCurveTo(-0.05, 0.0, -0.045, -0.07, 0, -0.07);
    const sole = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 10 }), mats.weapon);
    // Wygięty pasek i biały rant podeszwy, kciuk trzyma piętę klapka.
    const w = new THREE.Group();
    const sandal = new THREE.Group();
    sandal.add(sole);
    sandal.add(mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.006, bevelEnabled: false, curveSegments: 8 }), mats.white, 0, 0, -0.006));
    const arch = new THREE.CylinderGeometry(0.045, 0.045, 0.047, 14, 1, true, -Math.PI / 2, Math.PI);
    sandal.add(mesh(arch, mats.weapon, 0, 0.029, 0.012, 1, 1, 0.68));
    for (const y of [0.018, 0.028, 0.038]) {
      const stripe = new THREE.CylinderGeometry(0.046, 0.046, 0.005, 14, 1, true, -Math.PI / 2, Math.PI);
      sandal.add(mesh(stripe, mats.white, 0, y, 0.012, 1, 1, 0.69));
    }
    bake(sandal);
    sandal.position.y = -0.056; sandal.rotation.z = Math.PI;
    w.add(sandal);
    w.position.set(0, -0.142, 0.022); w.rotation.set(-0.15, 0.42, 0.16); w.scale.setScalar(1.75);
    w.userData.tilt = -0.15;
    B.elbowR.add(w); B.weapon = w;
  }
  B.weapon.name = look.saw ? 'Piła' : 'Klapek';
  // głowa
  const head = new THREE.Group(); head.position.y = 0.255; spine.add(head); B.head = head;
  head.add(mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.05, 12), mats.skin, 0, 0.01, 0));
  const hy = 0.165;
  head.add(mesh(new THREE.SphereGeometry(0.168, 32, 24), mats.skin, 0, hy, 0, 1, 1.02, 0.96));
  for (const s of [-1, 1]) {
    head.add(mesh(new THREE.SphereGeometry(1, 12, 8), mats.skin, s * 0.163, hy - 0.005, -0.005, 0.03, 0.045, 0.025));   // uszy
    const tuft = mesh(new THREE.SphereGeometry(1, 10, 7), mats.dark, s * 0.146, hy + 0.041, 0.027, 0.024, 0.052, 0.05);
    head.add(tuft);
    if (look.stubble) {
      // Zarost wzdłuż szczęki, zgodny z krzywizną głowy.
      for (let k = 0; k < 12; k++) {
        const a = 0.36 + (k % 6) * 0.19, y = -0.078 - Math.floor(k / 6) * 0.022 + 0.01 * Math.sin(3 * k);
        const r = Math.sqrt(0.17 ** 2 - y ** 2);
        head.add(mesh(new THREE.SphereGeometry(0.0045, 6, 4), mats.dark, s * r * Math.sin(a), hy + y, r * Math.cos(a) * 0.97));
      }
    }
    if (look.patch && s > 0) continue;
    const eye = new THREE.Group();
    eye.position.set(s * 0.058, hy + 0.015, 0.15);
    eye.rotation.y = s * 0.36;
    eye.add(mesh(new THREE.SphereGeometry(1, 12, 8), mats.white, 0, 0, 0, 0.033, 0.026, 0.012));
    eye.add(mesh(new THREE.SphereGeometry(1, 12, 8), mats.dark, -s * 0.009, 0, 0.009, 0.015, 0.021, 0.009));
    eye.add(mesh(new THREE.SphereGeometry(0.005, 8, 6), mats.white, -s * 0.009 + 0.004, 0.007, 0.017));
    bake(eye);
    head.add(eye);
    const brow = mesh(new THREE.CapsuleGeometry(0.012, 0.053, 4, 8), mats.dark, s * 0.058, hy + 0.045, 0.159);
    brow.rotation.y = s * 0.36;
    brow.userData.keep = true;
    head.add(brow);
    B.eyes.push({ eye, brow, s });
  }
  if (look.patch) {   // Binek: jedno oko – czarna przepaska i opaska dookoła głowy (z boku chowa się pod nausznikiem uszanki)
    const p = mesh(new THREE.SphereGeometry(1, 16, 10), mats.patch, 0.058, hy + 0.014, 0.149, 0.04, 0.037, 0.014);
    p.rotation.y = 0.35; head.add(p);
    const strap = new THREE.TorusGeometry(0.171, 0.0045, 6, 40);
    strap.rotateX(Math.PI / 2); strap.rotateZ(0.36);
    head.add(mesh(strap, mats.patch, 0, hy - 0.008, 0, 1, 1.02, 0.96));
  }
  head.add(mesh(new THREE.SphereGeometry(0.038, 14, 10), mats.nose, 0, hy - 0.02, 0.17, 1.24, 0.94, 1.2));                     // nos
  const mouth = mesh(new THREE.TorusGeometry(0.03, 0.008, 6, 14, Math.PI), mats.mouth, 0, hy - 0.085, 0.146);
  mouth.userData.keep = true;
  head.add(mouth); B.mouth = mouth;                                                                       // nachmurzona mina
  if (look.stubble) {
    const st = mesh(new THREE.SphereGeometry(0.171, 24, 12, 0, Math.PI * 2, Math.PI * 0.6, Math.PI * 0.32), mats.stubble, 0, hy, 0.004, 1, 1.02, 0.96);
    st.rotation.x = -0.35; head.add(st);
    head.add(mesh(new THREE.CircleGeometry(0.026, 14), mats.blush, 0.1, hy - 0.025, 0.135));
  }
  if (look.stache) {
    for (const s of [-1, 1]) {
      const m = mesh(new THREE.CapsuleGeometry(0.021, 0.055, 4, 8), mats.stache, s * 0.038, hy - 0.058, 0.158);
      m.rotation.z = Math.PI / 2 + s * 0.35; head.add(m);
    }
  }
  if (look.hat === 'cap') {          // kaszkiet z daszkiem
    head.add(mesh(new THREE.SphereGeometry(0.184, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.4), mats.hat, 0, hy + 0.035, -0.012, 1.06, 0.72, 1.1));
    const brim = mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.016, 20, 1, false, -Math.PI / 2, Math.PI), mats.hat, 0, hy + 0.095, 0.125, 1, 1, 0.8);
    brim.rotation.x = 0.18; head.add(brim);
    const seam = mesh(new THREE.TorusGeometry(0.178, 0.007, 6, 32), mats.dark, 0, hy + 0.1, -0.012, 1.05, 1.1, 1);   // szew nad daszkiem
    seam.rotation.x = Math.PI / 2; head.add(seam);
    head.add(mesh(new THREE.SphereGeometry(0.015, 10, 6), mats.dark, 0, hy + 0.165, -0.012));
  } else {                           // uszanka: korona i nauszniki
    head.add(mesh(new THREE.SphereGeometry(0.19, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.45), mats.hat, 0, hy + 0.025, 0, 1.03, 0.95, 1.03));
    const band = mesh(new THREE.TorusGeometry(0.168, 0.035, 10, 28), mats.hat, 0, hy + 0.089, 0, 1.02, 0.98, 1);
    band.rotation.x = Math.PI / 2; head.add(band);
    // Mosiężna przypinka na wywiniętej uszance.
    const rim = mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.008, 12), mats.suit, 0, hy + 0.09, 0.198);
    rim.rotation.x = Math.PI / 2; head.add(rim);
    head.add(mesh(new THREE.OctahedronGeometry(0.016), mats.weapon, 0, hy + 0.09, 0.205));
    for (const s of [-1, 1]) {
      const f = mesh(new THREE.CapsuleGeometry(0.05, 0.08, 6, 10), mats.hat, s * 0.17, hy - 0.019, -0.01, 0.66, 1.13, 1.42);
      f.rotation.z = s * 0.12; head.add(f);
    }
  }
  // tors i głowa: łączymy statyczne części (zostają osobne grupy kości)
  bake(head);
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { root, B, mats };
}

// ───────── animacje proceduralne ─────────
// Poza = kąty i przesunięcia. Wartości dodatnie: do przodu / w górę / na zewnątrz. wx – pochylenie broni (piła: przy ciosie tnie z góry do przodu).
const REST = { wx: 0, y: 0, fx: 0, lean: 0, side: 0, turn: 0, sp: 0.03, spz: 0, spy: 0, hx: 0, hy: 0, hz: 0,
  lax: 0.05, laz: 0.16, le: 0.3, rax: 0.15, raz: 0.14, re: 0.45, llx: 0, llz: 0.03, lk: 0, rlx: 0, rlz: 0.03, rk: 0 };
const KEYS = Object.keys(REST);
const sm = (u) => u * u * (3 - 2 * u);
const clamp01 = (u) => Math.max(0, Math.min(1, u));
const W = (t, per) => Math.sin((t / per) * Math.PI * 2);
function idle(t) {
  const b = W(t, 3.4), s = W(t, 1.7);
  return { ...REST, sp: 0.03 + 0.018 * b, y: 0.002 * b, hx: -0.025 * b, hy: 0.06 * W(t, 3.4), side: 0.012 * s,
    laz: 0.16 + 0.025 * b, raz: 0.14 + 0.025 * b, le: 0.3 + 0.04 * b, re: 0.45 + 0.04 * b };
}
/** Klip z klatek kluczowych; brakujące wartości biorą się z idle (płynne wejście i zejście). */
function keyed(dur, keys) {
  return (t) => {
    const base = idle(t);
    let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const [t0, a] = keys[i], [t1, b] = keys[Math.min(i + 1, keys.length - 1)];
    const u = t1 > t0 ? sm(clamp01((t - t0) / (t1 - t0))) : 1;
    const out = {};
    for (const k of KEYS) { const va = a[k] ?? base[k], vb = b[k] ?? base[k]; out[k] = va + (vb - va) * u; }
    return out;
  };
}
const GUARD = { laz: 0.25, lax: 0.9, le: 1.9, raz: 0.2, rax: 0.9, re: 1.9 };
// Chwila kontaktu w battle.js to 0,34 s. Menelach prowadzi piłę z góry,
// Binek zamachuje się zza barku i dokłada ruch nadgarstka tuż przed kontaktem.
const SAW = keyed(0.8, [
  [0, {}],
  [0.19, { ...GUARD, spy: 0.24, sp: -0.06, rax: 0.45, re: 1.04, raz: 0.45, wx: 0.52, fx: -0.045, hx: -0.08 }],
  [0.34, { ...GUARD, spy: 0.08, rax: 0.6, re: 1.12, raz: 0.17, fx: 0.01, sp: 0.09, llx: 0.24, rk: 0.17, wx: 2.04 }],
  [0.44, { ...GUARD, spy: 0.09, rax: 0.54, re: 1, raz: 0.19, fx: 0.01, sp: 0.12, llx: 0.2, rk: 0.2, wx: 2.08 }],
  [0.8, {}],
]);
const SLAP = keyed(0.8, [
  [0, {}],
  [0.2, { ...GUARD, spy: 0.45, hy: -0.35, sp: -0.1, rax: 1.2, re: 1.22, raz: 1.02, wx: -0.64, fx: -0.04 }],
  [0.34, { ...GUARD, spy: -0.74, hy: 0.44, rax: 1.95, re: 0.16, raz: -0.16, wx: -0.37, fx: 0.115, sp: 0.17, llx: 0.41, rk: 0.23 }],
  [0.46, { ...GUARD, spy: -0.84, hy: 0.5, rax: 1.55, re: 0.34, raz: -0.25, wx: 0.41, fx: 0.075, sp: 0.19, llx: 0.3, rk: 0.2 }],
  [0.8, {}],
]);

const CLIP_FN = {
  idle: { dur: 3.4, fn: idle },
  taunt: { dur: 1.9, fn: (t, saw) => {
    const k = sm(clamp01(t / 0.3)) * sm(clamp01((1.9 - t) / 0.35)), base = idle(t);
    const p = saw
      ? { ...base, sp: -0.08, hz: -0.09, hx: 0.04, rax: 0.45, raz: 0.36, re: 0.72 + 0.13 * W(t, 0.36), wx: 0.76, laz: 0.7, le: 1.95 }
      : { ...base, sp: -0.1, hz: 0.18, hx: -0.12, rax: 1.66, raz: 0.82, re: 1.06, wx: 0.4 * W(t, 0.57), laz: 0.55, le: 1.6 };
    const out = {}; for (const kk of KEYS) out[kk] = base[kk] + (p[kk] - base[kk]) * k; return out;
  } },
  punch: { dur: 0.8, fn: (t, saw) => (saw ? SAW : SLAP)(t) },
  hit: { dur: 0.65, fn: keyed(0.65, [[0, {}], [0.08, { fx: -0.14, sp: -0.38, hx: -0.55, hz: 0.25, laz: 0.7, raz: 0.7, le: 0.5, re: 0.5, side: 0.1 }], [0.28, { fx: -0.16, sp: -0.2, hx: -0.25, laz: 0.4, raz: 0.4 }], [0.65, {}]]) },
  dodge: { dur: 0.7, fn: keyed(0.7, [[0, {}], [0.16, { ...GUARD, side: -0.12, spz: 0.33, y: -0.07, lk: 1.46, rk: 1.46, llx: 0.73, rlx: 0.73, fx: -0.13, sp: -0.08, wx: 1.85 }], [0.42, { ...GUARD, side: -0.12, spz: 0.3, y: -0.07, lk: 1.46, rk: 1.46, llx: 0.73, rlx: 0.73, fx: -0.13, sp: -0.08, wx: 1.85 }], [0.7, {}]]) },
  ko: { dur: 1.7, hold: true, fn: keyed(1.7, [[0, {}], [0.1, { fx: -0.12, sp: -0.4, hx: -0.6, laz: 0.8, raz: 0.8 }], [0.45, { fx: -0.14, lean: -0.3, sp: -0.25, hx: -0.4, laz: 1.4, raz: 1.3, le: 0.3, re: 0.3, lk: 0.3 }],
    [0.95, { fx: -0.12, lean: -1.52, y: 0.158, sp: 0, hx: -0.15, hy: 0.4, laz: 2.3, raz: 2.1, le: 0.2, re: 0.25, llx: -0.05, rlx: 0.12, llz: 0.15, rlz: 0.1, lk: 0.1, rk: 0.25 }],
    [1.1, { fx: -0.12, lean: -1.46, y: 0.155, hx: -0.2, hy: 0.4, laz: 2.25, raz: 2.05, le: 0.2, re: 0.25, llx: 0, rlx: 0.15, llz: 0.15, rlz: 0.1, lk: 0.1, rk: 0.3 }],
    [1.7, { fx: -0.12, lean: -1.5, y: 0.125, hx: -0.15, hy: 0.45, laz: 2.3, raz: 2.1, le: 0.25, re: 0.3, llx: -0.05, rlx: 0.12, llz: 0.15, rlz: 0.1, lk: 0.1, rk: 0.25 }]]) },
  victory: { dur: 1.9, fn: keyed(1.9, [[0, {}], [0.25, { y: -0.05, lk: 1.22, rk: 1.22, llx: 0.61, rlx: 0.61, sp: 0.22, laz: 0.5, raz: 0.5 }],
    [0.45, { y: 0.26, laz: 2.6, raz: 2.6, le: 0.15, re: 0.15, sp: -0.15, hx: -0.28, lk: 0.2, rk: 0.4 }], [0.68, { y: 0, laz: 2.7, raz: 2.7, le: 0.2, re: 0.2, sp: -0.1, hx: -0.2 }],
    [0.95, { laz: 2.5, raz: 2.75, le: 0.3, re: 1.2, sp: -0.08, hx: -0.15 }], [1.2, { laz: 2.6, raz: 2.7, le: 0.2, re: 0.2, sp: -0.1, hx: -0.2 }], [1.5, { laz: 2.6, raz: 2.6, le: 0.3, re: 0.3, hx: -0.15 }], [1.9, {}]]) },
  // taniec (wielka wygrana, mój zawodnik): podskoki w rytm, biodra na boki, ręce na zmianę w górę
  dance: { dur: 1.6, fn: (t) => {
    const base = idle(t), b = Math.sin((t / 0.8) * Math.PI * 2), s = Math.sin((t / 1.6) * Math.PI * 2), hop = Math.abs(Math.sin((t / 0.4) * Math.PI));
    return { ...base, y: 0.045 * hop, side: 0.11 * s, turn: 0.28 * s, sp: -0.06, spz: -0.1 * s, hx: -0.14, hz: -0.16 * s,
      laz: 2.25 + 0.45 * b, raz: 2.25 - 0.45 * b, lax: 0.25, rax: 0.25, le: 0.9 + 0.7 * b, re: 0.9 - 0.7 * b,
      lk: 0.32 * (1 - hop), rk: 0.32 * (1 - hop), llx: 0.12 * (1 - hop), rlx: 0.12 * (1 - hop), llz: 0.08, rlz: 0.08 };
  } },
  // rozpacz (wielka wygrana przeciwnika): ręce na głowie, kręci głową, zgarbiony
  despair: { dur: 2, fn: (t) => {
    const base = idle(t), sh = Math.sin((t / 0.67) * Math.PI * 2), s = Math.sin((t / 2) * Math.PI * 2);
    return { ...base, y: -0.015, sp: 0.2, side: 0.03 * s, hx: 0.22, hy: 0.32 * sh, hz: 0.05 * sh,
      lax: 2.45, rax: 2.45, laz: 0.55, raz: 0.55, le: 1.95, re: 1.95, lk: 0.16, rk: 0.16, llx: 0.06, rlx: 0.06 };
  } },
  cheer: { dur: 2.4, fn: (t) => {
    const k = sm(clamp01(t / 0.25)) * sm(clamp01((2.4 - t) / 0.35)), base = idle(t);
    const hop = Math.abs(Math.sin(t * Math.PI / 0.4));
    const p = { ...base, y: 0.07 * hop, lk: 0.35 * (1 - hop), rk: 0.35 * (1 - hop), sp: -0.08, hx: -0.18,
      laz: 2.35 + 0.35 * Math.sin(t * 7.8), raz: 2.35 + 0.35 * Math.sin(t * 7.8 + Math.PI), le: 0.5 + 0.3 * Math.sin(t * 7.8), re: 0.5 - 0.3 * Math.sin(t * 7.8) };
    const out = {}; for (const kk of KEYS) out[kk] = base[kk] + (p[kk] - base[kk]) * k; return out;
  } },
};

function applyPose(B, p) {
  // Zgięcie kolan skraca nogi. Oprzyj niższą podeszwę na ziemi,
  // a po przewróceniu przenieś punkt podparcia ze stóp na plecy.
  const legHeight = (thigh, knee) => 0.12 * Math.cos(thigh) + 0.14 * Math.cos(knee - thigh);
  const crouch = 0.26 - Math.max(legHeight(p.llx, p.lk), legHeight(p.rlx, p.rk));
  const down = sm(clamp01((-p.lean - 0.45) / 1.05));
  const ground = Math.abs(Math.sin(p.side)) * 0.085 - crouch;
  B.body.position.set(0, Math.max(p.y, ground) + 0.055 * down, p.fx);
  B.body.rotation.set(p.lean, p.turn, p.side);
  B.spine.rotation.set(p.sp, p.spy, p.spz);
  B.head.rotation.set(p.hx, p.hy, p.hz);
  B.armL.rotation.set(-p.lax, 0, -p.laz); B.elbowL.rotation.set(-p.le, 0, 0);
  B.armR.rotation.set(-p.rax, 0, p.raz); B.elbowR.rotation.set(-p.re, 0, 0);
  B.weapon.rotation.x = B.weapon.userData.tilt + p.wx;
  if (B.saw) B.weapon.rotation.y = 0.16 * (1 - clamp01(p.wx));
  // Oddzielny staw skokowy – podczas przysiadu but nie obraca się razem z piszczelem.
  B.footL.rotation.x = (p.llx - p.lk) * (1 - down);
  B.footR.rotation.x = (p.rlx - p.rk) * (1 - down);
  B.legL.rotation.set(-p.llx, 0, -p.llz); B.kneeL.rotation.set(p.lk, 0, 0);
  B.legR.rotation.set(-p.rlx, 0, p.rlz); B.kneeR.rotation.set(p.rk, 0, 0);
}

// Twarz korzysta z zegara klipu – przy turbo i zwolnionym KO mimika nadąża za gestem.
function expression(B, clip, t) {
  if (B.chain) {
    const rev = clip === 'punch' || clip === 'taunt';
    const offset = rev ? (t * 0.38) % 0.025 - 0.0125 : 0;
    B.chain[0].position.z = offset;
    B.chain[1].position.z = -offset;
    B.weapon.rotation.z = 0.8 + (rev ? 0.022 * W(t, 0.09) : 0);
  }
  const hurt = clip === 'ko' || clip === 'hit';
  const happy = clip === 'victory' || clip === 'cheer' || clip === 'dance';
  const blink = clip === 'idle' ? Math.max(0, 1 - Math.abs(t - 2.4) / 0.095) : 0;
  const shut = clip === 'ko' ? 1 : clip === 'hit' ? Math.max(0, 1 - t * 2.6) : blink;
  for (const { eye, brow, s } of B.eyes) {
    eye.scale.y = 1 - 0.92 * shut;
    brow.rotation.z = Math.PI / 2 + s * (hurt ? -0.34 : happy ? 0.04 : clip === 'punch' ? 0.55 : 0.3);
    brow.position.y = 0.21 + (happy ? 0.014 : clip === 'taunt' ? 0.016 * Math.sin(9 * t) : 0);
  }
  B.mouth.rotation.z = happy ? Math.PI : 0;
  B.mouth.scale.x = happy ? 1.4 : 1;
  B.mouth.scale.y = hurt ? 0.95 : happy ? 0.68 : 0.34;
}

/** Wspólna część: przyciemnianie (zawodnik, za którym nie stoisz). */
function dimmer(materials) {
  const base = materials.map((m) => m.color.clone());
  let cur = 1;
  return (k) => { if (Math.abs(k - cur) < 1e-3) return; cur = k; materials.forEach((m, i) => m.color.copy(base[i]).multiplyScalar(k)); };
}

/** Postać zastępcza z animacjami proceduralnymi. */
export function proceduralFighter(who) {
  const { root, B, mats } = buildChibi(LOOKS[who]);
  const object = new THREE.Group(); object.add(root);
  let cur = { name: 'idle', t: 0, then: 'idle', hold: false }, from = null, fadeT = 0, fadeDur = 0, pose = idle(0);
  const self = {
    kind: 'proc', object, who,
    has: (n) => !!CLIP_FN[n],
    play(name, { fade = 0.18, then = 'idle', hold = false } = {}) {
      const c = CLIP_FN[name] ? name : 'idle';
      from = { ...pose }; fadeT = 0; fadeDur = fade;
      cur = { name: c, t: 0, then, hold: hold || !!CLIP_FN[c].hold };
      return CLIP_FN[c].dur;
    },
    get clip() { return cur.name; },
    get lift() { return Math.max(0, pose.y - 0.13 * this.fallen); },
    get fallen() { return Math.max(0, -Math.sin(pose.lean)); },
    update(dt) {
      const c = CLIP_FN[cur.name];
      cur.t += dt;
      if (!LOOP.has(cur.name) && cur.t >= c.dur && !cur.hold) { self.play(cur.then, { fade: 0.3 }); return self.update(0); }
      const t = LOOP.has(cur.name) ? cur.t % c.dur : Math.min(cur.t, c.dur);
      const target = c.fn(t, B.saw);
      if (from && fadeT < fadeDur) {
        fadeT += dt; const u = sm(clamp01(fadeT / fadeDur));
        for (const k of KEYS) pose[k] = from[k] + (target[k] - from[k]) * u;
      } else { from = null; Object.assign(pose, target); }
      applyPose(B, pose);
      expression(B, cur.name, t);
    },
    setDim: dimmer(Object.values(mats)),
    dispose() {
      const geometry = new Set();
      object.traverse((o) => { if (o.isMesh) geometry.add(o.geometry); });
      geometry.forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => { m.map?.dispose(); m.dispose(); });
    },
  };
  self.update(0);
  return self;
}

/** Postać z pliku .glb. Rzuca błąd, gdy pliku nie ma albo nie ma w nim klipu idle. */
export async function gltfFighter(who, url, onProgress) {
  const { GLTFLoader } = await import('../../vendor/three/addons/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(url, (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); });
  const model = gltf.scene;
  const box = new THREE.Box3().setFromObject(model), h = box.max.y - box.min.y || 1;
  model.scale.setScalar(1 / h);
  model.position.set(-(box.min.x + box.max.x) / 2 / h, -box.min.y / h, -(box.min.z + box.max.z) / 2 / h);
  const object = new THREE.Group(); object.add(model);
  const mats = new Set();
  model.traverse((o) => { if (o.isMesh) { o.castShadow = true; (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.color && mats.add(m)); } });
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const clip of gltf.animations) {
    const n = clip.name.toLowerCase().split('|').pop().trim();
    if (CLIPS.includes(n) && !actions[n]) actions[n] = mixer.clipAction(clip);
  }
  if (!actions.idle) throw new Error(`${url}: brak klipu „idle”`);
  let cur = null, curName = 'idle', state = { then: 'idle', hold: false };
  mixer.addEventListener('finished', (e) => { if (e.action === cur && !state.hold) self.play(state.then, { fade: 0.3 }); });
  const self = {
    kind: 'glb', object, who,
    has: (n) => !!actions[n],
    play(name, { fade = 0.18, then = 'idle', hold = false } = {}) {
      if (!actions[name] && actions[FALLBACK[name]]) name = FALLBACK[name];
      const a = actions[name] || actions.idle, n = actions[name] ? name : 'idle';
      const loop = LOOP.has(n);
      a.reset(); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop;
      a.enabled = true; a.setEffectiveWeight(1);
      if (cur && cur !== a) a.crossFadeFrom(cur, fade, false); else a.fadeIn(fade);
      a.play();
      cur = a; curName = n; state = { then, hold: hold || n === 'ko' };
      return a.getClip().duration;
    },
    get clip() { return curName; },
    update(dt) { mixer.update(dt); },
    setDim: dimmer([...mats]),
    dispose() { mixer.stopAllAction(); model.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); mats.forEach((m) => m.dispose()); },
  };
  self.play('idle', { fade: 0 });
  return self;
}
