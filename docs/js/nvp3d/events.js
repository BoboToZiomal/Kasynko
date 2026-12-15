/* Drezdenko kontra Chybice – SEKWENCER, część 1: wynik z serwera → kolejka zdarzeń animacji.
   To jest granica „serwer → prezentacja”: funkcje tutaj tylko PRZEPISUJĄ pola odpowiedzi dk_nvp_spin
   i dk_slot_bonus_next na zdarzenia. Nic tu nie losuje i nie liczy wypłat – kwoty, mnożniki, zwycięzca walki
   i liczba spinów pochodzą wyłącznie z serwera. Jedyne „obliczenia” to czysto wizualne decyzje
   (np. na którym bębnie budować napięcie, który próg wielkiej wygranej pokazać). */

/** Progi wielkich wygranych (× stawka). Pokazujemy je tylko, gdy wypłata > koszt spinu. */
export const TIERS = [
  { id: 'max', min: 10000, name: 'MAKSYMALNA WYGRANA' },
  { id: 'diabelska', min: 500, name: 'DIABELSKA WYGRANA' },
  { id: 'epicka', min: 100, name: 'EPICKA WYGRANA' },
  { id: 'mega', min: 40, name: 'MEGA WYGRANA' },
  { id: 'duza', min: 15, name: 'DUŻA WYGRANA' },
];
/**
 * Próg wygranej. payout/bet/cost w groszach (tak jak z serwera).
 * - wypłata ≤ koszt (strata albo zwrot) → 'none': żadnego świętowania, tylko cicha informacja o kwocie
 * - wypłata > koszt, ale < 15× stawki → 'small': zwykła wygrana
 */
export function tierOf(payout, bet, cost = bet, capped = false) {
  if (!(payout > cost)) return 'none';
  if (capped) return 'max';
  const x = payout / bet;
  for (const t of TIERS) if (x >= t.min) return t.id;
  return 'small';
}
/** Progi, przez które przechodzi licznik big win (od najniższego do docelowego) – do nabijania kwoty. */
export function tierSteps(tier) {
  const order = ['duza', 'mega', 'epicka', 'diabelska', 'max'];
  const i = order.indexOf(tier);
  return i < 0 ? [] : order.slice(0, i + 1).map((id) => TIERS.find((t) => t.id === id));
}

const COUNT_S = (cells) => cells.reduce((a, s) => a + (s === 'S' ? 1 : 0), 0);
/**
 * Bębny z „napięciem”: zatrzymują się wolniej, gdy na wcześniejszych bębnach są już 2 znaki BITKA
 * (brakuje 1 do bonusu). Liczone z gotowej siatki z serwera – nie zmienia wyniku, tylko tempo animacji.
 */
export function tensionReels(grid, keep = []) {
  const out = [];
  let s = 0;
  for (let r = 0; r < 5; r++) {
    if (s >= 2 && !keep.includes(r)) out.push(r);
    s += COUNT_S(grid.slice(r * 5, r * 5 + 5));
  }
  return out;
}

/** Bębny żuli spinu w kolejności bębnów: [{reel, who:'D'|'C', mult}] – mnożniki sprzed walki. */
const heroList = (sp) => (sp.heroes || []).map((h) => ({ reel: h.reel, who: h.who, mult: h.mult }));

/**
 * Walka: zwycięzca (z serwera) zbiera mnożniki wszystkich pozostałych bębnów żuli na swój pierwszy bęben
 * (battle.reel). Kolejność „ciosów” = kolejność bębnów. total z serwera = iloczyn wszystkich mnożników.
 */
function battleOf(sp) {
  if (!sp.battle) return null;
  const heroes = heroList(sp);
  const champ = heroes.find((h) => h.reel === sp.battle.reel);
  return {
    winner: sp.battle.winner, reel: sp.battle.reel, total: sp.battle.total, start: champ ? champ.mult : 1,
    fighters: heroes,
    hits: heroes.filter((h) => h.reel !== sp.battle.reel),   // te mnożniki lecą do zwycięzcy
  };
}

/** Zdarzenia jednego spinu (bazowego albo darmowego). keep = bębny żuli, które zostają (Chybice w bonusie). */
function spinEvents(sp, { bet, free = null, keep = [], quiet = false }) {
  const ev = [];
  const heroes = heroList(sp);
  ev.push({ type: 'spinStart', free });
  ev.push({ type: 'reels', grid: sp.grid, heroes, keep, tension: tensionReels(sp.grid, keep) });
  const fresh = heroes.filter((h) => !keep.includes(h.reel));   // bębny, które zostały z poprzednich spinów, już „wskoczyły”
  if (fresh.length) ev.push({ type: 'wilds', list: fresh });
  const battle = battleOf(sp);
  if (battle) ev.push({ type: 'battle', ...battle });
  // quiet: wygrana z linii nie przekracza kosztu spinu (w rzeczywistości strata albo zwrot) – linie bez świętowania
  if (sp.wins && sp.wins.length) ev.push({ type: 'lineWins', wins: sp.wins, x: Number(sp.x), bet, amount: Math.floor(bet * Number(sp.x)), quiet });
  return ev;
}

/** Wynik bazowy dk_nvp_spin → zdarzenia (do momentu wejścia w bonus albo końca rundy). */
export function fromBase(r) {
  const ev = [];
  if (r.base) {
    ev.push(...spinEvents(r.base, { bet: r.bet, quiet: !r.pending && !(Number(r.payout || 0) > Number(r.cost || r.bet)) }));
    const sc = Number(r.base.sc || 0);
    if (Number(r.scatterX) > 0) {
      ev.push({ type: 'scatter', count: sc, x: Number(r.scatterX), bet: r.bet, amount: Math.floor(r.bet * Number(r.scatterX)),
        cells: r.base.grid.map((s, i) => (s === 'S' ? i : -1)).filter((i) => i >= 0) });
    }
    if (!r.base.wins.length && !(Number(r.scatterX) > 0)) ev.push({ type: 'noWin' });
  }
  if (r.pending) ev.push({ type: 'bonusIntro', fsStart: r.fsStart, buy: !!r.buy, side: r.side, resumed: false });
  else ev.push(resultEvent(r));
  return ev;
}

/**
 * Darmowy spin (odpowiedź dk_slot_bonus_next) → zdarzenia.
 * k – numer spinu od 0, sticky – bębny żuli, które zostały z poprzednich spinów (Chybice), bet – stawka bonusu.
 */
export function fromFree(n, { k, bet, sticky = null }) {
  const sp = n.spin;
  const keep = sticky ? sticky.map((x, i) => (x ? i : -1)).filter((i) => i >= 0) : [];
  // licznik spinów: przed animacją retriggera pokazujemy stan sprzed +5 (sp.left z serwera już je zawiera)
  const total = k + 1 + Number(sp.left), add = sp.retrig ? 5 : 0;
  const ev = spinEvents(sp, { bet, free: { index: k, total: total - add }, keep });
  if (!sp.wins.length) ev.push({ type: 'noWin', free: true });
  ev.push({ type: 'bonusTotal', sumX: Number(sp.sumX), amount: Math.floor(bet * Number(sp.sumX)), bet });
  if (sp.retrig) ev.push({ type: 'retrigger', add, left: Number(sp.left), total, cells: sp.grid.map((s, i) => (s === 'S' ? i : -1)).filter((i) => i >= 0) });
  if (n.done) {
    const res = resultEvent({ ...n.final, user: n.user, hadFree: true });
    ev.push({ type: 'bonusEnd', freeX: Number(n.final.freeX), amount: Math.floor(n.final.bet * Number(n.final.freeX)), bet: Number(n.final.bet), spins: k + 1, tier: res.tier });
    ev.push(res);
  }
  return ev;
}

/** Koniec rundy: kwota i próg wygranej (dla kupionego bonusu koszt = 100× stawki). */
export function resultEvent(r) {
  const cost = Number(r.cost || r.bet), payout = Number(r.payout || 0), bet = Number(r.bet);
  return { type: 'result', payout, bet, cost, capped: !!r.capped, buy: !!r.buy, x: payout / bet,
    tier: tierOf(payout, bet, cost, !!r.capped), hadFree: !!r.hadFree };
}
