/* Diabełskie Kasyno – wspólna oprawa automatów 6×5 z kaskadami: „Piekielna Kuźnia” i „Łódzka Ustawka”.
   Czysta prezentacja: siatki, kaskady, mnożniki i wypłaty przychodzą z serwera; tu tylko je pokazujemy.
   - pękające skupiska: iskry z każdego pola (więcej przy większej wygranej kaskady),
   - licznik „Razem” nabija kwotę zamiast skakać,
   - Kuźnia: żar unoszący się z pola, które się rozgrzało; młot uderza ze wstrząsem, złote monety lecą do licznika,
   - Ustawka: każdy cios BUM – iskry i wstrząs planszy rosnące z mnożnikiem (od ×25 wybuch na nakładce),
   - pieczęcie / symbole bonusu: błysk iskier na każdym; start bonusu – fajerwerki, dodatkowe spiny – konfetti,
   - podsumowanie bonusu nabija kwotę.
   Ustawienia: FX.level() (pełne / lekkie / wyłączone) i FX.fast('dk.<gra>.fast'). Przy „wyłączone” – nic. */
import { gsap } from '../../../vendor/gsap/gsap.esm.min.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';
const full = () => level() === 'full';
const off = () => level() === 'off';
const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
const THEME = {
  forge: { spark: '#ff8a2a', hot: '#ff5a1a', gold: '#ffd23d' },
  zule: { spark: '#ffd23d', hot: '#ff3a4a', gold: '#ffd23d' },
};

/** { game: 'forge' | 'zule', board (plansza do wstrząsu), win (pasek wygranej) }. */
export function createCascade({ game, board, win }) {
  LOADER()?.load?.()?.then((m) => m?.warm?.()).catch(() => {});
  const C = THEME[game] || THEME.forge;
  const k = () => (LOADER()?.fast(`dk.${game}.fast`) ? 0.45 : 1);
  const flying = new Set();
  let shown = 0;                                           // kwota w liczniku „Razem” (grosze)

  /** Skupiska pękają: els – pola do usunięcia, x – wygrana tej kaskady (× stawka). */
  function burst(els, x = 0) {
    if (off() || !els.length) return;
    const per = Math.max(8, Math.min(22, Math.round(8 + 8 * Math.log10(1 + x * 10))));
    els.slice(0, 30).forEach((el) => { const [cx, cy] = center(el); LOADER()?.sparks?.(cx, cy, { n: full() ? per : Math.ceil(per / 2), color: C.spark, power: 1.35 }); });
  }

  /** Licznik w pasku wygranej (element <b> z kwotą) nabija od poprzedniej kwoty do nowej. */
  function total(el, cents, suffix = ' ŻK') {
    if (!el) return;
    const from = shown; shown = cents;
    if (off() || from >= cents) return;
    const fmt = (v) => (typeof App !== 'undefined' ? App.fmt(v) : (v / 100).toFixed(2)) + suffix;
    el.textContent = fmt(from);
    LOADER()?.load?.()?.then((m) => { if (el.isConnected) m?.counter?.(el, from, cents, { duration: 0.45 * k(), fmt }); }).catch(() => { el.textContent = fmt(cents); });
  }
  const resetTotal = () => { shown = 0; };

  /** Kuźnia: pole się rozgrzało (v – nowy mnożnik pola). */
  function heat(el, v) {
    if (!full() || !el) return;
    const [cx, cy] = center(el);
    LOADER()?.sparks?.(cx, cy, { n: Math.min(14, 4 + Math.round(Math.log2(Math.max(1, v)) * 2)), color: v >= 8 ? C.hot : C.spark, up: true });
  }

  /** Kuźnia: młot uderza (hams – pola z młotem). */
  function strike(hams) {
    if (off() || !hams.length) return;
    hams.forEach((el) => { const [cx, cy] = center(el); LOADER()?.sparks?.(cx, cy, { n: full() ? 30 : 10, color: C.gold }); });
    if (full()) LOADER()?.shake?.(0.5, { el: board, duration: 0.25 });
  }

  /** Złote monety lecą z pól (els) do licznika wygranej. Zwraca Promise (koniec lotu). */
  function coins(els, to = win) {
    if (off() || !els.length || !to) return Promise.resolve();
    const [tx, ty] = center(to);
    const s = k(), list = [];
    els.slice(0, 20).forEach((el, i) => {
      const [x, y] = center(el);
      const n = full() ? 3 : 1;
      for (let j = 0; j < n; j++) {
        const c = document.createElement('div');
        c.className = 'fx-flycoin';
        document.body.append(c);
        flying.add(c);
        const lift = -24 - Math.random() * 30;
        const tl = gsap.timeline({ delay: (i * 0.09 + j * 0.05) * s, onComplete: () => { c.remove(); flying.delete(c); } });
        gsap.set(c, { x: x - 15, y: y - 15, scale: 0.6, rotation: Math.random() * 90 });
        tl.to(c, { scale: 1.15, duration: 0.15 * s, ease: 'back.out(2)' })
          .to(c, { x: tx - 15 + (Math.random() - 0.5) * 40, duration: 0.6 * s, ease: 'power1.in' }, 0.1 * s)
          .to(c, { keyframes: [{ y: y + lift - 15, duration: 0.2 * s, ease: 'power1.out' }, { y: ty - 15, duration: 0.4 * s, ease: 'power2.in' }] }, 0.1 * s)
          .to(c, { scale: 0.4, opacity: 0, duration: 0.12 * s }, '>-0.08');
        list.push(tl);
      }
    });
    return new Promise((res) => {
      const last = list.reduce((a, t) => Math.max(a, t.delay() + t.duration()), 0);
      setTimeout(() => { if (to.isConnected && full()) { const [cx, cy] = center(to); LOADER()?.sparks?.(cx, cy, { n: 16, color: C.gold }); } res(); }, last * 1000);
    });
  }

  /** Ustawka: cios BUM na polu el z mnożnikiem v. */
  function punch(el, v) {
    if (off() || !el) return;
    const [cx, cy] = center(el);
    const f = Math.min(1, Math.log10(Math.max(2, v)) / 2);        // ×2 → 0,15 … ×100 → 1
    if (full() && v >= 25) LOADER()?.explosion?.(cx, cy, { size: 0.5 + 0.4 * f, sound: false });
    else LOADER()?.sparks?.(cx, cy, { n: Math.round((full() ? 26 : 10) + 40 * f), color: v >= 25 ? C.hot : C.gold, power: 1.3 + 0.5 * f });
    if (full()) LOADER()?.shake?.(0.25 + 0.6 * f, { el: board, duration: 0.2 + 0.15 * f });
  }

  /** Symbole bonusu (pieczęcie / USTAWKA) – błysk na każdym. */
  function scatter(els) {
    if (off()) return;
    els.forEach((el, i) => setTimeout(() => { if (el.isConnected) { const [cx, cy] = center(el); LOADER()?.sparks?.(cx, cy, { n: full() ? 22 : 8, color: C.gold }); } }, i * 120 * k()));
  }

  /** Start bonusu: fajerwerki nad planszą (pełne). */
  function intro() {
    if (!full()) return;
    LOADER()?.load?.()?.then((m) => m?.fireworks?.({ bursts: 3, el: board, n: 70 })).catch(() => {});
  }
  /** Dodatkowe darmowe spiny. */
  function retrig() {
    if (off()) return;
    const [cx, cy] = center(board);
    if (full()) LOADER()?.confetti?.({ x: cx, y: cy - 40, n: 70 });
    else LOADER()?.sparks?.(cx, cy, { n: 20, color: C.gold });
  }

  function reset() {
    flying.forEach((c) => { gsap.killTweensOf(c); c.remove(); });
    flying.clear();
    shown = 0;
  }
  return { burst, total, resetTotal, heat, strike, coins, punch, scatter, intro, retrig, reset };
}
