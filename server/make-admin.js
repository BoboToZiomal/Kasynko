'use strict';
// Użycie: npm run make-admin -- NazwaUzytkownika
const { db } = require('./db');

const name = process.argv[2];
if (!name) {
  console.error('Podaj nazwę użytkownika: npm run make-admin -- NazwaUzytkownika');
  process.exit(1);
}
const r = db.prepare('UPDATE users SET is_admin = 1, is_blocked = 0 WHERE username = ?').run(name);
if (r.changes === 0) {
  console.error(`Nie znaleziono użytkownika "${name}". Najpierw załóż konto na stronie.`);
  process.exit(1);
}
console.log(`✔ ${name} jest teraz administratorem.`);
