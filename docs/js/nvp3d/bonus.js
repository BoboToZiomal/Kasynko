/* Drezdenko kontra Chybice – BONUS (darmowe spiny) w scenie 3D: ekran „BITKA!” z odliczaniem spinów, licznik
   spinów i łącznej wygranej bonusu (zawsze widoczny), retrigger „+5 SPINÓW!” i podsumowanie po bitce.
   Tylko POKAZUJE dane z serwera: liczba spinów (fsStart, left), suma bonusu (sumX), wygrana (freeX) przychodzą
   w zdarzeniach sekwencera. Scena zmienia się w nocną ustawkę (ustawka.js: ogień, girlanda, publiczność).
   Tap/spacja (Player.skip): skok do etykiety „stopShown”/„stopFinal”, drugi raz – „stopOut”. Efekty jednorazowe
   (dźwięk, błysk, monety) nie odpalają się podczas przewijania. */
import { gsap } from '../../vendor/gsap/gsap.esm.min.js';
import { coinsFor } from '../fx/tiers.js';

const spinWord = (n) => (n === 1 ? 'DARMOWY SPIN' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'DARMOWE SPINY' : 'DARMOWYCH SPINÓW');
const fmtX = (v) => `×${(Math.round(v * 100) / 100).toLocaleString('pl-PL', { maximumFractionDigits: 2 })}`;

/**
 * S – wnętrze sceny: { act, fx, U (ustawka), hemi, container, reduced, side ('D'|'C'), gridCenter(), render }
 */
export function createBonus(S) {
  const { container, U, act } = S;
  const reduced = !!S.reduced;

  // ── HUD: licznik spinów i wygrana bonusu – nad bębnami, w miejscu tytułu gry ──
  const hud = document.createElement('div');
  hud.className = 'nv-bhud';
  hud.setAttribute('aria-live', 'polite');
  hud.innerHTML = `<div class="nv-bh-box spins"><small>DARMOWE SPINY</small><b><span class="cur">0</span><i>/</i><span class="tot">–</span></b></div>
    <div class="nv-bh-box sum"><small>WYGRANA BONUSU</small><b><span class="amt">0</span><i>ŻK</i></b></div>`;
  const hq = (c) => hud.querySelector(c);
  const curEl = hq('.cur'), totEl = hq('.tot'), amtEl = hq('.amt');
  const H = { on: false, cur: 0, tot: 0, amount: 0, fmt: (v) => (v / 100).toFixed(2) };
  function place() {
    if (!H.on) return;
    // bez przesunięć procentowych (GSAP animuje transform): środek w poziomie przez flex o zerowej szerokości,
    // dolna krawędź 16 px nad siatką (ramka bębnów ma ~8 px)
    const gc = S.gridCenter();
    hud.style.left = `${gc.x}px`;
    hud.style.bottom = `${container.clientHeight - (gc.y - gc.h / 2 - 16)}px`;
  }
  const pump = (el) => { if (!reduced) gsap.fromTo(el, { scale: 1.18 }, { scale: 1, duration: 0.45, ease: 'back.out(3)', overwrite: true }); };
  const setSpins = (cur, tot) => { H.cur = cur; H.tot = tot; curEl.textContent = cur; totEl.textContent = tot || '–'; };
  const setAmount = (v) => { H.amount = v; amtEl.textContent = H.fmt(Math.floor(v)); };
  /** Włącza tryb bonusu (HUD + klasa na arenie). Stan początkowy z serwera (przy wznowieniu: dotychczasowa suma). */
  function show({ cur = 0, tot = 0, amount = 0, fmt } = {}) {
    if (fmt) H.fmt = fmt;
    setSpins(cur, tot); setAmount(amount);
    if (!hud.isConnected) container.appendChild(hud);
    H.on = true; place();
    container.classList.add('bonus-on');
    gsap.fromTo(hud, { opacity: 0, y: -8 }, { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out', overwrite: true });
  }
  /** Chowa HUD; klasa trybu bonusu (ukryty tytuł gry) zostaje do off() – bez mignięcia tytułu przed big win. */
  function hide() {
    if (!H.on) return;
    H.on = false;
    gsap.to(hud, { opacity: 0, duration: 0.3, overwrite: true, onComplete: () => hud.remove() });
  }

  /** Warstwa DOM ekranu przejściowego (wejście, retrigger, koniec). */
  function layerOf(cls, html) {
    const el = document.createElement('div');
    el.className = `nv-bint ${cls}`;
    el.innerHTML = `<div class="nv-bi-bg"></div><div class="nv-bi-box">${html}</div><div class="nv-bi-flash"></div>`;
    const gc = S.gridCenter(), box = el.querySelector('.nv-bi-box');
    box.style.left = `${gc.x}px`; box.style.top = `${gc.y}px`;
    gsap.set(box, { xPercent: -50, yPercent: -50 });
    return el;
  }
  const flash = (el, a) => gsap.fromTo(el.querySelector('.nv-bi-flash'), { opacity: a }, { opacity: 0, duration: 0.5, ease: 'power2.out' });

  /**
   * Wejście w bonus: napis BITKA!, liczba spinów nabijana od zera (z serwera: fsStart), scena zmienia się w nocną
   * ustawkę. ev: { fsStart, buy, resumed, step (rozegrane spiny), total (razem spinów), amount (suma bonusu), info }.
   * o: { sound, shake, seeking, fmt }
   */
  function introTL(ev, o = {}) {
    const sound = o.sound || (() => {}), seeking = o.seeking || (() => false);
    const n = Number(ev.fsStart) || 0, resumed = !!ev.resumed;
    const el = layerOf(`intro${resumed ? ' resumed' : ''}`, `
      <div class="nv-bi-word">${resumed ? 'BITKA TRWA' : 'BITKA!'}</div>
      ${resumed ? '<div class="nv-bi-sub">Wracamy do przerwanego bonusu</div>'
        : `<div class="nv-bi-n"><b>0</b><span>${spinWord(n)}</span></div>`}
      <div class="nv-bi-info">${ev.info || ''}</div>`);
    const q = (c) => el.querySelector(c);
    const word = q('.nv-bi-word'), num = q('.nv-bi-n b'), nBox = q('.nv-bi-n'), info = q('.nv-bi-info'), bg = q('.nv-bi-bg');
    const mine = S.side, other = mine === 'D' ? 'C' : 'D';
    const tl = gsap.timeline();
    tl.call(() => {
      container.appendChild(el);
      if (seeking()) return;
      sound('bonus');
      act(mine, 'taunt'); gsap.delayedCall(0.25, () => act(other, 'taunt'));
    }, null, 0);
    tl.fromTo(bg, { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0);
    // scena: noc, ogień, publiczność schodzi się z boków
    if (U.state.k < 1) tl.to(U.state, { k: 1, duration: reduced ? 0.6 : 1.9, ease: 'power1.inOut' }, 0.15);
    tl.fromTo(word, { scale: reduced ? 1 : 3, opacity: 0, rotation: reduced ? 0 : -8 }, { scale: 1, opacity: 1, rotation: -3, duration: 0.42, ease: 'back.out(2.2)' }, 0.1);
    tl.call(() => { if (seeking()) return; flash(el, 0.55); }, null, 0.3);
    if (o.shake && !reduced) tl.add(o.shake(0.35, 9), 0.3);
    let t = 0.75;
    if (!resumed) {
      tl.fromTo(nBox, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.3, ease: 'power2.out' }, 0.55);
      // odliczanie: 1, 2, … fsStart – każdy krok z tyknięciem
      const step = Math.min(0.13, 1.3 / Math.max(1, n));
      for (let i = 1; i <= n; i++) {
        tl.call(() => {
          num.textContent = i;
          if (seeking()) return;
          sound('countdown');
          if (!reduced) gsap.fromTo(num, { scale: 1.35 }, { scale: 1, duration: 0.22, ease: 'power2.out', overwrite: true });
        }, null, t);
        t += step;
      }
      tl.call(() => { if (!seeking()) { U.cheer(1, 1.8); flash(el, 0.35); sound('gem', 4); } }, null, t);
      tl.fromTo(num, { scale: reduced ? 1 : 1.5 }, { scale: 1, duration: 0.5, ease: 'elastic.out(1, 0.45)', immediateRender: false }, t);
    } else t = 1.2;
    tl.fromTo(info, { opacity: 0 }, { opacity: 1, duration: 0.35 }, Math.min(t, 1.1));
    tl.addLabel('stopShown', t + 0.05);
    tl.call(() => { if (num) num.textContent = n; U.state.k = 1; }, null, t + 0.05);
    t += 1.5;
    tl.addLabel('stopOut', t);
    tl.call(() => show({ cur: ev.step || 0, tot: ev.total || n, amount: ev.amount || 0, fmt: o.fmt }), null, t);
    tl.to(el, { opacity: 0, duration: 0.35 }, t);
    tl.call(() => el.remove(), null, t + 0.37);
    return tl;
  }

  /** Początek darmowego spinu: licznik „k / razem” (z serwera). */
  function spinTL(free) {
    return gsap.timeline().call(() => {
      if (!H.on) show({ cur: free.index + 1, tot: free.total, amount: H.amount });
      setSpins(free.index + 1, free.total); pump(curEl);
    });
  }

  /** Łączna wygrana bonusu po spinie (sumX z serwera) – licznik nabija się do nowej kwoty. */
  function totalTL(ev, o = {}) {
    const tl = gsap.timeline();
    const from = H.amount, to = ev.amount;
    if (!(to > from)) return tl.call(() => setAmount(to)).to({}, { duration: 0.05 });
    const c = { v: from };
    tl.call(() => { if (!o.seeking?.()) { o.sound?.('coins'); pump(amtEl); U.cheer(Math.min(1, 0.3 + (to - from) / (ev.bet || to) / 20), 1.2); } });
    tl.to(c, { v: to, duration: 0.6, ease: 'power1.out', onUpdate: () => setAmount(c.v) });
    tl.call(() => setAmount(to));
    return tl;
  }

  /** Retrigger: „+5 SPINÓW!”, licznik spinów rośnie o kolejne spiny, publiczność wiwatuje. ev: { add, total } */
  function retrigTL(ev, o = {}) {
    const sound = o.sound || (() => {}), seeking = o.seeking || (() => false);
    const el = layerOf('retrig', `<div class="nv-bi-word">+${ev.add} SPINÓW!</div><div class="nv-bi-sub">Dojechali kumple ostatnim PKS-em</div>`);
    const word = el.querySelector('.nv-bi-word'), sub = el.querySelector('.nv-bi-sub');
    const from = H.tot || Math.max(0, ev.total - ev.add), tl = gsap.timeline();
    tl.call(() => { container.appendChild(el); if (seeking()) return; sound('bonus'); flash(el, 0.45); U.cheer(1, 2); act(S.side, 'cheer'); }, null, 0);
    tl.fromTo(el.querySelector('.nv-bi-bg'), { opacity: 0 }, { opacity: 1, duration: 0.25 }, 0);
    tl.fromTo(word, { scale: reduced ? 1 : 2.6, opacity: 0, rotation: reduced ? 0 : 6 }, { scale: 1, opacity: 1, rotation: 2, duration: 0.4, ease: 'back.out(2.4)' }, 0.05);
    tl.fromTo(sub, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.3 }, 0.35);
    if (o.shake && !reduced) tl.add(o.shake(0.25, 6), 0.2);
    for (let i = 1; i <= ev.add; i++) {
      tl.call(() => { setSpins(H.cur, from + i); if (!seeking()) { sound('countdown'); pump(totEl); } }, null, 0.45 + i * 0.12);
    }
    tl.addLabel('stopShown', 0.5 + ev.add * 0.12);
    tl.call(() => setSpins(H.cur, ev.total), null, 0.5 + ev.add * 0.12);
    tl.addLabel('stopOut', 1.6);
    tl.to(el, { opacity: 0, duration: 0.3 }, 1.6);
    tl.call(() => el.remove(), null, 1.92);
    return tl;
  }

  /**
   * Koniec bitki. ev: { amount (wygrana z darmowych spinów), freeX, bet, spins, tier (próg całej rundy) }.
   * Próg ≥ 15×: krótki napis „KONIEC BITKI”, dalej ekran wielkiej wygranej (osobne zdarzenie 'result').
   * Niżej: podsumowanie – wielki licznik wygranej z bonusu (wygrana ≤ koszt: bez świętowania).
   */
  function endTL(ev, o = {}) {
    const sound = o.sound || (() => {}), seeking = o.seeking || (() => false), fmt = o.fmt || H.fmt;
    const big = !['none', 'small'].includes(ev.tier), quiet = ev.tier === 'none';
    const sp = `${ev.spins} ${ev.spins === 1 ? 'spin' : ev.spins % 10 >= 2 && ev.spins % 10 <= 4 && (ev.spins % 100 < 12 || ev.spins % 100 > 14) ? 'spiny' : 'spinów'}`;
    const el = layerOf(`end${big ? ' short' : ''}${quiet ? ' quiet' : ''}`, big
      ? `<div class="nv-bi-word">KONIEC BITKI</div><div class="nv-bi-sub">${sp} – liczymy wygraną…</div>`
      : `<div class="nv-bi-word">KONIEC BITKI</div>
         <div class="nv-bi-plate"><span class="nv-bi-amt">0</span><small>ŻK</small></div>
         <div class="nv-bi-sub">${fmtX(ev.freeX)} stawki · ${sp}</div>`);
    const q = (c) => el.querySelector(c);
    const word = q('.nv-bi-word'), plate = q('.nv-bi-plate'), amt = q('.nv-bi-amt'), sub = q('.nv-bi-sub');
    const tl = gsap.timeline();
    tl.call(() => container.appendChild(el), null, 0);
    tl.fromTo(q('.nv-bi-bg'), { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0);
    tl.fromTo(word, { scale: reduced ? 1 : 2.2, opacity: 0 }, { scale: 1, opacity: 1, rotation: -2, duration: 0.4, ease: 'back.out(2)' }, 0.05);
    tl.fromTo(sub, { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.4);
    if (big) {
      tl.addLabel('stopOut', 1.5);
      tl.call(() => hide(), null, 1.5);   // HUD (łączna wygrana bonusu) widoczny do końca podsumowania
      tl.to(el, { opacity: 0, duration: 0.25 }, 1.5);
      tl.call(() => el.remove(), null, 1.77);
      return tl;
    }
    const c = { v: 0 }, set = () => { amt.textContent = fmt(Math.floor(c.v)); };
    set();
    tl.fromTo(plate, { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.3, ease: 'power2.out' }, 0.3);
    tl.call(() => {
      if (seeking() || quiet) return;
      sound('coins'); U.cheer(0.8, 2);
      const gc = S.gridCenter();
      S.fx.reset(); S.fx.burst(coinsFor(Number(ev.freeX) || 0, 1, 0), gc.cx, gc.H, { power: 0.8, spread: 0.5 });
    }, null, 0.35);
    let last = 0;
    tl.to(c, { v: ev.amount, duration: ev.amount > 0 ? 1.4 : 0.2, ease: 'power2.out', onUpdate: () => {
      set();
      const n = performance.now();
      if (!seeking() && !quiet && n - last > 90) { last = n; sound('tick', 0.6); }
    } }, 0.4);
    tl.addLabel('stopFinal', 1.9);
    tl.call(() => { c.v = ev.amount; set(); if (!seeking() && !quiet) { sound('win'); act(S.side, 'cheer'); } }, null, 1.9);
    if (!quiet) tl.fromTo(plate, { scale: 1.2 }, { scale: 1, duration: 0.5, ease: 'elastic.out(1, 0.5)', immediateRender: false }, 1.9);
    tl.call(() => S.fx.drain(), null, 3.0);
    tl.addLabel('stopOut', 3.4);
    tl.call(() => hide(), null, 3.4);
    tl.to(el, { opacity: 0, duration: 0.35 }, 3.4);
    tl.call(() => el.remove(), null, 3.77);
    return tl;
  }

  /** Powrót do zwykłej sceny po bonusie (publiczność się rozchodzi, ogień gaśnie). */
  function off() {
    hide();
    container.classList.remove('bonus-on');
    gsap.to(U.state, { k: 0, duration: reduced ? 0.4 : 1.6, ease: 'power1.inOut', overwrite: true });
  }

  return { introTL, spinTL, totalTL, retrigTL, endTL, show, hide, off, place, get on() { return H.on; },
    dispose() { gsap.killTweensOf([hud, curEl, totEl, amtEl]); hud.remove(); container.querySelectorAll('.nv-bint').forEach((e) => e.remove()); container.classList.remove('bonus-on'); } };
}
