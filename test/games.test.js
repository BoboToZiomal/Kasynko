'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const os = require('os');
const fs = require('fs');

process.env.DB_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kasynko-')), 'test.db');

const bj = require('../server/games/blackjack');
const roulette = require('../server/games/roulette');
const dice = require('../server/games/dice');
const slots = require('../server/games/slots');

test('wartość ręki w blackjacku', () => {
  assert.deepStrictEqual(bj.handValue(['AS', 'KH']), { total: 21, soft: true });
  assert.deepStrictEqual(bj.handValue(['AS', 'AH', '9C']), { total: 21, soft: true });
  assert.deepStrictEqual(bj.handValue(['AS', 'KH', '5C']), { total: 16, soft: false });
  assert.ok(bj.isBlackjack(['AS', 'QD']));
});

test('blackjack: każda rozegrana ręka kończy się rozliczeniem', () => {
  for (let i = 0; i < 2000; i++) {
    const s = bj.deal(1000);
    let guard = 0;
    while (s.phase === 'player' && guard++ < 20) {
      const acts = bj.availableActions(s);
      const a = acts[Math.floor(Math.random() * acts.length)];
      if (a === 'double' || a === 'split') { /* koszt pobiera serwer */ }
      bj.apply(s, a);
    }
    assert.strictEqual(s.phase, 'done');
    assert.ok(s.payout >= 0 && s.payout <= s.totalBet * 2.5);
    const v = bj.publicView(s);
    assert.ok(!v.dealer.cards.includes('??'));
  }
});

test('blackjack: ukryta karta krupiera w trakcie gry', () => {
  for (let i = 0; i < 50; i++) {
    const s = bj.deal(100);
    if (s.phase === 'player') {
      const v = bj.publicView(s);
      assert.strictEqual(v.dealer.cards[1], '??');
      assert.ok(!('shoe' in v));
      return;
    }
  }
});

test('ruletka: wypłaty', () => {
  const toCents = (v) => Math.round(v * 100);
  const bets = roulette.normalizeBets([{ type: 'straight', value: 17, amount: 1 }, { type: 'red', amount: 1 }], toCents);
  for (let i = 0; i < 500; i++) {
    const r = roulette.spin(bets);
    let expected = 0;
    if (r.number === 17) expected += 3600;
    if (r.color === 'red') expected += 200;
    assert.strictEqual(r.payout, expected);
  }
  assert.throws(() => roulette.normalizeBets([{ type: 'straight', value: 37, amount: 1 }], toCents));
  assert.throws(() => roulette.normalizeBets([{ type: 'red', amount: -1 }], toCents));
});

test('kości: mnożnik i przewaga kasyna', () => {
  const p = dice.params(50, 'under');
  assert.strictEqual(p.chance, 50);
  assert.strictEqual(p.multiplier, 1.98);
  assert.throws(() => dice.params(99, 'over'));
});

test('automat: RTP w okolicach 96%', () => {
  let bet = 0, pay = 0;
  for (let i = 0; i < 200000; i++) { bet += 100; pay += slots.spin(100).payout; }
  const rtp = pay / bet;
  assert.ok(rtp > 0.85 && rtp < 1.08, `RTP ${rtp}`);
});
