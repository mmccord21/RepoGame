// Flight school site: Westfield Flight School, on a grass field WEST of town at the end of
// Flight School Rd (4th Ave carried on past the town edge). Lessons are purchases at the front desk;
// each is a short guided flight in the 'plane' ride mode (src/flight.js), and the checkride is
// the full tutorial (taxi, takeoff, traffic pattern, landing) that grants the pilot certificate:
// G.state.licenses.pilot = true, which is what calls.js canFlyPlanes() reads. Saved with the
// rest of the career (state.js keeps any field on G.state).
//
// Layout (world metres, +X toward town, +Z toward the lake):
//   Flight School Rd     z = 0, from the town's west edge to the school lot
//   School + lot   x ≈ -420..-370, z ≈ -26..8 (a Place: 'flightschool')
//   Apron          centred (-430, 40); the trainer sits on a tie-down facing the taxiway
//   Taxiway        x = -420, from the apron up to the runway
//   Runway 27/9    centred (-760, 100), 800 m long along X; takeoff and landing toward -X
//   Pattern        right-hand, on the -Z side (away from the lake); base and final over town
import * as THREE from 'three';
import { Plane, makeRunway as flightRunway, approachInfo, KT, FT, makePlaceholderPlane } from '../flight.js';
import { makeRunway, makeTaxiway, makeApron, makeTieDown, makeHangar, makeFBO, makeWindsock, makeBeacon, setAirfieldLights } from '../airstripmodels.js';
import { loadPlane } from '../planemodel.js';
import { saveState } from '../state.js';
import * as UI from '../ui.js';
import { G, keys } from '../game.js';
import { backToTruck, stowPlayer } from '../player.js';
import { carObstacles } from '../vehicle.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------- Layout ----------------
const RWY = { x: -760, z: 100, length: 800, width: 18 };
const RWY_HDG = -Math.PI / 2;                 // takeoff and landing toward -X
const APRON = { x: -430, z: 40, w: 80, d: 40 };
const TAXI_X = -420;
const TIE = { x: TAXI_X, z: 30, heading: 0 }; // parked facing the taxiway (+Z)
const HOLD = { x: TAXI_X, z: 80 };            // hold-short line, just off the runway
const DOOR = { x: -395, z: -9.5 };            // school front door (faces the road)
const PATTERN_ALT = 120;                       // m (~400 ft): small field, arcade pattern
const PRACTICE_RADIUS = 3500;

const flightRw = flightRunway({ x: RWY.x, z: RWY.z, heading: RWY_HDG, length: RWY.length, width: RWY.width, name: 'RWY 27' });
const paved = [   // taxiway + apron also count as paved for rolling friction
  { minX: APRON.x - APRON.w / 2, maxX: APRON.x + APRON.w / 2, minZ: APRON.z - APRON.d / 2, maxZ: APRON.z + APRON.d / 2 },
  { minX: TAXI_X - 5, maxX: TAXI_X + 5, minZ: APRON.z + APRON.d / 2 - 1, maxZ: RWY.z },
];
const groundAt = (x, z) => ({
  height: 0,
  surface: flightRw.contains(x, z) || paved.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) ? 'runway' : 'grass',
});

// A point `a` m along the takeoff direction from the runway centre and `c` m to the pattern side.
function P(a, c) {
  const f = { x: Math.sin(RWY_HDG), z: Math.cos(RWY_HDG) }, side = { x: 0, z: -1 };
  return { x: RWY.x + f.x * a + side.x * c, z: RWY.z + f.z * a + side.z * c };
}
const L = RWY.length / 2;
const GATES = {
  upwind: { ...P(L + 300, 0), alt: 90, name: 'Climb-out' },
  crosswind: { ...P(L + 650, 450), alt: PATTERN_ALT, name: 'Crosswind' },
  downwind: { ...P(0, 560), alt: PATTERN_ALT, name: 'Downwind' },
  abeam: { ...P(-L - 100, 560), alt: PATTERN_ALT, name: 'Abeam the numbers' },
  base: { ...P(-L - 600, 330), alt: 80, name: 'Base' },
};

// ---------------- Lessons ----------------
export const LESSONS = [
  { id: 'basics', name: 'Lesson 1: Taxi & takeoff', price: 90, desc: 'Taxi out, line up, take off and climb to 300 ft. The instructor brings it home.', steps: ['taxi', 'lineup', 'takeoff', 'climb'], start: 'apron' },
  { id: 'pattern', name: 'Lesson 2: The traffic pattern', price: 150, desc: 'Start on the climb-out. Fly the rectangle around the field and roll out on final.', steps: ['crosswind', 'downwind', 'abeam', 'base', 'final'], start: 'upwind' },
  { id: 'landing', name: 'Lesson 3: Approach & landing', price: 150, desc: 'Start on a short final. Hold the glide path, flare, touch down and stop on the runway.', steps: ['final', 'touchdown', 'rollout'], start: 'final' },
  { id: 'checkride', name: 'Checkride (pilot certificate)', price: 300, desc: 'The whole flight with an examiner: taxi, takeoff, the pattern and a full-stop landing on the runway. Pass and you are a pilot.', steps: ['taxi', 'lineup', 'takeoff', 'upwind', 'crosswind', 'downwind', 'abeam', 'base', 'final', 'touchdown', 'rollout'], start: 'apron', test: true },
];

// ---------------- Module state ----------------
let plane = null, model = null, hud = null, gateMesh = null, field = null;
let lesson = null;          // { def, i, t, notes[], landing }
const kb = { pitch: 0, roll: 0, throttle: 0, flaps: 0 };
const buildingBoxes = [];   // colliders the plane can hit (world space, with heights)
let savedFar = null, wasNight = null;

const ride = {   // G.ride while flying: x, z, rot for the camera/minimap; camY lifts the chase camera
  get x() { return plane.position.x; },
  get z() { return plane.position.z; },
  get rot() { return plane.heading; },
  get camY() { return Math.max(0, plane.position.y - plane.spec.gearHeight); },
  get speed() { return plane.state().groundSpeed; },
};

export const flightschool = {
  id: 'flightschool',
  name: 'Westfield Flight School',

  build() { buildField(); },

  init() {
    const holder = new THREE.Group();
    const ph = makePlaceholderPlane({ color: 0xf2f0ea, stripe: 0x1f5fa8 });
    holder.add(ph);
    plane = new Plane({ mesh: holder, groundAt, runways: [flightRw], x: TIE.x, z: TIE.z, heading: TIE.heading, engine: false });
    plane.object.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    plane.object.userData.holder = holder;
    G.scene.add(plane.object);
    gateMesh = makeGate();
    G.scene.add(gateMesh);
    hud = makeHud();
    addEventListener('keydown', onKey);
    G.flightSchool = { get plane() { return plane; }, get lesson() { return lesson; }, LESSONS, startLesson, gates: GATES, runway: flightRw };
  },

  async load() {
    model = await loadPlane(undefined, { tailNumber: 'N172WF' });
    const holder = plane.object.userData.holder;
    holder.clear();
    model.root.position.y = -plane.spec.gearHeight;   // model wheels touch y = 0; flight origin is the CG
    model.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    holder.add(model.root);
  },

  // West of town, clear of the lake (z > B2 + 20) and of the east side.
  contains: (x, z) => x < -(G.world.B2 + 20) && Math.abs(z) < G.world.B2 + 20,
  modes: { plane: { cam: [[16, 5], [30, 10], [6, 90]] } },

  truckPrompts(speed) {
    if (speed > 2.5) return [];
    const d = Math.hypot(G.truck.x - DOOR.x, G.truck.z - DOOR.z);
    return d < 11 ? [{ d: d - 3, text: '[E] Flight school front desk — lessons & checkride', action: openDesk }] : [];
  },
  footPrompts() {
    const d = Math.hypot(G.walker.x - DOOR.x, G.walker.z - DOOR.z);
    return d < 4 ? [{ d: d - 3, text: '[E] Flight school front desk — lessons & checkride', action: openDesk }] : [];
  },

  obstacles() {
    if (G.mode === 'plane' || !plane) return [];
    const p = plane.position, h = plane.heading, lx = Math.cos(h), lz = -Math.sin(h);   // +X body axis (left wing)
    return [...carObstacles(p.x, p.z, h, 8, 1.6), { x: p.x + lx * 4.5, z: p.z + lz * 4.5, r: 1 }, { x: p.x - lx * 4.5, z: p.z - lz * 4.5, r: 1 }];
  },

  waypoint() {
    if (G.mode !== 'plane' || !lesson) return null;
    const t = stepTarget(lesson.def.steps[lesson.i]);
    return t ? { x: t.x, z: t.z, name: t.name } : null;
  },

  onClock(dt, night) {
    if (night !== wasNight) { wasNight = night; setAirfieldLights(night); }
  },

  updateRide(dt) { if (G.mode === 'plane') updateFlight(dt); },

  update(dt, t) {
    field?.userData.update?.(t);
    if (model) {
      const i = plane.input;
      model.setControls({ aileron: i.roll, elevator: i.pitch, rudder: i.rudder, flaps: plane.flapPos / 3 });
      model.spinProp(plane.propSpin);
    }
    // Town-scale fog (set fresh every frame by the clock) whites out the ground from 400 ft: open it up with height.
    if (G.mode === 'plane' && G.scene.fog) {
      const k = 1 + clamp((plane.position.y - 3) / 35, 0, 4);
      G.scene.fog.near *= k; G.scene.fog.far *= k;
    }
    updateGate(t);
    updateHud();
  },
};

// ---------------- The field ----------------
function buildField() {
  const world = G.world, scene = G.scene, B2 = world.B2;

  // Gap in the town's west boundary for Flight School Rd (z = 0), and no trees on the road.
  const wi = world.colliders.findIndex((c) => c.maxX === -B2 && c.minX === -B2 - 10 && c.minZ < 0 && c.maxZ > 0);
  if (wi >= 0) {
    const w = world.colliders[wi];
    world.colliders.splice(wi, 1, { ...w, maxZ: -9 }, { ...w, minZ: 9 });
  }
  for (let i = world.treeSpots.length - 1; i >= 0; i--) {
    const t = world.treeSpots[i];
    if (t.x < -B2 + 8 && Math.abs(t.z) < 14) world.treeSpots.splice(i, 1);
  }
  // The distant hills on the west side would sit on the field: take those out.
  for (const o of [...scene.children]) {
    if (o.isMesh && o.geometry?.type === 'ConeGeometry' && o.position.x < -300 && Math.abs(o.position.z) < 320) scene.remove(o);
  }

  // Ground: the town's grass ends ~583 m out; carry it under the whole runway and pattern.
  const edge = world.half + 300;
  // Same material as the town's ground (world-space UVs from the bake), so the seam doesn't show.
  const townGround = scene.children.find((o) => o.isMesh && o.geometry?.type === 'PlaneGeometry' && Math.abs(o.geometry.parameters.width - edge * 2) < 1);
  const grassMat = townGround?.material || new THREE.MeshLambertMaterial({ color: 0x6f8f45 });
  const g1 = new THREE.Mesh(new THREE.PlaneGeometry(2600 - edge, 1400), grassMat);
  g1.rotation.x = -Math.PI / 2; g1.position.set(-(edge + 2600) / 2, 0, -50); g1.receiveShadow = true;
  scene.add(g1);
  const under = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), grassMat);
  under.rotation.x = -Math.PI / 2; under.position.set(-1200, -0.6, 0);
  scene.add(under);

  // Flight School Rd: 4th Ave continues west to the school.
  const roadFrom = -405, roadTo = -world.edge;
  const road = new THREE.Mesh(new THREE.PlaneGeometry(roadTo - roadFrom, 14), new THREE.MeshLambertMaterial({ color: 0x4e4f51 }));
  road.rotation.x = -Math.PI / 2; road.position.set((roadFrom + roadTo) / 2, 0.022, 0); road.receiveShadow = true;
  scene.add(road);
  world.roads.push({ name: 'Flight School Rd', axis: 'x', coord: 0, from: roadFrom, to: roadTo, width: 14, spur: true });

  // The field itself.
  field = new THREE.Group();
  field.name = 'flightschool';
  const place = (obj, x, z, yaw = 0, collide = true) => {
    obj.position.set(x, 0, z); obj.rotation.y = yaw; field.add(obj); obj.updateMatrix();
    if (collide) for (const c of obj.userData.colliders || []) {
      const pts = [[c.minX, c.minZ], [c.maxX, c.maxZ]].map(([a, b]) => new THREE.Vector3(a, 0, b).applyMatrix4(obj.matrix));
      const box = { minX: Math.min(pts[0].x, pts[1].x), maxX: Math.max(pts[0].x, pts[1].x), minZ: Math.min(pts[0].z, pts[1].z), maxZ: Math.max(pts[0].z, pts[1].z) };
      world.colliders.push(box);
      buildingBoxes.push({ ...box, h: obj.userData.height || 8 });
    }
    return obj;
  };
  place(makeRunway({ length: RWY.length, width: RWY.width, ends: ['9', '27'] }), RWY.x, RWY.z, Math.PI / 2);   // '9' at the -X end
  const taxiLen = RWY.z - RWY.width / 2 - (APRON.z + APRON.d / 2) + 1;
  place(makeTaxiway({ length: taxiLen, width: 9 }), TAXI_X, RWY.z - RWY.width / 2, Math.PI);   // hold-short by the runway
  place(makeApron({ width: APRON.w, depth: APRON.d }), APRON.x, APRON.z);
  place(makeTieDown(), TIE.x, TIE.z + 1.2, 0);
  place(makeTieDown(), TIE.x - 16, TIE.z + 1.2, 0);
  place(makeHangar({ sign: 'WESTFIELD FLIGHT SCHOOL' }), APRON.x - APRON.w / 2 - 12, APRON.z, Math.PI / 2);
  const school = place(makeFBO({ sign: 'WESTFIELD FLIGHT SCHOOL', width: 14, depth: 8, height: 3.4 }), DOOR.x + 5, DOOR.z - 5.5, 0);
  school.userData.height = 5;
  const sock = place(makeWindsock(), TAXI_X + 40, RWY.z - 32, 0);
  sock.userData.setWind?.(Math.PI / 2, 0.35);    // light wind down the runway (from -X): takeoff into it
  const beacon = place(makeBeacon(), DOOR.x + 22, DOOR.z - 4, 0);
  beacon.traverse((m) => { m.userData.keepUnbaked = true; });
  sock.traverse((m) => { m.userData.keepUnbaked = true; });
  field.userData.update = (t) => { sock.userData.update?.(t); beacon.userData.update?.(t); };
  scene.add(field);

  // School parking lot + the Place (GPS, map, witnesses, parked cars).
  const lot = { minX: -420, maxX: -366, minZ: -26, maxZ: 8 };
  const lotMesh = new THREE.Mesh(new THREE.PlaneGeometry(lot.maxX - lot.minX, 12), new THREE.MeshLambertMaterial({ color: 0x5c5d5f }));
  lotMesh.rotation.x = -Math.PI / 2; lotMesh.position.set((lot.minX + lot.maxX) / 2, 0.018, -13); lotMesh.receiveShadow = true;
  scene.add(lotMesh);
  const parking = [];
  for (let k = 0; k < 4; k++) parking.push({ x: -372, z: -21 + k * 3.4, rot: -Math.PI / 2 });
  world.places.push({
    id: 'flightschool', name: 'Westfield Flight School', kind: 'school', address: '1 Flight School Rd', lot,
    door: { x: DOOR.x, z: DOOR.z }, parking, open: [7, 19], witnesses: 1,
  });
}

// ---------------- Front desk ----------------
function openDesk() {
  const s = G.state, h = s.hours;
  if (h < 7 || h >= 19) { UI.showDialog('Westfield Flight School', 'CLOSED. Lessons 7 AM – 7 PM. (Hold T in the truck to wait.)'); return; }
  const fs = school();
  const done = (id) => fs.lessons[id] ? ' ✔' : '';
  const cert = s.licenses?.pilot;
  const rows = LESSONS.map((l) => `<div style="margin:6px 0"><b>${l.name}</b> · $${l.price}${done(l.id)}<br><span class="dim">${l.desc}</span></div>`).join('');
  const html = `${cert ? certificateHtml() : '<p>"Welcome in! Lessons are pay-as-you-go. The checkride is the whole flight with an examiner; pass it and you\'re a certificated pilot. Plenty of folks go straight to it."</p>'}${rows}
    <p class="dim">Controls: R/F throttle · W/S pitch · A/D roll (steer on the ground) · Q/E rudder · X/Z flaps · Space brakes · C camera · Backspace ends the flight.</p>`;
  UI.showCard({
    title: 'Westfield Flight School — front desk',
    html,
    options: [
      ...LESSONS.map((l) => ({ label: `${l.name} ($${l.price})`, act: () => buyLesson(l) })),
      { label: 'Not now' },
    ],
  });
}

function buyLesson(def) {
  const s = G.state;
  if (def.test && s.licenses?.pilot) { UI.toast('You already hold a pilot certificate.'); return; }
  if (s.money < def.price) { UI.toast(`You need $${def.price} for that. ("Come back when the repo money comes in!")`, 'bad'); return; }
  s.money -= def.price;
  const fs = school();
  fs.spent = (fs.spent || 0) + def.price;
  saveState(s);
  startLesson(def.id);
}

function school() { return (G.state.flightSchool ||= { lessons: {}, attempts: 0 }); }

// ---------------- Flying a lesson ----------------
function startLesson(id) {
  const def = LESSONS.find((l) => l.id === id);
  lesson = { def, i: 0, t: 0, notes: [], warned: {} };
  plane.crashed = null; plane.fuel = plane.spec.fuelMax;
  kb.pitch = kb.roll = 0;
  if (def.start === 'apron') {
    plane.reset({ x: TIE.x, z: TIE.z, heading: TIE.heading, engine: true, throttle: 0 });
    kb.throttle = 0; kb.flaps = 0;
  } else if (def.start === 'upwind') {
    const p = P(L + 120, 0);
    plane.reset({ x: p.x, z: p.z, heading: RWY_HDG, y: 75, speed: 38, pitch: 4 * DEG, engine: true, throttle: 0.85 });
    kb.throttle = 0.85; kb.flaps = 0;
  } else if (def.start === 'final') {
    const dist = 900, aim = P(-L + 150, 0), f = { x: Math.sin(RWY_HDG), z: Math.cos(RWY_HDG) };
    plane.reset({ x: aim.x - f.x * dist, z: aim.z - f.z * dist, heading: RWY_HDG, y: dist * Math.tan(3 * DEG) + plane.spec.gearHeight, speed: 35, engine: true, throttle: 0.3 });
    kb.throttle = 0.3; kb.flaps = 2; plane.flaps = 2; plane.flapPos = 2;
  }
  plane.drainEvents();
  if (G.mode === 'foot') stowPlayer();
  G.mode = 'plane'; G.ride = ride;
  if (def.test) school().attempts++;
  savedFar = G.camera.far;
  G.camera.far = Math.max(G.camera.far, 2600); G.camera.updateProjectionMatrix();
  const who = def.test ? 'Examiner' : 'Instructor';
  UI.showDialog(who, def.test
    ? '"I\'m just along for the ride. Follow the steps on the panel: taxi out, take off, fly the pattern, and land and stop on the runway. Crash, land off the runway or run off it, and we\'re done for today."'
    : `"${def.desc} Follow the steps on the panel at the bottom. I'll talk you through it."`);
  announce();
}

function announce() {
  const step = lesson.def.steps[lesson.i];
  if (step) UI.toast(stepText(step).split('\n')[0]);
}

const STEP_TEXT = {
  taxi: 'Taxi to the runway: a little power (R), steer with A/D, brake with Space. Stop at the yellow hold-short lines.',
  lineup: 'Line up: roll onto the runway and turn right to point down it. Stop on the centerline.',
  takeoff: 'Take off: full power (hold R). At 55 kt the ROTATE cue lights: pull back gently (S).',
  climb: 'Climb straight ahead to 300 ft. Keep the wings level.',
  upwind: 'Climb straight out to 300 ft past the end of the runway.',
  crosswind: 'Turn right (D) onto crosswind. Fly through the ring at 400 ft.',
  downwind: 'Turn right again onto downwind: fly back alongside the runway at 400 ft, ~80 kt.',
  abeam: 'Abeam the numbers: power back to ~40% (F), first notch of flaps (X). Fly through the ring.',
  base: 'Turn right onto base. Flaps 20 (X), start down to 250 ft.',
  final: 'Turn onto final and line up with the runway. ~65 kt, full flaps, keep the glide-path marker centered.',
  touchdown: 'Over the numbers: power to idle (F), ease back (S) to flare, let it settle on the mains.',
  rollout: 'On the ground: hold Space to brake. Stop on the runway.',
};
function stepText(step) { return STEP_TEXT[step] || ''; }

function stepTarget(step) {
  if (step === 'taxi') return { ...HOLD, name: 'Hold short, RWY 27' };
  if (step === 'lineup' || step === 'takeoff' || step === 'climb') { const p = P(L, 0); return { ...p, name: 'RWY 27' }; }
  if (GATES[step]) return GATES[step];
  if (step === 'final' || step === 'touchdown' || step === 'rollout') { const p = P(-L + 150, 0); return { ...p, alt: 0, name: 'Runway 27 numbers' }; }
  return null;
}

function readInput(dt) {
  const k = (...c) => c.some((x) => keys[x]);
  if (G.dialogOpen) return { throttle: kb.throttle, pitch: 0, roll: 0, rudder: 0, brake: plane.onGround ? 1 : 0, flaps: kb.flaps };
  const up = k('KeyS', 'ArrowDown') ? 1 : 0, down = k('KeyW', 'ArrowUp') ? 1 : 0;
  const rollT = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0);
  const ramp = (v, t, r) => (t === 0 ? v + (0 - v) * Math.min(1, dt * 8) : clamp(v + Math.sign(t - v) * r * dt, -1, 1));
  kb.pitch = ramp(kb.pitch, up - down, 2.2);
  kb.roll = ramp(kb.roll, rollT, 3.5);
  if (k('KeyR')) kb.throttle = Math.min(1, kb.throttle + dt * 0.6);
  if (k('KeyF')) kb.throttle = Math.max(0, kb.throttle - dt * 0.6);
  const rudder = (k('KeyE') ? 1 : 0) - (k('KeyQ') ? 1 : 0) + (plane.onGround ? rollT : 0);
  return { throttle: kb.throttle, pitch: kb.pitch, roll: plane.onGround ? 0 : kb.roll, rudder: clamp(rudder, -1, 1), brake: k('Space') ? 1 : 0, flaps: kb.flaps };
}

function onKey(e) {
  if (G.mode !== 'plane' || G.phoneOpen || G.mapOpen || G.cardOpen || e.repeat) return;
  if (e.code === 'KeyX') kb.flaps = Math.min(3, kb.flaps + 1);
  if (e.code === 'KeyZ') kb.flaps = Math.max(0, kb.flaps - 1);
  if (e.code === 'Backspace' && lesson && !lesson.over) {
    e.preventDefault();
    UI.showCard({ title: 'End the flight?', html: `<p>The ${lesson.def.test ? 'examiner' : 'instructor'} takes the controls and lands. No refund.</p>`,
      options: [{ label: 'Keep flying' }, { label: 'End it', act: () => finish(false, 'You called it off.') }] });
  }
}

function updateFlight(dt) {
  if (!lesson) return;
  if (lesson.over) {   // the instructor has the airplane: hold the picture, then the result card
    plane.drainEvents();
    if (lesson.cardIn > 0 && (lesson.cardIn -= dt) <= 0) showResult(lesson);
    return;
  }
  plane.update(dt, readInput(dt));
  lesson.t += dt;
  const s = plane.state();
  for (const e of plane.drainEvents()) onEvent(e, s);
  if (lesson.over) return;
  // the school buildings are solid
  const p = plane.position;
  for (const b of buildingBoxes) {
    if (p.y < b.h + 2 && p.x > b.minX - 4 && p.x < b.maxX + 4 && p.z > b.minZ - 4 && p.z < b.maxZ + 4) { plane.crash('flew into a building'); break; }
  }
  if (Math.hypot(p.x - RWY.x, p.z - RWY.z) > PRACTICE_RADIUS) return finish(false, 'You flew out of the practice area.');
  checkStep(s);
}

function onEvent(e, s) {
  const steps = lesson.def.steps, step = steps[lesson.i];
  if (e.type === 'crash') { lesson.crashT = lesson.t; return finish(false, `You ${e.cause}.`, true); }
  if (e.type === 'stall' && lesson.t - (lesson.stallT ?? -99) > 5) { lesson.stallT = lesson.t; UI.toast('STALL! Push forward (W) and add power (R).', 'bad'); }
  if (e.type === 'liftoff' && step === 'takeoff') advance('Positive rate. Nice.');
  if (e.type === 'touchdown') {
    const fpm = Math.round(e.vs * FT * 60);
    lesson.landing = { fpm, onRunway: e.onRunway, hard: e.vs > 3.2 };
    if (!steps.includes('touchdown')) return;                     // touch-and-go in a lesson that isn't about landing: fine
    if (!e.onRunway) return finish(false, `You landed on the grass (${fpm} fpm). The runway is the paved part.`);
    if (lesson.def.test && e.vs > 3.2) return finish(false, `Way too hard: ${fpm} fpm. The examiner wants a controlled landing.`);
    lesson.notes.push(`Touchdown: ${fpm} fpm${e.hard ? ' (firm)' : ''}.`);
    if (step === 'touchdown' || step === 'final') { lesson.i = steps.indexOf('rollout'); announce(); }
  }
  if (e.type === 'left-runway' && steps[lesson.i] === 'rollout') return finish(false, 'You ran off the runway.');
  if (e.type === 'stopped' && steps[lesson.i] === 'rollout') {
    if (e.onRunway) return finish(true, 'Stopped on the runway.');
    return finish(false, 'You stopped off the runway.');
  }
}

function advance(note) {
  if (note) UI.toast(note, 'money');
  lesson.i++;
  if (lesson.i >= lesson.def.steps.length) return finish(true);
  announce();
}

function checkStep(s) {
  const step = lesson.def.steps[lesson.i], p = plane.position;
  if (step === 'taxi') {
    if (s.groundSpeed > 13 && !lesson.warned.taxi) { lesson.warned.taxi = true; UI.toast('Easy! Taxi at a walking pace (under 15 kt).', 'bad'); lesson.notes.push('Taxied too fast.'); }
    if (!s.onGround) return;
    if (Math.hypot(p.x - HOLD.x, p.z - HOLD.z) < 9) advance('Holding short. Runway is clear.');
  } else if (step === 'lineup') {
    if (s.onGround && s.onRunway && Math.abs(wrapAngle(s.heading - RWY_HDG)) < 12 * DEG && s.groundSpeed < 12) advance('Lined up. Cleared for takeoff.');
  } else if (step === 'takeoff') {
    if (!s.onGround && s.agl > 4) advance('Positive rate. Nice.');
  } else if (step === 'climb') {
    if (s.agl > 300 / FT) advance();
  } else if (GATES[step]) {
    const g = GATES[step];
    if (Math.hypot(p.x - g.x, p.z - g.z) < 130 && s.agl > 30) advance(`${g.name} ✔`);
  } else if (step === 'final') {
    const ap = approachInfo(plane, flightRw, { landingHeading: RWY_HDG });
    if (lesson.def.id === 'pattern') { if (ap.established && Math.abs(ap.loc) < 2.2 && ap.dist < 1800) advance('Established on final. My airplane: good pattern!'); }
    else if (s.agl < 12 && ap.dist < 400) advance();   // over the numbers: time to flare
  }
}

function finish(pass, why = '', crashed = false) {
  if (lesson.over) return;
  lesson.over = true;
  lesson.result = { pass, why, crashed };
  lesson.cardIn = crashed ? 1.4 : 0.4;   // seconds of game time before the card (let the crash sink in)
}

function showResult(lesson) {
  const { pass, why, crashed } = lesson.result;
  const def = lesson.def, s = G.state, fs = school();
  let title, html;
  const notes = lesson.notes.length ? `<p class="dim">${lesson.notes.join(' ')}</p>` : '';
  if (pass && def.test) {
    s.licenses = { ...(s.licenses || {}), pilot: true, pilotDay: s.day, pilotNo: `PC-${String(4000 + Math.floor(Math.random() * 6000))}` };
    fs.lessons[def.id] = true;
    s.rep += 3;
    title = 'Checkride: PASSED';
    html = `<p>"${why} That's a pass. Congratulations, pilot."</p>${notes}${certificateHtml()}<p>Plane repos are open to you now: lenders will start calling with aircraft files.</p>`;
    UI.toast('🛩 Pilot certificate earned! +3 rep', 'money');
  } else if (pass) {
    fs.lessons[def.id] = true;
    title = `${def.name}: complete`;
    html = `<p>"${why || 'Nicely done.'} I have the airplane, I'll take us in."</p>${notes}<p class="dim">${nextHint(def)}</p>`;
  } else {
    title = def.test ? 'Checkride: not passed' : `${def.name}: ended`;
    html = `<p>${why}</p>${crashed ? '<p>"Everybody out? Good. That one goes in the logbook, and the insurance file."</p>' : ''}${notes}<p class="dim">${def.test ? 'You can retake the checkride at the front desk. Lessons 1–3 practice each part.' : 'Book it again at the front desk any time.'}</p>`;
  }
  saveState(s);
  UI.showCard({ title, html, options: [{ label: 'Back to the truck', act: endFlight }] });
}

function nextHint(def) {
  const i = LESSONS.indexOf(def), next = LESSONS[i + 1];
  return next ? `Next up: ${next.name}.` : '';
}

function endFlight() {
  lesson = null;
  plane.reset({ x: TIE.x, z: TIE.z, heading: TIE.heading, engine: false });
  plane.crashed = null;
  kb.throttle = 0; kb.flaps = 0;
  backToTruck();
  if (savedFar != null) { G.camera.far = savedFar; G.camera.updateProjectionMatrix(); savedFar = null; }
}

function certificateHtml() {
  const l = G.state.licenses || {};
  return `<div style="border:2px solid #c9a227;border-radius:8px;padding:10px 14px;margin:8px 0;background:linear-gradient(135deg,#1d2733,#2a3444);text-align:center">
    <div style="letter-spacing:3px;font-size:11px;color:#c9a227">AIRMAN CERTIFICATE</div>
    <div style="font-size:20px;font-weight:bold;margin:4px 0">PRIVATE PILOT</div>
    <div style="font-size:12px">Airplane · Single-engine land</div>
    <div class="dim" style="font-size:11px;margin-top:6px">No. ${l.pilotNo || '—'} · issued Day ${l.pilotDay ?? '—'} · Westfield Flight School</div>
  </div>`;
}

// ---------------- Gate ring + HUD ----------------
function makeGate() {
  const m = new THREE.Mesh(new THREE.TorusGeometry(26, 1.1, 8, 40), new THREE.MeshBasicMaterial({ color: 0xffd23a, transparent: true, opacity: 0.75, fog: false }));
  m.visible = false;
  return m;
}
function updateGate(t) {
  const step = G.mode === 'plane' && lesson && !lesson.over ? lesson.def.steps[lesson.i] : null;
  const g = step && GATES[step];
  gateMesh.visible = !!g;
  if (!g) return;
  gateMesh.position.set(g.x, g.alt, g.z);
  gateMesh.rotation.y = Math.atan2(g.x - plane.position.x, g.z - plane.position.z);   // face the approaching plane
  gateMesh.material.opacity = 0.55 + Math.sin(t * 4) * 0.2;
}

function makeHud() {
  const el = document.createElement('div');
  el.id = 'planeHud';
  el.style.cssText = 'position:fixed;left:50%;bottom:34px;transform:translateX(-50%);min-width:520px;max-width:760px;padding:10px 14px;background:rgba(12,16,22,0.78);border:1px solid rgba(255,255,255,0.15);border-radius:10px;color:#e8eef5;font:13px "Segoe UI",sans-serif;z-index:20;display:none;pointer-events:none';
  document.body.appendChild(el);
  return el;
}
function updateHud() {
  const on = G.mode === 'plane' && lesson && !G.phoneOpen && !G.mapOpen;
  hud.style.display = on ? 'block' : 'none';
  if (!on) return;
  const s = plane.state(), step = lesson.def.steps[lesson.i];
  const ias = Math.round(s.ias * KT), alt = Math.round(s.agl * FT), vs = Math.round(s.vs * FT * 60);
  const hdg = Math.round(((s.heading / DEG + 720) % 360) / 10) * 10 || 360;   // RWY_HDG (-X) reads 270
  const cells = [
    ['IAS', `${ias} kt`], ['ALT', `${alt} ft`], ['V/S', `${vs > 0 ? '+' : ''}${vs}`], ['HDG', String(hdg).padStart(3, '0')],
    ['THR', `${Math.round(s.throttle * 100)}%`], ['FLAPS', `${s.flaps * 10}°`],
  ].map(([k, v]) => `<div style="text-align:center"><div style="font-size:10px;color:#9fb0c2">${k}</div><div style="font-size:17px;font-weight:600">${v}</div></div>`).join('');
  let extra = '';
  if (s.rotateCue && step === 'takeoff') extra = '<span style="color:#37d67a;font-weight:700">ROTATE — pull back (S)</span>';
  if (step === 'final' || step === 'touchdown') {
    const ap = approachInfo(plane, flightRw, { landingHeading: RWY_HDG });
    if (ap.dist > 0) {
      const gs = ap.gs > 0.7 ? 'HIGH — less power / nose down' : ap.gs < -0.7 ? 'LOW — add power' : 'ON GLIDE PATH';
      const loc = ap.loc > 0.7 ? 'runway is to your RIGHT' : ap.loc < -0.7 ? 'runway is to your LEFT' : 'lined up';
      extra = `<span style="color:${Math.abs(ap.gs) < 0.7 ? '#37d67a' : '#ffcc4d'}">${gs}</span> · ${loc} · ${Math.round(ap.dist)} m to the numbers`;
    }
  }
  if (step && GATES[step]) {
    const g = GATES[step], d = Math.hypot(plane.position.x - g.x, plane.position.z - g.z);
    extra = `Ring: ${g.name} · ${Math.round(d)} m · ${Math.round(g.alt * FT / 50) * 50} ft`;
  }
  if (s.stallWarning) extra = '<span style="color:#ff5a4a;font-weight:700">STALL WARNING — nose down, power up</span>';
  const n = lesson.def.steps.length;
  hud.innerHTML = `<div style="display:flex;justify-content:space-between;color:#c9a227;font-size:11px;letter-spacing:1px;margin-bottom:4px"><span>${lesson.def.name.toUpperCase()}</span><span>STEP ${Math.min(lesson.i + 1, n)} / ${n}</span></div>
    <div style="font-size:14px;margin-bottom:6px">${step ? stepText(step) : ''}</div>
    <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-bottom:4px">${cells}</div>
    <div style="min-height:18px">${extra}</div>
    <div style="font-size:11px;color:#8494a6;margin-top:4px">R/F throttle · W/S pitch · A/D roll / steer · Q/E rudder · X/Z flaps · Space brakes · C camera · Backspace end</div>`;
}
