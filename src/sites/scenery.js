// Not a place you work: it draws the town. world.js lays out lots, colliders and places; this builds
// the houses and yards, the storefronts and parking lots, Big Rick's yard and the street furniture
// (src/scenery/), and runs the birds.
import { G, mulberry32 } from '../game.js';
import { TOWNS, HOME_TOWN, tripBetween } from '../towns.js';
import { makeMaterials, Builder } from '../scenery/kit.js';
import { usingLightMap } from '../nightlights.js';
import { SignAtlas, label } from '../scenery/signs.js';
import { buildHouse, STYLES, WALLS, ROOFS } from '../scenery/houses.js';
import { buildYard } from '../scenery/yard.js';
import { buildShop, FRONT } from '../scenery/shops.js';
import { buildImpound } from '../scenery/impound.js';
import { makeBirds } from '../scenery/birds.js';
import * as Street from '../scenery/street.js';

const RW = 14, BLOCK = 70, PITCH = 84;
let mats = null, lods = [], birds = null;

const shuffled = (arr, rnd) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

const collide = (minX, maxX, minZ, maxZ) => G.world.colliders.push({ minX, maxX, minZ, maxZ });
const post = (x, z, r = 0.15) => collide(x - r, x + r, z - r, z + r);

// A footprint [x0, x1, z0, z1] in a lot's frame → a world collider.
function addCollider(hx, oz, s, [x0, x1, z0, z1]) {
  const xs = [hx + s * x0, hx + s * x1], zs = [oz + s * z0, oz + s * z1];
  collide(Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs));
}

// The north-west corner of block (i, j) and where its geometry is grouped for culling.
const corner = (i, j) => ({ x0: G.world.roadC[i] + RW / 2, z0: G.world.roadC[j] + RW / 2 });
function useBlock(b, i, j) {
  const { x0, z0 } = corner(i, j);
  b.chunk(`${i},${j}`, x0 + BLOCK / 2, z0 + BLOCK / 2);
  return { x0, z0, x1: x0 + BLOCK, z1: z0 + BLOCK };
}
const blockAt = (v) => Math.max(0, Math.min(G.world.roadC.length - 2, Math.floor((v - G.world.roadC[0]) / PITCH)));

// ---------------- Houses and yards ----------------
function houses(b, atlas) {
  const world = G.world, rows = new Map();   // each side of a block gets its own mix, so neighbours differ
  const fenced = new Set();
  for (const lot of world.houseLots) {
    const { hx, hz, w, d, s, lx0, frontZ, number, block, k } = lot;
    const [i, j] = block.split(',').map(Number), blockNo = i * 6 + j;
    const { x0, z0 } = useBlock(b, i, j);
    if (!fenced.has(block)) {   // the back fence down the middle of the block (world.js has its collider)
      fenced.add(block);
      b.frame();
      b.box('wood', x0 + BLOCK / 2, 0.75, z0 + BLOCK / 2, BLOCK - 4, 1.5, 0.12, 0x9a7a58);
    }
    const side = `${block},${s}`;
    if (!rows.has(side)) {
      const r = mulberry32(900 + blockNo * 10 + (s > 0 ? 1 : 2));
      rows.set(side, { styles: shuffled(STYLES, r), walls: shuffled(world.def.walls || WALLS, r) });
    }
    const row = rows.get(side), rnd = mulberry32(5000 + blockNo * 100 + k * 2 + (s > 0 ? 0 : 1));
    const style = row.styles[k], wall = row.walls[k], roof = ROOFS[Math.floor(rnd() * ROOFS.length)];
    const local = (x) => s * (x - hx);
    const gx = local(lx0 + 14.5);
    const [xa, xb] = [local(lx0), local(lx0 + 17.5)].sort((p, q) => p - q);
    const rot = s > 0 ? 0 : Math.PI, face = hz + s * d / 2;
    const plate = atlas.number(number);

    b.frame(hx, face, rot);
    const house = buildHouse(b, rnd, { style, w, d, wall, roof, garageX: rnd() < 0.65 ? gx : null });
    label(b, atlas, plate, -0.98, 1.95, 0.07, 0, 0.5, 0.26);        // opposite the porch light
    for (const f of house.feet.slice(1)) addCollider(hx, face, s, f);      // the body's collider is world.js's

    b.frame(hx, frontZ, rot);
    const yard = buildYard(b, rnd, {
      xa, xb, gx, plate: (x, y, z, r, pw, ph) => label(b, atlas, plate, x, y, z, r, pw, ph),
      house: { w, d, setback: s * (frontZ - face), porchDepth: house.porchDepth },
    });
    for (const f of yard) addCollider(hx, frontZ, s, f);
    b.frame();

    // whoever's home stands on the porch
    const place = world.places.find((p) => p.id === lot.placeId);
    if (place && house.porchDepth) {
      place.witnessSpot = (n, night, r) => ({ x: hx + s * (r() < 0.5 ? -1 : 1) * (1.9 + r() * 0.9), z: face + s * 1.1, y: 0.44 });
    }
  }
}

// ---------------- Businesses and the impound ----------------
function businesses(b, atlas) {
  const world = G.world;
  world.shops.forEach((shop, n) => {
    const [i, j] = shop.block.split(',').map(Number);
    useBlock(b, i, j);
    const ox = shop.frontX + shop.inward * FRONT;
    buildShop(b, atlas, shop, mulberry32(7000 + n), ([x0, x1, z0, z1]) => {
      const xs = [ox - shop.inward * z0, ox - shop.inward * z1], zs = [shop.cz + shop.inward * x0, shop.cz + shop.inward * x1];
      collide(Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs));
    });
  });
  if (world.yard) {
    useBlock(b, 0, 0);
    buildImpound(b, atlas, world.yard, mulberry32(8000), (f) => collide(...f));
  }
}

// The highway: the town's welcome sign for drivers coming in, and where the road goes on the way out.
function highwaySigns(b, atlas) {
  const world = G.world, here = world.def;
  b.chunk('highway', 0, -215);
  b.frame();
  const board = (key, x, z, rot, w, h) => {
    for (const dx of [-w / 2 + 0.5, w / 2 - 0.5]) {
      b.box('paint', x + dx, 1.7, z, 0.24, 3.4, 0.24, 0x55585e);
      post(x + dx, z, 0.2);
    }
    b.box('paint', x, 3.4 + h / 2, z, w + 0.2, h + 0.2, 0.18, 0x2f3338, { bottom: true });
    label(b, atlas, key, x, 3.4 + h / 2, z + Math.cos(rot) * 0.1, rot, w, h, 0.5);
  };
  const welcome = atlas.board(`Welcome to ${here.name}`, { bg: '#24503a', fg: '#f4f1e6', serif: true, sub: here.id === HOME_TOWN ? 'BOATS  ·  BAIT  ·  BIG RICK\'S TOWING' : here.blurb.split('.')[0].toUpperCase() });
  board(welcome, -14, -204, Math.PI, 9.6, 2.4);
  const others = Object.values(TOWNS).filter((t) => t.id !== here.id);
  const exit = atlas.board('HIGHWAY 9', { bg: '#1f6b45', fg: '#ffffff', sub: others.map((t) => `${t.name.toUpperCase()} ${tripBetween(here.id, t.id).min} MIN`).join('  ·  ') });
  board(exit, 14, -196, 0, 9.6, 2.4);
}

// ---------------- Streets ----------------
// Returns the power-line object.
function streets(b, atlas) {
  const world = G.world, road = world.roadC, last = road.length - 1;
  const rnd = mulberry32(61);
  const commercial = new Set(world.shops.map((s) => s.block));

  // curbs, dropped wherever cars drive in
  for (let i = 0; i < last; i++) for (let j = 0; j < last; j++) {
    const { x0, z0, z1 } = useBlock(b, i, j);
    const cuts = { north: [], south: [], east: [], west: [] };
    const cz = z0 + BLOCK / 2;
    if (world.yard && i === 0 && j === 0) cuts.east.push([cz - 8.5, cz + 8.5]);
    else if (commercial.has(`${i},${j}`)) {
      for (const side of ['east', 'west']) cuts[side].push([z0 + 9, z0 + 16], [cz - 3.5, cz + 3.5], [z1 - 16, z1 - 9]);
    } else {
      for (const l of world.houseLots) if (l.block === `${i},${j}`) cuts[l.s > 0 ? 'north' : 'south'].push([l.lx0 + 12.2, l.lx0 + 16.8]);
    }
    Street.curbs(b, x0, z0, BLOCK, cuts);
  }

  // crossings, stop signs and street names at every intersection
  for (let i = 0; i <= last; i++) for (let j = 0; j <= last; j++) {
    const x = road[i], z = road[j];
    useBlock(b, blockAt(x), blockAt(z));
    b.frame();
    Street.crossings(b, x, z, RW, { xp: i < last, xn: i > 0, zp: j < last, zn: j > 0 });
    if (j > 0) { Street.stopSign(b, atlas, x - 7.8, z - 10.6, Math.PI); post(x - 7.8, z - 10.6); }
    if (j < last) { Street.stopSign(b, atlas, x + 7.8, z + 10.6, 0); post(x + 7.8, z + 10.6); }
    Street.streetNames(b, atlas, x + 8.2, z - 8.2, world.ewNames[j], world.nsNames[i]);
    post(x + 8.2, z - 8.2);
  }

  // manholes and patches along each stretch of road
  for (let r = 0; r <= last; r++) for (let k = 0; k < last; k++) {
    Street.roadWear(b, rnd, 'x', road[k] + RW / 2, road[k + 1] - RW / 2, road[r], RW);
    Street.roadWear(b, rnd, 'z', road[k] + RW / 2, road[k + 1] - RW / 2, road[r], RW);
  }

  // hydrants, on the north-south sidewalks (no driveways there)
  for (let i = 0; i < last; i++) for (let j = 0; j < last; j++) {
    if (world.yard && i === 0 && j === 0) continue;
    const { x0, z0 } = useBlock(b, i, j);
    const x = (i + j) % 2 ? x0 + 0.8 : x0 + BLOCK - 0.8, z = z0 + 24;
    Street.hydrant(b, x, z);
    post(x, z, 0.2);
  }

  // sidewalk furniture: busy round the businesses, the odd mailbox elsewhere
  let n = 0;
  for (let i = 0; i < last; i++) for (let j = 0; j < last; j++) {
    const { x0, z0, z1 } = useBlock(b, i, j);
    if (commercial.has(`${i},${j}`)) {
      const south = z0 + 1.05, north = z1 - 1.15;
      if (n % 2 === 0) { Street.busShelter(b, atlas, x0 + 20, south, Math.PI); collide(x0 + 18.1, x0 + 21.9, south - 0.65, south + 0.7); }
      else { Street.newsBoxes(b, x0 + 20, south, Math.PI); collide(x0 + 19.2, x0 + 20.8, south - 0.25, south + 0.25); }
      Street.bench(b, x0 + 48, south, Math.PI); collide(x0 + 47.1, x0 + 48.9, south - 0.35, south + 0.35);
      Street.trashCan(b, x0 + 50, south); post(x0 + 50, south, 0.36);
      Street.mailDrop(b, x0 + 12, north, 0); collide(x0 + 11.65, x0 + 12.35, north - 0.3, north + 0.3);
      Street.bench(b, x0 + 56, north, 0); collide(x0 + 55.1, x0 + 56.9, north - 0.35, north + 0.35);
      n++;
    } else if ((i + 2 * j) % 5 === 1) {
      Street.mailDrop(b, x0 + 10.4, z0 + 1.05, Math.PI);
      collide(x0 + 10.05, x0 + 10.75, z0 + 0.75, z0 + 1.35);
    }
  }

  // power lines down the south side of each avenue, with a drop to each house that faces it
  const runs = [], drops = [];
  for (let j = 1; j <= last; j++) {
    const z = road[j] - RW / 2 - 0.5, poles = [];
    for (let i = 0; i < last; i++) for (const dx of [0.8, 35, 69.2]) {
      const x = road[i] + RW / 2 + dx;
      useBlock(b, i, j - 1);
      Street.pole(b, x, z, poles.length % 3 === 1);
      post(x, z);
      poles.push({ x, z });
    }
    for (const l of world.houseLots) {
      if (Math.abs(l.frontZ - (road[j] - RW / 2)) < 1) drops.push({ run: runs.length, x: l.hx + 2.6, y: 3.2, z: l.hz + l.s * l.d / 2 });
    }
    runs.push(poles);
  }
  return Street.wires(runs, drops);
}

function build() {
  const atlas = new SignAtlas(2048);
  mats = makeMaterials(atlas.texture);
  const b = new Builder();
  houses(b, atlas);
  businesses(b, atlas);
  const wires = streets(b, atlas);
  highwaySigns(b, atlas);
  const built = b.build(mats);
  built.group.name = 'scenery';
  built.group.add(wires);
  lods = built.lods;
  birds = makeBirds();
  built.group.add(birds.mesh);
  G.scene.add(built.group);
}

function followNight() {
  const night = G.world.night;
  mats.uniforms.uNight.value = night;
  mats.pool.opacity = night * 0.3;
  mats.pool.visible = night > 0.05 && !usingLightMap();   // painted pools only where lamps light nothing
  return night;
}

export const scenery = {
  id: 'scenery',
  name: 'Town scenery',
  build,

  init() { followNight(); },

  // How far off the small stuff (railings, pickets, shrubs...) is still drawn.
  applyQuality(q) { for (const lod of lods) lod.levels[1].distance = q.sceneryDist ?? 130; },

  update(dt, t) {
    const night = followNight();
    mats.uniforms.uTime.value = t;
    birds.update(dt, t, G.focus, night);
  },
};
