import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene, PerspectiveCamera } from '../docs/vendor/three/three.module.min.js';
import { squad, simulate, HZ, sizes } from '../docs/js/ustawka/match.js';
import { animate, rig } from '../docs/js/ustawka/motion.js';
import { crowd } from '../docs/js/ustawka/team.js';

for (const size of sizes) {
  test('Łódzka Ustawka – ' + size + ' na ' + size, () => {
    const team = squad(size, 821 * size);
    const match = simulate(team, 899);
    assert.deepEqual(team, squad(size, 821 * size));
    assert.deepEqual(match, simulate(team, 899));
    assert.ok(match.end > 1 && match.duration <= 47);
    assert.equal(match.frames.length, match.duration * HZ + 1);
    const remaining = [size, size];
    for (const event of match.events) {
      assert.notEqual(team[event.source].team, team[event.target].team);
      if (event.kind === 'fall') remaining[team[event.target].team]--;
    }
    assert.deepEqual(remaining, match.score);
    assert.equal(match.winner, remaining[0] === remaining[1] ? -1 : Number(remaining[1] > remaining[0]));
    for (const frame of match.frames) {
      assert.equal(frame.length, 2 * size);
      const active = frame.filter((f) => f.hp > 0);
      for (const [i, f] of active.entries()) {
        assert.ok(Math.abs(f.x) <= 10 && Math.abs(f.z) <= 10 && Number.isFinite(f.yaw));
        for (let j = 0; j < i; j++) {
          assert.ok(Math.hypot(f.x - active[j].x, f.z - active[j].z) > 0.44);
        }
      }
    }
  });
}

test('Upadek zachowuje długość kości i zatrzymuje się na ziemi', () => {
  const pose = rig(),
    prev = rig(),
    a = squad(5, 419)[0];
  const fall = { ...a, action: 'fall' };
  animate(pose, prev, a, fall, 0.18, 0);
  const thigh = pose[6].distanceTo(pose[7]);
  for (let i = 1; i <= 53; i++) {
    animate(pose, prev, a, fall, 0.18 + i / HZ, 0);
    for (const point of pose) assert.ok(point.y >= 0.08 && Number.isFinite(point.length()));
    assert.ok(Math.abs(pose[6].distanceTo(pose[7]) - thigh) < 0.025);
  }
  assert.ok(pose[2].y < 0.4);
});

test('Instancje 60 postaci zmieniają LOD i są zwalniane po wyjściu', () => {
  const scene = new Scene(),
    team = squad(30, 147),
    models = crowd(scene, team);
  const camera = new PerspectiveCamera(65, 1, 0.1, 90);
  function draw(distance) {
    camera.position.set(0, distance, 0.01);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    models.draw(team, 0, 0, camera, 2);
    return scene.children.reduce((sum, m) => sum + m.count * m.geometry.index.count, 0);
  }
  const high = draw(10),
    low = draw(22);
  assert.ok(high > low && low > 0);
  assert.ok(scene.children.every((m) => m.isInstancedMesh && m.count <= m.instanceMatrix.count));
  models.dispose();
  assert.equal(scene.children.length, 0);
});
