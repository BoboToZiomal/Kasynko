'use strict';
// Operacje na saldzie. Każda zmiana salda zostawia wpis w tabeli transactions.

const { db, getSettings } = require('./db');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Zamienia kwotę w ŻK (np. 12.5) na setne części żetonu (1250). */
function toCents(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new HttpError(400, 'Nieprawidłowa kwota');
  return Math.round(n * 100);
}

function getBalance(userId) {
  const row = db.prepare('SELECT balance FROM users WHERE id = ?').get(userId);
  if (!row) throw new HttpError(404, 'Nie ma takiego użytkownika');
  return row.balance;
}

function logTx(userId, type, amount, game, note, adminId) {
  const balanceAfter = getBalance(userId);
  db.prepare(`INSERT INTO transactions(user_id, type, amount, balance_after, game, note, admin_id, created_at)
              VALUES(?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(userId, type, amount, balanceAfter, game ?? null, note ?? null, adminId ?? null, Date.now());
  return balanceAfter;
}

/** Sprawdza, czy stawka mieści się w limitach ustawionych przez admina. */
function validateStake(cents) {
  const s = getSettings();
  if (!Number.isInteger(cents) || cents <= 0) throw new HttpError(400, 'Stawka musi być większa od zera');
  if (cents < Math.round(s.minBet * 100)) throw new HttpError(400, `Minimalna stawka to ${s.minBet} ŻK`);
  if (cents > Math.round(s.maxBet * 100)) throw new HttpError(400, `Maksymalna stawka to ${s.maxBet} ŻK`);
}

/** Pobiera stawkę z konta gracza. Musi być wywołane wewnątrz tx(). */
function takeBet(userId, cents, game) {
  const r = db.prepare('UPDATE users SET balance = balance - ?, wagered = wagered + ? WHERE id = ? AND balance >= ?')
    .run(cents, cents, userId, cents);
  if (r.changes !== 1) throw new HttpError(400, 'Masz za mało żetonów');
  return logTx(userId, 'bet', -cents, game);
}

/** Wypłaca wygraną na konto gracza. Musi być wywołane wewnątrz tx(). */
function payWin(userId, cents, game) {
  if (cents <= 0) return getBalance(userId);
  db.prepare('UPDATE users SET balance = balance + ?, won = won + ? WHERE id = ?').run(cents, cents, userId);
  return logTx(userId, 'win', cents, game);
}

/** Zapisuje rozegraną rundę do historii zakładów. */
function recordBet(userId, game, betCents, payoutCents, details) {
  db.prepare('INSERT INTO bets(user_id, game, bet, payout, details, created_at) VALUES(?, ?, ?, ?, ?, ?)')
    .run(userId, game, betCents, payoutCents, JSON.stringify(details ?? {}), Date.now());
}

/** Dowolna korekta salda (admin, bonus). Kwota może być ujemna. */
function adjust(userId, cents, type, note, adminId) {
  const r = db.prepare('UPDATE users SET balance = balance + ? WHERE id = ? AND balance + ? >= 0')
    .run(cents, userId, cents);
  if (r.changes !== 1) throw new HttpError(400, 'Saldo nie może spaść poniżej zera');
  return logTx(userId, type, cents, null, note, adminId);
}

module.exports = { HttpError, toCents, getBalance, validateStake, takeBet, payWin, recordBet, adjust };
