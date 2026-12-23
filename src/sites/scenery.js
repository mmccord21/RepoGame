// Not a place you work: it dresses the town. Builds the detailed houses, yards and street furniture
// on the blocks world.js lists in houseLots, and runs the ambient sound.
import * as THREE from 'three';
import { G, mulberry32 } from '../game.js';
import { makeMaterials, Builder } from '../scenery/kit.js';
import { buildHouse, STYLES, WALLS, ROOFS } from '../scenery/houses.js';
import { buildYard } from '../scenery/yard.js';
import * as Street from '../scenery/street.js';
import * as Sound from '../sound.js';

let uniforms = null;

const shuffled = (arr, rnd) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// A footprint [x0, x1, z0, z1] in a lot's frame → a world collider.
function addCollider(hx, oz, s, [x0, x1, z0, z1]) {
  const xs = [hx + s * x0, hx + s * x1], zs = [oz + s * z0, oz + s * z1];
  G.world.colliders.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) });
}

function build() {
  const world = G.world, lots = world.houseLots || [];
  if (!lots.length) return;
  const made = makeMaterials();
  uniforms = made.uniforms;
  const atlas = Street.makeSignAtlas([
    ...[...new Set(lots.map((l) => l.number))].map((text) => ({ text, kind: 'num' })),
    ...['2nd Ave', 'Maple St', 'Pine St', 'Cedar St'].map((text) => ({ text, kind: 'street' })),
    { text: 'STOP', kind: 'stop' },
  ]);
  const group = new THREE.Group();
  group.name = 'scenery';
  const extra = { sign: { material: atlas.material, cast: false } };
  const blocks = new Map();
  for (const lot of lots) {
    if (!blocks.has(lot.block)) blocks.set(lot.block, []);
    blocks.get(lot.block).push(lot);
  }

  // ---- houses and yards, one set of meshes per block ----
  let blockNo = 0;
  for (const list of blocks.values()) {
    const b = new Builder(made.mats);
    const rows = new Map();   // each side of the block gets its own mix, so neighbours differ
    for (const lot of list) {
      const { hx, hz, w, d, s, lx0, frontZ, number } = lot;
      if (!rows.has(s)) {
        const r = mulberry32(900 + blockNo * 10 + (s > 0 ? 1 : 2));
        rows.set(s, { r, styles: shuffled(STYLES, r), walls: shuffled(WALLS, r) });
      }
      const row = rows.get(s), k = lot.k, rnd = mulberry32(5000 + blockNo * 100 + k * 2 + (s > 0 ? 0 : 1));
      const style = row.styles[k], wall = row.walls[k], roof = ROOFS[Math.floor(rnd() * ROOFS.length)];
      const local = (x) => s * (x - hx);
      const gx = local(lx0 + 14.5);
      const [xa, xb] = [local(lx0), local(lx0 + 17.5)].sort((p, q) => p - q);
      const rot = s > 0 ? 0 : Math.PI, face = hz + s * d / 2;

      b.frame(hx, face, rot);
      const house = buildHouse(b, rnd, { style, w, d, wall, roof, garageX: rnd() < 0.65 ? gx : null });
      Street.label(b, atlas, number, -0.98, 1.95, 0.07, 0, 0.5, 0.26);        // opposite the porch light
      for (const f of house.feet.slice(1)) addCollider(hx, face, s, f);      // the body's collider is world.js's

      b.frame(hx, frontZ, rot);
      const plate = (x, y, z, r, pw, ph) => Street.label(b, atlas, number, x, y, z, r, pw, ph);
      const yard = buildYard(b, rnd, { xa, xb, gx, plate, house: { w, d, setback: s * (frontZ - face), porchDepth: house.porchDepth } });
      for (const f of yard) addCollider(hx, frontZ, s, f);

      // whoever's home stands on the porch
      const place = world.places.find((p) => p.id === lot.placeId);
      if (place && house.porchDepth) {
        place.witnessSpot = (i, night, r) => ({ x: hx + s * (r() < 0.5 ? -1 : 1) * (1.9 + r() * 0.9), z: face + s * 1.1, y: 0.44 });
      }
    }
    group.add(b.build(extra));
    blockNo++;
  }

  // ---- the street itself: 2nd Ave from Maple St to Cedar St ----
  const b = new Builder(made.mats);
  const rw = 14, road = world.roadC, avenue = road[1];
  for (const [key, list] of blocks) {
    const [i, j] = key.split(',').map(Number);
    const cuts = { north: [], south: [] };
    for (const l of list) cuts[l.s > 0 ? 'north' : 'south'].push([l.lx0 + 12.2, l.lx0 + 16.8]);
    Street.curbs(b, road[i] + rw / 2, road[j] + rw / 2, 70, cuts);
  }
  const rnd = mulberry32(61);
  const post = (x, z) => world.colliders.push({ minX: x - 0.15, maxX: x + 0.15, minZ: z - 0.15, maxZ: z + 0.15 });
  [['Maple St', road[1]], ['Pine St', road[2]], ['Cedar St', road[3]]].forEach(([name, x]) => {
    Street.crossings(b, x, avenue, rw);
    Street.stopSign(b, atlas, x - 7.8, avenue - 10.6, Math.PI);
    Street.stopSign(b, atlas, x + 7.8, avenue + 10.6, 0);
    Street.streetNames(b, atlas, x + 8.2, avenue - 8.2, '2nd Ave', name);
    post(x - 7.8, avenue - 10.6); post(x + 7.8, avenue + 10.6); post(x + 8.2, avenue - 8.2);
  });
  Street.roadWear(b, rnd, road[1], road[2], avenue, rw);
  Street.roadWear(b, rnd, road[2], road[3], avenue, rw);
  Street.hydrant(b, road[2] - 8, avenue + 12.5);
  post(road[2] - 8, avenue + 12.5);

  const poleZ = avenue - rw / 2 - 0.5;
  const poles = [1, 2].flatMap((i) => [0.8, 35, 69.2].map((dx) => ({ x: road[i] + rw / 2 + dx, z: poleZ })));
  for (const p of poles) post(p.x, p.z);
  const drops = lots.filter((l) => Math.abs(l.frontZ - avenue) < 10).map((l) => ({
    x: l.hx + 2.6, y: 3.2, z: l.hz + l.s * l.d / 2,
  }));
  group.add(Street.powerLines(b, poles, drops));
  group.add(b.build(extra));
  G.scene.add(group);
}

export const scenery = {
  id: 'scenery',
  name: 'Town scenery',
  build,

  init() { if (uniforms) uniforms.uNight.value = G.world.night; },

  update(dt, t) {
    if (uniforms) { uniforms.uNight.value = G.world.night; uniforms.uTime.value = t; }
    const W = G.walker;
    Sound.update(dt, {
      night: G.world.night,
      engine: G.mode === 'truck' && !G.hook.active,
      speed: G.truck.speed,
      walking: G.mode === 'foot' && W ? Math.abs(W.speed) : 0,
    });
  },

  settingsHtml() {
    return `<div class="card"><h3>Sound</h3><button data-act="sound" class="${Sound.isOn() ? '' : 'ghost'}">Sound ${Sound.isOn() ? 'on ✓' : 'off'}</button></div>`;
  },
  phoneAction(act) { if (act === 'sound') Sound.toggle(); },
};
