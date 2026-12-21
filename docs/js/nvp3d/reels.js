/* Drezdenko kontra Chybice – bębny w WebGL (to samo płótno co scena 3D, drugi przebieg z kamerą ortograficzną).
   Symbole: atlas tekstur zrobiony z modeli 3D lub zapasowych rysunków SVG (ostre + rozmyte w pionie do kręcenia).
   Wszystkie symbole to jedna siatka instancjonowana (jedno wywołanie rysowania), efekty (koła, piana, kurz) – druga.
   Moduł tylko POKAZUJE: wynik (symbole, żule, mnożniki) przychodzi z serwera przez zdarzenia sekwencera.
   Układ: piksele CSS siatki bębnów, (0,0) = lewy górny róg, y w dół (w scenie ujemne). */
import * as THREE from '../../vendor/three/three.module.min.js';
import { gsap } from '../../vendor/gsap/gsap.esm.min.js';
import { proceduralFighter } from './fighter.js?v=160';
import { renderSymbols } from './symbols.js';
import * as TX from './textures.js';

const SYMS = ['h1', 'h2', 'h3', 'h4', 'l1', 'l2', 'l3', 'l4', 'S'];
const FILL = ['h1', 'h2', 'h3', 'h4', 'l1', 'l2', 'l3', 'l4', 'l1', 'l2', 'l3', 'l4', 'S'];   // wypełnienie kręcącego się paska (czysto wizualne)
const C = 192, COLS = 6, ROWS = 5;                         // atlas: kafel 192 px, 6 × 5
const SLOT = {};
SYMS.forEach((s, i) => { SLOT[s] = i; SLOT[s + '~'] = 9 + i; });
Object.assign(SLOT, { h3body: 18, h4body: 19, wheelBig: 20, wheelSmall: 21, bubble: 22, dust: 23, star: 24, puff: 25 });
const SCALE = 0.84;                                        // symbol zajmuje 84% komórki (jak padding w wersji DOM)
// koła składaka i wózka (w jednostkach rysunku 0–100) – osobne warstwy, żeby się kręciły
const WHEELS = { h3: { slot: 'wheelBig', at: [[24, 66], [76, 66]], d: 40 }, h4: { slot: 'wheelSmall', at: [[38, 78], [72, 78]], d: 18 } };
const toCell = (u) => (u / 100 - 0.5) * SCALE;
const PORTRAIT = 1.7;                                      // portret żula na karcie: wysokość / szerokość

// ───────── atlas ─────────
function svgImage(svg) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = (e) => { URL.revokeObjectURL(url); rej(e); };
    img.src = url;
  });
}
/** Rysuje SVG (viewBox 0 0 100 100) w prostokącie; napisy <text> rysuje canvas czcionką strony (obraz SVG jej nie widzi). */
async function drawSvg(g, svg, x, y, size, { drop = [] } = {}) {
  const doc = new DOMParser().parseFromString(svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '), 'image/svg+xml');
  const root = doc.documentElement;
  const texts = [...root.querySelectorAll('text')].map((t) => {
    const o = { s: t.textContent, x: +t.getAttribute('x'), y: +t.getAttribute('y'), size: +t.getAttribute('font-size'), fill: t.getAttribute('fill') || '#000' };
    t.remove(); return o;
  });
  drop.forEach((sel) => root.querySelectorAll(sel).forEach((n) => n.remove()));
  // jawny rozmiar: bez width/height Safari (iPhone) bierze dla obrazka SVG domyślne 300×150 i drawImage spłaszcza symbol w poziomie
  const px = String(Math.max(1, Math.round(size)));
  root.setAttribute('width', px); root.setAttribute('height', px);
  const img = await svgImage(new XMLSerializer().serializeToString(root));
  g.drawImage(img, x, y, size, size);
  const k = size / 100;
  g.save(); g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  for (const t of texts) { g.fillStyle = t.fill; g.font = `${t.size * k}px ${TX.FONT}`; g.fillText(t.s, x + t.x * k, y + t.y * k); }
  g.restore();
}
async function buildAtlas(SYM, renderer) {
  await TX.fontsReady();
  const cv = document.createElement('canvas'); cv.width = C * COLS; cv.height = C * ROWS;
  const g = cv.getContext('2d');
  const at = (slot) => [(slot % COLS) * C, Math.floor(slot / COLS) * C];
  const pad = (C * (1 - SCALE)) / 2, S = C * SCALE;
  const tmp = document.createElement('canvas'); tmp.width = tmp.height = C; const tg = tmp.getContext('2d');
  let draw;
  try { draw = renderSymbols(renderer, C, SYMS); }
  catch (error) { console.warn('Używam symboli SVG', error); }
  for (const s of SYMS) {
    tg.clearRect(0, 0, C, C);
    if (draw) {
      draw(tg, SLOT[s], pad, pad, S);
      if (WHEELS[s]) {
        const [u,v] = at(SLOT[s + 'body']);
        g.drawImage(tmp,u,v);
        for (const [x,y] of WHEELS[s].at) {
          tg.beginPath(); tg.arc(pad+S*x/100,pad+S*y/100,S*WHEELS[s].d/250,0,Math.PI*2);
          tg.strokeStyle = '#bfdeee'; tg.lineWidth = 6; tg.stroke();
        }
      }
    } else await drawSvg(tg, SYM[s], pad, pad, S);
    const [x, y] = at(SLOT[s]); g.drawImage(tmp, x, y);
    // rozmycie ruchu: kilka przesuniętych w pionie kopii
    const [bx, by] = at(SLOT[s + '~']);
    g.save(); g.beginPath(); g.rect(bx, by, C, C); g.clip();
    // średnia z 32 kopii (sumowanie „lighter” z wagą 1/n) – równe smugi zamiast widocznych „pasków” z kilku kopii
    const n = 32; g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) { g.globalAlpha = (1 - Math.cos((2 * Math.PI * (i + 0.5)) / n)) / n; g.drawImage(tmp, bx, by + (i / (n - 1) - 0.5) * C * 0.42); }   // okno Hanna
    g.restore(); g.globalAlpha = 1;
  }
  // składak i wózek bez kół (koła osobno)
  if (!draw) for (const [s, sel] of [['h3', 'circle[r="16"]'], ['h4', 'circle[cy="78"]']]) {
    const [x, y] = at(SLOT[s + 'body']); await drawSvg(g, SYM[s], x + pad, y + pad, S, { drop: [sel] });
  }
  {   // koło roweru: opona, szprychy, piasta
    const [x, y] = at(SLOT.wheelBig), c = C / 2, R = C * (16 / 40);
    g.save(); g.translate(x + c, y + c);
    g.strokeStyle = '#cbe6f5'; g.lineWidth = C * (5 / 40); g.beginPath(); g.arc(0, 0, R, 0, 7); g.stroke();
    g.strokeStyle = '#8a8f99'; g.lineWidth = C * 0.018;
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * R * 0.85, Math.sin(a) * R * 0.85); g.stroke(); }
    g.fillStyle = '#cbe6f5'; g.beginPath(); g.arc(0, 0, C * 0.05, 0, 7); g.fill();
    g.restore();
  }
  {   // kółko wózka: guma, piasta, biały znacznik (widać obrót)
    const [x, y] = at(SLOT.wheelSmall), c = C / 2;
    g.save(); g.translate(x + c, y + c);
    g.fillStyle = '#cbe6f5'; g.beginPath(); g.arc(0, 0, C * (7 / 18), 0, 7); g.fill();
    g.fillStyle = '#9aa3b5'; g.beginPath(); g.arc(0, 0, C * (2.5 / 18), 0, 7); g.fill();
    g.fillStyle = '#e8ecf4'; g.fillRect(-C * 0.025, -C * 0.37, C * 0.05, C * 0.2);
    g.restore();
  }
  {   // bąbelek piany
    const [x, y] = at(SLOT.bubble), c = C / 2;
    const gr = g.createRadialGradient(x + c - C * 0.1, y + c - C * 0.1, C * 0.02, x + c, y + c, C * 0.42);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.7, '#fff8e0'); gr.addColorStop(1, 'rgba(255,248,224,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x + c, y + c, C * 0.42, 0, 7); g.fill();
  }
  for (const [slot, col] of [[SLOT.dust, '200,186,160'], [SLOT.puff, '220,220,230']]) {   // kurz / dym z rury
    const [x, y] = at(slot), c = C / 2;
    const gr = g.createRadialGradient(x + c, y + c, 0, x + c, y + c, c);
    gr.addColorStop(0, `rgba(${col},.95)`); gr.addColorStop(0.55, `rgba(${col},.55)`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.fillRect(x, y, C, C);
  }
  {   // gwiazdka (iskra uderzenia)
    const [x, y] = at(SLOT.star), c = C / 2;
    g.save(); g.translate(x + c, y + c); g.fillStyle = '#fff3b0';
    g.beginPath();
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? C * 0.16 : C * 0.46; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fill(); g.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace;                 // bez konwersji – shader oddaje kolory 1:1 (jak w rysunkach)
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
  return t;
}
const uvOf = (slot) => [(slot % COLS) / COLS, 1 - (Math.floor(slot / COLS) + 1) / ROWS, 1 / COLS, 1 / ROWS];

const FADE = { value: 1 };                                 // wspólna przezroczystość bębnów (przygaszenie na czas walki)
function atlasMaterial(map, additive = false) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, uFade: FADE },
    vertexShader: `attribute vec4 aUv; attribute vec4 aTint; varying vec2 vUv; varying vec4 vTint;
      void main() { vUv = aUv.xy + uv * aUv.zw; vTint = aTint; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D map; uniform float uFade; varying vec2 vUv; varying vec4 vTint;
      void main() { vec4 c = texture2D(map, vUv); gl_FragColor = vec4(c.rgb * vTint.rgb, c.a * vTint.a * uFade); if (gl_FragColor.a < 0.004) discard; }`,
    transparent: true, depthTest: false, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}
/** Siatka instancjonowana kafli z atlasu: set(i, x, y, w, h, rot, slot, tint, alpha). */
function quads(map, n, additive = false) {
  const geo = new THREE.PlaneGeometry(1, 1);
  const aUv = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), aTint = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
  aUv.setUsage(THREE.DynamicDrawUsage); aTint.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aUv', aUv); geo.setAttribute('aTint', aTint);
  const mesh = new THREE.InstancedMesh(geo, atlasMaterial(map, additive), n);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
  let used = 0;
  return {
    mesh,
    begin() { used = 0; },
    add(x, y, w, h, rot, slot, tint = 1, alpha = 1) {
      if (used >= n) return;
      const i = used++;
      p.set(x, -y, 0); s.set(w, h, 1); q.setFromAxisAngle(Z, -rot);
      mesh.setMatrixAt(i, m.compose(p, q, s));
      const u = uvOf(slot); aUv.setXYZW(i, u[0], u[1], u[2], u[3]);
      const t = Array.isArray(tint) ? tint : [tint, tint, tint];
      aTint.setXYZW(i, t[0], t[1], t[2], alpha);
    },
    end() { mesh.count = used; mesh.instanceMatrix.needsUpdate = true; aUv.needsUpdate = true; aTint.needsUpdate = true; },
  };
}

/** Karta żula na cały bęben: tło w kolorach strony + portret postaci (wyrenderowany raz z postaci 3D). */
function cardTexture(who) {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 640;
  const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 640);
  if (who === 'D') { gr.addColorStop(0, '#2f8a4a'); gr.addColorStop(1, '#143c20'); } else { gr.addColorStop(0, '#d9731f'); gr.addColorStop(1, '#5a280a'); }
  g.fillStyle = gr; g.fillRect(0, 0, 128, 640);
  g.globalAlpha = 0.1; g.fillStyle = '#fff';
  for (let y = -128; y < 640; y += 28) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y + 60); g.lineTo(128, y + 72); g.lineTo(0, y + 12); g.fill(); }
  g.globalAlpha = 1;
  g.strokeStyle = who === 'D' ? '#9be27a' : '#ffb23d'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 634);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function portraits(renderer) {
  const out = {};
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#5a4a3a', 2.2));
  const key = new THREE.DirectionalLight('#fff0dd', 2.2); key.position.set(1.5, 2.5, 3); scene.add(key);
  const cam = new THREE.PerspectiveCamera(30, 1 / PORTRAIT, 0.1, 20);   // kadr ciasno na całą postać (z rękami w górze)
  cam.position.set(0, 0.6, 2.52); cam.lookAt(0, 0.6, 0);
  const prevTarget = renderer.getRenderTarget(), prevClear = renderer.getClearAlpha(), prevColor = renderer.getClearColor(new THREE.Color());
  for (const who of ['D', 'C']) {
    const f = proceduralFighter(who);
    f.object.rotation.y = who === 'D' ? 0.35 : -0.35;
    // Garda mieści obie rękawice w wąskiej kolumnie bębna.
    f.play('idle', { fade: 0 }); f.update(0.66);
    // Dopasuj odległość kamery do szerokości gardy i prowadnicy, także podczas pulsowania karty.
    const bounds = new THREE.Box3().setFromObject(f.object,true);
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const depth = Math.max(size.y, size.x * PORTRAIT) * .55 / Math.tan(THREE.MathUtils.degToRad(cam.fov/2));
    cam.position.set(center.x,center.y,bounds.max.z+depth);
    cam.lookAt(center);
    scene.add(f.object);
    const rt = new THREE.WebGLRenderTarget(256, Math.round(256 * PORTRAIT), { samples: 4 });
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, cam);
    scene.remove(f.object); f.dispose();
    out[who] = rt;
  }
  renderer.setRenderTarget(prevTarget); renderer.setClearColor(prevColor, prevClear);
  return out;
}

// ───────── bębny ─────────
export async function createReels({ renderer, SYM, reduced = false }) {
  const atlas = await buildAtlas(SYM, renderer);
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(0, 1, 0, -1, -10, 10);
  // tło bębnów (jak dotychczasowe: ciemna zieleń → brąz)
  const bgC = document.createElement('canvas'); bgC.width = 256; bgC.height = 256;
  {
    const g = bgC.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 256, 0); gr.addColorStop(0, '#14301e'); gr.addColorStop(0.5, '#1e1a14'); gr.addColorStop(1, '#301a0a');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    const v = g.createLinearGradient(0, 0, 0, 256); v.addColorStop(0, 'rgba(0,0,0,.55)'); v.addColorStop(0.14, 'rgba(0,0,0,0)'); v.addColorStop(0.86, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = v; g.fillRect(0, 0, 256, 256);
  }
  const bgT = new THREE.CanvasTexture(bgC); bgT.colorSpace = THREE.SRGBColorSpace;
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: bgT, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  bg.renderOrder = 0; scene.add(bg);
  // poświata napięcia na bębnie
  const glowT = TX.glow([[0, 'rgba(255,255,255,.9)'], [0.6, 'rgba(255,255,255,.25)'], [1, 'rgba(255,255,255,0)']]);
  const tension = [0, 1, 2, 3, 4].map(() => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowT, color: '#ffc23d', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false }));
    m.renderOrder = 1; scene.add(m); return m;
  });
  // ×2 kafli: przy wygaszaniu rozmycia ruchu rysujemy kafel ostry i rozmyty naraz
  const sym = quads(atlas, 5 * 16); sym.mesh.renderOrder = 2; scene.add(sym.mesh);
  const deco = quads(atlas, 60); deco.mesh.renderOrder = 3; scene.add(deco.mesh);
  // karty żuli (maks. 3 – bębny 2–4)
  const P = portraits(renderer), cardT = { D: cardTexture('D'), C: cardTexture('C') };
  const cards = [0, 1, 2, 3, 4].map(() => {
    const g = new THREE.Group(); g.visible = false;
    const bgm = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: cardT.D, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: P.D.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    bgm.renderOrder = 4; pm.renderOrder = 5; g.add(bgm, pm); scene.add(g);
    return { g, bgm, pm, who: null, y: 0, sx: 1, sy: 1, a: 1 };
  });
  const fx = quads(atlas, 140); fx.mesh.renderOrder = 6; scene.add(fx.mesh);
  const fxAdd = quads(atlas, 40, true); fxAdd.mesh.renderOrder = 7; scene.add(fxAdd.mesh);
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#fff6dc', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false }));
  flash.renderOrder = 8; scene.add(flash);

  // stan
  let gh = 100, cw = 20, ch = 20;
  const rand = TX.rng(9);
  const filler = () => FILL[Math.floor(rand() * FILL.length)];
  const lowFill = () => ['l1', 'l2', 'l3', 'l4'][Math.floor(rand() * 4)];
  const shownSym = (s) => (s === 'W' ? lowFill() : s);
  /** Bęben: pasek symboli (od góry), p = przesunięcie w komórkach (0 = wynik w oknie). */
  const reels = [0, 1, 2, 3, 4].map(() => ({ strip: [], p: 0, prevP: 0, speed: 0, dx: 0, base: 1 }));
  const cell = Array.from({ length: 25 }, () => ({ s: 1, dx: 0, dy: 0, rot: 0, tint: 1, a: 1, w1: 0, w2: 0, sx: 1, sy: 1 }));
  function setGrid(grid) {
    reels.forEach((R, r) => { R.strip = [filler(), ...grid.slice(r * 5, r * 5 + 5).map(shownSym), filler()]; R.p = 0; R.prevP = 0; R.speed = 0; R.base = 1; });
  }
  setGrid(Array.from({ length: 25 }, filler).map((s) => (s === 'S' ? 'l2' : s)));

  // cząsteczki (kurz, piana, dym, iskry) – czysto ozdobne, żyją własnym czasem
  const parts = [];
  function emit(o) { if (parts.length < 170) parts.push({ x: 0, y: 0, vx: 0, vy: 0, g: 0, s: 10, ds: 0, rot: 0, vr: 0, a: 1, da: -1, life: 1, slot: SLOT.dust, add: false, drag: 0, ...o }); }
  function stepParts(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const q = parts[i];
      q.life -= dt; if (q.life <= 0 || q.a <= 0) { parts.splice(i, 1); continue; }
      q.vx *= 1 - q.drag * dt; q.vy = q.vy * (1 - q.drag * dt) + q.g * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.s += q.ds * dt; q.rot += q.vr * dt; q.a += q.da * dt;
    }
  }
  /** Kurz przy zeskoku żula na bęben: chmura przy dole bębna i iskry. */
  function dust(r, k = 1) {
    if (reduced) k *= 0.4;
    const x0 = (r + 0.5) * cw, y0 = gh - ch * 0.15;
    for (let i = 0; i < 18 * k; i++) {
      const dir = rand() < 0.5 ? -1 : 1;
      emit({ x: x0 + (rand() - 0.5) * cw * 0.6, y: y0, vx: dir * (40 + rand() * 120) * cw / 80, vy: -(20 + rand() * 70) * ch / 80, g: 60, drag: 2.2,
        s: cw * (0.35 + rand() * 0.35), ds: cw * 0.9, rot: rand() * 6, vr: (rand() - 0.5) * 2, a: 0.85, da: -1.1, life: 1.1, slot: SLOT.dust });
    }
    for (let i = 0; i < 8 * k; i++) {
      const a = rand() * Math.PI * 2;
      emit({ x: x0, y: gh * 0.5, vx: Math.cos(a) * cw * 3, vy: Math.sin(a) * cw * 3, drag: 3, s: cw * 0.28, ds: -cw * 0.3, rot: a, vr: 6, a: 1, da: -2.2, life: 0.5, slot: SLOT.star, add: true });
    }
  }
  function bubbles(i) {
    const r = Math.floor(i / 5), row = i % 5, x0 = (r + 0.5) * cw, y0 = (row + 0.5) * ch - ch * 0.3;
    for (let k = 0; k < 7; k++) emit({ x: x0 + (rand() - 0.62) * cw * 0.35, y: y0, vx: (rand() - 0.5) * cw * 0.3, vy: -ch * (0.5 + rand() * 0.6), drag: 1, s: cw * (0.07 + rand() * 0.08), ds: cw * 0.06, a: 1, da: -1.1, life: 0.95, slot: SLOT.bubble });
  }
  function puff(i) {
    const r = Math.floor(i / 5), row = i % 5, x0 = (r + 0.5) * cw - cw * 0.38, y0 = (row + 0.5) * ch + ch * 0.22;
    for (let k = 0; k < 5; k++) emit({ x: x0, y: y0, vx: -cw * (0.4 + rand() * 0.5), vy: -ch * 0.15 * rand(), drag: 1.5, s: cw * 0.12, ds: cw * 0.35, a: 0.7, da: -0.9, life: 0.8, slot: SLOT.puff });
  }
  function sparks(i) {
    const r = Math.floor(i / 5), row = i % 5, x0 = (r + 0.5) * cw, y0 = (row + 0.5) * ch;
    for (let k = 0; k < 6; k++) { const a = rand() * Math.PI * 2; emit({ x: x0, y: y0, vx: Math.cos(a) * cw * 1.6, vy: Math.sin(a) * cw * 1.6, drag: 2.5, s: cw * 0.2, ds: -cw * 0.2, rot: a, vr: 5, a: 1, da: -2, life: 0.55, slot: SLOT.star, add: true }); }
  }

  /** Rysowanie jednej klatki (wołane przez scenę przed renderem bębnów). */
  const view = { fade: 1 };                                // 1 = bębny normalnie, ~0 = przez planszę widać scenę (walka)
  function update(dt) {
    stepParts(dt);
    FADE.value = view.fade; bg.material.opacity = view.fade;
    sym.begin(); deco.begin(); fx.begin(); fxAdd.begin();
    reels.forEach((R, r) => {
      R.speed = dt > 0 ? Math.abs(R.p - R.prevP) / dt : 0; R.prevP = R.p;
      // rozmycie płynnie z prędkością (wygładzaną w czasie): pełne od 11 rzędów/s, zero poniżej 4 – przy hamowaniu
      // rozmyty kafel przenika w ostry; po zatrzymaniu zawsze ostro
      R.vs = (R.vs || 0) + (R.speed - (R.vs || 0)) * (dt > 0 ? 1 - Math.exp(-dt / 0.035) : 1);
      if (R.speed === 0 && R.vs < 4) R.vs = 0;
      const u = Math.min(1, Math.max(0, (R.vs - 4) / 7)), bl = u * u * (3 - 2 * u);
      const blur = bl > 0.999, mixed = bl > 0.001 && !blur;
      const i0 = Math.floor(R.p) - 1;
      for (let k = i0; k <= i0 + 7; k++) {
        const idx = k + R.base;
        const s = R.strip[idx];
        if (!s) continue;
        const row = k - R.p;
        if (row <= -1 || row >= 5) continue;
        const x = (r + 0.5) * cw + R.dx, y = (row + 0.5) * ch;
        const still = !blur && !mixed && Math.abs(row - Math.round(row)) < 0.02 && Math.round(row) >= 0 && Math.round(row) < 5;
        const c = still ? cell[r * 5 + Math.round(row)] : null;
        const sc = c ? c.s : 1, rot = c ? c.rot : 0, tint = c ? c.tint : 1, a = (c ? c.a : 1) * (mixed ? 1 - bl : 1);
        const cx = x + (c ? c.dx * cw : 0), cy = y + (c ? c.dy * ch : 0);
        const w = cw * sc * (c ? c.sx : 1), h = ch * sc * (c ? c.sy : 1);
        if (blur || mixed) sym.add(x, y, cw, ch, 0, SLOT[s + '~'], 1, blur ? 1 : bl);
        if (blur) continue;
        const wheel = WHEELS[s];
        if (wheel) {
          sym.add(cx, cy, w, h, rot, SLOT[s + 'body'], tint, a);
          wheel.at.forEach(([ux, uy], j) => {
            const wx = toCell(ux) * w, wy = toCell(uy) * h, cr = Math.cos(rot), sr = Math.sin(rot);
            const sz = (wheel.d / 100) * SCALE;
            deco.add(cx + wx * cr - wy * sr, cy + wx * sr + wy * cr, sz * w, sz * h, c ? (j ? c.w2 : c.w1) : 0, SLOT[wheel.slot], tint, a);
          });
        } else sym.add(cx, cy, w, h, rot, SLOT[s], tint, a);
      }
    });
    for (const q of parts) (q.add ? fxAdd : fx).add(q.x, q.y, q.s, q.s, q.rot, q.slot, 1, Math.max(0, Math.min(1, q.a)));
    sym.end(); deco.end(); fx.end(); fxAdd.end();
    cards.forEach((cd, r) => {
      if (!cd.g.visible) return;
      cd.bgm.position.set((r + 0.5) * cw, -(gh / 2) - cd.y, 0);
      cd.bgm.scale.set(cw * cd.sx, gh * cd.sy, 1);
      const pw = Math.min(cw, (gh * 0.62) / PORTRAIT) * cd.sx, ph = pw * PORTRAIT;
      cd.pm.position.set((r + 0.5) * cw, -(gh * 0.53) - cd.y + (gh * (1 - cd.sy)) * 0.4, 0);
      cd.pm.scale.set(pw, ph * cd.sy, 1);
      cd.bgm.material.opacity = cd.a * view.fade; cd.pm.material.opacity = cd.a * view.fade;
    });
  }
  function layout(w, h) {
    gh = h; cw = w / 5; ch = h / 5;
    cam.left = 0; cam.right = w; cam.top = 0; cam.bottom = -h; cam.updateProjectionMatrix();
    bg.position.set(w / 2, -h / 2, 0); bg.scale.set(w, h, 1);
    flash.position.copy(bg.position); flash.scale.copy(bg.scale);
    tension.forEach((m, r) => { m.position.set((r + 0.5) * cw, -h / 2, 0); m.scale.set(cw * 1.9, h * 1.15, 1); });
  }
  function showCard(r, who, visible = true) {
    const cd = cards[r];
    cd.who = who; cd.g.visible = visible && !!who;
    if (who) { cd.bgm.material.map = cardT[who]; cd.pm.material.map = P[who].texture; cd.bgm.material.needsUpdate = cd.pm.material.needsUpdate = true; }
    cd.y = 0; cd.sx = cd.sy = 1; cd.a = 1;
  }
  const resetCells = () => cell.forEach((c) => Object.assign(c, { s: 1, dx: 0, dy: 0, rot: 0, tint: 1, a: 1, w1: 0, w2: 0, sx: 1, sy: 1 }));

  // ───────── osie czasu faz (sekwencer) ─────────
  /** Kręcenie: rozpędzenie z cofnięciem, rozmycie, kolejne bębny stają z opóźnieniem, sprężyste zatrzymanie (overshoot).
      tension – bębny z napięciem (wolniej, drżą, świecą); keep – bębny, które stoją (lepkie żule). */
  function spinTL(ev, { sound } = {}) {
    const tl = gsap.timeline();
    const keep = new Set(ev.keep || []), tens = new Set(ev.tension || []);
    let extra = 0, firstTension = null;
    // (bez killTweensOf: oś czasu żuli tego samego spinu jest już zbudowana i animuje te same karty)
    tl.call(() => { resetCells(); for (let r = 0; r < 5; r++) if (!keep.has(r)) cards[r].g.visible = false; }, null, 0);
    for (let r = 0; r < 5; r++) {
      if (keep.has(r)) continue;
      const start = r * 0.06;
      if (tens.has(r)) { extra += 1.15; if (firstTension === null) firstTension = r; }
      const stop = 0.78 + r * 0.24 + extra;                // chwila, w której bęben staje
      const settle = tens.has(r) ? 0.95 : 0.5;             // długość hamowania
      const lin = Math.max(0.2, stop - settle - start - 0.12);
      const N = Math.max(6, Math.round(lin * 21));
      const R = reels[r];
      const fin = ev.grid.slice(r * 5, r * 5 + 5).map(shownSym);
      tl.call(() => {
        const cur = R.strip.slice(R.base + Math.round(R.p), R.base + Math.round(R.p) + 5);
        R.strip = [filler(), ...fin, ...Array.from({ length: N }, filler), ...(cur.length === 5 ? cur : Array.from({ length: 5 }, filler)), filler()];
        R.base = 1; R.p = 5 + N; R.prevP = R.p;
      }, null, start);
      const P0 = 5 + N;
      tl.fromTo(R, { p: P0 }, { p: P0 + 0.3, duration: 0.12, ease: 'power1.out', immediateRender: false }, start);
      tl.to(R, { p: tens.has(r) ? 5.5 : 3.1, duration: lin, ease: 'none' }, start + 0.12);
      tl.to(R, { p: 0, duration: settle, ease: tens.has(r) ? 'back.out(1.1)' : 'back.out(1.7)' }, start + 0.12 + lin);
      tl.call(() => sound?.('stop', r), null, stop - settle * 0.55);
      if (tens.has(r)) {
        const t0 = stop - settle - 1.0;
        tl.to(tension[r].material, { opacity: 0.55, duration: 0.3, ease: 'power1.out' }, t0);
        tl.call(() => sound?.('tension', r), null, t0);
        if (!reduced) tl.to(R, { keyframes: Array.from({ length: 14 }, (_, i) => ({ dx: (i % 2 ? -1 : 1) * cw * 0.025, duration: 0.07 })).concat([{ dx: 0, duration: 0.05 }]), ease: 'none' }, t0);
        tl.to(tension[r].material, { opacity: 0, duration: 0.35 }, stop - 0.1);
      }
    }
    return tl;
  }
  /** Żul wskakuje na cały bęben: spada z góry, uderza (kurz, iskry, błysk, wstrząs), karta się ugina. onLand(h) – np. odznaka mnożnika. */
  function wildsTL(ev, { onLand, shake } = {}) {
    const tl = gsap.timeline();
    ev.list.forEach((h, i) => {
      const cd = cards[h.reel], at = i * 0.42;
      tl.call(() => { showCard(h.reel, h.who); cd.y = -gh * 1.05; }, null, at);
      tl.to(cd, { y: 0, duration: 0.34, ease: 'power3.in' }, at);
      tl.call(() => { dust(h.reel); onLand?.(h); }, null, at + 0.34);
      tl.fromTo(cd, { sx: 1.1, sy: 0.84 }, { sx: 1, sy: 1, duration: 0.6, ease: 'elastic.out(1, 0.4)', immediateRender: false }, at + 0.34);
      tl.fromTo(flash.material, { opacity: 0.35 }, { opacity: 0, duration: 0.3, ease: 'power2.out', immediateRender: false }, at + 0.34);
      if (shake) tl.add(shake(0.32), at + 0.34);
    });
    tl.to({}, { duration: 0.35 });
    return tl;
  }
  /** Animacja wygranego symbolu (jednorazowa, ~0,9 s). */
  function symbolWin(tl, i, s, at) {
    const c = cell[i];
    tl.to(c, { s: 1.2, dy: -0.06, duration: 0.18, ease: 'power2.out' }, at).to(c, { s: 1, dy: 0, duration: 0.45, ease: 'bounce.out' }, at + 0.18);
    if (s === 'h1') {          // kufel się pieni
      tl.call(() => bubbles(i), null, at + 0.1);
      tl.to(c, { keyframes: [{ rot: 0.12, duration: 0.12 }, { rot: -0.1, duration: 0.16 }, { rot: 0.05, duration: 0.14 }, { rot: 0, duration: 0.14 }] }, at);
    } else if (s === 'h2') {   // PKS trąbi i rusza
      tl.call(() => {
        puff(i);
        emit({ x:(Math.floor(i/5)+.84)*cw, y:(i%5+.59)*ch, s:cw*.42, da:-2.6, life:.39, slot:SLOT.bubble, add:true });
      }, null, at + 0.12);
      tl.to(c, { keyframes: [{ sx: 1.12, sy: 0.9, duration: 0.1 }, { sx: 1, sy: 1, duration: 0.12 }] }, at);
      tl.to(c, { keyframes: [{ dx: 0.2, duration: 0.35, ease: 'power2.in' }, { dx: 0, duration: 0.45, ease: 'power2.out' }] }, at + 0.15);
    } else if (s === 'h3') {   // składak kręci kołami
      tl.to(c, { w1: Math.PI * 4, w2: Math.PI * 4, duration: 0.9, ease: 'power2.inOut' }, at);
      tl.to(c, { keyframes: [{ dx: 0.12, duration: 0.45, ease: 'power1.inOut' }, { dx: 0, duration: 0.45, ease: 'power1.inOut' }] }, at);
    } else if (s === 'h4') {   // wózek się toczy
      tl.to(c, { keyframes: [{ dx: 0.16, w1: 0.16 / 0.075, w2: 0.16 / 0.075, duration: 0.4, ease: 'power1.out' }, { dx: -0.05, w1: -0.05 / 0.075, w2: -0.05 / 0.075, duration: 0.3 }, { dx: 0, w1: 0, w2: 0, duration: 0.25 }] }, at);
    } else if (s === 'l1') {   // klapek klapie
      tl.to(c, { keyframes: [{ rot: -0.4, sy: 0.85, duration: 0.1 }, { rot: 0.3, sy: 1.05, duration: 0.12 }, { rot: -0.25, sy: 0.9, duration: 0.11 }, { rot: 0.12, sy: 1, duration: 0.11 }, { rot: 0, duration: 0.12 }] }, at);
    } else if (s === 'l2') {
      tl.to(c, { rot: 0.11, duration: 0.11, repeat: 3, yoyo: true }, at);
    } else if (s === 'l4') {
      tl.to(c, { sy: 1.21, sx: 0.8, duration: 0.22, repeat: 1, yoyo: true }, at);
    } else if (s === 'l3') {   // reklamówka szeleści
      tl.to(c, { keyframes: Array.from({ length: 8 }, (_, k) => ({ rot: (k % 2 ? -1 : 1) * 0.07 * (1 - k / 8), sx: k % 2 ? 0.95 : 1.05, duration: 0.06 })).concat([{ rot: 0, sx: 1, duration: 0.08 }]) }, at);
    } else if (s === 'S') {
      tl.call(() => sparks(i), null, at + 0.1);
    }
  }
  /** Przyciemnienie symboli, które nie wygrały (cells – zbiór indeksów wygranych). */
  function dimTL(cells, k = 0.38) {
    const tl = gsap.timeline();
    cell.forEach((c, i) => { tl.to(c, { tint: cells.has(i) ? 1 : k, duration: 0.25, ease: 'power1.out' }, 0); });
    return tl;
  }
  function cardPulse(r) { const cd = cards[r]; if (!cd.g.visible) return gsap.timeline(); return gsap.timeline().to(cd, { sx: 1.08, sy: 1.04, duration: 0.12 }).to(cd, { sx: 1, sy: 1, duration: 0.4, ease: 'elastic.out(1,0.4)' }); }

  return {
    scene, cam, update, layout, setGrid, showCard, cards, cell, spinTL, wildsTL, symbolWin, dimTL, cardPulse, sparks, view,
    get busy() { return parts.length > 0; },
    /** Stan do testów: symbole widoczne w oknie (5 × 5) i czy bębny stoją. */
    visible() {
      return reels.map((R) => R.strip.slice(R.base + Math.round(R.p), R.base + Math.round(R.p) + 5));
    },
    still: () => reels.every((R) => Math.abs(R.p) < 1e-3),
    dispose() {
      atlas.dispose(); bgT.dispose(); glowT.dispose(); cardT.D.dispose(); cardT.C.dispose(); P.D.dispose(); P.C.dispose();
      scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    },
  };
}
