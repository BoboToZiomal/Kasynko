/* Diabełskie Kasyno – oprawa „Diabelskiej Giełdy” i „Giełdy 24/7” (2D: canvas wykresu + SVG + GSAP + wspólny silnik efektów).
   Czysta prezentacja: kursy, krach i wypłaty liczy serwer; tu tylko je pokazujemy:
   - świecąca linia wykresu i poświata wokół bieżącego kursu,
   - byk (hossa) i diabeł-niedźwiedź (bessa) reagujący na trend – jeden ruch na zmianę nastroju, bez zapętlonych animacji,
   - iskry przy dużych ruchach kursu i wynikach plotek,
   - deszcz monet przy sprzedaży z dużym zyskiem (ilość wg zysku),
   - czerwony alarm, wybuch i spadająca linia przy krachu (i przy likwidacji pozycji na spadek).
   Ustawienia: FX.level() („lekkie” – bez wstrząsów, wybuchów i błysków), FX.turbo() skraca efekty. */
import { gsap } from '../../../vendor/gsap/gsap.esm.min.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';
const full = () => level() === 'full';
const turbo = () => !!LOADER()?.turbo?.();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const BULL = `<svg viewBox="0 0 64 64" aria-hidden="true"><defs>
  <linearGradient id="sxbH" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3ddc84"/><stop offset="1" stop-color="#0d5f37"/></linearGradient></defs>
  <g class="st"><circle cx="20" cy="52" r="4"/><circle cx="14" cy="55" r="3"/><circle cx="44" cy="52" r="4"/><circle cx="50" cy="55" r="3"/></g>
  <g class="hd">
  <path d="M17 21 C8 19 3 12 6 3 C9 11 15 13 22 15 Z" fill="#f6e7b8"/><path d="M47 21 C56 19 61 12 58 3 C55 11 49 13 42 15 Z" fill="#f6e7b8"/>
  <ellipse cx="11" cy="27" rx="7" ry="4" fill="#1d8a52" transform="rotate(-18 11 27)"/><ellipse cx="53" cy="27" rx="7" ry="4" fill="#1d8a52" transform="rotate(18 53 27)"/>
  <path d="M17 16 Q32 9 47 16 Q51 33 45 44 Q39 54 32 54 Q25 54 19 44 Q13 33 17 16Z" fill="url(#sxbH)"/>
  <path d="M26 13 L32 21 L38 13" fill="none" stroke="#0d5f37" stroke-width="2" stroke-linecap="round" opacity=".6"/>
  <ellipse cx="32" cy="45" rx="11.5" ry="8" fill="#9be8bd"/><ellipse cx="27.5" cy="45" rx="2.2" ry="3" fill="#0b3b23"/><ellipse cx="36.5" cy="45" rx="2.2" ry="3" fill="#0b3b23"/>
  <path d="M28 51 Q32 58 36 51" fill="none" stroke="#ffd54a" stroke-width="2.4" stroke-linecap="round"/>
  <ellipse cx="24.5" cy="30" rx="4" ry="4.4" fill="#fff"/><ellipse cx="39.5" cy="30" rx="4" ry="4.4" fill="#fff"/>
  <circle class="ey" cx="25.3" cy="30.6" r="2.1" fill="#0b2216"/><circle class="ey" cx="38.7" cy="30.6" r="2.1" fill="#0b2216"/>
  <path d="M19.5 24.5 L28.5 26.5 M44.5 24.5 L35.5 26.5" stroke="#0b3b23" stroke-width="2.4" stroke-linecap="round"/></g></svg>`;

const BEAR = `<svg viewBox="0 0 64 64" aria-hidden="true"><defs>
  <radialGradient id="sxrH" cx=".45" cy=".35" r=".75"><stop offset="0" stop-color="#e2324f"/><stop offset="1" stop-color="#4f0819"/></radialGradient></defs>
  <g class="hd">
  <circle cx="14" cy="17" r="7.5" fill="#7a0f26"/><circle cx="50" cy="17" r="7.5" fill="#7a0f26"/><circle cx="14" cy="17" r="3.6" fill="#ff8a9c" opacity=".5"/><circle cx="50" cy="17" r="3.6" fill="#ff8a9c" opacity=".5"/>
  <path d="M23 15 Q20 6 25 2 Q25 9 29 13Z" fill="#ffcc4d"/><path d="M41 15 Q44 6 39 2 Q39 9 35 13Z" fill="#ffcc4d"/>
  <circle cx="32" cy="34" r="21" fill="url(#sxrH)"/>
  <ellipse cx="32" cy="43" rx="11" ry="8.5" fill="#e9b3a4"/>
  <g class="jaw"><path d="M24.5 45 Q32 55 39.5 45 Z" fill="#2a0410"/><path d="M26.5 45.4 L28.4 49.6 L30.2 45.8 Z M37.5 45.4 L35.6 49.6 L33.8 45.8 Z" fill="#fff"/></g>
  <ellipse cx="32" cy="39.5" rx="4" ry="2.8" fill="#2a0410"/>
  <path d="M20 29 Q24 25.5 28.5 29 Q24 31.5 20 29Z" fill="#ffd23d"/><path d="M44 29 Q40 25.5 35.5 29 Q40 31.5 44 29Z" fill="#ffd23d"/>
  <path class="ey" d="M23.6 27.4 L24.6 30.6 M40.4 27.4 L39.4 30.6" stroke="#2a0410" stroke-width="1.8" stroke-linecap="round"/>
  <path d="M18.5 24 L28 26.5 M45.5 24 L36 26.5" stroke="#2a0410" stroke-width="2.4" stroke-linecap="round"/></g></svg>`;

/** { stage: .crash-stage (wykres), canvas: canvas wykresu, priceEl: duży kurs (do ustawienia zwierzaków) }. */
export function createStock({ stage, canvas, priceEl = null }) {
  if (level() === 'off') return null;
  LOADER()?.load?.()?.then((m) => m?.warm?.()).catch(() => {});
  stage.classList.add('fxx');
  const box = document.createElement('div');
  box.className = 'sx-beasts';
  box.innerHTML = `<div class="sx-beast bull" title="Byk – hossa">${BULL}</div><div class="sx-beast bear" title="Diabeł-niedźwiedź – bessa">${BEAR}</div>`;
  stage.append(box);
  const alarm = document.createElement('div');
  alarm.className = 'sx-alarm';
  stage.append(alarm);
  const bull = box.querySelector('.bull'), bear = box.querySelector('.bear');
  const parts = (el, s) => el.querySelector(s);
  let mood = 0, lastReact = 0, fallen = false, head = null, crashT = 0;
  const T = () => (turbo() ? 0.5 : 1);

  /** Ustawia zwierzaki obok dużego kursu (po zmianie rozmiaru i przy starcie). */
  function place() {
    if (!priceEl) return;
    const head = priceEl.closest('.st-head') || priceEl;
    const sr = stage.getBoundingClientRect(), h = box.offsetHeight, left = sr.width - 16 - box.offsetWidth;
    let top = head.offsetTop + priceEl.offsetTop + priceEl.offsetHeight / 2;
    // poniżej znaczka NA ŻYWO i przycisków zakresu, jeśli stoją w tym samym miejscu (Giełda 24/7 na komputerze)
    for (const el of stage.querySelectorAll('.cr-live, .sx-range')) {
      const r = el.getBoundingClientRect(), l = r.left - sr.left, t = r.top - sr.top, b = r.bottom - sr.top;
      if (!r.width || r.right - sr.left <= left) continue;
      if (l < sr.width && top - h / 2 < b + 4 && top + h / 2 > t - 4) top = b + 6 + h / 2;
    }
    // i poniżej linii z nazwą spółki, jeśli jej tekst sięga pod zwierzaki (telefon)
    const tk = head.querySelector('.st-ticker');
    if (tk) {
      const g = document.createRange(); g.selectNodeContents(tk);
      const r = g.getBoundingClientRect();
      if (r.width && r.right - sr.left > left && top - h / 2 < r.bottom - sr.top + 4) top = r.bottom - sr.top + 6 + h / 2;
    }
    box.style.top = `${Math.round(top)}px`;
  }
  place();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
  ro?.observe(stage);

  /** Nastrój rynku −1…1 (trend): przewagę widać po tym, kto jest „zapalony”. */
  function setMood(m) {
    m = clamp(m, -1, 1);
    const side = m > 0.15 ? 1 : m < -0.15 ? -1 : 0, prev = mood > 0.15 ? 1 : mood < -0.15 ? -1 : 0;
    mood = m;
    if (side === prev && box.dataset.m !== undefined) return;
    box.dataset.m = side > 0 ? 'up' : side < 0 ? 'down' : 'flat';
    place();
  }

  /** Reakcja na mocny ruch: dir > 0 – byk szarżuje i parska, dir < 0 – diabeł-niedźwiedź ryczy. */
  function react(dir, { force = false } = {}) {
    const now = performance.now();
    if (fallen || (!force && now - lastReact < 3500)) return;
    lastReact = now;
    const k = T();
    if (dir > 0) {
      const hd = parts(bull, '.hd'), st = parts(bull, '.st');
      gsap.timeline()
        .to(hd, { y: -7, rotation: -8, duration: 0.16 * k, ease: 'power2.out', transformOrigin: '50% 80%' })
        .to(hd, { y: 0, rotation: 0, duration: 0.42 * k, ease: 'bounce.out' });
      gsap.fromTo(st, { opacity: 0.85, y: 0, scale: 0.6, transformOrigin: '50% 50%' }, { opacity: 0, y: 6, scale: 1.5, duration: 0.8 * k, ease: 'power1.out' });
    } else {
      const hd = parts(bear, '.hd'), jaw = parts(bear, '.jaw');
      gsap.timeline()
        .to(hd, { scale: 1.16, duration: 0.14 * k, ease: 'power2.out', transformOrigin: '50% 60%' })
        .to(hd, { x: -2, duration: 0.05, repeat: 5, yoyo: true, ease: 'none' })
        .to(hd, { scale: 1, x: 0, duration: 0.35 * k, ease: 'power2.inOut' });
      gsap.fromTo(jaw, { scaleY: 1, transformOrigin: '50% 0%' }, { scaleY: 1.7, duration: 0.18 * k, yoyo: true, repeat: 1, ease: 'power2.out' });
    }
  }

  /** Punkt na ekranie z pozycji w canvasie wykresu. */
  const screen = (x, y) => { const r = canvas.getBoundingClientRect(); return [r.left + x, r.top + y]; };

  /** Linia wykresu ze świeceniem – ścieżka musi być już zbudowana w ctx (rysujemy ją kilka razy). */
  function glowStroke(ctx, col, lw) {
    ctx.save();
    ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.shadowColor = col; ctx.shadowBlur = full() ? 14 : 8; ctx.globalAlpha = 0.85; ctx.stroke();
    ctx.restore();
  }
  /** Poświata wokół bieżącego kursu (x, y w canvasie). */
  function headGlow(ctx, x, y, col) {
    head = [x, y];
    const g = ctx.createRadialGradient(x, y, 0, x, y, 26);
    g.addColorStop(0, col + '66'); g.addColorStop(1, col + '00');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 26, 0, Math.PI * 2); ctx.fill();
  }
  /** Zapamiętuje punkt ostatniego kursu bez rysowania poświaty (wykres po krachu). */
  function mark(x, y) { head = [x, y]; }
  /** Iskry przy bieżącym kursie (ruch kursu, wynik plotki, dzwonek otwarcia). */
  function burst(dir, power = 1, at = null) {
    const p = at || head;
    if (!p) return;
    const [x, y] = screen(p[0], p[1]);
    const n = Math.round((full() ? 14 : 6) * power);
    LOADER()?.sparks?.(x, y, { n, color: dir > 0 ? '#5dff9e' : dir < 0 ? '#ff5a78' : '#ffd23d', up: dir >= 0, power: 0.8 + power * 0.3 });
  }

  /** Ułamek animacji spadku linii po krachu (0…1). */
  const crashFall = () => (crashT ? clamp((performance.now() - crashT) / (450 * T()), 0, 1) : 1);

  /** Czerwony alarm (kilka błysków ramki, bez pętli). strong – moje akcje przepadły. */
  function siren(strong) {
    gsap.killTweensOf(alarm);
    const n = full() ? 3 : 1, k = T();
    gsap.timeline()
      .set(alarm, { opacity: 0, display: 'block' })
      .to(alarm, { opacity: strong ? 1 : 0.8, duration: 0.12 * k, ease: 'power2.out', repeat: n * 2 - 1, yoyo: true, repeatDelay: 0.08 * k })
      .to(alarm, { opacity: 0, duration: 0.5 * k })
      .set(alarm, { display: 'none' });
  }

  /** Krach: linia spada, alarm, wybuch w miejscu ostatniego kursu, diabeł-niedźwiedź ryczy, byk pada. */
  function crash({ mine = false } = {}) {
    crashT = performance.now();
    siren(mine);
    // wybuch po przerysowaniu wykresu (skala po krachu jest inna) – w miejscu ostatniego kursu
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!head || !box.isConnected) return;
      const [x, y] = screen(head[0], head[1]);
      if (full()) LOADER()?.explosion?.(x, y, { size: mine ? 0.9 : 0.6, sound: false });
      else LOADER()?.sparks?.(x, y, { n: 14, color: '#ff3b55', power: 1.1 });
    }));
    if (full()) LOADER()?.shake?.(mine ? 0.9 : 0.6, { el: stage, duration: 0.45 });
    if (full() && mine) LOADER()?.flash?.('#ff1a3c', 0.18);
    react(-1, { force: true });
    fallen = true;
    gsap.to(parts(bull, '.hd'), { rotation: -80, x: -6, y: 16, opacity: 0.35, duration: 0.5 * T(), ease: 'bounce.out', transformOrigin: '50% 90%' });
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const boom = stage.querySelector('.sx-boom');
      if (boom) gsap.fromTo(boom, { scale: 2.1, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.4 * T(), ease: 'back.out(2.2)' });
    }));
  }

  /** Nowa runda: byk wstaje. */
  function rise() {
    crashT = 0;
    if (!fallen) return;
    fallen = false;
    gsap.to(parts(bull, '.hd'), { rotation: 0, x: 0, y: 0, opacity: 1, duration: 0.6 * T(), ease: 'back.out(1.8)' });
  }

  /** Start rundy (dzwonek): złote iskry na początku wykresu. */
  function bell(at) {
    burst(0, 1.2, at);
    react(1, { force: true });
  }

  /** Likwidacja mojej pozycji (Giełda 24/7). */
  function liquidated() { siren(true); react(-1, { force: true }); if (full()) LOADER()?.shake?.(0.6, { el: stage, duration: 0.35 }); }

  /** Sprzedaż z zyskiem: mult = wypłata / wkład. Deszcz monet od +25% (im większy zysk, tym gęstszy). */
  function profit(mult) {
    if (!(mult > 1)) return;
    react(1, { force: true });
    if (mult < 1.25) return;
    const k = clamp(Math.log(mult / 1.25) / Math.log(8), 0, 1);
    LOADER()?.coinRain?.({ amount: Math.round((full() ? 26 : 12) + 70 * k), duration: 1.5 + 1.3 * k, chips: 0.35 });
  }

  function dispose() {
    ro?.disconnect();
    gsap.killTweensOf([alarm, ...box.querySelectorAll('*')]);
    box.remove(); alarm.remove();
    stage.classList.remove('fxx');
  }

  /** Dolna krawędź zwierzaków (px od góry sceny) – wykres zaczyna się niżej. */
  const bottom = () => box.offsetTop + box.offsetHeight / 2;

  return { bottom, setMood, react, glowStroke, headGlow, mark, burst, crash, crashFall, rise, bell, liquidated, profit, place, dispose,
    stats: () => ({ mood: box.dataset.m || 'flat', fallen, alarm: getComputedStyle(alarm).display !== 'none' }) };
}
