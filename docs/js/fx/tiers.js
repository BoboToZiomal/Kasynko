/* Diabełskie Kasyno – wspólne progi wygranych dla całej strony (czysta logika, bez DOM i three.js – testowana w node).
   Próg liczony WYŁĄCZNIE z kwot, które zwrócił serwer (wypłata, stawka, koszt rundy) – nic tu nie losuje.
   - wypłata ≤ koszt (strata albo zwrot stawki) → 'none': żadnego świętowania
   - wypłata > koszt, ale < 15× stawki → 'small': zwykła wygrana, intensywność rośnie z mnożnikiem
   - Duża ≥ 15× · Mega ≥ 40× · Epicka ≥ 100× · Diabelska ≥ 500× · MAX (maksymalna wygrana gry) */

/** Od najwyższego. min – mnożnik stawki; color – kolor napisu i promieni; fw – kolory fajerwerków. */
export const TIERS = [
  { id: 'max', min: 10000, name: 'MAKSYMALNA WYGRANA', word: 'MAKSYMALNA', color: '#fff3b0', fw: ['#fff3b0', '#5ab4ff', '#ff5a8a', '#4cd964', '#d466ff', '#ffd23d'] },
  { id: 'diabelska', min: 500, name: 'DIABELSKA WYGRANA', word: 'DIABELSKA', color: '#ff3b3b', fw: ['#ff3b3b', '#ff9a1e', '#ffd23d'] },
  { id: 'epicka', min: 100, name: 'EPICKA WYGRANA', word: 'EPICKA', color: '#d466ff', fw: ['#d466ff', '#5ab4ff', '#ffd23d'] },
  { id: 'mega', min: 40, name: 'MEGA WYGRANA', word: 'MEGA', color: '#ff9a1e', fw: ['#ff9a1e', '#ffd23d', '#ff5a8a'] },
  { id: 'duza', min: 15, name: 'DUŻA WYGRANA', word: 'DUŻA', color: '#ffc83a', fw: ['#ffd23d', '#fff1b8'] },
];
/** Kolejność progów od najniższego (do nabijania licznika przez kolejne progi). */
export const ORDER = ['duza', 'mega', 'epicka', 'diabelska', 'max'];
export const tierById = (id) => TIERS.find((t) => t.id === id) || null;

/**
 * Próg wygranej. payout/bet/cost w groszach (tak jak z serwera); cost – koszt rundy (domyślnie stawka).
 * capped – serwer zgłosił maksymalną wygraną gry (limit); maxX – maksymalny mnożnik gry, jeśli ma go osiągnąć wprost.
 */
export function tierOf(payout, bet, cost = bet, { capped = false, maxX = 0 } = {}) {
  payout = Number(payout); bet = Number(bet); cost = Number(cost);
  if (!(payout > cost) || !(bet > 0)) return 'none';
  const x = payout / bet;
  if (capped || (maxX > 0 && x >= maxX)) return 'max';
  for (const t of TIERS) if (x >= t.min) return t.id;          // od najwyższego (MAX: 10 000×, jeśli gra nie podała swojego maksimum)
  return 'small';
}
/** Progi, przez które przechodzi licznik wielkiej wygranej (od Dużej do docelowego). */
export function tierSteps(tier) {
  const i = ORDER.indexOf(tier);
  return i < 0 ? [] : ORDER.slice(0, i + 1).map(tierById);
}
/** Indeks progu (0 = Duża … 4 = MAX), -1 dla 'small'/'none'. */
export const tierIndex = (tier) => ORDER.indexOf(tier);

/**
 * Intensywność efektów 0…1 rosnąca z mnożnikiem (skala logarytmiczna): ×1 → 0, ×2 → ~0,11, ×15 → ~0,44, ×500 → 1.
 * Dla wypłaty ≤ koszt zawsze 0 – przegrana i zwrot stawki niczego nie świętują.
 */
export function intensity(payout, bet, cost = bet) {
  payout = Number(payout); bet = Number(bet); cost = Number(cost);
  if (!(payout > cost) || !(bet > 0)) return 0;
  const x = payout / bet;
  return Math.max(0.03, Math.min(1, Math.log(x) / Math.log(500)));
}

/**
 * Ile monet/żetonów pokazać przy wygranej (przy pełnej jakości; słabsze urządzenia mnożą to przez swój współczynnik,
 * a pule InstancedMesh i tak ograniczają liczbę naraz). Skala logarytmiczna mnożnika:
 * ×2 → 4 · ×10 → 13 · ×100 → 100 · ×1000 → 600 (deszcz na cały ekran) · ×10 000 → 640 (sufit).
 * Wypłata ≤ koszt → 0: przegrana i zwrot stawki nie sypią monetami.
 */
const COIN_PTS = [[2, 4], [10, 13], [100, 100], [1000, 600], [10000, 640]];
export function coinsFor(payout, bet, cost = bet) {
  payout = Number(payout); bet = Number(bet); cost = Number(cost);
  if (!(payout > cost) || !(bet > 0)) return 0;
  const x = payout / bet;
  if (x <= 2) return Math.max(1, Math.round(4 * Math.log2(Math.max(1, x))));
  for (let i = 1; i < COIN_PTS.length; i++) {
    const [x0, n0] = COIN_PTS[i - 1], [x1, n1] = COIN_PTS[i];
    if (x <= x1) return Math.round(n0 * Math.pow(n1 / n0, Math.log(x / x0) / Math.log(x1 / x0)));
  }
  return COIN_PTS[COIN_PTS.length - 1][1];
}
