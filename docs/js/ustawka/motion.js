import {
  Vector3 as V,
  AnimationMixer,
  AnimationClip,
  NumberKeyframeTrack,
  Object3D,
} from '../../vendor/three/three.module.min.js';
import { HZ, random } from './match.js';

// Jeden współdzielony cykl kroku. Próbkujemy mikser według przebytej drogi zamiast
// uruchamiać osobny zegar dla każdego gracza, dzięki temu można przewijać czas.
const cycle = new Object3D(),
  mixer = new AnimationMixer(cycle);
const track = (axis, values) => new NumberKeyframeTrack('.position[' + axis + ']', [0, 0.25, 0.5, 0.75, 1], values);
mixer
  .clipAction(
    new AnimationClip('krok', 1, [track('x', [0, 1, 0, -1, 0]), track('y', [0, 1, 0, 1, 0]), track('z', [1, 0, -1, 0, 1])])
  )
  .play();

const smooth = (x) => {
  const u = Math.max(0, Math.min(x, 1));
  return u * u * (3 - 2 * u);
};
// Punkty w układzie zawodnika: miednica, mostek, głowa, a potem bark, łokieć,
// pięść, biodro, kolano i kostka po obu stronach.
export const rig = () => Array.from({ length: 15 }, () => new V());
const offset = new V(),
  axis = new V(),
  forward = new V();
function stance(p, a, f, t) {
  const age = Math.max(0, t - f.since),
    mode = f.action;
  const travel = mode === 'sprint' ? 1 : mode === 'run' ? 0.76 : mode === 'walk' ? 0.42 : 0;
  mixer.setTime((((f.stride / (Math.PI * 2)) % 1) + 1) % 1);
  const { x: step, y: bounce, z: phase } = cycle.position;
  const breath = Math.sin(t * 3 + a.id * 8);
  const hit = mode === 'hit' ? Math.sin(Math.PI * Math.min(1, age / 0.34)) : 0;
  const block = mode === 'block' ? 1 : 0,
    duck = mode === 'dodge' ? 1 : 0;
  const tired = mode === 'tired' || mode === 'lose' ? 1 : 0;
  const swing = mode === 'strike' ? smooth(age / 0.214) * (1 - smooth((age - 0.24) / 0.28)) : 0;
  const win = mode === 'win' ? 1 : 0,
    idle = mode === 'idle' ? 1 : 0;
  const hand = (Math.floor(f.since * 13) + a.id) % 2 ? 1 : -1;
  const fall = mode === 'fall' ? smooth(age / 0.18) : 0;
  const y =
    0.903 + breath * 0.009 - 0.07 * tired - 0.16 * duck + 0.075 * travel * bounce + 0.065 * win * Math.abs(Math.sin(age * 5));
  const lean = 0.045 + 0.115 * travel + 0.17 * tired + 0.092 * swing - 0.187 * hit - 0.14 * fall;
  p[0].set(0, y, 0);
  p[1].set(0.23 * duck, y + 0.54 - 0.085 * tired - 0.06 * duck, lean);
  p[2].copy(p[1]).add(offset.set(0.04 * duck, 0.224 - 0.07 * tired, 0.045 + 0.09 * tired - 0.1 * hit));
  for (let i = 0; i < 2; i++) {
    const s = i * 2 - 1,
      k = 3 + i * 6,
      lead = s === hand;
    const drive = lead ? swing : 0;
    p[k].copy(p[1]).add(offset.set(0.214 * s * a.build, 0.014 + block * 0.05, 0.13 * drive - 0.075 * swing * !lead));
    const guard = 0.67 + 0.086 * Math.sin(t * 4 + a.id + s) + 0.17 * block - 0.43 * idle + 0.07 * s;
    const arm = guard * (1 - tired) * (1 - win) * (1 - travel);
    const fore = arm * 1.24 + 0.19 + step * s * travel * 0.85 + drive * 0.62 + win * 2.35 - 0.32 * hit;
    const bend = 0.26 + arm * 1.93 + travel * 1.1 - 0.29 * drive + win * 0.34;
    const spread = 0.074 + 0.085 * hit + 0.12 * win + 0.16 * fall;
    p[k + 1].copy(p[k]).add(offset.set(s * spread, -0.294 * Math.cos(fore), 0.294 * Math.sin(fore)));
    p[k + 2]
      .copy(p[k + 1])
      .add(
        offset.set(
          -s * (0.037 + 0.103 * arm + 0.065 * drive),
          -0.31 * Math.cos(fore + bend * (1 - drive)),
          0.31 * Math.sin(fore + bend * (1 - drive))
        )
      );
    p[k + 3].set(0.104 * s, y, 0);
    // Położenie kolana z długości uda i podudzia przy zadanej pozycji stopy.
    const z = 0.14 * s * (1 - travel) - step * s * travel * 0.415;
    const lift = travel * Math.max(0, s * phase) * 0.31;
    p[k + 5].set(0.172 * s, 0.091 + lift + Math.max(0, y - 0.92), z);
    axis.subVectors(p[k + 5], p[k + 3]);
    const height = Math.sqrt(Math.max(0.004, 0.431 ** 2 - axis.lengthSq() / 4));
    forward.set(0, axis.z, -axis.y).normalize();
    p[k + 4].lerpVectors(p[k + 3], p[k + 5], 0.5).addScaledVector(forward, height);
  }
}

// Ragdoll Verlet. Ograniczenia długości kości, usztywniony tułów, tarcie i odbicie od bruku.
// Lokalna trajektoria lądowania liczona raz, identyczna w powtórce.
function collapse(a) {
  const rng = random(273 + a.id * 107);
  const p = rig();
  stance(p, a, { action: 'fall', since: 0, stride: 0 }, 0.18);
  const links = [
    [0, 1],
    [0, 2],
    [1, 2],
    [3, 9],
    [6, 12],
    [3, 12],
    [9, 6],
    [3, 6],
    [9, 12],
  ];
  for (const k of [3, 9]) links.push([1, k], [2, k], [k, k + 1], [k + 1, k + 2], [0, k + 3], [k + 3, k + 4], [k + 4, k + 5]);
  const bones = links.map(([i, j]) => [i, j, p[i].distanceTo(p[j])]);
  const v = p.map((q) => new V((rng() - 0.5) * 0.045, 0.025 * rng(), -0.084 * (q.y - 0.55)));
  const frames = [],
    delta = new V();
  for (let n = 0; n < 42; n++) {
    frames.push(p.map((q) => q.clone()));
    p.forEach((q, i) => {
      const floor = i === 2 ? 0.143 : i === 1 ? 0.176 : i === 0 ? 0.139 : 0.088;
      v[i].multiplyScalar(0.976);
      v[i].y -= 9.81 / HZ ** 2;
      if (q.y <= floor + 0.004) v[i].multiplyScalar(0.53);
      q.add(v[i]);
    });
    for (let iter = 0; iter < 8; iter++) {
      for (const [i, j, len] of bones) {
        delta.subVectors(p[j], p[i]);
        delta.multiplyScalar(0.5 * (1 - len / Math.max(0.0001, delta.length())));
        p[i].add(delta);
        p[j].sub(delta);
      }
      p.forEach((q, i) => {
        q.y = Math.max(q.y, i === 2 ? 0.143 : i === 1 ? 0.176 : i === 0 ? 0.139 : 0.088);
      });
    }
    p.forEach((q, i) => v[i].subVectors(q, frames[n][i]));
  }
  return frames;
}

export function animate(p, prev, a, f, t, dt) {
  if (f.action === 'fall' && t - f.since > 0.18) {
    a.landing ??= collapse(a);
    const frame = Math.min(a.landing.length - 1, (t - f.since - 0.18) * HZ);
    const j = Math.floor(frame);
    p.forEach((v, i) => v.lerpVectors(a.landing[j][i], a.landing[Math.ceil(frame)][i], frame - j));
    // Po lądowaniu część zawodników siada z opuszczoną głową i łapie oddech.
    if (a.id % 3 !== 0 && t - f.since > 2.2) {
      const u = smooth((t - f.since - 2.2) / 1.17);
      const hip = p[0],
        z = hip.z;
      const move = (i, x, y, d) => p[i].lerp(offset.set(hip.x + x, y, z + d), u);
      const breath = 0.024 * Math.sin(5 * t + a.id);
      move(1, 0, 0.62 + breath, 0.19);
      move(2, 0, 0.75 + breath, 0.38);
      for (const k of [3, 9]) {
        const s = k === 3 ? -1 : 1;
        move(k, 0.218 * s, 0.63 + breath, 0.18);
        move(k + 1, 0.32 * s, 0.37, 0.31);
        move(k + 2, 0.25 * s, 0.105, 0.43);
        move(k + 3, 0.104 * s, 0.14, 0);
        move(k + 4, 0.16 * s, 0.23, 0.41);
        move(k + 5, 0.24 * s, 0.098, 0.81);
      }
    }
  } else stance(p, a, f, t);
  const blend = dt === 0 ? 1 : 1 - Math.exp(-dt * (f.action === 'strike' ? 35 : 19));
  p.forEach((v, i) => v.copy(prev[i].lerp(v, blend)));
}
