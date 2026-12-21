/* Piekielny Wyścig – efekty cząsteczkowe: iskry spod kopyt, dym nad lawą, unoszący się żar.
   Każdy rodzaj to jeden obiekt Points (jedno wywołanie rysowania), pule o stałym rozmiarze – bez alokacji w trakcie biegu. */
import * as THREE from '../../vendor/three/three.module.min.js';
import { RACE } from './sim.js';

function dotTexture(soft) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  if (soft) { g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(0.5, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)'); }
  else { g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,220,160,0.8)'); g.addColorStop(1, 'rgba(255,120,30,0)'); }
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function createFx({ low = false } = {}) {
  const group = new THREE.Group();
  const sparkTex = dotTexture(false), smokeTex = dotTexture(true);

  // ── iskry: krótkie życie, grawitacja; kolor gaśnie z żółtego do czerwieni
  const NS = low ? 260 : 700;
  const sPos = new Float32Array(NS * 3).fill(-999), sCol = new Float32Array(NS * 3), sVel = new Float32Array(NS * 3), sLife = new Float32Array(NS);
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sg.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
  const sparks = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.2, map: sparkTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparks.frustumCulled = false;
  let sNext = 0;

  // ── dym: duże miękkie płaty dryfujące nad rzeką lawy i trybunami
  const NM = low ? 26 : 60;
  const mPos = new Float32Array(NM * 3), mSeed = new Float32Array(NM);
  let sd = 21; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < NM; i++) { mPos.set([-20 + rnd() * (RACE.D + 70), 0.5 + rnd() * 6, -8 - rnd() * 14], i * 3); mSeed[i] = rnd(); }
  const mg = new THREE.BufferGeometry();
  mg.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  const smoke = new THREE.Points(mg, new THREE.PointsMaterial({ size: 9, map: smokeTex, color: 0x4a2a24, transparent: true, opacity: 0.5, depthWrite: false }));
  smoke.frustumCulled = false;

  // ── żar w powietrzu: drobne pomarańczowe punkty wznoszące się znad lawy
  const NE = low ? 90 : 240;
  const ePos = new Float32Array(NE * 3), eSeed = new Float32Array(NE);
  for (let i = 0; i < NE; i++) { ePos.set([-20 + rnd() * (RACE.D + 70), rnd() * 8, -6 - rnd() * 10], i * 3); eSeed[i] = rnd(); }
  const eg = new THREE.BufferGeometry();
  eg.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
  const embers = new THREE.Points(eg, new THREE.PointsMaterial({ size: 0.09, map: sparkTex, color: 0xff8a30, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  embers.frustumCulled = false;

  group.add(smoke, embers, sparks);
  let dens = 1;                                       // gęstość z regulatora jakości (0…1)

  return {
    group,
    /** Iskry z kopyta w punkcie (x, z); siła 0…1 zależy od prędkości konia. */
    burst(x, z, k = 1) {
      const n = Math.floor((low ? 3 : 7) * k * dens + Math.random());
      for (let j = 0; j < n; j++) {
        const i = sNext; sNext = (sNext + 1) % NS;
        sPos.set([x + (Math.random() - 0.5) * 0.15, 0.06, z + (Math.random() - 0.5) * 0.15], i * 3);
        sVel.set([-1.5 - Math.random() * 3, 1.2 + Math.random() * 2.6, (Math.random() - 0.5) * 1.6], i * 3);
        sLife[i] = 0.35 + Math.random() * 0.35;
      }
    },
    /** Mniej cząsteczek na słabszym sprzęcie: k = 1 pełna pula, mniej – część dymu i żaru, rzadsze iskry. */
    setDensity(k) {
      dens = Math.max(0.15, Math.min(1, k));
      mg.setDrawRange(0, Math.max(6, Math.round(NM * dens)));
      eg.setDrawRange(0, Math.max(12, Math.round(NE * dens)));
    },
    update(dt, t) {
      for (let i = 0; i < NS; i++) {
        if (sLife[i] <= 0) continue;
        sLife[i] -= dt;
        const o = i * 3;
        if (sLife[i] <= 0) { sPos[o + 1] = -999; continue; }
        sVel[o + 1] -= 9.8 * dt;
        sPos[o] += sVel[o] * dt; sPos[o + 1] = Math.max(0.02, sPos[o + 1] + sVel[o + 1] * dt); sPos[o + 2] += sVel[o + 2] * dt;
        const k = Math.min(1, sLife[i] / 0.4);
        sCol[o] = 1; sCol[o + 1] = 0.35 + 0.55 * k; sCol[o + 2] = 0.1 + 0.4 * k * k;
      }
      sg.attributes.position.needsUpdate = true; sg.attributes.color.needsUpdate = true;
      for (let i = 0; i < NM; i++) {
        const o = i * 3;
        mPos[o] += dt * (0.4 + mSeed[i] * 0.5); mPos[o + 1] += dt * (0.25 + mSeed[i] * 0.3);
        if (mPos[o + 1] > 9) { mPos[o + 1] = 0.3; mPos[o] = -20 + ((mPos[o] + 20 + 37 * mSeed[i]) % (RACE.D + 70)); }
        if (mPos[o] > RACE.D + 50) mPos[o] -= RACE.D + 70;
      }
      mg.attributes.position.needsUpdate = true;
      for (let i = 0; i < NE; i++) {
        const o = i * 3;
        ePos[o + 1] += dt * (0.6 + eSeed[i] * 0.9); ePos[o] += Math.sin(t * 1.3 + eSeed[i] * 20) * dt * 0.4;
        if (ePos[o + 1] > 9) ePos[o + 1] = 0;
      }
      eg.attributes.position.needsUpdate = true;
    },
    dispose() {
      [sg, mg, eg].forEach((g) => g.dispose());
      [sparks, smoke, embers].forEach((p) => p.material.dispose());
      sparkTex.dispose(); smokeTex.dispose();
    },
  };
}
