'use strict';
// Baza danych: wbudowany w Node.js SQLite (node:sqlite) – bez zewnętrznych zależności.
// Wszystkie kwoty trzymamy jako liczby całkowite w setnych częściach żetonu (1 ŻK = 100).

const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(process.env.DB_FILE || path.join(DATA_DIR, 'kasynko.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  username    TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash   TEXT NOT NULL,
  is_admin    INTEGER NOT NULL DEFAULT 0,
  is_blocked  INTEGER NOT NULL DEFAULT 0,
  balance     INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  wagered     INTEGER NOT NULL DEFAULT 0,
  won         INTEGER NOT NULL DEFAULT 0,
  last_bonus  INTEGER NOT NULL DEFAULT 0,
  last_seen   INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type          TEXT NOT NULL,          -- bet | win | admin | bonus | start
  amount        INTEGER NOT NULL,       -- dodatnie = wpływ, ujemne = wypływ
  balance_after INTEGER NOT NULL,
  game          TEXT,
  note          TEXT,
  admin_id      INTEGER,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tx_user ON transactions(user_id, id DESC);

CREATE TABLE IF NOT EXISTS bets (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game        TEXT NOT NULL,
  bet         INTEGER NOT NULL,
  payout      INTEGER NOT NULL,
  details     TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bets_user ON bets(user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_bets_time ON bets(created_at);

CREATE TABLE IF NOT EXISTS blackjack_games (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  state       TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

// Domyślne ustawienia (admin może je zmienić w panelu).
const DEFAULT_SETTINGS = {
  startBalance: 100,      // ŻK na start dla nowego konta
  dailyBonus: 10,         // ŻK darmowego bonusu co 24h (0 = wyłączony)
  minBet: 0.5,            // ŻK
  maxBet: 1000,           // ŻK
  registrationOpen: true, // czy można zakładać nowe konta
  chipValuePln: 0.5,      // umowna wartość 1 ŻK w zł (tylko do wyświetlania)
};

function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    if (r.key in DEFAULT_SETTINGS) s[r.key] = JSON.parse(r.value);
  }
  return s;
}

function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

// Transakcje SQL. Zagnieżdżone wywołania dołączają do zewnętrznej transakcji.
let txDepth = 0;
function tx(fn) {
  if (txDepth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  txDepth++;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    txDepth--;
  }
}

module.exports = { db, tx, getSettings, setSetting, DEFAULT_SETTINGS };
