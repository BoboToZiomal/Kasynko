'use strict';
// Kości: losujemy liczbę 0.00–99.99, gracz obstawia "poniżej" lub "powyżej" progu.
// Przewaga kasyna 1%.

const { randInt } = require('../rng');
const { HttpError } = require('../wallet');

const HOUSE_EDGE = 0.01;

function params(target, mode) {
  const t = Math.round(Number(target) * 100) / 100;
  if (!Number.isFinite(t) || t < 2 || t > 98) throw new HttpError(400, 'Próg musi być w zakresie 2–98');
  if (mode !== 'under' && mode !== 'over') throw new HttpError(400, 'Wybierz: poniżej lub powyżej');
  // 10000 możliwych wyników (0.00 … 99.99)
  const winning = mode === 'under' ? Math.round(t * 100) : 9999 - Math.round(t * 100);
  const chance = winning / 100; // w procentach
  const multiplier = Math.floor(((1 - HOUSE_EDGE) * 100 / chance) * 10000) / 10000;
  return { target: t, mode, chance, multiplier };
}

function roll(betCents, target, mode) {
  const p = params(target, mode);
  const value = randInt(0, 10000) / 100;
  const won = p.mode === 'under' ? value < p.target : value > p.target;
  const payout = won ? Math.floor(betCents * p.multiplier) : 0;
  return { ...p, roll: value, won, payout };
}

module.exports = { roll, params };
