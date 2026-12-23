// Witnesses: people hanging around each place, re-rolled every half hour of game time.
// They're what fills the noise meter. Shared by every site: a place can shape its own crowd with
//   place.offHoursCrowd(rng) -> people there while it's closed (null/undefined = nobody)
//   place.witnessSpot(i, night, rng) -> { x, z, y } to stand somewhere other than by the door
// They also have habits: chat in pairs, check a phone, stroll a few steps, wave, and film you
// when you make a racket.
import * as THREE from 'three';
import { makePerson } from './models.js';
import { inHours } from './jobs.js';
import { bakeStatic } from './bake.js';
import { peopleReady, makeCharacter } from './people.js';
import { G, rng, mulberry32 } from './game.js';
import { groundHeight, offStreet } from './characters/ground.js';

const SHIRTS = [0xc0392b, 0x2e86de, 0x27ae60, 0xf39c12, 0x8e44ad, 0xecf0f1, 0x34495e, 0xd35400];
export const SKINS = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
const peoplePool = [];
const SHADOW_DIST = 38;

// Nudge a standing spot out of walls, so nobody loiters inside a building.
function clearSpot(x, z) {
  const m = 0.45;
  for (const b of G.world.colliders) {
    if (b.vehicleOnly) continue;
    if (x <= b.minX - m || x >= b.maxX + m || z <= b.minZ - m || z >= b.maxZ + m) continue;
    const exits = [[x - b.minX + m, b.minX - m, z], [b.maxX + m - x, b.maxX + m, z],
      [z - b.minZ + m, x, b.minZ - m], [b.maxZ + m - z, x, b.maxZ + m]].sort((p, q) => p[0] - q[0]);
    [, x, z] = exits[0];
  }
  return { x, z };
}
// Somewhere a person could actually be: not in a wall, the road or the lake.
function isClear(x, z) {
  const wall = clearSpot(x, z), road = offStreet(x, z), lake = G.world.lake;
  return wall.x === x && wall.z === z && road.x === x && road.z === z && !(lake && z > lake.shoreZ - 1);
}

export function refreshPeople() {
  const scene = G.scene;
  for (const p of G.people) {
    if (p.char) { p.mesh.visible = false; peoplePool.push(p); } else scene.remove(p.mesh);
  }
  G.people = [];
  const h = G.state.hours;
  const night = h < 6 || h >= 21;
  for (const place of G.world.places) {
    const closed = !inHours(h, place.open);
    const offHours = closed ? place.offHoursCrowd?.(rng) : null;
    if (closed && offHours == null) continue;
    let n = closed ? offHours : place.witnesses;
    if (place.kind === 'home') n = !night && rng() < 0.12 ? 1 : 0;
    else if (place.kind === 'bar') n = h >= 19 || h < 1 ? n + 2 : n;
    else if (night) n = Math.floor(n / 2);
    const here = [];
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, d = 1.5 + rng() * 5;
      let x = place.door.x + Math.cos(a) * d, z = place.door.z + Math.sin(a) * d;
      let p;
      if (peopleReady()) {
        p = peoplePool.pop();
        if (!p) { const char = makeCharacter(rng); scene.add(char.mesh); p = { char, mesh: char.mesh }; }
        const r = rng();
        p.idleClip = r < 0.55 ? 'Idle' : 'Idle_Neutral';
        p.char.currentName = null;
        p.char.play(p.idleClip, { fade: 0, offset: rng() * 2 });
      } else {
        const mesh = makePerson({ shirt: SHIRTS[Math.floor(rng() * SHIRTS.length)], pants: 0x2c3e50, skin: SKINS[Math.floor(rng() * SKINS.length)] });
        bakeStatic(mesh); mesh.userData.parts = null;
        scene.add(mesh);
        p = { mesh };
      }
      p.place = place; p.phase = rng() * 10;
      p.baseRot = rng() * Math.PI * 2;
      let py = null;
      const spot = place.witnessSpot?.(i, night, rng);
      if (spot) { x = spot.x; z = spot.z; py = spot.y; }
      else {
        ({ x, z } = offStreet(x, z));
        for (const o of here) {                                   // elbow room
          const dx = x - o.x, dz = z - o.z, gap = Math.hypot(dx, dz);
          if (gap < 0.8) { const k = (0.8 - gap) / (gap || 1); x += (dx || 0.8) * k; z += dz * k; }
        }
        ({ x, z } = clearSpot(x, z));                             // walls get the last word
      }
      p.x = x; p.z = z;
      p.mesh.position.set(p.x, py ?? groundHeight(x, z), p.z);
      p.mesh.rotation.y = p.baseRot;
      p.mesh.visible = true;
      settle(p, !!spot);
      here.push(p);
      G.people.push(p);
    }
    pairUp(here);
  }
}

// What this person gets up to. Its own dice, so habits don't shift the rest of the game.
function settle(p, fixed) {
  const own = mulberry32((Math.floor(p.phase * 1e5) ^ Math.floor(p.baseRot * 1e6)) >>> 0);
  const roll = own();
  p.own = own;
  p.act = roll < 0.34 ? 'stand' : roll < 0.5 ? 'crossed' : roll < 0.63 ? 'phone' : roll < 0.74 ? 'hips' : fixed ? 'stand' : 'stroll';
  p.fixed = fixed;
  p.home = { x: p.x, z: p.z };
  p.goal = null;
  p.wait = own() * 6;
  p.delay = 0.3 + own() * 4;          // how long before they react to a racket
  p.alarm = 0;
  p.friendly = own() < 0.25;
  p.waving = 0;
  p.waved = false;
  p.partner = null;
  p.animDt = 0;
  p.third = Math.floor(own() * 3);
  if (p.char) { p.char.pose = null; p.char.gaze = null; p.char.poseWeight = 0; p.char.last = null; }
}

// Two people near each other turn and talk.
function pairUp(list) {
  const free = list.filter((p) => !p.fixed && p.act !== 'phone');
  while (free.length > 1) {
    const a = free.shift();
    let best = -1, gap = 4.5;
    free.forEach((b, i) => { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < gap) { gap = d; best = i; } });
    if (best < 0 || a.own() < 0.3) continue;
    const b = free.splice(best, 1)[0];
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    const dx = (b.x - a.x) / (gap || 1), dz = (b.z - a.z) / (gap || 1);
    for (const [p, s] of [[a, -1], [b, 1]]) {
      const x = mx + dx * 0.55 * s, z = mz + dz * 0.55 * s;
      if (isClear(x, z)) { p.x = x; p.z = z; p.mesh.position.set(x, groundHeight(x, z), z); }
      p.act = 'chat';
    }
    a.partner = b; b.partner = a;
    for (const [p, q] of [[a, b], [b, a]]) { p.baseRot = Math.atan2(q.x - p.x, q.z - p.z); p.mesh.rotation.y = p.baseRot; }
  }
}

const turnToward = (mesh, want, k) => {
  mesh.rotation.y += Math.atan2(Math.sin(want - mesh.rotation.y), Math.cos(want - mesh.rotation.y)) * Math.min(1, k);
};

// Wander a few steps from your spot and back.
function stroll(p, dt) {
  if (!p.goal) {
    p.wait -= dt;
    if (p.wait > 0) return null;
    const away = Math.hypot(p.x - p.home.x, p.z - p.home.z) > 0.5;
    const a = p.own() * Math.PI * 2, d = 1.8 + p.own() * 2.8;
    const goal = away ? p.home : { x: p.home.x + Math.cos(a) * d, z: p.home.z + Math.sin(a) * d };
    if (!isClear(goal.x, goal.z) || !isClear((goal.x + p.x) / 2, (goal.z + p.z) / 2)) { p.wait = 1; return null; }
    p.goal = goal;
    p.char.play('Walk', { fade: 0.3 });
  }
  const dx = p.goal.x - p.x, dz = p.goal.z - p.z, d = Math.hypot(dx, dz);
  if (d < 0.12) { stopWalking(p); return null; }
  const step = Math.min(d, 0.85 * dt);
  p.x += dx / d * step; p.z += dz / d * step;
  p.mesh.position.set(p.x, groundHeight(p.x, p.z), p.z);
  return Math.atan2(dx, dz);
}
function stopWalking(p) {
  if (!p.goal) return;
  p.goal = null;
  p.wait = 3 + p.own() * 7;
  p.char.play(p.idleClip, { fade: 0.3 });
}

// Where to look, which way to face and what to do with your hands this moment.
function behave(p, t, dt, noisy, truck, you) {
  const ch = p.char, mesh = p.mesh;
  const eyes = mesh.position.y + 1.6;
  ch.gaze = null;
  if (noisy && Math.hypot(p.x - truck.x, p.z - truck.z) < 40) {
    // stare at the noisy tow truck, then cross arms or get a phone out
    stopWalking(p);
    p.alarm += dt;
    turnToward(mesh, Math.atan2(truck.x - p.x, truck.z - p.z), dt * 3);
    ch.gaze = { x: truck.x, y: 1.4, z: truck.z };
    ch.pose = p.alarm < p.delay ? null : p.act === 'phone' || p.delay > 2.8 ? 'film' : p.delay < 1.6 ? 'crossed' : 'hips';
    return;
  }
  p.alarm = 0;
  let want = p.baseRot + Math.sin(t * 0.3 + p.phase) * 0.15;
  let pose = p.act === 'crossed' || p.act === 'phone' || p.act === 'hips' ? p.act : null;
  if (p.act === 'stroll') want = stroll(p, dt) ?? mesh.rotation.y;
  else if (p.act === 'chat' && p.partner) {
    ch.gaze = { x: p.partner.x, y: eyes, z: p.partner.z };
    // take turns: one gestures while the other listens
    const mine = Math.floor((t + p.partner.phase + p.phase) / 4) % 2 === (p.phase > p.partner.phase ? 0 : 1);
    pose = mine ? 'talk' : p.delay > 2.3 ? 'crossed' : p.delay < 1.2 ? 'hips' : null;
  }

  const toYou = you ? Math.hypot(p.x - you.x, p.z - you.z) : Infinity;
  if (toYou < 5 && !p.goal && p.act !== 'phone') {
    ch.gaze = { x: you.x, y: (you.y || 0) + 1.65, z: you.z };
    if (p.friendly && !p.waved) {
      p.waved = true; p.waving = 1.8;
      ch.play('Wave', { fade: 0.25 });
      want = Math.atan2(you.x - p.x, you.z - p.z);
    }
  } else if (toYou > 25) p.waved = false;
  if (p.waving > 0) {
    p.waving -= dt;
    pose = null;
    if (you) want = Math.atan2(you.x - p.x, you.z - p.z);
    if (p.waving <= 0) ch.play(p.idleClip, { fade: 0.4 });
  } else if (p.act === 'stand' && !ch.gaze) {
    // glance around every few seconds
    const beat = Math.floor((t + p.phase * 3) / 3.5);
    const yaw = mesh.rotation.y + Math.sin(beat * 12.9 + p.phase) * 1.1;
    ch.gaze = { x: p.x + Math.sin(yaw) * 5, y: eyes - 0.2 - (beat % 3) * 0.25, z: p.z + Math.cos(yaw) * 5 };
  }
  ch.pose = pose;
  turnToward(mesh, want, dt * 3);
}

const view = new THREE.Frustum(), viewMatrix = new THREE.Matrix4(), bounds = new THREE.Sphere(new THREE.Vector3(), 1.4);

export function animatePeople(t, dt, frameNo) {
  const truck = G.truck, camera = G.camera;
  const noisy = G.hook.active || G.hook.blown;
  const you = G.mode === 'foot' ? G.walker : null;
  view.setFromProjectionMatrix(viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const p of G.people) {
    if (!p.char) { p.mesh.rotation.y += Math.sin(t * 0.5 + p.phase) * 0.003; continue; }
    const d = Math.hypot(p.x - camera.position.x, p.z - camera.position.z);
    const near = d < G.quality.peopleDist && !p.hide;     // hide: in the way of a doorstep talk
    p.mesh.visible = near;
    if (!near) continue;
    p.char.skin.castShadow = d < SHADOW_DIST;
    // full-rate animation up close, every 3rd frame further out, none when out of shot
    p.animDt = Math.min(0.4, p.animDt + dt);
    bounds.center.set(p.x, p.mesh.position.y + 1, p.z);
    if (d > 8 && !view.intersectsSphere(bounds)) continue;
    if (d >= 30 && frameNo % 3 !== p.third) continue;
    behave(p, t, p.animDt, noisy, truck, you);
    p.char.mixer.update(p.animDt);
    p.animDt = 0;
  }
}
