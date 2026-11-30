'use strict';
// Konta i sesje: hasła hashowane scryptem, sesja w ciasteczku httpOnly.

const crypto = require('crypto');
const { db } = require('./db');
const { HttpError } = require('./wallet');

const SESSION_DAYS = 30;
const COOKIE = 'kasynko_sid';
const USERNAME_RE = /^[A-Za-z0-9_.\-ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]{3,20}$/;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [saltHex, hashHex] = String(stored).split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

function validateUsername(username) {
  const u = String(username ?? '').trim();
  if (!USERNAME_RE.test(u)) throw new HttpError(400, 'Nazwa użytkownika: 3–20 znaków (litery, cyfry, _ . -)');
  return u;
}

function validatePassword(password) {
  const p = String(password ?? '');
  if (p.length < 4) throw new HttpError(400, 'Hasło musi mieć co najmniej 4 znaki');
  if (p.length > 200) throw new HttpError(400, 'Hasło jest za długie');
  return p;
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_DAYS * 864e5;
  db.prepare('INSERT INTO sessions(token, user_id, expires_at) VALUES(?, ?, ?)').run(token, userId, expires);
  return { token, expires };
}

function setSessionCookie(req, res, session) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie',
    `${COOKIE}=${session.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`);
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function readToken(req) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return null;
}

/** Middleware: dołącza req.user, jeśli sesja jest ważna. */
function loadUser(req, res, next) {
  const token = readToken(req);
  if (token) {
    const row = db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                            WHERE s.token = ? AND s.expires_at > ?`).get(token, Date.now());
    if (row && !row.is_blocked) {
      req.user = row;
      req.sessionToken = token;
      // "online" – odświeżamy co najwyżej raz na 30 s
      if (Date.now() - row.last_seen > 30_000) {
        db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(Date.now(), row.id);
      }
    }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Zaloguj się, aby kontynuować'));
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Zaloguj się, aby kontynuować'));
  if (!req.user.is_admin) return next(new HttpError(403, 'Brak uprawnień administratora'));
  next();
}

// Prosta ochrona przed zgadywaniem haseł: max 10 nieudanych prób na 10 minut z jednego IP.
const attempts = new Map();
function checkLoginRate(ip) {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (rec && now - rec.first < 10 * 60_000 && rec.count >= 10) {
    throw new HttpError(429, 'Za dużo nieudanych prób logowania. Spróbuj za kilka minut.');
  }
}
function noteLoginFailure(ip) {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec || now - rec.first > 10 * 60_000) attempts.set(ip, { first: now, count: 1 });
  else rec.count++;
}

module.exports = {
  hashPassword, verifyPassword, validateUsername, validatePassword,
  createSession, setSessionCookie, clearSessionCookie,
  loadUser, requireAuth, requireAdmin, checkLoginRate, noteLoginFailure,
};
