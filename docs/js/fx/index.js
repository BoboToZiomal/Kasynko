/* Diabełskie Kasyno – SILNIK EFEKTÓW (wspólny dla wszystkich gier). Ładowany leniwie przez js/fx-loader.js (globalne FX)
   dopiero na stronie gry – strona główna go nie pobiera. Czysta prezentacja: każdy efekt pokazuje wynik, który
   już zwrócił serwer; nic tu nie losuje wyników i nie liczy wypłat.

   API (pozycje w pikselach okna; zamiast x, y można podać element – wtedy środek jego prostokąta):
     coinRain({ amount, duration, chips })      deszcz złotych monet i żetonów ŻK
     fireworks({ bursts, colors, el })          fajerwerki nad grą
     explosion(x, y, { size })                  wybuch: ogień, dym, odłamki (+ wstrząs i błysk w trybie pełnym)
     sparks(x, y, { n, color, up })             snop iskier
     shake(strength, { el, duration })          wstrząs (tylko tryb pełny)
     flash(color, strength)                     błysk ekranu (tylko tryb pełny, łagodny)
     confetti({ x, y, n })                      konfetti
     counter(el, from, to, { duration, fmt })   płynne nabijanie kwoty (grosze)
     win({ payout, bet, cost, el })             wygrana z serwera → właściwy efekt (nic przy wypłacie ≤ koszt)
     bigWin({ multiplier, amount } | { payout, bet })  ekran wielkiej wygranej z progami; Promise po zakończeniu
   Ustawienia (FX.level(): pełne / lekkie / wyłączone, FX.turbo()) czyta z js/fx-loader.js. */
import { gsap } from '../../vendor/gsap/gsap.esm.min.js';
import { TIERS, ORDER, tierOf, tierSteps, tierIndex, intensity, coinsFor } from './tiers.js';
import { overlay, peekOverlay } from './overlay.js';
import { bigWinTL } from './bigwin.js';

export { gsap, TIERS, ORDER, tierOf, tierSteps, tierIndex, intensity, coinsFor };

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);                  // globalne FX z fx-loader.js
const level = () => LOADER()?.level() || 'full';
const lite = () => level() !== 'full';
const off = () => level() === 'off';
const turbo = () => !!LOADER()?.turbo();
const snd = (name, ...a) => { try { if (typeof Sound !== 'undefined') Sound.play(name, ...a); } catch { /* dźwięk nie jest krytyczny */ } };
const money = (v) => (typeof App !== 'undefined' && App.fmt ? App.fmt(v) : (v / 100).toFixed(2));
/** Mnożnik liczby cząsteczek z ustawień: pełne 1, lekkie 0,35, wyłączone 0. */
const particles = () => (off() ? 0 : lite() ? 0.35 : 1);
const ov = () => (off() ? null : overlay({ particles }));

/** Prostokąt gry: element → jego prostokąt; brak → scena gry na stronie albo całe okno. */
function rectOf(el) {
  el = el || document.querySelector('#view .game-stage') || null;
  const r = el?.getBoundingClientRect?.();
  if (r && r.width > 40 && r.height > 40) {
    // tylko widoczna część (scena może wystawać poza okno przy przewiniętej stronie)
    const top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom);
    if (bottom - top > 80) return { left: r.left, top, width: r.width, height: bottom - top };
  }
  return { left: 0, top: 0, width: innerWidth, height: innerHeight };
}
/** (x, y) albo element → punkt w pikselach okna. */
function pt(x, y) {
  if (x && typeof x === 'object' && x.getBoundingClientRect) { const r = x.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }
  if (typeof x === 'number' && typeof y === 'number') return [x, y];
  const r = rectOf(); return [r.left + r.width / 2, r.top + r.height / 2];
}

export function coinRain({ amount = 60, duration = 2.5, chips = 0.3 } = {}) {
  const o = ov();
  if (!o) return Promise.resolve();
  const d = turbo() ? duration / 2 : duration;
  o.fx.rain(amount / Math.max(0.2, d), chips);
  o.wake(d + 2.5);
  return new Promise((res) => gsap.delayedCall(d, () => { o.fx.rain(0); res(); }));
}

export function fireworks({ bursts = 5, colors = TIERS.find((t) => t.id === 'mega').fw, el = null, n = 85 } = {}) {
  const o = ov();
  if (!o) return Promise.resolve();
  const R = rectOf(el), gap = turbo() ? 0.12 : 0.28;
  for (let i = 0; i < bursts; i++) {
    gsap.delayedCall(i * gap, () => {
      o.fx.firework(R.left + R.width * (0.12 + Math.random() * 0.76), R.top + R.height * (0.08 + Math.random() * 0.45), colors[i % colors.length], n);
      o.wake(); if (i % 2 === 0) snd('pop');
    });
  }
  o.wake(bursts * gap + 2);
  return new Promise((res) => gsap.delayedCall(bursts * gap + 1.2, res));
}

export function explosion(x, y, { size = 1, sound = true } = {}) {
  const [px, py] = pt(x, y), o = ov();
  if (sound) snd('bomb');
  if (!o) return;
  o.fx.explosion(px, py, { size });
  o.wake(2.6);
  if (!lite()) { shake(1.2 * Math.min(2, size)); flash('#ffb347', 0.28 * Math.min(1.5, size)); }
}

export function sparks(x, y, opts = {}) {
  const [px, py] = pt(x, y), o = ov();
  if (!o) return;
  o.fx.sparks(px, py, opts);
  o.wake(1);
}

export function confetti(opts = {}) {
  const o = ov();
  if (!o) return;
  if (opts.x && typeof opts.x === 'object') { const [px, py] = pt(opts.x); opts = { ...opts, x: px, y: py }; }
  o.fx.confetti(opts);
  o.wake(4.5);
}

/** Wstrząs elementu (domyślnie sceny gry). strength 1 ≈ 7 px. Tryb lekki i wyłączony: bez wstrząsów. */
export function shake(strength = 1, { el = null, duration = 0.3 } = {}) {
  if (lite()) return null;
  el = el || document.querySelector('#view .game-stage') || document.querySelector('#view');
  if (!el) return null;
  const amp = 7 * strength, n = 6, tl = gsap.timeline();
  for (let i = 0; i < n; i++) { const k = amp * (1 - i / n); tl.to(el, { x: (i % 2 ? -1 : 1) * k, y: (Math.random() - 0.5) * k, duration: duration / n, ease: 'none' }); }
  return tl.to(el, { x: 0, y: 0, duration: 0.05, clearProps: 'transform' });
}

let flashEl = null;
/** Krótki, łagodny błysk ekranu (maks. 0,5 krycia, bez stroboskopu). Tryb lekki i wyłączony: bez błysków. */
export function flash(color = '#ffffff', strength = 0.35) {
  if (lite()) return;
  if (!flashEl) { flashEl = document.createElement('div'); flashEl.className = 'fx-flash'; flashEl.setAttribute('aria-hidden', 'true'); }
  if (!flashEl.isConnected) document.body.appendChild(flashEl);
  flashEl.style.background = `radial-gradient(circle at 50% 45%, ${color} 0%, transparent 75%)`;
  gsap.killTweensOf(flashEl);
  gsap.fromTo(flashEl, { opacity: Math.min(0.5, strength) }, { opacity: 0, duration: 0.55, ease: 'power2.out' });
}

/** Płynne nabijanie kwoty w elemencie (grosze → tekst). Zwraca tween GSAP. */
export function counter(el, from, to, { duration = 1, fmt = money, ease = 'power1.out', onUpdate = null } = {}) {
  const c = { v: from };
  el.textContent = fmt(Math.round(from));
  if (off()) { el.textContent = fmt(Math.round(to)); return gsap.to(c, { v: to, duration: 0 }); }
  return gsap.to(c, { v: to, duration: turbo() ? duration / 3 : duration, ease, onUpdate: () => { el.textContent = fmt(Math.round(c.v)); onUpdate?.(c.v); }, onComplete: () => { el.textContent = fmt(Math.round(to)); } });
}

// ── wielka wygrana ──
let current = null;
function onSkip(e) {
  if (!current) return;
  if (e.type === 'keydown') { if (e.code !== 'Space' || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return; e.preventDefault(); }
  current.skip();
}
/** Przerywa trwającą wielką wygraną i sprząta wszystkie efekty (np. wyjście z gry). */
export function clear() {
  if (current) { current.tl.kill(); current.layer.remove(); current.done(); current = null; }
  document.body.classList.remove('fx-bw-on');
  peekOverlay()?.clear();
  flashEl?.remove();
}

/**
 * Ekran wielkiej wygranej. { payout, bet } w groszach albo { amount, multiplier }. Pokazywany tylko, gdy wypłata
 * dochodzi co najmniej do progu Dużej (15×); mniejsze wygrane – win(). Zwraca Promise (koniec albo pominięcie).
 */
export function bigWin({ payout, bet, amount, multiplier, cost, capped = false, maxX = 0, el = null, tier = null } = {}) {
  if (payout === undefined) payout = amount;
  if (bet === undefined && multiplier) bet = payout / multiplier;
  payout = Number(payout); bet = Number(bet);
  tier = tier || tierOf(payout, bet, cost ?? bet, { capped, maxX });
  if (tierIndex(tier) < 0 || off()) return Promise.resolve(tier);
  if (current) clear();
  const B = bigWinTL({ payout, bet, cost: cost ?? bet, tier }, {
    ov: ov(), rect: rectOf(el), lite: lite(), turbo: turbo(), fmt: money,
    sound: snd, shake: (s, d) => shake(s, { duration: d }), flash,
  });
  return new Promise((res) => {
    const me = { ...B, done: () => res(tier) };
    current = me;
    document.body.classList.add('fx-bw-on');   // zwykły dymek wyniku gry chowa się pod ekranem wielkiej wygranej
    B.layer.addEventListener('click', onSkip);
    document.addEventListener('keydown', onSkip);
    B.tl.eventCallback('onComplete', () => {
      document.removeEventListener('keydown', onSkip);
      if (current === me) { current = null; document.body.classList.remove('fx-bw-on'); }
      res(tier);
    });
    B.tl.timeScale(turbo() ? 3 : 1).play(0);
  });
}

/**
 * Wygrana z serwera → efekt dobrany do mnożnika: nic przy wypłacie ≤ koszt; zwykła wygrana – monety i iskry
 * (ilość rośnie z mnożnikiem); od 15× – ekran wielkiej wygranej. el – scena gry (skąd lecą monety).
 */
export function win({ payout, bet, cost, el = null, capped = false, maxX = 0, big = true } = {}) {
  payout = Number(payout); bet = Number(bet);
  const tier = tierOf(payout, bet, cost ?? bet, { capped, maxX });
  if (tier === 'none' || off()) return Promise.resolve(tier);
  if (tier !== 'small' && big) return bigWin({ payout, bet, cost, capped, maxX, el, tier });
  const o = ov(), R = rectOf(el), k = intensity(payout, bet, cost ?? bet);
  if (o) {
    o.fx.reset(); o.fx.state.pile = false;
    o.fx.burst(coinsFor(payout, bet, cost ?? bet), R.left + R.width / 2, R.top + R.height, { power: 0.55 + 0.4 * k, spread: 0.35 + 0.25 * k });
    o.fx.sparks(R.left + R.width / 2, R.top + R.height * 0.45, { n: Math.round(10 + 50 * k), color: '#ffd23d' });
    if (k > 0.3) o.fx.firework(R.left + R.width * (0.3 + Math.random() * 0.4), R.top + R.height * 0.25, '#ffd23d', Math.round(40 + 60 * k));
    o.wake(2.5);
  }
  return Promise.resolve(tier);
}

/** Stan do testów (?debug / demo): liczniki cząsteczek, FPS, jakość. */
/** Przygotowanie nakładki w wolnej chwili (gra właśnie się otworzyła): płótno i shadery gotowe przed pierwszym efektem. */
export function warm() {
  if (off()) return;
  const run = () => { if (!off()) ov()?.warm(); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1500 }); else setTimeout(run, 400);
}
export function stats() { return peekOverlay()?.stats() || null; }
