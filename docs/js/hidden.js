// ═══════════════════════ Ukryte kody ═══════════════════════
// Admin ukrywa kod w wybranym miejscu strony. W tym miejscu pojawia się ledwo widoczny kluczyk –
// kto go znajdzie i kliknie, dostaje żetony (każdy gracz raz, do limitu użyć kodu).
const Hidden = (() => {
  const { state, api, toast, openModal, setUser, requireLogin, fmt, esc, I } = App;

  /** Miejsca, w których można ukryć kod (klucz → nazwa dla admina). */
  const SPOTS = {
    'page:': 'Strona główna', footer: 'Stopka (dół każdej strony)', sidebar: 'Menu boczne',
    'page:promotions': 'Promocje', 'page:vip': 'Klub VIP', 'page:leaderboard': 'TOP wygrane', 'page:challenges': 'Wyzwania tygodnia',
    'page:achievements': 'Osiągnięcia', 'page:stats': 'Statystyki', 'page:history': 'Historia', 'page:profile': 'Profil',
    'page:credit': 'Kredyt', 'page:fair': 'Uczciwość',
    'page:crash': 'Gra: Crash', 'page:stock': 'Gra: Giełda', 'page:stock24': 'Gra: Giełda 24/7', 'page:mines': 'Gra: Miny', 'page:tower': 'Gra: Diabelska Wieża', 'page:live_roulette': 'Gra: Ruletka Live', 'page:race': 'Gra: Piekielny Wyścig',
    'page:roulette': 'Gra: Ruletka', 'page:live_blackjack': 'Gra: Blackjack Live', 'page:blackjack': 'Gra: Blackjack', 'page:baccarat': 'Gra: Baccarat', 'page:slots': 'Gra: Siódemki',
    'page:nvp': 'Gra: Drezdenko kontra Chybice', 'page:coinpush': 'Gra: Coin Pusher', 'page:zule': 'Gra: Łódzka Ustawka', 'page:forge': 'Gra: Piekielna Kuźnia', 'page:drill': 'Gra: Diabelskie Wiertła', 'page:cross': 'Gra: Piekielna Przeprawa', 'page:spin': 'Gra: Poker Spin', 'page:plinko': 'Gra: Plinko', 'page:dice': 'Gra: Kości',
  };

  let list = [];          // [{spot, seed}]
  let fetchedFor = null;  // id gracza (lub 0), dla którego pobrano listę
  let lastFetch = 0;
  let busy = false;

  function host(spot) {
    if (spot === 'footer') return document.querySelector('.footer .container');
    if (spot === 'sidebar') return document.getElementById('sidebar');
    if (spot.startsWith('page:') && state.route === spot.slice(5) && state.route !== 'admin') return document.getElementById('view');
    return null;
  }

  // pseudolosowa, ale stała dla danego kodu pozycja w obrębie miejsca
  function pos(seed) {
    const x = 4 + (seed % 89);                       // 4–92 %
    const y = 6 + (Math.floor(seed / 89) % 85);      // 6–90 %
    return `left:${x}%;top:${y}%`;
  }

  function place() {
    const want = new Set(list.map((h) => h.spot + '#' + h.seed));
    document.querySelectorAll('.hc-key').forEach((el) => {
      if (!want.has(el.dataset.key) || el.parentElement !== host(el.dataset.spot)) el.remove();
    });
    for (const h of list) {
      const el = host(h.spot);
      if (!el || el.querySelector(`:scope > .hc-key[data-key="${h.spot}#${h.seed}"]`)) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hc-key';
      b.dataset.spot = h.spot;
      b.dataset.key = h.spot + '#' + h.seed;
      b.style.cssText = pos(h.seed) + `;animation-delay:-${h.seed % 7}s`;
      b.setAttribute('aria-label', 'Coś tu błyszczy…');
      b.innerHTML = I.key;
      b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); claim(h, b); };
      el.classList.add('hc-host');
      el.append(b);
    }
  }

  async function refresh(force) {
    const uid = state.user?.id ?? 0;
    if (!force && uid === fetchedFor && Date.now() - lastFetch < 60000) return;
    fetchedFor = uid; lastFetch = Date.now();
    try { list = (await api('/hidden')).spots || []; } catch { /* spróbujemy później */ }
    place();
  }

  async function claim(h, btn) {
    if (busy || !requireLogin()) return;
    busy = true;
    btn.classList.add('found');
    try {
      const r = await api('/hidden/claim', { spot: h.spot });
      if (r.error) throw new Error(r.error);
      setUser(r.user);
      if (typeof Sound !== 'undefined') Sound.play('bonus');
      openModal({
        title: 'Znalazłeś ukryty kod!', icon: I.key,
        body: `<div class="hc-win"><div class="hc-big">${I.key}</div>
          <p class="muted">Bystre oko! Kod <b class="code-txt">${esc(r.code)}</b> został użyty na Twoim koncie.</p>
          <div class="hc-amt">+${fmt(r.amount)} ŻK</div>
          <button class="btn btn-green btn-block" data-ok>Super!</button></div>`,
        onMount: (m, close) => { m.querySelector('[data-ok]').onclick = close; },
      });
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      busy = false;
      list = list.filter((x) => x !== h);
      place();
      refresh(true);
    }
  }

  // przerysowania strony (zmiana podstrony, menu, logowanie) → wstaw kluczyki ponownie
  let raf = 0;
  new MutationObserver(() => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; if ((state.user?.id ?? 0) !== fetchedFor) refresh(true); else place(); });
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('hashchange', () => refresh(false));
  setInterval(() => { if (!document.hidden) refresh(true); }, 90000);
  setTimeout(() => refresh(true), 1500);

  return { SPOTS, refresh };
})();
