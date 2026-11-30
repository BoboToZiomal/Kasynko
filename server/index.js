'use strict';

const path = require('path');
const express = require('express');
const { db, tx, getSettings, setSetting, DEFAULT_SETTINGS } = require('./db');
const wallet = require('./wallet');
const auth = require('./auth');
const roulette = require('./games/roulette');
const dice = require('./games/dice');
const slots = require('./games/slots');
const blackjack = require('./games/blackjack');

const { HttpError, toCents } = wallet;
const PORT = Number(process.env.PORT) || 3000;

// ───────────────────────── poziomy VIP (wg łącznie postawionych ŻK) ─────────────────────────
const VIP_LEVELS = [
  { name: 'Brąz', from: 0 },
  { name: 'Srebro', from: 1_000 },
  { name: 'Złoto', from: 5_000 },
  { name: 'Platyna', from: 25_000 },
  { name: 'Diament', from: 100_000 },
];
function vipOf(wageredCents) {
  const w = wageredCents / 100;
  let i = 0;
  while (i + 1 < VIP_LEVELS.length && w >= VIP_LEVELS[i + 1].from) i++;
  const cur = VIP_LEVELS[i];
  const next = VIP_LEVELS[i + 1] || null;
  const progress = next ? Math.min(100, ((w - cur.from) / (next.from - cur.from)) * 100) : 100;
  return { level: cur.name, next: next?.name ?? null, progress: Math.round(progress * 100) / 100 };
}

function publicUser(u) {
  const s = getSettings();
  const bonusAt = u.last_bonus + 864e5;
  return {
    id: u.id,
    username: u.username,
    balance: u.balance,
    isAdmin: !!u.is_admin,
    wagered: u.wagered,
    won: u.won,
    createdAt: u.created_at,
    vip: vipOf(u.wagered),
    bonus: { amount: Math.round(s.dailyBonus * 100), availableAt: s.dailyBonus > 0 ? Math.max(bonusAt, 0) : null },
  };
}

function freshUser(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

// ───────────────────────── tworzenie kont ─────────────────────────
function createUser(username, password, { isAdmin = false } = {}) {
  return tx(() => {
    const exists = db.prepare('SELECT 1 FROM users WHERE username = ?').get(username);
    if (exists) throw new HttpError(409, 'Taka nazwa użytkownika jest już zajęta');
    const first = db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0;
    const envAdmin = process.env.ADMIN_USERNAME && process.env.ADMIN_USERNAME.toLowerCase() === username.toLowerCase();
    const admin = isAdmin || first || envAdmin ? 1 : 0;
    const { lastInsertRowid } = db.prepare(
      'INSERT INTO users(username, pass_hash, is_admin, created_at, last_seen) VALUES(?, ?, ?, ?, ?)')
      .run(username, auth.hashPassword(password), admin, Date.now(), Date.now());
    const id = Number(lastInsertRowid);
    const start = Math.round(getSettings().startBalance * 100);
    if (start > 0) wallet.adjust(id, start, 'start', 'Żetony powitalne');
    return id;
  });
}

// Konto admina z zmiennych środowiskowych (przydatne przy hostingu).
if (process.env.ADMIN_USERNAME) {
  const u = db.prepare('SELECT id FROM users WHERE username = ?').get(process.env.ADMIN_USERNAME);
  if (u) db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(u.id);
  else if (process.env.ADMIN_PASSWORD) {
    createUser(auth.validateUsername(process.env.ADMIN_USERNAME), auth.validatePassword(process.env.ADMIN_PASSWORD), { isAdmin: true });
    console.log(`Utworzono konto administratora: ${process.env.ADMIN_USERNAME}`);
  }
}

// ───────────────────────── aplikacja ─────────────────────────
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '50kb' }));
app.use(auth.loadUser);

// Ochrona CSRF: zapytania zmieniające stan muszą być JSON-em (formularz z obcej strony tego nie wyśle).
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && !req.is('application/json')) return next(new HttpError(415, 'Oczekiwano JSON'));
  next();
});

const api = express.Router();
app.use('/api', api);

// ── autoryzacja ──
api.post('/auth/register', (req, res) => {
  const s = getSettings();
  const hasUsers = db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0;
  if (!s.registrationOpen && hasUsers) throw new HttpError(403, 'Rejestracja jest wyłączona przez administratora');
  const username = auth.validateUsername(req.body.username);
  const password = auth.validatePassword(req.body.password);
  const id = createUser(username, password);
  auth.setSessionCookie(req, res, auth.createSession(id));
  res.json({ user: publicUser(freshUser(id)) });
});

api.post('/auth/login', (req, res) => {
  auth.checkLoginRate(req.ip);
  const username = String(req.body.username ?? '').trim();
  const password = String(req.body.password ?? '');
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!u || !auth.verifyPassword(password, u.pass_hash)) {
    auth.noteLoginFailure(req.ip);
    throw new HttpError(401, 'Nieprawidłowa nazwa użytkownika lub hasło');
  }
  if (u.is_blocked) throw new HttpError(403, 'To konto zostało zablokowane przez administratora');
  auth.setSessionCookie(req, res, auth.createSession(u.id));
  res.json({ user: publicUser(u) });
});

api.post('/auth/logout', (req, res) => {
  if (req.sessionToken) db.prepare('DELETE FROM sessions WHERE token = ?').run(req.sessionToken);
  auth.clearSessionCookie(res);
  res.json({ ok: true });
});

// ── dane publiczne ──
api.get('/config', (req, res) => {
  const s = getSettings();
  res.json({
    minBet: s.minBet, maxBet: s.maxBet, chipValuePln: s.chipValuePln,
    registrationOpen: s.registrationOpen, dailyBonus: s.dailyBonus,
    vipLevels: VIP_LEVELS, slotsPaytable: slots.PAYTABLE,
  });
});

api.get('/me', (req, res) => {
  res.json({ user: req.user ? publicUser(req.user) : null });
});

api.get('/lobby', (req, res) => {
  const now = Date.now();
  const online = db.prepare('SELECT COUNT(*) AS n FROM users WHERE last_seen > ?').get(now - 5 * 60_000).n;
  const perGame = {};
  for (const r of db.prepare(`SELECT game, COUNT(DISTINCT user_id) AS players, COUNT(*) AS rounds
                              FROM bets WHERE created_at > ? GROUP BY game`).all(now - 864e5)) {
    perGame[r.game] = { players: r.players, rounds: r.rounds };
  }
  const wins = db.prepare(`SELECT b.id, u.username, b.game, b.bet, b.payout, b.created_at
                           FROM bets b JOIN users u ON u.id = b.user_id
                           WHERE b.payout > b.bet ORDER BY b.id DESC LIMIT 20`).all();
  const lastNumbers = db.prepare(`SELECT details FROM bets WHERE game = 'roulette' ORDER BY id DESC LIMIT 15`)
    .all().map((r) => JSON.parse(r.details).number);
  res.json({ online, perGame, wins, lastNumbers });
});

api.get('/leaderboard', (req, res) => {
  const richest = db.prepare(`SELECT username, balance, wagered FROM users WHERE is_blocked = 0
                              ORDER BY balance DESC LIMIT 20`).all();
  const biggestWins = db.prepare(`SELECT u.username, b.game, b.bet, b.payout, b.created_at
                                  FROM bets b JOIN users u ON u.id = b.user_id
                                  WHERE b.payout > b.bet ORDER BY (b.payout - b.bet) DESC LIMIT 20`).all();
  const topMultipliers = db.prepare(`SELECT u.username, b.game, b.bet, b.payout, b.created_at,
                                       CAST(b.payout AS REAL) / b.bet AS mult
                                     FROM bets b JOIN users u ON u.id = b.user_id
                                     WHERE b.payout > b.bet ORDER BY mult DESC LIMIT 20`).all();
  res.json({ richest, biggestWins, topMultipliers });
});

// ── konto gracza ──
api.get('/history', auth.requireAuth, (req, res) => {
  const bets = db.prepare(`SELECT id, game, bet, payout, details, created_at FROM bets
                           WHERE user_id = ? ORDER BY id DESC LIMIT 100`).all(req.user.id)
    .map((b) => ({ ...b, details: JSON.parse(b.details) }));
  const transactions = db.prepare(`SELECT id, type, amount, balance_after, game, note, created_at FROM transactions
                                   WHERE user_id = ? AND type NOT IN ('bet','win') ORDER BY id DESC LIMIT 50`).all(req.user.id);
  res.json({ bets, transactions });
});

api.post('/me/password', auth.requireAuth, (req, res) => {
  if (!auth.verifyPassword(String(req.body.oldPassword ?? ''), req.user.pass_hash)) {
    throw new HttpError(400, 'Obecne hasło jest nieprawidłowe');
  }
  const p = auth.validatePassword(req.body.newPassword);
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(auth.hashPassword(p), req.user.id);
  res.json({ ok: true });
});

api.post('/bonus/daily', auth.requireAuth, (req, res) => {
  const s = getSettings();
  const amount = Math.round(s.dailyBonus * 100);
  if (amount <= 0) throw new HttpError(400, 'Bonus dzienny jest wyłączony');
  tx(() => {
    const now = Date.now();
    const r = db.prepare('UPDATE users SET last_bonus = ? WHERE id = ? AND last_bonus <= ?').run(now, req.user.id, now - 864e5);
    if (r.changes !== 1) throw new HttpError(400, 'Bonus odebrany – wróć jutro!');
    wallet.adjust(req.user.id, amount, 'bonus', 'Bonus dzienny');
  });
  res.json({ user: publicUser(freshUser(req.user.id)), amount });
});

// ── gry ──
api.post('/games/roulette/spin', auth.requireAuth, (req, res) => {
  const bets = roulette.normalizeBets(req.body.bets, toCents);
  const total = bets.reduce((a, b) => a + b.amount, 0);
  wallet.validateStake(total);
  const result = tx(() => {
    wallet.takeBet(req.user.id, total, 'roulette');
    const r = roulette.spin(bets);
    wallet.payWin(req.user.id, r.payout, 'roulette');
    wallet.recordBet(req.user.id, 'roulette', total, r.payout, { number: r.number, color: r.color, bets });
    return r;
  });
  res.json({ ...result, bet: total, user: publicUser(freshUser(req.user.id)) });
});

api.post('/games/dice/roll', auth.requireAuth, (req, res) => {
  const bet = toCents(req.body.amount);
  wallet.validateStake(bet);
  const result = tx(() => {
    wallet.takeBet(req.user.id, bet, 'dice');
    const r = dice.roll(bet, req.body.target, req.body.mode);
    wallet.payWin(req.user.id, r.payout, 'dice');
    wallet.recordBet(req.user.id, 'dice', bet, r.payout, { roll: r.roll, target: r.target, mode: r.mode, multiplier: r.multiplier });
    return r;
  });
  res.json({ ...result, bet, user: publicUser(freshUser(req.user.id)) });
});

api.post('/games/slots/spin', auth.requireAuth, (req, res) => {
  const bet = toCents(req.body.amount);
  wallet.validateStake(bet);
  const result = tx(() => {
    wallet.takeBet(req.user.id, bet, 'slots');
    const r = slots.spin(bet);
    wallet.payWin(req.user.id, r.payout, 'slots');
    wallet.recordBet(req.user.id, 'slots', bet, r.payout, { line: r.line, multiplier: r.multiplier });
    return r;
  });
  res.json({ ...result, bet, user: publicUser(freshUser(req.user.id)) });
});

// Blackjack – stan rozdania trzymany na serwerze, więc gracz nie zobaczy zakrytej karty.
function loadBJ(userId) {
  const row = db.prepare('SELECT state FROM blackjack_games WHERE user_id = ?').get(userId);
  return row ? JSON.parse(row.state) : null;
}
function saveBJ(userId, state) {
  db.prepare(`INSERT INTO blackjack_games(user_id, state, updated_at) VALUES(?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`)
    .run(userId, JSON.stringify(state), Date.now());
}
function settleBJ(userId, state) {
  if (state.phase !== 'done' || state.settled) return;
  wallet.payWin(userId, state.payout, 'blackjack');
  wallet.recordBet(userId, 'blackjack', state.totalBet, state.payout, {
    dealer: state.dealer,
    hands: state.hands.map((h) => ({ cards: h.cards, bet: h.bet, result: h.result })),
  });
  state.settled = true;
}

api.get('/games/blackjack', auth.requireAuth, (req, res) => {
  res.json({ game: blackjack.publicView(loadBJ(req.user.id)) });
});

api.post('/games/blackjack/deal', auth.requireAuth, (req, res) => {
  const bet = toCents(req.body.amount);
  wallet.validateStake(bet);
  const state = tx(() => {
    const current = loadBJ(req.user.id);
    if (current && current.phase === 'player') throw new HttpError(400, 'Najpierw dokończ obecne rozdanie');
    wallet.takeBet(req.user.id, bet, 'blackjack');
    const s = blackjack.deal(bet);
    settleBJ(req.user.id, s);
    saveBJ(req.user.id, s);
    return s;
  });
  res.json({ game: blackjack.publicView(state), user: publicUser(freshUser(req.user.id)) });
});

api.post('/games/blackjack/action', auth.requireAuth, (req, res) => {
  const action = String(req.body.action);
  const state = tx(() => {
    const s = loadBJ(req.user.id);
    if (!s || s.phase !== 'player') throw new HttpError(400, 'Nie masz aktywnego rozdania');
    if (!blackjack.availableActions(s).includes(action)) throw new HttpError(400, 'Ta akcja nie jest teraz dostępna');
    const cost = blackjack.actionCost(s, action);
    if (cost > 0) wallet.takeBet(req.user.id, cost, 'blackjack');
    blackjack.apply(s, action);
    settleBJ(req.user.id, s);
    saveBJ(req.user.id, s);
    return s;
  });
  res.json({ game: blackjack.publicView(state), user: publicUser(freshUser(req.user.id)) });
});

// ───────────────────────── panel administratora ─────────────────────────
const admin = express.Router();
api.use('/admin', auth.requireAdmin, admin);

admin.get('/stats', (req, res) => {
  const u = db.prepare(`SELECT COUNT(*) AS users, COALESCE(SUM(balance),0) AS balance,
                          COALESCE(SUM(wagered),0) AS wagered FROM users`).get();
  const b = db.prepare('SELECT COUNT(*) AS rounds, COALESCE(SUM(bet),0) AS bet, COALESCE(SUM(payout),0) AS payout FROM bets').get();
  const perGame = db.prepare(`SELECT game, COUNT(*) AS rounds, SUM(bet) AS bet, SUM(payout) AS payout
                              FROM bets GROUP BY game ORDER BY rounds DESC`).all();
  const minted = db.prepare(`SELECT COALESCE(SUM(amount),0) AS n FROM transactions WHERE type IN ('admin','start','bonus')`).get().n;
  const online = db.prepare('SELECT COUNT(*) AS n FROM users WHERE last_seen > ?').get(Date.now() - 5 * 60_000).n;
  res.json({ users: u.users, online, totalBalance: u.balance, totalWagered: b.bet, totalPaid: b.payout,
    houseProfit: b.bet - b.payout, rounds: b.rounds, minted, perGame });
});

admin.get('/users', (req, res) => {
  const users = db.prepare(`SELECT u.id, u.username, u.is_admin, u.is_blocked, u.balance, u.wagered, u.won,
                              u.created_at, u.last_seen,
                              (SELECT COUNT(*) FROM bets b WHERE b.user_id = u.id) AS rounds,
                              (SELECT COALESCE(SUM(b.payout - b.bet),0) FROM bets b WHERE b.user_id = u.id) AS profit
                            FROM users u ORDER BY u.id`).all();
  res.json({ users });
});

function targetUser(req) {
  const id = Number(req.params.id);
  const u = Number.isInteger(id) ? freshUser(id) : null;
  if (!u) throw new HttpError(404, 'Nie ma takiego użytkownika');
  return u;
}

admin.post('/users/:id/balance', (req, res) => {
  const u = targetUser(req);
  const amount = toCents(req.body.amount);
  const mode = req.body.mode === 'set' ? 'set' : 'add';
  const note = String(req.body.note ?? '').slice(0, 200) || null;
  if (mode === 'set' && amount < 0) throw new HttpError(400, 'Saldo nie może być ujemne');
  if (Math.abs(amount) > 1e12) throw new HttpError(400, 'Za duża kwota');
  tx(() => {
    const delta = mode === 'set' ? amount - wallet.getBalance(u.id) : amount;
    if (delta === 0) return;
    wallet.adjust(u.id, delta, 'admin', note ?? (mode === 'set' ? 'Ustawienie salda przez admina' : null), req.user.id);
  });
  res.json({ ok: true, balance: wallet.getBalance(u.id) });
});

admin.post('/users/:id/flags', (req, res) => {
  const u = targetUser(req);
  if (u.id === req.user.id && (req.body.isAdmin === false || req.body.isBlocked === true)) {
    throw new HttpError(400, 'Nie możesz odebrać uprawnień ani zablokować samego siebie');
  }
  if (typeof req.body.isAdmin === 'boolean') db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(req.body.isAdmin ? 1 : 0, u.id);
  if (typeof req.body.isBlocked === 'boolean') {
    db.prepare('UPDATE users SET is_blocked = ? WHERE id = ?').run(req.body.isBlocked ? 1 : 0, u.id);
    if (req.body.isBlocked) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  }
  res.json({ ok: true });
});

admin.post('/users/:id/password', (req, res) => {
  const u = targetUser(req);
  const p = auth.validatePassword(req.body.password);
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(auth.hashPassword(p), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(u.id, req.sessionToken);
  res.json({ ok: true });
});

admin.post('/users', (req, res) => {
  const username = auth.validateUsername(req.body.username);
  const password = auth.validatePassword(req.body.password);
  const id = createUser(username, password, { isAdmin: !!req.body.isAdmin });
  res.json({ ok: true, id });
});

admin.get('/transactions', (req, res) => {
  const userId = req.query.user ? Number(req.query.user) : null;
  const rows = db.prepare(`SELECT t.*, u.username, a.username AS admin_name FROM transactions t
                           JOIN users u ON u.id = t.user_id LEFT JOIN users a ON a.id = t.admin_id
                           WHERE (? IS NULL OR t.user_id = ?) ORDER BY t.id DESC LIMIT 200`).all(userId, userId);
  res.json({ transactions: rows });
});

admin.get('/bets', (req, res) => {
  const userId = req.query.user ? Number(req.query.user) : null;
  const rows = db.prepare(`SELECT b.id, b.game, b.bet, b.payout, b.details, b.created_at, u.username FROM bets b
                           JOIN users u ON u.id = b.user_id
                           WHERE (? IS NULL OR b.user_id = ?) ORDER BY b.id DESC LIMIT 200`).all(userId, userId)
    .map((b) => ({ ...b, details: JSON.parse(b.details) }));
  res.json({ bets: rows });
});

admin.get('/settings', (req, res) => res.json({ settings: getSettings() }));

admin.post('/settings', (req, res) => {
  const input = req.body.settings ?? {};
  for (const [key, def] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(key in input)) continue;
    let v = input[key];
    if (typeof def === 'boolean') v = !!v;
    else {
      v = Number(v);
      if (!Number.isFinite(v) || v < 0) throw new HttpError(400, `Nieprawidłowa wartość: ${key}`);
      v = Math.round(v * 100) / 100;
    }
    setSetting(key, v);
  }
  const s = getSettings();
  if (s.minBet <= 0 || s.minBet > s.maxBet) {
    setSetting('minBet', Math.min(Math.max(s.minBet, 0.01), s.maxBet));
  }
  res.json({ settings: getSettings() });
});

// ───────────────────────── błędy i pliki statyczne ─────────────────────────
api.use((req, res, next) => next(new HttpError(404, 'Nie znaleziono')));

app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));
app.get('/{*splat}', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

app.use((err, req, res, next) => {
  const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Błąd serwera' : err.message });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`🎰 Kasynko działa na http://localhost:${PORT}`);
  });
}

module.exports = app;
