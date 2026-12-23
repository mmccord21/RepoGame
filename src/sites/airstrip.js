// Airstrip site: Cedar Valley Airfield, a small untowered field east of town at the end of
// Airport Rd (4th Ave continued). Runway 9/27, a taxiway, the apron with tie-downs and a fuel pump,
// a T-hangar row, the maintenance shop (Hangar 1), the FBO shack, windsock and beacon.
//   - populate(seed) parks planes on tie-downs / in hangars and, on a plane job, puts the case plane
//     here (job.plane.homeField = 'airstrip') where job.plane.parked says (tie-down, T-hangar, shop).
//   - Check tail numbers on foot on the ramp. A closed T-hangar gives nothing away: learn the bay from
//     the FBO desk (pretext or a tip), by watching it taxi in, or from the lease records (planerepo).
//   - Pilot-controlled lighting: after dark the beacon and building lights are on, the runway and
//     taxiway edge lights only for 15 minutes after a pilot keys the mic (an arriving plane).
//   - Ambient life: an FBO attendant (7 AM to 7 PM), the occasional pilot at a plane, a mechanic
//     crew in Hangar 1, pattern traffic doing touch-and-goes, and sometimes someone working late
//     in a T-hangar who notices you poking around the planes at night (the shared noise meter).
//   - Taking the plane (prep, pre-flight checklist, takeoff, delivery) is src/sites/planerepo.js
//     (G.planeRepo): it decides whether the case plane is home (the flight tracker's hidden routine)
//     and, once you start working on it, holds the plane itself. CEDAR / caseSpot() are for it.
import * as THREE from 'three';
import { makeRunway, makeTaxiway, makeApron, makeTHangarRow, makeHangar, makeFBO, makeFuelPump,
  makeWindsock, makeTieDown, makeBeacon, setAirfieldLights } from '../airstripmodels.js';
import { loadPlane } from '../planemodel.js';
import { addShadowSource } from '../nightlights.js';
import { PLANE_COLORS, PLANE_TYPES, makeTailNumber, sighting, learn } from '../jobs.js';
import { saveState } from '../state.js';
import * as UI from '../ui.js';
import * as Prep from '../prep.js';
import { G, mulberry32, fmt, absHours, piloting, rng } from '../game.js';

const ID = 'airstrip';
const NAME = 'Cedar Valley Airfield';

// ---- Layout (world coordinates; town edge is x = 259, east boundary B2 = 265) ----
const ROAD = { z: 0, from: 259, to: 404, width: 14 };          // Airport Rd: 4th Ave continued east
const RWY = { x: 710, z: -150, length: 760, width: 18 };        // runway 9/27 along X (x 330..1090)
const APRON = { minX: 380, maxX: 520, minZ: -112, maxZ: -31 };
const FBO_AT = { x: 372, z: -29 };                               // door faces the road (+Z)
const TROW_AT = { x: 455, z: -26 };                              // doors face the apron (-Z)
const SHOP_AT = { x: 531, z: -72 };                              // Hangar 1, doors face the apron (-X)
const FUEL_AT = { x: 394, z: -52 };
const TAXI_X = 440;
const TIE_Z = -80, TIE_X0 = 400, TIE_DX = 14, TIES = 6;
const SOCK_AT = { x: 365, z: -122 };
const BEACON_AT = { x: 345, z: -40 };
const FIELD = { minX: 376, maxX: 546, minZ: -116, maxZ: -18 };    // apron + hangars: where night heat applies

// The field as the plane repo flies it: runway 9/27, paved areas (taxi friction), the hold-short
// point at the end of the taxiway, the self-serve fuel pump.
export const CEDAR = {
  id: ID, name: NAME, RWY, FIELD, FUEL_AT, SHOP_AT,
  paved: [
    { minX: APRON.minX, maxX: APRON.maxX, minZ: APRON.minZ, maxZ: APRON.maxZ },
    { minX: TAXI_X - 5, maxX: TAXI_X + 5, minZ: RWY.z, maxZ: APRON.minZ + 1 },
    { minX: 392, maxX: 416, minZ: -33, maxZ: -7 },
  ],
  hold: { x: TAXI_X, z: RWY.z + RWY.width / 2 + 6 },
};

const SHOP_HOURS = [7, 17], FBO_HOURS = [7, 19];
const PRETEXT_CHANCE = 0.55, TIP = 200, TIP_CHANCE = 0.75;   // getting a hangar number out of the FBO desk
const inHours = (h, [a, b]) => h >= a && h < b;

let field = null;          // static props and runtime handles, built in build()
let planes = null;         // THREE.Group of parked planes (rebuilt by populate)
let popGen = 0;
const spots = [];          // { kind: 'tie'|'bay'|'shop', idx, x, z, yaw, label, door?, plane }
let edgeMats = [];         // runway / taxiway edge-light materials (pilot-controlled)
const edgeHalos = [];      // their glow halos (THREE.Points)
let pclUntil = -1;         // absolute game hours the edge lights stay on until
let lightState = '';
let shopDoor = 0, shopDoorCol = null;
const amb = { p: null, fleet: [], active: false, x: 0, next: 0, loading: false };
// who flies the pattern: one of each type, [type, PLANE_COLORS index]
const PATTERN = [['highWing', 0], ['trainer', 1], ['taildragger', 3], ['lowWing', 2], ['bush', 4], ['biplane', 0]];
let watchToast = 0, spottedAt = -99;

export const airstrip = {
  id: ID,
  name: NAME,

  build,
  // Debug handle (window.G.debug.airstrip): the spots and their planes, the pattern plane, and
  // keyLights() to key the pilot-controlled lighting like a pilot on CTAF.
  init() { if (G.debug) G.debug.airstrip = { spots, amb, keyLights, field: () => field }; },
  load: () => Promise.all(PATTERN.map(([type, c]) => loadPlane(undefined, { type, paint: type === 'highWing' ? null : PLANE_COLORS[c] }))).then((list) => {
    for (const p of list) { p.root.visible = false; p.root.rotation.order = 'YXZ'; p.setSit(false); G.scene.add(p.root); }
    amb.fleet = list; amb.p = list[0];
  }),
  contains: (x, z) => x > G.world.B2 + 20 && Math.abs(z) < G.world.B2 + 20,
  populate,
  obstacles,
  footPrompts,
  waypoint,

  onClock(dt, night) { updateLights(night); },

  update(dt, t) {
    field.windsock.userData.update(t);
    field.beacon.userData.update(t);
    updateShopDoors(dt);
    updateAmbientFlight(dt, t);
    updateNightWatch(dt);
    if (planes) planes.visible = G.focus.x > 120;
  },

  // Neighbors say the owner is "always out at the airport": point the GPS at the field.
  // Asking at the FBO or the hangars gets an airport answer instead of a town one.
  beforeKnock(job) {
    const ourPlane = isOurPlaneJob(job);
    return () => {
      if (!ourPlane) return;
      const fbo = field.places.fbo;
      if (!job.leads.includes(fbo.id) && job.notes.some((n) => n.includes('out at the airport'))) {
        job.leads.push(fbo.id);
        learn(job, fbo.id, 'Nearest airfield: ask the FBO about the plane');
        G.waypointId = fbo.id;
        UI.toast(`New lead: ${NAME}. GPS set: east on 4th Ave (Airport Rd).`);
      }
      const at = G.world.placeAt(G.focus.x, G.focus.z) || nearestPlace();
      if (at && Object.values(field.places).includes(at)) airportTalk(job, at);
    };
  },

  // The file closed: the case plane is just another plane now (pullCase re-populates anyway).
  onJobEnd() { for (const s of spots) if (s.plane) s.plane.isTarget = false; },
};

// ============================================================================================
// Static field
// ============================================================================================
function build() {
  const world = G.world, scene = G.scene;
  const B2 = world.B2;
  const statics = [];
  const place = (obj, x, z, yaw = 0, { collide = true } = {}) => {
    obj.position.set(x, 0, z);
    obj.rotation.y = yaw;
    scene.add(obj);
    obj.updateMatrixWorld(true);
    if (collide) for (const c of obj.userData.colliders || []) world.colliders.push(boxToWorld(obj, c));
    statics.push(obj);
    return obj;
  };

  // ---- Open the town's east boundary where 4th Ave continues as Airport Rd ----
  const gap = ROAD.width / 2 + 2;
  const east = world.colliders.find((c) => c.minX === B2 && c.maxX === B2 + 10 && c.minZ < ROAD.z && c.maxZ > ROAD.z);
  if (east) {
    world.colliders.splice(world.colliders.indexOf(east), 1,
      { ...east, maxZ: ROAD.z - gap }, { ...east, minZ: ROAD.z + gap });
  }
  for (let i = world.treeSpots.length - 1; i >= 0; i--) {
    const t = world.treeSpots[i];
    if (Math.abs(t.z - ROAD.z) < gap + 4 && t.x > world.edge) world.treeSpots.splice(i, 1);
  }
  // The distant hills ring the town; push any that would sit on the field further out.
  scene.children.forEach((o) => {
    if (!o.userData.hill) return;
    const dir = new THREE.Vector2(o.position.x, o.position.z).normalize();
    for (let k = 0; k < 60 && hitsField(o); k++) {
      o.position.x += dir.x * 25; o.position.z += dir.y * 25;
    }
  });

  // ---- Ground east of the town's ground plane (same grass, world-space UVs so it joins up) ----
  const grass = pbrLocal('sparse_grass', 4, { color: 0x95c060 });
  const g = new THREE.Mesh(new THREE.PlaneGeometry(1500 - 583, 336 + 700), grass);
  g.rotation.x = -Math.PI / 2; g.position.set((583 + 1500) / 2, 0, (336 - 700) / 2); g.receiveShadow = true;
  scene.add(g);

  // ---- Airport Rd ----
  const asphalt = pbrLocal('asphalt_02', 8, { color: 0x8c8c8c });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD.to - ROAD.from, ROAD.width), asphalt);
  road.rotation.x = -Math.PI / 2; road.position.set((ROAD.from + ROAD.to) / 2, 0.022, ROAD.z); road.receiveShadow = true;
  scene.add(road);
  const dash = new THREE.MeshLambertMaterial({ color: 0xc9a83a });
  for (let x = ROAD.from + 8; x < ROAD.to - 10; x += 6) {
    const d = new THREE.Mesh(new THREE.BoxGeometry(3, 0.02, 0.25), dash);
    d.position.set(x + 1.5, 0.035, ROAD.z); scene.add(d);
  }
  world.roads.push({ name: 'Airport Rd', axis: 'x', coord: ROAD.z, from: ROAD.from, to: ROAD.to, width: ROAD.width, spur: true });
  // Drive from the road onto the ramp between the FBO lot and the T-hangars.
  const drive = new THREE.Mesh(new THREE.PlaneGeometry(24, 26), pbrLocal('concrete_pavement', 3, { color: 0xbdbdb6 }));
  drive.rotation.x = -Math.PI / 2; drive.position.set(404, 0.024, -20); drive.receiveShadow = true;
  scene.add(drive);
  const lot = new THREE.Mesh(new THREE.PlaneGeometry(40, 18), pbrLocal('asphalt_02', 8, { color: 0x777777 }));
  lot.rotation.x = -Math.PI / 2; lot.position.set(372, 0.026, -16); lot.receiveShadow = true;
  scene.add(lot);
  // Field sign by the road, read by drivers heading east.
  const sign = makeSign(NAME.toUpperCase(), '#24384f', '#f4f1e6');
  sign.position.set(296, 3.2, ROAD.z - 10.5); sign.rotation.y = -Math.PI / 2; scene.add(sign);
  const back = makeSign('RUNWAY 9-27  ·  FUEL  ·  PILOT LOUNGE', '#24384f', '#f4f1e6');
  back.position.set(296.12, 3.2, ROAD.z - 10.5); back.rotation.y = Math.PI / 2; scene.add(back);
  const postMat = new THREE.MeshLambertMaterial({ color: 0x555555 });
  for (const dz of [-4, 4]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.25, 3.4, 0.25), postMat);
    p.position.set(296.06, 1.7, ROAD.z - 10.5 + dz); scene.add(p);
  }
  world.colliders.push({ minX: 295.8, maxX: 296.4, minZ: ROAD.z - 15, maxZ: ROAD.z - 6 });

  // ---- Airfield ----
  const runway = place(makeRunway({ length: RWY.length, width: RWY.width, ends: ['9', '27'] }), RWY.x, RWY.z, Math.PI / 2);
  const taxi = place(makeTaxiway({ length: RWY.z * -1 + APRON.minZ + 2, width: 9 }), TAXI_X, RWY.z, 0);
  place(makeApron({ width: APRON.maxX - APRON.minX, depth: APRON.maxZ - APRON.minZ }), (APRON.minX + APRON.maxX) / 2, (APRON.minZ + APRON.maxZ) / 2);
  const tRow = place(makeTHangarRow({ units: 6 }), TROW_AT.x, TROW_AT.z, Math.PI);
  const shop = place(makeHangar({ sign: 'CEDAR VALLEY AERO', interiorLight: false }), SHOP_AT.x, SHOP_AT.z, -Math.PI / 2);
  const fbo = place(makeFBO({ sign: 'CEDAR VALLEY FBO · FUEL' }), FBO_AT.x, FBO_AT.z, 0);
  place(makeFuelPump(), FUEL_AT.x, FUEL_AT.z, Math.PI / 2);
  const windsock = place(makeWindsock(), SOCK_AT.x, SOCK_AT.z);
  const beacon = place(makeBeacon(), BEACON_AT.x, BEACON_AT.z);
  windsock.userData.setWind(Math.PI / 2 + 0.35, 0.55);   // a westerly-ish breeze: runway 27 in use

  // Animated parts stay out of the static bake.
  const keep = (o) => o.traverse((m) => { if (m.isMesh) m.userData.keepUnbaked = true; });
  keep(windsock); keep(beacon);
  for (const d of [...tRow.userData.doors, ...shop.userData.doors]) keep(d);

  // Closed hangar doors block the truck and you (the shop's door collider follows its doors).
  tRow.userData.doorCols = tRow.userData.bays.map((b) => {
    const c = boxToWorld(tRow, { minX: b.center.x - 6.5, maxX: b.center.x + 6.5, minZ: b.doorZ - 0.15, maxZ: b.doorZ + 0.15 });
    world.colliders.push(c);
    return c;
  });
  shopDoorCol = boxToWorld(shop, { minX: -13, maxX: 13, minZ: 11, maxZ: 11.4 });
  world.colliders.push(shopDoorCol);

  // Tie-downs on the ramp, nose north toward the hangars.
  for (let i = 0; i < TIES; i++) {
    const td = place(makeTieDown(), TIE_X0 + i * TIE_DX, TIE_Z, 0, { collide: false });
    const sp = td.localToWorld(td.userData.spot.clone());
    spots.push({ kind: 'tie', idx: i, x: sp.x, z: sp.z, yaw: 0, label: `tie-down ${i + 1}`, wheels: true });
  }
  // T-hangar bays: planes nose-in (facing north, into the hangar).
  tRow.userData.bays.forEach((b, i) => {
    const c = tRow.localToWorld(b.center.clone());
    const door = tRow.localToWorld(new THREE.Vector3(b.center.x, 0, b.doorZ + 2));
    spots.push({ kind: 'bay', idx: i, x: c.x, z: c.z - 0.5, yaw: 0, label: `Hangar ${b.label}`, bay: b.label, door: { x: door.x, z: door.z } });
  });
  // The shop: room for two planes side by side, nose-in (facing east).
  for (const [i, dz] of [[0, -6.2], [1, 6.2]]) {
    spots.push({ kind: 'shop', idx: i, x: SHOP_AT.x + 1, z: SHOP_AT.z + dz, yaw: Math.PI / 2, label: 'Hangar 1 (Cedar Valley Aero)', door: { x: SHOP_AT.x - 14, z: SHOP_AT.z } });
  }

  // Edge lights are pilot-controlled: collect their materials (one per color, shared by the rows).
  const mats = new Set();
  for (const grp of [runway, taxi]) grp.traverse((o) => { if (o.isInstancedMesh && o.material.userData.onIntensity !== undefined) mats.add(o.material); });
  edgeMats = [...mats];
  // The fixtures are tiny; give each edge light a glow halo so the lit runway reads from a distance.
  const m4 = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const grp of [runway, taxi]) grp.traverse((o) => {
    if (!o.isInstancedMesh || !mats.has(o.material)) return;
    const pts = [];
    for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m4); v.setFromMatrixPosition(m4); pts.push(v.x, 0.45, v.z); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const halo = new THREE.Points(geo, new THREE.PointsMaterial({ color: o.material.color, size: 2.2, map: glowTexture(),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.userData.keepUnbaked = true;
    o.parent.add(halo);
    edgeHalos.push(halo);
  });

  // ---- Places (knock, GPS and the map find them) ----
  const fboDoor = fbo.localToWorld(new THREE.Vector3(-fbo.userData.width / 2 + 2, 0, fbo.userData.depth / 2 + 3.5));
  const places = {
    fbo: {
      id: 'airstrip-fbo', name: 'Cedar Valley FBO', kind: 'fbo', address: '1 Airport Rd',
      lot: { minX: 352, maxX: 392, minZ: -36, maxZ: -8 },
      door: { x: fboDoor.x, z: fboDoor.z },
      parking: [354, 357.5, 361, 383, 386.5, 390].map((x) => ({ x, z: -15, rot: Math.PI })),
      open: FBO_HOURS, witnesses: 2,
      // After hours, now and then somebody is out working on their plane in a T-hangar (two
      // until 9 PM, then one: the crowd halves everyone at night).
      offHoursCrowd: (r) => (r() < 0.4 ? 2 : null),
      witnessSpot: fboWitnessSpot,
    },
    tHangars: {
      id: 'airstrip-thangars', name: 'T-Hangars A1–A6', kind: 'hangar', address: '3 Airport Rd',
      lot: { minX: 416, maxX: 494, minZ: -31, maxZ: -21 },
      door: { x: TROW_AT.x, z: TROW_AT.z - 8 }, parking: [], open: [0, 24], witnesses: 0,
    },
    shop: {
      id: 'airstrip-shop', name: 'Cedar Valley Aero (Hangar 1)', kind: 'hangar', address: '5 Airport Rd',
      lot: { minX: 520, maxX: 542, minZ: -85, maxZ: -59 },
      door: { x: SHOP_AT.x - 15, z: SHOP_AT.z + 9 }, parking: [], open: SHOP_HOURS, witnesses: 2,
      witnessSpot: (i, night, r) => ({ x: SHOP_AT.x - 9 + r() * 3, z: SHOP_AT.z + (i ? 3 : -3) + (r() - 0.5) * 3, y: 0 }),
    },
  };
  world.places.push(...Object.values(places));

  field = { runway, taxi, tRow, shop, fbo, windsock, beacon, places, statics };
  addShadowSource(planeShadows);
}

// Soft shadow under each parked plane: one along the fuselage, one under the wings.
function planeShadows(add) {
  if (!planes?.visible) return;
  for (const s of spots) {
    const p = s.plane?.mesh;
    if (!p || p.root.parent !== planes) continue;
    const { x, z } = p.root.position, rot = p.root.rotation.y;
    add(x, z, rot, 2.2, p.dims.z * 1.05, { strength: 0.5, core: 0.3 });
    add(x, z, rot, p.dims.x * 1.02, 2.6, { strength: 0.4, core: 0.55 });
  }
}

// Does this hill overlap the airfield (runway included)?
function hitsField(hill) {
  const minX = 260, maxX = RWY.x + RWY.length / 2 + 70, minZ = RWY.z - 70, maxZ = 50;
  const b = new THREE.Box3().setFromObject(hill);
  return b.max.x > minX && b.min.x < maxX && b.max.z > minZ && b.min.z < maxZ;
}

function boxToWorld(obj, c) {
  const a = obj.localToWorld(new THREE.Vector3(c.minX, 0, c.minZ)), b = obj.localToWorld(new THREE.Vector3(c.maxX, 0, c.maxZ));
  return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
}

// ============================================================================================
// Planes on the field
// ============================================================================================
const isOurPlaneJob = (job) => job?.kind === 'plane' && (!job.plane?.homeField || job.plane.homeField === ID);

function populate(seed) {
  if (!field) return;
  const gen = ++popGen;
  if (planes) G.scene.remove(planes);
  planes = new THREE.Group();
  planes.name = 'airstripPlanes';
  G.scene.add(planes);
  for (const s of spots) s.plane = null;
  const r = mulberry32((seed ^ 0x2c1b3c6d) >>> 0);
  const job = G.state?.job;

  // The case plane: here unless another site already claimed it, it's off flying its routine
  // (planerepo: the flight tracker's hidden truth), or the plane repo already has it in hand.
  if (isOurPlaneJob(job) && !job.hooked) {
    job.plane.homeField = ID;
    const where = job.plane.parked === 'hangar' ? 'bay' : job.plane.parked === 'shop' ? 'shop' : 'tie';
    const pool = spots.filter((s) => s.kind === where);
    const s = pool[(Math.floor(r() * pool.length) + (job.plane.relocated || 0)) % pool.length];   // a spooked owner parks elsewhere
    const here = !G.planeRepo || (G.planeRepo.isHome(job) && !G.planeRepo.holds(job));
    s.plane = { tail: job.vehicle.tail || job.vehicle.plate, paint: job.vehicle, model: job.vehicle.model, isTarget: true, away: !here };
    // One look-alike on the ramp, so the tail number matters.
    const free = spots.filter((x) => x.kind === 'tie' && !x.plane);
    const twin = free[Math.floor(r() * free.length)];
    if (twin) twin.plane = { tail: otherTail(r, job), paint: job.vehicle, model: job.vehicle.model };
  }
  // Everybody else's planes, the types dealt in turn so the ramp shows a mix.
  const models = Object.keys(PLANE_TYPES);
  for (let i = models.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [models[i], models[j]] = [models[j], models[i]]; }
  let dealt = 0;
  const chance = { tie: 0.8, bay: 0.7, shop: 0.6 };
  for (const s of spots) {
    if (s.plane || r() > chance[s.kind]) continue;
    const model = s.kind === 'bay' ? models[Math.floor(r() * models.length)] : models[dealt++ % models.length];
    s.plane = { tail: otherTail(r, job), paint: PLANE_COLORS[Math.floor(r() * PLANE_COLORS.length)], model };
  }
  // Meshes: everything you can see (ramp, shop) plus the case plane wherever it is.
  for (const s of spots) {
    const pl = s.plane;
    if (!pl || pl.away || (s.kind === 'bay' && !pl.isTarget)) continue;
    // Only the case plane ever moves; the rest are a few draw calls each.
    const paint = { color: pl.paint.color ?? pl.paint.hex, trim: pl.paint.trim };
    loadPlane(undefined, { type: pl.model, paint, tailNumber: pl.tail, still: !pl.isTarget }).then((p) => {
      if (gen !== popGen) return;
      p.setLights(false);
      p.root.rotation.y = s.yaw;
      const back = new THREE.Vector3(0, 0, s.wheels ? -p.mainGearZ : 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw);
      p.root.position.set(s.x + back.x, 0, s.z + back.z);
      pl.mesh = p;
      planes.add(p.root);
    }).catch((e) => console.warn('Airstrip: plane failed to load', e));
  }
}

function otherTail(r, job) {
  let t;
  do t = makeTailNumber(r); while (t === job?.vehicle?.tail);
  return t;
}

// Planes on the ramp and in the open shop are in the truck's way.
function obstacles() {
  const out = [];
  const F = G.focus;
  if (!F || F.x < 300) return out;
  for (const s of spots) {
    const p = s.plane?.mesh;
    if (!p || s.kind === 'bay' || s.plane.away || p.root.parent !== planes) continue;   // the plane repo has it
    const { x, z } = p.root.position, fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    const len = p.dims.z, tip = p.dims.x / 2 - 1.3;       // fuselage, then the wingtips
    for (const k of [-0.31 * len, 0, 0.29 * len]) out.push({ x: x + fx * k, z: z + fz * k, r: 1.0 });
    for (const k of [-tip, tip]) out.push({ x: x + fz * k, z: z - fx * k, r: 1.2 });
  }
  return out;
}

// ---- On foot: tail numbers, peeking into hangars, the case plane ----
function footPrompts() {
  const W = G.walker, job = G.state.job, out = [];
  if (!W || W.x < 300) return out;
  for (const s of spots) {
    // Found (and, behind doors, you know which bay): the plane repo takes it from here.
    if (s.plane?.isTarget && !s.plane.away && job?.confirmed && G.planeRepo && (s.kind !== 'bay' || job.plane.spotKnown)) continue;
    if (s.kind === 'tie' || (s.kind === 'shop' && shopDoor > 0.6)) {
      const p = s.plane;
      if (!p || p.away) continue;
      const d = Math.hypot(W.x - s.x, W.z - s.z);
      if (d > 5.5) continue;
      out.push({ d, text: `[E] Check tail number — ${p.tail}`, action: () => checkTail(s) });
    } else if (s.door) {
      const d = Math.hypot(W.x - s.door.x, W.z - s.door.z);
      if (d > 3.5 || (s.kind === 'shop' && s.idx > 0)) continue;
      out.push({ d, text: `[E] Look through the gap in the door — ${s.label}`, action: () => peek(s) });
    }
  }
  return out;
}

function checkTail(s) {
  const job = G.state.job, p = s.plane;
  if (job?.kind !== 'plane') { UI.toast(`${p.tail} — no plane case open.`); return; }
  if (p.isTarget) return found(s, `tail number ${p.tail} on ${s.label}`);
  UI.toast(p.model === job.vehicle.model && (p.paint.color ?? p.paint.hex) === job.vehicle.color ? `✖ ${p.tail} — same paint, wrong tail number.` : `✖ ${p.tail} — not ours.`, 'bad');
}

function peek(s) {
  const job = G.state.job;
  const inside = (s.kind === 'shop' ? spots.filter((x) => x.kind === 'shop' && x.plane).map((x) => x.plane) : s.plane ? [s.plane] : []).filter((p) => !p.away);
  if (!inside.length) { UI.toast(`${s.label}: empty. An oil drip pan and a lawn chair.`); return; }
  const target = inside.find((p) => p.isTarget);
  // A closed T-hangar shows a sliver of wing and no tail number: you only know it's theirs if you know the bay.
  if (s.kind === 'bay') {
    if (target && job?.kind === 'plane' && job.plane.spotKnown) return found(s, `tail number ${target.tail}, behind the doors of ${s.label}`);
    UI.toast(`${s.label}: a plane in there, nose-in. You can't read a tail number through a two-inch gap.`);
    return;
  }
  if (target && job?.kind === 'plane') {
    const spot = spots.find((x) => x.plane === target);
    return found(spot, `tail number ${target.tail}, nose-in behind the doors of ${s.label}`);
  }
  UI.toast(`${s.label}: ${inside.map((p) => p.tail).join(' and ')} inside.${job?.kind === 'plane' ? ' Not ours.' : ''}`);
}

function found(s, what) {
  const job = G.state.job;
  if (!job.confirmed) {
    job.confirmed = true;
    job.notes.push(`FOUND IT at ${NAME}: ${what} (${fmt()}).`);
    if (s.bay) job.plane.hangar = s.bay;
    job.plane.spotKnown = true;
  }
  sighting(job, G.state.day, G.state.hours, field.places.fbo.id, `Tail number confirmed (${s.label})`);
  saveState(G.state);
  UI.toast(`✔ ${job.vehicle.tail} matches. That's the plane.`, 'money');
}

// The case plane's spot (with .plane.mesh once loaded), for the plane repo. null if it isn't here.
export function caseSpot() { return spots.find((x) => x.plane?.isTarget && !x.plane.away) || null; }
// Where the case plane parks when it's home, here or not (it's the same spot every time for a case).
export function homeSpot() { return spots.find((x) => x.plane?.isTarget) || null; }

function waypoint() {
  const j = G.state.job;
  if (!isOurPlaneJob(j) || j.hooked || !j.plane.spotKnown || G.waypointId !== field.places.fbo.id || G.planeRepo?.holds(j)) return null;
  const s = spots.find((x) => x.plane?.isTarget && !x.plane.away);
  if (!s) return null;
  const at = s.kind === 'tie' ? s : s.door;
  return { x: at.x, z: at.z, name: s.label };
}

// ---- Talking to the FBO attendant / the shop (replaces the generic plane-knock answer) ----
function nearestPlace() {
  const F = G.focus;
  let best = null, bd = 9;
  for (const p of Object.values(field.places)) { const d = Math.hypot(p.door.x - F.x, p.door.z - F.z); if (d < bd) { bd = d; best = p; } }
  return best;
}
function airportTalk(job, place) {
  const h = G.state.hours, v = job.vehicle, s = spots.find((x) => x.plane?.isTarget);
  const what = `${v.colorName.toLowerCase()} ${PLANE_TYPES[v.model]?.label || 'plane'}`;
  if (place === field.places.fbo) {
    if (!inHours(h, FBO_HOURS)) { UI.showDialog('FBO door', 'Locked. A sign in the window: "Back at 7 AM. Self-serve fuel 24 hrs. After-hours: key the mic 7 times on CTAF 122.8 for lights."'); return; }
    if (!s) { UI.showDialog('FBO attendant', `"${v.tail}? Not one of ours. Haven't seen it on the ramp all month."`); return; }
    const away = s.plane.away && G.planeRepo?.awayLine(job);
    if (s.kind === 'bay' && !job.plane.spotKnown) return askForBay(job, s, away);
    if (away) {
      const spot = s.kind === 'tie' ? 'out on the ramp' : `in ${s.label}`;
      UI.showDialog('FBO attendant', `"The ${what}, ${v.tail}? Doesn't live here anymore, just comes through. Goes ${spot} when it does. ${away} You with the bank?"`);
      const note = `FBO attendant: ${v.tail} only comes through ${NAME} now, and was out when you asked (${fmt()}).`;
      if (!job.notes.includes(note)) job.notes.push(note);
      saveState(G.state);
      return;
    }
    const where = s.kind === 'tie' ? `It's tied down on the ramp, ${s.label}.`
      : s.kind === 'bay' ? `It's in ${s.label}, same as last you asked.`
        : 'It\'s over at Cedar Valley Aero for maintenance. Hangar 1, end of the ramp.';
    UI.showDialog('FBO attendant', `"The ${what}, ${v.tail}? Sure. ${where} You with the bank?"`);
    if (s.bay) job.plane.hangar = s.bay;
    job.plane.spotKnown = true;
    const note = `FBO attendant: ${v.tail} is at ${NAME}, ${s.label}.`;
    if (!job.notes.includes(note)) job.notes.push(note);
    G.waypointId = field.places.fbo.id;
    UI.toast(`GPS set: ${s.label}. Walk up and check the tail number.`);
    saveState(G.state);
  } else if (place === field.places.shop) {
    if (!inHours(h, SHOP_HOURS)) { UI.showDialog('Hangar 1', 'Shop\'s closed. Through the office window: a desk, a coffee maker, and a wall of keys on tagged hooks.'); return; }
    UI.showDialog('Mechanic', s?.kind === 'shop'
      ? `"${v.tail}'s in for its annual. And it isn't leaving until somebody pays the bill on it."`
      : `"${v.tail}? Not in my shop. Ask at the FBO, they know every tail number on the field."`);
  } else {
    UI.showDialog('T-hangars', 'Six bays, all padlocked. No names on the doors, just the bay numbers.');
  }
}

// The desk knows every tenant's bay, and isn't supposed to say.
function askForBay(job, s, away) {
  const d = job.debtor, v = job.vehicle;
  const learnt = (how) => {
    job.plane.spotKnown = true;
    job.plane.hangar = s.bay;
    job.notes.push(`FBO desk (${how}): ${v.tail} goes in ${s.label} (${fmt()}).`);
    saveState(G.state);
    UI.showDialog('FBO attendant', `"${s.label}. You didn't get it from me."`);
  };
  UI.closeDialog();
  UI.showCard({
    title: 'FBO desk',
    html: `<p>"${v.tail}? ${away ? `${away} ` : ''}When it's here it goes in one of the hangars. Which one, I don't give out. Who's asking?"</p>`,
    options: [
      { label: `Say you're ${d.first}'s mechanic (${Math.round(PRETEXT_CHANCE * 100)}% chance)`, act: () => {
        if (rng() < PRETEXT_CHANCE) return learnt("as the owner's mechanic");
        job.spooked = (job.spooked || 0) + 1;
        job.notes.push(`The FBO desk didn't buy the mechanic story and said they'd call ${d.first} (${fmt()}).`);
        saveState(G.state);
        UI.showDialog('FBO attendant', `"Funny, ${d.first} never mentioned a new mechanic. Let me just give them a call." You don't wait around.`);
      } },
      { label: `Slide $${TIP} across the counter (${Math.round(TIP_CHANCE * 100)}% chance)`, act: () => {
        if (G.state.money < TIP) return UI.toast(`You don't have $${TIP}.`, 'bad');
        G.state.money -= TIP;
        Prep.addCost(job, 'FBO tip', TIP);
        if (rng() < TIP_CHANCE) return learnt('for a tip');
        saveState(G.state);
        UI.showDialog('FBO attendant', '"Appreciate it." The bill disappears. "Still can\'t help you."');
      } },
      { label: 'Never mind' },
    ],
  });
}

// ============================================================================================
// Lights, doors, ambient traffic, night heat
// ============================================================================================
function updateLights(night) {
  const pcl = night && absHours() < pclUntil;
  const want = night ? (pcl ? 'night+pcl' : 'night') : 'day';
  if (want === lightState) return;
  lightState = want;
  setAirfieldLights(night);
  if (night && !pcl) for (const m of edgeMats) m.emissiveIntensity = 0;
  for (const h of edgeHalos) h.visible = pcl;
}

// Seven clicks on the CTAF: runway and taxiway edge lights for 15 minutes.
function keyLights() { pclUntil = Math.max(pclUntil, absHours() + 0.25); }

function updateShopDoors(dt) {
  const want = inHours(G.state.hours, SHOP_HOURS) ? 1 : 0;
  if (Math.abs(shopDoor - want) < 1e-3) return;
  shopDoor += Math.sign(want - shopDoor) * Math.min(Math.abs(want - shopDoor), dt * 0.25);
  field.shop.userData.setDoors(shopDoor);
  const cols = G.world.colliders, has = cols.includes(shopDoorCol);
  if (shopDoor > 0.6 && has) G.colliderRemove(shopDoorCol);
  else if (shopDoor <= 0.6 && !has) cols.push(shopDoorCol);
}

// Pattern traffic: now and then a plane comes in over the fence for runway 27, touches down and
// goes around again, climbing out west over town. After dark its pilot keys the runway lights on.
function updateAmbientFlight(dt, t) {
  let P = amb.p;
  if (!P) return;
  const now = absHours(), h = G.state.hours, night = h < 6.5 || h >= 19;
  if (!amb.active) {
    if (now < amb.next) return;
    amb.next = now + (night ? 1.5 + Math.random() * 3 : 0.4 + Math.random() * 0.8);
    const F = G.focus;
    if (!F || F.x < 100 || piloting() || (night && h > 1 && h < 5)) return;
    P = amb.p = amb.fleet[Math.floor(Math.random() * amb.fleet.length)];
    amb.active = true;
    amb.x = 2100;
    P.setLights(night);
    P.root.visible = true;
    if (night) {
      keyLights();
      if (Math.hypot(F.x - 450, F.z + 80) < 300) UI.toast('Click-click-click: the runway lights come on. Someone is landing.');
    }
  }
  amb.x -= 31 * dt;
  const TD = 1020, LO = 640, x = amb.x;
  const y = x > TD ? (x - TD) * 0.055 : x > LO ? 0 : (LO - x) * 0.085;
  const pitch = x > TD ? 0.03 : x > LO ? 0.02 : 0.12;
  P.root.position.set(x, y, RWY.z);
  P.root.rotation.set(-pitch, -Math.PI / 2, 0);
  P.setGear(x < LO - 80 ? 0 : 1);                  // retractables pull them up on the climb out
  P.spinProp(t * 140);
  P.update(t);
  if (x < -200) { amb.active = false; P.root.visible = false; }
}

// Poking around the planes after dark with somebody working late in a hangar fills the noise meter.
// Get noticed and the owner hears that someone was looking at the plane.
function updateNightWatch(dt) {
  const h = G.state.hours, F = G.focus;
  const night = h < 6.5 || h >= 19;
  if (!night || !F || F.x < FIELD.minX - 10 || F.x > FIELD.maxX || F.z < FIELD.minZ || F.z > FIELD.maxZ) return;
  const mine = Object.values(field.places);
  let rate = 0;
  for (const p of G.people) {
    if (!mine.includes(p.place)) continue;
    const d = Math.hypot(p.x - F.x, p.z - F.z);
    if (d < 40) rate += (1 - d / 40) * (G.mode === 'foot' ? 32 : 18);
  }
  if (!rate) return;
  const hk = G.hook;
  hk.alert = Math.min(100, hk.alert + rate * dt);
  if (hk.alert > 45 && performance.now() - watchToast > 20000) {
    watchToast = performance.now();
    UI.toast('Somebody in a lit T-hangar has stopped working and is watching you.', 'bad');
  }
  if (hk.alert >= 99 && absHours() - spottedAt > 6) {
    spottedAt = absHours();
    hk.alert = 70;
    const j = G.state.job;
    UI.showDialog('From an open hangar', '"Hey! Help you with something? ...Yeah, didn\'t think so. I\'m writing down your plate."');
    if (isOurPlaneJob(j) && !j.hooked) {
      j.spooked++;
      j.notes.push(`Spotted poking around ${NAME} after dark (${fmt()}). Word will get back to ${j.debtor.first}.`);
      saveState(G.state);
    }
  }
}

function fboWitnessSpot(i, night, r) {
  const open = inHours(G.state.hours, FBO_HOURS);
  if (open) {
    if (i === 0) return null;                                  // the attendant, by the door
    const tied = spots.filter((s) => s.kind === 'tie' && s.plane && !s.plane.isTarget);
    const s = tied.length ? tied[Math.floor(r() * tied.length)] : spots[0];
    return { x: s.x + 3.2, z: s.z + 2.6, y: 0 };               // a pilot doing a walk-around, clear of low wings
  }
  const bays = spots.filter((s) => s.kind === 'bay');
  const s = bays[Math.floor(r() * bays.length)];
  return { x: s.door.x + (r() - 0.5) * 6, z: s.door.z - 1.5, y: 0 };   // working late by a hangar door
}

// ============================================================================================
// Small helpers
// ============================================================================================
const texLoader = new THREE.TextureLoader();
const texCache = {};
function pbrLocal(name, tile, opts = {}) {
  const load = (f, srgb) => {
    const k = `${name}/${f}`;
    if (!texCache[k]) {
      const t = texLoader.load(`/textures/${name}/${f}.jpg`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      texCache[k] = t;
    }
    return texCache[k];
  };
  const m = new THREE.MeshStandardMaterial({ map: load('diff', true), normalMap: load('nor'), roughnessMap: load('rough'), roughness: 1, metalness: 0, ...opts });
  m.userData.worldUV = tile;
  return m;
}

let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.3, 'rgba(255,255,255,0.5)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return (glowTex = new THREE.CanvasTexture(c));
}

function makeSign(text, bg, fg) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 6; ctx.strokeRect(6, 6, 500, 116);
  let size = 60;
  ctx.font = `bold ${size}px Segoe UI, sans-serif`;
  while (ctx.measureText(text).width > 470 && size > 18) { size -= 2; ctx.font = `bold ${size}px Segoe UI, sans-serif`; }
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(8, 2), new THREE.MeshBasicMaterial({ map: tex }));
}
