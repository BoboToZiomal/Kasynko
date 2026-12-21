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
    // Łuk jarzmowy, skroń i gałąź żuchwy z owalnym przekrojem.
    bone.push(placed(new THREE.TorusGeometry(0.048, 0.012, 7, 18), { x: 0.165, y: 0.012, z: 0.088*s, sx: 1.18, sy: 0.91, rz: 0.22, ry: 0.28*s }),
      boneBetween(V(0.065, -0.035, 0.079*s), V(0.205, -0.05, 0.093*s), 0.02, 0.014),
      boneBetween(V(0.18, -0.056, 0.084*s), V(0.39, -0.075, 0.052*s), 0.017, 0.009),
      placed(new THREE.SphereGeometry(1, 14, 9), { x: 0.124, y: -0.127, z: 0.064*s, sx: 0.069, sy: 0.107, sz: 0.027, rz: 0.42 }),
      boneBetween(V(0.11, -0.21, 0.062*s), V(0.6, -0.127, 0.028*s), 0.031, 0.018, 1.08),
      boneBetween(V(0.09, -0.19, 0.065*s), V(0.06, -0.04, 0.062*s), 0.021, 0.014),
      boneBetween(V(0.21, -0.104, 0.052*s), V(0.42, -0.088, 0.038*s), 0.027, 0.013));
    for (let i = 0; i < 6; i++) {
      const x = 0.231 + i * 0.029;
      bone.push(placed(new THREE.CylinderGeometry(0.016, 0.011, 0.052 - i*0.002, 7),
        { x, y: -0.14 + i*0.004, z: (0.05 - i*0.002)*s, rz: 0.13 + 0.08*Math.sin(i) }));
    }
  }
  bone.push(placed(new THREE.SphereGeometry(0.032, 10, 8), { x: 0.592, y: -0.126, sx: 1.17, sy: 0.7, sz: 1.4 }));
  for (let i = -2; i <= 2; i++) bone.push(placed(new THREE.CylinderGeometry(0.011, 0.008, 0.051, 7),
    { x: 0.61 - 0.005*i*i, y: -0.09, z: i*0.017, rz: -0.17 }));
  const dark = [], eyes = [];
  for (const s of [1, -1]) {
    dark.push(placed(new THREE.SphereGeometry(0.04, 12, 10), { x: 0.165, y: 0.012, z: 0.082*s, sx: 1.24, sy: 0.93, sz: 0.55, rz: 0.22, ry: 0.28*s }),
      placed(new THREE.SphereGeometry(0.021, 10, 7), { x: 0.535, y: -0.031, z: 0.036*s, sx: 2.45, sy: 0.78, sz: 0.52, rz: 0.18 }));
    eyes.push(placed(new THREE.SphereGeometry(0.015, 10, 7), { x: 0.174, y: 0.012, z: 0.104*s, sx: 0.7, sy: 1.22 }));
  }
  return { bone: merge(bone), dark: merge(dark), eyes: merge(eyes) };
}

// Wspólna mapa barwy i mikrorzeźby. Stałe ziarno zachowuje wygląd w podglądzie.
export function boneTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const ctx = c.getContext('2d');
  let seed = 113;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const wash = ctx.createLinearGradient(0, 0, 0, 256);
  for (const [u, color] of [[0,'#b69b80'], [0.18,'#fff9ee'], [0.68,'#fffdf9'], [1,'#b69b80']]) wash.addColorStop(u, color);
  ctx.fillStyle = wash; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2300; i++) {
    ctx.fillStyle = i < 110 ? 'rgba(107,55,26,.055)' : 'rgba(67,36,19,.19)';
    ctx.beginPath(); ctx.ellipse(rnd()*256, rnd()*256, i < 110 ? rnd()*13 : rnd()*1.25, i < 110 ? rnd()*19 : rnd()*2, rnd(), 0, 7); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(60,30,14,.48)';
  for (let i = 0; i < 12; i++) {
    let x = rnd()*256, y = rnd()*256;
    ctx.beginPath(); ctx.moveTo(x,y);
    for (let j = 0; j < 8; j++) ctx.lineTo(x += rnd()*10-4, y += rnd()*6);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Tekstura płomieni/włosia: języki od podstawy (v=0) do końców (v=1), powtarzalna w poziomie. */
function hairTexture(fire) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.globalCompositeOperation = 'source-over';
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

/** Przekroje prostopadłe do osi X, od tyłu do przodu. Każdy pierścień
 * opisują środek i dwa promienie. Pozwala modelować fałdy i kształt twarzy. */
function sections(rows, n = 16) {
  const pos = [], uv = [], idx = [];
  rows.forEach(([x,y,z,h,w], i) => {
    for (let j = 0; j <= n; j++) {
      const a = 2*Math.PI*j/n;
      pos.push(x, y+h*Math.cos(a), z+w*Math.sin(a));
      uv.push(j/n, i/(rows.length-1));
      if (i && j) {
        const k = pos.length/3-1, prev = k-n-1;
        idx.push(prev-1,prev,k,prev-1,k,k-1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const oval = (x,y,z,sx,sy,sz,rz=0) =>
  placed(new THREE.SphereGeometry(1,12,8), {x,y,z,sx,sy,sz,rz});
const band = (x,y,z,r,thickness,ry=0,rz=0) =>
  placed(new THREE.TorusGeometry(r,thickness,6,18), {x,y,z,ry,rz});
const cord = (points,r) => new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3(points.map(p => V(...p))), 10, r, 6, false);

// Głowa ma własny układ współrzędnych. Początek w miejscu połączenia z karkiem.
function riderHead(type) {
  const bone = [], dark = [], trim = [], eyes = [], silk = [], accent = [];
  const sides = [-1,1];
  if (type === 'hood') {
    // Kaptur z wysuniętym daszkiem i ciemnym wnętrzem.
    accent.push(sections([
      [-.205,.034,0,.001,.001],[-.148,.082,0,.042,.044],[-.091,.058,0,.09,.086],
      [-.04,.018,0,.134,.119],[.025,.009,0,.138,.119],[.083,.022,0,.117,.103],
      [.105,.037,0,.098,.092],[.084,.033,0,.089,.084]
    ]));
    dark.push(oval(.08,.02,0,.031,.103,.096));
    trim.push(band(.104,.037,0,.094,.005,Math.PI/2));
    for (const s of sides) eyes.push(oval(.108,.034,s*.042,.009,.011,.024,.15));
  } else {
    bone.push(sections([
      [-.097,.02,0,.001,.001],[-.078,.024,0,.062,.064],[-.03,.026,0,.087,.09],
      [.019,.024,0,.086,.092],[.056,.022,0,.073,.082],[.084,.025,0,.047,.061],
      [.092,.025,0,.001,.001]
    ]), oval(.055,-.055,0,.039,.023,.052));
    dark.push(oval(.081,-.043,0,.019,.016,.051),
      placed(new THREE.ConeGeometry(.013,.029,5), {x:.092,y:-.014}));
    for (const s of sides) {
      bone.push(oval(.064,-.017,.06*s,.031,.016,.023,.24),
        boneBetween(V(.021,-.006,.068*s), V(.051,-.058,.044*s),.012,.011),
        boneBetween(V(.047,.063,.077*s), V(.098,.039,.01*s),.014,.011,1.08));
      dark.push(oval(.074,.019,.045*s,.032,.029,.036,.14));
      eyes.push(oval(.101,.019,.051*s,.009,.013,.012));
    }
    for (let i=-3;i<=3;i++) {
      bone.push(placed(new THREE.CylinderGeometry(.0068,.005,.021,7),
        {x:.102-.0018*i*i,y:-.035,z:.013*i}));
    }
  }
  if (type === 'skeleton') {
    // Szyszak z grzebieniem, nakarczkiem i osłonami policzków.
    silk.push(placed(new THREE.SphereGeometry(.108,20,10,0,Math.PI*2,0,1.62),
      {x:-.005,y:.053,sx:1.13,sy:.84}));
    trim.push(placed(new THREE.TorusGeometry(.11,.009,6,22),{x:-.005,y:.054,rx:Math.PI/2,sx:1.14}),
      cord([[-.12,.061,0],[-.08,.126,0],[0,.145,0],[.082,.114,0],[.118,.052,0]],.01));
    for (const s of sides) {
      silk.push(oval(-.008,.003,.091*s,.041,.08,.019,.23));
      trim.push(oval(.001,.027,.11*s,.019,.019,.006),
        boneBetween(V(-.033,.042,.105*s),V(.018,-.066,.093*s),.006,.006));
    }
    silk.push(sections([[-.29,.055,0,.001,.001],[-.204,.136,0,.041,.015],
      [-.122,.182,0,.052,.022],[-.048,.19,0,.055,.021],[.022,.162,0,.024,.016],[.045,.143,0,.001,.001]]));
  } else if (type === 'imp') {
    for (const s of sides) {
      accent.push(sections([[-.173,.167,.151*s,.001,.001],[-.116,.114,.146*s,.019,.022],
        [-.057,.087,.13*s,.031,.031],[.002,.08,.096*s,.04,.041],[.03,.071,.061*s,.022,.023]],10));
      bone.push(sections([[-.14,.04,.161*s,.001,.001],[-.06,.006,.119*s,.029,.014],
        [.012,.003,.071*s,.033,.015]],8));
      trim.push(band(-.067,.091,.132*s,.031,.005,Math.PI/2),
        band(-.087,.097,.14*s,.027,.004,Math.PI/2));
      silk.push(placed(new THREE.ConeGeometry(.011,.045,7),{x:.096,y:-.038,z:.039*s,rz:Math.PI}));
    }
  } else if (type === 'plague') {
    accent.push(oval(-.014,.091,0,.184,.014,.158,-.08),
      placed(new THREE.CylinderGeometry(.093,.082,.107,16),{x:-.022,y:.145,rz:.11}));
    silk.push(placed(new THREE.CylinderGeometry(.087,.085,.023,16),{x:-.018,y:.115,rz:.11}));
    bone.push(sections([[.057,-.009,0,.055,.071],[.101,-.008,0,.047,.064],
      [.162,-.03,0,.036,.038],[.215,-.066,0,.018,.019],[.237,-.113,0,.001,.001]]));
    for (const s of sides) {
      const ry = Math.PI/2-.59*s;
      accent.push(cord([[.1,.032,.063*s],[.038,.033,.09*s],[-.046,.043,.082*s],[-.088,.043,.032*s]],.01));
      trim.push(band(.099,.029,.055*s,.039,.008,ry));
      eyes.push(placed(new THREE.SphereGeometry(.033,14,9),{x:.099,y:.029,z:.055*s,sz:.52,ry}));
      for (let i=0;i<4;i++) dark.push(oval(.125+i*.019,-.017-i*.008,(.055-i*.008)*s,.005,.005,.004));
    }
  } else if (type === 'ice') {
    silk.push(placed(new THREE.CylinderGeometry(.115,.101,.044,12),{y:.075}));
    trim.push(placed(new THREE.TorusGeometry(.106,.007,6,18),{y:.059,rx:Math.PI/2}));
    for (let i=0;i<10;i++) {
      const a=i*Math.PI/5, x=Math.cos(a), z=Math.sin(a);
      const h=i===0 ? .226 : i%2 ? .112 : .168;
      accent.push(placed(new THREE.OctahedronGeometry(1),{x:x*.11,y:.087+h*.34,z:z*.11,
        sx:.033,sy:h*.61,sz:.034,rz:-x*.28,rx:z*.28}));
    }
    eyes.push(oval(.118,.079,0,.01,.025,.014));
  } else if (type === 'crutch') {
    // Skórzany kask lotnika, gogle i nauszniki.
    silk.push(placed(new THREE.SphereGeometry(.107,18,10,0,Math.PI*2,0,1.72),{y:.046,sy:.84}));
    dark.push(placed(new THREE.CylinderGeometry(.109,.11,.022,18),{y:.047}));
    for (const s of sides) {
      silk.push(oval(-.014,.008,.094*s,.052,.069,.018));
      trim.push(band(-.012,.013,.112*s,.033,.007),band(.1,.022,.054*s,.036,.008,Math.PI/2-.43*s));
      dark.push(oval(.104,.022,.054*s,.021,.033,.036));
      eyes.push(oval(.121,.026,.056*s,.006,.009,.015));
    }
    trim.push(oval(.121,.026,0,.008,.006,.022));
  }
  return {bone,dark,trim,eyes,silk,accent};
}

function riderBody(type) {
  const legs = [], leather = [], trim = [], silk = [], accent = [];
  const hip = V(-.04,.12), shoulder = V(.28,.27);
  const torso = sections([[-.082,.104,0,.014,.07],[-.046,.125,0,.069,.095],
    [.04,.158,0,.074,.086],[.115,.187,0,.083,.093],[.212,.23,0,.105,.126],
    [.271,.26,0,.101,.132],[.316,.28,0,.07,.092],[.34,.3,0,.022,.031]]);
  silk.push(torso);
  leather.push(oval(-.034,.112,0,.081,.069,.128));
  const collar = placed(new THREE.TorusGeometry(.086,.023,8,18),{x:.298,y:.288,ry:Math.PI/2,rz:.46});
  silk.push(collar,oval(.324,.306,0,.079,.072,.088,.43));
  trim.push(placed(new THREE.TorusGeometry(.079,.005,6,20),{x:.325,y:.301,ry:Math.PI/2,rz:.46}));
  if (type === 'plague' || type === 'hood') {
    accent.push(oval(.216,.308,0,.128,.055,.152,.39));
  }
  for (const s of [-1,1]) {
    const knee = V(.194,.012,.231*s), ankle = V(.043,-.27,.25*s);
    leather.push(boneBetween(V(hip.x,hip.y,.077*s),knee,.068,.042,1.03),
      boneBetween(knee,ankle,.043,.036,1.12),oval(.098,-.278,.25*s,.086,.037,.04,-.11));
    legs.push(oval(.201,.013,.254*s,.045,.043,.029),
      boneBetween(V(.158,-.058,.239*s),V(.147,-.077,.24*s),.048,.046,1.02));
    // Obramowania kurtki i warstwowe naramienniki.
    trim.push(cord([[-.039,.151,.093*s],[.064,.157,.09*s],[.178,.213,.12*s],[.262,.273,.132*s]],.006),
      cord([[.024,.207,.064*s],[.145,.27,.078*s],[.222,.308,.094*s]],.006));
    for (let j=0;j<2;j++) {
      const y=.256+j*.035, z=(.143-j*.009)*s;
      silk.push(oval(.273,y,z,.082,.042,.061,.16));
      trim.push(placed(new THREE.TorusGeometry(.063,.006,5,16),
        {x:.273,y:y-.009,z,rx:Math.PI/2,rz:.16,sx:1.28,sy:.96}));
    }
    trim.push(oval(.273,.288,.195*s,.017,.017,.008));
    if (type==='ice' || type==='imp') {
      for (let j=0;j<3;j++) accent.push(placed(new THREE.ConeGeometry(.025,.102-.018*j,6),
        {x:.209+j*.044,y:.341,z:.159*s,rz:.6,rx:.61*s}));
    }
    if (type==='hood') {
      for (let i=0;i<11;i++) trim.push(band(.3-i*.034,.292-i*.013-.076*Math.sin(i*Math.PI/10),
        s*(.111+.018*Math.sin(i*.32)),.017,.004,i%2*.94));
    }
  }
  if (type==='crutch') {
    for (const z of [-.122,-.166]) accent.push(boneBetween(V(-.22,.029,z),V(.255,.519,z),.014,.014));
    accent.push(oval(.255,.519,-.144,.037,.025,.089,.8),oval(.096,.354,-.144,.016,.015,.037));
  }
  if (type==='imp') {
    silk.push(cord([[-.04,.126,0],[-.213,.09,0],[-.332,.125,0],[-.397,.222,0]],.013));
    accent.push(placed(new THREE.ConeGeometry(.039,.086,4),{x:-.407,y:.247,rz:.48}));
  }
  return {legs,leather,trim,silk,accent,neck:boneBetween(shoulder,V(.399,.366),.044,.039,1.09)};
}

// Fałdy tkaniny utrzymują się w miejscu mocowania, koniec faluje za jeźdźcem.
function riderCloth(wide) {
  const geo = new THREE.PlaneGeometry(1,1,20,8);
  const pos = geo.attributes.position;
  function wave(t, stand) {
    for (let i=0;i<pos.count;i++) {
      const u=(i%21)/20, v=Math.floor(i/21)/4-1;
      const length = wide ? .72 : .584;
      const edge = u**5 * (wide ? .038*Math.cos(v*9) : .055*(1-Math.abs(v)));
      const ripple = Math.sin(t*8-u*7+v*.65)*u;
      pos.setXYZ(i, .291-length*u+edge,
        .351 + u*(.062-.248*stand)+.049*ripple-.027*v*v+.007*Math.cos(v*7),
        v*(wide ? .09+.125*u : .045+.014*u) + u*.038*Math.cos(t*6-u*5));
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }
  return {geo,wave};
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
  const patina = opts.patina || boneTexture();
  const boneMat = new THREE.MeshStandardMaterial({ map: patina, bumpMap: opts.low ? null : patina, bumpScale: 0.0016, color: look.bone, roughness: look.rough, metalness: look.metal, emissive: look.emissive });
  const hoofMat = new THREE.MeshStandardMaterial({ color: look.hoof, roughness: 0.5, metalness: 0.15 });
  const darkMat = new THREE.MeshBasicMaterial({ color: look.dark });
  const eyeMat = new THREE.MeshBasicMaterial({ toneMapped: false, color: look.eyes });
  const capMat = new THREE.MeshStandardMaterial({ color: look.cap, roughness: 0.83, emissive: look.cap, emissiveIntensity: 0.14 });
  const mats = [boneMat, hoofMat, darkMat, eyeMat, capMat];
  const texs = opts.patina ? [] : [patina];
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
    blending: hm === 'hair' ? THREE.NormalBlending : THREE.AdditiveBlending, opacity: hm === 'hair' ? 0.95 : 0.73 });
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
  const saddle = new THREE.Group(), jockey = new THREE.Group(), head = new THREE.Group();
  saddle.add(jockey);
  jockey.add(head);
  head.position.set(.416,.374,0);
  const frost = jt === 'ice';
  const brass = new THREE.MeshStandardMaterial({ color: frost ? 0xcdedff : 0xffc864, roughness: 0.35,
    metalness: 0.44, emissive: frost ? 0x18477b : 0x482308 });
  const accent = new THREE.MeshStandardMaterial({
    color: {imp:0x391415,hood:0x382230,plague:0x201e27,ice:0xabeaff,crutch:0xa96a3d}[jt] || 0x442026,
    roughness: frost ? .18 : .61, emissive: frost ? 0x3086cc : 0x0d0404, flatShading: frost });
  const face = jt === 'imp' ? new THREE.MeshStandardMaterial({color:0xc52c18,emissive:0x380604}) : boneMat;
  if (face !== boneMat) mats.push(face);
  mats.push(brass,accent);
  const bodyParts = riderBody(jt), headParts = riderHead(jt);
  const materials = {bone:face, dark:darkMat, eyes:eyeMat, silk:capMat, trim:brass, accent};
  const attach = (parent, parts, material) => {
    if (parts.length) parent.add(mesh(merge(parts),material));
  };
  for (const [part, pieces] of Object.entries(headParts)) attach(head,pieces,materials[part]);
  attach(saddle,bodyParts.legs,brass);
  attach(saddle,bodyParts.leather,hoofMat);
  for (const key of ['silk','trim','accent']) attach(jockey,bodyParts[key],materials[key]);
  jockey.add(mesh(bodyParts.neck,hoofMat));
  const cape = jt === 'hood' || jt === 'plague';
  const cloth = riderCloth(cape);
  const clothMat = (cape ? accent : capMat).clone();
  // Lamówka po obu stronach szarfy, bez drugiej siatki.
  const fabric = document.createElement('canvas');
  fabric.width = fabric.height = 128;
  const ctx = fabric.getContext('2d');
  ctx.fillStyle = '#' + clothMat.color.getHexString();
  ctx.fillRect(0,0,128,128);
  ctx.strokeStyle = frost ? '#d2f3ff' : '#ffc76a';
  ctx.lineWidth = 4;
  ctx.strokeRect(-6,7,128,114);
  ctx.lineWidth = 1;
  ctx.strokeRect(-6,13,122,102);
  const weave = new THREE.CanvasTexture(fabric);
  weave.colorSpace = THREE.SRGBColorSpace;
  texs.push(weave);
  clothMat.map = weave;
  clothMat.color.set(0xffffff);
  clothMat.side = THREE.DoubleSide;
  clothMat.roughness = .89;
  mats.push(clothMat);
  jockey.add(mesh(cloth.geo,clothMat));
  // Każda ręka ma własny punkt obrotu przy barku.
  const arms = [1,-1].map(s => {
    const arm = new THREE.Group();
    arm.position.set(0.28, 0.27, 0.12*s);
    const elbow = V(.05,-.17,.03*s), wrist = V(.26,-.22,-.03*s);
    attach(arm, [boneBetween(V(0,0),elbow,.053,.036,1.12),
      oval(.05,-.17,.03*s,.039,.037,.04)], capMat);
    attach(arm, [boneBetween(elbow,wrist,.034,.026,1.16),
      oval(.256,-.218,-.03*s,.038,.033,.031),
      oval(.245,-.204,-.052*s,.026,.015,.013,.46)], hoofMat);
    attach(arm, [boneBetween(V(.081,-.177,.021*s),V(.099,-.182,.016*s),.039,.037,1.03),
      boneBetween(V(.205,-.207,-.014*s),V(.216,-.21,-.017*s),.031,.031,1.04)], brass);
    jockey.add(arm);
    return arm;
  });
  saddle.scale.setScalar(1.3);
  root.add(saddle);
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
      m.position.set(-0.085, -0.08, 0.27 * s);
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
    gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const shMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
  mats.push(shMat);
  const sg = new THREE.PlaneGeometry(2.4, 0.9); sg.rotateX(-Math.PI / 2);
  const shadow = mesh(sg, shMat);
  shadow.position.y = 0.004; shadow.renderOrder = -1;
  root.add(shadow);
  const feet = new THREE.InstancedMesh(sg, shMat, legs.length);
  feet.frustumCulled = false;
  feet.renderOrder = -1;
  root.add(feet);

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), euler = new THREE.Euler();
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
    // Ukłon i świętowanie zależą od czasu podium, również po przewinięciu.
    const time = o.podiumTime ?? 0;
    const rise = Math.min(1, time * 1.8);
    const gesture = rise*rise*(3-2*rise);
    const beat = Math.sin(time*(3.2 + 0.16*(opts.variant || 1)) + idleOff);
    const win = o.place === 1;
    const bow = o.place === 2 ? 0.14 : 0.28;
    B.neck += gesture * (win ? 0.41 + 0.09*beat : -bow + 0.065*beat);
    skull.rotation.y = gesture * (win ? 0.24 : 0.14) * Math.sin(time*1.6 + idleOff);
    bodyG.position.set(0, B.y, 0);
    bodyG.rotation.z = B.pitch;
    bodyG.rotation.x = B.roll;
    foreG.rotation.z = -B.flex;
    hindG.rotation.z = B.flex;

    const contacts = [];
    for (const [index,L] of legs.entries()) {
      const g = P.legs.find((x) => x.id === L.leg.id);
      const pts = [g.root, g.knee, g.mid, g.fet, g.hoof];
      for (let i = 0; i < 4; i++) aim(L.bones[i], pts[i], pts[i + 1], g.z);
      L.hoof.position.set(g.hoof.x, g.hoof.y, g.z);
      const contact = Math.max(0, 1 - (g.hoof.y - DIM.hoofH) / 0.22);
      feet.setMatrixAt(index, m4.makeScale(0.16*contact, 1, 0.32*contact).setPosition(g.hoof.x, 0.008, g.z));
      L.hoof.rotation.set(0, 0, g.hoofAng);
      if (L.leg.fore) scap[L.leg.z > 0 ? 0 : 1].rotation.z = g.scap;   // ten sam kąt, co w gait.js (układ przodu)
      // postawienie kopyta (początek podpory) – do iskier spod kopyt
      const st = g.stance && stand < 0.5;
      if (st && !wasStance[g.id]) contacts.push({ x: g.hoof.x, z: g.z });
      wasStance[g.id] = st;
    }
    feet.instanceMatrix.needsUpdate = true;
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
        const w = 0.05*(1-u) + 0.16 * Math.sin(Math.PI*u) * (1 + 0.15 * Math.sin(T * 11 + i + k * 2.3));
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
    saddle.position.set(seat.x, DIM.pivotY + 0.20 + (seat.y - DIM.pivotY - 0.20) * 0.45, 0);
    saddle.rotation.z = fa * 0.35 + B.pitch * 0.1;
    const lean = 0.074 * (1 - stand) * Math.sin(2*Math.PI*(ph - 0.18))
      + stand * 0.035 * Math.sin(T*2 + idleOff) + gesture * (win ? 0.69 + 0.06*beat : -bow*0.57);
    // Obrót wokół bioder, buty pozostają w strzemionach.
    jockey.rotation.z = lean;
    jockey.position.set(-0.04 + 0.04*Math.cos(lean) + 0.12*Math.sin(lean),
      0.12 + 0.04*Math.sin(lean) - 0.12*Math.cos(lean), 0);
    // Stabilizacja wzroku w galopie, spojrzenie w stronę widowni na podium.
    head.rotation.z = -lean*.87 - saddle.rotation.z*.65 + .037*Math.sin(T*3+idleOff);
    head.rotation.y = .084*Math.sin(T*2.1+idleOff) + gesture*(win ? -.24 : .13*beat);
    cloth.wave(T+idleOff,stand);
    const salute = win ? gesture : 0;
    for (const arm of arms) arm.rotation.z = -0.15 - B.neck * 0.9 + (fa - lean) * 0.5;
    arms[0].rotation.x = salute * (0.73 + beat*0.14);
    arms[0].rotation.z += salute * (2.76 + beat*0.16);
    // Podczas podnoszenia pięści druga dłoń przejmuje obie wodze.
    root.updateMatrixWorld();
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const arr = reinGeo.attributes.position.array;
    [1, -1].forEach((s, i) => {
      const hand = (index, side) => V(0.26, -0.22, -0.03*side).applyMatrix4(arms[index].matrixWorld).applyMatrix4(inv);
      const h = hand(i, s);
      if (i === 0 && win) h.lerp(hand(1,-1), Math.min(1, salute*6));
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
    dispose() { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); texs.forEach((t) => t.dispose()); shadowTex.dispose(); root.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); },
  };
}
