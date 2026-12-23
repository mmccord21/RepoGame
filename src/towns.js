// The towns: what each one is, how far apart they are, and their street layouts. Pure logic, no DOM
// or three.js, because jobs are offered for towns that aren't built (only the current one is).
// world.js draws the layout of the town you're in.
import { mulberry32 } from './game.js';

export const BLOCK = 70;          // block size (m)
export const RW = 14;             // road width
export const PITCH = BLOCK + RW;  // distance between road centers
export const BOUND = 265;         // edge of a town's land; the lake, airfield and flight school start here
export const GROUND = 283;        // half the size of the town's ground plane (before its margin)
export const HOME_TOWN = 'hollis';

const SETBACK = 9;                // m from the property line to the front wall of a house

const BUSINESSES = {
  "Dusty's Tavern": ['bar', 0x7a3b2e], 'The Rusty Anchor': ['bar', 0x3b4a6b], 'The Pitchfork': ['bar', 0x6e4a2a],
  'The Copper Tap': ['bar', 0x8a5230],
  'Hendrix Auto Body': ['work', 0x8a8f96], 'Grove Auto Body': ['work', 0x8a8f96], 'Tri-County Warehouse': ['work', 0x9a8a6a],
  'Mercy Clinic': ['work', 0xdfe6ea], 'Westfield Clinic': ['work', 0xdfe6ea], 'Valley Feed & Supply': ['work', 0xa0522d],
  'Sunrise Plastics': ['work', 0x6a8caf], 'Miller Grain Co.': ['work', 0xb0a080],
  'Lakeview Apartments': ['apartment', 0xc9b79c], 'Prairie View Apartments': ['apartment', 0xc2b280],
  'Maple Grove Apartments': ['apartment', 0x9fb39a],
  'Starlite Motel': ['motel', 0xe8d36a], 'Harvest Motor Inn': ['motel', 0xd9a441], 'Linden Motor Lodge': ['motel', 0x9ab87a],
  'Iron Works Gym': ['gym', 0x4a4a4a], 'Westfield Fitness': ['gym', 0x46586a],
  "Rosie's Diner": ['diner', 0xd9534f], 'The Grange Diner': ['diner', 0x8f3f2f], 'Brick Oven Diner': ['diner', 0xa8503a],
  'Quick Stop': ['store', 0x2e8b57], 'Hometown Hardware': ['store', 0xc0392b], 'Cedar Valley Co-op': ['store', 0x3f6f3a],
  'Corner Market': ['store', 0x1f6f8a],
};
const KIND_INFO = {
  bar: { open: [16, 2], witnesses: 4, height: 6 },
  work: { open: [7, 18], witnesses: 5, height: 8 },
  apartment: { open: [0, 24], witnesses: 2, height: 14 },
  motel: { open: [0, 24], witnesses: 1, height: 6 },
  gym: { open: [5, 22], witnesses: 3, height: 7 },
  diner: { open: [6, 21], witnesses: 3, height: 5 },
  store: { open: [6, 23], witnesses: 4, height: 6 },
};

const AVENUES = ['2nd Ave', '3rd Ave', '4th Ave', '5th Ave', '6th Ave'];   // 4th Ave runs through the middle

// Blocks are [i, j]: i counts west to east, j south to north. North is +z, east is +x.
export const TOWNS = {
  hollis: {
    id: 'hollis', name: 'Port Hollis', prefix: 'hp', seed: 1337, blocks: 4,
    blurb: "Home. Rick's yard, the car lots and Lakeside Marina.",
    ns: ['Anchor St', 'Maple St', 'Cedar St', 'Birch St', 'Elm St'], ew: AVENUES,
    impound: [0, 0],
    commercial: [[2, 0], [3, 1], [1, 1], [1, 2], [2, 3], [3, 3]],
    businesses: ["Dusty's Tavern", 'The Rusty Anchor', 'Hendrix Auto Body', 'Tri-County Warehouse', 'Mercy Clinic',
      'Lakeview Apartments', 'Starlite Motel', "Rosie's Diner", 'Quick Stop', 'Hometown Hardware', 'Iron Works Gym', 'Sunrise Plastics'],
    fields: [],
    marina: {
      name: 'Lakeside Marina', piers: 3, rows: 6, water: { x: 620, maxZ: 980 }, body: 'lake',
      road: 'Marina Rd', address: '1 Marina Rd', where: 'north end of Cedar St', open: [7, 19],
      keeper: 'Dockmaster', recovery: 'Bayside Recovery', liveaboards: true,
      sign: 'LAKESIDE MARINA', hours: 'OPEN 7-7', wall: 0xc9c0a6, roof: 0x2c4a63,
    },
    landmark: 'watertower',
    grass: 0x95c060, crops: [0x86ad54, 0x9dbb62, 0x7a9c4a],
  },
  cedar: {
    id: 'cedar', name: 'Cedar Valley', prefix: 'cp', seed: 2203, blocks: 4,
    blurb: 'Farm town. The grain silo, the airfield and a little marina on the reservoir.',
    marina: {
      name: 'Heron Point Bait & Boats', piers: 2, rows: 3, water: { x: 300, maxZ: 640 }, body: 'reservoir',
      road: 'Reservoir Rd', address: '1 Reservoir Rd', where: 'out past the north end of Depot St', open: [6, 18],
      keeper: 'Bait shop owner', recovery: 'Spillway Recovery', liveaboards: false,
      sign: 'HERON POINT BAIT', hours: 'OPEN 6-6', wall: 0x9a5a44, roof: 0x3f5a3a, extra: 'LIVE BAIT',
    },
    ns: ['Orchard St', 'Grange St', 'Depot St', 'Mill St', 'Prairie St'], ew: AVENUES,
    commercial: [[1, 1], [2, 1], [1, 2], [2, 2]],
    businesses: ['Valley Feed & Supply', 'The Grange Diner', 'The Pitchfork', 'Cedar Valley Co-op',
      'Harvest Motor Inn', 'Prairie View Apartments', 'Miller Grain Co.', 'Hometown Hardware'],
    fields: [[0, 0], [3, 3], [0, 3]],
    airfield: true,
    landmark: 'silo',
    grass: 0xaab85c, crops: [0xc9b24e, 0x8a6a42, 0x6f9a3c, 0xd8c377],
    walls: [0xeeebe2, 0xe6dcc3, 0x9c4f41, 0xcbb072, 0x8fa68e],
  },
  westfield: {
    id: 'westfield', name: 'Westfield', prefix: 'wp', seed: 3119, blocks: 4,
    blurb: 'Newer houses, a brick main street and the flight school.',
    ns: ['College St', 'Union St', 'Main St', 'Linden St', 'Grove St'], ew: AVENUES,
    commercial: [[1, 0], [2, 1], [1, 2], [2, 3]],
    businesses: ['Westfield Clinic', 'The Copper Tap', 'Maple Grove Apartments', 'Westfield Fitness',
      'Brick Oven Diner', 'Corner Market', 'Linden Motor Lodge', 'Grove Auto Body'],
    fields: [],
    school: true,   // the flight school and its runway, west of the streets
    landmark: 'clocktower',
    grass: 0x86b866, crops: [0x78a85a, 0x8fbc70, 0x6c9a52],
    walls: [0x6f849c, 0xeeebe2, 0xa9b0b5, 0x49607c, 0xb98a68],
  },
};

// Highway driving: minutes of game time and kilometres (gas is per km, like everywhere else).
const TRIPS = { 'cedar|hollis': { min: 40, km: 35 }, 'hollis|westfield': { min: 50, km: 45 }, 'cedar|westfield': { min: 70, km: 60 } };
export const GAS_PER_KM = 1.6;
export function tripBetween(a, b) {
  const t = TRIPS[[a, b].sort().join('|')];
  return t ? { ...t, gas: Math.round(t.km * GAS_PER_KM) } : { min: 0, km: 0, gas: 0 };
}
// What an out-of-town file pays on top: the round trip from Rick's plus something for your time.
export function travelPay(town) {
  if (town === HOME_TOWN) return 0;
  const t = tripBetween(HOME_TOWN, town);
  return Math.round((t.gas * 2 + t.min * 1.2) / 25) * 25;
}

// ---------------- Street layout ----------------
// Everything the town is made of: places (homes, businesses, the yard), colliders, roads, and lists
// of flat pads and boxes for world.js to draw. A fresh object every call: sites edit it in place.
export function layoutTown(id) {
  const town = TOWNS[id] || TOWNS[HOME_TOWN];
  const rng = mulberry32(town.seed);
  const R = (a, b) => a + (b - a) * rng();
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const n = town.blocks;
  const roadC = [];
  for (let i = 0; i <= n; i++) roadC.push(-n / 2 * PITCH + i * PITCH);
  const edge = roadC[n] + RW / 2;            // outer edge of the outer streets
  const places = [], colliders = [], roads = [], houseLots = [], shops = [], wallLamps = [];
  const trees = [], planes = [], boxes = [], lamps = [], fields = [], barns = [];
  let yard = null, spawn = null, pid = 0;
  const collide = (minX, maxX, minZ, maxZ) => colliders.push({ minX, maxX, minZ, maxZ });
  const plane = (mat, x, z, w, d, y) => planes.push({ mat, x, z, w, d, y });
  const box = (mat, w, h, d, x, y, z, cast = false) => boxes.push({ mat, w, h, d, x, y, z, cast });
  const newPlace = (p) => { places.push({ id: `${town.prefix}${pid++}`, ...p }); return places[places.length - 1]; };

  // streets
  for (let i = 0; i <= n; i++) {
    roads.push({ name: town.ns[i], axis: 'z', coord: roadC[i], from: -edge, to: edge, width: RW });
    roads.push({ name: town.ew[i], axis: 'x', coord: roadC[i], from: -edge, to: edge, width: RW });
  }
  // the highway leaves from the middle of the south side
  roads.push({ name: 'Highway 9', axis: 'z', coord: 0, from: -BOUND - 40, to: -edge, width: RW, spur: true });
  // 4th Ave runs on east to meet the airport road (the airfield builds the rest)
  if (town.airfield) roads.push({ name: '4th Ave', axis: 'x', coord: 0, from: edge, to: 259, width: RW, spur: true });

  // sidewalks around each block (visual, drivable)
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x0 = roadC[i] + RW / 2, z0 = roadC[j] + RW / 2, cx = x0 + BLOCK / 2, cz = z0 + BLOCK / 2;
    box('walk', BLOCK, 0.08, 2, cx, 0.04, z0 + 1);
    box('walk', BLOCK, 0.08, 2, cx, 0.04, z0 + BLOCK - 1);
    box('walk', 2, 0.08, BLOCK - 4, x0 + 1, 0.04, cz);
    box('walk', 2, 0.08, BLOCK - 4, x0 + BLOCK - 1, 0.04, cz);
  }

  const key = (i, j) => `${i},${j}`;
  const commercial = new Set(town.commercial.map(([i, j]) => key(i, j)));
  const farm = new Set(town.fields.map(([i, j]) => key(i, j)));
  const impound = town.impound ? key(...town.impound) : null;

  // ---- residential blocks, and the odd block still being farmed
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (key(i, j) === impound || commercial.has(key(i, j))) continue;
    const bx0 = roadC[i] + RW / 2, bz0 = roadC[j] + RW / 2, zmid = bz0 + BLOCK / 2;
    if (farm.has(key(i, j))) {
      fields.push({ x0: bx0 + 4, x1: bx0 + BLOCK - 4, z0: bz0 + 4, z1: bz0 + BLOCK - 4, color: pick(town.crops) });
      const barn = { x: bx0 + 18 + pick([0, 34]), z: bz0 + 18 + pick([0, 34]), w: 12, d: 16 };
      barns.push(barn);
      collide(barn.x - barn.w / 2, barn.x + barn.w / 2, barn.z - barn.d / 2, barn.z + barn.d / 2);
      continue;
    }
    for (const s of [1, -1]) {            // s=+1: front faces the street to the north; s=-1: the one to the south
      const frontZ = s > 0 ? bz0 + BLOCK : bz0;
      const roadIdx = s > 0 ? j + 1 : j;
      for (let k = 0; k < 4; k++) {
        const lx0 = bx0 + k * 17.5;
        const lot = { minX: lx0, maxX: lx0 + 17.5, minZ: Math.min(zmid, frontZ), maxZ: Math.max(zmid, frontZ) };
        const hw = R(9, 11), hd = R(9, 10.5);
        const hx = lx0 + 1.5 + hw / 2, hz = frontZ - s * (SETBACK + hd / 2);
        collide(hx - hw / 2, hx + hw / 2, hz - hd / 2, hz + hd / 2);
        plane('drive', lx0 + 14.5, frontZ - s * 8, 4, 15, 0.05);
        box('walk', 1.4, 0.06, 15, hx, 0.05, frontZ - s * 8);          // front walk
        if (rng() < 0.55) { const back = R(6, 9), tx = lx0 + 2.5, tz = frontZ - s * back / 2; trees.push({ x: tx, z: tz, s: R(0.8, 1.3), small: true }); collide(tx - 0.5, tx + 0.5, tz - 0.5, tz + 0.5); }
        if (rng() < 0.6) { const tx = lx0 + R(3, 14), tz = zmid + s * R(2, 6), ts = R(0.9, 1.5); if (k % 2 === 0) trees.push({ x: tx, z: tz, s: ts }); }
        const num = (i + 1) * 100 + k * 2 + (s > 0 ? 0 : 1);
        const street = town.ew[roadIdx];
        const home = newPlace({
          name: `${num} ${street}`, kind: 'home', address: `${num} ${street}`, lot,
          door: { x: hx, z: frontZ - s * 1 },
          parking: [{ x: lx0 + 14.5, z: frontZ - s * 4, rot: s > 0 ? Math.PI : 0 }, { x: lx0 + 14.5, z: frontZ - s * 10.2, rot: s > 0 ? Math.PI : 0 }],
          open: [0, 24], witnesses: 0,
        });
        houseLots.push({ placeId: home.id, block: key(i, j), k, s, lx0, frontZ, hx, hz, w: hw, d: hd, number: String(num) });
      }
    }
    collide(bx0 + 2, bx0 + BLOCK - 2, zmid - 0.1, zmid + 0.1);   // back fence down the middle of the block
  }

  // ---- business blocks (two businesses each)
  const order = [...town.businesses];
  for (let k = order.length - 1; k > 0; k--) { const m = Math.floor(rng() * (k + 1)); [order[k], order[m]] = [order[m], order[k]]; }
  let bi = 0;
  for (const [i, j] of town.commercial) {
    const bx0 = roadC[i] + RW / 2, bz0 = roadC[j] + RW / 2;
    for (const side of [-1, 1]) {          // -1: west half faces the west street; +1: east half faces the east one
      const name = order[bi++];
      const [kind, color] = BUSINESSES[name], info = KIND_INFO[kind];
      const lot = side < 0 ? { minX: bx0, maxX: bx0 + 35, minZ: bz0, maxZ: bz0 + BLOCK } : { minX: bx0 + 35, maxX: bx0 + BLOCK, minZ: bz0, maxZ: bz0 + BLOCK };
      const frontX = side < 0 ? lot.minX : lot.maxX;
      const inward = -side;                // direction from the street into the lot (x)
      const cz = bz0 + BLOCK / 2;
      plane('lot', frontX + inward * 9.5, cz, 17, BLOCK - 4, 0.04);
      const bw = 15, bd = BLOCK - 14 - (kind === 'bar' || kind === 'diner' ? 18 : 0);
      const bh = info.height * R(0.85, 1.2);
      const bx = frontX + inward * (18.5 + bw / 2);
      collide(bx - bw / 2, bx + bw / 2, cz - bd / 2, cz + bd / 2);
      for (const dz of [-2.4, 2.4]) wallLamps.push({ x: bx - inward * (bw / 2), y: 2.4, z: cz + dz, rot: -inward * Math.PI / 2 });
      collide(frontX + inward * 2.5 - 0.3, frontX + inward * 2.5 + 0.3, cz - 26.3, cz - 25.7);   // roadside sign post
      // parking stalls along the lot, nose toward the building
      const parking = [];
      const sx = frontX + inward * 12;
      for (let z = bz0 + 8; z <= bz0 + BLOCK - 8; z += 3.4) {
        if (Math.abs(z - cz) < 3) continue;   // leave the middle aisle by the door
        parking.push({ x: sx, z, rot: inward > 0 ? Math.PI / 2 : -Math.PI / 2 });
      }
      for (let z = bz0 + 6.3; z <= bz0 + BLOCK - 6; z += 3.4) box('stall', 5.4, 0.02, 0.12, sx, 0.06, z);
      const street = town.ns[side < 0 ? i : i + 1];
      const num = (j + 1) * 100 + 10 + Math.floor(rng() * 40) * 2 + (side < 0 ? 1 : 0);
      const place = newPlace({
        name, kind, address: `${num} ${street}`, lot,
        door: { x: frontX + inward * 1, z: cz },
        parking, open: info.open, witnesses: info.witnesses,
      });
      shops.push({ placeId: place.id, name, kind, color, block: key(i, j), inward, frontX, cz, bx, bw, bd, bh });
    }
  }

  // ---- Big Rick's yard
  if (town.impound) {
    const [i, j] = town.impound;
    const bx0 = roadC[i] + RW / 2, bz0 = roadC[j] + RW / 2, bx1 = bx0 + BLOCK, bz1 = bz0 + BLOCK;
    const cz = (bz0 + bz1) / 2, gate = 16;
    plane('gravel', (bx0 + bx1) / 2, cz, BLOCK - 2, BLOCK - 2, 0.04);
    const fence = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      box('fence', x1 === x0 ? 0.1 : len, 2.4, x1 === x0 ? len : 0.1, (x0 + x1) / 2, 1.2, (z0 + z1) / 2);
      collide(Math.min(x0, x1) - 0.15, Math.max(x0, x1) + 0.15, Math.min(z0, z1) - 0.15, Math.max(z0, z1) + 0.15);
      for (let t = 0; t <= len; t += 4) box('post', 0.15, 2.6, 0.15, x0 + (x1 - x0) * t / len, 1.3, z0 + (z1 - z0) * t / len, true);
    };
    fence(bx0 + 1, bz0 + 1, bx1 - 1, bz0 + 1);
    fence(bx0 + 1, bz1 - 1, bx1 - 1, bz1 - 1);
    fence(bx0 + 1, bz0 + 1, bx0 + 1, bz1 - 1);
    fence(bx1 - 1, bz0 + 1, bx1 - 1, cz - gate / 2);
    fence(bx1 - 1, cz + gate / 2, bx1 - 1, bz1 - 1);
    const ox = bx0 + 12, oz = bz0 + 14;
    box('office', 14, 4.5, 10, ox, 2.25, oz, true);
    box('officeRoof', 14.6, 0.5, 10.6, ox, 4.7, oz, true);
    collide(ox - 7, ox + 7, oz - 5, oz + 5);
    yard = { x0: bx0, x1: bx1, z0: bz0, z1: bz1, gate, office: { x: ox, z: oz, w: 14, h: 4.5, d: 10 } };
    box('post', 0.3, 3.6, 0.3, bx1 - 0.2, 1.8, cz - gate / 2 - 9, true);
    box('post', 0.3, 3.6, 0.3, bx1 - 0.2, 1.8, cz - gate / 2 - 3, true);
    // two neat rows south and north of the gate aisle, one along the west fence
    const parking = [];
    for (let c = 0; c < 5; c++) parking.push({ x: bx0 + 26 + c * 6.5, z: bz0 + 6, rot: 0 });
    for (let c = 0; c < 5; c++) parking.push({ x: bx0 + 26 + c * 6.5, z: bz1 - 6, rot: Math.PI });
    for (let r = 0; r < 4; r++) parking.push({ x: bx0 + 6, z: bz0 + 26 + r * 9, rot: Math.PI / 2 });
    newPlace({
      name: "Big Rick's Towing & Impound", kind: 'impound', address: `100 ${town.ns[1]}`,
      lot: { minX: bx0, maxX: bx1, minZ: bz0, maxZ: bz1 },
      door: { x: bx1 - 4, z: cz }, parking, open: [0, 24], witnesses: 0,
    });
    spawn = { x: roadC[1] + 3.5, z: cz + 14, rot: 0 };
  }

  // ---- outskirts: open country between the last street and the edge of town
  const landmark = town.landmark ? { kind: town.landmark, x: 38, z: -212 } : null;
  if (landmark) collide(landmark.x - 7, landmark.x + 7, landmark.z - 7, landmark.z + 7);
  const near = edge + 15, far = BOUND - 12;
  const patch = (x0, x1, z0, z1) => fields.push({ x0, x1, z0, z1, color: pick(town.crops) });
  for (const [a, b] of [[-far, -100], [-96, -16], [58, 130], [134, far]]) patch(a, b, -far, -near);   // south (landmark between)
  for (const [a, b] of [[-far, -100], [-96, -18], [18, 96], [100, far]]) patch(a, b, near, far);      // north
  for (const [a, b] of [[-edge, -96], [-92, -18], [18, 92], [96, edge]]) {                             // east and west
    patch(-far, -near, a, b);
    patch(near, far, a, b);
  }

  // ---- streetlights at intersection corners and mid-block on the north-south streets
  for (const x of roadC) for (const z of roadC) lamps.push({ x: x + RW / 2 + 0.8, z: z + RW / 2 + 0.8, dir: Math.atan2(-1, -1) });
  for (const c of roadC) for (let j = 0; j < n; j++) lamps.push({ x: c + RW / 2 + 0.8, z: roadC[j] + PITCH / 2, dir: -Math.PI / 2 });
  for (const l of lamps) collide(l.x - 0.2, l.x + 0.2, l.z - 0.2, l.z + 0.2);

  // ---- outer boundary. Gaps: the highway (south) and, where there's a marina, its road (north).
  const B2 = BOUND;
  if (town.marina) { collide(-B2 - 10, -9, B2, B2 + 10); collide(9, B2 + 10, B2, B2 + 10); }
  else collide(-B2 - 10, B2 + 10, B2, B2 + 10);
  collide(-B2 - 10, -9, -B2 - 10, -B2); collide(9, B2 + 10, -B2 - 10, -B2);
  collide(B2, B2 + 10, -B2 - 10, B2 + 10);                 // the airfield opens this one
  collide(-B2 - 10, -B2, -B2 - 10, B2 + 10);               // the flight school opens this one
  collide(-10, -8, -B2 - 40, -B2); collide(8, 10, -B2 - 40, -B2); collide(-10, 10, -B2 - 45, -B2 - 36);   // highway on-ramp
  for (let t = -B2; t <= B2; t += 9) {
    for (const [x, z] of [[t, B2 + 3], [t, -B2 - 3], [B2 + 3, t], [-B2 - 3, t]]) {
      if (z < -B2 && Math.abs(x) < 14) continue;
      trees.push({ x: x + R(-2, 2), z: z + R(-2, 2), s: R(1.2, 1.9), far: true });
    }
  }
  // a few shade trees out in the country
  for (let k = 0; k < 28; k++) {
    const side = k % 4, along = R(-far, far), out = R(near, far);
    const x = side < 2 ? along : (side === 2 ? -out : out), z = side < 2 ? (side === 0 ? -out : out) : along;
    if (Math.abs(x) < 18 || Math.abs(z) < 18 || (landmark && Math.hypot(x - landmark.x, z - landmark.z) < 18)) continue;
    trees.push({ x, z, s: R(1.0, 1.7) });
    collide(x - 0.5, x + 0.5, z - 0.5, z + 0.5);
  }

  // towns without a yard: you come in off the highway
  const arrive = { x: -3.5, z: -232, rot: 0 };
  spawn ||= { ...arrive };

  return {
    id: town.id, town, roadC, edge, B2, half: GROUND, places, colliders, roads, houseLots, shops, yard, wallLamps,
    trees, planes, boxes, lamps, fields, barns, landmark, spawn, arrive,
    // drive this far down the highway to leave town
    exit: { x: 3.5, z: -250 },
    nsNames: town.ns, ewNames: town.ew,
  };
}

// ---------------- Towns you're not in ----------------
// The places a site builds (marina, airfield, flight school), for jobs and the case file.
export function sitePlaces(id) {
  const t = TOWNS[id], out = [];
  const place = (pid, name, kind, address, open) => out.push({ id: pid, name, kind, address, open, parking: [{}], witnesses: 0 });
  if (t.marina) place('marina', t.marina.name, 'marina', t.marina.address, t.marina.open);
  if (t.airfield) {
    place('airstrip-fbo', 'Cedar Valley FBO', 'fbo', '1 Airport Rd', [7, 19]);
    place('airstrip-thangars', 'T-Hangars A1–A6', 'hangar', '3 Airport Rd', [0, 24]);
    place('airstrip-shop', 'Cedar Valley Aero (Hangar 1)', 'hangar', '5 Airport Rd', [7, 17]);
  }
  if (t.school) place('flightschool', 'Westfield Flight School', 'school', '1 Flight School Rd', [7, 19]);
  return out;
}

// Slip numbers, in the order lake.js builds them.
export function slipList(id) {
  const out = [], marina = TOWNS[id].marina;
  for (let p = 0; p < (marina?.piers || 0); p++) {
    for (let k = 0; k < marina.rows; k++) for (const side of [-1, 1]) out.push({ id: `${'ABC'[p]}-${k * 2 + (side < 0 ? 1 : 2)}`, idx: out.length });
  }
  return out;
}

// Enough of a town to write a job for it without building it: what jobs.js and calls.js read.
const views = new Map();
export function townView(id) {
  if (!views.has(id)) {
    const L = layoutTown(id);
    views.set(id, {
      town: id, places: [...L.places, ...sitePlaces(id)], lake: L.town.marina ? { slips: slipList(id) } : null,
      nsNames: L.nsNames, ewNames: L.ewNames,
    });
  }
  return views.get(id);
}

// Which town a place id belongs to (site places like 'marina' need the job's town as a hint).
export function townOfPlace(id, hint = HOME_TOWN) {
  const t = Object.values(TOWNS).find((x) => new RegExp(`^${x.prefix}\\d+$`).test(id));
  if (t) return t.id;
  if (id?.startsWith('airstrip')) return 'cedar';
  if (id === 'flightschool') return 'westfield';
  return hint;
}

// What knocking and clues need for a file whose places are in another town than the one built.
export function jobWorld(job, world) {
  if (!world.forTown || !job.town) return world;
  const actual = world.forTown(job.town);
  if (!job.listedTown && actual === world) return world;
  const others = [job.listedTown && world.forTown(job.listedTown), actual !== world && world].filter(Boolean);
  return { places: [...actual.places, ...others.flatMap((w) => w.places)], lake: actual.lake };
}

// A place by id wherever it is, with `label` naming its town when that isn't the one you're in.
export function findPlace(world, id, hint) {
  const town = townOfPlace(id, hint || world.town);
  const w = town === world.town || !world.forTown ? world : world.forTown(town);
  const p = w.places.find((x) => x.id === id);
  return p ? { ...p, town, label: town === world.town ? p.name : `${p.name} (${TOWNS[town].name})` } : null;
}

// Where you think the car is: the address on file until a lead turns up somewhere else.
export function knownTown(job) {
  if (!job.listedTown) return job.town;
  return job.leads.some((id) => townOfPlace(id, job.listedTown) === job.town) ? job.town : job.listedTown;
}

// ---------------- Which town a new file is in ----------------
export function pickTown(kind, rng, state) {
  if (kind === 'plane') return 'cedar';                              // the parked planes are at its field
  if (kind === 'boat') return rng() < 0.65 ? HOME_TOWN : 'cedar';    // the two towns with water
  const r = rng();
  if (!state.upgrades?.ownTruck) return (state.jobsDone || 0) >= 3 && r < 0.2 ? (r < 0.1 ? 'cedar' : 'westfield') : HOME_TOWN;
  return r < 0.5 ? HOME_TOWN : r < 0.75 ? 'cedar' : 'westfield';
}
