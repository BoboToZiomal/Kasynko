/* Drezdenko kontra Chybice – WIELKIE WYGRANE (i krótka zwykła wygrana) w scenie 3D.
   Tylko POKAZUJE wynik z serwera: kwota (ev.payout), stawka (ev.bet) i próg (ev.tier z sekwencera – liczony z tej
   samej kwoty). Licznik nabija się płynnie od zera i przechodzi przez kolejne progi: Duża (15×) → Mega (40×) →
   Epicka (100×) → Diabelska (500×) → MAX (10 000×); każdy próg ma własny napis, kolor, fanfarę i większą intensywność
   (deszcz monet i żetonów ŻK, fajerwerki, promienie, wstrząs). Mój zawodnik tańczy, drugi łapie się za głowę.
   Tap/spacja (Player.skip): skok do końcowej kwoty (etykieta „stopFinal”), drugi raz – zakończenie („stopOut”).
   Efekty jednorazowe (dźwięk, wybuchy, fajerwerki) nie odpalają się podczas przewijania – tylko stan (napis, kwota). */
import { gsap } from '../../vendor/gsap/gsap.esm.min.js';
import { TIERS, tierSteps, coinsFor } from '../fx/tiers.js';

// napisy, kolory promieni i fajerwerków progów – wspólne dla całej strony (js/fx/tiers.js)
const WORDS = Object.fromEntries(TIERS.map((t) => [t.id, t.word]));
const RAY = Object.fromEntries(TIERS.map((t) => [t.id, t.color]));
const FW = Object.fromEntries(TIERS.map((t) => [t.id, t.fw]));
const SEG = [3.0, 2.4, 2.4, 2.6, 3.0];         // czas nabijania licznika w każdym progu (s)
const fmtX = (v) => `×${(Math.round(v * 100) / 100).toLocaleString('pl-PL', { maximumFractionDigits: 2 })}`;
const pick = (a) => a[Math.floor(Math.random() * a.length)];

/**
 * S – wnętrze sceny: { F, act, fx, reels, hemi, container, reduced, side ('D'|'C' – mój zawodnik), gridCenter(), render }
 * ev – zdarzenie 'result' z sekwencera: { payout, bet, cost, tier, capped, x }
 * o – { sound(name, v), shake(d, amp) → timeline, seeking() → czy Player właśnie przewija, fmt(grosze) → tekst,
 *       turbo – wersja skrócona: krótsze nabijanie progów i postój na końcu, bez dodatkowych fajerwerków po drodze
 *       (do tego Player i tak gra całość 3× szybciej) }
 */
export function bigwinTL(S, ev, o = {}) {
  const { act, fx, reels, hemi, container } = S;
  const reduced = !!S.reduced;
  const sound = o.sound || (() => {}), seeking = o.seeking || (() => false);
  const fmt = o.fmt || ((v) => (v / 100).toFixed(2));
  const short = !!o.turbo;
  const mine = S.side || 'D', other = mine === 'D' ? 'C' : 'D';
  const gc = S.gridCenter();
  fx.onClink = (v) => { if (!seeking()) sound('clink', v); };
  const small = ev.tier === 'small';
  const steps = small ? [{ id: 'small', min: 0 }] : tierSteps(ev.tier);
  const k = steps.length - 1;

  // ── warstwa DOM: napis progu, kwota na złotej tabliczce, mnożnik, błysk, podpowiedź ──
  const layer = document.createElement('div');
  layer.className = `nv-big ${small ? 'small' : `t-${steps[0].id}`}`;
  layer.setAttribute('aria-live', 'polite');
  layer.innerHTML = `<div class="nv-bw"><div class="nv-bw-title"></div>
      <div class="nv-bw-plate"><span class="nv-bw-amt">0</span><small>ŻK</small></div><div class="nv-bw-x"></div></div>
    <div class="nv-bw-flash"></div>${small ? '' : '<div class="nv-bw-hint">Dotknij lub spacja – pomiń</div>'}`;
  const q = (c) => layer.querySelector(c);
  const box = q('.nv-bw'), title = q('.nv-bw-title'), plate = q('.nv-bw-plate'), amt = q('.nv-bw-amt'), xEl = q('.nv-bw-x'), flash = q('.nv-bw-flash'), hint = q('.nv-bw-hint');
  box.style.left = `${gc.x}px`; box.style.top = `${gc.y}px`;
  gsap.set(box, { xPercent: -50, yPercent: -50 });
  const setTier = (j) => {
    const id = steps[j].id;
    if (!small) layer.className = `nv-big t-${id}`;
    title.innerHTML = small ? '<b>WYGRANA</b>' : `<b>${WORDS[id]}</b><span>WYGRANA</span>`;
    if (!small) fx.rayColor(RAY[id]);
  };
  setTier(0);
  const counter = { v: 0 };
  const setAmt = () => { const v = Math.floor(counter.v); amt.textContent = fmt(v); xEl.textContent = `${fmtX(v / ev.bet)} stawki`; };
  setAmt();
  let lastTick = 0;
  const tickSnd = () => { if (seeking()) return; const n = performance.now(); if (n - lastTick > 90) { lastTick = n; sound('tick', 0.6); } };
  const flashOnce = (a) => gsap.fromTo(flash, { opacity: a }, { opacity: 0, duration: 0.55, ease: 'power2.out' });
  const fwork = (j, n = 80) => {
    const id = steps[j].id, w = gc.W, h = gc.H;
    fx.firework(w * (0.12 + Math.random() * 0.76), h * (0.1 + Math.random() * 0.38), pick(FW[id] || FW.duza), n);
  };

  const tl = gsap.timeline();
  if (small) return smallTL();

  // ── wejście: plansza przygasa, promienie, tytuł ──
  tl.call(() => {
    container.appendChild(layer); container.classList.add('big-on');
    fx.reset(); fx.center(gc.cx, gc.cy);
    act(mine, 'dance', { fade: 0.3 }); act(other, 'despair', { fade: 0.35 });
  }, null, 0);
  tl.to(reels ? reels.view : {}, { fade: 0.15, duration: 0.4, ease: 'power1.out' }, 0);
  tl.to(hemi, { intensity: 0.75, duration: 0.5 }, 0);
  tl.to(fx.state, { dim: 0.62, duration: 0.45 }, 0);
  tl.fromTo(title, { scale: reduced ? 1 : 2.3, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(2)' }, 0.05);
  tl.fromTo(plate, { y: 26, opacity: 0 }, { y: 0, opacity: 1, duration: 0.35, ease: 'power2.out' }, 0.25);
  tl.fromTo(xEl, { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.4);
  if (hint) tl.fromTo(hint, { opacity: 0 }, { opacity: 0.75, duration: 0.4 }, 1.2);

  // ── progi: licznik od zera, przy każdym progu nowy napis + wybuch efektów ──
  const th = steps.map((s) => Math.min(ev.payout, Math.round(ev.bet * s.min)));
  const target = steps.map((s, j) => (j < k ? th[j + 1] : ev.payout));
  const max = ev.tier === 'max';
  const D = steps.map((s, j) => (target[j] > (j ? th[j] : 0) ? SEG[j] : 0.8) * (short ? 0.5 : 1));
  const hold = short ? (max ? 2.2 : 1.1 + 0.1 * k) : max ? 4.4 : 1.8 + 0.25 * k;
  // budżet monet ze wspólnego coinsFor(): 40% w wybuchach przy progach, 60% w deszczu na cały pokaz (wagi j + 1)
  const coins = coinsFor(ev.payout, ev.bet, ev.cost ?? ev.bet), burstB = coins * 0.4, rainB = coins - burstB;
  const wSum = steps.reduce((a, s, j) => a + j + 1, 0) + k + 2;
  const wTime = D.reduce((a, d, j) => a + (j + 1) * (d + 0.1), 0) + (k + 2) * hold;
  const burstN = (w) => Math.round(burstB * w / wSum), rateOf = (w) => rainB * w / wTime;
  let t = 0.3;
  steps.forEach((st, j) => {
    if (j > 0) {
      tl.call(() => setTier(j), null, t);
      tl.fromTo(title, { scale: reduced ? 1 : 2.1, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.45, ease: 'back.out(2.2)', immediateRender: false }, t);
      tl.fromTo(plate, { scale: 1.22 }, { scale: 1, duration: 0.45, ease: 'back.out(3)', immediateRender: false }, t);
      if (!reduced && o.shake) tl.add(o.shake(0.3 + 0.07 * j, 4 + 3 * j), t);
    }
    tl.call(() => {
      if (seeking()) return;
      sound('bigTier', j);
      flashOnce(0.35 + 0.12 * j);
      fx.burst(burstN(j + 1), gc.cx, gc.H, { power: 0.9 + 0.05 * j });
      for (let n = 0; n < Math.max(1, j + (j > 2 ? 1 : 0)); n++) fwork(j, 70 + 15 * j);
    }, null, t + 0.02);
    tl.to(fx.state, { rate: rateOf(j + 1), rays: 0.42 + 0.12 * j, duration: 0.4 }, t);
    const d = D[j];
    tl.to(counter, { v: target[j], duration: d, ease: j === k ? 'power2.out' : 'none', onUpdate: () => { setAmt(); tickSnd(); } }, t + 0.05);
    if (j >= 1 && !short) for (let s = 0.9; s < d - 0.2; s += Math.max(0.5, 1.4 - 0.22 * j)) tl.call(() => { if (!seeking()) fwork(j); }, null, t + s);
    t += d + 0.1;
  });

  // ── końcowa kwota (tu ląduje pominięcie) ──
  tl.addLabel('stopFinal', t);
  tl.call(() => { setTier(k); counter.v = ev.payout; setAmt(); layer.classList.add('done'); }, null, t);
  tl.call(() => {
    sound('bigEnd', k);
    flashOnce(0.6);
    fx.burst(burstN(k + 2), gc.cx, gc.H, { power: 1.05, spread: 0.7 });
    fx.state.rate = rateOf(k + 2);
    for (let n = 0; n <= Math.min(k + 1, 4); n++) fwork(k, 90);
    if (hint) gsap.to(hint, { opacity: 0, duration: 0.25 });
  }, null, t + 0.02);
  tl.fromTo(plate, { scale: 1.3 }, { scale: 1, duration: 0.6, ease: 'elastic.out(1, 0.45)', immediateRender: false }, t + 0.02);
  if (max) for (let s = 0.4; s < hold - 0.4; s += 0.32) tl.call(() => { if (!seeking()) fwork(k, 100); }, null, t + s);
  t += hold;

  // ── wyjście: monety spadają przez „otwartą” podłogę, scena wraca ──
  tl.addLabel('stopOut', t);
  tl.to(layer, { opacity: 0, duration: 0.35, ease: 'power1.in' }, t);
  tl.call(() => { fx.drain(); act(mine, 'idle', { fade: 0.5 }); act(other, 'idle', { fade: 0.5 }); container.classList.remove('big-on'); }, null, t);
  tl.to(fx.state, { dim: 0, rays: 0, rate: 0, duration: 0.6 }, t);
  tl.to(reels ? reels.view : {}, { fade: 1, duration: 0.45 }, t + 0.1);
  tl.to(hemi, { intensity: 1.15, duration: 0.6 }, t);
  tl.call(() => { layer.remove(); S.render(); }, null, t + 0.65);
  return tl;

  /** Zwykła wygrana (> koszt spinu, < 15× stawki): krótka tabliczka z kwotą, kilka monet, radość mojego zawodnika. */
  function smallTL() {
    tl.call(() => {
      container.appendChild(layer); fx.reset();
      if (seeking()) return;
      act(mine, 'cheer'); sound('win');
      fx.burst(coinsFor(ev.payout, ev.bet, ev.cost ?? ev.bet), gc.cx, gc.H, { power: 0.75, spread: 0.45 });
    }, null, 0);
    tl.fromTo(box, { scale: reduced ? 1 : 0.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.3, ease: 'back.out(2)' }, 0);
    tl.to(counter, { v: ev.payout, duration: 0.9, ease: 'power1.out', onUpdate: () => { setAmt(); tickSnd(); } }, 0.1);
    tl.addLabel('stopFinal', 1.05);
    tl.call(() => { counter.v = ev.payout; setAmt(); }, null, 1.05);
    tl.call(() => fx.drain(), null, 1.9);
    tl.addLabel('stopOut', 2.1);
    tl.to(box, { opacity: 0, y: -10, duration: 0.3 }, 2.1);
    tl.call(() => layer.remove(), null, 2.42);
    return tl;
  }
}
