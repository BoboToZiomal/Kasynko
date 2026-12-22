/* Diabełskie Kasyno – części wspólne gier: stawka, okienko wyniku, karty i opisy zakładów. Same gry mają osobne pliki,
   wczytywane po wejściu na ich adres (spis FILES w app.js). Wyniki zawsze losuje baza danych. */
'use strict';

const Games = (() => {
  const { coin, fmt, esc, $, $$, onLeave, state } = App;

  // ───────────────────────── wspólne elementy ─────────────────────────
  const store = {
    get(k, d) { try { const v = localStorage.getItem('dk.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('dk.' + k, JSON.stringify(v)); } catch { /* brak dostępu */ } },
  };

  // ───────────────────────── wspólna stawka ─────────────────────────
  // Ostatnia stawka gracza jest JEDNA dla wszystkich gier (dawniej każda gra pamiętała swoją pod dk.bet.<gra>,
  // wspólnym dla wszystkich kont w przeglądarce i bez sprawdzania limitów – stąd np. 10 000 ŻK w Wiertłach).
  // Klucz zależy od konta, a każda gra przy wejściu przycina ją do swoich limitów i salda.
  // Nowy gracz / brak zapisanej stawki → minimum gry. Zapis tylko po zmianie przez gracza.
  const stake = {
    key: () => 'stake.' + (state.user?.id ?? 'gosc'),
    get() { const v = Number(store.get(stake.key(), null)); return v > 0 && Number.isFinite(v) ? v : null; },
    set(v) { v = Number(v); if (v > 0 && Number.isFinite(v)) store.set(stake.key(), Math.round(v * 100) / 100); },
    /** Górna granica: limit gry, a u zalogowanego gracza także jego saldo (+ żetony specjalne tej gry), w ŻK. */
    cap(game) {
      const { maxBet } = limitsFor(game);
      const u = App.betUser();
      return u ? Math.min(maxBet, Math.floor(u.balance + (u.tokens?.[game] || 0)) / 100) : maxBet;
    },
    /** Stawka na wejście do gry (ŻK). */
    initial(game) {
      const { minBet } = limitsFor(game), v = stake.get();
      if (v === null) return minBet;
      return Math.max(minBet, Math.min(stake.cap(game), Math.round(v * 100) / 100));
    },
    /** Żeton (grosze) na wejście do gier z żetonami: największy nie większy niż stawka, inaczej najmniejszy. */
    chip(game) {
      const c = Math.round(stake.initial(game) * 100);
      return CHIPS.reduce((best, x) => (x.v <= c ? x.v : best), CHIPS[0].v);
    },
  };

  /** Stawka w polu: całe złotówki bez groszy, reszta zawsze z dwoma miejscami (0.50, nie 0.5). */
  const stakeTxt = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(2));

  /** Pole stawki; game – klucz gry (limity i wspólna ostatnia stawka). */
  function betField(id, game) {
    const value = stakeTxt(stake.initial(game));
    return `<div class="field" style="margin:0">
      <label for="${id}">Kwota zakładu</label>
      <div class="input-group">
        <div class="input-wrap"><input class="input" id="${id}" type="number" inputmode="decimal" min="0" step="0.5" value="${value}" aria-describedby="${id}-warn"><span class="suffix">${coin()}</span></div>
        <button class="ig-btn" data-x="half" type="button">½</button>
        <button class="ig-btn" data-x="double" type="button">2×</button>
      </div>
      <div class="bet-warn hidden" id="${id}-warn" role="status"></div></div>`;
  }

  /** Przytrzymanie palcem (ok. 0,5 s) na polu wywołuje to samo co prawy przycisk – zdjęcie żetonu. */
  function longPress(board) {
    let timer = 0, fired = 0, sx = 0, sy = 0, target = null;
    const cancel = () => { clearTimeout(timer); timer = 0; };
    board.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      target = e.target.closest('[data-k]');
      if (!target) return;
      sx = e.clientX; sy = e.clientY;
      timer = setTimeout(() => {
        timer = 0; fired = Date.now();
        if (navigator.vibrate) navigator.vibrate(30);
        target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      }, 500);
    });
    board.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => board.addEventListener(ev, cancel));
    // po przytrzymaniu nie stawiamy żetonu, a systemowe menu (Android) nie dubluje zdjęcia
    board.addEventListener('click', (e) => { if (Date.now() - fired < 700) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    board.addEventListener('contextmenu', (e) => { if (e.isTrusted && Date.now() - fired < 700) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  }

  function wireBet(root, id, key) {
    const input = $('#' + id, root), field = input.closest('.field'), note = $('#' + id + '-warn', root);
    /** Ostrzeżenie: stawka powyżej 25% salda – podświetlone pole i „To X% Twojego salda”. */
    const warn = () => {
      if (!input.isConnected) return;
      const v = Number(input.value) || 0, bal = App.betUser()?.balance || 0;
      const pct = bal > 0 ? (v * 100 * 100) / bal : 0;
      const on = !!state.user && v > 0 && pct > 25;
      field.classList.toggle('bet-high', on);
      if (note) { note.classList.toggle('hidden', !on); note.textContent = on ? `To ${pct >= 1000 ? 'ponad 1000' : Math.round(pct)}% Twojego salda` : ''; }
    };
    const readBet = () => Math.round((Number(input.value) || 0) * 100);
    const target = { 'sx-bet': 'sx-buy', 'mb-bet': 'mb-betbtn', 'd-bet': 'd-roll',
      'sl-bet': 'sl-spin', 'nv-bet': 'nv-spin', 'zl-bet': 'zl-spin', 'kz-bet': 'kz-spin' }[id];
    const button = target && $('#' + target, root);
    const showBet = () => {
      if (button) button.dataset.cost = readBet() > 0 ? fmt(readBet()) + ' ŻK' : '–';
    };
    showBet();
    const upd = () => { stake.set(Number(input.value) || 0); warn(); showBet(); };
    $$('.ig-btn', input.closest('.input-group')).forEach((b) => (b.onclick = () => {
      let v = Number(input.value) || 0;
      v = b.dataset.x === 'half' ? v / 2 : v * 2;
      const { minBet } = limitsFor(key);
      v = Math.max(minBet, Math.min(stake.cap(key), Math.round(v * 100) / 100));
      input.value = stakeTxt(v);
      upd();
    }));
    input.oninput = upd;
    warn();
    // saldo zmienia się po każdej rundzie – ostrzeżenie liczymy na nowo
    document.addEventListener('dk:user', warn);
    onLeave(() => document.removeEventListener('dk:user', warn));
    return readBet;
  }

  /** Limity stawki w danej grze (ustawione przez admina albo globalne). Prestiż podnosi maksymalną stawkę gracza. */
  function limitsFor(game) {
    const gl = state.config.gameLimits || {};
    const l = gl[game] ?? (game === 'race' ? gl.live_roulette : undefined);   // wyścig bez własnych limitów → jak Ruletka Live (tak samo liczy baza)
    const pz = Number(state.user?.prestigeBetMult ?? 1) || 1;
    return { minBet: Number(l?.minBet ?? state.config.minBet), maxBet: Math.round(Number(l?.maxBet ?? state.config.maxBet) * pz * 100) / 100 };
  }
  function gameFooter(name, game, note = '') {
    const { minBet, maxBet } = limitsFor(game);
    return `<div class="game-footer"><span class="gf-title">${esc(name)}</span><span>Diabełskie Originals</span>
      <span class="right">Limity${note}: ${fmt(minBet * 100)} – ${fmt(maxBet * 100)} ŻK</span></div>`;
  }

  let popTimer;
  /**
   * Okienko wyniku rundy + wspólne efekty wygranej (js/fx): monety i iskry rosnące z mnożnikiem, od 15× ekran
   * wielkiej wygranej, potem żetony lecą do salda. Wypłata ≤ stawki to zwrot, nie wygrana – bez świętowania.
   * bet – stawka/koszt (domyślnie payout / mult); fx: false – gra ma własną oprawę wygranej (Drezdenko).
   */
  function resultPop(host, { mult, payout, kind, lines = null, note = '', silent = false, bet = null, fx = true }) {
    const stake = bet ?? (mult > 0 ? payout / mult : 0);
    if (kind === 'win' && !(payout > stake + 1e-6)) kind = 'push';
    const fxOn = fx && kind === 'win' && typeof FX !== 'undefined' && FX.enabled();
    clearPop(host);
    const el = document.createElement('div');
    el.className = `result-pop ${kind}`;
    const label = kind === 'lose' ? 'Przegrana' : `${mult.toFixed(2).replace('.', ',')}×`;
    el.innerHTML = `<div class="mult">${label}</div>${note ? `<div class="note">${note}</div>` : ''}
      ${payout > 0 ? `<div class="won">${coin()}${fmt(payout)}</div>` : ''}
      ${lines && lines.length ? `<div class="lines">${lines.join('')}</div>` : ''}`;
    host.append(el);
    clearTimeout(popTimer);
    // od progu wielkiej wygranej dźwięk gra ekran efektów (fanfara progów) – bez podwójnej fanfary
    if (!silent && !(fxOn && payout >= stake * FX.BIG)) Sound.play(kind === 'lose' ? 'lose' : kind === 'push' ? 'push' : mult >= 10 ? 'bigwin' : 'win');
    // Promise: koniec efektu wygranej (przy wielkiej wygranej – po ekranie progów); gry mogą na niego poczekać
    const done = fxOn ? FX.win({ payout, bet: stake, el: host }).then(() => { FX.toBalance({ from: host, payout, bet: stake }); }) : Promise.resolve();
    popTimer = setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, lines && lines.length ? 4500 : 2800);
    return done.catch(() => {});
  }
  const clearPop = (host) => $$('.result-pop', host).forEach((e) => e.remove());

  function pushRecent(host, text, won, cls = '', animated = false) {
    const box = $('.recent-results', host);
    if (!box) return;
    const s = document.createElement('span');
    const gs = animated && typeof Roulette3D !== 'undefined' && Roulette3D.ready;   // ruletka 3D: wsuwanie przez GSAP
    s.className = (won ? 'w' : '') + (gs ? '' : ' new') + (cls ? ' ' + cls : '');
    s.textContent = text;
    // najnowszy wynik po prawej, starsze przesuwają się w lewo
    const old = gs ? [...box.children] : [], before = old.map((e) => e.getBoundingClientRect().left);
    box.append(s);
    while (box.children.length > 12) box.firstElementChild.remove();
    if (gs) {
      const keep = old.filter((e) => e.isConnected);
      Roulette3D.slideHistory([...keep, s], before.slice(old.length - keep.length), s);
    }
  }

  // ───────────────────────── ruletka: koło, żetony i opis zakładów ─────────────────────────
  const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
  const CHIPS = [
    { v: 50, c: '#7a8ba0' }, { v: 100, c: '#1475e1' }, { v: 500, c: '#e3264f' },
    { v: 1000, c: '#13a05a' }, { v: 2500, c: '#8c3cf0' }, { v: 10000, c: '#1b1b22' },
    { v: 50000, c: '#f07a12' }, { v: 100000, c: '#c99a10' },
  ];
  const INSIDE = new Set(['split', 'street', 'trio', 'corner', 'basket', 'line']);

  const chipColor = (cents) => [...CHIPS].reverse().find((c) => cents >= c.v)?.c ?? CHIPS[0].c;
  const shortAmt = (cents) => {
    const v = cents / 100;
    if (v >= 1000) return (v / 1000).toFixed(v % 1000 ? 1 : 0).replace('.', ',') + 'k';
    return String(Math.round(v * 100) / 100).replace('.', ',');
  };

  /** Czy zakład (klucz "typ:wartość") obejmuje numer n. */
  function covers(key, n) {
    const [type, val] = key.split(':');
    if (type === 'straight') return n === +val;
    if (INSIDE.has(type)) return val.split('-').map(Number).includes(n);
    const v = val === '' ? null : +val;
    const red = App.colorOf(n) === 'red';
    switch (type) {
      case 'red': return n !== 0 && red;
      case 'black': return n !== 0 && !red;
      case 'odd': return n !== 0 && n % 2 === 1;
      case 'even': return n !== 0 && n % 2 === 0;
      case 'low': return n >= 1 && n <= 18;
      case 'high': return n >= 19;
      case 'dozen': return n !== 0 && Math.ceil(n / 12) === v;
      case 'column': return n !== 0 && ((n - 1) % 3) + 1 === v;
      default: return false;
    }
  }

  // Rozpisanie zakładów: nazwa, kurs, wypłata – do historii i okienka po spinie.
  const OUT_NAMES = { red: 'Czerwone', black: 'Czarne', odd: 'Nieparzyste', even: 'Parzyste', low: '1–18', high: '19–36' };
  const INSIDE_NAMES = { split: 'Split', street: 'Street', trio: 'Trio', corner: 'Corner', basket: 'Pierwsza czwórka', line: 'Linia' };
  function betKey(b) {
    if (b.type === 'straight') return `straight:${b.value}`;
    if (INSIDE.has(b.type)) return `${b.type}:${[...(b.numbers || [])].sort((x, y) => x - y).join('-')}`;
    return `${b.type}:${b.value ?? ''}`;
  }
  function betLabel(b) {
    if (b.type === 'straight') return `Numer ${b.value}`;
    if (INSIDE.has(b.type)) {
      const n = [...(b.numbers || [])].sort((x, y) => x - y);
      return b.type === 'line' ? `Linia ${n[0]}–${n[n.length - 1]}` : `${INSIDE_NAMES[b.type]} ${n.join('/')}`;
    }
    if (b.type === 'dozen') return `Tuzin ${['1–12', '13–24', '25–36'][b.value - 1]}`;
    if (b.type === 'column') return `Kolumna ${b.value} (${b.value}, ${b.value + 3}, ${b.value + 6}…)`;
    return OUT_NAMES[b.type] ?? b.type;
  }
  /** Łączny zwrot ze stawką (np. split = 18) i kurs (np. „17:1”). */
  function betReturn(b) {
    const count = b.type === 'straight' ? 1 : INSIDE.has(b.type) ? (b.numbers || []).length : 0;
    const ret = count ? 36 / count : b.type === 'dozen' || b.type === 'column' ? 3 : 2;
    return { ret, odds: `${ret - 1}:1` };
  }

  function rouletteBreakdown(number, bets) {
    return (bets || []).map((b) => {
      const { ret, odds } = betReturn(b);
      const won = covers(betKey(b), number);
      return { label: betLabel(b), amount: b.amount, ret, odds, won, payout: won ? b.amount * ret : 0 };
    }).sort((x, y) => y.payout - x.payout);
  }
  const plBets = (n) => (n === 1 ? 'zakład' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'zakłady' : 'zakładów');
  const bdRow = (r) => `<div class="bd-row ${r.won ? 'pos' : ''}">${r.won ? '✓' : '✗'} ${esc(r.label)}: ${fmt(r.amount)} ${r.won ? `× ${r.ret} = <b>${fmt(r.payout)}</b>` : ''} <span class="dim">(${r.odds})</span></div>`;
  /** HTML do historii: wygrane zakłady + rozwijana lista wszystkich. */
  function rouletteDetails(details) {
    const rows = rouletteBreakdown(details.number, details.bets);
    if (!rows.length) return '';
    const wins = rows.filter((r) => r.won);
    const lost = rows.filter((r) => !r.won);
    const lostSum = lost.reduce((a, r) => a + r.amount, 0);
    return `<div class="bd">${wins.map(bdRow).join('')}
      ${lost.length ? `<div class="bd-row dim">✗ ${lost.length} ${plBets(lost.length)} przegrane (${fmt(lostSum)})</div>` : ''}
      ${rows.length > 1 ? `<details><summary>Wszystkie zakłady (${rows.length})</summary>${rows.map(bdRow).join('')}</details>` : ''}</div>`;
  }

  // ───────────────────────── karty ─────────────────────────
  // Wspólna talia blackjacka, baccarat i pokera. Jedna skala także dla małych kart na telefonie.
  const SUITS = {
    S: ['pik', 'M0-10C-3-6-10-3-10 2Q-9 10-1 5L-4 10H4L1 5Q9 10 10 2C10-3 3-6 0-10Z'],
    C: ['trefl', 'M-3-1a5.2 5.2 0 1 1 6 0A5.2 5.2 0 1 1 1 5L4 10H-4L-1 5a5.2 5.2 0 1 1-2-6Z'],
    H: ['kier', 'M0 10C-3 6-10 0-10-4A5.5 5.5 0 0 1 0-7 5.5 5.5 0 0 1 10-4C10 0 3 6 0 10Z'],
    D: ['karo', 'M0-11 8 0 0 11-8 0Z'],
  };
  const COURT = { J: 'jack', Q: 'queen', K: 'king' };
  const cardFaces = new Map();
  function faceHtml(rank, suit) {
    const pip = (x, y, size = 1) =>
      `<path transform="translate(${x} ${y}) scale(${y > 72 ? -size : size})" d="${SUITS[suit][1]}"/>`;
    const mirror = (half) => half + `<g transform="rotate(180 50 72)">${half}</g>`;
    const index = `<text x="14" y="24" ${rank === '10' ? 'textLength="23" lengthAdjust="spacingAndGlyphs"' : ''}>${rank}</text>${pip(14, 36, .86)}`;
    let center;
    if (rank === 'A') {
      center = `<g fill="none" stroke="#b57e34">
        <circle cx="50" cy="72" r="31" stroke-width="2"/>
        <circle cx="50" cy="72" r="27" stroke-width="3" stroke-dasharray="3 4.07"/>
        ${mirror('<path fill="#dca447" d="M50 17l4 14 9-5-7 10H44l-7-10 9 5z"/>')}
      </g>${pip(50, 72, 1.94)}`;
    } else if (COURT[rank]) {
      center = `<rect x="24" y="16" width="52" height="112" rx="3" fill="#f3ddb0" stroke="#b57e34" stroke-width="2"/>
        ${mirror(`<use href="assets/cards/court.svg#${COURT[rank]}" transform="translate(24 16) scale(.93 .935)"/>`)}`;
    } else {
      const n = Number(rank);
      const size = n >= 9 ? .79 : .9;
      const pair = (y) => pip(35, y, size) + pip(65, y, size);
      center = n <= 3 ? pip(50, 23, 1.2) + pip(50, 121, 1.2) : pair(23) + pair(121);
      if (n >= 6 && n <= 8) center += pair(72);
      if (n >= 9) center += pair(55) + pair(89);
      if (n === 3 || n === 5 || n === 9) center += pip(50, 72, n === 9 ? size : 1);
      if (n === 7 || n === 8) center += pip(50, 47);
      if (n === 8) center += pip(50, 97);
      if (n === 10) center += pip(50, 39, size) + pip(50, 105, size);
    }
    return `<svg class="deck-face" viewBox="0 0 100 144" fill="currentColor" aria-hidden="true">${center}${mirror(index)}</svg>`;
  }
  function cardHtml(card, cls = '', delay = 0) {
    const style = delay ? ` style="animation-delay:${delay}ms"` : '';
    const rank = card.slice(0, -1), suit = card.slice(-1);
    if (!SUITS[suit] || !/^(?:[2-9]|10|[AJQK])$/.test(rank)) {
      return `<div class="pcard back ${cls}"${style} role="img" aria-label="Zakryta karta"></div>`;
    }
    if (!cardFaces.has(card)) cardFaces.set(card, faceHtml(rank, suit));
    const red = suit === 'H' || suit === 'D';
    const name = { A: 'As', J: 'Walet', Q: 'Dama', K: 'Król' }[rank] || rank;
    return `<div class="pcard ${red ? 'red' : ''} ${cls}"${style} role="img" aria-label="${name} ${SUITS[suit][0]}">${cardFaces.get(card)}</div>`;
  }
  const RESULT_TXT = { win: 'Wygrana', blackjack: 'Blackjack!', push: 'Remis', lose: 'Przegrana', bust: 'Fura' };

  // ───────────────────────── nazwy i symbole, których używa też historia zakładów ─────────────────────────
  const SYM = { cherry: '🍒', lemon: '🍋', grape: '🍇', bell: '🔔', star: '⭐', diamond: '💎', seven: '<span class="seven">7</span>' };

  const symbolHtml = (s) => SYM[s] ?? '';

  const PLINKO_RISKS = {
    low: { name: 'Niskie', c0: [178, 24, 48], c1: [255, 166, 43] },
    medium: { name: 'Średnie', c0: [140, 16, 70], c1: [255, 214, 74] },
    high: { name: 'Wysokie', c0: [88, 28, 168], c1: [255, 92, 214] },
    expert: { name: 'Ekspert', c0: [110, 8, 8], c1: [255, 232, 80] },
  };

  const fmtX2 = (m) => Number(m).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '×';

  const TOWER_DIFFS = {
    easy: { name: 'Łatwy', cols: 4, traps: 1 },
    medium: { name: 'Średni', cols: 3, traps: 1 },
    hard: { name: 'Trudny', cols: 2, traps: 1 },
    expert: { name: 'Ekspert', cols: 3, traps: 2 },
    master: { name: 'Mistrz', cols: 4, traps: 3 },
  };

  return {
    store, stake, betField, longPress, wireBet, limitsFor, gameFooter, resultPop, clearPop, pushRecent, WHEEL, CHIPS, INSIDE, chipColor,
    shortAmt, covers, betLabel, rouletteBreakdown, bdRow, rouletteDetails, cardHtml, RESULT_TXT, SYM, symbolHtml, PLINKO_RISKS, TOWER_DIFFS,
    fmtX2,
  };
})();
