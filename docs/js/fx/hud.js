/* Diabełskie Kasyno – efekty interfejsu (wspólne dla całej strony): żetony ŻK lecące do salda, „+kwota” przy saldzie,
   ekran awansu VIP. Lekki moduł: tylko GSAP i DOM (bez three.js), ładowany leniwie przez FX.toBalance / FX.vipUp.
   Czysta prezentacja – saldo i tak ustawia serwer (setUser), tu tylko pokazujemy, skąd przyszły żetony. */
import { gsap } from '../../vendor/gsap/gsap.esm.min.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';
const turbo = () => !!LOADER()?.turbo();
const snd = (name, ...a) => { try { if (typeof Sound !== 'undefined') Sound.play(name, ...a); } catch { /* dźwięk nie jest krytyczny */ } };
const money = (v) => (typeof App !== 'undefined' && App.fmt ? App.fmt(v) : (v / 100).toFixed(2));
const coinSvg = () => (typeof App !== 'undefined' && App.coin ? App.coin() : '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Siła efektu z mnożnika: 0 przy wypłacie ≤ stawki, 1 od ~500× (skala logarytmiczna – jak w tiers.intensity). */
const strength = (payout, bet) => (!(payout > bet) || !(bet > 0) ? 0 : Math.max(0.03, Math.min(1, Math.log(payout / bet) / Math.log(500))));

// ── pula żetonów (bez tworzenia elementów przy każdej wygranej) ──
const POOL = [];
const MAX_COINS = 18;
function takeCoin() {
  let c = POOL.find((e) => !e.__busy);
  if (!c) {
    if (POOL.length >= MAX_COINS) return null;
    c = document.createElement('i');
    c.className = 'fx-fly';
    c.innerHTML = coinSvg();
    POOL.push(c);
  }
  c.__busy = true;
  if (!c.isConnected) document.body.appendChild(c);
  return c;
}
const freeCoin = (c) => { c.__busy = false; gsap.set(c, { autoAlpha: 0 }); };

/** Cel lotu: ikona żetonu przy saldzie w górnym pasku (tylko gdy jest widoczna). */
function target() {
  const bal = document.querySelector('.wallet .bal');
  if (!bal) return null;
  const ic = bal.querySelector('svg') || bal;
  const r = ic.getBoundingClientRect();
  if (!r.width || r.bottom < 0 || r.top > innerHeight) return null;
  return { bal, x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
/** Punkt startu: element (środek widocznej części) albo {x, y}. */
function origin(from) {
  if (from && typeof from.x === 'number') return { x: from.x, y: from.y, w: 60 };
  const r = from?.getBoundingClientRect?.();
  if (!r || !r.width) return { x: innerWidth / 2, y: innerHeight / 2, w: 120 };
  const top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom);
  return { x: r.left + r.width / 2, y: bottom > top ? (top + bottom) / 2 : innerHeight / 2, w: Math.min(220, r.width * 0.4) };
}

let plusEl = null, bump = null;
/** „+kwota” pod saldem – jedna etykieta, kolejne wygrane ją podmieniają. */
function plus(bal, amount) {
  if (!plusEl) { plusEl = document.createElement('div'); plusEl.className = 'fx-plus'; document.body.appendChild(plusEl); }
  const r = bal.getBoundingClientRect();
  plusEl.textContent = '+' + money(amount);
  gsap.killTweensOf(plusEl);
  gsap.set(plusEl, { left: r.left + r.width / 2, top: r.bottom + 2, xPercent: -50, y: 0, autoAlpha: 0 });
  gsap.timeline()
    .to(plusEl, { autoAlpha: 1, y: 4, duration: 0.18, ease: 'power2.out' })
    .to(plusEl, { autoAlpha: 0, y: 14, duration: 0.5, ease: 'power1.in' }, turbo() ? 0.5 : 1.1);
}
/** Krótkie „przyjęcie” żetonu przez saldo (jednorazowe, bez pętli). */
function hit(bal, k) {
  if (level() !== 'full') return;
  bump?.kill();
  bump = gsap.fromTo(bal, { scale: 1 + 0.05 + 0.06 * k }, { scale: 1, duration: 0.35, ease: 'back.out(3)', clearProps: 'transform' });
}

/**
 * Żetony ŻK lecą z miejsca wygranej do salda w nagłówku. { from: element | {x, y}, payout, bet } – liczba żetonów
 * rośnie z mnożnikiem; albo { from, amount, n } (bonus, rakeback, nagroda za osiągnięcie). Nic przy wypłacie ≤ stawki.
 * Zwraca Promise – po dolocie ostatniego żetonu.
 */
export function toBalance({ from = null, payout = 0, bet = 0, amount = null, n = null } = {}) {
  const lv = level();
  if (lv === 'off') return Promise.resolve(false);
  const gift = amount != null;                       // bonus / nagroda: zawsze „na plus”
  const value = gift ? Number(amount) : Number(payout);
  const k = gift ? 0.35 : strength(payout, bet);
  if (!(value > 0) || (!gift && k <= 0)) return Promise.resolve(false);
  const T = target();
  if (!T) return Promise.resolve(false);
  const O = origin(from);
  let count = n ?? Math.round(4 + 12 * k);
  if (lv === 'lite') count = Math.min(3, count);
  const fast = turbo() ? 0.45 : 1;
  const dur = (lv === 'lite' ? 0.55 : 0.8) * fast, gap = 0.06 * fast;
  return new Promise((res) => {
    let left = 0, first = true;
    for (let i = 0; i < count; i++) {
      const c = takeCoin();
      if (!c) break;
      left++;
      const x0 = O.x + (Math.random() - 0.5) * O.w, y0 = O.y + (Math.random() - 0.5) * 30;
      // łuk: punkt kontrolny nad prostą start–cel, lekko rozrzucony
      const cx = (x0 + T.x) / 2 + (Math.random() - 0.5) * 180, cy = Math.min(y0, T.y) - 60 - Math.random() * 90;
      const p = { t: 0 };
      const s0 = 0.9 + Math.random() * 0.35;
      gsap.set(c, { autoAlpha: 0, x: x0, y: y0, scale: s0 });
      c.__tw = gsap.to(p, {
        t: 1, duration: dur + Math.random() * 0.15 * fast, delay: i * gap, ease: 'power1.in',
        onStart: () => gsap.set(c, { autoAlpha: 1 }),
        onUpdate: () => {
          const t = p.t, u = 1 - t;
          const x = u * u * x0 + 2 * u * t * cx + t * t * T.x, y = u * u * y0 + 2 * u * t * cy + t * t * T.y;
          // obrót żetonu w locie (spłaszczenie w osi X) – bez obrotu w trybie lekkim
          const flip = lv === 'full' ? 0.35 + 0.65 * Math.abs(Math.cos(t * Math.PI * 3 + i)) : 1;
          gsap.set(c, { x, y, scaleX: (s0 - 0.45 * t) * flip, scaleY: s0 - 0.45 * t });
        },
        onComplete: () => {
          freeCoin(c);
          snd('clink', 0.6 + 0.4 * k);
          hit(T.bal, k);
          if (first) { first = false; plus(T.bal, value); }
          if (--left === 0) res(true);
        },
      });
    }
    if (!left) res(false);
  });
}

// ── awans VIP ──
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
/** Medalion z rogami (oryginalny znak poziomu VIP). */
const medal = (i) => `<svg viewBox="0 0 120 120" aria-hidden="true">
  <defs><linearGradient id="fxvg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2b0"/><stop offset=".45" stop-color="#f6c544"/><stop offset="1" stop-color="#9a5d07"/></linearGradient>
  <radialGradient id="fxvr" cx=".5" cy=".38" r=".7"><stop offset="0" stop-color="#ff4d6d"/><stop offset=".6" stop-color="#a50f2d"/><stop offset="1" stop-color="#4a0614"/></radialGradient></defs>
  <path d="M30 40 C18 26 16 12 22 2 C26 16 34 24 44 30 Z" fill="url(#fxvg)"/><path d="M90 40 C102 26 104 12 98 2 C94 16 86 24 76 30 Z" fill="url(#fxvg)"/>
  <circle cx="60" cy="66" r="44" fill="url(#fxvg)"/><circle cx="60" cy="66" r="36" fill="url(#fxvr)"/>
  <circle cx="60" cy="66" r="36" fill="none" stroke="#2a0710" stroke-width="2"/>
  <text x="60" y="78" text-anchor="middle" font-size="34" font-weight="800" fill="#fff2b0" font-family="Georgia, serif">${ROMAN[i] || i + 1}</text></svg>`;

let vipEl = null;
/** Czeka, aż skończy się ekran wielkiej wygranej (awans nie przykrywa wyniku gry). */
const afterBigWin = () => new Promise((res) => {
  const ok = () => !document.body.classList.contains('fx-bw-on');
  if (ok()) return res();
  const t = setInterval(() => { if (ok()) { clearInterval(t); res(); } }, 250);
});

/**
 * Ekran „Awans VIP”: { level, index, bonusMult, next, nextBonusMult }. Jednorazowa animacja (bez pętli), zamyka się
 * sam po kilku sekundach albo kliknięciem. W trybie pełnym dodatkowo konfetti z silnika efektów.
 */
export async function vipUp(v = {}) {
  const lv = level();
  if (lv === 'off' || !v.level) return false;
  await afterBigWin();
  vipEl?.remove();
  const el = (vipEl = document.createElement('div'));
  el.className = 'fx-vip' + (lv === 'lite' ? ' lite' : '');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Awans VIP');
  const x = (m) => String(m ?? 1).replace('.', ',');
  el.innerHTML = `<div class="fx-vip-dim"></div>
    <div class="fx-vip-card">
      <div class="fx-vip-rays"></div>
      <div class="fx-vip-k">Awans VIP</div>
      <div class="fx-vip-medal">${medal(Number(v.index) || 0)}</div>
      <div class="fx-vip-name">${esc(v.level)}</div>
      <div class="fx-vip-sub">Bonusy ×${x(v.bonusMult)}${v.next ? ` · następny: ${esc(v.next)}${v.nextBonusMult ? ' ×' + x(v.nextBonusMult) : ''}` : ' · najwyższy poziom'}</div>
      <button type="button" class="btn btn-green fx-vip-ok">Super!</button>
    </div>`;
  document.body.appendChild(el);
  const q = (s) => el.querySelector(s);
  const f = turbo() ? 0.5 : 1;
  snd('achieve', true);
  const tl = gsap.timeline();
  tl.fromTo(q('.fx-vip-dim'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3 * f })
    .fromTo(q('.fx-vip-card'), { autoAlpha: 0, scale: 0.7, y: 30 }, { autoAlpha: 1, scale: 1, y: 0, duration: 0.5 * f, ease: 'back.out(1.8)' }, 0.05)
    .fromTo(q('.fx-vip-rays'), { autoAlpha: 0, rotation: -35 }, { autoAlpha: 1, rotation: 0, duration: 2.2 * f, ease: 'power2.out' }, 0.1)
    .fromTo(q('.fx-vip-medal'), { scale: 0, rotation: -25 }, { scale: 1, rotation: 0, duration: 0.7 * f, ease: 'back.out(2.2)' }, 0.25 * f)
    .fromTo([q('.fx-vip-k'), q('.fx-vip-name'), q('.fx-vip-sub'), q('.fx-vip-ok')], { autoAlpha: 0, y: 10 },
      { autoAlpha: 1, y: 0, duration: 0.35 * f, stagger: 0.08 * f, ease: 'power2.out' }, 0.45 * f);
  if (lv === 'full') {
    tl.call(() => {
      const r = q('.fx-vip-medal').getBoundingClientRect();
      LOADER()?.confetti({ x: r.left + r.width / 2, y: r.top + r.height / 2, n: 160 });
    }, null, 0.5 * f);
  }
  return new Promise((res) => {
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(auto);
      document.removeEventListener('keydown', onKey);
      gsap.to(el, { autoAlpha: 0, duration: 0.3, onComplete: () => { el.remove(); if (vipEl === el) vipEl = null; res(true); } });
    };
    const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter' || e.code === 'Space') { e.preventDefault(); close(); } };
    const auto = setTimeout(close, turbo() ? 4000 : 7000);
    el.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
  });
}

/** Sprzątanie przy zmianie strony: żetony w locie znikają (awans VIP zostaje – dotyczy konta, nie gry). */
export function clear() {
  POOL.forEach((c) => { c.__tw?.kill(); c.__busy = false; gsap.set(c, { autoAlpha: 0 }); });
}
export { gsap };
