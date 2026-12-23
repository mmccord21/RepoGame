// Town site: car repos. Parked cars and plate checks, the debtor's car on its schedule (and tailing it),
// tarps, LPR, hooking with the noise meter, towing to the impound, the angry owner, police, and traffic.
// The town's buildings and roads themselves come from world.js (built before any site).
import * as THREE from 'three';
import { makeCar, makePoliceCar, makePerson, makeMarker, CAR_MODELS, CAR_COLORS } from '../models.js';
import { Vehicle, carObstacles } from '../vehicle.js';
import { vehicleLocation, nextStop, makePlate, sighting } from '../jobs.js';
import * as Prep from '../prep.js';
import { makeRoadGraph, route, laneOffset, randomIntersection, AIDriver } from '../drive.js';
import { saveState } from '../state.js';
import * as UI from '../ui.js';
import { bakeStatic } from '../bake.js';
import { peopleReady, makeCharacter } from '../people.js';
import { groundHeight } from '../characters/ground.js';
import { hasVehicle, makeCarGLB, makePoliceGLB, buildParkedBatch, loadProp, buildPropBatch } from '../assets.js';
import { G, keys, rng, mulberry32, fmt } from '../game.js';
import { hitchPos } from '../player.js';
import { SKINS } from '../crowd.js';
import { carDesc, endJob, startSettlement, inspectAsset, resetHook } from '../casework.js';

let roadGraph = null, xsRoads = [], zsRoads = [];
let targetMarker = null;

export const town = {
  id: 'town',
  name: 'Town',

  // Static geometry: the town is already built by world.js, so nothing to add here.
  build() {},

  init() {
    roadGraph = makeRoadGraph(G.world);
    xsRoads = roadGraph.xs; zsRoads = roadGraph.zs;
    targetMarker = makeMarker(0xe0442f);
    targetMarker.visible = false;
    G.scene.add(targetMarker);
    G.hookTime = () => baseHookDuration();
  },

  load: loadProps,
  contains: (x, z) => Math.abs(x) < G.world.B2 + 20 && Math.abs(z) < G.world.B2 + 20,
  populate: populateTown,
  spawnAmbient: spawnTraffic,
  applyQuality(q) { if (G.lanterns) G.lanterns.visible = q.lanterns; },
  chasing: () => !!G.cop || G.copTimer > 0,
  obstacles,
  truckPrompts,

  onClock(dt, night) {
    if (G.lanternBulb) G.lanternBulb.emissiveIntensity = night ? 4 : 0;
    if (night !== G.wasNight) {   // headlights on AI cars
      G.wasNight = night;
      const cars = G.traffic.map((c) => c.v.mesh);
      if (G.target) cars.push(G.target.mesh);
      for (const m of cars) for (const l of m.userData.headlights || []) l.material.emissiveIntensity = night ? 1.2 : 0;
    }
    updateTargetLocation();
  },

  update(dt, t) {
    updateHook(dt);
    updateInspect();
    updateTarp(dt);
    updateTargetDrive(dt);
    updateTargetCover();
    updateTraffic(dt);
    updateLPR(dt);
    updateTow(dt);
    updateOwner(dt);
    updateCop(dt);
    updateTargetMarker(t);
  },

  // Success: the recovered car goes into the impound lot.
  onJobEnd(success) {
    const s = G.state;
    if (success && G.target && G.impound) {
      const impound = G.impound;
      const spot = impound.parking[s.jobsDone % impound.parking.length];
      const c = G.target;
      c.x = spot.x; c.z = spot.z; c.rot = spot.rot;
      c.mesh.position.set(c.x, 0, c.z); c.mesh.rotation.set(0, c.rot, 0);
      c.obstacles = carObstacles(c.x, c.z, c.rot, c.length, c.width);
      G.parked.push(c);
      G.target = null;
    }
    targetMarker.visible = false;
  },
  dropCase: dropTarget,
};

// For the debug panel (G.debug).
export { noiseRate, hookDuration };

function dropTarget() {
  if (G.target) { G.scene.remove(G.target.mesh); G.target = null; }
}

// ---------------- Parked cars ----------------
let parkedBatch = null, pendingBatch = [];
function clearParked() {
  const scene = G.scene;
  for (const c of G.parked) if (c.mesh) scene.remove(c.mesh);
  if (parkedBatch) { scene.remove(parkedBatch); parkedBatch.traverse((o) => { if (o.isInstancedMesh) o.dispose(); }); parkedBatch = null; }
  G.parked = [];
  if (G.target) { scene.remove(G.target.mesh); G.target = null; }
}

function addParked(x, z, rot, model, colorHex, colorName, plate) {
  let mesh = null;
  if (hasVehicle(model)) pendingBatch.push({ model, color: colorHex, x, z, rot }); // drawn by an instanced batch
  else {
    mesh = makeCar({ model, color: colorHex, plate });
    bakeStatic(mesh);
    mesh.position.set(x, 0, z); mesh.rotation.y = rot;
    G.scene.add(mesh);
  }
  const L = CAR_MODELS[model].length, W = CAR_MODELS[model].width;
  const c = { mesh, x, z, rot, model, colorName, plate, length: L, width: W, obstacles: carObstacles(x, z, rot, L, W) };
  G.parked.push(c);
  return c;
}

function populateTown(seed) {
  clearParked();
  pendingBatch = [];
  const r = mulberry32(seed);
  const job = G.state.job;
  const reserved = new Set();
  if (job) for (const [pid, idx] of Object.entries(job.spots)) reserved.add(`${pid}:${idx}`);
  const spots = [];
  for (const p of G.world.places) {
    p.parking.forEach((s, i) => { if (!s.blocked && !reserved.has(`${p.id}:${i}`)) spots.push({ p, s, i }); });
  }
  // shuffle
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
  const models = Object.keys(CAR_MODELS);
  let n = 0;
  // boats and planes are handled by their own sites; a car in another town isn't here unless you towed it in
  const carJob = job && job.kind !== 'boat' && job.kind !== 'plane' && (job.hooked || !job.town || job.town === G.state.town);
  const decoys = carJob && !job.hooked ? 3 : 0;
  for (const { p, s } of spots) {
    if (n >= G.quality.parked) break;
    if (p.kind === 'impound' && r() < 0.5) continue;
    let model = models[Math.floor(r() * models.length)];
    let col = CAR_COLORS[Math.floor(r() * CAR_COLORS.length)];
    if (n < decoys) { model = job.vehicle.model; col = CAR_COLORS.find((c) => c.hex === job.vehicle.color) || col; }
    addParked(s.x, s.z, s.rot, model, col.hex, col.name, makePlate(r));
    n++;
  }
  if (pendingBatch.length) { parkedBatch = buildParkedBatch(pendingBatch); G.scene.add(parkedBatch); }
  if (carJob) spawnTarget();
}

function spawnTarget() {
  const job = G.state.job, truck = G.truck;
  const opts = { model: job.vehicle.model, color: job.vehicle.color, plate: job.vehicle.plate };
  const mesh = hasVehicle(opts.model) ? makeCarGLB(opts) : makeCar(opts);
  G.scene.add(mesh);
  const L = CAR_MODELS[job.vehicle.model].length, W = CAR_MODELS[job.vehicle.model].width;
  G.target = { mesh, x: 0, z: 0, rot: 0, length: L, width: W, isTarget: true, plate: job.vehicle.plate,
    model: job.vehicle.model, colorName: job.vehicle.colorName, place: null, obstacles: [] };
  if (job.hooked) {
    G.target.x = truck.x - truck.fx * 8; G.target.z = truck.z - truck.fz * 8; G.target.rot = truck.rot;
    G.target.mode = 'towed';
  }
  updateTargetLocation(true);
}

// ---------------- The debtor's car ----------------
// It follows their schedule. If you're anywhere nearby it actually drives the
// streets (so you can stake out a place or tail it); far away it just moves between stops.
function targetDesired() {
  const job = G.state.job;
  const absNow = (G.state.day - 1) * 24 + G.state.hours;
  if (job.hideUntil && absNow < job.hideUntil) return { hidden: true };
  const loc = vehicleLocation(job, G.world, G.state.hours);
  return { loc: loc || nextStop(job, G.world, G.state.hours) };
}
const spotOf = (loc) => loc.place.parking[loc.spotIndex] || { x: loc.place.door.x, z: loc.place.door.z, rot: 0 };

function placeTargetAt(loc, arrived = false) {
  const t = G.target, job = G.state.job, sp = spotOf(loc), truck = G.truck;
  t.mode = 'parked'; t.driver = null;
  t.placeId = loc.place.id; t.place = loc.place;
  t.x = sp.x; t.z = sp.z; t.rot = sp.rot;
  t.mesh.position.set(t.x, 0, t.z); t.mesh.rotation.set(0, t.rot, 0);
  t.mesh.visible = true;
  t.obstacles = carObstacles(t.x, t.z, t.rot, t.length, t.width);
  if (arrived && Math.hypot(t.x - truck.x, t.z - truck.z) < 90) {
    UI.toast(`A ${carDesc(job)} just parked at ${loc.place.name}.`);
    const note = `Stakeout: watched a ${carDesc(job)} park at ${loc.place.name} (${fmt()}).`;
    if (!job.notes.includes(note)) job.notes.push(note);
    if (!job.leads.includes(loc.place.id)) job.leads.push(loc.place.id);
    sighting(job, G.state.day, G.state.hours, loc.place.id, `Stakeout: watched a ${carDesc(job)} pull in`);
  }
}

function updateTargetLocation(force = false) {
  const job = G.state.job, t = G.target, truck = G.truck;
  if (!job || !t || job.hooked) return;
  const want = targetDesired();
  if (want.hidden) {
    if (t.mode !== 'hidden') { t.mode = 'hidden'; t.placeId = null; t.place = null; t.driver = null; t.mesh.visible = false; t.obstacles = []; }
    return;
  }
  const destId = want.loc.place.id;
  if (force) { placeTargetAt(want.loc); return; }
  if (t.mode === 'driving' ? t.destId === destId : t.placeId === destId) return;
  const sp = spotOf(want.loc);
  const near = (t.mode !== 'hidden' && Math.hypot(t.x - truck.x, t.z - truck.z) < 350) || Math.hypot(sp.x - truck.x, sp.z - truck.z) < 350;
  if (!near || t.mode === 'hidden') placeTargetAt(want.loc);
  else startTargetDrive(want.loc);
}

function startTargetDrive(loc) {
  const t = G.target, job = G.state.job, sp = spotOf(loc), truck = G.truck;
  const from = t.mode === 'parked' ? t.place : null;
  if (from && Math.hypot(t.x - truck.x, t.z - truck.z) < 90) UI.toast(`The ${carDesc(job)} is pulling out of ${from.name}!`, 'bad');
  if (!t.vehicle) t.vehicle = new Vehicle(t.mesh, { length: t.length, width: t.width, maxSpeed: 15, accel: 7 });
  Object.assign(t.vehicle, { x: t.x, z: t.z, rot: t.rot, speed: 0 });
  const start = from ? from.door : { x: t.x, z: t.z };
  const pts = [];
  if (from) pts.push({ x: from.door.x, z: from.door.z });            // back out to the street
  pts.push(...laneOffset(route(roadGraph, start, loc.place.door)));
  pts.push({ x: loc.place.door.x, z: loc.place.door.z }, { x: sp.x, z: sp.z, rot: sp.rot });
  t.driver = new AIDriver(t.vehicle, { cruise: 10 });
  t.driver.setPath(pts, { reverseFirst: from ? 1.6 : 0 });
  Object.assign(t, { mode: 'driving', destId: loc.place.id, destLoc: loc, place: null, placeId: null, obstacles: [] });
  t.mesh.visible = true;
}

function updateTargetDrive(dt) {
  const t = G.target, job = G.state.job;
  if (!t || !job || job.hooked || t.mode !== 'driving') return;
  t.driver.update(dt, G.world.colliders, [G.truck, ...G.traffic.map((c) => c.v)]);
  t.x = t.vehicle.x; t.z = t.vehicle.z; t.rot = t.vehicle.rot;
  if (t.driver.done) placeTargetAt(t.destLoc, true);
}

// Spooked debtors throw a tarp over the car at night when it's parked at home.
function updateTargetCover() {
  const t = G.target, job = G.state.job;
  if (!t || !G.targetTarp) return;
  const h = G.state.hours;
  const nightKey = Math.floor(((G.state.day - 1) * 24 + h - 12) / 24);
  t.covered = !!job && !job.hooked && t.mode === 'parked' && job.spooked > 0 && t.place?.id === job.places.residence
    && (h >= 20 || h < 7) && job.tarpLifted !== nightKey;
  G.targetTarp.visible = t.covered;
  if (t.covered) {
    t.mesh.visible = false;
    G.targetTarp.position.set(t.x, 0, t.z);
    G.targetTarp.rotation.y = t.rot + G.tarpRotOffset;
  } else if (t.mode !== 'hidden') t.mesh.visible = true;
  t.nightKey = nightKey;
}

function updateTargetMarker(t) {
  const job = G.state.job;
  if (job && job.confirmed && !job.hooked && G.target?.mesh.visible) {
    targetMarker.visible = true;
    targetMarker.position.set(G.target.x, 0.05, G.target.z);
    targetMarker.userData.icon.position.y = 3.2 + Math.sin(t * 3) * 0.3;
    targetMarker.userData.icon.rotation.y = -t;
  } else targetMarker.visible = false;
}

function obstacles() {
  const out = [];
  for (const c of G.parked) out.push(...c.obstacles);
  if (G.target && G.target.mode === 'parked' && !G.state.job?.hooked) out.push(...G.target.obstacles);
  if (G.target && G.target.mode === 'driving') out.push(...carObstacles(G.target.x, G.target.z, G.target.rot, G.target.length, G.target.width));
  for (const c of G.traffic) out.push(...carObstacles(c.v.x, c.v.z, c.v.rot, c.length, c.width));
  return out;
}

// ---------------- Interactions from the truck ----------------
// Returns prompt candidates; `force` ones win outright (see truckPrompt in main.js).
function truckPrompts(spd) {
  const job = G.state.job, t = G.target, truck = G.truck;
  // Tailing: you can run the plate of the debtor's car while it's on the move.
  if (t && job && !job.hooked && t.mode === 'driving' && spd < 14 && Math.hypot(t.x - truck.x, t.z - truck.z) < 12) {
    return [{ force: true, text: `[E] Run plate ${t.plate}${t.checked ? '  ✔ MATCH' : ''}`, action: () => runPlate(t) }];
  }
  if (spd >= 2.5) return [];
  const out = [];
  const hp = hitchPos();
  // Tarps: decoy covered cars around town, and the debtor's car when they've hidden it.
  const tarpCands = G.tarps.filter((tp) => !tp.lifted);
  if (t?.covered) tarpCands.push({ x: t.x, z: t.z, target: true });
  for (const tp of tarpCands) {
    const d = Math.hypot(tp.x - truck.x, tp.z - truck.z);
    if (d < 7) out.push({ d, text: 'Hold E — lift the tarp and check the plate', hold: true, kind: 'tarp', tarp: tp, getProgress: () => G.tarpProgress });
  }
  // Cars: run plate / hook
  const cands = [...G.parked];
  if (t && t.mode === 'parked' && !t.covered && !job?.hooked) cands.push(t);
  for (const c of cands) {
    const d = Math.hypot(c.x - truck.x, c.z - truck.z);
    const dh = Math.hypot(c.x - hp.x, c.z - hp.z);
    if (c.isTarget && job?.confirmed && dh < 6.5) {
      const steps = carPrep().steps;
      return [{ force: true, text: `Hold E — ${steps.length ? `${steps.join(', ')}, then ` : ''}hook the ${carDesc(job)}\n${riskLabel()}`, hold: true, kind: 'hook', car: c }];
    }
    if (d < 9) out.push({ d, text: `[E] Run plate ${c.plate}${c.checked ? (c.isTarget ? '  ✔ MATCH' : '  ✖ no match') : ''}`, action: () => runPlate(c) });
  }
  return out;
}

function updateInspect() {
  const job = G.state.job, t = G.target, truck = G.truck;
  if (!job || job.inspected || job.hooked || !job.confirmed || job.kind === 'boat') return;
  if (G.mode === 'truck' && t?.mode === 'parked' && !t.covered && Math.abs(truck.speed) < 3 && Math.hypot(t.x - truck.x, t.z - truck.z) < 13) {
    inspectAsset();
  }
}

// Holding E on a tarp: takes 2 seconds; lifting the debtor's tarp makes some noise.
const TARP_JUNK = ['a dusty project car on flat tires', 'a rusted-out boat trailer', "somebody's lawn tractor", 'a half-restored muscle car', 'firewood and a broken grill'];
function updateTarp(dt) {
  const p = G.prompt;
  const holding = p?.kind === 'tarp' && keys.KeyE && !G.dialogOpen && !G.phoneOpen;
  if (!holding) { G.tarpProgress = Math.max(0, G.tarpProgress - dt); return; }
  const key = p.tarp.target ? 'target' : `decoy${p.tarp.idx}`;
  if (G.tarpFor !== key) { G.tarpFor = key; G.tarpProgress = 0; }
  G.tarpProgress += dt / 2;
  G.truck.speed = 0;
  if (p.tarp.target) {
    G.hook.alert += noiseRate() * 0.5 * dt;
    if (G.hook.alert >= 100 && !G.hook.blown) blowCover();
  }
  if (G.tarpProgress >= 1) {
    G.tarpProgress = 0;
    const job = G.state.job;
    if (p.tarp.target) {
      job.tarpLifted = G.target.nightKey;
      job.notes.push(`Found the car hidden under a tarp at ${G.target.place?.name} (${fmt()}).`);
      UI.toast('Got the tarp off — there it is.', 'money');
      runPlate(G.target);
    } else {
      p.tarp.lifted = true;
      hideTarpInstance(p.tarp);
      UI.toast(`Under the tarp: ${TARP_JUNK[Math.floor(rng() * TARP_JUNK.length)]}. Not it.`);
    }
  }
}
function hideTarpInstance(tp) {
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (const im of G.tarpBatch?.children || []) { im.setMatrixAt(tp.idx, zero); im.instanceMatrix.needsUpdate = true; }
  G.colliderRemove?.(tp.collider);
}

// LPR cameras: every plate within ~20 m gets read automatically.
let lprTimer = 0;
function updateLPR(dt) {
  if (!G.state.upgrades.lpr) return;
  lprTimer += dt;
  if (lprTimer < 0.25) return;
  lprTimer = 0;
  const job = G.state.job, t = G.target, truck = G.truck;
  for (const c of G.parked) if (!c.checked && Math.hypot(c.x - truck.x, c.z - truck.z) < 20) c.checked = true;
  if (job && t && !job.hooked && !job.confirmed && !t.covered && (t.mode === 'parked' || t.mode === 'driving')
    && Math.hypot(t.x - truck.x, t.z - truck.z) < 20) {
    UI.toast(`📷 LPR HIT — ${t.plate}!`, 'money');
    runPlate(t);
  }
}

function runPlate(c) {
  const job = G.state.job;
  c.checked = true;
  if (!job) { UI.toast(`${c.plate}: no active case to check against.`); return; }
  if (c.isTarget) {
    if (!job.confirmed) {
      job.confirmed = true;
      job.notes.push(`FOUND IT: plate ${c.plate} at ${c.place?.name || 'this spot'} (${fmt()}).`);
      saveState(G.state);
    }
    sighting(job, G.state.day, G.state.hours, c.mode === 'driving' ? null : c.place?.id, c.mode === 'driving' ? `Plate confirmed on the road near ${G.world.streetNameAt(c.x, c.z) || 'town'}` : `Plate confirmed, parked at ${c.place?.name || 'this spot'}`);
    UI.toast(c.mode === 'driving'
      ? `✔ ${c.plate} MATCHES. Tail it — see where it parks.`
      : `✔ ${c.plate} MATCHES. Back your hitch up to it and hold E to hook.`, 'money');
    if (c.mode === 'parked' && noiseRate() * hookDuration() >= 70) {
      UI.queueDialog('Your gut', `Too many eyes on this spot right now. Your notes say when ${job.debtor.first} is home and asleep — come back then. Hold T while parked to let time pass, or use Wait on your phone's Case tab.`);
    }
  } else {
    const same = c.model === job.vehicle.model && c.colorName === job.vehicle.colorName;
    UI.toast(same ? `✖ ${c.plate} — right make and color, wrong plate. Not ours.` : `✖ ${c.plate} — not a match.`, 'bad');
    if (same) sighting(job, G.state.day, G.state.hours, c.place?.id, `Ruled out a look-alike (${c.plate})${c.place ? ` at ${c.place.name}` : ''}`);
  }
}

// ---------------- Hooking / alert ----------------
function updateHook(dt) {
  const job = G.state.job, h = G.hook;
  const p = G.prompt;
  const holding = p?.kind === 'hook' && keys.KeyE && !G.dialogOpen && !G.phoneOpen;
  h.active = !!holding;
  if (!job || job.hooked) { h.alert = Math.max(0, h.alert - 8 * dt); return; }

  if (holding) {
    const hookTime = hookDuration();
    h.progress += dt / hookTime;
    p.progress = h.progress;
    G.truck.speed = 0;
    h.alert += noiseRate() * dt;

    if (h.alert >= 100 && !h.blown) blowCover();
    if (h.progress >= 1) completeHook();
  } else {
    h.progress = Math.max(0, h.progress - dt * 0.05);
    if (!h.blown && !(G.prompt?.kind === 'tarp' && keys.KeyE)) h.alert = Math.max(0, h.alert - 10 * dt);
  }
}

// Hook time: the rig sets the base, experience shaves time off (2% per repo, up to 30%).
function baseHookDuration() {
  const u = G.state.upgrades;
  const base = u.selfLoader ? 2 : u.wheelLift ? 3.5 : 6;
  return base * (1 - Math.min(0.3, (G.state.jobsDone || 0) * 0.02));
}
// Plus whatever the condition sheet adds: kit makes it quick, no kit means doing it the hard way.
function carPrep() {
  const job = G.state.job;
  return job && job.kind !== 'boat' ? Prep.prepPlan(job, G.state) : { time: 0, noise: 1, steps: [] };
}
function hookDuration() { return baseHookDuration() + carPrep().time; }

// Noise meter fill rate (% per second) for hooking the target where it sits now, plus why.
// Crowds and an awake owner are meant to be hard. Recon (when are they asleep?),
// waiting for the right hour, and a faster rig are how you beat it.
function noiseInfo() {
  const job = G.state.job, t = G.target;
  if (!job || !t) return { rate: 0, why: [] };
  const hours = G.state.hours;
  const night = hours < 6 || hours >= 20;
  const why = [];
  let rate = 0;
  const place = t.place;
  if (place) {
    if (place.id === job.places.residence) {
      const asleep = hours >= 23 || hours < 6;
      rate += asleep ? 3 : 9;
      why.push(asleep ? 'owner asleep' : 'owner home & awake');
    } else if (place.kind === 'bar') { rate += 7; why.push('owner inside the bar'); }
    else { rate += 6; why.push('owner inside'); }
  }
  const range = night ? 18 : 35;
  let seen = 0;
  for (const w of G.people) if (Math.hypot(w.x - t.x, w.z - t.z) < range) seen++;
  seen = Math.min(seen, 6);
  rate += seen * (night ? 3 : 4.5);
  if (seen) why.push(`${seen} ${seen === 1 ? 'person' : 'people'} nearby`);
  if (!night) why.push('daylight');
  if (job.spooked) { rate *= 1 + 0.5 * Math.min(2, job.spooked); why.push('debtor spooked'); }
  if (G.state.upgrades.quietRig) rate *= 0.6;
  const prep = carPrep();
  if (prep.noise > 1.01) { rate *= prep.noise; why.push('prep work'); }
  return { rate, why };
}
function noiseRate() { return noiseInfo().rate; }

function riskLabel() {
  const { rate, why } = noiseInfo();
  const total = rate * hookDuration() + G.hook.alert;
  const level = total < 35 ? 'LOW' : total < 70 ? 'MEDIUM' : total < 100 ? 'HIGH' : "YOU'LL GET CAUGHT";
  const tip = total >= 70 ? ' — hold T to wait for a quieter hour' : '';
  return `risk: ${level} (${why.join(', ')})${tip}`;
}

function blowCover() {
  const job = G.state.job, t = G.target;
  G.hook.blown = true;
  const place = t.place || G.world.places[0];
  let mesh, char = null;
  if (peopleReady()) { char = makeCharacter(rng, { gender: job.debtor.gender, id: job.debtor.name }); mesh = char.mesh; char.play('Run', { fade: 0 }); }
  else mesh = makePerson({ shirt: 0xffffff, pants: 0x1f3a5f, skin: SKINS[1] });
  mesh.position.set(place.door.x, 0, place.door.z);
  G.scene.add(mesh);
  G.owner = { mesh, char, x: place.door.x, z: place.door.z, phase: 0, chasing: true };
  UI.toast(`${job.debtor.first} spotted you! Finish fast or bail!`, 'bad');
  UI.queueDialog(job.debtor.name, `"HEY! THAT'S MY CAR! Get away from it!"`);
  if (!G.cop && G.copTimer <= 0) {
    G.copTimer = G.state.upgrades.scanner ? 24 : 14;
    UI.toast('Someone is calling the cops…', 'bad');
  }
}

function completeHook() {
  const job = G.state.job;
  job.hooked = true;
  G.target.mode = 'towed';
  G.hook.progress = 0;
  G.hook.active = false;
  targetMarker.visible = false;
  const prep = carPrep();
  for (const u of prep.used) { job.fixed[u.problem] = true; job.notes.push(`${Prep.PROBLEMS[u.problem].label}: handled with the ${Prep.KIT[u.tool].name.toLowerCase()}.`); }
  for (const k of Prep.openProblems(job)) { job.fixed[k] = true; job.notes.push(`${Prep.PROBLEMS[k].label}: had to ${Prep.PROBLEMS[k].bruteVerb}.`); }
  job.notes.push(`Hooked at ${G.target.place?.name || 'scene'} (${fmt()}).`);
  UI.toast(G.impound ? 'Hooked! Get it to Big Rick\'s impound lot.' : 'Hooked! Take Highway 9 back to Rick\'s in Port Hollis.', 'money');
  if (job.twists?.pet) UI.toast(`Wait... is that ${job.twists.pet} in the back seat?`, 'bad');
  G.waypointId = null;
  saveState(G.state);
}

function updateTow(dt) {
  const job = G.state.job, t = G.target, truck = G.truck;
  truck.speedCap = job?.hooked ? (G.state.upgrades.engine ? 21 : 16) : null;
  if (!job?.hooked || !t) return;
  const hp = hitchPos();
  let dx = hp.x - t.x, dz = hp.z - t.z;
  const d = Math.hypot(dx, dz) || 1;
  dx /= d; dz /= d;
  const off = t.length / 2 + 0.2;
  t.x = hp.x - dx * off; t.z = hp.z - dz * off;
  t.rot = Math.atan2(dx, dz);
  t.mesh.position.set(t.x, 0.35, t.z);
  t.mesh.rotation.set(-0.07, t.rot, 0, 'YXZ');
  t.mesh.visible = true;
  for (const w of t.mesh.userData.wheels || []) w.rotation.x += truck.speed * dt / 0.35;

  // Delivered?
  const at = G.world.placeAt(truck.x, truck.z);
  if (at?.kind === 'impound' && Math.abs(truck.speed) < 3 && !job.settling) {
    if (G.cop) { G.scene.remove(G.cop.v.mesh); G.cop = null; UI.toast('Cops check the paperwork. It\'s a legal repo — they leave.'); }
    G.copTimer = 0;
    truck.speed = 0;
    startSettlement();
  }
}

// ---------------- Owner on foot ----------------
function updateOwner(dt) {
  const o = G.owner;
  if (!o) return;
  const job = G.state.job, truck = G.truck;
  const tx = truck.x, tz = truck.z;
  const dx = tx - o.x, dz = tz - o.z;
  const d = Math.hypot(dx, dz);
  const spd = 5.5;
  if (d > 2.5) { o.x += dx / d * spd * dt; o.z += dz / d * spd * dt; }
  o.phase += dt * 10;
  o.mesh.position.set(o.x, groundHeight(o.x, o.z), o.z);
  o.mesh.rotation.y = Math.atan2(dx, dz);
  if (o.char) { o.char.play(d > 2.5 ? 'Run' : 'Punch_Right', { timeScale: d > 2.5 ? 1.1 : 1 }); o.char.mixer.update(dt); }
  else animateWalk(o.mesh, o.phase, 0.8);
  if (job && !job.hooked && d < 3.5) {
    // Confrontation: the attempt is blown. Owner drives the car off and hides it for a while.
    UI.showDialog(job.debtor.name, `"You're not taking my car!" ${job.debtor.first} jumps in and peels out. Car's gone for now — and ${job.debtor.first} will be watching. Try again later.`);
    job.spooked = (job.spooked || 0) + 1;
    job.hideUntil = (G.state.day - 1) * 24 + G.state.hours + 4;
    job.notes.push(`Confrontation with ${job.debtor.first} (${fmt()}). Car hidden for a few hours.`);
    G.target.placeId = '__gone';
    G.target.mesh.visible = false; G.target.obstacles = [];
    resetHook();
    saveState(G.state);
  } else if (job?.hooked && d > 45) {
    G.scene.remove(o.mesh); G.owner = null;
  }
}

function animateWalk(mesh, phase, amt) {
  const pts = mesh.userData.parts;
  if (!pts) return;
  const s = Math.sin(phase) * amt;
  pts.leftLeg.rotation.x = s; pts.rightLeg.rotation.x = -s;
  pts.leftArm.rotation.x = -s; pts.rightArm.rotation.x = s;
}

// ---------------- Police ----------------
const nearestIdx = (arr, v) => arr.reduce((bi, c, i) => (Math.abs(c - v) < Math.abs(arr[bi] - v) ? i : bi), 0);

function spawnCop() {
  const truck = G.truck;
  // pick an intersection 140–260 m away
  let best = null;
  for (const x of xsRoads) for (const z of zsRoads) {
    const d = Math.hypot(x - truck.x, z - truck.z);
    if (d > 140 && d < 260 && (!best || rng() < 0.3)) best = { x, z };
  }
  best ||= { x: xsRoads[0], z: zsRoads[0] };
  const mesh = hasVehicle('police') ? makePoliceGLB() : makePoliceCar();
  G.scene.add(mesh);
  const v = new Vehicle(mesh, { x: best.x, z: best.z, rot: Math.atan2(truck.x - best.x, truck.z - best.z), length: mesh.userData.length || 4.8, width: mesh.userData.width || 1.9, maxSpeed: 20, accel: 9, turnRate: 2.3 });
  G.cop = { v, wp: null, stuck: 0, bustTimer: 0, lostTimer: 0, flash: 0 };
  UI.toast('Police unit en route!', 'bad');
}

function updateCop(dt) {
  if (G.copTimer > 0) { G.copTimer -= dt; if (G.copTimer <= 0) spawnCop(); }
  const c = G.cop;
  if (!c) return;
  const truck = G.truck;
  const v = c.v;
  const d = Math.hypot(truck.x - v.x, truck.z - v.z);
  let tx, tz;
  if (d < 40) { tx = truck.x; tz = truck.z; c.wp = null; }
  else {
    if (!c.wp || Math.hypot(c.wp.x - v.x, c.wp.z - v.z) < 7) {
      const ix = nearestIdx(xsRoads, v.x), iz = nearestIdx(zsRoads, v.z);
      const opts = [[ix, iz], [ix + 1, iz], [ix - 1, iz], [ix, iz + 1], [ix, iz - 1]]
        .filter(([a, b]) => a >= 0 && b >= 0 && a < xsRoads.length && b < zsRoads.length)
        .map(([a, b]) => ({ x: xsRoads[a], z: zsRoads[b] }))
        .filter((p) => Math.hypot(p.x - v.x, p.z - v.z) > 7);
      opts.sort((a, b) => Math.hypot(a.x - truck.x, a.z - truck.z) - Math.hypot(b.x - truck.x, b.z - truck.z));
      c.wp = opts[0];
    }
    tx = c.wp.x; tz = c.wp.z;
  }
  let diff = Math.atan2(tx - v.x, tz - v.z) - v.rot;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  const steer = Math.max(-1, Math.min(1, diff * 2.5));
  let throttle = Math.abs(diff) > 1.2 ? 0.3 : 1;
  if (d < 8) throttle = 0;
  // unstick: reverse briefly
  if (Math.abs(v.speed) < 1 && throttle > 0) c.stuck += dt; else c.stuck = Math.max(0, c.stuck - dt);
  if (c.stuck > 1.5) { c.reverse = 1.2; c.stuck = 0; }
  if (c.reverse > 0) { c.reverse -= dt; v.update(dt, { throttle: -1, steer: -steer }, G.world.colliders, []); }
  else v.update(dt, { throttle, steer }, G.world.colliders, []);

  c.flash += dt;
  const on = Math.floor(c.flash * 6) % 2 === 0;
  v.mesh.userData.setFlash?.(on);
  for (const m of v.mesh.userData.lightsRed || []) m.material.emissiveIntensity = on ? 2 : 0.1;
  for (const m of v.mesh.userData.lightsBlue || []) m.material.emissiveIntensity = on ? 0.1 : 2;

  // Bust: close and you're nearly stopped
  if (d < 8 && Math.abs(truck.speed) < 3) c.bustTimer += dt; else c.bustTimer = Math.max(0, c.bustTimer - dt);
  if (c.bustTimer > 1.5) return bust();
  // Lose them
  if (d > 170) { c.lostTimer += dt; if (c.lostTimer > 8) { G.scene.remove(v.mesh); G.cop = null; UI.toast('You lost the cops.', 'money'); } }
  else c.lostTimer = 0;
}

function bust() {
  const s = G.state, job = s.job;
  G.scene.remove(G.cop.v.mesh); G.cop = null; G.copTimer = 0;
  const fine = Math.min(s.money, 150);
  s.money -= fine;
  if (job?.hooked) {
    UI.showDialog('Officer', `"You caused a breach of the peace out there. You're dropping that vehicle right here, and that's a $${fine} citation." The case is pulled from you.`);
    dropTarget();
    endJob(false);
  } else {
    UI.showDialog('Officer', `"We got a call about someone messing with cars. Move along — and here's a $${fine} citation for your trouble."`);
    saveState(s);
  }
}

// ---------------- Ambient traffic ----------------
function spawnTraffic() {
  for (const c of G.traffic) G.scene.remove(c.v.mesh);
  G.traffic = [];
  const models = Object.keys(CAR_MODELS).filter((m) => hasVehicle(m));
  if (!models.length) return;
  // A town has about a third of the streets the old single map did: the preset's count is scaled
  // to keep the same traffic on the road (and the same draw calls).
  for (let i = 0, n = Math.round(G.quality.traffic * 0.4); i < n; i++) {
    const model = models[Math.floor(rng() * models.length)];
    const col = CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)];
    const mesh = makeCarGLB({ model, color: col.hex, plate: makePlate(rng), lod: true });
    G.scene.add(mesh);
    const v = new Vehicle(mesh, { length: CAR_MODELS[model].length, width: CAR_MODELS[model].width, maxSpeed: 14, accel: 6 });
    const c = { v, model, length: CAR_MODELS[model].length, width: CAR_MODELS[model].width, driver: new AIDriver(v, { cruise: 8 + rng() * 4 }) };
    placeTrafficNearPlayer(c);
    G.traffic.push(c);
  }
}
function placeTrafficNearPlayer(c) {
  const truck = G.truck;
  let p;
  for (let k = 0; k < 20; k++) { p = randomIntersection(roadGraph, rng); const d = Math.hypot(p.x - truck.x, p.z - truck.z); if (d > 90 && d < 320) break; }
  Object.assign(c.v, { x: p.x, z: p.z, speed: 0 });
  nextTrafficLeg(c);
}
function nextTrafficLeg(c) {
  const dest = randomIntersection(roadGraph, rng);
  const pts = laneOffset(route(roadGraph, { x: c.v.x, z: c.v.z }, dest));
  if (pts.length) { c.v.rot = Math.atan2(pts[0].x - c.v.x, pts[0].z - c.v.z) || c.v.rot; c.v.sync(); }
  c.driver.setPath(pts);
}
function updateTraffic(dt) {
  if (!G.traffic.length) return;
  const truck = G.truck;
  const blockers = [truck, ...G.traffic.map((c) => c.v)];
  if (G.target?.mode === 'driving' || G.target?.mode === 'parked') blockers.push(G.target);
  if (G.cop) blockers.push(G.cop.v);
  for (const c of G.traffic) {
    c.driver.update(dt, G.world.colliders, blockers);
    if (c.driver.done) nextTrafficLeg(c);
    if (Math.hypot(c.v.x - truck.x, c.v.z - truck.z) > 450) placeTrafficNearPlayer(c);
  }
}

// ---------------- Props ----------------
// Street lamps + tarp-covered cars (CC0, Poly Haven).
async function loadProps() {
  const world = G.world, scene = G.scene;
  const [lamp, tarp] = await Promise.all([loadProp('street_lamp_02'), loadProp('covered_car')]);
  // --- porch / storefront lanterns mounted beside doors; bulbs glow at night
  {
    G.lanterns = buildPropBatch(lamp, world.wallLamps);
    G.lanterns.traverse((o) => { o.castShadow = false; });
    G.lanterns.visible = G.quality.lanterns;
    scene.add(G.lanterns);
    for (const part of lamp.parts) {
      if (/bulb/i.test(part.material.name)) {
        part.material.emissive = new THREE.Color(0xffc977);
        G.lanternBulb = part.material;
      }
    }
  }
  // --- a few tarp-covered cars sitting in driveways around town
  {
    const r = mulberry32(99);
    const homes = world.places.filter((p) => p.kind === 'home');
    const size = tarp.box.getSize(new THREE.Vector3());
    const alongX = size.x > size.z;
    const scale = 4.6 / Math.max(size.x, size.z);
    const list = [];
    for (let i = 0; i < 9; i++) {
      const home = homes[Math.floor(r() * homes.length)];
      const spot = home.parking[1];
      if (!spot || spot.blocked) continue;
      spot.blocked = true;
      list.push({ x: spot.x, z: spot.z, rot: spot.rot + (alongX ? Math.PI / 2 : 0), scale });
      const collider = { minX: spot.x - 1, maxX: spot.x + 1, minZ: spot.z - 2.3, maxZ: spot.z + 2.3 };
      world.colliders.push(collider);
      G.tarps.push({ x: spot.x, z: spot.z, idx: list.length - 1, collider });
    }
    G.tarpBatch = buildPropBatch(tarp, list);
    scene.add(G.tarpBatch);
    // one more tarp, used when a spooked debtor hides their car
    G.tarpRotOffset = alongX ? Math.PI / 2 : 0;
    G.targetTarp = buildPropBatch(tarp, [{ x: 0, z: 0, rot: 0, scale }]);
    G.targetTarp.visible = false;
    scene.add(G.targetTarp);
  }
}
