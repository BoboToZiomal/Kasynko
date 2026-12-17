/* Diabełskie Kasyno – silnik efektów: WIELKA WYGRANA (wspólna dla wszystkich gier; Drezdenko ma własną scenę 3D,
   ale te same progi, napisy i kolory z tiers.js).
   Tylko POKAZUJE wynik z serwera: kwota (payout), stawka (bet). Licznik nabija się płynnie od zera i przechodzi
   przez kolejne progi: Duża (15×) → Mega (40×) → Epicka (100×) → Diabelska (500×) → MAX; każdy próg ma własny napis,
   kolor, fanfarę i większą intensywność (deszcz monet i żetonów ŻK, fajerwerki, promienie, wstrząs, błysk).
   Tap / klik / spacja: skok do końcowej kwoty (etykieta „stopFinal”), drugi raz – zakończenie („stopOut”).
   Efekty jednorazowe (dźwięk, wybuchy, fajerwerki) nie odpalają się podczas przewijania – tylko stan (napis, kwota). */
import { gsap } from '../../vendor/gsap/gsap.esm.min.js';
import { tierSteps, coinsFor } from './tiers.js';

const SEG = [3.0, 2.4, 2.4, 2.6, 3.0];         // czas nabijania licznika w każdym progu (s)
const fmtX = (v) => `×${(Math.round(v * 100) / 100).toLocaleString('pl-PL', { maximumFractionDigits: 2 })}`;
const pick = (a) => a[Math.floor(Math.random() * a.length)];

/**
 * ev: { payout, bet, cost?, tier } – grosze z serwera, tier z tierOf(). Liczba monet (wybuchy + deszcz) – coinsFor():
 *   logarytmicznie z mnożnikiem, 40% w wybuchach przy progach, 60% w deszczu rozłożonym na cały pokaz.
 * o: { ov – nakładka (może być null: bez cząsteczek), rect – prostokąt gry (piksele okna), lite – tryb lekki,
 *      turbo – krótsza wersja, sound(name, v), shake(strength, d) → timeline|null, flash(color, a), fmt(grosze) → tekst }
 * Zwraca { tl, layer, skip() }.
 */
export function bigWinTL(ev, o) {
  const ov = o.ov, fx = ov?.fx || null, lite = !!o.lite, short = !!o.turbo;
  const sound = o.sound || (() => {}), fmt = o.fmt || ((v) => (v / 100).toFixed(2));
  const R = o.rect, cx = R.left + R.width / 2, cy = R.top + R.height / 2;
  const steps = tierSteps(ev.tier), k = steps.length - 1;
  let seeking = false;

  // ── warstwa DOM: napis progu, kwota na złotej tabliczce, mnożnik, podpowiedź ──
  const layer = document.createElement('div');
  layer.className = `fx-big t-${steps[0].id}${lite ? ' lite' : ''}`;
  layer.setAttribute('role', 'status');
  layer.setAttribute('aria-live', 'polite');
  Object.assign(layer.style, { left: `${R.left}px`, top: `${R.top}px`, width: `${R.width}px`, height: `${R.height}px` });
  layer.innerHTML = `<div class="fx-bw"><div class="fx-bw-title"></div>
      <div class="fx-bw-plate"><span class="fx-bw-amt">0</span><small>ŻK</small></div><div class="fx-bw-x"></div></div>
    <div class="fx-bw-hint">Dotknij lub spacja – pomiń</div>`;
  const q = (c) => layer.querySelector(c);
  const title = q('.fx-bw-title'), plate = q('.fx-bw-plate'), amt = q('.fx-bw-amt'), xEl = q('.fx-bw-x'), hint = q('.fx-bw-hint');
  const setTier = (j) => {
    const t = steps[j];
    layer.className = `fx-big t-${t.id}${lite ? ' lite' : ''}${layer.classList.contains('done') ? ' done' : ''}`;
    title.innerHTML = `<b>${t.word}</b><span>WYGRANA</span>`;
    fx?.rayColor(t.color);
  };
  setTier(0);
  const counter = { v: 0 };
  const setAmt = () => { const v = Math.floor(counter.v); amt.textContent = fmt(v); xEl.textContent = `${fmtX(v / ev.bet)} stawki`; };
  setAmt();
  let lastTick = 0;
  const tickSnd = () => { if (seeking) return; const n = performance.now(); if (n - lastTick > 90) { lastTick = n; sound('tick', 0.6); } };
  const fwork = (j, n = 80) => {
    if (!fx) return;
    fx.firework(R.left + R.width * (0.12 + Math.random() * 0.76), R.top + R.height * (0.08 + Math.random() * 0.4), pick(steps[j].fw), n);
    ov.wake();
  };
  const burst = (n, power = 1, spread = 0.55) => { if (fx) { fx.burst(n, cx, R.top + R.height, { power, spread }); ov.wake(); } };

  const tl = gsap.timeline({ paused: true });
  // ── wejście: strona przygasa, promienie, tytuł ──
  tl.call(() => {
    document.body.appendChild(layer);
    if (fx) { fx.reset(); fx.state.pile = false; fx.center(cx, cy); ov.wake(1); }
  }, null, 0);
  if (fx) tl.to(fx.state, { dim: lite ? 0.45 : 0.62, duration: 0.45 }, 0);
  tl.fromTo(title, { scale: lite ? 1 : 2.3, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(2)' }, 0.05);
  tl.fromTo(plate, { y: 26, opacity: 0 }, { y: 0, opacity: 1, duration: 0.35, ease: 'power2.out' }, 0.25);
  tl.fromTo(xEl, { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.4);
  tl.fromTo(hint, { opacity: 0 }, { opacity: 0.75, duration: 0.4 }, 1.2);

  // ── progi: licznik od zera, przy każdym progu nowy napis + wybuch efektów ──
  const th = steps.map((s) => Math.min(ev.payout, Math.round(ev.bet * s.min)));
  const target = steps.map((s, j) => (j < k ? th[j + 1] : ev.payout));
  const max = ev.tier === 'max';
  const D = steps.map((s, j) => (target[j] > (j ? th[j] : 0) ? SEG[j] : 0.8) * (short ? 0.5 : 1));
  const hold = short ? (max ? 2.2 : 1.1 + 0.1 * k) : max ? 4.4 : 1.8 + 0.25 * k;
  // budżet monet: wagi rosną z progiem (j + 1); końcowy wybuch i deszcz w pauzie mają wagę k + 2
  const coins = coinsFor(ev.payout, ev.bet, ev.cost ?? ev.bet), burstB = coins * 0.4, rainB = coins - burstB;
  const wSum = steps.reduce((a, s, j) => a + j + 1, 0) + k + 2;
  const wTime = D.reduce((a, d, j) => a + (j + 1) * (d + 0.1), 0) + (k + 2) * hold;
  const burstN = (w) => Math.round(burstB * w / wSum), rateOf = (w) => rainB * w / wTime;
  let t = 0.3;
  steps.forEach((st, j) => {
    if (j > 0) {
      tl.call(() => setTier(j), null, t);
      tl.fromTo(title, { scale: lite ? 1 : 2.1, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.45, ease: 'back.out(2.2)', immediateRender: false }, t);
      tl.fromTo(plate, { scale: 1.22 }, { scale: 1, duration: 0.45, ease: 'back.out(3)', immediateRender: false }, t);
      tl.call(() => { if (!seeking) o.shake?.(0.5 + 0.25 * j, 0.3 + 0.07 * j); }, null, t);
    }
    tl.call(() => {
      if (seeking) return;
      sound('bigTier', j);
      o.flash?.(steps[j].color, 0.25 + 0.08 * j);
      burst(burstN(j + 1), 0.9 + 0.05 * j);
      for (let n = 0; n < Math.max(1, j + (j > 2 ? 1 : 0)); n++) fwork(j, 70 + 15 * j);
    }, null, t + 0.02);
    if (fx) tl.to(fx.state, { rate: rateOf(j + 1), rays: (lite ? 0.25 : 0.42) + 0.12 * j, duration: 0.4, onStart: () => ov.wake(1) }, t);
    const d = D[j];
    tl.to(counter, { v: target[j], duration: d, ease: j === k ? 'power2.out' : 'none', onUpdate: () => { setAmt(); tickSnd(); } }, t + 0.05);
    if (j >= 1 && !short) for (let s = 0.9; s < d - 0.2; s += Math.max(0.5, 1.4 - 0.22 * j)) tl.call(() => { if (!seeking) fwork(j); }, null, t + s);
    t += d + 0.1;
  });

  // ── końcowa kwota (tu ląduje pominięcie) ──
  tl.addLabel('stopFinal', t);
  tl.call(() => { setTier(k); counter.v = ev.payout; setAmt(); layer.classList.add('done'); }, null, t);
  tl.call(() => {
    if (fx) ov.wake(1);
    sound('bigEnd', k);
    o.flash?.(steps[k].color, 0.45);
    burst(burstN(k + 2), 1.05, 0.7);
    if (fx) fx.state.rate = rateOf(k + 2);
    for (let n = 0; n <= Math.min(k + 1, 4); n++) fwork(k, 90);
    gsap.to(hint, { opacity: 0, duration: 0.25 });
  }, null, t + 0.02);
  tl.fromTo(plate, { scale: 1.3 }, { scale: 1, duration: 0.6, ease: 'elastic.out(1, 0.45)', immediateRender: false }, t + 0.02);
  if (max) for (let s = 0.4; s < hold - 0.4; s += 0.32) tl.call(() => { if (!seeking) fwork(k, 100); }, null, t + s);
  t += hold;

  // ── wyjście: monety spadają, strona wraca ──
  tl.addLabel('stopOut', t);
  tl.to(layer, { opacity: 0, duration: 0.35, ease: 'power1.in' }, t);
  if (fx) {
    tl.call(() => { fx.drain(); ov.wake(1.5); }, null, t);
    tl.to(fx.state, { dim: 0, rays: 0, rate: 0, duration: 0.6 }, t);
  }
  tl.call(() => layer.remove(), null, t + 0.65);

  /** Pominięcie: najpierw skok do końcowej kwoty, potem do wyjścia. */
  function skip() {
    const now = tl.time(), stops = ['stopFinal', 'stopOut'].map((l) => tl.labels[l]);
    const next = stops.find((s) => s > now + 1e-3);
    if (next === undefined) return;
    seeking = true;
    try { tl.seek(next, false); } finally { seeking = false; }
  }
  return { tl, layer, skip };
}
