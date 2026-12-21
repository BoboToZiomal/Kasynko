import * as T from '../../vendor/three/three.module.min.js';

// Krótki, filtrowany szum + opadający bas, bez ładowania próbek.
let noise;
export function impact(kind, rate) {
  const ctx = Sound.context();
  if (!ctx) return;
  if (!noise) {
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.28), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const time = ctx.currentTime,
    fall = kind === 'fall',
    whoosh = kind === 'dodge';
  const gain = ctx.createGain(),
    filter = ctx.createBiquadFilter(),
    source = ctx.createBufferSource();
  gain.gain.setValueAtTime(0.001, time);
  gain.gain.exponentialRampToValueAtTime(whoosh ? 0.05 : fall ? 0.18 : 0.1, time + 0.009);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + (fall ? 0.27 : 0.15) / rate);
  gain.connect(ctx.destination);
  source.buffer = noise;
  source.playbackRate.value = rate;
  filter.frequency.value = kind === 'block' ? 3200 : whoosh ? 1350 : 860;
  source.connect(filter).connect(gain);
  source.start();
  if (whoosh) return;
  const bass = ctx.createOscillator();
  bass.frequency.setValueAtTime((fall ? 108 : 168) * rate, time);
  bass.frequency.exponentialRampToValueAtTime(38, time + 0.12 / rate);
  bass.connect(gain);
  bass.start();
  bass.stop(time + 0.28 / rate);
}

export function effects(scene) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'),
    fade = g.createRadialGradient(32, 32, 1, 32, 32, 32);
  fade.addColorStop(0, '#fff');
  fade.addColorStop(1, '#ffffff00');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  const texture = new T.CanvasTexture(c);
  const shadows = new T.InstancedMesh(
    new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ map: texture, color: 0x100b1b, transparent: true, opacity: 0.8, depthWrite: false }),
    120
  );
  const dummy = new T.Object3D();
  const positions = new T.BufferAttribute(new Float32Array(3 * 480), 3);
  const dust = new T.Points(
    new T.BufferGeometry().setAttribute('position', positions),
    new T.PointsMaterial({ color: '#ffdc9e', opacity: 0.38, transparent: true, map: texture, size: 0.21, depthWrite: false })
  );
  dust.frustumCulled = shadows.frustumCulled = false;
  scene.add(dust, shadows);
  return {
    draw(frame, t, events, quality) {
      shadows.count = frame.length;
      frame.forEach((f, i) => {
        const drop = f.action === 'fall' ? Math.min(1, t - f.since) : 0;
        dummy.position.set(f.x - 0.4 * drop * Math.sin(f.yaw), 0.015, f.z - 0.4 * drop * Math.cos(f.yaw));
        dummy.rotation.y = f.yaw;
        dummy.scale.set(1.13, 1, 1 + drop * 2);
        dummy.updateMatrix();
        shadows.setMatrixAt(i, dummy.matrix);
        if (quality === 0 && drop < 1) {
          dummy.position.set(f.x + 0.44, 0.017, f.z + 0.6);
          dummy.rotation.y = 0.65;
          dummy.scale.set(0.93, 1, 1.98 * (1 - drop));
          dummy.updateMatrix();
          shadows.setMatrixAt(shadows.count++, dummy.matrix);
        }
      });
      shadows.instanceMatrix.needsUpdate = true;
      let count = 0;
      for (let j = events.length - 1; j >= 0 && count < positions.count; j--) {
        const e = events[j],
          age = t - e.t;
        if (age > 1.3) break;
        if (age < 0 || e.kind === 'dodge') continue;
        const fall = e.kind === 'fall',
          u = fall ? age - 0.56 : age;
        if (u < 0 || u > 0.62) continue;
        for (let i = 0; i < (fall ? 24 : 8); i++) {
          const a = i * 4 + j,
            r = 0.08 + (0.4 + (i % 5) * 0.39) * u;
          const y = fall ? 0.045 + u * (1 + (i % 3) * 0.55) - 3 * u * u : 1.35 + u * ((i % 4) * 0.6) - 7 * u * u;
          positions.setXYZ(count++, e.x + Math.sin(a) * r, y, e.z + Math.cos(a) * r);
        }
      }
      dust.geometry.setDrawRange(0, count);
      positions.needsUpdate = !!count;
    },
    dispose() {
      shadows.dispose();
      texture.dispose();
      for (const m of [dust, shadows]) {
        scene.remove(m);
        m.material.dispose();
        m.geometry.dispose();
      }
    },
  };
}
