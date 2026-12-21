import test from 'node:test';
import assert from 'node:assert/strict';
import { playbackTime } from '../docs/js/roulette3d/roulette.js';

test('Zwolnienie końcówki obrotu zachowuje kolejność klatek i czas lądowania', () => {
  for (const end of [0.8, 1.45, 1.95, 6.55]) {
    const start = Math.max(0, end - 1.5);
    assert.equal(playbackTime(start, end), start);
    assert.equal(playbackTime(end, end), end);
    let previous = 0;
    for (let i = 1; i < 1000; i++) {
      const current = playbackTime(end * i / 1000, end);
      assert.ok(current > previous && current < end);
      previous = current;
    }
    const dt = 1e-6;
    assert.ok(Math.abs((end - playbackTime(end - dt, end)) / dt - 0.68) < 1e-5);
  }
});
