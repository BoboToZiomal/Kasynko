import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from '../docs/vendor/three/three.module.min.js';
import { createCrowd } from '../docs/js/race3d/crowd.js';

for (const low of [false,true]) {
  test('Widownia – rozmieszczenie i redukcja liczby instancji, low=' + low, () => {
    let seed = 103;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const stands = new Group(), resources = [];
    const seats = Array.from({length:300},(_,i) => ({x:i%30, y:1+Math.floor(i/30), z:-14}));
    const crowd = createCrowd({stands, seats, random, low, keep:o => { resources.push(o); return o; }});
    const fans = stands.children.filter(m => m.geometry.hasAttribute('motion'));
    assert.equal(fans.length,5);
    assert.equal(fans.reduce((sum,m) => sum+m.count,0),seats.length);
    crowd.update(10,1,18,false);
    crowd.setDensity(.5);
    for (const m of stands.children) {
      assert.equal(m.count,Math.round(m.instanceMatrix.count/2));
      assert.ok(m.instanceMatrix.array.every(Number.isFinite));
    }
    crowd.setDensity(1);
    for (const m of fans) {
      assert.equal(m.count,m.geometry.attributes.fanColor.count);
      assert.equal(m.count,m.geometry.attributes.flagBearer.count);
      assert.equal(m.geometry.attributes.motion.count,m.geometry.attributes.position.count);
    }
    resources.forEach(o => o.dispose());
  });
}
