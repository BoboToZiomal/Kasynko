/* Diabełskie Kasyno – wspólna reakcja stołu w Ruletce na żywo.
   Czysta prezentacja: wynik i wypłaty liczy serwer, tu tylko pokazujemy je wszystkim graczom tak samo
   (każdy dostaje ten sam spis wyników rundy, więc każdy widzi tę samą reakcję stołu):
   - pasek „trybuny” u dołu widoku koła: żeton każdego gracza z miną diabełka (wielka wygrana / wygrana / zwrot / przegrana),
   - podsumowanie stołu: ilu graczy na plusie i ile stół łącznie wygrał – albo „Diabeł zgarnia wszystko”,
   - przy trafieniu ≥ 15× (np. pełny numer) korona i iskry nad tym graczem, a wygrani podskakują po kolei (jeden raz),
   - po kilku sekundach pasek gaśnie; żadnych zapętlonych animacji.
   Ustawienia: FX.level() („lekkie” – bez iskier i wstrząsów), FX.turbo() skraca czas. */
import { gsap } from '../../../vendor/gsap/gsap.esm.min.js';

const LOADER = () => (typeof FX !== 'undefined' ? FX : null);
const level = () => LOADER()?.level() || 'full';
const turbo = () => !!LOADER()?.turbo?.();
const BIG = () => LOADER()?.BIG || 15;

const AVA = ['#e3264f', '#1475e1', '#13a05a', '#8c3cf0', '#f07a12', '#0fb5ae', '#c99a10', '#d94fa8'];
const hashStr = (v) => [...String(v)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (c) => (Math.round(c) / 100).toLocaleString('pl-PL', { maximumFractionDigits: 2 });
const short = (c) => { const v = c / 100; return v >= 1e6 ? `${(v / 1e6).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} mln` : v >= 1e4 ? `${Math.round(v / 1e3)} tys.` : money(c); };

/** Mina diabełka (twarz w kółku) – jedna na rodzaj wyniku. */
const FACE = {
  big: '<path d="M7 10.6l2.4-1M17 10.6l-2.4-1" stroke="#2a0008" stroke-width="1.6" stroke-linecap="round"/><path d="M7.4 13.4q4.6 5.4 9.2 0z" fill="#2a0008"/><path d="M9.6 15.6q2.4 1.3 4.8 0" stroke="#ff9db0" stroke-width="1.2" fill="none"/>',
  win: '<circle cx="9.2" cy="11" r="1.2" fill="#2a0008"/><circle cx="14.8" cy="11" r="1.2" fill="#2a0008"/><path d="M8.4 14q3.6 3.6 7.2 0" stroke="#2a0008" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
  push: '<circle cx="9.2" cy="11" r="1.2" fill="#2a0008"/><circle cx="14.8" cy="11" r="1.2" fill="#2a0008"/><path d="M9 15h6" stroke="#2a0008" stroke-width="1.6" stroke-linecap="round"/>',
  lose: '<path d="M7.6 9.6l2.6 1.2M16.4 9.6l-2.6 1.2" stroke="#2a0008" stroke-width="1.6" stroke-linecap="round"/><path d="M8.8 16.2q3.2-2.8 6.4 0" stroke="#2a0008" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
};
const faceSvg = (r) => `<svg viewBox="0 0 24 24" class="crw-face" aria-hidden="true">
  <path d="M5 4.2c.2 2.2 1.2 3.6 2.7 4.2M19 4.2c-.2 2.2-1.2 3.6-2.7 4.2" fill="none" stroke="#7a0a1e" stroke-width="2" stroke-linecap="round"/>
  <circle cx="12" cy="12.6" r="8" fill="${r === 'lose' ? '#c33a52' : r === 'push' ? '#d9a65a' : '#ff6b5a'}"/>${FACE[r]}</svg>`;
const CROWN = '<svg viewBox="0 0 32 20" class="crw-crown" aria-hidden="true"><path d="M2 18L4 5l7 6 5-9 5 9 7-6 2 13z" fill="#ffd54a" stroke="#8a5a00" stroke-width="1.4" stroke-linejoin="round"/><circle cx="16" cy="12" r="2" fill="#e3264f"/></svg>';

/**
 * Pasek reakcji stołu. host – element z position: relative (widok koła), gdzie pasek leży u dołu.
 * Zwraca { react({ number, players }), clear(), dispose(), stats() }.
 */
export function createCrowd({ host }) {
  const box = document.createElement('div');
  box.className = 'crw';
  box.setAttribute('aria-live', 'polite');
  host.appendChild(box);
  let tl = null, hideT = 0, alive = true, reacts = 0, sparks = 0;

  function clear() {
    clearTimeout(hideT);
    tl?.kill(); tl = null;
    gsap.killTweensOf(box);
    box.className = 'crw'; box.innerHTML = '';
    box.removeAttribute('style');
    delete box.dataset.n;
  }

  /** players: [{ username, bet, payout, mine }] w groszach – ten sam spis wyników, który dostają wszyscy. */
  function react({ number, players }) {
    if (!alive) return null;
    clear();
    const list = (players || []).filter((p) => p && p.bet > 0);
    if (!list.length) return null;
    reacts++;
    const kindOf = (p) => (p.payout >= p.bet * BIG() ? 'big' : p.payout > p.bet ? 'win' : p.payout > 0 ? 'push' : 'lose');
    // najpierw najlepsze wyniki; mój żeton zawsze widoczny
    const sorted = [...list].sort((a, b) => (b.payout / b.bet) - (a.payout / a.bet) || b.payout - a.payout);
    const max = host.clientWidth < 520 ? 5 : 8;
    let shown = sorted.slice(0, max);
    const me = sorted.find((p) => p.mine);
    if (me && !shown.includes(me)) shown = [...shown.slice(0, max - 1), me];
    const rest = list.length - shown.length;
    const winners = list.filter((p) => p.payout > p.bet);
    const won = winners.reduce((a, p) => a + (p.payout - p.bet), 0);
    const top = sorted[0];
    const topBig = top && kindOf(top) === 'big';
    let head, tone;
    if (topBig) { head = `<b>${esc(top.username)}</b> trafia <b>×${Math.round(top.payout / top.bet)}</b> na ${number}!`; tone = 'big'; }
    else if (winners.length) { head = `Stół na plusie: <b>${winners.length}/${list.length}</b> · <b>+${short(won)} ŻK</b>`; tone = 'win'; }
    else { head = `Diabeł zgarnia wszystko na <b>${number}</b>`; tone = 'lose'; }
    box.className = `crw on t-${tone}`;
    box.dataset.n = String(number);
    box.innerHTML = `<div class="crw-head">${head}</div><div class="crw-row">${shown.map((p) => {
      const k = kindOf(p), nm = String(p.username || '?');
      return `<div class="crw-t r-${k}${p.mine ? ' me' : ''}" title="${esc(nm)}">
        <div class="crw-ava" style="--ac:${AVA[hashStr(nm) % AVA.length]}"><span>${esc(nm.trim().charAt(0).toUpperCase() || '?')}</span>${faceSvg(k)}${k === 'big' ? CROWN : ''}</div>
        <div class="crw-nm">${p.mine ? 'Ty' : esc(nm.length > 9 ? nm.slice(0, 8) + '…' : nm)}</div>
        <div class="crw-v">${p.payout > p.bet ? '+' + short(p.payout - p.bet) : p.payout > 0 ? 'zwrot' : '–'}</div></div>`;
    }).join('')}${rest > 0 ? `<div class="crw-t r-more"><div class="crw-ava"><span>+${rest}</span></div><div class="crw-nm">graczy</div><div class="crw-v">&nbsp;</div></div>` : ''}</div>`;

    const full = level() === 'full', fast = turbo();
    const toks = [...box.querySelectorAll('.crw-t')];
    const wins = toks.filter((t) => t.classList.contains('r-win') || t.classList.contains('r-big'));
    const loses = toks.filter((t) => t.classList.contains('r-lose'));
    const bigs = toks.filter((t) => t.classList.contains('r-big'));
    const k = fast ? 0.55 : 1;
    tl = gsap.timeline();
    tl.fromTo(box, { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: 0.35 * k, ease: 'power2.out' })
      .fromTo(box.querySelector('.crw-head'), { scale: 0.8, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 0.35 * k, ease: 'back.out(2)' }, '<0.1')
      .fromTo(toks, { scale: 0.3, autoAlpha: 0, y: 10 }, { scale: 1, autoAlpha: 1, y: 0, duration: 0.4 * k, ease: 'back.out(2.2)', stagger: 0.07 * k }, '<0.1');
    // „fala” wygranych: każdy podskakuje raz, po kolei
    if (wins.length) tl.to(wins, { y: -9, duration: 0.18 * k, ease: 'power2.out', yoyo: true, repeat: 1, stagger: 0.1 * k }, '>-0.05');
    if (loses.length) {
      tl.to(loses, { autoAlpha: 0.55, filter: 'saturate(.4)', duration: 0.3 * k }, '<');
      if (full) tl.fromTo(loses.map((t) => t.querySelector('.crw-face')), { rotation: -12 }, { rotation: 0, duration: 0.5 * k, ease: 'elastic.out(1.4,.4)' }, '<');
    }
    if (bigs.length) {
      tl.fromTo(bigs.map((t) => t.querySelector('.crw-crown')), { y: -22, autoAlpha: 0, rotation: -25 }, { y: 0, autoAlpha: 1, rotation: 0, duration: 0.5 * k, ease: 'bounce.out', stagger: 0.12 * k }, '<0.1');
      tl.call(() => {
        const F = LOADER();
        if (!F || !alive || level() !== 'full') return;
        for (const t of bigs) {
          const r = t.getBoundingClientRect();
          if (!r.width) continue;
          F.sparks?.(r.left + r.width / 2, r.top + 8, { n: 26, color: '#ffd54a', up: true, power: 1.1 });
          sparks++;
        }
      }, null, '<0.2');
    }
    const hold = fast ? 3600 : 6800;
    hideT = setTimeout(() => {
      if (!alive) return;
      gsap.to(box, { autoAlpha: 0, y: 10, duration: 0.5, ease: 'power2.in', onComplete: clear });
    }, hold);
    return { tokens: toks.length, tone, winners: winners.length, total: list.length, won };
  }

  return {
    react, clear,
    dispose() { alive = false; clear(); box.remove(); },
    stats: () => ({ shown: box.classList.contains('on'), tokens: box.querySelectorAll('.crw-t').length, reacts, sparks }),
    el: box,
  };
}
