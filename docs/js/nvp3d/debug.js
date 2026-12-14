/* Drezdenko kontra Chybice – TRYB DEBUG (tylko lokalnie: localhost/127.0.0.1 + ?debug=1).
   Wymusza scenariusze, żeby dało się obejrzeć każdą animację: dziki bęben, walkę, każdy próg wielkiej wygranej,
   wejście w bonus, retrigger, max win. Wyniki są SZTUCZNE i powstają tylko w przeglądarce – nie idą do serwera,
   nie zmieniają salda. Kształt odpowiedzi jest identyczny z dk_nvp_spin / dk_slot_bonus_next, więc prezentacja
   przechodzi dokładnie tę samą ścieżkę co w prawdziwej grze.
   Ocena linii poniżej to KOPIA logiki z kasyno.nv_spin – używana wyłącznie do budowania przykładów. */

export const allowed = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  && new URLSearchParams(location.search || (location.hash.split('?')[1] || '')).get('debug') === '1';

const LINES = [[2,2,2,2,2],[1,1,1,1,1],[3,3,3,3,3],[0,0,0,0,0],[4,4,4,4,4],[0,1,2,3,4],[4,3,2,1,0],[1,2,3,2,1],[3,2,1,2,3],[2,1,0,1,2],[2,3,4,3,2],[1,2,1,2,1],[3,2,3,2,3],[0,0,2,4,4],[4,4,2,0,0]];
const PAY = { h1: [1.25, 3.75, 12.5], h2: [1, 2.5, 7.5], h3: [0.75, 1.9, 5], h4: [0.6, 1.5, 3.75], l1: [0.4, 0.75, 1.9], l2: [0.3, 0.6, 1.5], l3: [0.25, 0.5, 1.25], l4: [0.2, 0.4, 1] };
const SYMS = ['h1', 'h2', 'h3', 'h4', 'l1', 'l2', 'l3', 'l4', 'S'];
const W = [300, 400, 500, 600, 800, 900, 1000, 1100, 75];

/** Mały deterministyczny generator (te same przykłady przy każdym uruchomieniu). */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (R, w = W, s = SYMS) => { let r = R() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < w.length; i++) { if (r < w[i]) return s[i]; r -= w[i]; } return s[0]; };

/** Ocena spinu – kopia kasyno.nv_spin (bez losowania): heroes = 5 pól 'D3' / 'C5' / null, winner – gdy jest walka. */
export function evalSpin(cells, heroes, side, winner) {
  const g = [], hj = [], fin = [1, 1, 1, 1, 1];
  let total = 1, hasD = false, hasC = false, battle = null;
  for (let reel = 0; reel < 5; reel++) {
    for (let row = 0; row < 5; row++) g.push(heroes[reel] ? 'W' : cells[reel * 5 + row]);
    if (heroes[reel]) {
      fin[reel] = +heroes[reel].slice(1); total *= fin[reel];
      if (heroes[reel][0] === 'D') hasD = true; else hasC = true;
      hj.push({ reel, who: heroes[reel][0], mult: fin[reel] });
    }
  }
  if (hasD && hasC) {
    const w = winner || (side === 'drezdenko' ? 'D' : 'C');
    let wreel = null;
    for (let reel = 1; reel <= 3; reel++) if (heroes[reel]) { if (wreel === null && heroes[reel][0] === w) wreel = reel; fin[reel] = 1; }
    fin[wreel] = total;
    battle = { winner: w, total, reel: wreel };
  }
  const wins = []; let x = 0;
  LINES.forEach((ln, li) => {
    const s0 = g[ln[0]];
    if (!PAY[s0]) return;
    let n = 1, m = 1; const c = [ln[0]];
    for (let reel = 1; reel < 5; reel++) {
      const s = g[reel * 5 + ln[reel]];
      if (s === s0) n++; else if (s === 'W') { n++; m *= fin[reel]; } else break;
      c.push(reel * 5 + ln[reel]);
    }
    if (n >= 3) { const lx = PAY[s0][n - 3] * m; x += lx; wins.push({ line: li + 1, s: s0, n, mult: m > 1 ? m : 0, x: lx, cells: c }); }
  });
  const sc = g.filter((s) => s === 'S').length;
  return { grid: g, heroes: hj, battle, final: fin, stickyOut: heroes.slice(), wins, x: Math.round(x * 1e6) / 1e6, sc };
}

const randCells = (R) => Array.from({ length: 25 }, () => pick(R));
const scatterX = (sc) => (sc >= 5 ? 20 : sc === 4 ? 5 : sc === 3 ? 2 : 0);

/** Szuka siatki spełniającej warunek (deterministycznie). */
function find(seed, make, ok, tries = 200000) {
  const R = rng(seed);
  for (let i = 0; i < tries; i++) { const sp = make(R); if (ok(sp)) return sp; }
  throw new Error('debug: nie znaleziono przykładu');
}
const noS = (sp) => sp.sc < 3;

/** Bonus: kolejne darmowe spiny w kształcie kasyno.nv_spin + pola z dk_nvp_spin (left, retrig, sumX, cum). */
function freeSpins(R, side, { start = 0, retrigAt = -1, toCap = false, startTot = 0 }) {
  const out = []; let left = 10, sumX = 0, tot = startTot, k = 0;
  let sticky = side === 'chybice' ? [null, null, null, null, null] : null;
  while (left > 0 && tot < 10000) {
    left--;
    const heroes = [null, null, null, null, null];
    for (let r = 1; r <= 3; r++) {
      if (sticky && sticky[r]) heroes[r] = sticky[r];
      else if (R() < (toCap ? 0.45 : side === 'drezdenko' ? 0.21 : 0.025)) heroes[r] = (R() < 0.5 ? 'D' : 'C') + [2, 3, 4, 5][Math.floor(R() * 4)];
    }
    let cells = randCells(R);
    if (toCap) cells = cells.map((s) => (s === 'S' ? 'h1' : R() < 0.4 ? 'h1' : s));
    if (k === retrigAt) { cells = cells.map((s) => (s === 'S' ? 'l4' : s)); [0, 7, 24].forEach((i) => { cells[i] = 'S'; }); }
    else cells = cells.map((s) => (s === 'S' ? 'l3' : s));
    const sp = evalSpin(cells, heroes, side);
    if (sticky) sp.stickyOut.forEach((x, i) => { if (x) sticky[i] = x; });
    if (sp.sc >= 3) left += 5;
    sumX += sp.x; tot += sp.x;
    out.push({ ...sp, left, retrig: sp.sc >= 3, sumX: Math.round(sumX * 1e6) / 1e6, cum: Math.min(tot, 10000) });
    k++;
    if (k > 60) break;
  }
  return { spins: out, tot: Math.min(tot, 10000), capped: tot >= 10000, freeX: sumX };
}

/** Scenariusze do wyboru w panelu. */
export const SCENARIOS = {
  lose: 'Bez wygranej',
  small: 'Wygrana ≤ stawka (bez świętowania)',
  win: 'Zwykła wygrana',
  tension: 'Napięcie: 2× BITKA, brak trzeciej',
  wild: 'Dziki bęben żula',
  battle: 'Walka – wygrywa moja strona',
  battleLose: 'Walka – wygrywa przeciwnik',
  duza: 'Duża wygrana (≥15×)',
  mega: 'Mega wygrana (≥40×)',
  epicka: 'Epicka wygrana (≥100×)',
  diabelska: 'Diabelska wygrana (≥500×)',
  bonus: 'Wejście w bonus (3× BITKA)',
  retrigger: 'Bonus z retriggerem (+5)',
  buy: 'Kupiona bitka',
  max: 'MAX WIN 10 000×',
};

/**
 * Buduje sztuczną odpowiedź serwera dla scenariusza.
 * Zwraca { first: odpowiedź jak z dk_nvp_spin, free: [odpowiedzi jak z dk_slot_bonus_next] }.
 */
export function build(name, { bet, side, user }) {
  if (!allowed()) throw new Error('debug: niedostępny');
  const other = side === 'drezdenko' ? 'C' : 'D', mine = side === 'drezdenko' ? 'D' : 'C';
  const plain = (R) => evalSpin(randCells(R), [null, null, null, null, null], side);
  const withHeroes = (hs) => (R) => evalSpin(randCells(R), hs, side);
  const big = (R) => {
    const hs = [null, null, null, null, null];
    for (let r = 1; r <= 3; r++) if (R() < 0.55) hs[r] = mine + [2, 3, 5, 10, 25][Math.floor(R() * 5)];
    const cells = randCells(R).map((s) => (R() < 0.35 ? 'h1' : s));
    return evalSpin(cells, hs, side);
  };
  let base = null, pending = false, buy = false, fs = null;
  const xr = (lo, hi) => (sp) => noS(sp) && sp.x >= lo && sp.x < hi;
  switch (name) {
    case 'lose': base = find(1, plain, (sp) => sp.x === 0 && sp.sc < 2); break;
    case 'small': base = find(2, plain, (sp) => noS(sp) && sp.x > 0.15 && sp.x <= 0.9); break;
    case 'win': base = find(3, plain, xr(2, 8)); break;
    case 'tension': base = find(4, (R) => { const c = randCells(R).map((s) => (s === 'S' ? 'l2' : s)); c[1] = 'S'; c[8] = 'S'; return evalSpin(c, [null, null, null, null, null], side); }, (sp) => sp.sc === 2); break;
    case 'wild': base = find(5, withHeroes([null, null, mine + '3', null, null]), (sp) => noS(sp) && sp.x >= 1 && sp.x < 12); break;
    case 'battle': base = find(6, (R) => evalSpin(randCells(R), [null, 'D2', 'C5', 'D3', null], side, mine), (sp) => noS(sp) && sp.x > 0); break;
    case 'battleLose': base = find(7, (R) => evalSpin(randCells(R), [null, 'C3', 'D2', 'C2', null], side, other), (sp) => noS(sp) && sp.x > 0); break;
    case 'duza': base = find(8, big, xr(15, 40)); break;
    case 'mega': base = find(9, big, xr(40, 100)); break;
    case 'epicka': base = find(10, big, xr(100, 500)); break;
    case 'diabelska': base = find(11, big, xr(500, 10000)); break;
    case 'bonus': case 'retrigger': case 'max':
      base = find(12, (R) => { const c = randCells(R).map((s) => (s === 'S' ? 'l1' : s)); c[2] = 'S'; c[11] = 'S'; c[23] = 'S'; return evalSpin(c, [null, null, null, null, null], side); }, (sp) => sp.sc === 3);
      pending = true; break;
    case 'buy': pending = true; buy = true; break;
    default: throw new Error('debug: nieznany scenariusz ' + name);
  }
  const cost = buy ? bet * 100 : bet;
  const bx = base ? base.x : 0, scx = base ? scatterX(base.sc) : 0;
  const summary = { side, bet, cost, buy, base, baseX: bx, scatterX: scx, fsStart: 10 };
  if (!pending) {
    const tot = bx + scx, payout = Math.floor(bet * tot);
    return { first: { ...summary, freeX: 0, totalX: tot, capped: false, payout, free: [], pending: false, user: { ...user } }, free: [] };
  }
  let seed = name === 'max' ? 99 : name === 'retrigger' ? 77 : 55;
  do fs = freeSpins(rng(seed++), side, { retrigAt: name === 'retrigger' ? 3 : -1, toCap: name === 'max', startTot: bx + scx });
  while (name === 'max' && !fs.capped && seed < 400);
  const totalX = Math.min(bx + scx + fs.freeX, 10000), capped = fs.capped || bx + scx + fs.freeX >= 10000;
  const payout = Math.floor(bet * totalX), basepay = Math.min(Math.floor(bet * (bx + scx)), payout);
  const final = { ...summary, freeX: fs.freeX, totalX, capped, payout };
  let credited = basepay;
  const free = fs.spins.map((sp, i) => {
    const done = i === fs.spins.length - 1;
    const target = done ? payout : Math.min(payout, Math.floor(bet * sp.cum));
    const added = Math.max(0, target - credited); credited = Math.max(credited, target);
    return { spin: sp, step: i + 1, done, added, final: done ? final : null, user: { ...user } };
  });
  return { first: { ...summary, free: [], pending: true, payout: basepay, user: { ...user } }, free };
}

/** Jedna linijka opisu zdarzenia sekwencera (log w panelu DEBUG). */
export function describe(e) {
  const h = (l) => l.map((x) => `b${x.reel + 1}:${x.who}×${x.mult}`).join(' ');
  switch (e.type) {
    case 'spinStart': return e.free ? `— darmowy spin ${e.free.index + 1}/${e.free.total}` : '— spin';
    case 'reels': return `reels  żule[${h(e.heroes)}]${e.keep.length ? ' zostają[' + e.keep.map((r) => 'b' + (r + 1)) + ']' : ''}${e.tension.length ? ' napięcie[' + e.tension.map((r) => 'b' + (r + 1)) + ']' : ''}`;
    case 'wilds': return `wilds  ${h(e.list)}`;
    case 'battle': return `battle wygrywa ${e.winner} (b${e.reel + 1}) ×${e.start} → ×${e.total}; ciosy: ${h(e.hits)}`;
    case 'lineWins': return `lines  ${e.wins.length} lin., ${e.x}× = ${e.amount / 100} ŻK`;
    case 'scatter': return `scatter ${e.count}× BITKA = ${e.x}× (${e.amount / 100} ŻK)`;
    case 'noWin': return 'noWin';
    case 'bonusIntro': return `bonusIntro ${e.fsStart} spinów${e.buy ? ' (kupiony)' : ''}`;
    case 'bonusTotal': return `bonusTotal ${e.sumX}× = ${e.amount / 100} ŻK`;
    case 'retrigger': return `retrigger +${e.add} (zostało ${e.left})`;
    case 'bonusEnd': return `bonusEnd ${e.freeX}× = ${e.amount / 100} ŻK`;
    case 'result': return `RESULT wypłata ${e.payout / 100} ŻK = ${Math.round(e.x * 100) / 100}× stawki → próg: ${e.tier}${e.capped ? ' (MAX)' : ''}`;
    default: return e.type;
  }
}
