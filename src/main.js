import * as THREE from 'three';
import { buildWorld } from './world.js';
import { makeCar, makeTowTruck, makePoliceCar, makePerson, makeMarker, CAR_MODELS, CAR_COLORS } from './models.js';
import { Vehicle, carObstacles } from './vehicle.js';
import { generateJob, vehicleLocation, nextStop, knock, inHours, payoutFor, makePlate, CLIENTS, learn, sighting, BOAT_TYPES, BOAT_NAMES, makeHullId } from './jobs.js';
import * as Calls from './calls.js';
import * as Prep from './prep.js';
import { makeRoadGraph, route, laneOffset, randomIntersection, AIDriver } from './drive.js';
import { loadState, saveState, resetState, newState, UPGRADES } from './state.js';
import * as UI from './ui.js';
import { bakeStatic } from './bake.js';
import { buildTrees } from './trees.js';
import { loadPeople, peopleReady, makeCharacter } from './people.js';
import { PRESETS, loadGfx, saveGfx } from './quality.js';
import * as Biz from './company.js';
import { buildLake } from './lake.js';
import { Boat } from './boatphys.js';
import { makeBoat, makeWake } from './boatmodels.js';
import { Walker } from './foot.js';
import { loadVehicles, hasVehicle, makeCarGLB, makeTowTruckGLB, makePoliceGLB, buildParkedBatch, loadProp, buildPropBatch } from './assets.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

// ---------------- Seeded RNG ----------------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32((Date.now() & 0xffffffff) >>> 0);

// ---------------- Renderer / scene ----------------
const canvas = document.getElementById('game');
const gfx = loadGfx();
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 1500);
// Image-based lighting for reflections on PBR materials (cars, glass, chrome).
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(makeSkyEnv(), 0.03).texture;
// A simple outdoor environment for reflections: sky gradient above, dark ground below, soft sun spot.
function makeSkyEnv() {
  const env = new THREE.Scene();
  const geo = new THREE.SphereGeometry(50, 32, 16);
  const cols = [];
  const pos = geo.attributes.position, c = new THREE.Color();
  const sky = new THREE.Color(0x8fb8e0), horizon = new THREE.Color(0xd8e4ee), ground = new THREE.Color(0x3a3d36);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 50;
    if (y > 0) c.copy(horizon).lerp(sky, Math.min(1, y * 1.6)); else c.copy(horizon).lerp(ground, Math.min(1, -y * 4));
    cols.push(c.r * 0.9, c.g * 0.9, c.b * 0.9);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  env.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const sun = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.4, 1.2) }));
  sun.position.set(25, 35, 15);
  env.add(sun);
  return env;
}
// Real skies (CC0 HDRIs from Poly Haven): used as the background and for image-based lighting.
const sky = {};
const fallbackEnv = scene.environment;
for (const k of ['day', 'dusk']) {
  new HDRLoader().load(`/hdri/${k}.hdr`, (tex) => {
    tex.mapping = THREE.EquirectangularReflectionMapping;
    sky[k] = tex;
    sky[k + 'Env'] = pmrem.fromEquirectangular(tex).texture;
  });
}
function applySky(h) {
  const isDay = h >= 7.5 && h < 17.5;
  const isDusk = (h >= 5.6 && h < 7.5) || (h >= 17.5 && h < 19.6);
  const tex = isDay ? sky.day : isDusk ? sky.dusk : null;
  if (tex) {
    scene.background = tex;
    // fade the dusk sky in/out at the edges of night
    let k = 1;
    if (isDusk) k = h < 12 ? Math.min(1, (h - 5.6) / 0.9) : Math.min(1, (19.6 - h) / 0.9);
    scene.backgroundIntensity = isDay ? 1 : 0.25 + 0.75 * k;
    scene.environment = isDay ? sky.dayEnv : sky.duskEnv;
  } else {
    if (scene.background && !scene.background.isColor) { scene.background = null; world.setTimeOfDay(h); }
    scene.backgroundIntensity = 1;
    scene.environment = sky.dayEnv || fallbackEnv;
  }
}

// Post-processing: bloom makes headlights, streetlights and lightbars glow at night.
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.4, 0.85);
composer.addPass(bloom);
composer.addPass(new OutputPass());
function resize() {
  const q = PRESETS[gfx.preset];
  const pr = Math.min(devicePixelRatio, q.pixelRatio);
  renderer.setPixelRatio(pr);
  composer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const world = buildWorld(scene, mulberry32(1337)); // fixed town layout
world.lake = buildLake(scene, world);               // lake + marina north of town
bakeStatic(scene, (o) => o.userData.keepUnbaked);    // merge static town meshes → few draw calls
// Swap the placeholder blob trees for realistic procedural ones (falls back to blobs on error).
let trees = null;
try {
  trees = buildTrees(scene, world.treeSpots, mulberry32(4242), { allLight: gfx.preset === 'low' }); // tree detail is fixed at load
  for (const m of world.treeMeshes) m.visible = false;
  window.__trees = trees;
} catch (e) { console.warn('Procedural trees failed; keeping simple trees.', e); }
const placeById = Object.fromEntries(world.places.map((p) => [p.id, p]));
const impound = world.places.find((p) => p.kind === 'impound');
const roadGraph = makeRoadGraph(world);

// ---------------- Game object ----------------
const G = {
  world, scene, camera,
  state: loadState(),
  parked: [], target: null, people: [], owner: null, cop: null, copTimer: 0,
  traffic: [], tarps: [], tarpProgress: 0,
  mode: 'truck', walker: null, boating: null, marina: null, boatTarget: null, patrol: null, patrolTimer: 0, hotwire: 0,
  get focus() { return this.mode === 'foot' ? this.walker : this.mode === 'boat' ? this.boating.boat : this.truck; },
  hook: { active: false, progress: 0, alert: 0, blown: false },
  prompt: null, dialogOpen: false, phoneOpen: false, mapOpen: false,
  waypointId: null, camYaw: 0, fastForward: false,
  waypointPos() {
    let p = null;
    const lake = world.lake;
    if (this.mode === 'boat') return { x: lake.recovery.x, z: lake.recovery.z, name: lake.recovery.name };
    const job = this.state.job;
    if (job?.kind === 'boat' && job.slipKnown && !job.hooked && this.waypointId === 'marina-slip') {
      const sl = lake.slips[job.slipIdx];
      return { x: sl.board.x, z: sl.board.z, name: `Slip ${sl.id}` };
    }
    if (this.waypointId) p = placeById[this.waypointId];
    else if (this.state.job?.hooked) p = impound;
    return p ? { x: p.door.x, z: p.door.z, name: p.name } : null;
  },
};
window.G = G; // handy for debugging
G.hookTime = () => baseHookDuration();
Prep.ensureKit(G.state);
G.colliderRemove = (c) => { const i = world.colliders.indexOf(c); if (i >= 0) world.colliders.splice(i, 1); };
// ---------------- Graphics quality ----------------
G.gfx = gfx;
function applyQuality(name) {
  if (name) { gfx.preset = name; saveGfx(gfx); }
  const q = G.quality = PRESETS[gfx.preset];
  resize();
  const sun = world.sun;
  sun.castShadow = q.shadows;
  if (sun.shadow.mapSize.x !== q.shadowSize) { sun.shadow.mapSize.set(q.shadowSize, q.shadowSize); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  bloom.enabled = q.bloom;
  camera.far = q.viewDist + 80; camera.updateProjectionMatrix();
  if (G.lanterns) G.lanterns.visible = q.lanterns;
  trees?.group.children.forEach((m) => { if (m.userData.far) m.visible = q.farTrees; });
}
G.applyQuality = applyQuality;
applyQuality();
G.debug = { noiseRate: () => noiseRate(), hookDuration: () => hookDuration(), renderer, get composer() { return composer; }, get bloom() { return bloom; }, get trees() { return trees; } };

// ---------------- Player truck ----------------
let truckMesh, truck, headlamp;
function buildTruck() {
  const s = G.state;
  const prev = truck ? { x: truck.x, z: truck.z, rot: truck.rot } : world.spawn;
  if (truckMesh) scene.remove(truckMesh);
  const truckColor = s.upgrades.ownTruck ? 0x2f6fd0 : 0xf2b134;
  truckMesh = hasVehicle('towtruck')
    ? makeTowTruckGLB({ color: truckColor })
    : makeTowTruck({ color: truckColor, kind: s.upgrades.wheelLift ? 'wheellift' : 'hook' });
  scene.add(truckMesh);
  headlamp = new THREE.SpotLight(0xfff2d0, 0, 60, 0.55, 0.5, 1.2);
  const anchor = truckMesh.userData.lampAnchor;
  anchor.add(headlamp);
  const tgt = new THREE.Object3D(); tgt.position.set(0, -1, 14); anchor.add(tgt);
  headlamp.target = tgt;
  truck = new Vehicle(truckMesh, {
    x: prev.x, z: prev.z, rot: prev.rot, length: truckMesh.userData.length || 6.2, width: truckMesh.userData.width || 2.2,
    maxSpeed: s.upgrades.engine ? 27 : 22, accel: s.upgrades.engine ? 11 : 8.5,
  });
  G.truck = truck;
}
buildTruck();

// ---------------- Markers ----------------
const wpMarker = makeMarker(0x37d67a);
scene.add(wpMarker);
const targetMarker = makeMarker(0xe0442f);
targetMarker.visible = false;
scene.add(targetMarker);

// ---------------- Parked cars ----------------
let parkedBatch = null, pendingBatch = [];
function clearParked() {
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
    scene.add(mesh);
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
  for (const p of world.places) {
    p.parking.forEach((s, i) => { if (!s.blocked && !reserved.has(`${p.id}:${i}`)) spots.push({ p, s, i }); });
  }
  // shuffle
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
  const models = Object.keys(CAR_MODELS);
  let n = 0;
  const decoys = job && !job.hooked && job.kind !== 'boat' ? 3 : 0;   // boat look-alikes are handled in spawnMarina
  for (const { p, s } of spots) {
    if (n >= G.quality.parked) break;
    if (p.kind === 'impound' && r() < 0.5) continue;
    let model = models[Math.floor(r() * models.length)];
    let col = CAR_COLORS[Math.floor(r() * CAR_COLORS.length)];
    if (n < decoys) { model = job.vehicle.model; col = CAR_COLORS.find((c) => c.hex === job.vehicle.color) || col; }
    addParked(s.x, s.z, s.rot, model, col.hex, col.name, makePlate(r));
    n++;
  }
  if (pendingBatch.length) { parkedBatch = buildParkedBatch(pendingBatch); scene.add(parkedBatch); }
  if (job && job.kind !== 'boat') spawnTarget();
  spawnMarina(seed);
}

function spawnTarget() {
  const job = G.state.job;
  const opts = { model: job.vehicle.model, color: job.vehicle.color, plate: job.vehicle.plate };
  const mesh = hasVehicle(opts.model) ? makeCarGLB(opts) : makeCar(opts);
  scene.add(mesh);
  const L = CAR_MODELS[job.vehicle.model].length, W = CAR_MODELS[job.vehicle.model].width;
  G.target = { mesh, x: 0, z: 0, rot: 0, length: L, width: W, isTarget: true, plate: job.vehicle.plate,
    model: job.vehicle.model, colorName: job.vehicle.colorName, place: null, obstacles: [] };
  if (job.hooked) {
    G.target.x = truck.x - truck.fx * 8; G.target.z = truck.z - truck.fz * 8; G.target.rot = truck.rot;
    G.target.mode = 'towed';
  }
  updateTargetLocation(true);
}

// The debtor's car follows their schedule. If you're anywhere nearby it actually drives the
// streets (so you can stake out a place or tail it); far away it just moves between stops.
function targetDesired() {
  const job = G.state.job;
  const absNow = (G.state.day - 1) * 24 + G.state.hours;
  if (job.hideUntil && absNow < job.hideUntil) return { hidden: true };
  const loc = vehicleLocation(job, world, G.state.hours);
  return { loc: loc || nextStop(job, world, G.state.hours) };
}
const spotOf = (loc) => loc.place.parking[loc.spotIndex] || { x: loc.place.door.x, z: loc.place.door.z, rot: 0 };
const carDesc = (job) => `${job.vehicle.colorName.toLowerCase()} ${CAR_MODELS[job.vehicle.model].label}`;

function placeTargetAt(loc, arrived = false) {
  const t = G.target, job = G.state.job, sp = spotOf(loc);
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
  const job = G.state.job, t = G.target;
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
  const t = G.target, job = G.state.job, sp = spotOf(loc);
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
  t.driver.update(dt, world.colliders, [truck, ...G.traffic.map((c) => c.v)]);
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

function obstacles() {
  const out = [];
  for (const c of G.parked) out.push(...c.obstacles);
  if (G.target && G.target.mode === 'parked' && !G.state.job?.hooked) out.push(...G.target.obstacles);
  if (G.target && G.target.mode === 'driving') out.push(...carObstacles(G.target.x, G.target.z, G.target.rot, G.target.length, G.target.width));
  for (const c of G.traffic) out.push(...carObstacles(c.v.x, c.v.z, c.v.rot, c.length, c.width));
  return out;
}

// ---------------- People (witnesses) ----------------
const SHIRTS = [0xc0392b, 0x2e86de, 0x27ae60, 0xf39c12, 0x8e44ad, 0xecf0f1, 0x34495e, 0xd35400];
const SKINS = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
let lastPeopleHour = -1;
const peoplePool = [];
function refreshPeople() {
  for (const p of G.people) {
    if (p.char) { p.mesh.visible = false; peoplePool.push(p); } else scene.remove(p.mesh);
  }
  G.people = [];
  const h = G.state.hours;
  const night = h < 6 || h >= 21;
  for (const place of world.places) {
    const marinaNight = place.kind === 'marina' && !inHours(h, place.open);
    if (!inHours(h, place.open) && !marinaNight) continue;
    let n = marinaNight ? 1 + (rng() < 0.5 ? 1 : 0) : place.witnesses;
    if (place.kind === 'home') n = !night && rng() < 0.12 ? 1 : 0;
    else if (place.kind === 'bar') n = h >= 19 || h < 1 ? n + 2 : n;
    else if (night) n = Math.floor(n / 2);
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, d = 1.5 + rng() * 5;
      const x = place.door.x + Math.cos(a) * d, z = place.door.z + Math.sin(a) * d;
      let p;
      if (peopleReady()) {
        p = peoplePool.pop();
        if (!p) { const char = makeCharacter(rng); scene.add(char.mesh); p = { char, mesh: char.mesh }; }
        const r = rng();
        p.char.currentName = null;
        p.char.play(r < 0.08 ? 'Wave' : r < 0.55 ? 'Idle' : 'Idle_Neutral', { fade: 0, offset: rng() * 2 });
      } else {
        const mesh = makePerson({ shirt: SHIRTS[Math.floor(rng() * SHIRTS.length)], pants: 0x2c3e50, skin: SKINS[Math.floor(rng() * SKINS.length)] });
        bakeStatic(mesh); mesh.userData.parts = null;
        scene.add(mesh);
        p = { mesh };
      }
      p.x = x; p.z = z; p.place = place; p.phase = rng() * 10;
      p.baseRot = rng() * Math.PI * 2;
      let py = 0;
      if (place.kind === 'marina' && world.lake && (i > 0 || night)) {   // liveaboards / fishermen out on the piers
        const sl = world.lake.slips[Math.floor(rng() * world.lake.slips.length)];
        p.x = sl.board.x; p.z = sl.board.z + (rng() - 0.5) * 6; py = world.lake.dockY;
      }
      p.mesh.position.set(p.x, py, p.z);
      p.mesh.rotation.y = p.baseRot;
      p.mesh.visible = true;
      G.people.push(p);
    }
  }
}

// ---------------- Input ----------------
const keys = {};
addEventListener('keydown', (e) => {
  if (e.code === 'Tab') e.preventDefault();
  if (keys[e.code]) return;
  keys[e.code] = true;
  onKeyPress(e.code);
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

let started = false;
let camMode = 0;

function onKeyPress(code) {
  if (!started) return;
  if (G.cardOpen) { const n = Number(code.replace(/^(Digit|Numpad)/, '')); if (n >= 1) UI.pickCard(n - 1); return; }
  if (G.callOpen) { if (code === 'Escape') callAction('later'); return; }
  if (G.call?.stage === 'ring' && !G.phoneOpen && !G.mapOpen) {
    if (code === 'KeyY') { answerCall(); return; }
    if (code === 'KeyN') { declineCall(); return; }
  }
  if (code === 'Tab') {
    if (G.mapOpen) toggleMap();
    G.phoneOpen ? UI.closePhone() : UI.openPhone();
    return;
  }
  if (code === 'KeyM') { if (G.phoneOpen) UI.closePhone(); toggleMap(); return; }
  if (code === 'Escape') { if (G.phoneOpen) UI.closePhone(); if (G.mapOpen) toggleMap(); if (G.dialogOpen) UI.closeDialog(); return; }
  if (G.phoneOpen || G.mapOpen) return;
  if (code === 'KeyE' && G.dialogOpen) {
    if (performance.now() - G.dialogOpenedAt > 250) UI.closeDialog();
    return;
  }
  if (code === 'KeyC') camMode = (camMode + 1) % 3;
  if (code === 'KeyF') toggleOnFoot();
  if (code === 'KeyE' && G.prompt && !G.prompt.hold) G.prompt.action();
}

function toggleMap() {
  G.mapOpen = !G.mapOpen;
  document.getElementById('bigmap').classList.toggle('hidden', !G.mapOpen);
  if (G.mapOpen) UI.drawBigMap();
}

// ---------------- Job lifecycle ----------------
// s.offers now holds files from missed calls (voicemail). Lenders deliver work by phone.
function ensureOffers() {
  G.state.offers ||= [];
}

function startJob(job) {
  const s = G.state;
  Calls.ensureTerms(job, rng);
  Prep.rollCase(job, rng);
  job.odo ||= 0;
  s.job = job;
  if (job.clue && !job.clueApplied) {
    job.clueApplied = true;
    const who = job.client === 'rick' ? 'Rick' : CLIENTS[job.client].contact;
    job.notes.push(`On the call, ${who}: ${job.clue.note}`);
    if (job.clue.lead && !job.leads.includes(job.clue.lead)) {
      job.leads.push(job.clue.lead);
      learn(job, job.clue.lead, job.kind === 'boat' ? 'Maybe keeps the boat here' : 'Card swipe here (work?)');
    }
  }
  if (s.upgrades.skipTrace && !job.leads.includes(job.places.residence)) {
    job.leads.push(job.places.residence);
    job.notes.push(`Skip-trace hit: utility hookup for ${job.debtor.name} at ${placeById[job.places.residence].name}.`);
  }
  s.offers = (s.offers || []).filter((o) => o !== job && o.id !== job.id);
  job.deadline = s.day + (job.deadlineDays || 3);
  G.waypointId = job.leads[job.leads.length - 1];
  populateTown(job.seed);
  resetHook();
  saveState(s);
  UI.toast(`New case: ${job.vehicle.desc} (${job.debtor.name})`);
}

function endJob(success, { locateFee = false } = {}) {
  const s = G.state, job = s.job;
  if (!job) return;
  if (G.mode === 'boat' && G.boating) { if (!success) scene.remove(G.boating.boat.mesh); G.boating = null; if (wake) wake.visible = false; }
  if (G.mode !== 'truck') backToTruck();
  Biz.ensureCompany(s);
  if (success) {
    const pay = payoutFor(job, s);
    s.money += pay; s.earned += pay; s.rep += job.tier; s.jobsDone++;
    s.company.today.income += pay;
    Biz.changeTrust(s, job.client, job.rush ? 2 : 1);
    const costs = Prep.costTotal(job), fuel = Prep.caseFuel(job, s), profit = pay - costs - fuel;
    Biz.logBook(s, `Recovered the ${job.vehicle.desc}${job.rush ? ' (RUSH)' : ''}: +$${pay}${costs + fuel ? `, case costs $${costs + fuel}, profit $${profit}` : ''}.`);
    UI.toast(`Repo complete! +$${pay}  +${job.tier} rep`, 'money');
    const boss = job.client === 'rick' ? 'Big Rick' : CLIENTS[job.client].name;
    const line = job.client === 'rick'
      ? `"Nice work. That's $${pay} for you. ${s.rep >= 3 && !s.upgrades.ownTruck ? "You know, you'd make a lot more with your own truck. Check the shop on your phone." : 'Got more when you want it. Check your phone.'}"`
      : `Payment of $${pay} received for the ${job.vehicle.desc}. Thank you for your service.`;
    UI.showCard({ title: `Case #${String(job.id).replace(/\D/g, '').slice(-4).padStart(4, '0')}: recovered`, html: endCardHtml(job, pay, fuel, profit, boss, line), options: [{ label: 'Close the file' }] });
    // park the car in the impound
    if (G.target) {
      const spot = impound.parking[s.jobsDone % impound.parking.length];
      const c = G.target;
      c.x = spot.x; c.z = spot.z; c.rot = spot.rot;
      c.mesh.position.set(c.x, 0, c.z); c.mesh.rotation.set(0, c.rot, 0);
      c.obstacles = carObstacles(c.x, c.z, c.rot, c.length, c.width);
      G.parked.push(c);
      G.target = null;
    }
  } else if (locateFee && job.confirmed) {
    // You found it but didn't get it in time: the client still pays a locate fee.
    const fee = Math.round(payoutFor(job, s) * 0.2);
    s.money += fee; s.earned += fee; s.company.today.income += fee;
    s.jobsFailed++;
    Biz.logBook(s, `Locate fee on the ${job.vehicle.desc}: +$${fee}.`);
    UI.toast(`Locate fee: +$${fee} (you found it, at least).`, 'money');
  } else {
    s.jobsFailed++;
    s.rep = Math.max(0, s.rep - 1);
    Biz.changeTrust(s, job.client, -1);
    Biz.logBook(s, `Lost the ${job.vehicle.desc} file.`);
    if (job.pushed && job.client !== 'rick') {
      Biz.changeTrust(s, job.client, -1);
      UI.toast(`${CLIENTS[job.client].name} remembers you pushed for a bigger fee. Trust −1 more.`, 'bad');
    }
  }
  s.job = null;
  G.waypointId = null;
  targetMarker.visible = false;
  resetHook();
  ensureOffers();
  saveState(s);
}

// The end card: what you were paid, what the case cost you, what you kept.
function endCardHtml(job, pay, fuel, profit, boss, line) {
  const m = Calls.money;
  const rows = [`<tr><td>Fee to you</td><td>${m(pay)}</td></tr>`];
  for (const c of job.costs || []) rows.push(`<tr><td>${c.label}</td><td class="neg">−${m(c.amt)}</td></tr>`);
  if (fuel) rows.push(`<tr><td>Truck fuel (billed tonight)</td><td class="neg">−${m(fuel)}</td></tr>`);
  rows.push(`<tr class="total"><td>Profit</td><td class="${profit >= 0 ? 'pos' : 'neg'}">${profit < 0 ? '−' : ''}${m(Math.abs(profit))}</td></tr>`);
  const extra = job.twists?.property && job.twistDone?.property === 0
    ? `<div class="meta">${job.debtor.first} has 10 days to reclaim personal property.</div>` : '';
  return `<div class="meta">${job.vehicle.desc} · ${job.debtor.name}</div>
    <table class="pl">${rows.join('')}</table>${extra}
    <div class="quote"><b>${boss}:</b> ${line}</div>`;
}

// ---------------- Prep: inspect, specialists, yard surprises ----------------
function inspectAsset() {
  const job = G.state.job;
  if (!job || job.inspected) return;
  job.inspected = true;
  const probs = Prep.openProblems(job);
  const what = job.kind === 'boat' ? `"${job.vehicle.name}"` : `the ${carDesc(job)}`;
  if (!probs.length) {
    job.notes.push(`Looked over ${what}: no problems (${fmt()}).`);
    UI.toast(`You look over ${what}. Clean. Nothing in your way.`, 'money');
    saveState(G.state);
    return;
  }
  const plan = Prep.prepPlan(job, G.state);
  const lines = probs.map((k) => {
    const p = Prep.PROBLEMS[k];
    const tool = p.kit.find((id) => Prep.carrying(G.state, id));
    const fix = tool ? `✔ ${Prep.KIT[tool].name} in the truck.`
      : p.blocks ? `✖ Nothing in the truck for this. It won't start.`
      : p.slow ? `✖ No fuel can. You'd have to run it slow.`
      : `✖ No ${p.kit.map((id) => Prep.KIT[id].name.toLowerCase()).join(' or ')}. You'd have to ${p.bruteVerb} (slower, louder).`;
    return `<li><b>${p.label}.</b> ${p.see}<br><span class="${tool ? 'pos' : 'neg'}">${fix}</span></li>`;
  });
  job.notes.push(`Looked over ${what} (${fmt()}): ${probs.map((k) => Prep.PROBLEMS[k].label.toLowerCase()).join(', ')}.`);
  saveState(G.state);
  UI.showCard({ title: 'Will it even move?', html: `<div class="meta">You take a slow walk past ${what}.</div><ul class="probs">${lines.join('')}</ul>
    <div class="meta">${plan.blocked || plan.steps.length || plan.slow ? 'Options: do it the hard way, call a specialist from your phone (Case tab), or go back to the yard for the right kit.' : 'Your kit covers it.'}</div>`,
    options: [{ label: 'Got it' }, { label: 'Open the Case tab', act: () => UI.openPhone('case') }] });
}

function updateInspect() {
  const job = G.state.job, t = G.target;
  if (!job || job.inspected || job.hooked || !job.confirmed) return;
  if (job.kind === 'boat') {
    const bt = G.boatTarget;
    if (G.mode === 'foot' && bt && Math.hypot(G.walker.x - bt.slip.board.x, G.walker.z - bt.slip.board.z) < 4) inspectAsset();
  } else if (G.mode === 'truck' && t?.mode === 'parked' && !t.covered && Math.abs(truck.speed) < 3 && Math.hypot(t.x - truck.x, t.z - truck.z) < 13) {
    inspectAsset();
  }
}

function callSpecialist(k) {
  const s = G.state, job = s.job, p = Prep.PROBLEMS[k];
  if (!job || !p || job.fixed?.[k] || !job.cond?.[k]) return;
  if (G.cop || G.copTimer > 0 || G.hook.blown) { UI.toast("Nobody's coming out with the cops on the way.", 'bad'); return; }
  s.money -= p.pro.cost;
  Prep.addCost(job, p.pro.who, p.pro.cost);
  job.fixed[k] = true;
  passTime(p.pro.hours);
  job.notes.push(`${p.pro.who} ($${p.pro.cost}): ${p.pro.done} (${fmt()})`);
  UI.toast(`${p.pro.who}: ${p.pro.done} −$${p.pro.cost}`, 'money');
  if (job.kind !== 'boat' && G.target && !job.hooked) UI.toast(`That took ${p.pro.hours < 1 ? `${Math.round(p.pro.hours * 60)} minutes` : 'an hour'}. Check it's still there.`);
  saveState(s);
}

function passTime(h) {
  const s = G.state;
  s.hours += h;
  if (s.hours >= 24) { s.hours -= 24; s.day++; checkDeadline(); closeBooks(); }
}

// Delivered: work through the surprises one decision at a time, then settle.
function startSettlement() {
  const job = G.state.job;
  if (!job || job.settling) return;
  job.settling = true;
  job.twistDone ||= {};
  const queue = Prep.twistChoices(job).filter((t) => job.twistDone[t.id] == null);
  const next = () => {
    const tw = queue.shift();
    if (!tw) { endJob(true); return; }
    UI.showCard({ title: tw.title, html: `<div>${tw.text}</div>`, options: tw.options.map((o, i) => ({ label: o.label, act: () => { applyTwist(job, tw, o, i); next(); } })) });
  };
  next();
}
function applyTwist(job, tw, o, i) {
  const s = G.state;
  job.twistDone[tw.id] = i;
  if (o.hours) passTime(o.hours);
  if (o.cost) { s.money -= o.cost; Prep.addCost(job, o.costLabel, o.cost); }
  if (o.rep) s.rep += o.rep;
  if (o.trust) Biz.changeTrust(s, job.client, o.trust);
  if (o.risk === 'complaint' && rng() < 0.5) {
    s.money -= 100; Prep.addCost(job, 'Property complaint', 100);
    Biz.changeTrust(s, job.client, -1);
    UI.toast(`${job.debtor.first} filed a complaint about missing property. −$100, trust −1.`, 'bad');
  }
  if (o.risk === 'visitors') s.visitors = { day: s.day + 1, debtor: job.debtor.name };
  job.notes.push(o.note);
}

function resetHook() {
  G.hook = { active: false, progress: 0, alert: 0, blown: false };
  if (G.owner) { scene.remove(G.owner.mesh); G.owner = null; }
}

// ---------------- Interactions ----------------
function hitchPos() {
  const back = truck.length / 2 + 0.6;
  return { x: truck.x - truck.fx * back, z: truck.z - truck.fz * back };
}

function findInteraction() {
  const job = G.state.job, t = G.target;
  const spd = Math.abs(truck.speed);
  // Tailing: you can run the plate of the debtor's car while it's on the move.
  if (t && job && !job.hooked && t.mode === 'driving' && spd < 14 && Math.hypot(t.x - truck.x, t.z - truck.z) < 12) {
    return { text: `[E] Run plate ${t.plate}${t.checked ? '  ✔ MATCH' : ''}`, action: () => runPlate(t) };
  }
  if (spd >= 2.5) return null;
  let best = null;
  const hp = hitchPos();

  // Tarps: decoy covered cars around town, and the debtor's car when they've hidden it.
  const tarpCands = G.tarps.filter((tp) => !tp.lifted);
  if (t?.covered) tarpCands.push({ x: t.x, z: t.z, target: true });
  for (const tp of tarpCands) {
    const d = Math.hypot(tp.x - truck.x, tp.z - truck.z);
    if (d < 7 && (!best || d < best.d)) best = { d, text: 'Hold E — lift the tarp and check the plate', hold: true, kind: 'tarp', tarp: tp };
  }

  // Cars: run plate / hook
  const cands = [...G.parked];
  if (t && t.mode === 'parked' && !t.covered && !job?.hooked) cands.push(t);
  for (const c of cands) {
    const d = Math.hypot(c.x - truck.x, c.z - truck.z);
    const dh = Math.hypot(c.x - hp.x, c.z - hp.z);
    if (c.isTarget && job?.confirmed && dh < 6.5) {
      const steps = carPrep().steps;
      return { text: `Hold E — ${steps.length ? `${steps.join(', ')}, then ` : ''}hook the ${carDesc(job)}\n${riskLabel()}`, hold: true, kind: 'hook', car: c };
    }
    if (d < 9 && (!best || d < best.d)) {
      best = { d, text: `[E] Run plate ${c.plate}${c.checked ? (c.isTarget ? '  ✔ MATCH' : '  ✖ no match') : ''}`, action: () => runPlate(c) };
    }
  }
  // Doors
  for (const p of world.places) {
    const d = Math.hypot(p.door.x - truck.x, p.door.z - truck.z);
    if (d < 7 && (!best || d < best.d - 1)) {
      const verb = p.kind === 'impound' ? 'Talk to Rick' : p.kind === 'home' ? 'Knock' : 'Ask around';
      best = { d, text: `[E] ${verb} — ${p.name}`, action: () => talkAt(p) };
    }
  }
  return best;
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
  truck.speed = 0;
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
  const job = G.state.job, t = G.target;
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
    sighting(job, G.state.day, G.state.hours, c.mode === 'driving' ? null : c.place?.id, c.mode === 'driving' ? `Plate confirmed on the road near ${world.streetNameAt(c.x, c.z) || 'town'}` : `Plate confirmed, parked at ${c.place?.name || 'this spot'}`);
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

function fmt() { return `Day ${G.state.day}, ${UI_fmtHour(G.state.hours)}`; }
function UI_fmtHour(h) { const hr = Math.floor(h), m = Math.floor((h - hr) * 60); return `${hr % 12 || 12}:${String(m).padStart(2, '0')} ${hr < 12 ? 'AM' : 'PM'}`; }

function talkAt(place) {
  const s = G.state, job = s.job;
  if (place.kind === 'impound') {
    if (job?.hooked) return;
    if (!job) openCall(Calls.makeCallJob(world, rng, s, { client: 'rick' }), 'inPerson');
    else UI.showDialog('Big Rick', `"Still looking for ${job.debtor.first}'s ${job.vehicle.model}? Check your leads. Late nights are your friend — people sleep, streets are empty. Can't find where they sleep? Sit on their work at quitting time and follow 'em home. And if they get spooked, check under tarps."`);
    return;
  }
  if (!job) { UI.showDialog('Resident', '"Can I help you?" (You don\'t have an active case.)'); return; }
  const before = job.leads.length;
  const wasKnown = job.slipKnown;
  const r = knock(job, world, place, s.hours, rng);
  UI.showDialog(r.speaker, r.text);
  if (r.tip) { s.money -= r.tip; Prep.addCost(job, 'Tips', r.tip); UI.toast(`−$${r.tip} (tip)`); }
  if (job.kind === 'boat' && job.slipKnown && !wasKnown) { G.waypointId = 'marina-slip'; UI.toast(`GPS set: slip ${world.lake.slips[job.slipIdx].id}. Park, press F to get out, and walk the pier.`); }
  if (job.leads.length > before) {
    const newest = job.leads[job.leads.length - 1];
    UI.toast(`New lead: ${placeById[newest].name}`);
    G.waypointId = newest;
  }
  saveState(s);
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
    truck.speed = 0;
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
  const place = t.place || world.places[0];
  let mesh, char = null;
  if (peopleReady()) { char = makeCharacter(rng); mesh = char.mesh; char.play('Run', { fade: 0 }); }
  else mesh = makePerson({ shirt: 0xffffff, pants: 0x1f3a5f, skin: SKINS[1] });
  mesh.position.set(place.door.x, 0, place.door.z);
  scene.add(mesh);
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
  UI.toast('Hooked! Get it to Big Rick\'s impound lot.', 'money');
  if (job.twists?.pet) UI.toast(`Wait... is that ${job.twists.pet} in the back seat?`, 'bad');
  G.waypointId = null;
  saveState(G.state);
}

function updateTow(dt) {
  const job = G.state.job, t = G.target;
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
  const at = world.placeAt(truck.x, truck.z);
  if (at?.kind === 'impound' && Math.abs(truck.speed) < 3 && !job.settling) {
    if (G.cop) { scene.remove(G.cop.v.mesh); G.cop = null; UI.toast('Cops check the paperwork. It\'s a legal repo — they leave.'); }
    G.copTimer = 0;
    truck.speed = 0;
    startSettlement();
  }
}

// ---------------- Owner on foot ----------------
function updateOwner(dt) {
  const o = G.owner;
  if (!o) return;
  const job = G.state.job;
  const tx = truck.x, tz = truck.z;
  const dx = tx - o.x, dz = tz - o.z;
  const d = Math.hypot(dx, dz);
  const spd = 5.5;
  if (d > 2.5) { o.x += dx / d * spd * dt; o.z += dz / d * spd * dt; }
  o.phase += dt * 10;
  o.mesh.position.set(o.x, 0, o.z);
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
    scene.remove(o.mesh); G.owner = null;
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
const xsRoads = roadGraph.xs;
const zsRoads = roadGraph.zs;
const nearestIdx = (arr, v) => arr.reduce((bi, c, i) => (Math.abs(c - v) < Math.abs(arr[bi] - v) ? i : bi), 0);

function spawnCop() {
  // pick an intersection 140–260 m away
  let best = null;
  for (const x of xsRoads) for (const z of zsRoads) {
    const d = Math.hypot(x - truck.x, z - truck.z);
    if (d > 140 && d < 260 && (!best || rng() < 0.3)) best = { x, z };
  }
  best ||= { x: xsRoads[0], z: zsRoads[0] };
  const mesh = hasVehicle('police') ? makePoliceGLB() : makePoliceCar();
  scene.add(mesh);
  const v = new Vehicle(mesh, { x: best.x, z: best.z, rot: Math.atan2(truck.x - best.x, truck.z - best.z), length: mesh.userData.length || 4.8, width: mesh.userData.width || 1.9, maxSpeed: 20, accel: 9, turnRate: 2.3 });
  G.cop = { v, wp: null, stuck: 0, bustTimer: 0, lostTimer: 0, flash: 0 };
  UI.toast('Police unit en route!', 'bad');
}

function updateCop(dt) {
  if (G.copTimer > 0) { G.copTimer -= dt; if (G.copTimer <= 0) spawnCop(); }
  const c = G.cop;
  if (!c) return;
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
  if (c.reverse > 0) { c.reverse -= dt; v.update(dt, { throttle: -1, steer: -steer }, world.colliders, []); }
  else v.update(dt, { throttle, steer }, world.colliders, []);

  c.flash += dt;
  const on = Math.floor(c.flash * 6) % 2 === 0;
  v.mesh.userData.setFlash?.(on);
  for (const m of v.mesh.userData.lightsRed || []) m.material.emissiveIntensity = on ? 2 : 0.1;
  for (const m of v.mesh.userData.lightsBlue || []) m.material.emissiveIntensity = on ? 0.1 : 2;

  // Bust: close and you're nearly stopped
  if (d < 8 && Math.abs(truck.speed) < 3) c.bustTimer += dt; else c.bustTimer = Math.max(0, c.bustTimer - dt);
  if (c.bustTimer > 1.5) return bust();
  // Lose them
  if (d > 170) { c.lostTimer += dt; if (c.lostTimer > 8) { scene.remove(v.mesh); G.cop = null; UI.toast('You lost the cops.', 'money'); } }
  else c.lostTimer = 0;
}

function bust() {
  const s = G.state, job = s.job;
  scene.remove(G.cop.v.mesh); G.cop = null; G.copTimer = 0;
  const fine = Math.min(s.money, 150);
  s.money -= fine;
  if (job?.hooked) {
    UI.showDialog('Officer', `"You caused a breach of the peace out there. You're dropping that vehicle right here, and that's a $${fine} citation." The case is pulled from you.`);
    if (G.target) { scene.remove(G.target.mesh); G.target = null; }
    endJob(false);
  } else {
    UI.showDialog('Officer', `"We got a call about someone messing with cars. Move along — and here's a $${fine} citation for your trouble."`);
    saveState(s);
  }
}

// ---------------- On foot ----------------
let playerChar = null;
function toggleOnFoot() {
  if (G.mode === 'boat' || G.dialogOpen) return;
  if (G.mode === 'truck') {
    if (Math.abs(truck.speed) > 1) { UI.toast('Stop the truck first.'); return; }
    if (!peopleReady()) { UI.toast('Still loading characters…'); return; }
    if (!playerChar) { playerChar = makeCharacter(mulberry32(7)); scene.add(playerChar.mesh); }
    playerChar.mesh.visible = true;
    const lx = truck.fz, lz = -truck.fx;                      // driver's side (left of heading)
    G.walker = new Walker(playerChar, { x: truck.x + lx * 2.2, z: truck.z + lz * 2.2, rot: truck.rot });
    G.mode = 'foot';
    UI.toast('On foot. W/S walk, A/D turn, Shift run. F near the truck to get back in.');
  } else if (G.mode === 'foot') {
    if (Math.hypot(G.walker.x - truck.x, G.walker.z - truck.z) > 5) { UI.toast('Walk back to your truck to get in.'); return; }
    backToTruck();
  }
}
function backToTruck() {
  if (playerChar) playerChar.mesh.visible = false;
  G.walker = null; G.mode = 'truck';
}

// ---------------- Marina: moored boats ----------------
function spawnMarina(seed) {
  const lake = world.lake;
  if (!lake) return;
  if (G.marina) scene.remove(G.marina);
  G.marina = new THREE.Group();
  scene.add(G.marina);
  G.boatTarget = null;
  const r = mulberry32((seed ^ 0x5bd1e995) >>> 0);
  const job = G.state.job;
  const isBoatJob = job?.kind === 'boat' && !job.hooked;
  const models = Object.keys(BOAT_TYPES);
  let decoys = isBoatJob ? 2 : 0;
  for (const sl of lake.slips) {
    sl.boat = null;
    let opts;
    if (isBoatJob && sl.idx === job.slipIdx) opts = { model: job.vehicle.model, color: job.vehicle.color, name: job.vehicle.name, target: true };
    else if (r() < 0.72) {
      const name = BOAT_NAMES[Math.floor(r() * BOAT_NAMES.length)];
      opts = decoys-- > 0 && name !== job.vehicle.name
        ? { model: job.vehicle.model, color: job.vehicle.color, name }
        : { model: models[Math.floor(r() * models.length)], color: [0xf2f2ee, 0x1d2c52, 0xb3261e, 0xb8bcc2, 0x1f7f7a, 0xf2f2ee][Math.floor(r() * 6)], name };
      if (opts.name === job?.vehicle?.name) opts.name = 'SALTY DOG II';
    } else continue;
    const mesh = makeBoat({ model: opts.model, color: opts.color, name: opts.name });
    mesh.position.set(sl.x, world.lake.waterY, sl.z); mesh.rotation.y = sl.rot;
    if (!opts.target) bakeStatic(mesh);
    G.marina.add(mesh);
    sl.boat = { mesh, name: opts.name, model: opts.model, isTarget: !!opts.target };
    if (opts.target) G.boatTarget = { mesh, slip: sl };
  }
}

// ---------------- Boat repo: checking, hot-wiring, piloting ----------------
function findFootInteraction() {
  const W = G.walker, job = G.state.job, lake = world.lake;
  let best = null;
  const consider = (d, o) => { if (!best || d < best.d) best = { d, ...o }; };
  const dTruck = Math.hypot(W.x - truck.x, W.z - truck.z);
  if (dTruck < 4.5) consider(dTruck + 1, { text: '[F] Get back in the truck', action: () => toggleOnFoot() });
  for (const sl of lake?.slips || []) {
    if (!sl.boat) continue;
    const d = Math.hypot(W.x - sl.board.x, W.z - sl.board.z);
    if (d > 2.8) continue;
    if (sl.boat.isTarget && job?.confirmed) {
      const hw = hotwireTime(), plan = boatPrep();
      const pre = plan.steps.length ? `${plan.steps.join(', ')}, then ` : '';
      const warn = plan.blocked ? `\n⚠ ${plan.blocked.label}: it won't start without a jump pack or a mechanic` : '';
      consider(d - 1, { text: `Hold E — ${pre}hot-wire "${sl.boat.name}"${warn}\n${boatRisk(hw)}`, hold: true, kind: 'hotwire' });
    } else {
      consider(d, { text: `[E] Check hull ID — "${sl.boat.name}"`, action: () => checkHull(sl) });
    }
  }
  for (const p of world.places) {
    const d = Math.hypot(p.door.x - W.x, p.door.z - W.z);
    if (d < 3.5) consider(d, { text: `[E] ${p.kind === 'home' ? 'Knock' : 'Ask around'} — ${p.name}`, action: () => talkAt(p) });
  }
  return best;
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
  const h = G.state.hours, day = h >= 7 && h < 19;
  const sl = world.lake.slips[G.state.job.slipIdx];
  let rate = day ? 6 : 2, seen = 0;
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

let wake = null;
function boardBoat() {
  const job = G.state.job, bt = G.boatTarget;
  job.hooked = true;
  job.notes.push(`Hot-wired "${job.vehicle.name}" out of slip ${bt.slip.id} (${fmt()}).`);
  const bt0 = BOAT_TYPES[job.vehicle.model];
  const boat = new Boat(bt.mesh, { x: bt.slip.x, z: bt.slip.z, rot: bt.slip.rot, length: bt.mesh.userData.length || 6, width: bt.mesh.userData.width || 2.4, maxSpeed: bt0.maxSpeed });
  boat.y = world.lake.waterY;
  G.marina.remove(bt.mesh); scene.add(bt.mesh);
  if (!wake) { wake = makeWake(); scene.add(wake); }
  wake.visible = true;
  G.boating = { boat };
  if (playerChar) playerChar.mesh.visible = false;
  G.mode = 'boat';
  G.waypointId = null;
  UI.toast(`You're in. Back out (S), then run it to ${world.lake.recovery.name} on the east shore.`, 'money');
  if (job.cond?.fuel && !job.fixed?.fuel) {
    boat.maxSpeed *= 0.45;
    job.notes.push('Ran it on fumes, slowly.');
    UI.toast('Fuel gauge on E. Keep it slow or you won\'t make the ramp.', 'bad');
  }
  saveState(G.state);
}

function updateBoating(dt) {
  const b = G.boating.boat;
  const input = G.dialogOpen ? {} : {
    throttle: (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0),
    steer: (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0),
  };
  b.update(dt, input, world.lake);
  if (wake) {
    const s01 = Math.min(1, Math.abs(b.speed) / 12);
    wake.position.set(b.x - b.fx * b.length / 2, world.lake.waterY + 0.03, b.z - b.fz * b.length / 2);
    wake.rotation.y = b.rot;
    wake.scale.set(0.6 + s01, 1, 0.2 + s01 * 1.4);
    wake.material.opacity = s01 * 0.7;
  }
  const rc = world.lake.recovery;
  if (Math.hypot(b.x - rc.x, b.z - rc.z) < rc.radius && Math.abs(b.speed) < 4 && !G.state.job?.settling) deliverBoat();
}

function deliverBoat() {
  const b = G.boating.boat;
  if (G.patrol) { scene.remove(G.patrol.boat.mesh); G.patrol = null; UI.toast('Lake patrol checks the paperwork and peels off.'); }
  G.patrolTimer = 0;
  if (wake) wake.visible = false;
  b.speed = 0; b.vx = b.vz = 0;
  G.boating = null;
  backToTruck();
  UI.toast('Bayside Recovery: "Nice and clean. We\'ll run you back to your truck."', 'money');
  startSettlement();
}

// ---------------- Lake patrol ----------------
function spawnPatrol() {
  const lake = world.lake, F = G.focus;
  let x = 0, z = 600;
  for (let k = 0; k < 30; k++) {
    const a = Math.random() * Math.PI * 2, d = 220 + Math.random() * 80;
    x = F.x + Math.cos(a) * d; z = F.z + Math.sin(a) * d;
    if (lake.inWater(x, z)) break;
  }
  const mesh = makeBoat({ model: 'patrol', color: 0xffffff, name: 'LAKE PATROL' });
  scene.add(mesh);
  G.patrol = { boat: new Boat(mesh, { x, z, rot: Math.atan2(F.x - x, F.z - z), length: 7, width: 2.6, maxSpeed: 14.5, thrust: 6 }), bust: 0, lost: 0, flash: 0 };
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
  pb.update(dt, { throttle: d < 9 ? 0 : Math.abs(diff) > 1.4 ? 0.3 : 1, steer: Math.max(-1, Math.min(1, diff * 2)) }, world.lake);
  P.flash += dt;
  const on = Math.floor(P.flash * 6) % 2 === 0;
  for (const m of pb.mesh.userData.lightsRed || []) m.material.emissiveIntensity = on ? 3 : 0.1;
  for (const m of pb.mesh.userData.lightsBlue || []) m.material.emissiveIntensity = on ? 0.1 : 3;
  const slow = G.mode !== 'boat' || Math.abs(G.boating.boat.speed) < 3;
  if (d < 10 && slow) P.bust += dt; else P.bust = Math.max(0, P.bust - dt);
  if (P.bust > 1.5) return bustBoat();
  if (d > 260) { P.lost += dt; if (P.lost > 8) { scene.remove(pb.mesh); G.patrol = null; UI.toast('You lost the lake patrol.', 'money'); } }
  else P.lost = 0;
}
function bustBoat() {
  const s = G.state;
  scene.remove(G.patrol.boat.mesh); G.patrol = null; G.patrolTimer = 0;
  const fine = Math.min(Math.max(0, s.money), 250);
  s.money -= fine;
  if (wake) wake.visible = false;
  if (G.boating) { scene.remove(G.boating.boat.mesh); G.boating = null; }
  backToTruck();
  UI.showDialog('Lake Patrol', `"Joyriding in somebody else's boat, at night, with half the marina yelling? You're done here." $${fine} citation, and the lender pulls the file.`);
  endJob(false);
  populateTown(Math.floor(rng() * 1e9));
}

// ---------------- Ambient traffic ----------------
function spawnTraffic() {
  for (const c of G.traffic) scene.remove(c.v.mesh);
  G.traffic = [];
  const models = Object.keys(CAR_MODELS).filter((m) => hasVehicle(m));
  if (!models.length) return;
  for (let i = 0; i < G.quality.traffic; i++) {
    const model = models[Math.floor(rng() * models.length)];
    const col = CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)];
    const mesh = makeCarGLB({ model, color: col.hex, plate: makePlate(rng), lod: true });
    scene.add(mesh);
    const v = new Vehicle(mesh, { length: CAR_MODELS[model].length, width: CAR_MODELS[model].width, maxSpeed: 14, accel: 6 });
    const c = { v, model, length: CAR_MODELS[model].length, width: CAR_MODELS[model].width, driver: new AIDriver(v, { cruise: 8 + rng() * 4 }) };
    placeTrafficNearPlayer(c);
    G.traffic.push(c);
  }
}
function placeTrafficNearPlayer(c) {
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
  const blockers = [truck, ...G.traffic.map((c) => c.v)];
  if (G.target?.mode === 'driving' || G.target?.mode === 'parked') blockers.push(G.target);
  if (G.cop) blockers.push(G.cop.v);
  for (const c of G.traffic) {
    c.driver.update(dt, world.colliders, blockers);
    if (c.driver.done) nextTrafficLeg(c);
    if (Math.hypot(c.v.x - truck.x, c.v.z - truck.z) > 450) placeTrafficNearPlayer(c);
  }
}

// ---------------- Company: drivers & books ----------------
function updateCompany() {
  const s = G.state, c = Biz.ensureCompany(s);
  if (!c.candidates) c.candidates = Biz.makeCandidates(s, rng);
  const absNow = (s.day - 1) * 24 + s.hours;
  for (const r of Biz.tickDrivers(s, absNow, rng, payoutFor)) {
    if (r.ok) UI.toast(`📞 ${r.driver.name}: "Got the ${r.job.vehicle.desc}." +$${r.net}`, 'money');
    else UI.toast(`📞 ${r.driver.name}: "Owner came out swinging, cops showed. Sorry boss." −$${r.fine}`, 'bad');
    saveState(s);
  }
}
function closeBooks() {
  const s = G.state;
  if (s.offers?.length) Biz.logBook(s, `${s.offers.length} unreturned call${s.offers.length === 1 ? '' : 's'} went to other agents.`);
  s.offers = [];                                 // voicemails expire at midnight
  // Said nothing about the contraband? Somebody comes looking for it.
  if (s.visitors && s.day >= s.visitors.day) {
    const v = s.visitors; s.visitors = null;
    if (rng() < 0.6) {
      const dmg = 250;
      s.money -= dmg;
      Biz.logBook(s, `Break-in at the yard: −$${dmg} in damages.`);
      if (!s.upgrades.ownTruck) Biz.changeTrust(s, 'rick', -1);
      UI.queueDialog('Big Rick', `"Somebody cut the fence last night and tore apart the car from the ${v.debtor} file. Didn't take a thing that was ours. Whatever they were after, I don't want to know. That's $${dmg} for the fence${s.upgrades.ownTruck ? '' : ", and it's coming out of your pay"}."`);
    }
  }
  const e = Biz.closeDay(s, !!s.upgrades.ownTruck);
  if (e.income || e.fuel || e.insurance || e.wages) {
    const lines = [`Income: $${e.income}`];
    if (e.fuel) lines.push(`Fuel: −$${e.fuel}`);
    if (e.insurance) lines.push(`Insurance: −$${e.insurance}`);
    if (e.wages) lines.push(`Driver wages: −$${e.wages}`);
    UI.queueDialog(`Day ${e.day} books`, `${lines.join(' · ')}  →  Net ${e.net >= 0 ? '+' : '−'}$${Math.abs(e.net)}. ${s.money < 0 ? "You're in the red — get some repos done!" : ''}`);
  }
  saveState(s);
}

// ---------------- Case deadlines ----------------
function checkDeadline() {
  const s = G.state, job = s.job;
  if (!job || job.hooked || !job.deadline || s.day <= job.deadline) return;
  const client = job.client === 'rick' ? 'Big Rick' : CLIENTS[job.client].name;
  UI.queueDialog(client, job.confirmed
    ? `"We're pulling the ${job.vehicle.desc} file — you had until Day ${job.deadline}. You did locate it, so we'll cut you a locate fee."`
    : `"We're pulling the ${job.vehicle.desc} file. You had until Day ${job.deadline}. We'll give it to someone else."`);
  if (G.target) { scene.remove(G.target.mesh); G.target = null; }
  endJob(false, { locateFee: true });
  populateTown(Math.floor(rng() * 1e9));
}

// ---------------- Time ----------------
function updateTime(dt) {
  const s = G.state;
  G.fastForward = keys.KeyT && !G.call && G.mode !== 'boat' && Math.abs(truck.speed) < 0.5 && !G.hook.active && !G.cop && G.copTimer <= 0 && !G.patrol && G.patrolTimer <= 0;
  const rate = G.fastForward ? 60 : 1;          // 1 real second = 1 game minute
  s.hours += (dt / 60) * rate;
  if (s.hours >= 24) { s.hours -= 24; s.day++; checkDeadline(); closeBooks(); }
  updateCompany();
  world.follow(truck.x, truck.z);
  world.setTimeOfDay(s.hours);
  applySky(s.hours);
  const vd = G.quality.viewDist / 520;
  scene.fog.near *= vd; scene.fog.far *= vd;
  const night = s.hours < 6.5 || s.hours >= 19;
  bloom.strength += ((night ? 0.9 : 0.05) - bloom.strength) * Math.min(1, dt * 2);
  bloom.threshold = night ? 0.8 : 1.0;
  scene.environmentIntensity = night ? 0.12 : 0.7;
  headlamp.intensity = night ? 40 : 0;
  for (const m of truckMesh.userData.headlights || []) m.material.emissiveIntensity = night ? 1.5 : 0;
  for (const m of truckMesh.userData.taillights || []) m.material.emissiveIntensity = night ? 0.8 : 0;
  if (G.lanternBulb) G.lanternBulb.emissiveIntensity = night ? 4 : 0;
  if (night !== G.wasNight) {   // headlights on AI cars
    G.wasNight = night;
    const cars = G.traffic.map((c) => c.v.mesh);
    if (G.target) cars.push(G.target.mesh);
    for (const m of cars) for (const l of m.userData.headlights || []) l.material.emissiveIntensity = night ? 1.2 : 0;
  }
  const hourSlot = Math.floor(s.hours * 2);
  if (hourSlot !== lastPeopleHour) { lastPeopleHour = hourSlot; refreshPeople(); updateTargetLocation(); }
  else updateTargetLocation();
}

// ---------------- Camera ----------------
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
function updateCamera(dt, snap = false) {
  const F = G.focus;
  const presets = G.mode === 'foot' ? [[5, 2.4], [9, 4.5], [3, 30]] : G.mode === 'boat' ? [[15, 5.5], [24, 10], [4, 70]] : [[12, 5.5], [20, 10], [4, 60]];
  let [dist, height] = presets[camMode];
  if (G.mode === 'truck' && G.state.job?.hooked && camMode !== 2) { dist += 7; height += 3.5; }
  // camera yaw lags behind the heading for a smooth chase feel
  let diff = F.rot - G.camYaw;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  G.camYaw += diff * Math.min(1, dt * (camMode === 2 ? 2 : G.mode === 'foot' ? 6 : 4));
  if (snap) G.camYaw = F.rot;
  const fx = Math.sin(G.camYaw), fz = Math.cos(G.camYaw);
  // Pull the camera in if a building sits between it and the player.
  if (camMode !== 2 && G.mode !== 'boat') {
    const near = world.colliders.filter((b) => !b.vehicleOnly && b.maxX - b.minX > 3 && Math.abs((b.minX + b.maxX) / 2 - F.x) < dist + 40 && Math.abs((b.minZ + b.maxZ) / 2 - F.z) < dist + 40);
    for (let d = 2; d <= dist; d += 0.5) {
      const px = F.x - fx * d, pz = F.z - fz * d;
      if (near.some((b) => px > b.minX - 0.8 && px < b.maxX + 0.8 && pz > b.minZ - 0.8 && pz < b.maxZ + 0.8)) {
        height *= Math.max(0.6, d / dist); dist = Math.max(3.5, d - 1); break;
      }
    }
  }
  const baseY = G.mode === 'foot' ? G.walker.y : 0;
  const want = new THREE.Vector3(F.x - fx * dist, baseY + height, F.z - fz * dist);
  if (snap) camPos.copy(want); else camPos.lerp(want, Math.min(1, dt * 6));
  const ahead = G.mode === 'foot' ? 2 : 6;
  camLook.set(F.x + fx * ahead, baseY + (G.mode === 'foot' ? 1.3 : 1.5), F.z + fz * ahead);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

// ---------------- Markers ----------------
function updateMarkers(t) {
  const wp = G.waypointPos();
  wpMarker.visible = !!wp;
  if (wp) {
    wpMarker.position.set(wp.x, 0.05, wp.z);
    const near = Math.hypot(wp.x - truck.x, wp.z - truck.z) < 10;
    wpMarker.userData.icon.visible = !near;
    wpMarker.userData.icon.position.y = 3 + Math.sin(t * 2.5) * 0.3;
    wpMarker.userData.icon.rotation.y = t;
  }
  const job = G.state.job;
  if (job && job.confirmed && !job.hooked && G.target?.mesh.visible) {
    targetMarker.visible = true;
    targetMarker.position.set(G.target.x, 0.05, G.target.z);
    targetMarker.userData.icon.position.y = 3.2 + Math.sin(t * 3) * 0.3;
    targetMarker.userData.icon.rotation.y = -t;
  } else targetMarker.visible = false;

  // Lightbar flashes while hooking or towing
  const flashing = G.hook.active || job?.hooked;
  (truckMesh.userData.lightbar || []).forEach((m, i) => {
    m.material.emissiveIntensity = flashing ? ((Math.floor(t * 5) + i) % 2 ? 2.2 : 0.1) : 0.15;
  });
}

function animatePeople(t, dt) {
  for (const p of G.people) {
    const d = Math.hypot(p.x - truck.x, p.z - truck.z);
    if (!p.char) { p.mesh.rotation.y += Math.sin(t * 0.5 + p.phase) * 0.003; continue; }
    const near = d < G.quality.peopleDist;
    p.mesh.visible = near;
    if (!near) continue;
    // bystanders turn to stare at a noisy tow truck
    let want = p.baseRot + Math.sin(t * 0.3 + p.phase) * 0.4;
    if ((G.hook.active || G.hook.blown) && d < 40) want = Math.atan2(truck.x - p.x, truck.z - p.z);
    let diff = Math.atan2(Math.sin(want - p.mesh.rotation.y), Math.cos(want - p.mesh.rotation.y));
    p.mesh.rotation.y += diff * Math.min(1, dt * 3);
    // full-rate animation up close, every 3rd frame further out
    p.animDt = (p.animDt || 0) + dt;
    if (d < 30 || frameNo % 3 === 0) { p.char.mixer.update(p.animDt); p.animDt = 0; }
  }
}

// ---------------- Incoming calls: the bank rings with a file ----------------
const absHours = () => (G.state.day - 1) * 24 + G.state.hours;
G.call = null; G.callOpen = false;
function callDelay() { return G.state.job ? 3 + rng() * 3 : 0.3 + rng() * 0.6; }
function driverFree() { const s = G.state; return !!(s.upgrades.ownTruck && Biz.idleDrivers(s).length && Biz.idleTrucks(s).length); }
function canRing() {
  return !G.dialogOpen && !G.cardOpen && !G.hook.active && !G.hook.blown && !G.cop && G.copTimer <= 0 && G.mode !== 'boat' && !G.patrol && !G.state.job?.hooked;
}
function updateCalls(dt) {
  const s = G.state;
  if (G.call) {
    if (G.call.stage === 'ring' && (G.call.ringT += dt) > 15) missCall();
    return;
  }
  const now = absHours();
  if (s.nextCallAt == null || s.nextCallAt > now + 12) s.nextCallAt = now + callDelay();
  if (now < s.nextCallAt || !canRing()) return;
  // Busy on a case? Lenders only call if you have a free driver to hand it to.
  if (s.job && !driverFree()) { s.nextCallAt = now + callDelay(); return; }
  G.call = { job: Calls.makeCallJob(world, rng, s), stage: 'ring', ringT: 0 };
  UI.showRing(G.call.job);
  ringtone(true);
}
function answerCall() {
  if (G.call?.stage !== 'ring') return;
  ringtone(false);
  UI.hideRing();
  openCall(G.call.job, 'ring');
}
function declineCall() {
  if (!G.call) return;
  ringtone(false); UI.hideRing();
  UI.toast(`Declined a call from ${Calls.callerName(G.call.job)}.`);
  endCall();
}
function missCall() {
  const s = G.state, job = G.call.job;
  ringtone(false); UI.hideRing();
  s.offers ||= [];
  if (!s.offers.includes(job)) s.offers.push(job);
  if (s.offers.length > 4) s.offers.shift();
  UI.toast(`📞 Missed call: ${Calls.callerName(job)}. Voicemail on your Jobs tab.`);
  endCall();
}
function openCall(job, mode) {
  ringtone(false); UI.hideRing();
  // Files saved before calls existed have no value/percentage/clue yet: fill them in.
  Calls.ensureTerms(job, rng);
  job.behind ||= 3 + Math.floor(rng() * 5);
  job.clue ||= Calls.makeClue(job, world, rng);
  if (G.phoneOpen) UI.closePhone();
  if (G.mapOpen) toggleMap();
  G.call = { job, mode, stage: 'talk', lines: Calls.openingLines(job, G.state, mode), countered: false };
  G.callOpen = true;
  UI.openCall(G.call, callChoices());
}
function callChoices() {
  const s = G.state, c = G.call, job = c.job, out = [];
  if (c.stage === 'over') return [{ act: 'hangup', label: 'Hang up' }];
  const busy = !!s.job;
  out.push({ act: 'take', label: busy ? `Busy: finish your case first` : `Take it: ${Calls.money(payoutFor(job, s))} to you`, disabled: busy });
  if (!c.countered) {
    if (job.client === 'rick') out.push({ act: 'rickCut', label: 'Ask for a bigger cut', cls: 'ghost' });
    else {
      out.push({ act: 'pct1', label: `Push for ${Calls.pctStr(job.pct + 1)}`, cls: 'ghost' });
      out.push({ act: 'pct2', label: `Push hard: ${Calls.pctStr(job.pct + 2)}`, cls: 'ghost' });
      out.push({ act: 'day', label: 'Ask for an extra day', cls: 'ghost' });
    }
  }
  const d = Biz.idleDrivers(s)[0], t = Biz.idleTrucks(s)[0];
  if (s.upgrades.ownTruck && d && t && job.kind !== 'boat') out.push({ act: 'dispatch', label: `Hand it to ${d.name.split(' ')[0]} (${Math.round(Biz.successChance(d, t, job) * 100)}% odds, keeps 35%)`, cls: 'ghost' });
  out.push({ act: 'later', label: 'Let me call you back', cls: 'ghost' });
  out.push({ act: 'pass', label: 'Pass on it', cls: 'ghost' });
  return out;
}
function callAction(act) {
  const s = G.state, c = G.call;
  if (!c) return;
  const job = c.job;
  if (act === 'take') {
    if (s.job) return;
    c.lines.push({ who: 'you', text: `I'm on it.` });
    closeCallScreen();
    startJob(job);
    UI.toast(`Case opened: ${job.vehicle.desc}. Tab for the case board.`);
    endCall();
    return;
  }
  if (['pct1', 'pct2', 'day', 'rickCut'].includes(act)) {
    const r = Calls.negotiate(job, s, act, rng);
    c.lines.push({ who: 'you', text: r.you }, { who: 'them', text: r.them });
    c.countered = true;
    c.changed = r.result === 'yes' || r.result === 'middle';
    if (r.result === 'walk') { c.stage = 'over'; c.lines.push({ who: 'sys', text: 'Click. They hung up.' }); s.offers = (s.offers || []).filter((o) => o !== job); if (job.client !== 'rick') Biz.changeTrust(s, job.client, -1); }
    UI.openCall(c, callChoices());
    return;
  }
  if (act === 'dispatch') {
    const d = Biz.dispatch(s, job, absHours(), rng);
    if (d) UI.toast(`${d.name} is on the ${job.vehicle.desc} (${Math.round(d.task.chance * 100)}% odds).`);
    s.offers = (s.offers || []).filter((o) => o !== job);
  } else if (act === 'later') {
    s.offers ||= [];
    if (!s.offers.includes(job)) s.offers.push(job);
    if (s.offers.length > 4) s.offers.shift();
    UI.toast('File saved on your Jobs tab. Call back before midnight.');
  } else if (act === 'pass') {
    s.offers = (s.offers || []).filter((o) => o !== job);
  }
  closeCallScreen();
  endCall();
}
function closeCallScreen() { G.callOpen = false; UI.closeCall(); }
function endCall() {
  G.call = null;
  if (G.callOpen) closeCallScreen();
  G.state.nextCallAt = absHours() + callDelay();
  saveState(G.state);
}
// Two-tone phone ring, made with WebAudio (no sound files).
let actx = null, ringTimer = null;
function ringBurst() {
  try {
    actx ||= new AudioContext();
    const t0 = actx.currentTime;
    for (const start of [0, 0.5]) {
      const g = actx.createGain();
      g.gain.setValueAtTime(0, t0 + start);
      g.gain.linearRampToValueAtTime(0.05, t0 + start + 0.02);
      g.gain.setValueAtTime(0.05, t0 + start + 0.36);
      g.gain.linearRampToValueAtTime(0, t0 + start + 0.4);
      g.connect(actx.destination);
      for (const f of [440, 480]) {
        const o = actx.createOscillator();
        o.frequency.value = f; o.connect(g);
        o.start(t0 + start); o.stop(t0 + start + 0.42);
      }
    }
  } catch (e) { /* audio unavailable */ }
}
function ringtone(on) {
  clearInterval(ringTimer); ringTimer = null;
  if (on) { ringBurst(); ringTimer = setInterval(ringBurst, 2400); }
}
G.debug.ring = () => { G.state.nextCallAt = absHours(); };

// ---------------- Phone actions ----------------
UI.initUI(G, {
  setWaypoint(id) { G.waypointId = id; },
  onCallAction(act) { if (act === 'answer') answerCall(); else if (act === 'decline') declineCall(); else callAction(act); },
  onPhoneAction(act, arg) {
    const s = G.state;
    if (act === 'gps') { G.waypointId = G.waypointId === arg ? null : arg; }
    else if (act === 'wait') {
      if (G.cop || G.copTimer > 0 || G.hook.blown) { UI.toast("Can't sit around now — the cops are coming!", 'bad'); return; }
      const target = Number(arg);
      // negative arg = wait that many hours; otherwise wait until that clock hour
      let h = target < 0 ? s.hours - target : target;
      if (target >= 0 && h <= s.hours) s.day++;
      if (h >= 24) { h -= 24; s.day++; }
      s.hours = h;
      UI.toast(`Waited until ${UI_fmtHour(h)}.`);
      saveState(s);
    }
    else if (act === 'tab') { UI.setPhoneTab(arg); }
    else if (act === 'gfx') { applyQuality(arg); spawnTraffic(); populateTown(s.job ? s.job.seed : Math.floor(rng() * 1e9)); UI.toast(`Graphics: ${PRESETS[arg].label}`); }
    else if (act === 'fps') { gfx.showFps = !gfx.showFps; saveGfx(gfx); }
    else if (act === 'pro') { callSpecialist(arg); }
    else if (act === 'kitBuy') {
      const k = Prep.KIT[arg];
      if (!k || s.kit[arg] || s.money < k.price) return;
      s.money -= k.price; s.kit[arg] = true;
      if (G.atYard && s.loadout.length < Prep.kitSlots(s)) s.loadout.push(arg);
      UI.toast(`Bought: ${k.name}${s.loadout.includes(arg) ? ' (in the toolbox)' : ' (at the yard)'}`, 'money');
      saveState(s);
    }
    else if (act === 'kitToggle') {
      if (!G.atYard) { UI.toast('Swap kit at the yard (Big Rick\'s lot).', 'bad'); return; }
      if (s.loadout.includes(arg)) s.loadout = s.loadout.filter((x) => x !== arg);
      else if (s.kit[arg] && s.loadout.length < Prep.kitSlots(s)) s.loadout.push(arg);
      else if (s.kit[arg]) UI.toast('Toolbox is full. Take something out first.', 'bad');
      saveState(s);
    }
    else if (act === 'buyTruck') { if (Biz.buyTruck(s, arg)) UI.toast('New truck in the fleet!', 'money'); saveState(s); }
    else if (act === 'hire') { const d = Biz.hire(s, Number(arg)); if (d) UI.toast(`Hired ${d.name.replace(/\.$/, '')}.`, 'money'); saveState(s); }
    else if (act === 'fire') { Biz.fire(s, Number(arg)); saveState(s); }
    else if (act === 'dispatch') {
      const idx = Number(arg), job = s.offers?.[idx];
      const d = job && Biz.dispatch(s, job, (s.day - 1) * 24 + s.hours, rng);
      if (d) {
        s.offers.splice(idx, 1);   // new files come in each morning
        UI.toast(`${d.name} is on the ${job.vehicle.desc} (${Math.round(d.task.chance * 100)}% odds).`);
        saveState(s);
      }
    }
    else if (act === 'callback') {
      const job = s.offers?.[Number(arg)];
      if (job) { UI.closePhone(); openCall(job, 'callback'); }
    }
    else if (act === 'askWork') {
      if (G.call) return;
      UI.closePhone();
      openCall(Calls.makeCallJob(world, rng, s), 'outgoing');
    } else if (act === 'abandon') {
      if (!s.job) return;
      if (G.target) { scene.remove(G.target.mesh); G.target = null; }
      UI.toast('Case abandoned. −1 rep', 'bad');
      endJob(false);
      populateTown(Math.floor(rng() * 1e9));
    } else if (act === 'buy') {
      const u = UPGRADES.find((x) => x.id === arg);
      if (!u || s.upgrades[u.id] || s.money < u.price) return;
      s.money -= u.price;
      s.upgrades[u.id] = true;
      UI.toast(`Purchased: ${u.name}`, 'money');
      if (u.id === 'ownTruck') {
        s.nextCallAt = absHours() + 0.3;
        UI.queueDialog('Big Rick', '"Your own rig, huh? Good for you. Lenders will call you direct now. Answer your phone, and don\'t be shy about asking for a better rate. I\'ll still send work your way, and I only take a quarter."');
      }
      if (['ownTruck', 'wheelLift', 'selfLoader', 'engine'].includes(u.id)) buildTruck();
      saveState(s);
    } else if (act === 'reset') {
      if (!confirm('Reset your whole career?')) return;
      resetState();
      location.reload();
    }
  },
});

// ---------------- Main loop ----------------
let last = performance.now();
let frameNo = 0;
// FPS counter (toggle in phone → Settings)
const fpsEl = document.createElement('div');
fpsEl.id = 'fps'; document.body.appendChild(fpsEl);
let fpsFrames = 0, fpsT0 = performance.now();
function updateFps(now) {
  fpsFrames++;
  if (now - fpsT0 > 500) { fpsEl.textContent = `${Math.round(fpsFrames * 1000 / (now - fpsT0))} fps`; fpsFrames = 0; fpsT0 = now; }
  fpsEl.style.display = gfx.showFps ? 'block' : 'none';
}
let saveTimer = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  if (started) {
    const paused = G.phoneOpen || G.mapOpen || G.callOpen || G.cardOpen;
    if (!paused) {
      const driveLocked = G.dialogOpen || G.hook.active || G.mode !== 'truck';
      const input = driveLocked ? { throttle: 0, steer: 0, handbrake: true } : {
        throttle: (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0),
        steer: (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0),
        handbrake: !!keys.Space,
      };
      truck.update(dt, input, world.colliders, obstacles());
      const odo = Math.abs(truck.speed) * dt * (G.state.job?.hooked ? 1.6 : 1);
      if (G.state.company) G.state.company.today.odometer += odo;
      if (G.state.job) G.state.job.odo = (G.state.job.odo || 0) + odo;
      G.atYard = world.placeAt(truck.x, truck.z)?.kind === 'impound';
      if (G.mode === 'foot') {
        const busy = G.dialogOpen || (G.prompt?.kind === 'hotwire' && keys.KeyE);
        G.walker.update(dt, busy ? {} : {
          fwd: (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0),
          side: (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0),
          run: keys.ShiftLeft || keys.ShiftRight,
        }, world);
      }
      if (G.mode === 'boat') updateBoating(dt);
      updateTime(dt);
      updateCalls(dt);
      G.prompt = G.dialogOpen ? null : G.mode === 'foot' ? findFootInteraction() : G.mode === 'boat' ? null : findInteraction();
      if (G.prompt?.hold) G.prompt.progress = G.prompt.kind === 'tarp' ? G.tarpProgress : G.prompt.kind === 'hotwire' ? G.hotwire : G.hook.progress;
      updateHotwire(dt);
      updatePatrol(dt);
      world.lake?.update(t);
      if (G.marina) G.marina.visible = Math.hypot(G.focus.x, G.focus.z - 370) < 330;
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
      updateCamera(dt);
      updateMarkers(t);
      animatePeople(t, dt);
      trees?.update(t);
      saveTimer += dt;
      if (saveTimer > 10) { saveTimer = 0; saveState(G.state); }
    }
    UI.updateHUD();
    UI.drawMinimap();
    if (G.mapOpen) UI.drawBigMap();
  } else {
    // title screen: slow orbit
    const a = t * 0.05;
    camera.position.set(Math.sin(a) * 160, 70, Math.cos(a) * 160);
    camera.lookAt(0, 0, 0);
  }
  frameNo++;
  if (G.quality.shadows && frameNo % G.quality.shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
  if (G.quality.bloom) composer.render(); else renderer.render(scene, camera);
  updateFps(now);
  requestAnimationFrame(frame);
}

// ---------------- Start ----------------
world.setTimeOfDay(G.state.hours);
function begin(fresh) {
  if (fresh) { resetState(); G.state = newState(); }
  Prep.ensureKit(G.state);
  if (G.state.job) { Prep.rollCase(G.state.job, rng); G.state.job.settling = false; }
  document.getElementById('title').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  started = true;
  buildTruck();
  if (fresh || !G.state.introSeen) { truck.x = world.spawn.x; truck.z = world.spawn.z; truck.rot = world.spawn.rot; truck.sync(); }
  ensureOffers();
  if (G.state.job && !G.state.job.deadline) G.state.job.deadline = G.state.day + 3;
  Biz.ensureCompany(G.state);
  populateTown(G.state.job ? G.state.job.seed : Math.floor(rng() * 1e9));
  refreshPeople();
  spawnTraffic();
  updateCamera(0, true);
  if (!G.state.introSeen) {
    G.state.introSeen = true;
    const first = generateJob(world, rng, { client: 'rick', tier: 1 });
    Calls.ensureTerms(first, rng);
    startJob(first);
    UI.showDialog('Big Rick (phone)', `"Hey, it's Rick. My night guy quit on me, so you're up. Take my truck — I keep 60%, you keep 40%, that's the deal. First one's easy: ${first.debtor.name}, ${first.vehicle.desc}, plate ${first.vehicle.plate}. Last address I got is ${placeById[first.places.listedHome].name}. Find it, run the plate, hook it, bring it back here. Don't get punched."`);
    UI.queueDialog('How to play', 'Follow the green GPS marker to a lead. Press E at the door to ask around — clues get added to your phone (Tab). Run plates on matching cars with E. Once you find the right plate, back your hitch up to it and HOLD E. Noise and witnesses fill the meter — nights are quieter. Hold T while stopped to wait for the right hour. Debtors drive their routine — stake out their job and tail them home (you can run a plate on a moving car). Deadlines are real: each case says how many days you get.');
  }
  saveState(G.state);
}
// Street lamps + tarp-covered cars (CC0, Poly Haven).
async function loadProps() {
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

// Load the vehicle models before allowing play.
const btns = [document.getElementById('btnStart'), document.getElementById('btnNew')];
btns.forEach((b) => { b.disabled = true; });
const startLabel = btns[0].textContent;
Promise.all([
  loadVehicles((f) => { btns[0].textContent = `Loading cars… ${Math.round(f * 100)}%`; }),
  loadProps().catch((e) => console.warn('Props failed to load', e)),
  loadPeople().catch((e) => console.warn('People failed to load', e)),
]).then(() => {
  btns[0].textContent = startLabel;
  btns.forEach((b) => { b.disabled = false; });
  populateTown(Math.floor(rng() * 1e9)); // show real cars on the title fly-over
});
document.getElementById('btnStart').addEventListener('click', () => begin(false));
document.getElementById('btnNew').addEventListener('click', () => begin(true));

requestAnimationFrame(frame);
