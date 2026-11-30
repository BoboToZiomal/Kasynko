'use strict';
// Automat 3-bębnowy z jedną linią wygrywającą (środkowy rząd). RTP ≈ 96,6%.

const { randInt } = require('../rng');

// [symbol, waga na bębnie, mnożnik za trzy jednakowe]
const SYMBOLS = [
  ['cherry', 8, 10],
  ['lemon', 7, 15],
  ['grape', 6, 20],
  ['bell', 4, 50],
  ['star', 3, 100],
  ['diamond', 2, 250],
  ['seven', 1, 1000],
];
const TWO_CHERRIES = 1.2; // dokładnie dwie wiśnie na linii
const TOTAL_WEIGHT = SYMBOLS.reduce((a, s) => a + s[1], 0);

function pick() {
  let r = randInt(0, TOTAL_WEIGHT);
  for (const [name, w] of SYMBOLS) {
    if (r < w) return name;
    r -= w;
  }
  return SYMBOLS[0][0];
}

function evaluate(line) {
  const [a, b, c] = line;
  if (a === b && b === c) return SYMBOLS.find((s) => s[0] === a)[2];
  const cherries = line.filter((s) => s === 'cherry').length;
  if (cherries === 2) return TWO_CHERRIES;
  return 0;
}

function spin(betCents) {
  // grid[bęben][wiersz]; wiersz 1 = linia wygrywająca
  const grid = [0, 1, 2].map(() => [pick(), pick(), pick()]);
  const line = grid.map((reel) => reel[1]);
  const multiplier = evaluate(line);
  const payout = Math.floor(betCents * multiplier);
  return { grid, line, multiplier, payout, won: payout > 0 };
}

const PAYTABLE = [
  ...SYMBOLS.map(([name, , mult]) => ({ combo: [name, name, name], multiplier: mult })).reverse(),
  { combo: ['cherry', 'cherry', 'any'], multiplier: TWO_CHERRIES },
];

module.exports = { spin, PAYTABLE };
