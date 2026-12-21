// node tests/nvp-fighters.test.mjs – modele używane w walce i na bębnach, bez WebGL i serwera
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Vector3, Matrix4 } from '../docs/vendor/three/three.module.min.js';
import { CLIPS, LOOKS, proceduralFighter } from '../docs/js/nvp3d/fighter.js';

function pose(fighter) {
  const values = [];
  fighter.object.updateMatrixWorld(true);
  fighter.object.traverse((part) => values.push(...part.matrixWorld.elements));
  return values;
}

for (const [side, { name }] of Object.entries(LOOKS)) {
  test(`${name} – przy gestach i podczas wymiany ciosów podeszwy trzymają się podłoża`, () => {
    const fighter = proceduralFighter(side);
    const bounds = new Box3();
    for (const clip of ['dodge', 'punch', 'block', 'adjust', 'showoff']) {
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

test('Binek trzyma dwie rękawice w gardzie i wyprowadza prawy prosty', () => {
  const binek = proceduralFighter('C');
  const left = binek.object.getObjectByName('Lewa rękawica');
  const right = binek.object.getObjectByName('Prawa rękawica');
  assert.ok(left && right && left.parent !== right.parent);
  const reach = () => right.getWorldPosition(right.position.clone()).z;
  const guard = reach();
  const spine = binek.object.getObjectByName('Głowa').parent;
  function checkGuard(glove,side) {
    const center = spine.worldToLocal(glove.localToWorld(new Vector3(0,-.083,.005)));
    assert.ok(center.x*side > .075 && center.x*side < .115);
    assert.ok(center.y > .35 && center.y < .38 && center.z > .24);
    const elbow = spine.worldToLocal(glove.parent.getWorldPosition(new Vector3()));
    assert.ok(center.y-elbow.y > .18, 'łokieć opuszczony pod pięścią');
    assert.ok(Math.abs(center.x-elbow.x) < .06, 'łokieć blisko żeber');
  }
  checkGuard(left,-1);
  checkGuard(right,1);
  binek.play('punch', { fade: 0 });
  binek.update(.34);
  checkGuard(left,-1);
  assert.ok(reach() > guard + .12);
  binek.update(.36);
  checkGuard(left,-1);
  checkGuard(right,1);
  binek.play('idle', { fade: 0 });
  binek.update(0);
  assert.equal(reach(), guard);
  binek.dispose();
});

for (const side of ['D','C']) {
  test(`${LOOKS[side].name} – przedramiona i wyposażenie omijają twarz, czapkę i kurtkę`, () => {
    const fighter = proceduralFighter(side);
    const find = name => fighter.object.getObjectByName(name);
    const head = find('Głowa');
    const parts = ['Lewe przedramię','Prawe przedramię', ...(side === 'C'
      ? ['Lewa rękawica','Prawa rękawica'] : ['Piła','Lewe palce','Prawe palce','Lewa dłoń','Prawa dłoń','Uchwyt rozrusznika'])].map(find);
    // Wierzchołki obu rękawów od łokcia w dół. Szew barkowy łączy się z kurtką.
    const samples = [];
    for (const part of parts) {
      for (const mesh of part.children.filter(o => o.isMesh)) {
        const points = new Map(), pos = mesh.geometry.attributes.position;
        for (let i=0; i<pos.count; i++) {
          const point = new Vector3().fromBufferAttribute(pos,i);
          points.set(point.toArray().map(n => Math.round(n*1000)).join(','),point);
        }
        samples.push({mesh, points:[...points.values()]});
      }
    }
    const p = new Vector3(), q = new Vector3(), relative = new Matrix4();
    const chest = new Matrix4(), face = new Matrix4();
    const cases = [...CLIPS.map(clip=>[clip,0]), ['faceoff',1]];
    for (const variant of [1,2]) {
      for (const clip of ['punch','dodge','ko']) cases.push([clip,variant]);
    }
    for (const [clip,variant] of cases) {
      const dt = fighter.play(clip,{hold:true,variant}) / 60;
      for (let frame=0; frame<=60; frame++) {
        fighter.update(frame ? dt : 0);
        fighter.object.updateMatrixWorld(true);
        chest.copy(head.parent.matrixWorld).invert();
        face.copy(head.matrix).invert();
        for (const {mesh,points} of samples) {
          relative.multiplyMatrices(chest,mesh.matrixWorld);
          for (const v of points) {
            p.copy(v).applyMatrix4(relative);
            q.copy(p).applyMatrix4(face);
            // Przybliżenia brył w lokalnych układach torsu i obracającej się głowy.
            const inside = (p.y > -.05 && p.y < .24 && Math.hypot(p.x,p.z/.82) < (p.y>.15 ? .15 : .163))
              || Math.hypot(q.x,q.y-.165,q.z/.96) < .168
              || Math.hypot(q.x,q.y-.145,q.z-.17) < .044
              || Math.hypot(q.x,Math.max(0,Math.abs(q.y-.29)-.055),q.z) < .176;
            if (inside) assert.fail(`${clip}, klatka ${frame}, ${mesh.parent.name}`);
          }
        }
      }
    }
    fighter.dispose();
  });
}

test('Makulacha chwyta rozrusznik przed pociągnięciem i puszcza po zwinięciu linki', () => {
  const fighter = proceduralFighter('D');
  const find = name => fighter.object.getObjectByName(name);
  const cord = find('Linka rozrusznika'), handle = find('Uchwyt rozrusznika');
  const hand = find('Lewa dłoń'), fingers = find('Lewe palce');
  const rest = cord.scale.y;
  let previous = rest, peak = rest;
  fighter.play('showoff',{fade:0,hold:true});
  for (let i=0; i<=160; i++) {
    fighter.update(i ? .01 : 0);
    const end = handle.getWorldPosition(new Vector3());
    const distance = hand.getWorldPosition(new Vector3()).distanceTo(end);
    assert.ok(cord.visible && Math.abs(cord.scale.y-previous) < .024);
    assert.ok(cord.localToWorld(new Vector3(0,.5,0)).distanceTo(end) < 1e-6);
    if (cord.scale.y > rest+.0001) {
      assert.ok(distance < .001 && fingers.rotation.x < -.6, 'chwyt w klatce '+i);
    }
    if (i===48 || i===124) assert.ok(distance < .001 && fingers.rotation.x > -.3);
    if (i===0 || i===160) assert.ok(distance > .2 && Math.abs(cord.scale.y-rest)<1e-6);
    previous = cord.scale.y;
    peak = Math.max(peak,previous);
  }
  assert.ok(peak > rest+.25);
  fighter.dispose();
});

test('Makulacha prowadzi piłę przez punkt trafienia i wycofuje ją bokiem', () => {
  const fighter = proceduralFighter('D');
  const saw = fighter.object.getObjectByName('Piła');
  const up = new Vector3(0,1,0);
  const tip = () => saw.localToWorld(new Vector3(0,-.01,.442)).applyAxisAngle(up,1.37);
  fighter.play('punch',{fade:.1,hold:true});
  const path = [tip()];
  for (let frame=1; frame<=80; frame++) {
    fighter.update(.01);
    path.push(tip());
    assert.ok(path[frame].distanceTo(path[frame-1]) < .08, 'skok piły w klatce '+frame);
  }
  const impact = path[34];
  assert.ok(path[17].y > path[0].y+.2);
  assert.ok(impact.x > .8 && Math.abs(impact.z) < .05);
  assert.ok(impact.y > .55 && impact.y < .7);
  for (let i=28; i<=40; i++) assert.ok(path[i-1].y > path[i].y+.02);
  assert.ok(path[56].z < -.2 && path[56].x < impact.x);
  assert.ok(path[80].distanceTo(path[0]) < .04);
  fighter.dispose();
});

test('Łańcuch po rozruchu obiega nos prowadnicy i zwalnia po ataku bez skoku', () => {
  const fighter = proceduralFighter('D');
  const chain = fighter.object.getObjectByName('Łańcuch piły');
  const link = (i=0) => {
    const m = new Matrix4();
    chain.getMatrixAt(i,m);
    return new Vector3().setFromMatrixPosition(m);
  };
  const rest = link();
  fighter.play('showoff',{fade:0});
  fighter.update(.7);
  assert.deepEqual(link(),rest);
  fighter.update(.25);
  assert.ok(link().z > rest.z && link(chain.count/2).z < .413);
  let prev = link(), tip = false, bottom = false, rear = false;
  fighter.play('punch',{fade:0});
  fighter.update(0);
  assert.deepEqual(link(),prev);
  for (let frame=0; frame<80; frame++) {
    fighter.update(.01);
    const pos = link();
    assert.ok(pos.distanceTo(prev) < .008);
    const dz = pos.z-Math.max(.148,Math.min(.413,pos.z));
    assert.ok(Math.abs(Math.hypot(pos.y+.01,dz)-.029) < 1e-6);
    if (pos.z > .44) tip = true;
    if (tip && pos.y < -.038 && pos.z < prev.z) bottom = true;
    if (bottom && pos.z < .122) rear = true;
    prev = pos;
  }
  assert.ok(tip && bottom && rear);
  fighter.play('idle');
  fighter.update(.05);
  const coast = link().distanceTo(prev);
  assert.ok(coast > .015 && coast < .037);
  fighter.update(2);
  const stopped = link();
  fighter.update(.1);
  assert.deepEqual(link(),stopped);
  fighter.dispose();
});

test('Zamach oburącz i kontakt z przednią rękawicą we wszystkich wariantach', () => {
  const d = proceduralFighter('D'), c = proceduralFighter('C');
  const saw = d.object.getObjectByName('Piła');
  const hand = d.object.getObjectByName('Lewa dłoń');
  const bar = d.object.getObjectByName('Chwyt przedni');
  const glove = c.object.getObjectByName('Lewa rękawica');
  d.object.rotation.y = 1.31;
  c.object.rotation.y = -1.12;
  c.object.position.x = 1.219;
  for (const variant of [0,1,2]) {
    d.play('idle',{fade:0});
    d.update(0);
    c.play('idle',{fade:0});
    d.play('punch',{fade:.1,variant});
    for (let i=1;i<=34;i++) {
      d.update(.01);
      c.update(.01);
      if (i>=11 && i<=17) {
        const distance = hand.getWorldPosition(new Vector3()).distanceTo(bar.getWorldPosition(new Vector3()));
        assert.ok(distance < .001, 'dłoń na kabłąku');
      }
    }
    const tip = saw.localToWorld(new Vector3(0,-.01,.413));
    const gap = tip.distanceTo(glove.localToWorld(new Vector3(0,-.083,.005)));
    // Promień rękawicy i zakończenie prowadnicy z zębami.
    assert.ok(gap > .11 && gap < .13, 'kontakt z gardą '+gap);
  }
  d.dispose();
  c.dispose();
});

test('Po KO oba modele opierają się o ziemię z jednym krótkim odbiciem', () => {
  for (const side of ['C','D']) {
    const fighter = proceduralFighter(side);
    const box = new Box3();
    for (const variant of [0,1,2]) {
      fighter.play('idle',{fade:0});
      fighter.update(0);
      fighter.play('ko',{fade:.075,variant});
      for (let frame=1;frame<=85;frame++) {
        fighter.update(.02);
        fighter.object.updateMatrixWorld(true);
        const y = box.setFromObject(fighter.object,true).min.y;
        const rebound = frame>=44 && frame<=56;
        assert.ok(y>=-.005 && y<(rebound ? .026 : .005),side+' '+variant+' '+frame+' '+y);
        if (frame===50) assert.ok(y>.015);
      }
    }
    fighter.dispose();
  }
});

test('Doskok i powrót zachowują położenie opierającego się buta w układzie areny', () => {
  for (const who of ['D','C']) {
    const f = proceduralFighter(who);
    const saw = who === 'D';
    const windup = saw ? .16 : 0;
    const boots = ['Lewy but','Prawy but'].map(n=>f.object.getObjectByName(n));
    const hand = f.object.getObjectByName('Lewa dłoń');
    const bar = f.object.getObjectByName('Chwyt przedni');
    for (const sep of [.535,.555]) {
      const stride = saw ? {dx:2*sep-1.219,yaw:1.12,endYaw:1.31}
        : {dx:.83-2*sep,yaw:-1.12,endYaw:-1.64};
      f.play('taunt',{fade:0});
      f.update(.9);
      f.play('punch',{fade:.1,stride,windup,hold:true});
      const previous = [], lifted = new Set();
      for (let frame=0; frame<=80+windup*100; frame++) {
        f.update(frame===0 ? 0 : .01);
        f.object.rotation.y = stride.yaw + f.stride.turn;
        f.object.position.x = f.stride.x;
        for (const [j,boot] of boots.entries()) {
          const point = boot.getWorldPosition(new Vector3());
          if (point.y>.057) lifted.add(j);
          assert.ok(point.y>=.0399);
          if (previous[j]?.y<=.04001 && point.y<=.04001) {
            assert.ok(previous[j].distanceTo(point)<.0002,who+' ślizg '+frame);
          }
          previous[j]=point;
        }
        if (saw && frame>=11 && frame<=33) {
          assert.ok(hand.getWorldPosition(new Vector3()).distanceTo(bar.getWorldPosition(new Vector3()))<.001);
        }
        if (frame===34+windup*100) assert.ok(Math.abs(f.stride.x-stride.dx)<.001);
      }
      assert.equal(lifted.size,2);
      assert.ok(Math.abs(f.stride.x)<.001);
    }
    f.dispose();
  }
});

test('Skręt kurtki i gesty reagują na zmianę pozy i wracają do spoczynku', () => {
  for (const who of ['D','C']) {
    const f = proceduralFighter(who);
    const jacket = f.object.getObjectByName('Głowa').parent.children.find(o=>o.morphTargetInfluences);
    const rest = [...jacket.morphTargetInfluences];
    const gestures = [0,1].map(variant=>{
      f.play('faceoff',{variant,fade:0});
      f.update(.61);
      return pose(f);
    });
    assert.notDeepEqual(gestures[0],gestures[1]);
    f.play('punch',{fade:0});
    f.update(who==='D' ? .15 : .34);
    assert.ok(Math.max(...jacket.morphTargetInfluences)>.5);
    f.play('idle',{fade:0});
    f.update(0);
    assert.deepEqual(jacket.morphTargetInfluences,rest);
    f.dispose();
  }
});
