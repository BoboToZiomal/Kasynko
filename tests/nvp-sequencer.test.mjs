// Testy sekwencera „Drezdenko kontra Chybice” (warstwa prezentacji – bez matematyki gry).
// Uruchom:  node tests/nvp-sequencer.test.mjs
// Sprawdza: progi wielkich wygranych, zamianę odpowiedzi serwera na zdarzenia (każdy scenariusz trybu DEBUG),
// spójność sztucznych odpowiedzi DEBUG z kształtem odpowiedzi serwera, oś czasu (turbo, pominięcie)
// i automatyczne obniżanie jakości.
globalThis.location = { hostname: 'localhost', search: '?debug=1', hash: '' };   // debug.js działa tylko lokalnie
const { tierOf, tierSteps, fromBase, fromFree, tensionReels } = await import('../docs/js/nvp3d/events.js');
const { Player, TURBO } = await import('../docs/js/nvp3d/player.js');
const { QualityGovernor, LEVELS } = await import('../docs/js/nvp3d/quality.js');
const dbg = await import('../docs/js/nvp3d/debug.js');
const { gsap } = await import('../docs/vendor/gsap/gsap.esm.min.js');

let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'OK   ' : 'BŁĄD ') + msg); if (!ok) fail++; };

// ── progi ──
check(tierOf(100, 100) === 'none' && tierOf(50, 100) === 'none' && tierOf(0, 100) === 'none', 'wypłata ≤ stawka → bez świętowania');
check(tierOf(101, 100) === 'small' && tierOf(1499, 100) === 'small', 'zwykła wygrana poniżej 15×');
check(tierOf(1500, 100) === 'duza' && tierOf(4000, 100) === 'mega' && tierOf(10000, 100) === 'epicka' && tierOf(50000, 100) === 'diabelska', 'progi 15 / 40 / 100 / 500');
check(tierOf(1000000, 100, 100, true) === 'max', 'maks. wygrana');
check(tierOf(9000, 100, 10000) === 'none', 'kupiony bonus: wypłata poniżej ceny bonusu → bez świętowania');
check(tierSteps('epicka').map((t) => t.id).join() === 'duza,mega,epicka', 'licznik przechodzi przez kolejne progi');
check(tensionReels(['S', 'a', 'a', 'a', 'a', 'S', 'a', 'a', 'a', 'a', ...Array(15).fill('a')]).join() === '2,3,4', 'napięcie po 2 znakach BITKA');

// ── scenariusze DEBUG → zdarzenia ──
const bet = 100, user = { balance: 123456 };
const expectTier = { lose: 'none', small: 'none', duza: 'duza', mega: 'mega', epicka: 'epicka', diabelska: 'diabelska', max: 'max' };
for (const side of ['drezdenko', 'chybice']) {
  for (const name of Object.keys(dbg.SCENARIOS)) {
    const { first: r, free } = dbg.build(name, { bet, side, user });
    const ev = fromBase(r);
    const types = ev.map((e) => e.type);
    let ok = types[0] === (r.base ? 'spinStart' : 'bonusIntro');
    // kwoty w zdarzeniach = kwoty z odpowiedzi (nic nie liczymy od nowa)
    if (r.base) {
      ok &&= r.payout >= 0 && (r.pending || r.payout === Math.floor(bet * (r.base.x + r.scatterX)));
      ok &&= !!r.base.battle === types.includes('battle');
      ok &&= r.base.heroes.length > 0 === types.includes('wilds');
      const lw = ev.find((e) => e.type === 'lineWins');
      ok &&= !lw || lw.amount === Math.floor(bet * r.base.x);
    }
    let last = ev.at(-1), k = 0, sticky = side === 'chybice' && r.pending ? [null, null, null, null, null] : null, credited = r.payout;
    for (const n of free) {
      const fe = fromFree(n, { k: k++, bet, sticky });
      if (sticky) n.spin.stickyOut.forEach((x, i) => { if (x) sticky[i] = x; });
      ok &&= fe[0].type === 'spinStart' && fe[0].free.index === k - 1;
      ok &&= !!n.spin.retrig === fe.some((e) => e.type === 'retrigger');
      // licznik spinów: przed retriggerem stan sprzed +5, po nim – razem z serwera (k + 1 + left)
      const rt = fe.find((e) => e.type === 'retrigger'), tot = k + Number(n.spin.left);
      ok &&= fe[0].free.total === tot - (rt ? 5 : 0) && (!rt || rt.total === tot);
      const bt = fe.find((e) => e.type === 'bonusTotal');
      ok &&= bt.amount === Math.floor(bet * Number(n.spin.sumX));
      const be = fe.find((e) => e.type === 'bonusEnd');
      ok &&= !!be === !!n.done && (!be || (be.tier === fe.at(-1).tier && be.spins === k && be.amount === Math.floor(bet * Number(n.final.freeX))));
      credited += n.added;
      last = fe.at(-1);
    }
    ok &&= last.type === 'result';
    ok &&= !free.length || credited === free.at(-1).final.payout;   // wypłaty spinów sumują się do wygranej bonusu
    if (expectTier[name]) ok &&= last.tier === expectTier[name];
    if (name === 'battle') ok &&= r.base.battle.winner === (side === 'drezdenko' ? 'D' : 'C');
    if (name === 'battleLose') ok &&= r.base.battle.winner !== (side === 'drezdenko' ? 'D' : 'C');
    if (name === 'tension') ok &&= ev.find((e) => e.type === 'reels').tension.length > 0;
    if (name === 'retrigger') ok &&= free.some((n) => n.spin.retrig);
    if (name === 'max') ok &&= last.capped && last.payout === bet * 10000;
    if (name === 'buy') ok &&= r.base === null && r.cost === bet * 100;
    ok &&= r.user.balance === user.balance;   // DEBUG nie zmienia salda
    check(ok, `${side.padEnd(9)} ${name.padEnd(10)} → ${types.join(' ')}${free.length ? ` + ${free.length} darmowych` : ''} → ${last.tier}`);
  }
}
globalThis.location = { hostname: 'diabelskiekasyno.online', search: '?debug=1', hash: '' };
let refused = false;
try { dbg.build('max', { bet, side: 'drezdenko', user }); } catch { refused = true; }
check(refused && !dbg.allowed(), 'DEBUG odmawia poza localhost (także z ?debug=1)');

// ── oś czasu ──
const mk = (d) => () => gsap.timeline().to({ v: 0 }, { v: 1, duration: d });
const events = [{ type: 'a' }, { type: 'b' }, { type: 'c' }];
const seen = [];
const p = new Player({ a: mk(0.3), b: mk(0.3), c: mk(0.3) }, { onPhase: (e) => seen.push(e.type) });
check(Math.abs(p.build(events).duration() - 0.9) < 1e-6 && p.labels.length === 3, 'oś czasu: etykiety faz i długość');
let t0 = Date.now(); const done = p.play(events);
p.skip(); check(p.current()?.type === 'b', 'pominięcie: skok do następnej fazy');
p.skip(true); await done;
check(Date.now() - t0 < 200 && seen.join() === 'a,b,c', 'pominięcie wszystkiego: koniec spinu, wszystkie fazy wywołane');
const z = new Player({ a: () => gsap.timeline().call(() => {}) });
check(await Promise.race([z.play([{ type: 'a' }]).then(() => true), new Promise((r) => setTimeout(() => r(false), 500))]), 'faza o zerowej długości też kończy play()');
const q = new Player({ a: mk(0.3), b: mk(0.3), c: mk(0.3) }, { turbo: true });
t0 = Date.now(); await q.play(events); const dt = Date.now() - t0;
check(dt < 900 / TURBO + 250 && dt > 150, `turbo: 0,9 s w ${dt} ms (×${TURBO})`);

// ── jakość ──
const changes = [];
const g = new QualityGovernor({ target: 60, devicePixelRatio: 3, onChange: (s) => changes.push(s.id) });
for (let i = 0; i < 30 * 2; i++) g.tick(1 / 30);
check(changes[0] === 'medium', 'jakość spada przy 30 FPS');
for (let i = 0; i < 30 * 6; i++) g.tick(1 / 30);
check(g.settings.id === 'min' && g.settings.pixelRatio === 0.75, 'dalej spada do minimum');
for (let i = 0; i < 60 * 40; i++) g.tick(1 / 60);
check(g.level < LEVELS.length - 1, 'po długim zapasie FPS jakość wraca');
const before = g.level; g.tick(5); check(g.level === before, 'pauza karty (długa klatka) nie wpływa na pomiar');

process.exit(fail ? 1 : 0);
