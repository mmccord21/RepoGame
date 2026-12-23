// Lake site: boat repos at Lakeside Marina. Moored boats and hull checks on foot, hot-wiring,
// piloting the boat (ride mode 'boat') to Bayside Recovery, and the lake patrol.
// The water, piers and slips themselves are built by ../lake.js.
import * as THREE from 'three';
import { BOAT_TYPES, BOAT_NAMES, sighting, makeHullId } from '../jobs.js';
import * as Prep from '../prep.js';
import { saveState } from '../state.js';
import * as UI from '../ui.js';
import { bakeStatic } from '../bake.js';
import { buildLake } from '../lake.js';
import { Boat } from '../boatphys.js';
import { makeBoat, boatParts } from '../boatmodels.js';
import { Kit, matrix, merge, meshes } from '../boatkit.js';
import { Wake } from '../boatfx.js';
import { addLight, usingLightMap } from '../nightlights.js';
import { makeCharacter, makePlayerCharacter, peopleReady } from '../people.js';
import { G, keys, mulberry32, fmt } from '../game.js';
import { backToTruck, stowPlayer, updateCamera } from '../player.js';
import { HOME_TOWN } from '../towns.js';
import { startSettlement, inspectAsset, pullCase } from '../casework.js';

let wake = null, helmsman = null, delivered = null;

export const lake = {
  id: 'lake',
  name: 'Lakeside Marina',

  build() {
    const world = G.world;
    const spec = world.def.marina;
    const L = world.lake = buildLake(G.scene, world, spec);       // water + marina north of town
    const marina = world.places.find((p) => p.id === 'marina');
    // Liveaboards and night fishermen hang around the big marina after it closes (nobody does at the small one)...
    if (spec.liveaboards) marina.offHoursCrowd = (r) => 1 + (r() < 0.5 ? 1 : 0);
    // ...and out on the piers (everyone but the first person by day).
    marina.witnessSpot = (i, night, r) => {
      if (!(i > 0 || night)) return null;
      const sl = L.slips[Math.floor(r() * L.slips.length)];
      return { x: sl.board.x, z: sl.board.z + (r() - 0.5) * 6, y: L.dockY };
    };
    lightMarina(L, marina);
  },

  // North of town: Marina Rd, the marina lot and the water.
  contains: (x, z) => z > G.world.B2 + 20,
  populate: spawnMarina,
  chasing: () => !!G.patrol || G.patrolTimer > 0,
  modes: { boat: { cam: [[13, 5], [22, 9], [4, 70]] } },

  waypoint() {
    const L = G.world.lake;
    if (G.mode === 'boat') return { x: L.recovery.x, z: L.recovery.z, name: L.recovery.name };
    const job = boatJobHere();
    if (job?.slipKnown && !job.hooked && G.waypointId === 'marina-slip') {
      const sl = L.slips[job.slipIdx];
      return { x: sl.board.x, z: sl.board.z, name: `Slip ${sl.id}` };
    }
    return null;
  },

  footPrompts,

  updateRide(dt) { if (G.mode === 'boat') updateBoating(dt); },

  update(dt, t) {
    resumeAboard();
    updateHotwire(dt);
    updatePatrol(dt);
    G.world.lake.update(t);
    if (usingLightMap()) G.world.lake.poolMesh.visible = false;   // the lamps light the planks themselves
    if (G.marina) G.marina.visible = Math.hypot(G.focus.x, G.focus.z - 370) < 330;
    updateInspect();
  },

  // Asking around the marina can turn up the slip number: point the GPS at it.
  beforeKnock(job) {
    const wasKnown = job.slipKnown;
    return () => {
      if (job.kind === 'boat' && job.slipKnown && !wasKnown) { G.waypointId = 'marina-slip'; UI.toast(`GPS set: slip ${G.world.lake.slips[job.slipIdx].id}. Park, press F to get out, and walk the pier.`); }
    };
  },

  // The file closed while you were at the helm: you're off the boat (a failed repo leaves it behind).
  onJobEnd(success) {
    if (!G.boating) return;
    if (!success) G.scene.remove(G.boating.boat.mesh);
    else delivered = G.boating.boat.mesh;
    leaveHelm();
    G.boating = null;
  },
};

// Each town has its own water: a boat file only concerns the marina of the town it was written for.
function boatJobHere() {
  const job = G.state.job;
  return job?.kind === 'boat' && (job.town || HOME_TOWN) === G.world.town ? job : null;
}
const targetOpts = (job) => ({ model: job.vehicle.model, color: job.vehicle.color, name: job.vehicle.name, reg: job.vehicle.plate });

// ---------------- Marina: moored boats ----------------
// Everyone's boat but the one you're after is merged pier by pier (hulls, ropes, fenders and all),
// so a full marina costs a handful of draw calls. Rails, cleats and the like drop out at a distance.
function spawnMarina(seed) {
  const L = G.world.lake;
  if (!L) return;
  if (G.marina) {
    G.scene.remove(G.marina);
    G.marina.traverse((o) => { if (o.userData.own) o.geometry.dispose(); });
  }
  if (delivered) { G.scene.remove(delivered); delivered = null; }
  G.marina = new THREE.Group();
  G.scene.add(G.marina);
  G.boatTarget = null;
  const r = mulberry32((seed ^ 0x5bd1e995) >>> 0);
  const job = G.state.job;
  const isBoatJob = !!boatJobHere();
  const models = Object.keys(BOAT_TYPES);
  let decoys = isBoatJob ? 2 : 0;
  const piers = new Map();      // pier x → { boats, ropes }
  for (const sl of L.slips) {
    sl.boat = null;
    let opts;
    if (isBoatJob && sl.idx === job.slipIdx) {
      if (job.hooked) continue;               // you took it: the slip stays empty
      opts = { ...targetOpts(job), target: true };
    } else if (r() < 0.72) {
      const name = BOAT_NAMES[Math.floor(r() * BOAT_NAMES.length)];
      opts = decoys-- > 0 && name !== job.vehicle.name
        ? { model: job.vehicle.model, color: job.vehicle.color, name }
        : { model: models[Math.floor(r() * models.length)], color: [0xf2f2ee, 0x1d2c52, 0xb3261e, 0xb8bcc2, 0x1f7f7a, 0xf2f2ee][Math.floor(r() * 6)], name };
      if (opts.name === job?.vehicle?.name) opts.name = 'SALTY DOG II';
      opts.reg = makeHullId(r);
    } else continue;
    const parts = boatParts(opts), pos = L.park(sl, parts);
    let mesh = null;
    if (opts.target) {
      mesh = makeBoat(opts);
      mesh.position.set(pos.x, L.waterY, pos.z); mesh.rotation.y = sl.rot;
      G.marina.add(mesh);
      // its ropes, fenders and shade stay behind in their own group until you cast off
      const ropes = new Kit();
      L.mooring(ropes, sl, parts, pos);
      const lines = meshes(merge([{ geos: { solid: ropes.geometry('solid') } },
        { geos: { shade: parts.geos.shade }, matrix: matrix(pos.x, L.waterY, pos.z, 0, sl.rot, 0) }]));
      lines.children.forEach((m) => { m.userData.own = true; });
      G.marina.add(lines);
      G.boatTarget = { mesh, lines, slip: sl };
    } else {
      let pier = piers.get(sl.pierX);
      if (!pier) piers.set(sl.pierX, pier = { boats: [], ropes: new Kit() });
      pier.boats.push({ geos: parts.geos, matrix: matrix(pos.x, L.waterY, pos.z, 0, sl.rot, 0) });
      L.mooring(pier.ropes, sl, parts, pos);
    }
    sl.boat = { mesh, name: opts.name, model: opts.model, isTarget: !!opts.target };
  }
  for (const [x, pier] of piers) {
    pier.boats.push({ geos: { solid: pier.ropes.geometry('solid') } });
    const batch = meshes(merge(pier.boats));
    batch.children.forEach((m) => { m.userData.own = true; });
    const fine = batch.getObjectByName('detail');
    if (fine) {
      const z = L.shoreZ + 32, lod = new THREE.LOD();
      fine.geometry.translate(-x, 0, -z);
      lod.position.set(x, 0, z);
      lod.addLevel(fine, 0);
      lod.addLevel(new THREE.Object3D(), 95);
      batch.add(lod);
    }
    G.marina.add(batch);
  }
}

// ---------------- Who's at the wheel ----------------
const _dir = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const _q = new THREE.Quaternion(), _w = new THREE.Quaternion(), _p = new THREE.Quaternion();
function standAtHelm(mesh, ch) {
  const [x, y, z] = mesh.userData.helm;
  ch.mesh.position.set(x, y, z);
  ch.mesh.rotation.set(0, 0, 0);
  ch.mesh.visible = true;
  mesh.add(ch.mesh);
  ch.play('Idle', { fade: 0 });
  return ch;
}
// Idle pose with both hands reached out to the wheel.
function steerPose(ch, dt) {
  ch.mixer.update(dt);
  ch.mesh.getWorldQuaternion(_w);
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    const arm = ch.bones[`UpperArm${s}`], elbow = ch.bones[`LowerArm${s}`], wrist = ch.bones[`Wrist${s}`];
    if (!arm || !elbow || !wrist) continue;
    for (const [bone, child, dir] of [[arm, elbow, [0.18 * k, -0.72, 0.67]], [elbow, wrist, [-0.12 * k, 0.02, 1]]]) {
      ch.keep(bone);                  // hand it back to the animation next frame
      bone.getWorldPosition(_a); child.getWorldPosition(_b);
      _q.setFromUnitVectors(_b.sub(_a).normalize(), _dir.fromArray(dir).normalize().applyQuaternion(_w));
      _q.multiply(bone.getWorldQuaternion(_p));
      bone.parent.getWorldQuaternion(_p).invert();
      bone.quaternion.copy(_p.multiply(_q));
    }
  }
}
// You're no longer driving: take yourself out of the boat and drop the wake.
function leaveHelm() {
  helmsman?.mesh.removeFromParent();
  if (wake) { wake.group.visible = false; wake.reset(); }
}

// ---------------- Boat repo: checking, hot-wiring, piloting ----------------
// On-foot prompt candidates at the slips.
function footPrompts() {
  const W = G.walker, job = G.state.job, L = G.world.lake;
  const out = [];
  for (const sl of L?.slips || []) {
    if (!sl.boat) continue;
    const d = Math.hypot(W.x - sl.board.x, W.z - sl.board.z);
    if (d > 2.8) continue;
    if (sl.boat.isTarget && job?.confirmed) {
      const hw = hotwireTime(), plan = boatPrep();
      const pre = plan.steps.length ? `${plan.steps.join(', ')}, then ` : '';
      const warn = plan.blocked ? `\n⚠ ${plan.blocked.label}: it won't start without a jump pack or a mechanic` : '';
      out.push({ d: d - 1, text: `Hold E — ${pre}hot-wire "${sl.boat.name}"${warn}\n${boatRisk(hw)}`, hold: true, kind: 'hotwire', getProgress: () => G.hotwire });
    } else {
      out.push({ d, text: `[E] Check hull ID — "${sl.boat.name}"`, action: () => checkHull(sl) });
    }
  }
  return out;
}

function updateInspect() {
  const job = G.state.job;
  if (!job || job.inspected || job.hooked || !job.confirmed || job.kind !== 'boat') return;
  const bt = G.boatTarget;
  if (G.mode === 'foot' && bt && Math.hypot(G.walker.x - bt.slip.board.x, G.walker.z - bt.slip.board.z) < 4) inspectAsset();
}

function checkHull(sl) {
  const job = G.state.job;
  if (job?.kind !== 'boat') { UI.toast(`"${sl.boat.name}" — no boat case open.`); return; }
  if (sl.boat.isTarget) {
    if (!job.confirmed) { job.confirmed = true; job.notes.push(`FOUND IT: "${sl.boat.name}" in slip ${sl.id}, hull ${job.vehicle.plate} (${fmt()}).`); saveState(G.state); }
    sighting(job, G.state.day, G.state.hours, 'marina', `Hull ID confirmed in slip ${sl.id}`);
    UI.toast(`✔ Hull ${job.vehicle.plate} matches. Hold E to hot-wire it.`, 'money');
  } else {
    const same = sl.boat.model === job.vehicle.model;
    UI.toast(same ? `✖ "${sl.boat.name}" — same kind of boat, wrong hull ID.` : `✖ "${sl.boat.name}" — not ours.`, 'bad');
  }
}

// Noise while hot-wiring at the marina: office staff by day, liveaboards on the docks at night.
function boatNoise() {
  const spec = G.world.def.marina;
  const h = G.state.hours, day = h >= spec.open[0] && h < spec.open[1];
  const sl = G.world.lake.slips[G.state.job.slipIdx];
  let rate = day ? 6 : spec.liveaboards ? 2 : 1, seen = 0;
  const why = [day ? 'marina open' : 'marina closed'];
  for (const w of G.people) if (Math.hypot(w.x - sl.x, w.z - sl.z) < (day ? 45 : 22)) seen++;
  seen = Math.min(seen, 6);
  rate += seen * (day ? 4 : 3);
  if (seen) why.push(`${seen} ${seen === 1 ? 'person' : 'people'} nearby`);
  if (G.state.job.spooked) { rate *= 1.5; why.push('owner spooked'); }
  const prep = boatPrep();
  if (prep.noise > 1.01) { rate *= prep.noise; why.push('prep work'); }
  return { rate, why };
}
function boatPrep() {
  const job = G.state.job;
  return job?.kind === 'boat' ? Prep.prepPlan(job, G.state) : { time: 0, noise: 1, steps: [], used: [] };
}
function hotwireTime() { return (G.state.upgrades.marineKit ? 3.5 : 7) + boatPrep().time; }
function boatRisk(time) {
  const { rate, why } = boatNoise();
  const total = rate * time + G.hook.alert;
  const level = total < 35 ? 'LOW' : total < 70 ? 'MEDIUM' : total < 100 ? 'HIGH' : "YOU'LL GET CAUGHT";
  return `risk: ${level} (${why.join(', ')})${total >= 70 ? ' — come back after dark' : ''}`;
}
function updateHotwire(dt) {
  const p = G.prompt;
  const holding = G.mode === 'foot' && p?.kind === 'hotwire' && keys.KeyE && !G.dialogOpen && !G.phoneOpen;
  if (!holding) { G.hotwire = Math.max(0, G.hotwire - dt * 0.05); return; }
  G.hotwire += dt / hotwireTime();
  G.hook.alert += boatNoise().rate * dt;
  if (G.hook.alert >= 100 && !G.hook.blown) {
    G.hook.blown = true;
    UI.toast('Someone on the docks is yelling for lake patrol!', 'bad');
    G.patrolTimer = G.state.upgrades.scanner ? 22 : 12;
  }
  if (G.hotwire >= 1) {
    G.hotwire = 0;
    const job = G.state.job, plan = boatPrep();
    // Kit and brute force both happened during the hold, so those problems are dealt with.
    for (const u of plan.used) { job.fixed[u.problem] = true; job.notes.push(`${Prep.PROBLEMS[u.problem].label}: handled with the ${Prep.KIT[u.tool].name.toLowerCase()}.`); if (Prep.PROBLEMS[u.problem].kitCost) { G.state.money -= Prep.PROBLEMS[u.problem].kitCost; Prep.addCost(job, 'Fuel for the boat', Prep.PROBLEMS[u.problem].kitCost); } }
    for (const k of Prep.openProblems(job)) { const p = Prep.PROBLEMS[k]; if (!p.blocks && !p.slow) { job.fixed[k] = true; job.notes.push(`${p.label}: had to ${p.bruteVerb}.`); } }
    if (plan.blocked) {
      UI.showDialog('Click.', `Wires crossed, and... nothing. ${plan.blocked.see} You need a jump pack from the yard, or a ${plan.blocked.pro.who.toLowerCase()} ($${plan.blocked.pro.cost}, from your phone's Case tab).`);
      saveState(G.state);
      return;
    }
    boardBoat();
  }
}

function boardBoat() {
  const job = G.state.job, bt = G.boatTarget, L = G.world.lake;
  job.hooked = true;
  job.notes.push(`Hot-wired "${job.vehicle.name}" out of slip ${bt.slip.id} (${fmt()}).`);
  G.marina.remove(bt.mesh);
  G.marina.remove(bt.lines);          // lines off
  takeHelm(bt.mesh, { x: bt.mesh.position.x, z: bt.mesh.position.z, rot: bt.slip.rot });
  UI.toast(`You're in. Back out (S), then run it to ${L.recovery.name} on the east shore.`, 'money');
  if (lowOnFuel(job)) {
    job.notes.push('Ran it on fumes, slowly.');
    UI.toast('Fuel gauge on E. Keep it slow or you won\'t make the ramp.', 'bad');
  }
  saveBoatPos();
  saveState(G.state);
}

const lowOnFuel = (job) => job.cond?.fuel && !job.fixed?.fuel;

// Under way: the boat is yours to drive and you're at the wheel.
function takeHelm(mesh, at) {
  const job = G.state.job;
  const boat = new Boat(mesh, { ...at, length: mesh.userData.length || 6, width: mesh.userData.width || 2.4, maxSpeed: BOAT_TYPES[job.vehicle.model].maxSpeed * (lowOnFuel(job) ? 0.45 : 1) });
  boat.y = G.world.lake.waterY;
  G.scene.add(mesh);
  if (!wake) { wake = new Wake(); G.scene.add(wake.group); }
  wake.group.visible = true;
  if (peopleReady()) standAtHelm(mesh, helmsman ||= makePlayerCharacter());
  G.boating = { boat };
  stowPlayer();
  G.mode = 'boat'; G.ride = boat;
  G.waypointId = null;
}

// The save carries where the boat is, so a reload can't leave you with the boat on paper and none in the water.
function saveBoatPos() {
  const { x, z, rot } = G.boating.boat;
  G.state.job.boatAt = { x, z, rot };
}

// The case says you have the boat but you're not in it (the page was reloaded): back to the wheel.
function resumeAboard() {
  const job = boatJobHere();
  if (G.boating || !job?.hooked || job.settling) return;
  const mesh = makeBoat(targetOpts(job));
  let at = job.boatAt;
  if (!at) {                                                  // no saved position: start from its slip
    const L = G.world.lake, sl = L.slips[job.slipIdx], pos = L.park(sl, boatParts(targetOpts(job)));
    at = { x: pos.x, z: pos.z, rot: sl.rot };
  }
  takeHelm(mesh, at);
  updateCamera(0, true);
  UI.toast(`Back at the wheel of "${job.vehicle.name}".`);
}

function updateBoating(dt) {
  const b = G.boating.boat, L = G.world.lake;
  const input = G.dialogOpen ? {} : {
    throttle: (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0),
    steer: (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0),
  };
  b.update(dt, input, L);
  saveBoatPos();                  // goes to disk with the next autosave
  wake?.update(b, dt, L.waterY, 1 - G.world.night * 0.85);
  if (helmsman?.mesh.parent) steerPose(helmsman, dt);
  const rc = L.recovery;
  if (Math.hypot(b.x - rc.x, b.z - rc.z) < rc.radius && Math.abs(b.speed) < 4 && !G.state.job?.settling) deliverBoat();
}

function deliverBoat() {
  const b = G.boating.boat;
  if (G.patrol) { removePatrol(); UI.toast('Lake patrol checks the paperwork and peels off.'); }
  G.patrolTimer = 0;
  leaveHelm();
  b.speed = 0; b.vx = b.vz = 0;
  delivered = b.mesh;
  G.boating = null;
  backToTruck();
  UI.toast(`${G.world.lake.recovery.name}: "Nice and clean. We'll run you back to your truck."`, 'money');
  saveState(G.state);             // at the yard: a reload during the settlement cards delivers it again
  startSettlement();
}

// ---------------- Night lamps ----------------
function lightMarina(L, marina) {
  for (const p of L.lamps) addLight({ x: p.x, y: p.y + p.h, z: p.z, r: p.r * 2.1, i: 1.35, color: 0xffc680 });
  const { x, z } = marina.door;                  // the office porch and its windows face the lot
  addLight({ x, y: 2.4, z: z + 0.5, r: 8, i: 1.15, color: 0xffbd6e, nz: -1 });
  for (const dx of [-4, 3.6, 6.8, 10]) addLight({ x: x + dx, y: 1.8, z: z + 0.7, r: 5, i: 0.6, color: 0xffc27e, nz: -1 });
  for (const s of L.slips) addLight({ x: s.pierX + s.side * 1.1, y: 1.4, z: s.fingerZ, r: 3.6, i: 0.6, color: 0x9fd4ff });
}

// ---------------- Lake patrol ----------------
function spawnPatrol() {
  const L = G.world.lake, F = G.focus;
  let x = 0, z = 600;
  for (let k = 0; k < 30; k++) {
    const a = Math.random() * Math.PI * 2, d = 220 + Math.random() * 80;
    x = F.x + Math.cos(a) * d; z = F.z + Math.sin(a) * d;
    if (L.inWater(x, z)) break;
  }
  const mesh = makeBoat({ model: 'patrol' });
  G.scene.add(mesh);
  const officer = peopleReady() ? standAtHelm(mesh, makeCharacter(() => 0.5, { id: 'lake-patrol-23' })) : null;
  const foam = new Wake();
  G.scene.add(foam.group);
  G.patrol = { boat: new Boat(mesh, { x, z, rot: Math.atan2(F.x - x, F.z - z), length: 7, width: 2.9, maxSpeed: 14.5, thrust: 6 }), officer, wake: foam, bust: 0, lost: 0, flash: 0 };
  UI.toast('🚨 Lake patrol is on the water!', 'bad');
}
function updatePatrol(dt) {
  if (G.patrolTimer > 0) { G.patrolTimer -= dt; if (G.patrolTimer <= 0) spawnPatrol(); }
  const P = G.patrol;
  if (!P) return;
  const pb = P.boat, F = G.focus;
  const d = Math.hypot(F.x - pb.x, F.z - pb.z);
  let diff = Math.atan2(F.x - pb.x, F.z - pb.z) - pb.rot;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  pb.update(dt, { throttle: d < 9 ? 0 : Math.abs(diff) > 1.4 ? 0.3 : 1, steer: Math.max(-1, Math.min(1, diff * 2)) }, G.world.lake);
  P.wake.update(pb, dt, G.world.lake.waterY, 1 - G.world.night * 0.85);
  if (P.officer) steerPose(P.officer, dt);
  P.flash += dt;
  const on = Math.floor(P.flash * 6) % 2 === 0;
  for (const m of pb.mesh.userData.lightsRed || []) m.material.emissiveIntensity = on ? 3 : 0.1;
  for (const m of pb.mesh.userData.lightsBlue || []) m.material.emissiveIntensity = on ? 0.1 : 3;
  const slow = G.mode !== 'boat' || Math.abs(G.boating.boat.speed) < 3;
  if (d < 10 && slow) P.bust += dt; else P.bust = Math.max(0, P.bust - dt);
  if (P.bust > 1.5) return bustBoat();
  if (d > 260) { P.lost += dt; if (P.lost > 8) { removePatrol(); UI.toast('You lost the lake patrol.', 'money'); } }
  else P.lost = 0;
}
function removePatrol() {
  G.scene.remove(G.patrol.boat.mesh, G.patrol.wake.group);
  G.patrol = null;
}
function bustBoat() {
  const s = G.state;
  removePatrol(); G.patrolTimer = 0;
  const fine = Math.min(Math.max(0, s.money), 250);
  s.money -= fine;
  leaveHelm();
  if (G.boating) { G.scene.remove(G.boating.boat.mesh); G.boating = null; }
  backToTruck();
  UI.showDialog('Lake Patrol', `"Joyriding in somebody else's boat, at night, with half the marina yelling? You're done here." $${fine} citation, and the lender pulls the file.`);
  pullCase();
}
