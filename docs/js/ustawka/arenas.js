import * as T from '../../vendor/three/three.module.min.js';
import { random } from './match.js';
export const venues = [
  'Fabryka na Księżym Młynie',
  'Las Łagiewnicki',
  'Podwórko na Bałutach',
  'Hala na Widzewie',
  'Polana pod Łodzią',
];

function paint(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const texture = new T.CanvasTexture(c);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
function grain(ctx, w, h, rand, n) {
  const pixels = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const shift = (rand() - 0.5) * n;
    for (let k = 0; k < 3; k++) pixels.data[i + k] += shift;
  }
  ctx.putImageData(pixels, 0, 0);
}
export function arena(scene, index) {
  const group = new T.Group();
  scene.add(group);
  const rand = random(8245 + index),
    forest = index === 1,
    meadow = index === 4,
    nature = forest || meadow,
    hall = index === 3,
    yard = index === 2;
  const [zenith, haze, sun] = [
    ['#354466', '#ffac75', '#ffbe83'],
    ['#182d45', '#92b3af', '#d4ffe5'],
    ['#444368', '#db877e', '#ffb481'],
    ['#12182e', '#997674', '#ffc180'],
    ['#384b85', '#ffd590', '#ffdd98'],
  ][index];
  scene.fog = new T.FogExp2(haze, nature ? 0.037 : 0.026);
  const sky = paint(1024, 512, (g, w, h) => {
    const gradient = g.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, '#10142c');
    gradient.addColorStop(0.31, zenith);
    gradient.addColorStop(0.496, haze);
    gradient.addColorStop(0.57, zenith);
    g.fillStyle = gradient;
    g.fillRect(0, 0, w, h);
  });
  sky.mapping = T.EquirectangularReflectionMapping;
  scene.background = sky;
  const ambient = new T.HemisphereLight(nature ? '#d7eaff' : '#bbcaff', '#c69b86', 1.68);
  const key = new T.DirectionalLight(sun, hall ? 2.1 : 3.1);
  key.position.set(-7, 12, -9);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 0.1, far: 48 });
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.normalBias = 0.022;
  key.shadow.bias = -0.0006;
  const fill = new T.DirectionalLight('#c2dfff', 1.25);
  fill.position.set(6, 5, 8);
  group.add(key, ambient, fill);
  const ground = paint(1024, 1024, (g, w, h) => {
    g.fillStyle = nature ? (forest ? '#4b5138' : '#77753b') : hall ? '#484146' : '#57545a';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 6500; i++) {
      const r = rand() * 22;
      g.fillStyle = rand() < 0.5 ? '#0909130c' : '#ffe6b308';
      g.beginPath();
      g.ellipse(rand() * w, rand() * h, r, r * 0.75, 0, 0, 7);
      g.fill();
    }
    if (!nature) {
      for (let y = 0; y < h; y += 256)
        for (let x = 0; x < w; x += 256) {
          g.strokeStyle = '#20192988';
          g.lineWidth = 2;
          g.strokeRect(x, y, 256, 256);
          g.beginPath();
          let u = x + rand() * 240,
            v = y;
          g.moveTo(u, v);
          for (let i = 0; i < 14; i++) g.lineTo((u += rand() * 26 - 13), (v += rand() * 10));
          g.lineWidth = 0.9;
          g.stroke();
        }
    }
    grain(g, w, h, rand, nature ? 68 : 40);
  });
  ground.wrapS = ground.wrapT = T.RepeatWrapping;
  ground.repeat.set(10, 10);
  const floor = new T.Mesh(
    new T.PlaneGeometry(104, 104),
    new T.MeshStandardMaterial({ map: ground, bumpMap: ground, bumpScale: 0.035, roughness: hall ? 0.54 : 0.91 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);
  const stone = floor.material;
  const matte = new T.MeshBasicMaterial({ map: ground, color: hall ? '#e7d6cf' : '#fff2e5' });
  const roof = new T.Group();
  group.add(roof);
  const scenery = [],
    sets = new Map(),
    tmp = new T.Object3D();
  function add(shape, x, y, z, w, h, d, color, angle = 0, tilt = 0) {
    if (!sets.has(shape)) sets.set(shape, []);
    tmp.position.set(x, y, z);
    tmp.rotation.set(0, angle, tilt);
    tmp.scale.set(w, h, d);
    tmp.updateMatrix();
    sets.get(shape).push([tmp.matrix.clone(), new T.Color(color)]);
  }
  const brick = paint(512, 512, (g, w, h) => {
    g.fillStyle = '#775f54';
    g.fillRect(0, 0, w, h);
    for (let j = 0; j < 20; j++)
      for (let i = -1; i < 8; i++) {
        g.fillStyle = ['#813d30', '#974331', '#a35736', '#773a2d', '#64322a'][Math.floor(rand() * 5)];
        g.fillRect(i * 64 + (j % 2) * 32, j * 25.6, 62, 24);
      }
    grain(g, w, h, rand, 48);
  });
  const lamp = paint(128, 128, (g) => {
    const f = g.createRadialGradient(64, 64, 1, 64, 64, 64);
    f.addColorStop(0, '#fffada');
    f.addColorStop(0.13, '#ffb35599');
    f.addColorStop(1, '#ff763300');
    g.fillStyle = f;
    g.fillRect(0, 0, 128, 128);
  });
  const glowMat = new T.SpriteMaterial({ map: lamp, transparent: true, blending: T.AdditiveBlending, depthWrite: false });
  function glow(x, y, z, r) {
    const m = new T.Sprite(glowMat);
    m.position.set(x, y, z);
    m.scale.setScalar(r);
    (hall && y > 6 ? roof : group).add(m);
  }
  const steel = '#2a2630';
  if (!nature) {
    // Moduł fasady z gzymsem, wąskimi szprosami i podświetlonymi kwaterami.
    for (let side = 0; side < 4; side++) {
      const angle = (side * Math.PI) / 2,
        s = Math.sin(angle),
        c = Math.cos(angle);
      const wall = (kind, x, y, z, w, h, d, color) => add(kind, c * x + s * z, y, c * z - s * x, w, h, d, color, angle);
      const floors = yard ? 4 : hall ? 2 : 3;
      for (let i = -4; i <= 4; i++) {
        const x = i * 3.65,
          baseZ = -16;
        for (let j = 0; j < floors; j++) {
          const y = 1.77 + j * 3.54;
          wall(yard ? 'box' : 'brick', x, y, baseZ, 3.66, 3.54, 0.48, yard ? '#96847a' : '#ffffff');
          wall('box', x, y + 1.57, -15.65, 3.66, 0.15, 0.35, steel);
          wall('box', x - 1.7, y, -15.61, 0.26, 3.54, 0.38, yard ? '#b59c86' : '#712e22');
          wall('box', x, y, -15.7, 2.25, 2.54, 0.24, steel);
          if (yard && i % 2 && j > 0) {
            wall('box', x, y - 1.28, -14.92, 2.85, 0.19, 1.55, '#847e79');
            wall('box', x, y - 0.35, -14.22, 2.85, 0.075, 0.09, steel);
            for (let k = -6; k <= 6; k++) wall('box', x + k * 0.22, y - 0.79, -14.22, 0.04, 0.89, 0.04, steel);
            if (j === 1) {
              const baluty = c * x - s * 14.13 < 0;
              for (const band of [-1, 0, 1]) {
                const white = baluty === (band !== 0);
                wall('box', x, y - 0.77 + band * 0.29, -14.13, 1.83, 0.29, 0.06, white ? '#fafafa' : '#e50929');
              }
            }
          }
          if (!yard && j === 0 && i % 3 === 0) {
            for (let k = 0; k < 15; k++) wall('box', x, 0.26 + k * 0.18, -15.27, 2.6, 0.166, 0.14, k % 3 ? '#3e424b' : '#353740');
            wall('box', x, 2.98, -15.21, 2.93, 0.32, 0.36, '#332831');
          }
          if (hall && j === 1) {
            wall('box', x - 1.61, 3.54, -14.87, 0.36, 7.08, 0.38, '#33303c');
            for (let k = 0; k < 6; k++) wall('box', x - 1.61, 0.3 + k * 0.32, -14.87, 0.39, 0.17, 0.41, '#dea146');
            wall('box', x, y + 0.39, -14.82, 3.69, 0.2, 0.3, '#ac3023');
          }
          const lit = rand() < 0.29;
          for (let k = -1; k <= 1; k++)
            for (let l = -1; l <= 1; l++)
              wall(
                lit ? 'lit' : 'box',
                x + 0.675 * k,
                y + 0.737 * l,
                -15.55,
                0.62,
                0.68,
                0.045,
                lit ? (rand() < 0.4 ? '#fbad5d' : '#df8340') : rand() < 0.3 ? '#53657b' : '#192637'
              );
          wall('box', x, y - 1.25, -15.52, 2.4, 0.15, 0.38, '#b59c86');
        }
      }
      if (!hall && !yard)
        for (let k = 0; k < 2; k++) {
          const x = k ? 8 : -11;
          for (let j = 0; j < 8; j++) {
            wall('stack', x, 1.5 + j * 3, -20, 1.45 - j * 0.075, 3, 1.45 - j * 0.075, j === 6 ? '#ccbdae' : '#78392d');
            wall('stack', x, 3 + j * 3, -20, 1.48 - j * 0.075, 0.16, 1.48 - j * 0.075, steel);
          }
        }
      const sign = paint(1024, 160, (g) => {
        g.fillStyle = '#201e22';
        g.fillRect(0, 0, 1024, 160);
        g.strokeStyle = '#dca660';
        g.lineWidth = 6;
        g.strokeRect(9, 9, 1006, 142);
        g.fillStyle = '#ffe2ab';
        g.font = '900 86px sans-serif';
        g.textAlign = 'center';
        g.fillText(
          (yard
            ? ['BAŁUTY', 'TU SIĘ STOI', 'WIDZEW', 'UWAGA NA GOŁĘBIE']
            : ['ŁÓDŹ • 1910', 'TKALNIA NR 7', 'ŁÓDŹ FABRYCZNA', 'ZAKŁADY BUM'])[side],
          512,
          110,
          962
        );
        grain(g, 1024, 160, rand, 46);
      });
      const board = new T.Mesh(new T.PlaneGeometry(8, 1.25), new T.MeshBasicMaterial({ map: sign }));
      board.position.set(-15 * s, 4, -15 * c);
      board.rotation.y = angle;
      group.add(board);
      for (const x of [-10.9, -4.3, 4.3, 10.9]) {
        wall('lit', x, 3.12, -15, 0.99, 0.1, 0.22, '#fff2cd');
        glow(c * x - 14.8 * s, 3.12, -14.8 * c - s * x, 3.1);
      }
      for (let i = -6; i <= 6; i++) {
        if (Math.abs(i) < 2) continue;
        wall('box', i * 1.95, 0.44, -12.7, 1.92, 0.88, 0.57, i % 2 ? '#bfbab2' : '#9e3024');
      }
    }
    if (hall) {
      add('roof', 0, 8, 0, 34, 0.5, 34, steel);
      for (let i = -14; i <= 14; i += 4) {
        add('roof', 0, 7.4, i, 32, 0.65, 0.26, steel);
        for (const x of [-9, 0, 9]) {
          add('neon', x, 6.99, i, 3, 0.12, 0.32, '#ffdfa1');
          glow(x, 6.88, i, 4);
        }
      }
    } else {
      for (const z of [-11, 12])
        for (let i = -16; i <= 16; i++) {
          const y = 5 + i * i * 0.008;
          add('box', i, y, z, 1.04, 0.034, 0.04, steel, 0, i * 0.016);
          if (i % 2 === 0) {
            add('lit', i, y - 0.1, z, 0.1, 0.19, 0.1, '#ffd688');
            glow(i, y - 0.17, z, 1.14);
          }
        }
    }
    // Wyblakła farba boiska
    for (const r of [2.84, 2.98])
      for (let i = 0; i < 110; i++) {
        const a = (i / 110) * Math.PI * 2;
        if (rand() > 0.15) add('box', Math.sin(a) * r, 0.004, Math.cos(a) * r, 0.174, 0.008, 0.047, '#b6a48b', a);
      }
    for (let i = -12; i <= 12; i++) if (Math.abs(i) > 3) add('box', 0, 0.003, i, 0.061, 0.006, 0.93, '#c6bda8');
  }
  if (nature || yard) {
    const amount = forest ? 225 : yard ? 11 : 68;
    for (let i = 0; i < amount; i++) {
      const a = i * 2.4,
        r = yard ? 14 : 15 + rand() * 21 + (meadow ? 7 : 0);
      const x = Math.sin(a) * r,
        z = Math.cos(a) * r,
        h = (yard ? 3 : 5) + rand() * (forest ? 10 : 4);
      if (yard && Math.min(Math.abs(x), Math.abs(z)) < 4) continue;
      add('stack', x, h * 0.46, z, 0.15, h, 0.15, '#41352d');
      for (let j = 0; j < 5; j++)
        add(
          'pine',
          x,
          h * (0.45 + 0.112 * j),
          z,
          (1 - j * 0.12) * 2,
          h * 0.33,
          (1 - j * 0.12) * 2,
          ['#163630', '#25432e', '#385535', '#425c3b', '#54683a'][j],
          rand() * 6
        );
    }
    if (nature) {
      // Droga wśród drzew i stary drewniany płot na granicy polany.
      for (let i = -9; i <= 9; i++) {
        add('box', i * 1.65, 0.53, -12, 0.14, 1.16, 0.14, '#5b402c', 0, rand() * 0.16);
        for (const y of [0.37, 0.83]) add('box', i * 1.65 + 0.78, y, -12.1, 1.72, 0.14, 0.12, '#805837', 0, rand() * 0.08);
      }
    }
    for (let i = 0; i < 2900; i++) {
      const x = rand() * 36 - 18,
        z = rand() * 36 - 18;
      const inRing = Math.max(Math.abs(x), Math.abs(z)) < 10;
      if (inRing && yard) continue;
      add(
        'tuft',
        x,
        0,
        z,
        0.23,
        inRing ? 0.07 + rand() * 0.1 : 0.14 + rand() * 0.53,
        0.22,
        rand() < 0.32 ? '#b2a065' : '#657737',
        rand() * 6
      );
    }
  }
  const tufts = new T.BufferGeometry();
  tufts.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      [-0.55, 0, 0, -0.2, 0, 0, -0.61, 0.72, 0.07, 0, 0, -0.4, 0, 0, 0.1, 0.12, 1, 0, 0.1, 0, 0.2, 0.4, 0, 0.2, 0.75, 0.9, 0.13],
      3
    )
  );
  tufts.computeVertexNormals();
  for (const [kind, list] of sets) {
    const geo =
      kind === 'stack'
        ? new T.CylinderGeometry(0.8, 1, 1, 10)
        : kind === 'pine'
          ? new T.ConeGeometry(1, 1, 22, 2, true)
          : kind === 'tuft'
            ? tufts
            : new T.BoxGeometry();
    if (kind === 'pine') {
      const v = geo.attributes.position;
      for (let i = 0; i < v.count; i++) {
        const fork = (i % 23) % 2 === 0;
        const radius = fork ? 1 + rand() * 0.19 : 0.62 + rand() * 0.19;
        v.setXYZ(i, v.getX(i) * radius, v.getY(i) + (fork ? -0.08 : 0.05) + rand() * 0.16, v.getZ(i) * radius);
      }
      geo.computeVertexNormals();
    }
    const mat =
      kind === 'lit' || kind === 'neon'
        ? new T.MeshBasicMaterial()
        : new T.MeshStandardMaterial({
            map: kind === 'brick' ? brick : null,
            side: kind === 'tuft' || kind === 'pine' ? T.DoubleSide : T.FrontSide,
            roughness: 0.83,
          });
    const mesh = new T.InstancedMesh(geo, mat, list.length);
    scenery.push({ kind, mesh });
    list.forEach(([m, color], i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, color);
    });
    (kind === 'roof' || kind === 'neon' ? roof : group).add(mesh);
  }
  scene.userData.setView = (camera, quality) => {
    roof.visible = camera.position.y < 6.7;
    // Na dużej wysokości mgła nie powinna przesłonić pola walki.
    scene.fog.density = (nature ? 0.037 : 0.026) * Math.min(1, 7 / camera.position.y);
    const overhead = camera.position.y > 10 && Math.hypot(camera.position.x, camera.position.z) < 1;
    for (const { kind, mesh } of scenery) {
      mesh.visible = !overhead || (kind !== 'stack' && kind !== 'pine');
    }
    key.castShadow = quality > 0;
    floor.receiveShadow = quality > 0;
    floor.material = quality ? stone : matte;
  };
  return () => {
    delete scene.userData.setView;
    scene.remove(group);
    scene.background = null;
    key.shadow.dispose();
    const resources = new Set([sky, brick, ground, lamp, glowMat, tufts, matte, stone]);
    group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (o.isMesh) {
        resources.add(o.geometry);
        resources.add(o.material);
        if (o.material.map) resources.add(o.material.map);
      }
    });
    resources.forEach((r) => r.dispose());
  };
}
