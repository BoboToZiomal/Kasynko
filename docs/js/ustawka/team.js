import * as T from '../../vendor/three/three.module.min.js';
import { animate, rig } from './motion.js';

// Przekroje krawieckie: wysokość, półszerokość, głębokość i przesunięcie przód/tył.
// Kolory szwów i nadruków są częścią siatki. Jedna instancja na segment szkieletu.
function pattern(kind, low, stripe) {
  const pos = [],
    rgb = [],
    idx = [];
  const ink = '#121621',
    coal = '#232737',
    chalk = '#fff1db',
    skin = '#c58358',
    gold = '#ffd47c';
  const ring = (color, rows, x = 0, n = low ? 6 : 12) => {
    if (low && rows.length > 6) rows = rows.filter((_, i) => !(i % 2) || i === rows.length - 1);
    const start = pos.length / 3,
      c = new T.Color(color);
    for (const [j, [y, w, d = w, z = 0]] of rows.entries()) {
      for (let i = 0; i < n; i++) {
        const angle = (i * Math.PI * 2) / n;
        pos.push(x + w * Math.sin(angle), y, z + d * Math.cos(angle));
        rgb.push(c.r, c.g, c.b);
        const b = start + j * n + i,
          e = start + j * n + ((i + 1) % n);
        if (j) idx.push(b - n, e - n, b, e - n, e, b);
      }
    }
  };
  const oval = (c, x, y, z, w, h, d) =>
    ring(
      c,
      [
        [-1, 0.1],
        [-0.65, 0.77],
        [0, 1],
        [0.7, 0.74],
        [1, 0.1],
      ].map(([v, r]) => [y + v * h, w * r, d * r, z]),
      x,
      low ? 5 : 9
    );
  // Płaski haft na licu materiału.
  function patch(col, x, y, z, w, h, slope = 0) {
    if (low) return;
    const c = new T.Color(col),
      k = pos.length / 3;
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      pos.push(x + u * w, y + v * h + u * slope, z);
      rgb.push(c.r, c.g, c.b);
    }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const kit = +kind.slice(-1);
  if (kind.startsWith('top')) {
    const w = kit === 1 ? 1.12 : 1;
    // Wspólne krawędzie pasa z przodu i z tyłu, także w uproszczonym modelu.
    const bottom = [0.274, 0.187 * w, 0.138];
    const top = [0.399, 0.221 * w, 0.153];
    ring('#fff', [
      [0, 0.133 * w, 0.119],
      [0.025, 0.18 * w, 0.13],
      [0.065, 0.194 * w, 0.14],
      [0.089, 0.179 * w, 0.138],
      [0.119, 0.198 * w, 0.155],
      [0.24, 0.178 * w, 0.133],
      bottom,
    ]);
    ring(stripe, [bottom, [0.39, 0.218 * w, 0.153], top]);
    ring('#fff', [
      top,
      [0.485, 0.254 * w, 0.149],
      [0.556, 0.212 * w, 0.118],
      [0.605, 0.103 * w, 0.097],
      [0.612, 0.046 * w, 0.048],
    ]);
    ring(coal, [
      [0.012, 0.18, 0.134],
      [0.051, 0.193, 0.145],
    ]);
    // Ruch węzłów dopasowuje przód bluzy do pochylenia tułowia.
    if (!low) {
      // Emblemat Łodzi na plecach, dostosowany do krzywizny tułowia.
      patch(ink, 0.026, 0.337, -0.158, 0.012, 0.05);
      patch(ink, -0.009, 0.296, -0.151, 0.047, 0.01);
      patch(ink, 0.025, 0.341, -0.161, 0.039, 0.009, -0.02);
      if (kit === 1) oval('#fff', 0, 0.565, -0.093, 0.165, 0.118, 0.145);
      if (kit !== 2)
        ring(ink, [
          [0.07, 0.006, 0.007, 0.15],
          [0.4, 0.007, 0.006, 0.155],
          [0.5, 0.007, 0.006, 0.15],
          [0.59, 0.005, 0.006, 0.116],
        ]);
      if (kit === 1)
        for (const s of [-1, 1])
          ring(
            chalk,
            [
              [0.374, 0.006, 0.005, 0.156],
              [0.57, 0.006, 0.005, 0.135],
            ],
            s * 0.048,
            5
          );
      oval(gold, -0.098, 0.464, 0.134, 0.034, 0.039, 0.008);
      patch(ink, -0.098, 0.465, 0.145, 0.012, 0.02);
      for (const s of [-1, 1]) patch(coal, s * 0.099, 0.178, 0.135, 0.044, 0.009, s * 0.036);
    }
    ring(ink, [
      [0.56, 0.102, 0.107],
      [0.622, 0.095, 0.09],
      [0.718, 0.081, 0.083, 0.024],
    ]);
  } else if (kind === 'mask') {
    ring(ink, [
      [-0.156, 0.038, 0.06, 0.021],
      [-0.129, 0.087, 0.089, 0.029],
      [-0.086, 0.103, 0.108, 0.022],
      [-0.035, 0.119, 0.122, 0.01],
      [0.044, 0.121, 0.121],
      [0.094, 0.109, 0.114],
      [0.142, 0.074, 0.084],
      [0.16, 0, 0],
    ]);
    oval(skin, 0, 0.004, 0.102, 0.092, 0.032, 0.029);
    if (!low) {
      for (const s of [-1, 1]) {
        oval('#33201e', s * 0.043, 0.008, 0.125, 0.029, 0.012, 0.006);
        patch(chalk, s * 0.042, 0.005, 0.131, 0.016, 0.004);
        patch(ink, s * 0.039, 0.005, 0.132, 0.006, 0.006);
        patch(ink, s * 0.047, 0.021, 0.131, 0.024, 0.006, 0.009 * s);
      }
      ring(coal, [
        [-0.13, 0.061, 0.045, 0.086],
        [-0.08, 0.099, 0.063, 0.096],
        [-0.025, 0.091, 0.052, 0.095],
        [-0.004, 0.026, 0.016, 0.135],
      ]);
    }
  } else if (kind === 'hood') {
    ring('#fff', [
      [-0.154, 0.148, 0.12, -0.047],
      [-0.02, 0.16, 0.154, -0.053],
      [0.104, 0.15, 0.141, -0.041],
      [0.166, 0.098, 0.09, -0.03],
      [0.182, 0, 0],
    ]);
  } else if (kind === 'hat') {
    ring(coal, [
      [0.046, 0.129, 0.136],
      [0.09, 0.135, 0.137],
      [0.11, 0.116, 0.122],
      [0.161, 0.086, 0.093],
      [0.186, 0, 0],
    ]);
    ring('#fff', [
      [0.058, 0.132, 0.138],
      [0.073, 0.134, 0.139],
    ]);
  } else if (kind === 'pants') {
    ring(coal, [
      [-0.135, 0.165, 0.118],
      [-0.097, 0.19, 0.139],
      [0.055, 0.186, 0.134],
      [0.081, 0.169, 0.13],
    ]);
  } else if (kind === 'thigh' || kind === 'shin') {
    const thigh = kind === 'thigh';
    ring(
      '#fff',
      thigh
        ? [
            [-1.15, 0.048],
            [-1, 0.085],
            [-0.82, 0.091],
            [-0.75, 0.083],
            [-0.27, 0.116],
            [-0.06, 0.115],
            [0.15, 0.069],
          ]
        : [
            [-1.04, 0.061],
            [-0.92, 0.069],
            [-0.82, 0.076],
            [-0.74, 0.066],
            [-0.54, 0.086, 0.092, -0.008],
            [-0.32, 0.093],
            [-0.15, 0.082],
            [0.04, 0.089],
            [0.14, 0.043],
          ]
    );
    if (!low)
      for (const s of [-1, 1])
        ring(
          '#eceef8',
          [
            [-0.91, 0.009, 0.009, 0.029],
            [-0.68, 0.012, 0.012, 0.032],
            [-0.25, 0.012, 0.012, 0.034],
          ],
          s * (thigh ? 0.092 : 0.08),
          5
        );
  } else if (kind.startsWith('sleeve')) {
    if (kit === 2)
      ring(skin, [
        [-1.12, 0.032],
        [-1, 0.061],
        [-0.43, 0.081],
      ]);
    const cuff = [-0.42, 0.095], shoulder = [-0.14, 0.102];
    ring('#fff', [
      [kit === 2 ? -0.62 : -1.15, 0.064],
      [kit === 2 ? -0.6 : -0.91, 0.083],
      cuff,
    ]);
    ring(stripe, [cuff, shoulder]);
    ring('#fff', [shoulder, [-0.04, 0.103], [0.18, 0.083], [0.31, 0.039], [0.32, 0]]);
  } else if (kind === 'arm' || kind === 'bare') {
    ring(kind === 'bare' ? skin : '#fff', [
      [-0.88, 0.045],
      [-0.78, 0.057],
      [-0.68, 0.052],
      [-0.44, 0.073],
      [-0.16, 0.077],
      [0.04, 0.068],
      [0.17, 0.028],
    ]);
    ring(ink, [
      [-0.84, 0.058],
      [-0.69, 0.06],
    ]);
    oval(ink, 0, -0.975, 0.014, 0.067, 0.245, 0.072);
    if (!low) {
      oval(coal, -0.041, -0.942, 0.054, 0.045, 0.135, 0.043);
      ring('#e3d8c6', [
        [-0.811, 0.06],
        [-0.765, 0.06],
      ]);
    }
  } else if (kind === 'shoe') {
    ring(chalk, [
      [-0.09, 0.077, 0.152, 0.055],
      [-0.06, 0.082, 0.158, 0.055],
      [-0.044, 0.078, 0.147, 0.05],
    ]);
    ring(ink, [
      [-0.05, 0.08, 0.15, 0.053],
      [-0.018, 0.077, 0.145, 0.044],
      [0.011, 0.071, 0.113, 0.025],
      [0.069, 0.068, 0.074],
      [0.078, 0.048, 0.052],
    ]);
    if (!low) for (let i = 0; i < 3; i++) patch(chalk, 0, 0.04 - i * 0.018, 0.114 + i * 0.026, 0.035, 0.005);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

const up = new T.Vector3(0, 1, 0),
  down = up.clone().negate(),
  one = new T.Color('#ffffff');
const colors = [
  ['#fafafa', '#e9edf0', '#fffdf8', '#f3f5f6'], // Bałuty
  ['#e50929', '#c41026', '#f21b30', '#d50824'], // Widzew
];
export function crowd(scene, team) {
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: T.DoubleSide });
  // Barwa ekipy dotyczy wyłącznie białych paneli wykroju.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <color_vertex>',
      `#include <color_vertex>
      if (color.g < 0.99) vColor.rgb = color.rgb;`
    );
  };
  // Na słabszym GPU oświetlamy strój na wierzchołkach zamiast liczyć PBR na piksel.
  const lightMaterial = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
  lightMaterial.onBeforeCompile = (shader) => {
    material.onBeforeCompile(shader);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      mat3 basis=mat3(instanceMatrix);
      vec3 n=normalize(basis*(normal/vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]))));
      float key=max(0.0,dot(n,vec3(-0.42,0.72,-0.54)));
      float fill=max(0.0,dot(n,vec3(0.54,0.45,0.72)));
      vColor.rgb*=vec3(0.42,0.43,0.52)+key*vec3(1.05,0.66,0.39)+fill*vec3(0.31,0.43,0.69);
      #include <project_vertex>`
    );
  };
  const meshes = new Map(),
    dummy = new T.Object3D(),
    root = new T.Object3D(),
    dir = new T.Vector3();
  const skeleton = team.map((a) => ({
    seen: false,
    last: rig(),
    cloth: new T.Color(colors[a.team][a.shade]),
    pants: new T.Color(a.kit === 0 ? colors[a.team][a.shade] : a.kit === 1 ? '#191c27' : '#333342'),
  }));
  let low = false;
  function put(kind, at, axis, len, width = 1, tint = one, reverse = false, stripe) {
    const key = kind + (low ? 'L' : 'H') + (stripe || '');
    if (!meshes.has(key)) {
      const mesh = new T.InstancedMesh(pattern(kind, low, stripe), material, team.length * 2);
      mesh.castShadow = true;
      mesh.count = 0;
      mesh.frustumCulled = false;
      meshes.set(key, mesh);
      scene.add(mesh);
    }
    const mesh = meshes.get(key);
    dummy.position.copy(at);
    dummy.scale.set(width, len, width);
    if (axis) dummy.quaternion.setFromUnitVectors(reverse ? up : down, axis.normalize());
    else dummy.quaternion.identity();
    dummy.updateMatrix();
    mesh.setMatrixAt(mesh.count, dummy.matrix.premultiply(root.matrix));
    mesh.setColorAt(mesh.count++, tint);
  }
  const joints = rig(),
    sphere = new T.Sphere(),
    frustum = new T.Frustum(),
    vp = new T.Matrix4();
  return {
    draw(frame, t, dt, cam, quality) {
      for (const m of meshes.values()) m.count = 0;
      frustum.setFromProjectionMatrix(vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      frame.forEach((f, i) => {
        const a = team[i],
          { last, cloth, pants } = skeleton[i];
        sphere.center.set(f.x, 0.85, f.z);
        sphere.radius = 2;
        if (!frustum.intersectsSphere(sphere)) {
          skeleton[i].seen = false;
          return;
        }
        low = sphere.center.distanceToSquared(cam.position) > (quality === 0 ? (team.length > 20 ? 25 : 60) : 138);
        animate(joints, last, a, f, t, skeleton[i].seen ? dt : 0);
        skeleton[i].seen = true;
        root.position.set(f.x, 0, f.z);
        root.rotation.y = f.yaw;
        root.scale.setScalar(a.height);
        root.updateMatrix();
        const [hip, chest, head] = joints;
        const stripe = colors[1 - a.team][0];
        dir.subVectors(chest, hip);
        put('pants', hip, dir, 1, a.build, one, true);
        put('top' + a.kit, hip, dir, hip.distanceTo(chest) / 0.54, a.build, cloth, true, stripe);
        dir.subVectors(head, chest);
        put('mask', head, dir, 1, 1, one, true);
        if (a.kit === 1) put('hood', head, dir, 1, 1, cloth, true);
        if (a.kit === 0) put('hat', head, dir, 1, 1, cloth, true);
        for (const k of [3, 9]) {
          const bone = (kind, j, c, band) => {
            dir.subVectors(joints[j + 1], joints[j]);
            put(kind, joints[j], dir, dir.length(), a.build, c, false, band);
          };
          bone('sleeve' + a.kit, k, cloth, stripe);
          bone(a.kit === 2 ? 'bare' : 'arm', k + 1, a.kit === 2 ? one : cloth);
          bone('thigh', k + 3, pants);
          bone('shin', k + 4, pants);
          put('shoe', joints[k + 5], f.action === 'fall' ? dir : null, 1, 1);
        }
      });
      for (const m of meshes.values()) {
        m.material = quality === 0 ? lightMaterial : material;
        m.visible = m.count > 0;
        if (m.visible) {
          m.instanceMatrix.needsUpdate = true;
          m.instanceColor.needsUpdate = true;
        }
      }
    },
    dispose() {
      for (const m of meshes.values()) {
        scene.remove(m);
        m.geometry.dispose();
        m.dispose();
      }
      material.dispose();
      lightMaterial.dispose();
    },
  };
}
