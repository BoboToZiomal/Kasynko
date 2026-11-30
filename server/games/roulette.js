'use strict';
// Ruletka europejska (jedno zero, 37 pól).

const { randInt } = require('../rng');
const { HttpError } = require('../wallet');

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const WHEEL_ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];

// Mnożnik wygranej (bez zwrotu stawki) dla każdego typu zakładu.
const PAYOUTS = { straight: 35, red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1, dozen: 2, column: 2 };

function colorOf(n) {
  if (n === 0) return 'green';
  return RED.has(n) ? 'red' : 'black';
}

function wins(bet, n) {
  switch (bet.type) {
    case 'straight': return n === bet.value;
    case 'red': return n !== 0 && RED.has(n);
    case 'black': return n !== 0 && !RED.has(n);
    case 'odd': return n !== 0 && n % 2 === 1;
    case 'even': return n !== 0 && n % 2 === 0;
    case 'low': return n >= 1 && n <= 18;
    case 'high': return n >= 19 && n <= 36;
    case 'dozen': return n !== 0 && Math.ceil(n / 12) === bet.value;
    case 'column': return n !== 0 && ((n - 1) % 3) + 1 === bet.value;
    default: return false;
  }
}

/** Sprawdza i normalizuje listę zakładów przysłaną przez klienta. */
function normalizeBets(raw, toCents) {
  if (!Array.isArray(raw) || raw.length === 0) throw new HttpError(400, 'Postaw przynajmniej jeden zakład');
  if (raw.length > 200) throw new HttpError(400, 'Za dużo zakładów naraz');
  return raw.map((b) => {
    const type = String(b?.type);
    if (!(type in PAYOUTS)) throw new HttpError(400, 'Nieznany typ zakładu');
    let value = null;
    if (type === 'straight') {
      value = Number(b.value);
      if (!Number.isInteger(value) || value < 0 || value > 36) throw new HttpError(400, 'Nieprawidłowy numer');
    } else if (type === 'dozen' || type === 'column') {
      value = Number(b.value);
      if (![1, 2, 3].includes(value)) throw new HttpError(400, 'Nieprawidłowy zakład');
    }
    const amount = toCents(b.amount);
    if (amount <= 0) throw new HttpError(400, 'Kwota zakładu musi być dodatnia');
    return { type, value, amount };
  });
}

function spin(bets) {
  const number = WHEEL_ORDER[randInt(0, 37)];
  let payout = 0;
  const results = bets.map((b) => {
    const won = wins(b, number);
    const p = won ? b.amount * (PAYOUTS[b.type] + 1) : 0;
    payout += p;
    return { ...b, won, payout: p };
  });
  return { number, color: colorOf(number), payout, results };
}

module.exports = { spin, normalizeBets, colorOf, WHEEL_ORDER, PAYOUTS };
