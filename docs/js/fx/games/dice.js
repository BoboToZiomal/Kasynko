/* Diabełskie Kasyno – oprawa Kości (2D, GSAP). Czysta prezentacja wyniku, który serwer już wylosował i rozliczył:
   kostka sunie po torze ze świetlistym śladem, wyświetlacz liczy razem z nią, lądowanie z falą na torze,
   przy wygranej „+kwota”, efekty ze wspólnego silnika (rosnące z mnożnikiem, od 15× ekran wielkiej wygranej)
   i żetony do salda. Ustawienia: FX.level() (pełne / lekkie / wyłączone) i FX.fast('dk.dice.fast') (szybkie animacje). */
import { gsap } from '../../../vendor/gsap/gsap.esm.min.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';
const fast = () => !!LOADER()?.fast('dk.dice.fast');
const snd = (name, ...a) => { try { if (typeof Sound !== 'undefined') Sound.play(name, ...a); } catch { /* dźwięk nie jest krytyczny */ } };
const money = (v) => (typeof App !== 'undefined' && App.fmt ? App.fmt(v) : (v / 100).toFixed(2));
const num = (v) => v.toFixed(2).replace('.', ',');
const BIG = () => LOADER()?.BIG || 15;

/**
 * els: { stage, rail, marker, val (liczba na kostce), read (wyświetlacz nad torem) }.
 * Zwraca { roll(r, ctx) → Promise (po wylądowaniu – wtedy gra pokazuje saldo i historię), celebrate(r, ctx), reset() }.
 */
export function createDice({ stage, rail, marker, val, read }) {
  LOADER()?.load?.()?.then((m) => m?.warm?.()).catch(() => {});   // nakładka gotowa przed pierwszym efektem
  marker.classList.add('fxd');                       // ruch prowadzi GSAP, nie przejście CSS
  const trail = document.createElement('div');
  trail.className = 'dice-trail';
  const ring = document.createElement('i');
  ring.className = 'dice-ring';
  rail.append(trail, ring);
  const rv = read?.querySelector('.dr-val'), rt = read?.querySelector('.dr-tag');
  const die = marker.querySelector('.die');
  let pos = null;                                    // ostatnia pozycja kostki (0–100)
  let tl = null, tagTl = null, settle = null;   // settle: przerwany rzut (wyjście z gry) i tak kończy Promise
  const plus = document.createElement('div');
  plus.className = 'dice-plus';
  marker.appendChild(plus);

  function paint(v) {
    val.textContent = v.toFixed(2);
    if (rv) rv.textContent = num(v);
  }

  /** Rzut: kostka jedzie od poprzedniej pozycji do wyniku z serwera; Promise po wylądowaniu. */
  function roll(r, { mode, target }) {
    tl?.kill(); tagTl?.kill(); settle?.();
    const lv = level(), f = fast() ? 0.36 : 1;
    const to = Number(r.roll);
    const from = pos ?? (parseFloat(val.textContent) || 50);
    const dist = Math.abs(to - from);
    const dur = (0.75 + 0.5 * Math.min(1, dist / 60)) * f;
    const st = { p: from };
    marker.classList.remove('hidden', 'win', 'lose');
    read?.classList.remove('win', 'lose', 'near', 'show');
    read?.classList.add('rolling');
    if (rt) rt.textContent = '';
    plus.className = 'dice-plus';
    gsap.set(plus, { autoAlpha: 0 });                // „+kwota” z poprzedniej wygranej znika od razu
    gsap.set(marker, { left: from + '%' });
    paint(from);                                     // wyświetlacz od pierwszej klatki = pozycja kostki
    gsap.set(die, { scaleX: 1, scaleY: 1, rotation: 45, y: 0 });
    const lo = Math.min(from, to), hi = Math.max(from, to);
    gsap.set(trail, { left: from + '%', width: '0%', autoAlpha: lv === 'full' ? 1 : 0 });
    trail.classList.toggle('rev', to < from);
    tl = gsap.timeline();
    // wyskok kostki z miejsca, przelot z wytraceniem prędkości, lądowanie z „przysiadem”
    tl.to(die, { y: -10, duration: 0.14 * f, ease: 'power2.out' }, 0)
      .to(st, {
        p: to, duration: dur, ease: 'power3.out',
        onUpdate: () => {
          const p = st.p;
          gsap.set(marker, { left: p + '%' });
          paint(p);
          if (lv === 'full') {
            const a = Math.min(from, p), b = Math.max(from, p);
            gsap.set(trail, { left: a + '%', width: (b - a) + '%' });
          }
        },
      }, 0.04 * f)
      .to(die, { rotation: 45 + (to >= from ? 360 : -360), duration: dur, ease: 'power3.out' }, 0.04 * f)
      .to(die, { y: 0, duration: 0.22 * f, ease: 'bounce.out' }, dur * 0.55)
      .to(die, { scaleX: 1.14, scaleY: 0.86, duration: 0.08 * f, ease: 'power1.out' }, dur + 0.02 * f)
      .to(die, { scaleX: 1, scaleY: 1, duration: 0.3 * f, ease: 'elastic.out(1, 0.45)' });
    if (lv === 'full') tl.to(trail, { autoAlpha: 0, duration: 0.45 * f }, dur);
    // dźwięk przelotu: tyknięcia rzadsze pod koniec (jak hamująca kostka)
    let last = -1;
    tl.eventCallback('onUpdate', () => {
      const k = Math.floor(Math.abs(st.p - from) / 4);
      if (k !== last && st.p !== to) { last = k; snd('tick', 0.35); }
    });
    return new Promise((res) => {
      settle = res;
      tl.call(() => {
        pos = to;
        paint(to);
        const won = !!r.won;
        marker.classList.add(won ? 'win' : 'lose');
        read?.classList.remove('rolling');
        read?.classList.add(won ? 'win' : 'lose', 'show');
        // fala na torze w miejscu lądowania
        if (lv !== 'off') {
          ring.className = 'dice-ring ' + (won ? 'win' : 'lose');
          gsap.fromTo(ring, { left: to + '%', scale: 0.3, autoAlpha: 0.9 }, { scale: lv === 'full' ? 2.6 : 1.6, autoAlpha: 0, duration: 0.6 * f, ease: 'power2.out' });
        }
        // „o włos”: przegrana o mniej niż 1 punkt od progu (tylko napis, bez efektów)
        const near = !won && Math.abs(to - target) < 1;
        if (rt) rt.textContent = won ? `Trafione · ×${String(Math.round((r.payout / r.bet) * 10000) / 10000).replace('.', ',')}` : near ? 'O włos!' : 'Pudło';
        if (near) read?.classList.add('near');
        // dźwięk wyniku: przy wielkiej wygranej fanfarę gra ekran efektów
        if (!won) snd('lose');
        else if (!(level() !== 'off' && r.payout >= r.bet * BIG())) snd('win');
        res();
      }, null, dur + 0.04 * f);
    });
  }

  /** Po rozliczeniu (saldo już ustawione): „+kwota” nad kostką, efekty wygranej i żetony do salda. Nic przy wypłacie ≤ stawki. */
  function celebrate(r) {
    if (!(r.payout > r.bet)) return;
    const lv = level();
    if (lv === 'off') return;                         // efekty wyłączone: sam wynik na wyświetlaczu
    {
      plus.textContent = '+' + money(r.payout);
      plus.className = 'dice-plus on';
      tagTl = gsap.timeline()
        .fromTo(plus, { autoAlpha: 0, y: 6, scale: 0.8 }, { autoAlpha: 1, y: -6, scale: 1, duration: 0.3, ease: 'back.out(2)' })
        .to(plus, { autoAlpha: 0, y: -20, duration: 0.5, ease: 'power1.in' }, fast() ? 0.7 : 1.5);
      if (lv === 'full') gsap.fromTo(rail.querySelector(mode() === 'under' ? '.seg-l' : '.seg-r'), { filter: 'brightness(1.9)' }, { filter: 'brightness(1)', duration: 0.7, ease: 'power2.out', clearProps: 'filter' });
    }
    const F = LOADER();
    if (!F) return;
    const mr = die.getBoundingClientRect();
    if (lv === 'full') F.sparks(mr.left + mr.width / 2, mr.top + mr.height / 2, { n: 24, color: '#2fd08a' });
    F.win({ payout: r.payout, bet: r.bet, el: stage }).then(() => F.toBalance({ from: marker, payout: r.payout, bet: r.bet }));
  }
  // kierunek wygrywającej części toru (do podświetlenia po trafieniu)
  let modeNow = 'over';
  const mode = () => modeNow;

  return {
    roll: (r, ctx) => { modeNow = ctx.mode; return roll(r, ctx); },
    celebrate,
    reset() { tl?.kill(); tagTl?.kill(); settle?.(); settle = null; },
  };
}
