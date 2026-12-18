// node tests/nvp-fighters.test.mjs – modele używane w walce i na bębnach, bez WebGL i serwera
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3 } from '../docs/vendor/three/three.module.min.js';
import { CLIPS, LOOKS, proceduralFighter } from '../docs/js/nvp3d/fighter.js';

function pose(fighter) {
  const values = [];
  fighter.object.updateMatrixWorld(true);
  fighter.object.traverse((part) => values.push(...part.matrixWorld.elements));
  return values;
}

for (const [side, { name }] of Object.entries(LOOKS)) {
  test(`${name} – przy uniku i ciosie podeszwy trzymają się podłoża`, () => {
    const fighter = proceduralFighter(side);
    const bounds = new Box3();
    for (const clip of ['dodge', 'punch']) {
      const duration = fighter.play(clip, { fade: 0 });
      for (let frame = 1; frame <= 24; frame++) {
        fighter.update(duration / 24);
        fighter.object.updateMatrixWorld(true);
        bounds.setFromObject(fighter.object, true);
        // Wysokość postaci to ok. 1 jednostka. Dopuszczamy odchylenie o 1% przy przetoczeniu stopy.
        assert.ok(Math.abs(bounds.min.y) < 0.01, `${clip}, klatka ${frame}, y = ${bounds.min.y}`);
      }
    }
    fighter.dispose();
  });

  test(`${name} – po ciosach, KO i świętowaniu wraca do pozy spoczynkowej`, () => {
    const fighter = proceduralFighter(side);
    const rest = pose(fighter);
    for (const clip of CLIPS) {
      assert.ok(fighter.has(clip), clip);
      const duration = fighter.play(clip, { hold: true });
      assert.ok(duration > 0, clip);
      for (let frame = 0; frame < 12; frame++) {
        fighter.update(duration / 12);
        assert.ok(pose(fighter).every(Number.isFinite), clip);
      }
    }
    fighter.play('idle', { fade: 0 });
    fighter.update(0);
    assert.deepEqual(pose(fighter), rest);
    fighter.dispose();
  });

  test(`${name} – zwalnia geometrię, materiały i mapy po zamknięciu sceny`, () => {
    const fighter = proceduralFighter(side);
    const resources = new Set();
    fighter.object.traverse((part) => {
      if (!part.isMesh) return;
      resources.add(part.geometry);
      resources.add(part.material);
      if (part.material.map) resources.add(part.material.map);
    });
    assert.ok([...resources].some((r) => r.isTexture));
    for (const r of resources) r.addEventListener('dispose', () => resources.delete(r));
    fighter.dispose();
    assert.equal(resources.size, 0);
  });
}
