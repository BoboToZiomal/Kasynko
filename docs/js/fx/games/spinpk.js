/* Diabełskie Kasyno – oprawa „Poker Spin” (DOM + GSAP + wspólny silnik efektów).
   Czysta prezentacja: mnożnik puli, rozdania i miejsca liczy serwer; tu tylko je pokazujemy:
   - lądowanie mnożnika puli: im wyższy mnożnik, tym mocniej (poświata, iskry, od ×100 wybuch i pieczęć „MEGA PULA”,
     ×1000 – „DIABELSKA PULA”); to nie jest wygrana, więc bez monet – monety lecą dopiero przy wygranym turnieju,
   - zwycięzca turnieju: złota korona spada na awatar, pierścień światła i iskry (jeden raz),
   - odpadnięcie gracza: czerwony żar i krótki „zgaszony” awatar.
   Ustawienia: FX.level() („lekkie” – bez wybuchów, błysków i wstrząsów), FX.turbo() skraca efekty. */
import { gsap } from '../../../vendor/gsap/gsap.esm.min.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';
const turbo = () => !!LOADER()?.turbo?.();
const center = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r }; };

const CROWN = `<svg viewBox="0 0 40 28" aria-hidden="true"><defs><linearGradient id="spkG" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#fff2a8"/><stop offset=".45" stop-color="#ffd54a"/><stop offset="1" stop-color="#b87a00"/></linearGradient></defs>
  <path d="M3 25L5 8l8 7 7-12 7 12 8-7 2 17z" fill="url(#spkG)" stroke="#6a4300" stroke-width="1.5" stroke-linejoin="round"/>
  <rect x="4" y="22" width="32" height="4.5" rx="1.5" fill="#d9a520" stroke="#6a4300" stroke-width="1.2"/>
  <circle cx="20" cy="15" r="2.6" fill="#e3264f"/><circle cx="11" cy="18" r="1.7" fill="#1475e1"/><circle cx="29" cy="18" r="1.7" fill="#13a05a"/>
  <circle cx="5" cy="8" r="1.8" fill="#fff2a8"/><circle cx="20" cy="3" r="1.8" fill="#fff2a8"/><circle cx="35" cy="8" r="1.8" fill="#fff2a8"/></svg>`;

/** Próg mnożnika puli → nazwa i siła reakcji. */
export function reelTier(m) {
  if (m >= 1000) return { key: 'devil', label: 'DIABELSKA PULA', power: 4 };
  if (m >= 100) return { key: 'mega', label: 'MEGA PULA', power: 3 };
  if (m >= 25) return { key: 'big', label: 'WIELKA PULA', power: 2 };
  if (m >= 10) return { key: 'hot', label: 'GORĄCA PULA', power: 1 };
  return { key: 'base', label: '', power: 0 };
}

/**
 * stage – scena gry (#sp-stage), table – stół (#sp-table, position: relative).
 * Zwraca { reel(reelEl, mult), champion(avaEl, { me }), eliminated(avaEl), reset(), dispose(), stats() }.
 */
export function createSpinFx({ stage, table }) {
  let alive = true, crownEl = null, crownFor = null, stampEl = null;
  const st = { reels: 0, stamps: 0, crowns: 0, outs: 0, sparks: 0, booms: 0, lastTier: '' };
  const tweens = [];
  const keep = (t) => { tweens.push(t); return t; };

  /** Mnożnik puli wylądował na pasku. */
  function reel(reelEl, mult) {
    if (!alive || !reelEl) return null;
    const F = LOADER(), full = level() === 'full', k = turbo() ? 0.6 : 1;
    const T = reelTier(mult);
    st.reels++; st.lastTier = T.key;
    const hit = reelEl.querySelector('.sp-cell.hit');
    if (hit) keep(gsap.fromTo(hit, { scale: 1 }, { scale: 1.18, duration: 0.18 * k, yoyo: true, repeat: 1, ease: 'power2.out' }));
    const { x, y } = center(reelEl);
    if (mult >= 5 && F) { F.sparks?.(x, y, { n: 14 + T.power * 14, color: T.power >= 3 ? '#ffd54a' : '#ff8a3d', up: true, power: 0.8 + T.power * 0.25 }); st.sparks++; }
    if (T.power >= 1 && full && F) F.shake?.(0.2 + T.power * 0.12, { el: stage, duration: 0.35 });
    if (T.power >= 3 && full && F) { F.explosion?.(x, y - 40, { size: T.power >= 4 ? 0.9 : 0.6, sound: false }); F.flash?.(T.power >= 4 ? '#ff3b2f' : '#ffd54a', 0.22); st.booms++; }
    if (T.label) {
      stampEl?.remove();
      stampEl = document.createElement('div');
      stampEl.className = `spk-stamp t-${T.key}`;
      stampEl.innerHTML = `<b>${T.label}</b><span>×${mult}</span>`;
      reelEl.parentElement.appendChild(stampEl);
      st.stamps++;
      const s = stampEl;
      keep(gsap.timeline()
        .fromTo(s, { autoAlpha: 0, scale: 1.8, rotation: -8 }, { autoAlpha: 1, scale: 1, rotation: -4, duration: 0.45 * k, ease: 'back.out(2.4)' })
        .to(s, { autoAlpha: 0, y: -10, duration: 0.5, delay: 2.2 * k, ease: 'power2.in', onComplete: () => s.remove() }));
    }
    return T;
  }

  function placeCrown() {
    if (!crownEl || !crownFor?.isConnected) return;
    const a = crownFor.getBoundingClientRect(), t = table.getBoundingClientRect();
    crownEl.style.left = `${a.left - t.left + a.width / 2}px`;
    crownEl.style.top = `${a.top - t.top}px`;
    crownEl.style.setProperty('--w', `${Math.max(26, a.width * 0.9)}px`);
  }
  const ro = new ResizeObserver(placeCrown);
  ro.observe(table);

  /** Zwycięzca turnieju: korona na awatar. */
  function champion(avaEl, { me = false } = {}) {
    if (!alive || !avaEl) return;
    const F = LOADER(), full = level() === 'full', k = turbo() ? 0.6 : 1;
    crownEl?.remove();
    crownEl = document.createElement('div');
    crownEl.className = `spk-crown${me ? ' me' : ''}`;
    crownEl.innerHTML = `${CROWN}<i class="spk-ring"></i>`;
    table.appendChild(crownEl);
    crownFor = avaEl;
    placeCrown();
    st.crowns++;
    const svg = crownEl.querySelector('svg'), ring = crownEl.querySelector('.spk-ring');
    keep(gsap.timeline()
      .fromTo(svg, { y: -60, autoAlpha: 0, rotation: -30 }, { y: 0, autoAlpha: 1, rotation: -8, duration: 0.7 * k, ease: 'bounce.out' })
      .fromTo(ring, { scale: 0.4, autoAlpha: 0.9 }, { scale: 2.2, autoAlpha: 0, duration: 0.8 * k, ease: 'power2.out' }, '-=0.25')
      .call(() => {
        if (!alive || !F) return;
        const { x, y } = center(avaEl);
        F.sparks?.(x, y - 10, { n: full ? 40 : 18, color: '#ffd54a', up: true, power: 1.1 });
        st.sparks++;
      }, null, '<'));
  }

  /** Odpadnięcie gracza z turnieju. */
  function eliminated(avaEl) {
    if (!alive || !avaEl) return;
    const F = LOADER();
    st.outs++;
    const { x, y } = center(avaEl);
    if (F) { F.sparks?.(x, y, { n: level() === 'full' ? 22 : 10, color: '#ff3b2f', up: true, power: 0.6 }); st.sparks++; }
    keep(gsap.fromTo(avaEl, { filter: 'brightness(2.2) saturate(1.4)' }, { filter: 'brightness(1) saturate(1)', duration: 0.9, ease: 'power2.out', clearProps: 'filter' }));
  }

  function reset() {
    crownEl?.remove(); crownEl = null; crownFor = null;
    stampEl?.remove(); stampEl = null;
  }

  return {
    reel, champion, eliminated, reset, placeCrown,
    dispose() { alive = false; ro.disconnect(); tweens.forEach((t) => t.kill()); reset(); },
    stats: () => ({ ...st, crown: !!crownEl?.isConnected, stamp: !!stampEl?.isConnected }),
  };
}
