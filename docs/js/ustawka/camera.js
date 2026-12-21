import { PerspectiveCamera, Vector3 } from '../../vendor/three/three.module.min.js';

export function observer(canvas) {
  const camera = new PerspectiveCamera(50, 1, 0.08, 110);
  const eye = new Vector3(),
    target = new Vector3(),
    look = new Vector3();
  let angle = 0,
    tilt = 0.4,
    radius = 7,
    mode = 'film',
    cut = true,
    focus = null;
  const pointers = new Map(),
    pivot = new Vector3(0, 0.92, 0);
  function pan(x, y) {
    pivot.x = limit(pivot.x - radius * 0.0025 * (Math.cos(angle) * x + Math.sin(angle) * y), -7, 7);
    pivot.z = limit(pivot.z - radius * 0.0025 * (Math.sin(angle) * -x + Math.cos(angle) * y), -7, 7);
  }
  canvas.onkeydown = (e) => {
    if (mode !== 'free') return;
    if (e.key === '+' || e.key === '=') radius = limit(radius - 0.7, 2, 12);
    else if (e.key === '-') radius = limit(radius + 0.7, 2, 12);
    else if (e.key === 'ArrowRight') angle += 0.14;
    else if (e.key === 'ArrowLeft') angle -= 0.14;
    else if (e.key === 'ArrowUp') tilt = limit(tilt + 0.1, -0.06, 1.52);
    else if (e.key === 'ArrowDown') tilt = limit(tilt - 0.1, -0.06, 1.52);
    else return;
    e.preventDefault();
  };
  const limit = (v, min, max) => Math.max(min, Math.min(v, max));
  const span = () => {
    const [a, b] = pointers.values();
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  };
  canvas.onpointerdown = (e) => {
    if (mode !== 'free') return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
  };
  canvas.onlostpointercapture = (e) => pointers.delete(e.pointerId);
  canvas.onpointermove = (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const distance = pointers.size === 2 ? span() : 0;
    pointers.set(e.pointerId, e);
    if (distance) {
      radius = limit((radius * distance) / Math.max(1, span()), 2, 12);
      pan((e.clientX - p.clientX) * 0.5, (e.clientY - p.clientY) * 0.5);
    } else if (e.shiftKey) pan(e.clientX - p.clientX, e.clientY - p.clientY);
    else {
      angle -= (e.clientX - p.clientX) * 0.009;
      tilt = limit(tilt + (e.clientY - p.clientY) * 0.007, -0.06, 1.52);
    }
  };
  canvas.onwheel = (e) => {
    if (mode !== 'free') return;
    e.preventDefault();
    radius = limit(radius + e.deltaY * 0.008, 2, 12);
  };
  return {
    camera,
    restart(snap) {
      focus = null;
      cut = snap;
    },
    select(value) {
      pointers.clear();
      mode = value;
      cut = true;
      focus = null;
      canvas.tabIndex = mode === 'free' ? 0 : -1;
      canvas.style.touchAction = mode === 'free' ? 'none' : 'pan-y';
      canvas.style.cursor = mode === 'free' ? 'grab' : 'auto';
    },
    update(frame, t, dt, match, shake, reduced) {
      const size = frame.length / 2,
        aspect = camera.aspect;
      const front = size > 10 ? 8.25 : 3.3;
      if (mode === 'top') {
        let width = 3,
          depth = 3;
        for (const f of frame) {
          width = Math.max(width, Math.abs(f.x));
          depth = Math.max(depth, Math.abs(f.z));
        }
        target.set(0, 0, 0);
        eye.set(0, Math.max((width + 1.6) / aspect, depth + 1.8) * 2.65, 0.01);
      } else if (mode === 'free') {
        target.copy(pivot);
        eye
          .set(Math.sin(angle) * Math.cos(tilt) * radius, Math.sin(tilt) * radius, Math.cos(angle) * Math.cos(tilt) * radius)
          .add(pivot);
        eye.x = limit(eye.x, -11.6, 11.6);
        eye.z = limit(eye.z, -11.6, 11.6);
      } else if (!match) {
        const drift = reduced ? 0 : Math.sin(t * 0.32);
        const z = front + Math.max(4.05, (size === 10 ? 12.4 : 8.95) / aspect);
        if (size > 10) {
          eye.set(drift * 0.47, Math.min(16, 8.5 / aspect + 1.6), 11.1);
          target.set(0, 0.92, 1.2);
        } else {
          eye.set(drift * 0.39, 1.57 + Math.max(0, z - 8) * 0.16, Math.min(11.9, z));
          target.set(0, 1.02, front - 1);
          if (z > 12) eye.y += z - 12;
        }
      } else {
        // Gdy para się rozdzieli, przejdź do najbliższego czynnego starcia.
        if (!focus || t > focus.until) {
          let best = Infinity;
          for (let i = 0; i < size; i++)
            for (let j = size; j < frame.length; j++) {
              const a = frame[i],
                b = frame[j];
              if (a.hp <= 0 || b.hp <= 0) continue;
              const score = Math.hypot(a.x - b.x, a.z - b.z) + 0.21 * Math.hypot(a.x, a.z - front * 0.55);
              if (score < best) {
                best = score;
                focus = { i, j, until: t + 1.8 };
              }
            }
        }
        const a = frame[focus?.i ?? 0],
          b = frame[focus?.j ?? size];
        const far = Math.hypot(a.x - b.x, a.z - b.z);
        const zoom = reduced ? 0 : Math.sin(t * 1.7) * 0.7;
        const arc = reduced ? 0 : Math.sin(t * 0.58) * 0.6;
        const distance = Math.max(3.55, ((1.8 + far) * 1.24) / aspect) + (size > 10 ? 2.45 : 0.73) + zoom;
        target.set((a.x + b.x) / 2, 0.89, (a.z + b.z) / 2);
        eye.set(
          limit(target.x + Math.sin(arc) * distance, -10.9, 10.9),
          2.25 + distance * 0.27,
          Math.min(11.6, target.z + Math.cos(arc) * distance)
        );
        eye.y += Math.max(0, target.z + Math.cos(arc) * distance - 11.6) * 0.65;
      }
      const factor = cut || !dt ? 1 : 1 - Math.exp(-dt * (mode === 'free' ? 16 : 3.7));
      camera.position.lerp(eye, factor);
      look.lerp(target, factor);
      camera.lookAt(look);
      cut = false;
      if (mode === 'film' && !reduced) camera.rotateZ(Math.sin(t * 58) * shake * 0.009);
      camera.updateMatrixWorld();
    },
  };
}
