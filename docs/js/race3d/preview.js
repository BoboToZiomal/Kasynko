/* Piekielny Wyścig – strona podglądu jednego konia (race-podglad.html). Bez linku w menu; do oglądania galopu.
   Parametry adresu: ?v=1…6 (koń), ?ph=0.25 (zatrzymana faza), ?cam=side|front|rear|legs, ?stand=1 (stoi), ?ui=0 (bez panelu). */
import * as THREE from '../../vendor/three/three.module.min.js';
import { createHorse } from './horse.js';
import { VARIANTS } from './variants.js';

const q = new URLSearchParams(location.search);
const cv = document.getElementById('cv');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x12070a);
scene.fog = new THREE.Fog(0x12070a, 7, 22);
const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);

// światło: chłodny księżyc z góry, żar lawy od dołu i z tyłu
scene.add(new THREE.HemisphereLight(0x8a7068, 0x3a0c04, 0.85));
const moon = new THREE.DirectionalLight(0xe8e0ff, 1.35); moon.position.set(2, 6, 5); scene.add(moon);
const lava = new THREE.PointLight(0xff5a1a, 18, 9, 1.6); lava.position.set(-1.2, 0.3, -1.6); scene.add(lava);
const rim = new THREE.DirectionalLight(0xff8a3a, 1.1); rim.position.set(-4, 2, -3); scene.add(rim);

// popękana ziemia: tekstura z pęknięciami świecącymi od lawy; przesuwa się pod koniem (bieg w miejscu)
function crackTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#1b1210'; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${40 + Math.random() * 30},${25 + Math.random() * 15},${20},${Math.random() * 0.35})`; x.fillRect(Math.random() * 512, Math.random() * 512, 3 + Math.random() * 10, 2 + Math.random() * 6); }
  const crack = (px, py, a, n, w) => {
    x.beginPath(); x.moveTo(px, py);
    for (let i = 0; i < n; i++) { a += (Math.random() - 0.5) * 0.9; px += Math.cos(a) * 14; py += Math.sin(a) * 14; x.lineTo(px, py); if (Math.random() < 0.12 && w > 1) crack(px, py, a + (Math.random() - 0.5) * 2, n / 2, w * 0.6); }
    x.lineWidth = w + 3; x.strokeStyle = 'rgba(255,90,20,0.25)'; x.stroke();
    x.lineWidth = w; x.strokeStyle = '#ff7a2a'; x.stroke();
  };
  for (let i = 0; i < 9; i++) crack(Math.random() * 512, Math.random() * 512, Math.random() * 6.28, 18, 2.2);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 3); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const groundTex = crackTexture();
const ground = new THREE.Mesh(new THREE.PlaneGeometry(36, 18), new THREE.MeshStandardMaterial({ map: groundTex, emissiveMap: groundTex, emissive: 0x8a3a18, emissiveIntensity: 0.55, roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

let VAR = Math.min(6, Math.max(1, +(q.get('v') || 1)));
let horse = createHorse({ variant: VAR, number: VAR });
document.querySelector('.t').textContent = `${VARIANTS[VAR].name} – podgląd galopu`;
const STAND = +(q.get('stand') || 0);
scene.add(horse.root);

const CAMS = {
  side: { p: [0.25, 1.0, 3.9], t: [0.1, 0.95, 0] },
  front: { p: [3.6, 1.5, 2.6], t: [0.3, 1.1, 0] },
  jockey: { p: [1.32, 2.32, 1.18], t: [0.29, 1.92, 0] },
  rear: { p: [-3.2, 1.6, 2.6], t: [-0.1, 0.9, 0] },
  legs: { p: [0.3, 0.55, 2.6], t: [0.1, 0.45, 0] },
};
let cam = q.get('cam') || 'side';
const setCam = (k) => {
  cam = CAMS[k] ? k : 'side';
  const c = CAMS[cam]; camera.position.set(...c.p); camera.lookAt(...c.t);
  document.querySelectorAll('[data-cam]').forEach((b) => b.classList.toggle('on', b.dataset.cam === cam));
};
setCam(cam);
const rider = document.getElementById('rider');
for (const [id, variant] of Object.entries(VARIANTS)) rider.add(new Option(variant.name,id));
rider.value = String(VAR);
rider.onchange = () => {
  scene.remove(horse.root);
  horse.dispose();
  VAR = Number(rider.value);
  horse = createHorse({ variant: VAR, number: VAR });
  scene.add(horse.root);
  document.querySelector('.t').textContent = VARIANTS[VAR].name + ' – podgląd galopu';
};

const FREQ = 2.2, L = 0.82;                         // kroki galopu na sekundę, długość podpory (m)
const speed = () => horse.stride * FREQ;                  // prędkość biegu wynikająca z podpory (m/s) – kopyta nie ślizgają się
let ph = +(q.get('ph') || 0), paused = q.has('ph'), tempo = 1, groundX = 0;
if (q.get('ui') === '0') document.getElementById('ui').style.display = 'none';

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  // Utrzymaj całą sylwetkę także w pionie.
  camera.fov = Math.max(38, THREE.MathUtils.radToDeg(2 * Math.atan(0.5 / camera.aspect))); camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!paused) {
    ph = (ph + dt * FREQ * tempo) % 1;
    groundX += dt * speed() * tempo * (1 - STAND);
    document.getElementById('phase').value = ph;
  }
  groundTex.offset.x = (groundX / 6) % 1;
  horse.update(ph, { L, t: performance.now() / 1000, stand: STAND });
  lava.intensity = 16 + Math.sin(now / 300) * 2 + Math.sin(now / 77) * 1.2;
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

document.querySelectorAll('[data-cam]').forEach((b) => (b.onclick = () => setCam(b.dataset.cam)));
document.getElementById('pause').onclick = (e) => { paused = !paused; e.target.classList.toggle('on', paused); };
document.getElementById('speed').oninput = (e) => (tempo = +e.target.value);
document.getElementById('phase').oninput = (e) => { paused = true; ph = +e.target.value; document.getElementById('pause').classList.add('on'); };
// do zrzutów ekranu
window.__race = { setPhase: (p) => { paused = true; ph = p; }, setCam, get ph() { return ph; } };
