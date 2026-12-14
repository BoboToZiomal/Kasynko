/* Drezdenko kontra Chybice – tekstury rysowane w przeglądarce (canvas), bez plików graficznych.
   Wszystko statyczne: żadnego migania – neon świeci równo, okna się nie zapalają ani nie gasną. */
import * as THREE from '../../vendor/three/three.module.min.js';

const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
function tex(c, { srgb = true, repeat = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
/** Deterministyczny generator – miasteczko wygląda zawsze tak samo. */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const FONT = 'Anton, Impact, "Arial Narrow", sans-serif';
/** Czeka (maks. 1,5 s) na czcionkę Anton, żeby napisy na szyldach nie wyszły zastępczą. */
export async function fontsReady() {
  try { await Promise.race([document.fonts.load(`100px ${FONT}`), new Promise((r) => setTimeout(r, 1500))]); } catch { /* bez czcionki też działa */ }
}

/** Niebo: granat u góry, fiolet i ciepła łuna miasteczka przy horyzoncie. */
export function sky() {
  const [c, g] = cv(8, 512);
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#04061a'); gr.addColorStop(0.45, '#0d1436'); gr.addColorStop(0.72, '#231d44'); gr.addColorStop(0.88, '#3b2840'); gr.addColorStop(1, '#4a3036');
  g.fillStyle = gr; g.fillRect(0, 0, 8, 512);
  return tex(c);
}
/** Miękka kula światła (halo latarni, poświata neonu, plama światła na chodniku, cień pod postacią). */
export function glow(stops = [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]) {
  const [c, g] = cv(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  stops.forEach(([o, col]) => gr.addColorStop(o, col));
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return tex(c, { srgb: false });
}
/** Stożek światła latarni: jaśniej przy kloszu, zanika ku dołowi i ku brzegom. */
export function cone() {
  const [c, g] = cv(128, 128);
  for (let x = 0; x < 128; x++) {
    const e = Math.sin((x / 127) * Math.PI) ** 1.6;
    const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, `rgba(255,255,255,${0.9 * e})`); gr.addColorStop(0.5, `rgba(255,255,255,${0.35 * e})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x, 0, 1, 128);
  }
  return tex(c, { srgb: false });
}
/** Elewacja bloku: siatka okien 4×4 na kafel, część świeci ciepło, część na niebiesko (telewizor). Powtarzalna. */
export function facade(seed = 7, { wall = '#3a3c48', lit = 0.24 } = {}) {
  const [c, g] = cv(256, 256);
  const R = rng(seed);
  g.fillStyle = wall; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${R() * 0.035})`; g.fillRect(R() * 256, R() * 256, 2, 2); }
  for (let y = 0; y < 4; y++) {
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, y * 64 + 58, 256, 6);             // pasy między piętrami (wielka płyta)
    for (let x = 0; x < 4; x++) {
      const px = x * 64 + 14, py = y * 64 + 14, r = R();
      let col = '#0c1020';
      if (r < lit) col = R() < 0.75 ? ['#ffcf7a', '#ffb85c', '#ffe2a8'][Math.floor(R() * 3)] : '#7fa6ff';
      g.fillStyle = '#1b1c24'; g.fillRect(px - 3, py - 3, 42, 38);
      g.fillStyle = col; g.fillRect(px, py, 36, 32);
      if (r < lit) { g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(px + 17, py, 2, 32); g.fillRect(px, py + 13, 36, 2); }
      else { g.fillStyle = 'rgba(120,140,200,.12)'; g.fillRect(px + 2, py + 2, 12, 28); }
    }
  }
  return tex(c, { repeat: true });
}
/** Chodnik z płyt (powtarzalny). */
export function paving() {
  const [c, g] = cv(256, 256);
  const R = rng(3);
  g.fillStyle = '#5a5a60'; g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const v = 80 + Math.floor(R() * 22);
    g.fillStyle = `rgb(${v},${v},${v + 6})`; g.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
  }
  for (let i = 0; i < 2500; i++) { const v = R() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${R() * 0.06})`; g.fillRect(R() * 256, R() * 256, 2, 2); }
  return tex(c, { repeat: true });
}
/** Asfalt (powtarzalny), lekko „mokry” – ciemny z jaśniejszymi ziarnami. */
export function asphalt() {
  const [c, g] = cv(256, 256);
  const R = rng(5);
  g.fillStyle = '#24242a'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) { const v = 40 + R() * 60; g.fillStyle = `rgba(${v},${v},${v + 4},${0.25 + R() * 0.3})`; g.fillRect(R() * 256, R() * 256, 1.5, 1.5); }
  return tex(c, { repeat: true });
}
/** Neon: jasny rdzeń liter i szeroka poświata. Świeci stale (bez migania). */
export function neon(text, color, { w = 1024, h = 256, size = 170 } = {}) {
  const [c, g] = cv(w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${size}px ${FONT}`;
  g.lineJoin = 'round';
  for (const [blur, alpha] of [[60, 0.9], [28, 1], [10, 1]]) {
    g.shadowColor = color; g.shadowBlur = blur; g.globalAlpha = alpha;
    g.strokeStyle = color; g.lineWidth = 10; g.strokeText(text, w / 2, h / 2 + 6);
  }
  g.shadowBlur = 0; g.globalAlpha = 1;
  g.fillStyle = '#fff4fb'; g.fillText(text, w / 2, h / 2 + 6);
  return tex(c);
}
/** Witryna sklepu: ciepłe wnętrze, regały z kolorowymi produktami, rozmyte. */
export function shopWindow() {
  const [c, g] = cv(512, 256);
  const R = rng(11);
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#fff3d6'); gr.addColorStop(1, '#e8c890');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 256);
  g.filter = 'blur(1.5px)';
  for (let s = 0; s < 3; s++) {
    const y = 60 + s * 62;
    g.fillStyle = '#8a7a66'; g.fillRect(0, y + 40, 512, 6);
    for (let x = 6; x < 506; x += 14 + R() * 10) {
      g.fillStyle = ['#d4142e', '#2f8a4a', '#2f6fd6', '#f2b81f', '#ffffff', '#8a3ad4', '#e07a1f'][Math.floor(R() * 7)];
      const bh = 18 + R() * 20; g.fillRect(x, y + 40 - bh, 9 + R() * 5, bh);
    }
  }
  g.filter = 'none';
  g.fillStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(40, 0); g.lineTo(140, 0); g.lineTo(60, 256); g.lineTo(-40, 256); g.fill();
  // plakat promocji (po polsku, bez cen w złotówkach)
  g.fillStyle = '#ffd23d'; g.fillRect(360, 18, 120, 60); g.fillStyle = '#d4142e'; g.font = `34px ${FONT}`; g.textAlign = 'center'; g.fillText('PROMO', 420, 62);
  return tex(c);
}
/** Tablica z napisem (szyld, tabliczka). */
export function plate(text, { fg = '#fff', bg = '#1a1a1a', w = 512, h = 128, size = 90, border = null } = {}) {
  const [c, g] = cv(w, h);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  if (border) { g.strokeStyle = border; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10); }
  g.fillStyle = fg; g.font = `${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4);
  return tex(c);
}
/** Znak przystanku: niebieski kwadrat z białym autobusem. */
export function busStopSign() {
  const [c, g] = cv(128, 128);
  g.fillStyle = '#1f4fa8'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#fff'; g.lineWidth = 5; g.strokeRect(6, 6, 116, 116);
  g.fillStyle = '#fff';
  g.beginPath(); g.roundRect(24, 38, 80, 46, 8); g.fill();
  g.fillStyle = '#1f4fa8'; [30, 50, 70].forEach((x) => g.fillRect(x, 44, 15, 16)); g.fillRect(88, 44, 10, 26);
  g.fillStyle = '#fff'; g.beginPath(); g.arc(40, 88, 9, 0, 7); g.arc(88, 88, 9, 0, 7); g.fill();
  g.fillStyle = '#1f4fa8'; g.beginPath(); g.arc(40, 88, 4, 0, 7); g.arc(88, 88, 4, 0, 7); g.fill();
  return tex(c);
}
/** Rozkład jazdy na wiacie (biała kartka z liniami). */
export function timetable() {
  const [c, g] = cv(128, 192);
  g.fillStyle = '#f4f1e6'; g.fillRect(0, 0, 128, 192);
  g.fillStyle = '#d4142e'; g.fillRect(0, 0, 128, 26);
  g.fillStyle = '#fff'; g.font = `20px ${FONT}`; g.textAlign = 'center'; g.fillText('ROZKŁAD', 64, 20);
  g.fillStyle = '#555';
  for (let y = 38; y < 184; y += 11) { g.fillRect(10, y, 22, 4); g.fillRect(40, y, 50 + ((y * 7) % 30), 4); }
  return tex(c);
}
/** Mgła przy ziemi: miękki pas, zanikający ku górze i ku bokom. */
export function fogBand() {
  const [c, g] = cv(256, 64);
  for (let x = 0; x < 256; x++) {
    const e = Math.sin((x / 255) * Math.PI) ** 0.6;
    const gr = g.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.6, `rgba(255,255,255,${0.55 * e})`); gr.addColorStop(1, `rgba(255,255,255,${0.75 * e})`);
    g.fillStyle = gr; g.fillRect(x, 0, 1, 64);
  }
  return tex(c, { srgb: false });
}
