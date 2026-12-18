// Stały krok i własne ziarno. Powtórka czyta dokładnie te same klatki co pierwszy pokaz.
export const HZ = 24;
export const sizes = [5, 10, 20, 30];
export function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const clamp = (x, max) => Math.max(-max, Math.min(max, x));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function squad(size, seed) {
  const rand = random(seed);
  if (!sizes.includes(size)) throw Error('Nieznany skład');
  const columns = size > 10 ? 10 : 5;
  return Array.from({ length: size * 2 }, (_, id) => {
    const team = +(id >= size),
      i = id % size;
    const lane = ((i % columns) + Math.floor(columns / 2)) % columns;
    const strength = 0.55 + rand() * 0.45,
      morale = 0.5 + rand() * 0.5;
    return {
      id,
      team,
      strength,
      morale,
      speed: 0.6 + rand() * 0.4,
      stamina: 0.55 + rand() * 0.45,
      // Cięższe sylwetki mocniej skracają dystans, pozostali częściej okrążają parę.
      flank: (rand() < 0.5 ? -1 : 1) * (0.35 + rand() * 0.65),
      delay: rand() * 0.84,
      recover: 0,
      height: 0.94 + rand() * 0.13,
      build: 0.77 + strength * 0.32 + rand() * 0.15,
      kit: i % 3,
      shade: i % 4,
      x: (team ? 1 : -1) * (2.65 + Math.floor(i / columns) * 1.6 + rand() * 0.66),
      z: (lane - (columns - 1) / 2) * 1.65 + rand() * 0.32,
      yaw: team ? -Math.PI / 2 : Math.PI / 2,
      vx: 0,
      vz: 0,
      hp: 100,
      energy: 1,
      target: -1,
      next: rand() * 0.55,
      action: 'idle',
      since: 0,
      stride: rand() * 6,
    };
  });
}

// Dyski w płaszczyźnie podłoża. Przy 60 graczach maks. 1770 par w przebiegu.
function separate(roster) {
  for (let i = 0; i < roster.length; i++) {
    const a = roster[i];
    for (let j = i + 1; j < roster.length; j++) {
      const b = roster[j],
        dx = a.x - b.x,
        dz = a.z - b.z;
      const r = 0.31 * (a.build + b.build);
      if (dx * dx + dz * dz >= r * r) continue;
      const d = Math.hypot(dx, dz),
        push = (r - d) / 2;
      const x = d ? (dx * push) / d : push,
        z = d ? (dz * push) / d : 0;
      a.x += x;
      a.z += z;
      b.x -= x;
      b.z -= z;
    }
  }
  for (const a of roster) {
    a.x = clamp(a.x, 10);
    a.z = clamp(a.z, 10);
  }
}
export function simulate(team, seed) {
  const rand = random(seed),
    people = team.map((a) => ({ ...a })),
    frames = [],
    events = [];
  const pressure = new Int16Array(team.length);
  let end = null,
    winner = null,
    score;
  const set = (a, action, t) => {
    if (a.action !== action) {
      a.action = action;
      a.since = t;
    }
  };
  for (let tick = 0; ; tick++) {
    const t = tick / HZ,
      active = people.filter((a) => a.hp > 0);
    score = [0, 0];
    pressure.fill(0);
    for (const a of active) {
      score[a.team]++;
      if (a.target >= 0) pressure[a.target]++;
    }
    if (end === null && (t >= 45 || !score[0] || !score[1])) {
      end = t;
      winner = score[0] === score[1] ? -1 : +(score[1] > score[0]);
    }
    for (const a of active) {
      if (a.hp <= 0) continue;
      if (end !== null) {
        set(a, winner < 0 ? 'tired' : a.team === winner ? 'win' : 'lose', t);
        a.vx = a.vz = 0;
        continue;
      }
      const age = t - a.since;
      a.energy = Math.min(1, a.energy + (0.065 + 0.08 * a.stamina) / HZ);
      if (a.action === 'strike' && age >= 0.21 && !a.resolved) {
        a.resolved = true;
        const b = people[a.target];
        if (b.hp > 0 && dist(a, b) < 1.36) {
          const roll = rand();
          let kind = 'hit';
          if (b.action !== 'strike' && roll < 0.18 * b.speed * b.energy) kind = 'dodge';
          else if (b.action === 'guard' && roll < 0.48 * b.morale) kind = 'block';
          if (kind === 'hit') b.hp -= 10 + 14 * a.strength + 5 * rand() + Math.min(16, t * 0.6);
          if (b.hp <= 0) kind = 'fall';
          set(b, kind, t);
          b.next = Math.max(b.next, t + 0.24);
          if (b.hp > 0 && kind === 'hit' && rand() > 0.62 * b.morale) b.recover = t + 0.69;
          const push = kind === 'block' ? 0.72 : kind === 'dodge' ? 2 : 3.85;
          b.vx = Math.sin(a.yaw) * push;
          b.vz = Math.cos(a.yaw) * push;
          events.push({ t, kind, x: b.x, z: b.z, source: a.id, target: b.id });
        }
      }
      const locked = (a.action === 'strike' && age < 0.52) || (['hit', 'dodge', 'block'].includes(a.action) && age < 0.33);
      if (locked) {
        a.vx *= 0.81;
        a.vz *= 0.81;
      } else {
        let b = people[a.target];
        if (!b || b.hp <= 0 || tick % 9 === a.id % 9) {
          let cost = Infinity;
          for (const other of active) {
            if (other.team === a.team || other.hp <= 0) continue;
            const crowd = pressure[other.id] - (other === b ? 1 : 0);
            const rank =
              dist(a, other) + crowd * 1.65 - (other.target === a.id ? 0.38 : 0) - (other === b ? 0.24 : 0) + rand() * 0.24;
            if (rank < cost) {
              cost = rank;
              b = other;
            }
          }
        }
        if (!b || b.hp <= 0) continue;
        if (a.target >= 0) pressure[a.target]--;
        a.target = b.id;
        pressure[b.id]++;
        const d = dist(a, b),
          angle = Math.atan2(b.x - a.x, b.z - a.z);
        a.yaw += clamp(Math.atan2(Math.sin(angle - a.yaw), Math.cos(angle - a.yaw)), 0.39);
        let speed = 0,
          side = 0;
        if (t < 0.28 + a.delay) set(a, 'guard', t);
        else if (t < a.recover) {
          set(a, 'walk', t);
          speed = -2.3;
          side = 1.6 * a.flank;
        } else if (a.energy < 0.13 || (a.action === 'tired' && a.energy < 0.36)) {
          set(a, 'tired', t);
          speed = d < 1.6 ? -0.78 : 0;
        } else if (d > 1.03) {
          speed = Math.min((d - 0.84) * 5, (d > 3.2 ? 5 : 3.3) * a.speed);
          // Obejście skupiska zamiast pchania się za plecami pierwszego rzędu.
          side = a.flank * Math.min(2.6, (d - 1) * 0.92);
          if (pressure[b.id] > 1 && d > 1.3 && b.target !== a.id) {
            side += Math.sign(a.flank) * 1.9;
            speed *= 0.68;
          }
          set(a, speed > 3.45 ? 'sprint' : speed > 1.65 ? 'run' : 'walk', t);
        } else if (t >= a.next) {
          set(a, 'strike', t);
          a.resolved = false;
          a.next = t + 0.72 + rand() * 0.45 + 0.54 * (1 - a.speed) + 0.48 * (1 - a.morale);
          a.energy -= 0.37 - 0.18 * a.stamina;
        } else {
          set(a, 'guard', t);
          side = a.flank * (1.15 - 0.45 * a.strength) + 0.4 * Math.sin(a.id + t * 2);
          speed = d < 0.81 ? -0.68 : 0;
        }
        const sn = Math.sin(a.yaw),
          cs = Math.cos(a.yaw);
        a.vx += (speed * sn + side * cs - a.vx) * 0.43;
        a.vz += (speed * cs - side * sn - a.vz) * 0.43;
        a.stride += ((Math.sign(speed || 1) * Math.hypot(speed, side)) / HZ) * 3.65;
      }
      a.x += a.vx / HZ;
      a.z += a.vz / HZ;
    }
    separate(active);
    separate(active);
    frames.push(people.map(({ x, z, yaw, action, since, stride, hp }) => ({ x, z, yaw, action, since, stride, hp })));
    if (end !== null && t >= end + 2) break;
  }
  return { frames, events, winner, score, end, duration: (frames.length - 1) / HZ };
}
