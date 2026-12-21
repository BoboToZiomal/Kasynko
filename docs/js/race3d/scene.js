/* Piekielny Wyścig – scena 3D całej rundy. Wszystko jest funkcją czasu rundy z serwera (ms od początku rundy)
   oraz anim + order z serwera: położenia koni (sim.js), ujęcia kamery (camera.js), drzwi bramek, podium.
   Dwóch graczy w tej samej chwili widzi to samo; spóźniony gracz od razu trafia we właściwy moment biegu.
   Zakłady gracza nie są tu w ogóle przekazywane – przebieg nie może od nich zależeć.

   Jakość: regulator FPS (js/fx/quality.js) – przy spadku klatek mniejsza rozdzielczość, mniej cząsteczek, rzadszy tłum.

   API: createRaceScene(canvas, { low }) → { setRound({ roundId, anim, order }), frame(roundMs, dt), info(roundMs),
        resize(w, h), dispose(), quality } */
import * as THREE from '../../vendor/three/three.module.min.js';
import { createHorse, boneTexture } from './horse.js';
import { createTrack, PODIUM, STEP_H, STEP_X } from './track.js';
import { createFx } from './fx.js';
import { createDirector, TIMING, RACE_START, PODIUM_START } from './camera.js';
import { createRace, RACE, laneZ } from './sim.js';
import { QualityGovernor } from '../fx/quality.js';

const IDS = [1, 2, 3, 4, 5, 6];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };

export function createRaceScene(canvas, { low = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.28;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x1c0707, 40, 170);
  const target = new THREE.Vector3();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 900);
  scene.add(camera);

  const patina = boneTexture();
  const track = createTrack({ low, patina });
  const fx = createFx({ low });
  scene.add(track.group, fx.group);
  const horses = IDS.map((h) => {
    const o = createHorse({ variant: h, number: h, low, patina });
    o.phOff = (h * 0.373) % 1;                       // konie nie galopują w tym samym takcie
    scene.add(o.root);
    return o;
  });

  // zaciemnienie przy cięciu na podium (płaski czworokąt tuż przed kamerą)
  const fadeMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
  const fadeQ = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), fadeMat);
  fadeQ.position.z = -0.5; fadeQ.renderOrder = 999; fadeQ.frustumCulled = false;
  camera.add(fadeQ);

  // regulator jakości: start „wysoka” (albo „niska” na słabszym sprzęcie), cel 60 FPS
  let W = 1, H = 1;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const governor = new QualityGovernor({
    target: 60, start: low ? 2 : 0, devicePixelRatio: dpr,
    onChange(q) {
      renderer.setPixelRatio(q.pixelRatio);
      renderer.setSize(W, H, false);
      fx.setDensity(low ? Math.min(1, q.particles / 0.35) : q.particles);
      track.setCrowd(q.id === 'min' ? 0.5 : 1);
    },
  });
  renderer.setPixelRatio(governor.settings.pixelRatio);
  fx.setDensity(low ? 1 : governor.settings.particles);

  const frustum = new THREE.Frustum(), projView = new THREE.Matrix4(), sphere = new THREE.Sphere(new THREE.Vector3(), 2.4);
  const director = createDirector();
  director.build(null);
  let race = null, key = '', sceneT = 0;

  function setRound({ roundId, anim, order } = {}) {
    const k = `${roundId}:${anim || ''}:${(order || []).join('')}`;
    if (k === key) return;
    key = k;
    race = anim && Array.isArray(order) && order.length === 6 ? createRace(anim, order) : null;
    director.build(race);
  }

  /** Stan biegu w chwili rundy (null przed startem / bez danych). */
  function stateAt(roundMs) {
    if (!race) return null;
    return race.at(Math.min(TIMING.RACE, roundMs - RACE_START));
  }

  function frame(roundMs, dt = 1 / 60, standView = false) {
    const raceMs = roundMs - RACE_START;
    const st = raceMs >= 0 ? stateAt(roundMs) : null;
    const rate = st ? st.rate : 1;
    sceneT += dt * rate;                               // zwolnione tempo spowalnia też płomienie i iskry
    const podium = race && roundMs >= PODIUM_START;
    let lead = 0, mid = 0;

    horses.forEach((H, i) => {
      const h = i + 1;
      if (podium) {
        const k = race.order.indexOf(h);
        H.root.visible = k < 3;
        if (k < 3) {
          H.root.position.set(PODIUM.x + STEP_X[k], STEP_H[k], PODIUM.z - 0.3);
          H.root.rotation.y = -Math.PI / 2 + [0.26, 0.48, -0.48][k];            // przodem do kamery
          const podiumTime = (roundMs - PODIUM_START) / 1000;
          H.update(H.phOff, { stand: 1, t: podiumTime + h, place: k + 1, podiumTime });
        }
        return;
      }
      H.root.visible = true;
      H.root.rotation.y = 0;
      const p = st ? st.horses[i] : null;
      const x = p ? p.x : 0;
      const vSim = p ? p.v / rate : 0;
      const stand = p ? 1 - smooth(vSim / 5) : 1;
      H.root.position.set(x - RACE.NOSE, 0, laneZ(h));
      const P = H.update(x / H.stride + H.phOff, { stand, t: sceneT + h });
      if (vSim > 4 && P.contacts.length) for (const c of P.contacts) fx.burst(H.root.position.x + c.x, laneZ(h) + c.z, Math.min(1, vSim / 11));
      lead = Math.max(lead, x); mid += x / 6;
    });

    const gate = raceMs < 0 ? 0 : smooth(raceMs / 380);
    let hype = 0.12;
    if (st) hype = 0.35 + 0.65 * smooth((raceMs - (race.finishMs - 3500)) / 3000);
    if (podium) hype = 0.9;
    track.update(sceneT, { gate, hype, podium, focus: mid, standView });
    fx.update(dt * rate, sceneT);

    const c = director.frame(roundMs / 1000, { lead, mid });
    camera.position.set(c.p[0], c.p[1], c.p[2]);
    // Krótki impuls przy otwarciu boksów i narastający rytm przed finiszem.
    const sec = raceMs / 1000;
    const shake = st && !podium && !low ? smooth(sec / 0.25) *
      (0.022 * Math.exp(-sec*1.5) + 0.013 * hype * smooth(rate)) : 0;
    target.set(c.t[0], c.t[1] + shake * (Math.sin(sec*31) + 0.42*Math.cos(sec*47)), c.t[2]);
    // W pionie odsuń kamerę wzdłuż osi widzenia. Zachowaj zbliżenie na metę.
    const minAspect = podium ? 0.96 : 0.77;
    if (camera.aspect < minAspect) {
      const distance = minAspect / Math.max(0.25, camera.aspect);
      camera.position.sub(target).multiplyScalar(distance).add(target);
    }
    if (standView && !podium) {
      camera.position.set(mid+4,3.25,-5.7);
      target.set(mid,3.85,-17);
    }
    camera.lookAt(target);
    // ekran wąski (telefon): szerszy kąt w pionie, żeby stawka mieściła się w poziomie
    const fov = c.fov * Math.min(1.6, Math.max(1, 1.6 / camera.aspect));
    if (Math.abs(camera.fov - fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
    fadeMat.opacity = c.fade;
    fadeQ.visible = c.fade > 0.001;
    // koń poza kadrem w ogóle nie idzie do rysowania (~45 wywołań na konia) – kula 2,4 m wokół tułowia
    camera.updateMatrixWorld();
    projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projView);
    for (const H of horses) {
      if (!H.root.visible) continue;
      sphere.center.set(H.root.position.x, H.root.position.y + 1.1, H.root.position.z);
      H.root.visible = frustum.intersectsSphere(sphere);
    }
    renderer.render(scene, camera);
    governor.tick(dt);
  }

  /** Dla interfejsu: kolejność na żywo (koń 1…6) i kto już minął metę. */
  function info(roundMs) {
    const st = roundMs >= RACE_START ? stateAt(roundMs) : null;
    if (!st) return { ranks: null, finished: [] };
    return { ranks: st.ranks, finished: st.ranks.filter((h) => st.horses[h - 1].finished), rate: st.rate };
  }

  function resize(w, h) {
    W = w; H = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function dispose() {
    director.dispose();
    horses.forEach((H) => H.dispose());
    track.dispose(); fx.dispose(); patina.dispose();
    fadeQ.geometry.dispose(); fadeMat.dispose();
    renderer.dispose();
    renderer.forceContextLoss?.();
  }

  return { setRound, frame, info, resize, dispose, renderer, horses, track, get race() { return race; }, get quality() { return { level: governor.settings.id, fps: governor.fps }; } };
}
