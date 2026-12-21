/* Drezdenko kontra Chybice – scena 3D: miasteczko nocą, Makulacha (Drezdenko) z lewej, Binek (Chybice) z prawej.
   Postacie ustawiane są w miejscu ich „okienek” w układzie strony (anchors), więc scena pasuje do każdego ekranu:
   na komputerze stoją po bokach bębnów, na telefonie w pasku nad bębnami.
   Jedna pętla (gsap.ticker), pauza gdy karta ukryta albo scena poza ekranem, automatyczna jakość wg FPS. */
import * as THREE from '../../vendor/three/three.module.min.js';
import { gsap } from '../../vendor/gsap/gsap.esm.min.js';
import { buildTown } from './town.js?v=154';
import { proceduralFighter, gltfFighter, LOOKS } from './fighter.js?v=160';
import { QualityGovernor, LEVELS } from './quality.js';
import * as TX from './textures.js';
import { createReels } from './reels.js?v=160';
import { battleTL } from './battle.js?v=160';
import { createFx } from './fx.js';
import { bigwinTL } from './bigwin.js';
import { createUstawka } from './ustawka.js?v=140';
import { createBonus } from './bonus.js';

const WHO = { drezdenko: 'D', chybice: 'C' };
const FOV = 30, NEAR_Z = 0.38;          // wybrany zawodnik stoi o NEAR_Z bliżej kamery
const DIM = 0.94;                       // jasność zawodnika, za którym nie stoisz

// Krótki ślad tylko wzdłuż poruszającego się ostrza lub rękawicy.
// Próbki w przestrzeni sceny pozostają na miejscu podczas obrotu kamery.
function combatEffects(scene, F, glow) {
  const sources = ['D','C'].map(who=>{
    const saw = who === 'D', fighter = F[who].fighter;
    const part = fighter.object.getObjectByName(saw ? 'Piła' : 'Prawa rękawica');
    const vertices = new THREE.BufferAttribute(new Float32Array(8*3),3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',vertices);
    geometry.setIndex([0,1,2,2,1,3,2,3,4,4,3,5,4,5,6,6,5,7]);
    const colors = new Float32Array(8*3);
    for(let i=0;i<8;i++) colors.fill((1-Math.floor(i/2)/3)**2,i*3,i*3+3);
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
    const trail = new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({
      color:saw ? 0xffdb8b : 0xff643e,vertexColors:true,transparent:true,side:THREE.DoubleSide,
      blending:THREE.AdditiveBlending,depthWrite:false,forceSinglePass:true,
    }));
    trail.frustumCulled = false;
    trail.visible = false;
    scene.add(trail);
    return {who,part,saw,fighter,vertices,trail,samples:0};
  });
  const smoke = Array.from({length:7},()=>{
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map:glow,color:0xbbc5d0,depthWrite:false,transparent:true}));
    sprite.visible = false;
    scene.add(sprite);
    return {sprite,age:1};
  });
  const tip = new THREE.Vector3(), base = new THREE.Vector3(), prev = new THREE.Vector3();
  let next = 0, cooldown = 0;
  return dt=>{
    for (const source of sources) {
      const {who,part,saw,fighter,vertices,trail} = source;
      if (fighter !== F[who].fighter || fighter.clip !== 'punch') {
        trail.visible = false; source.samples = 0;
        continue;
      }
      part.localToWorld(saw ? tip.set(0,-.01,.44) : tip.set(0,-.15,.048));
      part.localToWorld(saw ? base.set(0,-.01,.26) : base.set(0,-.15,-.048));
      const speed = tip.distanceTo(prev.fromBufferAttribute(vertices,1))/Math.max(.001,dt);
      vertices.array.copyWithin(6,0,18);
      vertices.setXYZ(0,base.x,base.y,base.z);
      vertices.setXYZ(1,tip.x,tip.y,tip.z);
      vertices.needsUpdate = true;
      trail.visible = ++source.samples >= 4 && speed > .9 && dt < .055;
      trail.material.opacity = Math.min(.34,(speed-.9)*.077);
    }
    cooldown -= dt;
    const motor = sources[0];
    if (motor.fighter === F.D.fighter && motor.fighter.engineSpeed > .24 && cooldown <= 0) {
      const puff = smoke[next++ % smoke.length];
      motor.part.localToWorld(puff.sprite.position.set(.069,.018,.1));
      puff.age = 0;
      cooldown = .098;
    }
    for (const puff of smoke) {
      const {sprite,age} = puff;
      puff.age += dt;
      sprite.visible = age < .6;
      if (!sprite.visible) continue;
      sprite.position.y += dt*.24;
      sprite.position.x -= dt*(.08+age*.13);
      sprite.scale.setScalar(.046+age*.22);
      sprite.material.opacity = .24*(1-age/.6);
    }
  };
}

/**
 * container – element, w którym leży płótno (arena gry); anchors() → { band, D, C, grid, center } w pikselach względem containera:
 *   band – prostokąt płótna, D/C – „okienka” zawodników (stopy na dolnej krawędzi), grid – siatka bębnów (rysowana
 *   w drugim przebiegu, gdy podano symbole SYM), center – czy środek sceny jest odsłonięty.
 */
export async function createScene(container, { side = 'drezdenko', anchors, reduced = false, onProgress = () => {}, models = 'assets/nvp/', SYM = null, fxScale = () => 1 } = {}) {
  onProgress(0.5, 'Budowanie sceny');
  await TX.fontsReady();
  const mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 900;
  const canvas = document.createElement('canvas');
  canvas.className = 'nv3d-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.prepend(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.autoClear = false;            // dwa przebiegi: scena 3D, potem bębny w prostokącie siatki
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.background = TX.sky();
  scene.fog = new THREE.FogExp2('#0d1130', 0.032);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 120);

  // światła: niebo/ziemia, księżyc (cienie postaci), reflektor na wybranego zawodnika
  const hemi = new THREE.HemisphereLight('#7b88d8', '#3a2418', 1.15);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight('#a9bcff', 1.1);
  moon.position.set(-3, 7, 5); moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024); moon.shadow.bias = -0.0015; moon.shadow.normalBias = 0.02;
  const sc = moon.shadow.camera; sc.near = 1; sc.far = 20;
  scene.add(moon, moon.target);
  const fill = new THREE.DirectionalLight('#fff0df', 1.24);      // miękkie światło od strony widza – czytelne twarze
  scene.add(fill, fill.target);
  const spot = new THREE.SpotLight('#ffe2b8', 14, 7, 0.42, 0.65, 1.2);
  scene.add(spot, spot.target);
  // Ciepła kontra od sklepu oddziela sylwetki od ciemnych bloków, bez dodatkowej mapy cieni.
  const rim = new THREE.DirectionalLight('#ff9852', 1.65);
  rim.position.set(1, 1.6, -3);
  scene.add(rim);

  const town = buildTown();
  scene.add(town.root);
  // bonus: nocna ustawka (ogień, girlanda, publiczność) – k = 0 nic nie rysuje
  const U = createUstawka({ reduced });
  scene.add(U.root);
  const fogBase = scene.fog.color.clone(), fogWarm = new THREE.Color('#2a120c'), hemiBase = hemi.color.clone(), hemiWarm = new THREE.Color('#d0886a');

  // zawodnicy: uchwyt (pozycja, obrót) + postać; pod spodem cień i podświetlenie wybranego
  const glowT = TX.glow([[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,.4)'], [1, 'rgba(255,255,255,0)']]);
  const shadowT = TX.glow([[0, 'rgba(0,0,0,.75)'], [0.6, 'rgba(0,0,0,.3)'], [1, 'rgba(0,0,0,0)']]);
  const F = {};
  for (const who of ['D', 'C']) {
    const holder = new THREE.Group();
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.38), new THREE.MeshBasicMaterial({ map: shadowT, transparent: true, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.004;
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.62), new THREE.MeshBasicMaterial({ map: glowT, color: LOOKS[who].accent, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.006;
    holder.add(blob, ring);
    const fighter = proceduralFighter(who);
    holder.add(fighter.object);
    scene.add(holder);
    // b – pozycja na „ubitej ziemi” (walka): k = 0 u siebie, 1 na środku; x/y/z względem środka walki, rot – obrót
    F[who] = { holder, ring, blob, fighter, k: 0, X: 0, b: { k: 0, x: 0, y: 0, z: 0, rot: 0 } };
  }

  const updateCombatFx = reduced ? null : combatEffects(scene,F,glowT);
  // ── jakość ──
  let shadowsOn = null;
  function applyQuality(s) {
    renderer.setPixelRatio(s.pixelRatio);
    if (shadowsOn !== s.shadows) {
      shadowsOn = s.shadows;
      renderer.shadowMap.enabled = s.shadows;
      scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; }); });
    }
    if (W) renderer.setSize(W, H, false);
    fx?.setPixelRatio(renderer.getPixelRatio());
    U.setQuality({ particles: s.particles, lights: s.shadows });
  }
  const gov = new QualityGovernor({ target: mobile ? 45 : 60, start: mobile ? 1 : 0, devicePixelRatio: Math.min(devicePixelRatio || 1, 2), onChange: applyQuality });

  // ── układ: kamera i postacie dopasowane do okienek na stronie ──
  let W = 0, H = 0, gridR = null, reels = null, fx = null, bonus = null, band = { x: 0, y: 0, w: 0, h: 0 };
  // walka: środek ubitej ziemi przed planszą; k = przejście kamery (0 – zwykły kadr, 1 – zbliżenie na walkę)
  const B = { k: 0, cx: 0, zf: 1.15, cy: 0.74, shx: 0, shy: 0, fighting: false, orbit: 0, pull: 0, flash: 0, focus: 0 };
  const trackers = new Set();             // funkcje wołane co klatkę po ustawieniu kamery (np. napisy przy postaciach)
  const lay = { d: 6, cy: 0.8, tanH: Math.tan(THREE.MathUtils.degToRad(FOV / 2)) };
  function layout() {
    const a = anchors();
    if (!a || a.band.w < 10 || a.band.h < 10) return;
    const b = a.band;
    Object.assign(canvas.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
    W = Math.round(b.w); H = Math.round(b.h); band = b;
    if (a.grid) gridR = { x: a.grid.x - b.x, y: a.grid.y - b.y, w: a.grid.w, h: a.grid.h };
    if (reels && gridR) reels.layout(gridR.w, gridR.h);
    renderer.setSize(W, H, false);
    fx?.layout(W, H, renderer.getPixelRatio());
    camera.aspect = W / H;
    B.narrow = camera.aspect < 0.8;                           // telefon pionowo: walka bliżej, kamera ciaśniej
    const hpx = ((a.D.h + a.C.h) / 2) * 0.93;
    lay.d = (H / hpx) / (2 * lay.tanH);                       // wysokość postaci (1) = wysokość okienka
    const ndc = (r) => [((r.x + r.w / 2 - b.x) / W) * 2 - 1, 1 - ((r.y + r.h - b.y) / H) * 2];
    const [xd, yd] = ndc(a.D), [xc, yc] = ndc(a.C);
    lay.cy = -((yd + yc) / 2) * lay.d * lay.tanH - 0.06;              // stopy na dolnej krawędzi okienek
    const span = lay.d * lay.tanH * camera.aspect;
    F.D.X = xd * span; F.C.X = xc * span;
    lay.center = !!a.center;
    const scr = (x, z) => x * (lay.d - z) / lay.d;             // ten sam punkt na ekranie na innej głębokości
    town.layout({ L: F.D.X, R: F.C.X, scr, center: lay.center });
    U.layout({ L: F.D.X, R: F.C.X, scr, center: lay.center });
    bonus?.place();
    // cienie księżyca obejmują tylko okolice zawodników (ostrzejsze)
    const cx = (F.D.X + F.C.X) / 2, hw = Math.abs(F.C.X - F.D.X) / 2 + 1.2;
    moon.target.position.set(cx, 0, 0); moon.position.set(cx - 3, 7, 5);
    Object.assign(sc, { left: -hw, right: hw, top: 2.2, bottom: -1.5 }); sc.updateProjectionMatrix();
    placeFighters();
    placeCamera(0);
    if (!ticking) render();
  }
  function placeFighters() {
    for (const who of ['D', 'C']) {
      // Ogranicz krok w stronę kamery tak, by buty zostały nad podpisem.
      // Model i cień stoją na tej samej płaszczyźnie chodnika.
      const eye = lay.center ? .78 : lay.cy;
      const z = Math.min(NEAR_Z, .045 * lay.d / (eye + .045)) * F[who].k;
      const f = F[who], b = f.b, hx = f.X * (lay.d - z) / lay.d, hr = (who === 'D' ? 1 : -1) * 0.42;
      const stride = f.fighter.stride;
      f.holder.position.set(hx + (B.cx + b.x + (stride?.x || 0) - hx) * b.k, b.y, z + (B.zf + b.z - z) * b.k);
      f.holder.rotation.y = hr + (b.rot + (stride?.turn || 0) - hr) * b.k;
      // Cień przyklejony do bruku, nie do unoszących się stóp zawodnika.
      const rise = Math.max(0, b.y + (f.fighter.lift || 0));
      f.blob.position.y = 0.004 - b.y;
      f.blob.material.opacity = Math.max(0.28, 1 - rise * 2);
      const fallen = f.fighter.fallen || 0;
      const yaw = f.fighter.fallYaw || 0;
      f.blob.rotation.z = yaw;
      f.blob.position.x = -.46*Math.sin(yaw)*fallen;
      f.blob.position.z = -.59*Math.cos(yaw)*fallen;
      f.blob.scale.set(1 + rise * 0.7 + .31*fallen, 1 + rise * 0.7 + 2.7 * fallen, 1);
      f.ring.position.y = 0.006 - b.y;
      f.ring.material.opacity = 0.5 * f.k * (1 - b.k);
      f.fighter.setDim(Math.min(1, DIM + (1 - DIM) * Math.max(f.k, b.k)));
    }
    const c = F[WHO[cur]].holder.position, k = B.k;
    spot.position.set(c.x * 0.6 * (1 - k) + B.cx * k, 2.6 + 0.6 * k, c.z + 2.2 * (1 - k) + (B.zf + 1.6) * k);
    spot.target.position.set(c.x * (1 - k) + B.cx * k, 0.5, c.z * (1 - k) + B.zf * k);
    spot.angle = 0.42 + 0.25 * k;
    rim.intensity = 1.65 + k * (1.45 + 5 * B.flash);
    spot.intensity = 14 + k * (4 + 8 * B.flash);
  }
  // spokojny ruch kamery w spoczynku + delikatna paralaksa za kursorem (komputer)
  const sway = { px: 0, py: 0, tx: 0, ty: 0 };
  function placeCamera(t) {
    let x = 0, y = 0;
    if (!reduced) {
      x = (Math.sin(t * 0.37) * 0.6 + Math.sin(t * 0.23 + 1) * 0.4) * 0.011 * lay.d;
      y = Math.sin(t * 0.29 + 2) * 0.005 * lay.d;
      sway.px += (sway.tx - sway.px) * 0.04; sway.py += (sway.ty - sway.py) * 0.04;
      x += sway.px * 0.02 * lay.d; y += sway.py * 0.01 * lay.d;
    }
    // Na telefonie okno postaci jest u góry. Przesunięcie projekcji zamiast
    // kamery pod jezdnię utrzymuje chodnik i cienie pod butami.
    const eye = lay.center ? .78 : lay.cy;
    const shift = (eye-lay.cy) * (1-B.k) / (2*lay.d*lay.tanH);
    let px = x, py = eye + y, pz = lay.d, lx = x * 0.25, ly = eye + y * 0.25, lz = 0;
    if (B.k > 0) {   // zbliżenie na walkę: obaj zawodnicy i napisy nad nimi w kadrze (wąski ekran telefonu – mieści szerokość)
      const k = B.k, dist = Math.max(1.05, (B.narrow ? .97 : 1.02) / camera.aspect) / lay.tanH;
      // Krótki łuk na kontrze, z odjazdem zostawiającym miejsce na upadek.
      // Na wąskim ekranie zostaw miejsce na obie sylwetki i mnożniki.
      const close = B.focus*(.18+.82*THREE.MathUtils.smoothstep(camera.aspect,.77,1.35));
      const middle = (F.D.holder.position.x+F.C.holder.position.x)*.5;
      const aimX = B.cx+THREE.MathUtils.clamp(middle-B.cx,-.16,.16)*close;
      const radius = dist * (1 + B.pull - .205*close);
      const eyeLevel = B.cy-.114*close;
      px += (aimX + Math.sin(B.orbit) * radius + B.shx - px) * k;
      py += (eyeLevel + B.shy - py) * k;
      pz += (B.zf + Math.cos(B.orbit) * radius - pz) * k;
      lx += (aimX - lx) * k; ly += (eyeLevel - ly) * k; lz += (B.zf - lz) * k;
    }
    camera.position.set(px, py, pz);
    fill.position.set(px, py + 1.5, pz); fill.target.position.set(lx, 0.5, lz);
    camera.lookAt(lx, ly, lz);
    if (shift) camera.setViewOffset(W,H,0,H*shift,W,H);
    else camera.clearViewOffset();
  }
  const onPointer = (e) => {
    const r = container.getBoundingClientRect();
    sway.tx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
    sway.ty = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
  };
  if (!mobile && !reduced) container.addEventListener('pointermove', onPointer);

  // ── strona: wybrany zawodnik wychodzi do przodu i jest podświetlony ──
  let cur = side;
  F[WHO[cur]].k = 1;
  function setSide(s, animate = true) {
    if (!WHO[s]) return;
    cur = s;
    for (const who of ['D', 'C']) {
      const k = WHO[s] === who ? 1 : 0;
      gsap.killTweensOf(F[who]);
      if (animate && !reduced) gsap.to(F[who], { k, duration: 0.7, ease: 'power2.inOut', onUpdate: placeFighters });
      else { F[who].k = k; placeFighters(); }
    }
    if (animate) act(s, reduced ? 'taunt' : 'showoff');
    if (!ticking) render();
  }

  /** Środek siatki bębnów w pikselach względem containera (tu stoi napis wielkiej wygranej). */
  const gridCenter = () => {
    const g = gridR && gridR.w > 4 ? gridR : { x: 0, y: 0, w: W, h: H };
    const cx = g.x + g.w / 2, cy = g.y + g.h / 2;
    return { x: band.x + cx, y: band.y + cy, cx, cy, w: g.w, h: g.h, W, H };   // x/y – względem containera, cx/cy – płótna
  };
  const _v = new THREE.Vector3();
  function contact(who) {
    const saw = who === 'D';
    const part = F[who].fighter.object.getObjectByName(saw ? 'Piła' : 'Prawa rękawica');
    if (!part) return null;
    return project(part.localToWorld(saw ? _v.set(0,-.01,.44) : _v.set(0,-.16,.005)));
  }
  function project(p, y = 0) {
    if (typeof p === 'string') { const h = F[p].holder.position; _v.set(h.x, h.y + y, h.z); } else _v.set(p.x, p.y, p.z);
    _v.project(camera);
    return { x: band.x + ((_v.x + 1) / 2) * W, y: band.y + ((1 - _v.y) / 2) * H };
  }

  // ── animacje postaci ──
  const timers = new Set();
  const later = (s, fn) => { const id = setTimeout(() => { timers.delete(id); fn(); }, s * 1000); timers.add(id); };
  function act(s, clip, opts) { const f = F[WHO[s] || s]; return f ? f.fighter.play(clip, opts) : 0; }
  function react(kind, data = {}) {
    const mine = cur, other = cur === 'drezdenko' ? 'chybice' : 'drezdenko';
    if (kind === 'win') act(mine, 'cheer');
    else if (kind === 'bigwin') act(mine, 'victory', { then: 'cheer' });
    else if (kind === 'bonus') { act(mine, 'taunt'); later(0.25, () => act(other, 'taunt')); }
    else if (kind === 'battle') {
      const w = data.winner === 'D' ? 'drezdenko' : 'chybice', l = w === 'drezdenko' ? 'chybice' : 'drezdenko';
      act(w, 'victory'); act(l, 'ko'); later(2.4, () => act(l, 'idle', { fade: 0.6 }));
    }
  }

  // ── pętla ──
  let disposed = false, ticking = false, visible = document.visibilityState !== 'hidden', onScreen = true, last = 0, clock = 0;
  const fps = { frames: 0, acc: 0, value: 0, min: Infinity };
  function render() {
    renderer.info.reset();
    renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H);
    renderer.clear();
    renderer.render(scene, camera);
    if (reels && reels.view.fade > 0 && gridR && gridR.w > 4) {
      const y = H - (gridR.y + gridR.h);
      renderer.setViewport(gridR.x, y, gridR.w, gridR.h); renderer.setScissor(gridR.x, y, gridR.w, gridR.h);
      renderer.setScissorTest(true); renderer.clearDepth();
      renderer.render(reels.scene, reels.cam);
      renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H);
    }
    if (fx && fx.active()) { renderer.clearDepth(); renderer.render(fx.scene, fx.cam); }   // trzeci przebieg: wielka wygrana
  }
  let gestureAt = 3.8, gestureIndex = 0;
  const gestures = [['both',0],['C','showoff'],['D','adjust'],['D','showoff'],
    ['both',1],['C','adjust'],['D','taunt'],['C','taunt']];
  function tick() {
    if (disposed) return;
    const now = performance.now();
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
    last = now; clock += dt;
    gov.tick(dt);
    fps.frames++; fps.acc += dt;
    if (fps.acc >= 1) { fps.value = fps.frames / fps.acc; fps.min = Math.min(fps.min, fps.value); fps.frames = 0; fps.acc = 0; }
    town.update(reduced ? 0 : clock, B.k, U.state.k);
    if (!B.fighting) {
      if (!reduced && !U.root.visible && clock > gestureAt && F.C.fighter.clip === 'idle' && F.D.fighter.clip === 'idle') {
        const [who,action] = gestures[gestureIndex++ % gestures.length];
        if (who==='both') {
          act('D','faceoff',{variant:action});
          act('C','faceoff',{variant:action});
        } else act(who,action);
        gestureAt = clock + 5.5;
      }
      F.D.fighter.update(dt); F.C.fighter.update(dt);
    }
    reels?.update(dt);
    fx?.update(dt);
    if (U.root.visible || U.state.k > 0) {
      U.px(H * renderer.getPixelRatio() / (2 * lay.tanH));
      U.update(dt);
      const k = U.state.k;
      scene.fog.color.copy(fogBase).lerp(fogWarm, k * 0.6); hemi.color.copy(hemiBase).lerp(hemiWarm, k * 0.5);
    }
    placeFighters();
    updateCombatFx?.(dt);
    placeCamera(clock);
    camera.updateMatrixWorld();
    trackers.forEach((fn) => fn());
    render();
  }
  function schedule() {
    const on = visible && onScreen && !disposed;
    if (on && !ticking) { ticking = true; last = 0; gsap.ticker.add(tick); }
    if (!on && ticking) { ticking = false; gsap.ticker.remove(tick); }
  }
  const onVis = () => { visible = document.visibilityState !== 'hidden'; schedule(); };
  document.addEventListener('visibilitychange', onVis);
  const io = new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; schedule(); }, { threshold: 0.01 });
  io.observe(container);
  const ro = new ResizeObserver(() => layout());
  ro.observe(container);
  (anchors.observe || []).forEach((el) => el && ro.observe(el));

  fx = createFx({ reduced, particles: () => gov.settings.particles * fxScale() });   // efekty wyłączone w profilu → bez monet
  bonus = createBonus({ act, get fx() { return fx; }, U, hemi, container, reduced, get side() { return WHO[cur]; }, gridCenter, render: () => { if (!ticking) render(); } });
  applyQuality(gov.settings);
  if (SYM) {
    onProgress(0.6, 'Bębny');
    try { reels = await createReels({ renderer, SYM, reduced }); } catch (e) { console.warn('nvp3d: bębny', e); reels = null; }
  }
  layout();
  setSide(side, false);
  F.D.fighter.update(0); F.C.fighter.update(0);
  render();
  requestAnimationFrame(() => canvas.classList.add('on'));
  schedule();
  onProgress(0.8, 'Zawodnicy');

  // ── modele .glb (opcjonalne): lista w assets/nvp/models.json, np. {"mietek": true, "rysiek": true} ──
  const loaded = (async () => {
    let list = {};
    try {
      const res = await fetch(new URL(`${models}models.json`, document.baseURI), { cache: 'no-cache' });
      if (res.ok) list = await res.json();
    } catch { /* brak listy = postacie zastępcze */ }
    const files = { D: list.mietek && 'mietek.glb', C: list.rysiek && 'rysiek.glb' };
    const todo = Object.entries(files).filter(([, f]) => f);
    let done = 0;
    await Promise.all(todo.map(async ([who, file]) => {
      try {
        const g = await gltfFighter(who, new URL(models + file, document.baseURI).href, (p) => onProgress(0.8 + 0.2 * ((done + p) / todo.length), 'Modele postaci'));
        if (disposed) { g.dispose(); return; }
        const f = F[who];
        f.holder.remove(f.fighter.object); f.fighter.dispose();
        f.fighter = g; f.holder.add(g.object);
        placeFighters();
      } catch (e) { console.warn('nvp3d: model', file, e.message); }
      done++;
    }));
    onProgress(1, 'Gotowe');
  })();

  return {
    canvas, loaded, reels,
    setSide, act, react, relayout: layout,
    /** Punkt sceny (x, y, z) albo zawodnik ('D'/'C' + wysokość) → piksele względem containera. */
    project,
    /** Walka mnożników (oś czasu GSAP); wynik (zwycięzca, mnożniki) wyłącznie z ev = zdarzenie z serwera. */
    battle: (ev, opts) => battleTL({ F, B, act, project, contact, variant:opts?.variant, trackers, hemi, reels, container, reduced, render: () => { placeFighters(); placeCamera(clock); if (!ticking) render(); } }, ev, opts),
    /** Wielka wygrana (oś czasu GSAP): kwota i próg wyłącznie z ev = zdarzenie 'result' z serwera. */
    bigwin: (ev, opts) => bigwinTL({ F, act, fx, reels, hemi, container, reduced, side: WHO[cur], gridCenter, render: () => { if (!ticking) render(); } }, ev, opts),
    /** Nocna ustawka (bonus): state.k 0–1 (tween), cheer(siła, czas) – wiwaty publiczności. */
    ustawka: { state: U.state, cheer: (s, d) => U.cheer(s, d) },
    /** Bonus: HUD (spiny, wygrana bonusu) i ekrany przejściowe; liczby wyłącznie ze zdarzeń sekwencera (serwer). */
    bonus,
    get side() { return cur; },
    /** Do testów i pomiarów. */
    stats() {
      const i = renderer.info.render;
      return { fps: Math.round(fps.value), minFps: fps.min === Infinity ? null : Math.round(fps.min), quality: LEVELS[gov.level].id, pixelRatio: renderer.getPixelRatio(), calls: i.calls, triangles: i.triangles,
        fighters: { D: F.D.fighter.kind, C: F.C.fighter.kind }, clips: { D: F.D.fighter.clip, C: F.C.fighter.clip }, ticking };
    },
    _debug: { THREE, scene, camera, renderer, F, gov, town, lay, B, fx, U },
    dispose() {
      disposed = true; schedule();
      timers.forEach(clearTimeout);
      gsap.killTweensOf([F.D, F.C, F.D.b, F.C.b, B, fx.state, hemi, U.state]);
      trackers.clear();
      io.disconnect(); ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      container.removeEventListener('pointermove', onPointer);
      F.D.fighter.dispose(); F.C.fighter.dispose();
      reels?.dispose();
      fx?.dispose();
      bonus?.dispose();
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of ms) { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); }
      });
      scene.background?.dispose?.();
      renderer.dispose(); renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
