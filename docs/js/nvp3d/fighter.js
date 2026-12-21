/* Drezdenko kontra Chybice – zawodnicy.
   1) Model .glb (assets/nvp/mietek.glb, rysiek.glb) z klipami: idle, taunt, punch, hit, dodge, ko, victory, cheer.
   2) Gdy pliku brak: postać zastępcza – chibi z gładkich brył (kapsuły tej samej grubości, bez kulek w stawach)
      i proste animacje proceduralne o tych samych nazwach.
   Oba rodzaje mają to samo API: play(nazwa, {fade, then, hold}) → czas klipu [s], update(dt), setDim(k), object.
   Postać stoi stopami w (0,0,0), patrzy w +z, ma wysokość 1. */
import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/addons/BufferGeometryUtils.js';

export const CLIPS = ['idle', 'faceoff', 'adjust', 'showoff', 'recover', 'block', 'taunt', 'punch', 'hit', 'dodge', 'ko', 'victory', 'cheer', 'dance', 'despair'];
/** Gdy model .glb nie ma klipu – zastępczy (taniec → radość, rozpacz → zwykłe stanie). */
const FALLBACK = { faceoff:'taunt', recover:'idle', adjust:'idle', showoff:'taunt', block:'dodge', dance: 'cheer', despair: 'idle' };
const LOOP = new Set(['idle', 'dance', 'despair']);   // klipy w pętli – grają, dopóki nie przyjdzie następny

// ───────── wygląd zawodników ─────────
export const LOOKS = {
  D: { name: 'Makulacha', suit: '#a2314a', suit2: '#642139', hood: '#196495', pants: '#30384c', shoe: '#292b34', hat: 'striped', hatCol: '#222531', weapon: '#2f6fd6', saw: true, stache: false, stubble: true, accent: '#9be27a' },
  C: { name: 'Binek', suit: '#506592', suit2: '#202439', pants: '#345788', shoe: '#20212a', hat: 'beanie', hatCol: '#444450', weapon: '#d4142e', stache: true, stubble: false, accent: '#ffb23d' },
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

// Prążkowana dzianina czapek. Mała mapa z mipmapami także do portretów bębnów.
function hatFabric() {
  const size = 128, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = Math.sin(x * 47 + y * 31 + x * y * 0.13);
      const shade = 190 + 43 * Math.cos(x * Math.PI / 2) + 18 * grain;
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

// Splot z delikatnie nierównym włóknem. Mipmapping wygasza wzór w miniaturach.
function weave() {
  const size = 64, pixels = new Uint8Array(size*size*4);
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const n = Math.sin(x*64.2+y*12.7)*7;
    const value = 232 + n + ((x+y)%4 < 2 ? 14 : -14);
    pixels.set([value,value,value,255],(y*size+x)*4);
  }
  const map = new THREE.DataTexture(pixels,size,size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(5,2);
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Stały wzór rys i przetarć, również na małych portretach bębnów.
function patina(intensity) {
  const size=128, pixels=new Uint8Array(size*size*4);
  let seed=73;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const grime=Math.max(0,Math.sin(.19*x+.12*y)+Math.sin(.24*y-.13*x)-.75);
    const v=255-intensity*(rand()*17+grime*36);
    pixels.set([v,v,v,255],4*(y*size+x));
  }
  for(let i=0;i<38;i++) {
    const x=rand()*size,y=rand()*size, slope=rand()-.5, length=3+rand()*19;
    for(let j=0;j<length;j++) {
      const index=4*((Math.floor(y+j*slope+size)%size)*size+Math.floor(x+j)%size);
      const v=255-intensity*(40+95*Math.sin(Math.PI*j/length));
      pixels.set([v,v,v,255],index);
    }
  }
  const map=new THREE.DataTexture(pixels,size,size);
  map.generateMipmaps=true;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.magFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return map;
}

// Wspólne odkształcenie pikowania, zamków i szwów. Dół kurtki zostaje
// przy biodrach, a przy skręcie powstaje ukośna fałda po stronie ściskanej.
function jacketShapes(part) {
  const g=part.geometry, pos=g.attributes.position;
  g.morphAttributes.position=[];
  g.morphAttributes.normal=[];
  for(const direction of [-1,1,0]) {
    const shape=pos.clone();
    for(let i=0;i<pos.count;i++) {
      const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
      const waist=1-sm(clamp01((y+.05)/.29));
      const angle=-direction*.38*waist;
      const fold=Math.sin(87*y+direction*17*x)*Math.sin(Math.PI*waist);
      const k=1+fold*(direction ? .027*(1+direction*x*5) : .064);
      shape.setXYZ(i,k*(x*Math.cos(angle)+z*Math.sin(angle)),
        y+(direction ? -.034*direction*x : .13*z)*waist,
        k*(z*Math.cos(angle)-x*Math.sin(angle)));
    }
    const deformed=new THREE.BufferGeometry().setAttribute('position',shape);
    deformed.computeVertexNormals();
    g.morphAttributes.position.push(shape);
    g.morphAttributes.normal.push(deformed.attributes.normal);
  }
  part.updateMorphTargets();
}

/** Buduje postać zastępczą. Zwraca { root, bones, materials }. */
function buildChibi(look) {
  const mats = {
    skin: std('#f1ae81'), nose: std('#e78063'), suit: std(look.suit, { roughness: look.hood ? .42 : .67 }), suit2: std(look.suit2), pants: std(look.pants), shoe: std(look.shoe, { roughness: 0.5 }),
    hat: std(look.hatCol, { roughness: 0.9, map: hatFabric() }), dark: std('#1a1210', { roughness: 0.4 }), blush: std('#e0707a', { transparent: true, opacity: 0.55 }),
    mouth: std('#7a2a1a'), weapon: std(look.weapon, { roughness: 0.5 }), white: std('#f2f2f2'),
    stache: std('#5a3a1a', { roughness: 0.95 }), stubble: std('#6a5a4a', { transparent: true, opacity: 0.45, roughness: 1 }),
  };
  if (look.saw) Object.assign(mats, { saw: std('#f4c20d', { roughness: 0.45 }), steel: std('#c4cad2', { roughness: 0.35, metalness: 0.3 }), grip: std('#26262b', { roughness: 0.85 }) });
  if (look.hood) {
    mats.hood = std(look.hood, { roughness: .88 });
    mats.hair = std('#aaa298');
    mats.skin.color.set('#d29a89');
    mats.nose.color.set('#c97a70');
    mats.stubble.color.set('#716863');
  }
  if (!look.saw) {
    mats.skin.color.set('#e5a099');
    mats.nose.color.set('#d57c78');
    mats.stache.color.set('#c3b6a8');
    mats.stubble.color.set('#96877c');
    mats.hair = std('#8a817d',{roughness:.92});
    mats.weapon.roughness = .33;
    mats.trim = std('#850e24');
  }
  mats.shoe.map = patina(.84);
  if (look.saw) {
    mats.steel.map = patina(.92);
    mats.saw.map = patina(.76);
    mats.grip.map = patina(.48);
  } else {
    mats.weapon.map = patina(.58);
    mats.weapon.roughnessMap = mats.weapon.map;
  }
  mats.suit.map = weave();
  mats.suit2.map = mats.suit.map.clone();
  mats.suit2.map.repeat.set(3,2);
  mats.crease = std(look.saw ? '#9a6154' : '#b47068');
  const B = { folds:[], eyes: [], saw: !!look.saw };
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body); B.body = body;            // przesunięcia/obroty całej postaci (skok, upadek)
  const hips = new THREE.Group(); hips.position.y = 0.3; body.add(hips); B.hips = hips;
  // nogi
  for (const s of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(s * 0.068, 0, 0); hips.add(leg);
    leg.add(limb(0.056, 0.1, mats.pants));
    bake(leg);
    const knee = new THREE.Group(); knee.position.y = -0.12; leg.add(knee);
    knee.add(limb(0.052, 0.08, mats.pants));
    const foot = new THREE.Group();
    foot.name = s < 0 ? 'Lewy but' : 'Prawy but';
    foot.position.y = -0.14;
    knee.add(foot);
    B[s < 0 ? 'footL' : 'footR'] = foot;
    foot.add(mesh(new THREE.SphereGeometry(1, 16, 10), mats.shoe, 0, 0, 0.03, 0.062, 0.04, 0.095));
    foot.add(mesh(new THREE.SphereGeometry(1, 12, 6), look.hood ? mats.dark : mats.white, 0, -0.022, 0.032, 0.063, 0.017, 0.094));
    // Przeszycia cholewki i sznurówki na podbiciu.
    foot.add(mesh(new THREE.CylinderGeometry(0.055, 0.058, 0.023, 12), mats.shoe, 0, 0.035, 0));
    for (const z of [0.062, 0.082]) {
      const lace = mesh(new THREE.CapsuleGeometry(0.0045, 0.054, 2, 6), look.hood ? mats.hair : mats.suit, 0, 0.036, z);
      lace.rotation.z = Math.PI / 2;
      foot.add(lace);
    }
    if (!look.hood) {
      for (const z of [.004,.025,.046]) {
        const stripe = mesh(new THREE.BoxGeometry(.007,.041,.009),mats.white,s*.06,.004,z);
        stripe.rotation.x = -.42;
        foot.add(stripe);
      }
    }
    bake(foot);
    bake(knee);
    B[s < 0 ? 'legL' : 'legR'] = leg; B[s < 0 ? 'kneeL' : 'kneeR'] = knee;
  }
  // tułów (lathe: gruszka), obrót od bioder
  const spine = new THREE.Group(); hips.add(spine); B.spine = spine;
  // Pikowana kurtka.
  const profile = [[0, -0.07], [0.122, -0.055], [0.155, -0.03], [0.152, 0.018], [0.143, 0.025],
      [0.163, 0.037], [0.164, 0.08], [0.15, 0.09], [0.157, 0.1], [0.153, 0.146], [0.138, 0.155],
      [0.15, 0.164], [0.143, 0.2], [0.104, 0.245], [0, 0.26]];
  const prof = profile.map(([x, y]) => new THREE.Vector2(x, y));
  const torso = mesh(new THREE.LatheGeometry(prof, 24), mats.suit, 0, 0, 0, 1, 1, 0.82);
  // Fałdy zbiegające się przy zamku, mniejsze na pikowanej kurtce.
  const pos = torso.geometry.attributes.position;
  for (let i=0; i<pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const k = 1 + (look.hood ? .038 : .024)*Math.sin(54*y+15*Math.abs(x))*Math.min(1,Math.abs(x)*12);
    pos.setXYZ(i,x*k,y,pos.getZ(i)*k);
  }
  torso.geometry.computeVertexNormals();
  spine.add(torso);
  for (const sign of [-1,1]) {
    // Dwa ukośne zamki kieszeni i małe metalowe suwaki.
    const zip = mesh(new THREE.CapsuleGeometry(.003,.057,3,7),mats.suit2,sign*.096,.055,.109);
    zip.rotation.set(.26,0,sign*.48);
    spine.add(zip);
    spine.add(mesh(new THREE.BoxGeometry(.007,.012,.005),mats.hair,sign*.084,.077,.118).rotateZ(sign*.45));
    const seam = mesh(new THREE.CapsuleGeometry(.003,.084,3,7),mats.suit2,sign*.074,.185,.092);
    seam.rotation.set(-.42,sign*.48,sign*.94);
    spine.add(seam);
  }
  if (look.hood) {
    // Kaptur i niebieska bluza w rozpięciu kurtki.
    spine.add(mesh(new THREE.SphereGeometry(1,24,16),mats.hood,0,.225,-.113,.186,.094,.106));
    const hood = mesh(new THREE.TorusGeometry(.144,.042,10,32),mats.hood,0,.237,-.043);
    hood.rotation.x = Math.PI/2+.24;
    spine.add(hood);
    const insert = new THREE.Shape();
    insert.moveTo(0,.01); insert.lineTo(.079,.224); insert.lineTo(-.079,.224); insert.closePath();
    spine.add(mesh(new THREE.ExtrudeGeometry(insert,{depth:.012,bevelEnabled:false}),mats.hood,0,0,.128));
    for (const sign of [-1,1]) {
      const edge = mesh(new THREE.CapsuleGeometry(.008,.22,4,10),mats.suit2,sign*.04,.119,.143);
      edge.rotation.z = -sign*.36;
      spine.add(edge);
      spine.add(mesh(new THREE.CapsuleGeometry(.003,.067,3,6),mats.pants,sign*.022,.18,.146));
    }
    spine.add(mesh(new THREE.BoxGeometry(.012,.068,.011),mats.suit2,0,-.018,.131));
    spine.add(mesh(new THREE.BoxGeometry(.014,.023,.009),mats.steel,0,.015,.145));
  } else {
    // Granatowy karczek, odblaski na ramionach i zamek na całej długości kurtki.
    spine.add(mesh(new THREE.LatheGeometry(prof.slice(7),24),mats.suit2,0,0,0,1.035,1, .85));
    spine.add(mesh(new THREE.BoxGeometry(.016,.257,.012),mats.suit2,0,.094,.135));
    spine.add(mesh(new THREE.BoxGeometry(.004,.25,.005),mats.hair,0,.094,.143));
    spine.add(mesh(new THREE.BoxGeometry(.012,.026,.008),mats.white,0,.142,.147));
    spine.add(mesh(new THREE.TorusGeometry(.136,.04,8,28),mats.suit2,0,.24,-.054).rotateX(Math.PI/2));
    for (const s of [-1, 1]) {
      const strip = mesh(new THREE.BoxGeometry(.114,.016,.009),mats.white,s*.088,.188,.104);
      strip.rotation.set(0,s*.61,s*.12);
      spine.add(strip);
      const pocket = mesh(new THREE.BoxGeometry(0.063, 0.014, 0.012), mats.suit2, s * 0.084, 0.052, 0.116);
      pocket.rotation.set(0, s * 0.48, s * 0.45); spine.add(pocket);
    }
  }
  spine.add(mesh(new THREE.CylinderGeometry(0.105, 0.14, 0.05, 20), mats.suit2, 0, -0.055, 0, 1, 1, 0.82));   // pasek / ściągacz
  // Kołnierz i stebnowanie kurtki.
  const collar = mesh(new THREE.TorusGeometry(0.083, 0.023, 6, 20), mats.suit2, 0, 0.239, 0);
  collar.rotation.x = Math.PI / 2;
  spine.add(collar);
  {
    for (const [y, r] of [[0.025, 0.148], [0.09, 0.152], [0.155, 0.142]]) {
      const seam = mesh(new THREE.TorusGeometry(r, 0.005, 5, 24), mats.suit2, 0, y, 0, 1, 0.82, 1);
      seam.rotation.x = Math.PI / 2;
      spine.add(seam);
    }
  }
  bake(spine);
  B.jacket = spine.children.filter(part=>part.isMesh);
  B.jacket.forEach(jacketShapes);
  // ręce: ramię i przedramię jako kapsuły tej samej grubości (płynne zgięcie, bez kulek)
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * .166, .2, .012); spine.add(sh);
    const sleeve = look.hood ? mats.suit : mats.suit2;
    sh.add(limb(.046,look.saw ? .085 : .126,sleeve));
    for (const y of [0,-.067]) sh.add(mesh(new THREE.SphereGeometry(1,12,8),sleeve,0,y,0,.061,.055,.06));
    if (look.hood) {
      const badge = mesh(new THREE.CylinderGeometry(.026,.026,.008,18),mats.pants,s*.058,-.036,0);
      badge.rotation.z = Math.PI/2;
      sh.add(badge);
      sh.add(mesh(new THREE.TorusGeometry(.019,.003,6,16),mats.hair,s*.063,-.036,0).rotateY(Math.PI/2));
    } else sh.add(mesh(new THREE.CylinderGeometry(.062,.062,.015,18),mats.white,0,-.009,0));
    sh.name = s < 0 ? 'Lewe ramię' : 'Prawe ramię';
    bake(sh);
    const el = new THREE.Group(); el.position.y = look.saw ? -.125 : -.16; sh.add(el);
    el.add(limb(0.044, 0.07, mats.suit));
    el.add(mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.02, 14), mats.hood || mats.suit2, 0, -0.1, 0));     // mankiet
    if (look.saw) {
      const hand = new THREE.Group();
      hand.name = s < 0 ? 'Lewa dłoń' : 'Prawa dłoń';
      hand.position.y = -.135;
      el.add(hand);
      hand.add(mesh(new THREE.SphereGeometry(1,16,10),mats.skin,0,.008,-.012,.045,.04,.027));
      // Kciuk leży w poprzek palców, po wewnętrznej stronie chwytu.
      hand.add(mesh(new THREE.CapsuleGeometry(.016,.03,4,10),mats.skin,-s*.036,.005,.013).rotateX(-.93));
      hand.add(mesh(new THREE.CapsuleGeometry(.014,.019,4,10),mats.skin,-s*.024,-.009,.029).rotateZ(-s*1.14));
      bake(hand);
      const fingers = new THREE.Group();
      fingers.name = s < 0 ? 'Lewe palce' : 'Prawe palce';
      fingers.position.set(0,-.013,-.024);
      hand.add(fingers);
      for (const [i,len] of [.022,.025,.021,.015].entries()) {
        const x = s*(i-1.5)*.021;
        const r = i === 3 ? .0095 : .011;
        fingers.add(mesh(new THREE.CapsuleGeometry(r,len,4,10),mats.skin,x,-len/2,0));
        fingers.add(mesh(new THREE.CapsuleGeometry(r,.021,4,10),mats.skin,x,-len-.004,.01).rotateX(-1.22));
        fingers.add(mesh(new THREE.CapsuleGeometry(r*.92,.015,4,10),mats.skin,x,-len-.004,.027).rotateX(-2.01));
      }
      bake(fingers);
      if (s < 0) { B.fingers = fingers; B.hand = hand; }
      else fingers.rotation.x = -.62;
    } else {
      el.add(limb(.054,.101,mats.suit));
      // Usztywniony nadgarstek, wypukła skóra i kciuk po wewnętrznej stronie.
      const glove = new THREE.Group();
      glove.name = s < 0 ? 'Lewa rękawica' : 'Prawa rękawica';
      glove.position.y = -.146;
      glove.add(mesh(new THREE.CylinderGeometry(.056,.061,.061,20),mats.weapon));
      for (const y of [-.024,.023]) {
        glove.add(mesh(new THREE.CylinderGeometry(.062,.062,.009,20),mats.white,0,y,0));
      }
      glove.add(mesh(new THREE.BoxGeometry(.061,.032,.009),mats.white,0,0,.056));
      glove.add(mesh(new THREE.BoxGeometry(.038,.013,.01),mats.dark,0,0,.058));
      glove.add(mesh(new THREE.SphereGeometry(1,24,16),mats.weapon,0,-.083,.005,.079,.09,.078));
      glove.add(mesh(new THREE.SphereGeometry(1,16,12),mats.weapon,-s*.054,-.067,.049,.036,.055,.039).rotateZ(-s*.48));
      const seam = mesh(new THREE.TorusGeometry(.074,.003,6,24),mats.trim,0,-.067,0);
      seam.rotation.x = Math.PI/2;
      glove.add(seam);
      bake(glove);
      el.add(glove);
    }
    // Ściągnięte pikowanie układa się przy zginaniu łokcia.
    const folds = new THREE.Group();
    for (let j=0;j<3;j++) {
      const cuff = mesh(new THREE.TorusGeometry(look.saw ? .041 : .051,.005,5,16),
        j===1 ? mats.suit2 : mats.suit,0,-.013-j*.015,0);
      cuff.rotation.set(Math.PI/2+.1*(j-1),s*.09*(j-1),0);
      folds.add(cuff);
    }
    bake(folds);
    el.add(folds);
    B.folds.push({folds,el});
    el.name = s < 0 ? 'Lewe przedramię' : 'Prawe przedramię';
    bake(el);
    B[s < 0 ? 'armL' : 'armR'] = sh; B[s < 0 ? 'elbowL' : 'elbowR'] = el;
  }
  // Piła Makulacha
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
    // Boczna część przedniego kabłąka, oddzielona od rozrusznika.
    w.add(mesh(new THREE.CylinderGeometry(.012,.012,.123,12),mats.grip,-.055,.04,.063).rotateZ(Math.PI/2));
    w.add(mesh(new THREE.CapsuleGeometry(.014,.064,4,12),mats.grip,-.1,.04,.063).rotateZ(Math.PI/2));
    B.bar = new THREE.Group();
    B.bar.name = 'Chwyt przedni';
    B.bar.position.set(-.1,.04,.063);
    w.add(B.bar);
    // prowadnica z łańcuchem i zębami
    w.add(mesh(new THREE.BoxGeometry(0.012, 0.046, 0.24), mats.steel, 0, -0.01, 0.29));
    const tip = mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.012, 18), mats.steel, 0, -0.01, 0.41); tip.rotation.z = Math.PI / 2; w.add(tip);
    w.add(mesh(new THREE.BoxGeometry(0.008, 0.058, 0.25), mats.dark, 0, -0.01, 0.288));
    const ctip = mesh(new THREE.CylinderGeometry(0.029, 0.029, 0.008, 18), mats.dark, 0, -0.01, 0.413); ctip.rotation.z = Math.PI / 2; w.add(ctip);
    // Osłona tylnego koła zakrywa zęby wracające pod silnik.
    w.add(mesh(new THREE.BoxGeometry(.036,.024,.094),mats.grip,0,-.052,.133));
    B.chain = createChain(mats);
    w.add(B.chain);
    for (const s of [-1, 1]) {
      for (const z of [0.205, 0.23, 0.393]) {
        w.add(mesh(new THREE.SphereGeometry(0.007, 6, 4), mats.grip, s * 0.007, -0.01, z));
      }
    }
    for (const side of [-1,1]) {
      const vent = mesh(new THREE.CylinderGeometry(.033,.033,.011,18), mats.grip, side*.061, .003,.105);
      vent.rotation.z = Math.PI/2; w.add(vent);
      for (let j=-2;j<=2;j++) w.add(mesh(new THREE.BoxGeometry(.006,.004,.046),mats.steel,side*.068,j*.009,.105));
    }
    // Gniazdo rozrusznika i prowadnica linki po stronie wolnej dłoni.
    w.add(mesh(new THREE.BoxGeometry(.046,.044,.052),mats.saw,-.058,.012,.053));
    w.add(mesh(new THREE.CylinderGeometry(.012,.019,.066,12),mats.grip,-.112,.012,.035).rotateZ(Math.PI/2));
    bake(w);
    B.handle = new THREE.Group();
    B.handle.name = 'Uchwyt rozrusznika';
    B.handle.add(mesh(new THREE.CapsuleGeometry(.012,.094,4,12),mats.grip));
    for (const y of [-.048,.048]) B.handle.add(mesh(new THREE.CylinderGeometry(.016,.016,.009,12),mats.saw,0,y,0));
    bake(B.handle);
    B.cord = mesh(new THREE.CylinderGeometry(.003,.003,1,8),mats.steel);
    B.cord.name = 'Linka rozrusznika';
    spine.add(B.cord,B.handle);
    w.position.set(0, -0.135, 0.004); w.scale.setScalar(1.35);
    B.elbowR.add(w); B.weapon = w;
    B.weapon.name = 'Piła';
  }
  // głowa
  const head = new THREE.Group(); head.position.y = 0.255; spine.add(head); B.head = head;
  head.add(mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.05, 12), mats.skin, 0, 0.01, 0));
  head.name = 'Głowa';
  const hy = 0.165;
  if (look.stubble) {
    head.scale.set(.93,1.055,.99);
    for (const side of [-1,1]) {
      const line = mesh(new THREE.CapsuleGeometry(.002,.026,3,6),mats.stubble,.013*side,hy+.049,.156);
      line.rotation.set(-.34,0,-side*.17);
      head.add(line);
      for (let j=0;j<3;j++) {
        const fold = mesh(new THREE.CapsuleGeometry(.002,.03,3,6),mats.stubble,side*.063,hy-.012-j*.006,.151);
        fold.rotation.set(0,side*.38,Math.PI/2-side*.13);
        head.add(fold);
      }
    }
  } else {
    head.scale.set(.91,1.04,.98);
    head.add(mesh(new THREE.SphereGeometry(1,24,16),mats.skin,0,hy-.089,.033,.125,.089,.111));
    for (const sign of [-1,1]) {
      head.add(mesh(new THREE.SphereGeometry(1,16,10),mats.blush,sign*.096,hy-.027,.129,.036,.023,.009));
      for (let j=0;j<20;j++) {
        const a = .16 + (j%10)*.132;
        const y = -.104 - .019*Math.floor(j/10)+.005*Math.sin(j*4);
        const r = Math.sqrt(1-((y+.089)/.089)**2);
        head.add(mesh(new THREE.SphereGeometry(.0029,6,4),j%3 ? mats.stubble : mats.stache,sign*r*.125*Math.sin(a),hy+y,.033+r*.111*Math.cos(a)));
      }
    }
  }
  head.add(mesh(new THREE.SphereGeometry(0.168, 32, 24), mats.skin, 0, hy, 0, 1, 1.02, 0.96));
  for (const s of [-1, 1]) {
    head.add(mesh(new THREE.SphereGeometry(1, 12, 8), mats.skin, s * 0.163, hy - 0.005, -0.005, 0.03, 0.045, 0.025));   // uszy
    const tuft = mesh(new THREE.SphereGeometry(1, 10, 7), mats.hair, s * 0.146, hy + 0.041, 0.027, 0.024, 0.052, 0.05);
    head.add(tuft);
    if (look.stubble) {
      // Zarost wzdłuż szczęki, zgodny z krzywizną głowy.
      for (let k = 0; k < 32; k++) {
        const a = 0.06 + (k % 8) * 0.18 + .052*Math.sin(6.7*k+s), y = -0.078 - Math.floor(k / 8) * 0.017 + 0.008 * Math.sin(3 * k);
        const r = Math.sqrt(0.17 ** 2 - y ** 2);
        head.add(mesh(new THREE.SphereGeometry(0.0025, 6, 4), k%3 ? mats.stubble : mats.hair, s*r*Math.sin(a), hy+y+.003*Math.sin(k*21), r*Math.cos(a)*.965, .87,1.48,.93));
      }
    }
    for (let j=0;j<3;j++) {
      const crease = mesh(new THREE.CapsuleGeometry(.002,.021,3,6),mats.stubble,s*.098,hy+.014-j*.011,.131);
      crease.rotation.set(0,s*.68,Math.PI/2+s*(j-1)*.28);
      head.add(crease);
    }
    // Fałd pod dolną powieką i bruzda od policzka do kącika ust.
    for (const [x0,y0,dx,dy] of [[.031,-.013,.064,.006],[.046,-.032,.024,-.043]]) {
      const points = [0,.5,1].map(k=>{
        const x=s*(x0+dx*k), y=y0+dy*k-.005*Math.sin(k*Math.PI);
        return new THREE.Vector3(x,hy+y,.96*Math.sqrt(.168**2-x*x-(y/1.02)**2));
      });
      head.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),6,.0019,5,false),mats.crease));
    }
    const eye = new THREE.Group();
    eye.position.set(s * 0.058, hy + 0.015, 0.15);
    eye.rotation.y = s * 0.36;
    eye.add(mesh(new THREE.SphereGeometry(1, 12, 8), mats.white, 0, 0, 0, 0.033, 0.026, 0.012));
    const pupil = new THREE.Group(); eye.add(pupil);
    pupil.add(mesh(new THREE.SphereGeometry(1, 12, 8), mats.dark, -s * 0.009, 0, 0.009, 0.015, 0.021, 0.009));
    pupil.add(mesh(new THREE.SphereGeometry(0.005, 8, 6), mats.white, -s * 0.009 + 0.004, 0.007, 0.017));
    bake(eye);
    head.add(eye);
    const brow = mesh(new THREE.CapsuleGeometry(0.012, 0.053, 4, 8), look.saw ? mats.dark : mats.hair, s * 0.058, hy + 0.045, 0.159);
    brow.rotation.y = s * 0.36;
    brow.userData.keep = true;
    head.add(brow);
    B.eyes.push({ eye, pupil, brow, s });
  }

  head.add(mesh(new THREE.SphereGeometry(0.038, 14, 10), mats.nose, 0, hy - 0.02, 0.17, look.saw ? 1.04 : .88, look.saw ? 1.34 : 1.26, 1.2));                     // nos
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
      const m = mesh(new THREE.CapsuleGeometry(0.012, 0.046, 4, 8), mats.stache, s * 0.028, hy - 0.062, 0.158);
      m.rotation.z = Math.PI / 2 - s * 0.24; head.add(m);
    }
  }
  if (look.hat === 'striped') {
    // Wyższa wełniana czapka, lekko załamana do tyłu.
    const outline = [[.163,.057],[.18,.06],[.184,.079],[.181,.119],[.17,.131],
      [.16,.177],[.139,.211],[.089,.246],[.051,.25],[0,.247]];
    const knit = new THREE.LatheGeometry(outline.map(([r,y])=>new THREE.Vector2(r,y)),64);
    const positions = knit.attributes.position;
    for (let i=0;i<positions.count;i++) {
      const lean = Math.max(0,positions.getY(i)-.12);
      positions.setZ(i,positions.getZ(i)-.48*lean);
      positions.setX(i,positions.getX(i)-.24*lean);
    }
    knit.computeVertexNormals();
    head.add(mesh(knit,mats.hat,0,hy,-.003,1,1,.97));
    const band = mesh(new THREE.CylinderGeometry(.183,.185,.011,64,1,true),mats.hair,0,hy+.097,-.003,1,1,.97);
    head.add(band);
  } else {
    const cap = [[.173,.064],[.174,.103],[.165,.151],[.144,.18],[.102,.202],[.055,.215],[0,.218]];
    const cuff = [[.168,.064],[.18,.065],[.182,.073],[.18,.123],[.175,.13],[.16,.13]];
    for (const profile of [cap,cuff]) {
      const knit = new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)),64);
      head.add(mesh(knit,mats.hat,0,hy,-.006,1,1,.97));
    }
    const tag = mesh(new THREE.BoxGeometry(.023,.042,.008),mats.dark,.104,hy+.088,.137);
    tag.rotation.y=.62;
    head.add(tag);
    head.add(mesh(new THREE.BoxGeometry(.006,.021,.006),mats.hair,.108,hy+.088,.143));
  }
  // tors i głowa: łączymy statyczne części (zostają osobne grupy kości)
  bake(head);
  B.supports = [B.footL,B.footR,B.legL,B.legR,B.kneeL,B.kneeR,spine,head]
    .flatMap(bone=>bone.children.filter(part=>part.isMesh));
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { root, B, mats };
}

// ───────── animacje proceduralne ─────────
// Poza = kąty i przesunięcia. Wartości dodatnie: do przodu / w górę / na zewnątrz. cut i sweep sterują pochyleniem i obrotem piły.
const REST = { gloveBeat:0, withdraw:0, settle:0, fall:0, bounce:0, support:0, prep:0, sweep:0, cut:0, guardL:0, guardR:0, brace:0, reach:0, pull:0, open:0, y: 0, fx: 0, lean: 0, side: 0, turn: 0, sp: 0.03, spz: 0, spy: 0, hx: 0, hy: 0, hz: 0,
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
const GUARD = { guardL:1, guardR:1, laz: 0.25, lax: 0.9, le: 1.9, raz: 0.2, rax: 0.9, re: 1.9 };
// Chwila kontaktu w battle.js to 0,34 s. Makulacha prowadzi piłę z góry,
// Binek wyprowadza prawy prosty z rotacją barków, lewą rękę trzyma przy twarzy.
// Zamach zaczyna się skrętem barków. Prowadnica przechodzi przez punkt
// trafienia (0,34 s) w ruchu, a łokieć wraca szerzej, po zewnętrznym łuku.
const sawBody = keyed(.8, [
  [0, {}],
  [.15, { spy:.32, sp:-.09, hy:-.25, hx:-.04, rax:1.04, re:1.19, raz:.63,
    lax:.56, le:1.16, fx:-.04, lk:.36, rk:.42, llx:.16, rlx:.19, y:-.006 }],
  [.355, { spy:.05, sp:.09, hy:-.04, rax:1.24, re:.61, raz:.32,
    lax:.24, le:1.21, fx:.029, llx:.22, lk:.26, rk:.18 }],
  [.46, { spy:-.05, sp:.12, hy:.1, hx:.11, rax:.81, re:.61, raz:.53,
    lax:.12, le:.88, fx:-.028, llx:.25, lk:.4, rk:.37, rlx:.15, y:-.006 }],
  [.61, { spy:.08, sp:.04, hy:-.06, rax:.37, re:.88, raz:.65, lax:.31, le:.82, fx:-.038 }],
  [.8, {}],
]);
function SAW(t) {
  const p = sawBody(t);
  p.cut = sm(clamp01((t-.14)/.29)) * (1-sm(clamp01((t-.43)/.35)));
  p.sweep = sm(clamp01((t-.145)/.235)) * (1-sm(clamp01((t-.38)/.18)));
  p.prep = sm(clamp01(t/.094))*(1-sm(clamp01((t-.177)/.112)));
  p.support = sm(clamp01((t-.008)/.097))*(1-sm(clamp01((t-.177)/.083)));
  return p;
}
// Wykrok, ugięte kolana i lekko schowana broda.
const BOX = { ...GUARD, llz:.17, rlz:.17, y:-.016, llx:.39, lk:.36, rlx:-.025, rk:.365, hx:.065,
  lax: 1.13, rax: 1.03, le: 1.45, re: 1.52, laz: .04, raz: .04 };
const CROSS = keyed(.8, [
  [0, BOX],
  [.18, { ...BOX, spy:.31, hy:-.25, fx:-.04, sp:-.07, rk:.4, rlx:.2 }],
  [.34, { ...BOX, guardR:0, y:0, spy:-.54, hy:.46, rax:2.08, re:.08, raz:-.11, fx:.12, sp:.13, llx:.31, rk:.22 }],
  [.42, { ...BOX, guardR:0, spy:-.5, hy:.42, rax:2.01, re:.25, fx:.1, sp:.12 }],
  [.66, BOX], [.8, BOX],
]);
const SPAR = keyed(1.6, [
  [0,BOX], [.32,{...BOX,guardL:0,spy:.45,hy:-.32,lax:1.88,le:.18,fx:.04}],
  [.55,BOX], [.81,{...BOX,guardR:0,spy:-.52,hy:.35,rax:1.92,re:.12,fx:.065}],
  [1.05,BOX], [1.29,{...BOX,spz:.17,hz:-.21,lk:.56,rk:.56,llx:.28,rlx:.28,y:-.02}], [1.6,BOX],
]);

// Ten sam moment kontaktu dla wszystkich ujęć, różne przygotowanie i wyjście.
function varyMove(p,clip,t,variant,saw) {
  const sign = variant === 1 ? -1 : variant === 2 ? 1 : 0;
  if (clip === 'punch') {
    const load = sm(clamp01(t/.15))*(1-sm(clamp01((t-.15)/.19)));
    const drive = sm(clamp01((t-.13)/.21))*(1-sm(clamp01((t-.36)/.39)));
    const follow = sm(clamp01((t-.34)/.16))*(1-sm(clamp01((t-.5)/.3)));
    p.lk += .24*load + .18*drive;
    p.rk += .21*load;
    p.rlx += .12*load - .08*drive;
    p.llx += .15*load + .09*drive;
    p.y -= .018*load+.009*drive;
    p.spz += sign*(.16*load-.13*follow);
    p.hz -= sign*.1*load;
    if (saw) {
      p.sweep += sign*.22*follow;
      p.cut += sign*.08*follow;
    } else {
      p.re += sign*(.3*load+.27*follow);
      p.raz += variant === 2 ? .72*(load+follow) : 0;
      p.rax += sign*.11*drive;
    }
  } else if (clip === 'dodge' && sign) {
    const k = sm(clamp01(t/.19))*(1-sm(clamp01((t-.4)/.3)));
    p.spz *= -1;
    p.side *= -1;
    p.spy = sign*.42*k;
    p.hy = -p.spy;
    p.llx += .16*k;
    p.rlx -= .16*k;
  } else if (clip === 'ko') {
    if (!saw) p.withdraw = 0;
    p.fall = sm(clamp01(t/.1));
    const rebound = clamp01((t-.87)/.26);
    p.bounce = .024*4*rebound*(1-rebound);
    const twist = sm(clamp01(t/.54));
    p.turn += sign*.24*twist;
    p.settle = sm(clamp01((t-.75)/.59));
    p.llx -= .41*p.settle;
    p.rlx -= .49*p.settle;
    p.spz += sign*.15*twist*(1-sm(clamp01((t-.58)/.28)));
    p.hy += sign*.24*twist;
    p.rk += (variant === 2 ? .52 : .14)*twist*(1-.79*p.settle);
    p.lk += (variant === 1 ? .45 : .08)*twist*(1-.79*p.settle);
  }
}

// Przy kontrze łokieć cofa się za bok, prowadnica schodzi z linii ciosu.
const recover = {withdraw:1, rax:-.55, raz:.96, re:.49, lax:.46, le:1.04};
// Jeden zegar dla obu aktorów. Drugi odpowiada po geście rywala.
function faceoff(t,saw,variant) {
  const p = saw ? idle(t) : {...idle(t),...BOX};
  const leads = saw === (variant===0);
  const local = t-(leads ? 0 : .69);
  const k = sm(clamp01(local/.34))*(1-sm(clamp01((local-1.09)/.46)));
  const beat = .5-.5*Math.cos(local*4*Math.PI);
  const toward = saw ? 1 : -1;
  p.hy = toward*.31*k;
  p.spy = toward*.17*k;
  if (saw && leads) {
    // Makulacha przywołuje rywala wolną dłonią.
    p.lax += k*1.28;
    p.le += k*(.17+.54*beat);
    p.laz += .39*k;
    p.open = k*(1-beat);
    p.hx -= k*.115;
  } else if (saw) {
    // Spojrzenie na piłę, uniesienie barku i powrót wzrokiem do przeciwnika.
    p.hx += k*(.11+.28*sm(clamp01((.91-local)/.38)));
    p.rax += .33*k;
    p.re += .47*k;
    p.spz += .085*k;
    p.lax += .66*k;
    p.le += .83*k;
  } else if (leads) {
    // Binek dwukrotnie podbija rękawice i przenosi ciężar na przednią nogę.
    p.gloveBeat = beat*k;
    p.sp += k*.08;
    p.hx += k*.09*beat;
    p.lk += .18*k;
    p.y -= .009*k;
  } else {
    p.hy += .23*k*Math.sin(10*local);
    p.spz -= .11*k;
    p.hz += .15*k;
    p.hx -= .12*k;
  }
  return p;
}

const CLIP_FN = {
  faceoff: {dur:2.28,fn:faceoff},
  recover: {dur:.48, fn:(t,saw)=>saw ? {...idle(t),...recover} : {...idle(t),...BOX}},
  block: { dur:.75, fn:keyed(.75,[[0,{guardL:1,guardR:1}],[.21,{...GUARD,lax:1.55,le:1.4,laz:-.18,fx:-.04,sp:-.12}],
    [.36,{...GUARD,lax:1.62,le:1.2,laz:-.22,sp:-.2,fx:-.09,hx:.12}],[.75,{guardL:1,guardR:1}]]) },
  adjust: { dur:1.5, fn:(t,saw) => {
    const p = idle(t), k = sm(clamp01(t/.45))*sm(clamp01((1.5-t)/.52));
    p.lax += k*(saw ? 2.26 : .78);
    p.le += k*(saw ? .92 : 1.84);
    p.laz -= k*(saw ? .19 : .39);
    p.hx += k*(.17+.08*W(t,.59));
    p.sp += k*.08;
    return p;
  }},
  showoff: { dur:1.6, fn:(t,saw) => {
    if (!saw) return SPAR(t);
    const p = idle(t);
    const phase = (a,b) => sm(clamp01((t-a)/(b-a)));
    p.brace = phase(0,.35)*(1-phase(1.38,1.6));
    p.reach = phase(.18,.48)*(1-phase(1.24,1.43));
    p.open = phase(.19,.39)*(1-phase(.48,.57)) + phase(1.15,1.24)*(1-phase(1.37,1.58));
    p.pull = phase(.58,.8)*(1-phase(.8,1.14));
    p.sp += p.brace*.12-.21*p.pull;
    p.hx += p.brace*.22-.27*p.pull;
    return p;
  }},
  idle: { dur: 3.4, fn: (t,saw) => saw ? idle(t) : {
    ...idle(t), ...BOX, spy: .13+.055*W(t,1.7), hy:-.1, le:1.94+.08*W(t,1.7), re:2.08-.08*W(t,1.7)
  } },
  taunt: { dur: 1.9, fn: (t, saw) => {
    const k = sm(clamp01(t / 0.3)) * sm(clamp01((1.9 - t) / 0.35)), base = idle(t);
    const p = saw
      ? { ...base, sp: -0.08, hz: -0.09, hx: 0.04, rax: 0.45, raz: 0.36, re: 0.72 + 0.13 * W(t, 0.36), cut: .003, laz: 0.7, le: 1.95 }
      : { ...base, sp: -0.1, hz: 0.18, hx: -0.12, rax: 1.66, raz: 0.82, re: 1.06, laz: 0.55, le: 1.6 };
    const out = {}; for (const kk of KEYS) out[kk] = base[kk] + (p[kk] - base[kk]) * k; return out;
  } },
  punch: { dur: 0.8, fn: (t, saw) => (saw ? SAW : CROSS)(t) },
  hit: { dur: 0.65, fn: keyed(0.65, [[0, {}], [0.08, { fx: -0.14, sp: -0.38, hx: -0.55, hz: 0.25, laz: 0.7, raz: 0.7, le: 0.5, re: 0.5, side: 0.1 }], [0.28, { fx: -0.16, sp: -0.2, hx: -0.25, laz: 0.4, raz: 0.4 }], [0.65, {}]]) },
  dodge: { dur: 0.7, fn: keyed(0.7, [[0, {}], [0.16, { ...GUARD, side: -0.12, spz: 0.33, y: -0.07, lk: 1.46, rk: 1.46, llx: 0.73, rlx: 0.73, fx: -0.13, sp: -0.08 }], [0.42, { ...GUARD, side: -0.12, spz: 0.3, y: -0.07, lk: 1.46, rk: 1.46, llx: 0.73, rlx: 0.73, fx: -0.13, sp: -0.08 }], [0.7, {}]]) },
  ko: { dur: 1.7, hold:true, fn:keyed(1.7, [
    [0, {...recover,guardL:1,guardR:1}],
    [.12, {fx:-.065, sp:-.32, hx:-.43, laz:.69, raz:.92, withdraw:.8, rax:-.36, llx:.23, lk:.32, rk:.18}],
    [.37, {fx:-.117, lean:-.15, sp:-.19, hx:-.13, laz:1.04, raz:1.2, llx:.75, rlx:.53, lk:1.32, rk:1.18, y:-.052}],
    [.59, {fx:-.15, lean:-.58, sp:-.12, hx:.11, laz:1.54, raz:1.36, llx:.79, rlx:.62, lk:1.05, rk:.91, y:-.018}],
    [.87, {fx:-.16, lean:-1.51, sp:.03, hx:.02, hy:.25, laz:2.26, raz:2.1, llx:.35, rlx:.47, lk:.45, rk:.54, y:.129}],
    [1, {fx:-.155, lean:-1.43, sp:.03, hx:.06, hy:.31, laz:2.16, raz:1.98, llx:.24, rlx:.37, lk:.29, rk:.44, y:.141}],
    [1.19, {fx:-.16, lean:-1.5, sp:0, hx:-.13, hy:.39, laz:2.26, raz:2.12, llx:.035, rlx:.13, lk:.12, rk:.28, y:.136}],
    [1.7, {fx:-.16, lean:-1.5, sp:0, hx:-.15, hy:.45, laz:2.3, raz:2.1, llx:-.05, rlx:.12, llz:.15, rlz:.1, lk:.1, rk:.25, y:.136}],
  ]) },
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
      lax: 1.68, rax: 1.68, laz: .58, raz: .58, le: 1.42, re: 1.42, lk: 0.16, rk: 0.16, llx: 0.06, rlx: 0.06 };
  } },
  cheer: { dur: 2.4, fn: (t) => {
    const k = sm(clamp01(t / 0.25)) * sm(clamp01((2.4 - t) / 0.35)), base = idle(t);
    const hop = Math.abs(Math.sin(t * Math.PI / 0.4));
    const p = { ...base, y: 0.07 * hop, lk: 0.35 * (1 - hop), rk: 0.35 * (1 - hop), sp: -0.08, hx: -0.18,
      laz: 2.35 + 0.35 * Math.sin(t * 7.8), raz: 2.35 + 0.35 * Math.sin(t * 7.8 + Math.PI), le: 0.5 + 0.3 * Math.sin(t * 7.8), re: 0.5 - 0.3 * Math.sin(t * 7.8) };
    const out = {}; for (const kk of KEYS) out[kk] = base[kk] + (p[kk] - base[kk]) * k; return out;
  } },
};

// Kierunki liczymy względem klatki piersiowej po zmieszaniu klipów.
// Korekta obraca staw, bez zmiany długości kończyny i punktu chwytu.
const forearm = new THREE.Quaternion(), turn = new THREE.Quaternion();
const axis = new THREE.Vector3(), safe = new THREE.Vector3(), joint = new THREE.Vector3();
const skull = new THREE.Vector3(), hat = new THREE.Vector3(), wrist = new THREE.Euler();

function fitArm(B, side, lift, spread, bend) {
  const arm = side < 0 ? B.armL : B.armR;
  const elbow = side < 0 ? B.elbowL : B.elbowR;
  arm.rotation.set(-lift, 0, side * Math.max(.445, spread));
  elbow.rotation.set(-bend, 0, 0);
  forearm.multiplyQuaternions(arm.quaternion, elbow.quaternion);
  axis.set(0,-1,0).applyQuaternion(forearm);
  joint.copy(elbow.position).applyQuaternion(arm.quaternion).add(arm.position);

  // Rękaw może zbliżyć się do osi tułowia, gdy znajduje się już przed kurtką.
  const front = sm(clamp01((joint.z + .16*axis.z - .16) / .12));
  const minSide = B.saw && side > 0 ? .29 : .13 - .46*front;
  safe.copy(axis);
  // Przy zgięciu łokcia odsuń mankiet i pięść od obróconej głowy i czapki.
  let lateral = Math.max(minSide, side*axis.x);
  for (let pass=0; pass<3; pass++) {
    const k = Math.sqrt((1-lateral*lateral) / Math.max(1e-9,1-axis.x*axis.x));
    safe.set(side*lateral, axis.y*k, axis.z*k);
    let next = lateral;
    for (const center of [skull,hat]) {
      for (const reach of [.09,.145,.2]) {
        const radius = (center === skull ? .18 : .188) + (B.saw ? .062 : reach < .14 ? .068 : .096);
        const dy = joint.y + reach*safe.y - center.y;
        const dz = joint.z + reach*safe.z - center.z;
        const width = Math.sqrt(Math.max(0,radius*radius-dy*dy-dz*dz));
        next = Math.max(next, (width - side*(joint.x-center.x))/reach);
      }
    }
    if (next <= lateral + .0001) break;
    lateral = Math.min(.95,next);
  }
  turn.setFromUnitVectors(axis,safe);
  forearm.premultiply(turn);
  elbow.quaternion.copy(arm.quaternion).invert().multiply(forearm);
}

// Dwie kości o stałej długości. Łokieć kierujemy w dół i na zewnątrz.
const target = new THREE.Vector3(), pole = new THREE.Vector3(), downAxis = new THREE.Vector3(0,-1,0);
const shoulder = new THREE.Quaternion();
function reachPoint(arm,elbow,side,point,length,weight,twist=0,flare=3) {
  if (!weight) return;
  const upper = -elbow.position.y;
  axis.subVectors(point,arm.position);
  const d = THREE.MathUtils.clamp(axis.length(),Math.abs(upper-length)+1e-5,upper+length-1e-5);
  axis.normalize();
  pole.set(side*flare,-1,0);
  pole.addScaledVector(axis,-pole.dot(axis)).normalize();
  const along = (upper*upper+d*d-length*length)/(2*d);
  joint.copy(axis).multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,upper*upper-along*along)));
  axis.multiplyScalar(d).sub(joint).normalize();
  shoulder.setFromUnitVectors(downAxis,joint.normalize());
  wrist.set(-Math.atan2(axis.z,-axis.y),0,Math.asin(THREE.MathUtils.clamp(axis.x,-1,1)));
  forearm.setFromEuler(wrist);
  if (twist) forearm.multiply(turn.setFromAxisAngle(up,twist));
  arm.quaternion.slerp(shoulder,weight);
  elbow.quaternion.slerp(shoulder.invert().multiply(forearm),weight);
}

function aimSaw(B,p,roll) {
  reachPoint(B.armR,B.elbowR,1,target.set(.105,.125,.216),.135,p.brace);
  reachPoint(B.armR,B.elbowR,1,target.set(.079,.196,.222),.135,p.prep);
  // Nadgarstek kompensuje zgięcie łokcia. Prowadnica pozostaje przed
  // zawodnikiem także podczas podnoszenia ręki i powrotu do gardy.
  const attack = p.cut;
  wrist.set(-1.46 + 1.49*attack + .59*p.brace, (.18-.48*p.sweep)*(1-p.brace), (roll-.28*attack)*(1-p.brace), 'XYZ');
  wrist.x += (-1.23-wrist.x)*p.prep - .9*p.withdraw;
  wrist.y *= 1-p.prep;
  wrist.z = wrist.z*(1-p.prep) + .43*p.withdraw;
  forearm.multiplyQuaternions(B.armR.quaternion,B.elbowR.quaternion);
  B.handle.quaternion.setFromEuler(wrist);
  B.weapon.quaternion.copy(B.handle.quaternion).premultiply(forearm.invert());
  B.handle.rotateX(Math.PI/2);
}

// Podczas KO podparcie przechodzi z butów na biodra, kaptur i czapkę.
// Rzutujemy geometrię na pion w układzie modelu, bez przesunięcia areny.
const floorMatrix = new THREE.Matrix4(), localFrame = new THREE.Matrix4();
function groundFall(B,p) {
  const root = B.body.parent;
  root.updateWorldMatrix(true,true);
  localFrame.copy(root.matrixWorld).invert();
  let bottom = Infinity;
  for (const part of B.supports) {
    const m = floorMatrix.multiplyMatrices(localFrame,part.matrixWorld).elements;
    const points = part.geometry.attributes.position.array;
    for (let i=0;i<points.length;i+=3) {
      bottom = Math.min(bottom,m[1]*points[i]+m[5]*points[i+1]+m[9]*points[i+2]+m[13]);
    }
  }
  B.body.position.y += (p.bounce-bottom)*p.fall;
}

// Podczas doskoku but ma dwa nieruchome punkty podparcia w układzie areny.
// Najpierw rusza noga prowadząca, przy powrocie kolejność jest odwrotna.
function startStride(B, stride) {
  const forward=(B.saw ? sawBody : CROSS)(.34).fx;
  const feet = [-1,1].map(side=>{
    const left = side < 0;
    const foot = left ? B.footL : B.footR;
    const leg = left ? B.legL : B.legR;
    const knee = left ? B.kneeL : B.kneeR;
    const start = B.body.parent.worldToLocal(foot.getWorldPosition(new THREE.Vector3()));
    start.y = .04;
    start.applyAxisAngle(up,stride.yaw);
    const stance = new THREE.Vector3(side*(B.saw ? .087 : .112),.04,
      forward-side*(B.saw ? .036 : .055)).applyAxisAngle(up,stride.endYaw);
    stance.x += stride.dx;
    // Ostatni krok kończy się w zwykłej gardzie, nawet gdy atak zaczynała zaczepka.
    const rest = new THREE.Vector3(side*(B.saw ? .076 : .112),.04,
      B.saw ? 0 : (left ? .05 : -.056)).applyAxisAngle(up,stride.yaw);
    return {leg,knee,foot,start,rest,stance,point:new THREE.Vector3(),lead:left!==B.saw};
  });
  return {...stride,forward,feet,x:0,turn:0};
}

function stridePose(B,step,t) {
  const phase = (a,b)=>sm(clamp01((t-a)/(b-a)));
  const u = phase(.081,.34)*(1-phase(.393,.78));
  const yaw = step.yaw + (step.endYaw-step.yaw)*u;
  step.turn = yaw-step.yaw;
  step.x = step.dx*u + (step.forward*u-B.body.position.z)*Math.sin(yaw);
  let height = Math.min(B.body.position.y,-.004);
  for (const f of step.feet) {
    const k = B.saw
      ? (f.lead ? phase(.075,.2)*(1-phase(.59,.78)) : phase(.2,.34)*(1-phase(.393,.59)))
      : (f.lead ? phase(.08,.292)*(1-phase(.489,.78)) : phase(.141,.34)*(1-phase(.393,.68)));
    const v = f.point.lerpVectors(t<.36 ? f.start : f.rest,f.stance,k);
    v.y += (B.saw ? .022 : .034)*4*k*(1-k);
    v.x -= step.x;
    v.applyAxisAngle(up,-yaw);
    v.x -= f.leg.position.x;
    v.z -= B.body.position.z;
    // Obniż biodra tylko tyle, ile wymaga zasięg nogi.
    const span = Math.sqrt(Math.max(0,.2598**2-v.x*v.x-v.z*v.z));
    height = Math.min(height,v.y+span-.3);
    f.angle = step.yaw+(step.endYaw-step.yaw)*k-yaw;
  }
  B.body.position.y = height;
  B.body.rotation.z = 0;
  for (const {point:v,leg,knee,foot,angle} of step.feet) {
    const h = .3+height-v.y;
    const d = Math.hypot(v.x,h,v.z);
    const a = -knee.position.y, b = -foot.position.y;
    const bend = Math.acos(THREE.MathUtils.clamp((d*d-a*a-b*b)/(2*a*b),-1,1));
    const thigh = Math.atan2(v.z,Math.hypot(h,v.x))+Math.atan2(b*Math.sin(bend),a+b*Math.cos(bend));
    leg.rotation.set(-thigh,0,Math.atan2(v.x,h),'ZXY');
    knee.rotation.x = bend;
    foot.quaternion.multiplyQuaternions(leg.quaternion,knee.quaternion).invert()
      .multiply(turn.setFromAxisAngle(up,angle));
  }
}

function applyPose(B, p, vibration) {
  // Zgięcie kolan skraca nogi. Oprzyj niższą podeszwę na ziemi,
  // a po przewróceniu przenieś punkt podparcia ze stóp na plecy.
  const legHeight = (thigh, knee) => 0.12 * Math.cos(thigh) + 0.14 * Math.cos(knee - thigh);
  const crouch = 0.26 - Math.max(legHeight(p.llx, p.lk)*Math.cos(p.llz), legHeight(p.rlx, p.rk)*Math.cos(p.rlz));
  const down = sm(clamp01((-p.lean - 0.45) / 1.05));
  const ground = Math.abs(Math.sin(p.side)) * 0.085 - crouch;
  B.body.position.set(0, Math.max(p.y, ground) + 0.055 * down, p.fx);
  B.body.rotation.set(p.lean, p.turn, p.side, 'YXZ');
  B.spine.rotation.set(p.sp, p.spy, p.spz);
  B.head.rotation.set(p.hx, p.hy, p.hz);
  skull.set(0,.165,0).multiply(B.head.scale).applyQuaternion(B.head.quaternion).add(B.head.position);
  hat.set(0,.288,-.012).multiply(B.head.scale).applyQuaternion(B.head.quaternion).add(B.head.position);
  fitArm(B,-1,p.lax,p.laz,p.le);
  fitArm(B,1,p.rax,p.raz,p.re);
  if (p.settle) {
    // Po odbiciu rozluźnij ramiona i oprzyj pięty na bruku.
    B.armL.quaternion.premultiply(turn.setFromAxisAngle(up,-.85*p.settle));
    B.armR.quaternion.premultiply(turn.setFromAxisAngle(up,(B.saw ? .42 : .78)*p.settle));
  }
  if (B.saw) {
    aimSaw(B,p,.8 + vibration);
    updateStarter(B,p);
  } else {
    const width=.101-.015*p.gloveBeat;
    reachPoint(B.armL,B.elbowL,-1,target.set(-width,.365+p.hx*.04-.042*p.gloveBeat,.283+.03*p.gloveBeat),.229,p.guardL,1.05,.08);
    reachPoint(B.armR,B.elbowR,1,target.set(width,.36-p.hx*.04-.042*p.gloveBeat,.283+.03*p.gloveBeat),.229,p.guardR,-1.05,.08);
  }
  const twist=THREE.MathUtils.clamp(p.spy*1.72+p.spz*.46,-1,1);
  const compress=clamp01(Math.max(0,p.sp)*2.1+(p.lk+p.rk)*.22)*(1-Math.abs(twist));
  for (const part of B.jacket) {
    const weights=part.morphTargetInfluences;
    weights[0]=Math.max(0,-twist);
    weights[1]=Math.max(0,twist);
    weights[2]=compress;
  }
  for (const {folds,el} of B.folds) {
    const flex = 1-Math.abs(el.quaternion.w);
    folds.scale.set(1+.12*flex,1-.47*flex,1+.12*flex);
  }
  // Oddzielny staw skokowy – podczas przysiadu but nie obraca się razem z piszczelem.
  B.footL.rotation.x = (p.llx - p.lk) * (1 - down);
  B.footR.rotation.x = (p.rlx - p.rk) * (1 - down);
  B.legL.rotation.set(-p.llx, 0, -p.llz,'XYZ'); B.kneeL.rotation.set(p.lk, 0, 0);
  B.legR.rotation.set(-p.rlx, 0, p.rlz,'XYZ'); B.kneeR.rotation.set(p.rk, 0, 0);
  if (p.fall) groundFall(B,p);
}

const starter = new THREE.Vector3(), grip = new THREE.Vector3(), up = new THREE.Vector3(0,1,0);
function updateStarter(B,p) {
  // Wylot i uchwyt mają stałe miejsca na obudowie. Dłoń podąża za uchwytem.
  B.spine.worldToLocal(B.weapon.localToWorld(starter.set(-.145,.012,.035)));
  B.spine.worldToLocal(B.weapon.localToWorld(grip.set(-.16,.012,.035)));
  grip.addScaledVector(target.set(-.26,.075,-.111),p.pull);
  B.handle.position.copy(grip);
  reachPoint(B.armL,B.elbowL,-1,grip,.135,p.reach);
  if (p.support) {
    B.spine.worldToLocal(B.bar.getWorldPosition(target));
    target.lerp(axis.set(-.19,.22,.187),1-p.prep);
    reachPoint(B.armL,B.elbowL,-1,target,.135,p.support);
  }
  B.fingers.rotation.x = -.39 - .31*(p.reach+p.support) + .84*p.open;
  forearm.multiplyQuaternions(B.armL.quaternion,B.elbowL.quaternion);
  turn.setFromEuler(wrist.set(0,0,Math.PI/2));
  B.hand.quaternion.identity().slerp(forearm.invert().multiply(B.handle.quaternion).multiply(turn),p.reach);
  if (p.support) {
    forearm.multiplyQuaternions(B.armL.quaternion,B.elbowL.quaternion);
    B.hand.quaternion.slerp(forearm.invert().multiply(B.handle.quaternion),p.support);
  }
  B.cord.position.lerpVectors(starter,grip,.5);
  B.cord.scale.y = grip.distanceTo(starter);
  B.cord.quaternion.setFromUnitVectors(up,grip.sub(starter).normalize());
}

// Jedna instancja to para ogniw z nitem i pochylonym zębem tnącym.
// Obie proste łączą się stycznie z półokręgami na nosie i pod osłoną.
const chainStart = .148, chainRun = .413-chainStart, chainRadius = .029;
const halfLoop = chainRun + Math.PI*chainRadius;
const linkMatrix = new THREE.Matrix4();

function createChain(mats) {
  function colored(geometry, hex) {
    const color = new THREE.Color(hex);
    const colors = new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count*3),3);
    for (let i=0; i<colors.count; i++) colors.setXYZ(i,color.r,color.g,color.b);
    return geometry.setAttribute('color',colors);
  }
  const pitch = halfLoop/16;
  const plates = [];
  for (const z of [-pitch/2,pitch/2]) {
    plates.push(colored(new THREE.BoxGeometry(.014,.011,pitch*.94).translate(0,0,z),0x383943));
    plates.push(colored(new THREE.CylinderGeometry(.0036,.0036,.017,8).rotateZ(Math.PI/2).translate(0,0,z),0xbfc4ce));
  }
  plates.push(colored(new THREE.BoxGeometry(.016,.013,.012).rotateX(.32).translate(0,.009,pitch/2),0xe2e7ef));
  mats.chain = std(0xffffff,{vertexColors:true,metalness:.36,roughness:.36});
  const chain = new THREE.InstancedMesh(mergeGeometries(plates),mats.chain,16);
  chain.name = 'Łańcuch piły';
  chain.userData.keep = true;
  chain.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Złote ogniwa ułatwiają śledzenie kierunku w małym kadrze.
  for (let i=0; i<chain.count; i++) chain.setColorAt(i,new THREE.Color(i%8 ? 0xffffff : 0xffb52c));
  chain.travel = chain.speed = 0;
  placeChain(chain);
  return chain;
}

function placeChain(chain) {
  for (let i=0; i<chain.count; i++) {
    const distance = (chain.travel + i*2*halfLoop/chain.count) % (2*halfLoop);
    const side = distance < halfLoop ? 1 : -1;
    const d = distance % halfLoop;
    const angle = Math.max(0,d-chainRun)/chainRadius;
    const z = Math.min(d,chainRun) + chainRadius*Math.sin(angle);
    linkMatrix.makeRotationX(angle + (side < 0 ? Math.PI : 0));
    linkMatrix.setPosition(0,-.01+side*chainRadius*Math.cos(angle),chainStart+(side>0 ? z : chainRun-z));
    chain.setMatrixAt(i,linkMatrix);
  }
  chain.instanceMatrix.needsUpdate = true;
}

function advanceChain(chain, speed, dt) {
  // Prędkość w jednostkach modelu na sekundę. Zmiana klipu nie zeruje fazy.
  if (dt <= 0 || (!speed && !chain.speed)) return;
  const tau = speed > chain.speed ? .075 : .145;
  const change = (speed-chain.speed)*(1-Math.exp(-dt/tau));
  chain.travel = (chain.travel + speed*dt - tau*change) % (2*halfLoop);
  chain.speed += change;
  if (chain.speed < .0001) chain.speed = 0;
  placeChain(chain);
}

// Twarz korzysta z zegara klipu – przy turbo i zwolnionym KO mimika nadąża za gestem.
function expression(B, clip, t) {
  const stunt = clip === 'showoff';
  const hurt = clip === 'ko' || clip === 'hit';
  const happy = (!B.saw && (stunt || clip === 'taunt')) || clip === 'victory' || clip === 'cheer' || clip === 'dance';
  const blink = clip === 'idle' ? Math.max(0, 1 - Math.abs(t - 2.4) / 0.095) : 0;
  const strain = clip === 'punch' ? sm(clamp01(t/.27))*(1-sm(clamp01((t-.36)/.3)))
    : stunt && B.saw ? sm(clamp01((t-.56)/.24))*(1-sm(clamp01((t-.8)/.36))) : 0;
  const shut = clip === 'ko' ? 1 : clip === 'hit' ? Math.max(0, 1 - t * 2.6) : blink;
  for (const { eye, pupil, brow, s } of B.eyes) {
    pupil.position.x = clip === 'idle' ? .007*Math.tanh(3*W(t,3.4)) : (B.saw ? .004 : -.004);
    pupil.position.y = clip === 'showoff' ? .006*Math.sin(Math.PI*t/1.6) : 0;
    eye.scale.y = (B.saw ? .77 : .79) * (1 - 0.92 * shut - .33*strain);
    brow.rotation.z = Math.PI / 2 + s * (hurt ? -0.34 : happy ? 0.04 : clip === 'punch' ? 0.55 : 0.3);
    brow.position.y = 0.21 - .009*strain + (happy ? 0.014 : clip === 'taunt' ? 0.016 * Math.sin(9 * t) : 0);
  }
  B.mouth.rotation.z = happy ? Math.PI : 0;
  B.mouth.scale.x = happy ? 1.4 : 1-.22*strain;
  B.mouth.scale.y = hurt ? 0.95 : happy ? 0.68 : 0.34+.48*strain;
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
    play(name, { fade = 0.18, then = 'idle', hold = false, variant = 0, stride = null, windup = 0 } = {}) {
      const c = CLIP_FN[name] ? name : 'idle';
      from = { ...pose }; fadeT = 0; fadeDur = fade;
      cur = { name: c, t: 0, then, variant, hold: hold || !!CLIP_FN[c].hold };
      if (c === 'punch') {
        if (stride) cur.stride = startStride(B,stride);
        if (B.saw) cur.windup = windup;
      }
      return CLIP_FN[c].dur+(cur.windup || 0);
    },
    get clip() { return cur.name; },
    get stride() { return cur.stride; },
    get fallYaw() { return pose.turn * pose.fall; },
    get engineSpeed() { return B.chain?.speed || 0; },
    get lift() { return Math.max(0, pose.y - 0.13 * this.fallen); },
    get fallen() { return Math.max(0, -Math.sin(pose.lean)); },
    update(dt) {
      const c = CLIP_FN[cur.name];
      const extra = cur.windup || 0;
      const duration = c.dur+extra;
      if (B.chain) {
        const active = Math.max(0,Math.min(dt,duration-cur.t));
        const start = cur.name === 'showoff' ? Math.min(active,Math.max(0,.7-cur.t)) : 0;
        const speed = cur.name === 'punch' ? .74 : cur.name === 'taunt' ? .34
          : cur.name === 'showoff' ? .54 : 0;
        advanceChain(B.chain,0,start);
        advanceChain(B.chain,speed,active-start);
        advanceChain(B.chain,0,dt-active);
      }
      cur.t += dt;
      if (!LOOP.has(cur.name) && cur.t >= duration && !cur.hold) { self.play(cur.then, { fade: 0.3 }); return self.update(0); }
      // Wydłuż wyłącznie fazę pełnego chwytu. Cięcie i odrzut zachowują tempo.
      const clock = cur.t-extra*clamp01((cur.t-.107)/(.066+extra));
      const t = LOOP.has(cur.name) ? clock % c.dur : Math.min(clock, c.dur);
      const target = c.fn(t, B.saw, cur.variant);
      varyMove(target,cur.name,t,cur.variant,B.saw);
      if (cur.name === 'victory' && t > .7) {
        const k = Math.sin(Math.PI*(t-.7)/1.2);
        target.spy += k*(B.saw ? .34 : -.42);
        target.hz += k*(B.saw ? -.12 : .21);
        target.raz -= k*(B.saw ? .4 : 1.1);
        target.le += k*(B.saw ? .8 : .4);
      }
      if (from && fadeT < fadeDur) {
        fadeT += dt; const u = sm(clamp01(fadeT / fadeDur));
        for (const k of KEYS) pose[k] = from[k] + (target[k] - from[k]) * u;
      } else { from = null; Object.assign(pose, target); }
      const rev = cur.name === 'punch' || cur.name === 'taunt' || (cur.name === 'showoff' && t > .7);
      applyPose(B, pose, rev ? .022*W(t,.09) : 0);
      if (cur.stride) stridePose(B,cur.stride,t);
      expression(B, cur.name, t);
    },
    setDim: dimmer(Object.values(mats)),
    dispose() {
      B.chain?.dispose();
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
    play(name, { fade = 0.18, then = 'idle', hold = false, variant = 0 } = {}) {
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
