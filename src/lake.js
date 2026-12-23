// A town's water north of the streets: a marina and a recovery yard across from it. Port Hollis has
// the lake and Lakeside Marina; other towns pass their own description (towns.js `marina`).
// Adds: a spur road, marina lot + office (a Place), piers and slips, the water and shores,
// walkable dock areas (for on-foot mode), boat colliders and the delivery zone for repo'd boats.
import * as THREE from 'three';
import { Kit, SURF, matrix, meshes, materials, shadeGeometry, textWidth, night } from './boatkit.js';
import { boatParts } from './boatmodels.js';
import { mulberry32 } from './game.js';

export const SHORE_Z = 340;          // water starts here (north of town)
const WATER_Y = 0.05;
export const DOCK_Y = 0.55;          // dock deck height above the water
const HALF = 1.3;
// Where things stand, by number of piers: the walkway's half length, the ramp, the lot, the office,
// parking rows [first x, z, stalls], the recovery yard and how far out the shore gets its detail.
const LAYOUTS = {
  3: { walk: 36, lamps: 16, rampX: -50, lot: [-70, 70], office: 48, stalls: [[-60, 310, 10], [-60, 326, 6]], yard: { x: 260, z: 520, w: 100, d: 120 }, near: 190, reeds: [78, 270] },
  2: { walk: 20, lamps: 8, rampX: -34, lot: [-52, 62], office: 36, stalls: [[-42, 310, 5], [-42, 326, 3]], yard: { x: 120, z: 450, w: 60, d: 90 }, near: 120, reeds: [60, 200] },
};
const PLANKS = [0x776650, 0x6a5a46, 0x82705a, 0x625340, 0x73634e];

export function buildLake(scene, world, spec) {
  const at = LAYOUTS[spec.piers], RAMP_X = at.rampX;
  const PIERS = Array.from({ length: spec.piers }, (_, i) => ({ x: (i - (spec.piers - 1) / 2) * 32, letter: 'ABC'[i] }));
  const PIER_LEN = spec.rows * 9 + 8;
  const lake = { slips: [], walkRects: [], boatColliders: [], water: { minX: -spec.water.x, maxX: spec.water.x, minZ: SHORE_Z, maxZ: spec.water.maxZ } };
  const texLoader = new THREE.TextureLoader();
  const tex = (name, f, srgb) => {
    const t = texLoader.load(`/textures/${name}/${f}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const pbr = (name, tile, opts = {}) => {
    const m = new THREE.MeshStandardMaterial({ map: tex(name, 'diff', true), normalMap: tex(name, 'nor'), roughnessMap: tex(name, 'rough'), roughness: 1, ...opts });
    m.userData.worldUV = tile;   // baked with world-space UVs
    return m;
  };
  const collide = (minX, maxX, minZ, maxZ) => world.colliders.push({ minX, maxX, minZ, maxZ });
  const rnd = mulberry32(2024);
  const R = (a, b) => a + rnd() * (b - a);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const pools = [], shades = [];
  // one kit per area, so whatever is behind the camera is skipped
  const chunk = (fn) => {
    const k = new Kit();
    fn(k);
    const group = meshes({ solid: k.geometry('solid'), detail: k.geometry('detail'), glass: k.geometry('glass'), text: k.geometry('text') });
    scene.add(group);
    return group;
  };
  const distant = (fn) => chunk(fn).children.forEach((m) => { m.material = materials().far; m.castShadow = false; });

  // --- clear trees out of the road gap
  for (let i = world.treeSpots.length - 1; i >= 0; i--) {
    const t = world.treeSpots[i];
    if (Math.abs(t.x) < 14 && t.z > world.B2 - 6) world.treeSpots.splice(i, 1);
  }

  // --- spur road: the middle street continues north to the water
  const asphalt = pbr('asphalt_02', 8, { color: 0x8c8c8c });
  const roadFrom = world.edge, roadTo = 302;
  const road = new THREE.Mesh(new THREE.PlaneGeometry(14, roadTo - roadFrom), asphalt);
  road.rotation.x = -Math.PI / 2; road.position.set(0, 0.022, (roadFrom + roadTo) / 2); road.receiveShadow = true;
  scene.add(road);
  world.roads.push({ name: spec.road, axis: 'z', coord: 0, from: roadFrom, to: roadTo, width: 14, spur: true });

  // --- marina parking lot and office
  const lot = { minX: at.lot[0], maxX: at.lot[1], minZ: 302, maxZ: SHORE_Z };
  const lotMesh = new THREE.Mesh(new THREE.PlaneGeometry(lot.maxX - lot.minX, lot.maxZ - lot.minZ), pbr('asphalt_02', 8, { color: 0x777777 }));
  lotMesh.rotation.x = -Math.PI / 2; lotMesh.position.set(0, 0.03, (lot.minZ + lot.maxZ) / 2); lotMesh.receiveShadow = true;
  scene.add(lotMesh);
  const ox = at.office, oz = 312;
  collide(ox - 9, ox + 9, oz - 6, oz + 6);
  const parking = [];
  for (const [x, z, n] of at.stalls) for (let k = 0; k < n; k++) parking.push({ x: x + k * 6, z, rot: z < 320 ? 0 : Math.PI });
  world.places.push({
    id: 'marina', name: spec.name, kind: 'marina', address: spec.address, lot,
    door: { x: ox - 3, z: oz - 7 }, parking, open: spec.open, witnesses: spec.liveaboards ? 2 : 1,
  });

  // vehicles can't drive into the lake (on-foot ignores vehicleOnly colliders so you can walk onto the piers)
  world.colliders.push({ minX: -640, maxX: 640, minZ: SHORE_Z - 0.6, maxZ: SHORE_Z + 3, vehicleOnly: true });

  const lampPost = (k, x, y, z, h = 3, pool = 4.2) => {
    k.cyl(x, y, z, 0.07, 0.05, h, 0x2b3138, SURF.paint);
    k.soft(x, y + h + 0.08, z, 0.34, 0.16, 0.34, 0x20252b, SURF.paint, { r: 0.05 });
    k.soft(x, y + h - 0.02, z, 0.22, 0.08, 0.22, 0xffe2ac, SURF.lamp, { r: 0.02 });
    pools.push({ x, y: y + 0.02, z, r: pool, h });
  };

  chunk((k) => officeBuilding(k, ox, oz, R, lampPost, spec));
  chunk((k) => parkingPaint(k, at.stalls));

  // --- boat ramp
  chunk((k) => {
    const len = 12, slope = 0.045;
    k.box(RAMP_X, -0.21, SHORE_Z + 3.5, 8, 0.3, len, 0x98938a, SURF.rock, { rx: slope });
    for (let i = -5; i <= 5; i++) k.box(RAMP_X, -0.055 - Math.sin(slope) * i, SHORE_Z + 3.5 + i, 7.6, 0.02, 0.09, 0x6b675f, SURF.matte, { rx: slope });
    for (const s of [-1, 1]) k.box(RAMP_X + s * 4.15, 0.02, SHORE_Z + 2.4, 0.3, 0.42, 9, 0xaaa59a, SURF.rock, { rx: slope });
  });

  // --- shoreline: a concrete cap with boulders at its foot, reeds where nobody ties up
  for (let x0 = -spec.water.x; x0 < spec.water.x; x0 += 155) {
    chunk((k) => {
      const x1 = Math.min(x0 + 155, spec.water.x);
      for (const [a, b] of [[x0, Math.min(x1, RAMP_X - 4.3)], [Math.max(x0, RAMP_X + 4.3), x1]]) {
        if (b <= a) continue;
        k.box((a + b) / 2, 0.17, SHORE_Z - 0.55, b - a, 0.36, 0.75, 0x9b968b, SURF.rock);
      }
      for (let x = x0; x < x1;) {
        const near = Math.abs(x) < at.near;
        x += near ? R(0.4, 0.75) : R(1.6, 3.2);
        if (Math.abs(x - RAMP_X) < 4.8) continue;
        rock(k, x, R(-0.04, 0.09), SHORE_Z + R(-0.05, 0.75), R(0.25, 0.55), rnd);
        if (near && rnd() < 0.55) rock(k, x + R(-0.3, 0.3), R(-0.06, 0.03), SHORE_Z + R(0.6, 1.5), R(0.18, 0.4), rnd);
      }
      for (let x = x0; x < x1; x += R(2, 7)) {
        if (Math.abs(x) < at.reeds[0] || Math.abs(x) > at.reeds[1]) continue;
        reeds(k, x, SHORE_Z + R(1.1, 3.4), rnd);
      }
    });
  }

  // --- piers & slips
  const pier = (k, minX, maxX, minZ, maxZ, { piles = true } = {}) => {
    lake.walkRects.push({ minX, maxX, minZ, maxZ });
    lake.boatColliders.push({ minX: minX - 0.2, maxX: maxX + 0.2, minZ: minZ - 0.2, maxZ: maxZ + 0.2 });
    const long = maxZ - minZ > maxX - minX;
    const len = long ? maxZ - minZ : maxX - minX, width = long ? maxX - minX : maxZ - minZ;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const n = Math.round(len / 0.3), step = len / n;
    for (let i = 0; i < n; i++) {
      const at = (long ? minZ : minX) + (i + 0.5) * step, y = DOCK_Y - 0.035 + R(-0.004, 0.004);
      if (long) k.box(cx, y, at, width, 0.07, step - 0.022, pick(PLANKS), SURF.plank);
      else k.box(at, y, cz, step - 0.022, 0.07, width, pick(PLANKS), SURF.plankZ);
    }
    for (const s of [-1, 1]) {      // edge boards and a rubber bumper
      if (long) {
        k.box(cx + s * (width / 2 - 0.02), DOCK_Y - 0.15, cz, 0.09, 0.2, len, 0x5a4634, SURF.plankZ);
      } else {
        k.box(cx, DOCK_Y - 0.15, cz + s * (width / 2 - 0.02), len, 0.2, 0.09, 0x5a4634, SURF.plank);
        k.box(cx, DOCK_Y - 0.07, cz + s * (width / 2 + 0.035), len - 0.3, 0.09, 0.03, 0x22252a, SURF.rubber);
      }
    }
    if (piles) {
      for (let t = 0; t <= len + 0.01; t += 6) {
        for (const side of [0, 1]) {
          const px = long ? (side ? maxX + 0.1 : minX - 0.1) : minX + t, pz = long ? minZ + t : (side ? maxZ + 0.1 : minZ - 0.1);
          piling(k, px, pz, R);
        }
      }
    }
    shades.push(rectShade(minX, maxX, minZ, maxZ));
  };

  chunk((k) => {
    pier(k, -at.walk, at.walk, SHORE_Z - 1, SHORE_Z + 2.5, { piles: false });
    for (let x = -at.walk; x <= at.walk; x += 6) piling(k, x, SHORE_Z + 2.6, R);
    for (const x of [0.6 - at.walk, -at.lamps, at.lamps, at.walk - 0.6]) lampPost(k, x, DOCK_Y, SHORE_Z - 0.6, 2.7);
    for (const P of PIERS) pierSign(k, P, DOCK_Y, SHORE_Z + 2.3);
  });

  for (const P of PIERS) {
    chunk((k) => {
      pier(k, P.x - HALF, P.x + HALF, SHORE_Z + 2.5, SHORE_Z + PIER_LEN);
      for (let n = 0; n < spec.rows; n++) {
        const zc = SHORE_Z + 10 + n * 9, fz = zc + 4.5;
        for (const side of [-1, 1]) {
          // finger pier between slips
          const fx0 = side < 0 ? P.x - 10 : P.x + HALF, fx1 = side < 0 ? P.x - HALF : P.x + 10;
          pier(k, fx0, fx1, fz - 0.6, fz + 0.6);
          for (const d of [HALF + 1.1, HALF + 5.6]) dockCleat(k, P.x + side * d, DOCK_Y, fz - 0.5);
          if (rnd() < 0.35) {
            const bx = P.x + side * R(7.4, 9);
            k.soft(bx, DOCK_Y + 0.24, fz + 0.22, 0.95, 0.46, 0.5, 0xe2e0d8, SURF.gelcoat, { r: 0.08 });
            k.soft(bx, DOCK_Y + 0.49, fz + 0.22, 1.0, 0.07, 0.55, 0xc9c6bc, SURF.gelcoat, { r: 0.03 });
          }
          lake.slips.push({
            id: `${P.letter}-${n * 2 + (side < 0 ? 1 : 2)}`, idx: lake.slips.length,
            x: P.x + side * 6.7, z: zc, rot: side < 0 ? Math.PI / 2 : -Math.PI / 2,   // bow toward the pier
            side, pierX: P.x, fingerZ: fz,
            board: { x: P.x + side * (HALF - 0.3), z: zc + 2.1 },                    // where you step aboard from the pier
          });
        }
        // shore power between the two slips
        for (const side of [-1, 1]) {
          const x = P.x + side * (HALF - 0.14);
          k.box(x, DOCK_Y + 0.4, fz, 0.18, 0.8, 0.18, 0xdad8d0, SURF.gelcoat);
          k.soft(x, DOCK_Y + 0.84, fz, 0.22, 0.1, 0.22, 0xbfe6ff, SURF.lamp, { r: 0.03 });
        }
      }
      const end = SHORE_Z + PIER_LEN - 0.3;
      lampPost(k, P.x, DOCK_Y, end, 3, 5);
      k.cyl(P.x + 0.95, DOCK_Y, end, 0.05, 0.05, 1.1, 0xcfd2d6, SURF.paint);
      k.add(new THREE.TorusGeometry(0.27, 0.075, 8, 20), 0xe8601c, SURF.vinyl, matrix(P.x + 0.95, DOCK_Y + 1.05, end - 0.09));
    });
  }

  // --- the recovery yard: fenced, across the water to the east, where repo'd boats are delivered
  const { x: rx, z: rz, w: yw, d: yd } = at.yard;
  lake.boatColliders.push({ minX: rx + 10, maxX: rx + 10 + yw, minZ: rz - yd / 2, maxZ: rz + yd / 2 });
  chunk((k) => baysideYard(k, rx, rz, rnd, lampPost, yw, yd / 2, spec.recovery.toUpperCase()));
  chunk((k) => {
    pier(k, rx - 14, rx + 10, rz - 1.3, rz + 1.3);
    for (const [dx, dz] of [[-16, -9], [-16, 9], [0, 12], [0, -12]]) buoy(k, rx + dx, rz + dz, 0.5);
  });
  lake.recovery = { x: rx - 7, z: rz + 7, radius: 9, name: spec.recovery, dock: { x: rx - 2, z: rz },
    yard: { minX: rx + 10, minZ: rz - yd / 2, w: yw, d: yd } };
  chunk((k) => {            // small floats ring the spot where a boat can be handed over
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2, x = lake.recovery.x + Math.cos(a) * 9, z = lake.recovery.z + Math.sin(a) * 9;
      if (z > rz + 2) buoy(k, x, z, 0.2);
    }
  });

  // --- the far shores, so the lake has an edge
  const W = lake.water;
  distant((k) => farShore(k, (t, back) => [W.minX - back, t], SHORE_Z + 6, W.maxZ + 30, false, mulberry32(31)));
  distant((k) => farShore(k, (t, back) => [W.maxX + back, t], SHORE_Z + 6, W.maxZ + 30, true, mulberry32(32)));
  distant((k) => farShore(k, (t, back) => [t, W.maxZ + back], W.minX - 20, W.maxX + 20, false, mulberry32(33)));

  // --- water
  const water = makeWater(W);
  scene.add(water.mesh);
  lake.waterMesh = water.mesh;

  // shade under the docks, and pools of light under the lamps
  const shadeMesh = meshes({ shade: mergeShades(shades) });
  scene.add(shadeMesh);
  const pool = lightPools(pools);
  scene.add(pool);
  lake.lamps = pools; lake.poolMesh = pool;      // for the night lights (sites/lake.js)

  // lake bounds for boats (the shoreline and far edges)
  lake.inWater = (x, z) => z > SHORE_Z + 1 && z < W.maxZ - 20 && x > W.minX + 20 && x < W.maxX - 20;
  lake.onDock = (x, z) => lake.walkRects.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
  lake.update = (t) => {
    water.time.value = t;
    night.value = world.night;
    pool.material.opacity = world.night * 0.32;
    pool.visible = world.night > 0.05;
  };
  // Where a boat of this size lies in a slip: bow close to the walkway, side along the finger.
  lake.park = (slip, parts) => ({ x: slip.pierX + slip.side * (HALF + 0.55 + parts.length / 2), z: slip.fingerZ - 1.1 - parts.width / 2 });
  lake.mooring = mooring;
  lake.dockY = DOCK_Y; lake.waterY = WATER_Y; lake.shoreZ = SHORE_Z;
  return lake;
}

// ---------------- Dock details ----------------
function piling(k, x, z, R) {
  const top = DOCK_Y + R(0.55, 0.8);
  k.cyl(x, -0.6, z, 0.17, 0.14, top + 0.6, 0x5b4835, SURF.wood, { sides: 9 });
  k.cyl(x, top, z, 0.165, 0.11, 0.09, 0xd9d6cc, SURF.paint, { sides: 9 });
  k.cyl(x, DOCK_Y + 0.12, z, 0.172, 0.168, 0.16, 0xb59f74, SURF.canvas, { sides: 9, open: true });
  k.cyl(x, -0.02, z, 0.182, 0.18, 0.17, 0x222a20, SURF.matte, { sides: 9, open: true });   // weed at the waterline
}

function dockCleat(k, x, y, z) {
  for (const dx of [-0.07, 0.07]) k.box(x + dx, y + 0.035, z, 0.035, 0.07, 0.04, 0x8d939a, SURF.steel);
  k.box(x, y + 0.08, z, 0.3, 0.035, 0.05, 0x9aa0a7, SURF.steel);
}

function pierSign(k, P, y, z) {
  const x = P.x - HALF - 0.15;
  k.cyl(x, y, z, 0.05, 0.05, 1.9, 0x2b3138, SURF.paint);
  k.box(x, y + 2.05, z, 0.62, 0.55, 0.06, 0x17405c, SURF.gelcoat);
  const w = textWidth(P.letter, 0.46, 'block');
  k.letters(P.letter, (a, b) => [x + w / 2 - a, y + 1.82 + b, z - 0.036], 0.46, 0xffffff, { style: 'block' });
}

function buoy(k, x, z, r) {
  k.add(new THREE.SphereGeometry(r, 10, 8), 0xf0701a, SURF.vinyl, matrix(x, r * 0.35, z));
  if (r > 0.3) {
    k.cyl(x, r * 1.2, z, 0.04, 0.04, 0.5, 0xe8e6de, SURF.paint);
    k.soft(x, r * 1.2 + 0.56, z, 0.13, 0.13, 0.13, 0xffa23a, SURF.lamp, { r: 0.05 });
  }
}

// Lines to the dock and fenders over the side, for a boat tied up in `slip` at `pos`.
function mooring(k, slip, parts, pos) {
  const m = matrix(pos.x, WATER_Y, pos.z, 0, slip.rot, 0);
  const world = (p) => new THREE.Vector3(...p).applyMatrix4(m).toArray();
  const near = slip.side > 0 ? [0, 2] : [1, 3];       // the cleats on the finger-pier side
  [HALF + 1.1, HALF + 5.6].forEach((d, i) => {
    const a = world(parts.cleats[near[i]]), b = [slip.pierX + slip.side * d, DOCK_Y + 0.09, slip.fingerZ - 0.5];
    const mid = [(a[0] + b[0]) / 2, Math.min(a[1], b[1]) - 0.1, (a[2] + b[2]) / 2];
    k.tube([a, mid, b], 0.02, 0xd6ccb2, SURF.canvas, { sides: 4 });
  });
  for (const f of [-0.2, 0.22]) {
    const x = slip.side * (parts.width / 2 + 0.07), z = parts.length * f, y = Math.max(0.06, parts.rubY - 0.42);
    const p = world([x, y, z]);
    k.cyl(p[0], p[1], p[2], 0.1, 0.1, 0.36, 0xe9e7df, SURF.gelcoat, { sides: 9 });
    k.cyl(p[0], p[1] + 0.36, p[2], 0.1, 0.02, 0.07, 0x1f3f70, SURF.vinyl, { sides: 9 });
    k.rod([p[0], p[1] + 0.43, p[2]], world([x * 0.9, parts.rubY + 0.05, z]), 0.012, 0xd6ccb2, SURF.canvas, { sides: 4 });
  }
}

// ---------------- Shores ----------------
const ICO = new THREE.IcosahedronGeometry(1, 0);
function rock(k, x, y, z, r, rnd) {
  const color = [0x7f796e, 0x6c685f, 0x8d8475, 0x5f5b55, 0x87827a][Math.floor(rnd() * 5)];
  k.add(ICO, color, SURF.rock, matrix(x, y, z, rnd() * 3, rnd() * 3, rnd() * 3, r * (0.8 + rnd() * 0.6), r * (0.5 + rnd() * 0.35), r * (0.8 + rnd() * 0.5)));
}

function reeds(k, x, z, rnd) {
  const n = 7 + Math.floor(rnd() * 7);
  for (let i = 0; i < n; i++) {
    const px = x + (rnd() - 0.5) * 1.3, pz = z + (rnd() - 0.5) * 1.1, h = 0.5 + rnd() * 0.8;
    const lean = (rnd() - 0.5) * 0.3, lz = (rnd() - 0.5) * 0.3, color = [0x6f7f3a, 0x8a8c46, 0x55702f][i % 3];
    const a = [px - 0.03, -0.02, pz], b = [px + 0.03, -0.02, pz], c = [px + lean, h, pz + lz];
    k.tri(a, b, c, color, SURF.matte).tri(b, a, c, color, SURF.matte);
    if (i % 5 === 0) k.cyl(px + lean, h - 0.06, pz + lz, 0.035, 0.035, 0.2, 0x5a3a22, SURF.matte, { sides: 6 });
  }
}

// A wooded bank along one side of the lake. place(t, back) gives [x, z] at length t, set back from the water.
const CONE = new THREE.ConeGeometry(1, 1, 7, 1, true);
function farShore(k, place, from, to, flip, rnd) {
  const rows = [];
  for (let t = from; t <= to + 0.1; t += 15) {
    const h = 5 + 3 * Math.sin(t * 0.021) + 3.5 * Math.sin(t * 0.0083 + 1.7) + rnd() * 2.5;
    rows.push([[0, -0.4], [4 + rnd() * 3, 1.2], [20, h], [46, h * 0.55]].map(([back, y]) => {
      const [x, z] = place(t, back);
      return [x, y, z];
    }));
  }
  const colors = [0x8a806a, 0x3f5a2c, 0x35502a];
  // which side faces the lake depends on the direction of `place`; flip to match
  k.sheet(rows, (j) => ({ color: colors[j], surf: SURF.matte }), { flip });
  for (let t = from; t < to; t += 2.6 + rnd() * 2.6) {
    const back = 6 + rnd() * 26, h = 5 + rnd() * 6;
    const i = Math.min(rows.length - 1, Math.round((t - from) / 15));
    const ground = back < 20 ? 1.2 + (rows[i][2][1] - 1.2) * Math.max(0, back - 5) / 15 : rows[i][2][1];
    const [x, z] = place(t, back), color = [0x2c4a24, 0x35562a, 0x40602c, 0x274020][Math.floor(rnd() * 4)];
    k.add(CONE, color, SURF.matte, matrix(x, ground + h * 0.5, z, 0, rnd() * 3, 0, h * 0.27, h, h * 0.27));
    k.add(CONE, color, SURF.matte, matrix(x, ground + h * 0.82, z, 0, rnd() * 3, 0, h * 0.18, h * 0.62, h * 0.18));
  }
}

// ---------------- Buildings ----------------
// Gable roof over x0..x1 (ridge along x), plus the two gable ends.
function gable(k, x0, x1, z0, z1, eave, rise, over, roof, wall, wallSurf) {
  const zm = (z0 + z1) / 2, lip = eave - rise * over / ((z1 - z0) / 2);
  const a = x0 - over, b = x1 + over;
  k.quad([b, lip, z0 - over], [a, lip, z0 - over], [a, eave + rise, zm], [b, eave + rise, zm], roof, SURF.seam);
  k.quad([a, lip, z1 + over], [b, lip, z1 + over], [b, eave + rise, zm], [a, eave + rise, zm], roof, SURF.seam);
  k.quad([a, lip, z0 - over], [b, lip, z0 - over], [b, eave + rise - 0.1, zm], [a, eave + rise - 0.1, zm], 0xd8d3c4, SURF.paint);
  k.quad([b, lip, z1 + over], [a, lip, z1 + over], [a, eave + rise - 0.1, zm], [b, eave + rise - 0.1, zm], 0xd8d3c4, SURF.paint);
  k.tri([x0, eave, z0], [x0, eave, z1], [x0, eave + rise, zm], wall, wallSurf);
  k.tri([x1, eave, z1], [x1, eave, z0], [x1, eave + rise, zm], wall, wallSurf);
  k.box((x0 + x1) / 2, eave + rise + 0.02, zm, b - a + 0.05, 0.12, 0.3, 0x1b2c3e, SURF.paint);
  for (const s of [-1, 1]) {     // bargeboards
    const x = s < 0 ? a : b;
    k.rod([x, lip, z0 - over], [x, eave + rise, zm], 0.07, 0xf0ede3, SURF.paint, { sides: 4 });
    k.rod([x, lip, z1 + over], [x, eave + rise, zm], 0.07, 0xf0ede3, SURF.paint, { sides: 4 });
  }
}

// A framed window on a wall facing -z (turn the frame for other walls). Lit from inside after dark.
function window_(k, x, y, w, h) {
  k.box(x, y, 0.01, w + 0.16, h + 0.16, 0.05, 0xf0ede3, SURF.paint);
  k.box(x, y, -0.005, w, h, 0.05, 0x2a2314, SURF.lamp);
  k.quad([x + w / 2, y - h / 2, -0.04], [x - w / 2, y - h / 2, -0.04], [x - w / 2, y + h / 2, -0.04], [x + w / 2, y + h / 2, -0.04], 0x33505f, SURF.lens, { to: 'glass' });
  k.box(x, y, -0.05, 0.05, h, 0.02, 0xf0ede3, SURF.paint);
  k.box(x, y, -0.05, w, 0.05, 0.02, 0xf0ede3, SURF.paint);
  k.box(x, y - h / 2 - 0.12, -0.07, w + 0.3, 0.07, 0.18, 0xf0ede3, SURF.paint);
}

// Lettering on a board that faces -z, centred on x.
function boardText(k, text, x, y, z, h, color, style = 'block') {
  const w = textWidth(text, h, style);
  k.letters(text, (a, b) => [x + w / 2 - a, y - h / 2 + b, z], h, color, { style });
}

function officeBuilding(k, ox, oz, R, lampPost, spec) {
  const x0 = ox - 9, x1 = ox + 9, z0 = oz - 5.6, z1 = oz + 6, H = 3.5;
  const WALL = spec.wall, TRIM = 0xf0ede3, ROOF = spec.roof;
  k.box(ox, H / 2, (z0 + z1) / 2, 18, H, z1 - z0, WALL, SURF.siding);
  k.box(ox, 0.2, (z0 + z1) / 2, 18.12, 0.4, z1 - z0 + 0.12, 0x5d584e, SURF.rock);
  for (const x of [x0, x1]) for (const z of [z0, z1]) k.box(x, H / 2, z, 0.22, H, 0.22, TRIM, SURF.paint);
  gable(k, x0, x1, z0, z1, H, 2.3, 0.55, ROOF, WALL, SURF.siding);

  // porch along the front, under its own lean-to roof
  const pz = z0 - 2.5;
  for (let z = pz; z < z0 - 0.05; z += 0.3) k.box(ox, 0.11, z + 0.15, 18.4, 0.07, 0.27, PLANKS[Math.floor(R(0, PLANKS.length))], SURF.plank);
  k.quad([x1 + 0.4, 2.75, pz - 0.35], [x0 - 0.4, 2.75, pz - 0.35], [x0 - 0.4, 3.35, z0], [x1 + 0.4, 3.35, z0], ROOF, SURF.seam);
  k.quad([x0 - 0.4, 2.71, pz - 0.35], [x1 + 0.4, 2.71, pz - 0.35], [x1 + 0.4, 3.31, z0], [x0 - 0.4, 3.31, z0], 0xd8d3c4, SURF.paint);
  k.box(ox, 2.68, pz - 0.33, 18.8, 0.18, 0.08, TRIM, SURF.paint);
  for (let i = 0; i <= 5; i++) {
    const x = x0 + 0.2 + i * 3.52;
    k.box(x, 1.45, pz + 0.05, 0.16, 2.6, 0.16, TRIM, SURF.paint);
  }

  // front wall: door and windows
  k.within(matrix(0, 0, z0), () => {
    const dx = ox - 3;
    k.box(dx, 1.22, 0, 1.36, 2.32, 0.06, TRIM, SURF.paint);
    k.box(dx, 1.19, -0.03, 1.12, 2.16, 0.04, 0x1d5a5e, SURF.gelcoat);
    k.box(dx, 1.66, -0.055, 0.7, 0.8, 0.01, 0x2a2314, SURF.lamp);
    k.box(dx - 0.4, 1.12, -0.07, 0.06, 0.16, 0.05, 0xc9a861, SURF.steel);
    for (const x of [ox - 7, ox + 0.6, ox + 3.8, ox + 7]) window_(k, x, 1.75, 1.7, 1.25);
    boardText(k, spec.hours, dx + 1.45, 1.8, -0.02, 0.22, 0x17405c);
  });
  for (const [x, z, turn] of [[x0, oz - 1.5, Math.PI / 2], [x0, oz + 3, Math.PI / 2], [x1, oz - 1.5, -Math.PI / 2], [x1, oz + 3, -Math.PI / 2]]) {
    k.within(matrix(x, 0, z, 0, turn, 0), () => window_(k, 0, 1.85, 1.5, 1.2));
  }

  // the name, on a board standing on the porch roof
  k.box(ox - 0.5, 4.05, pz + 0.3, 10.4, 1.15, 0.12, 0x14405c, SURF.gelcoat);
  k.box(ox - 0.5, 4.05, pz + 0.31, 10.62, 1.36, 0.08, TRIM, SURF.paint);
  boardText(k, spec.sign, ox - 0.5, 4.06, pz + 0.225, 0.78, 0xf6f2e6);
  if (spec.extra) {       // a painted board out by the flagpole
    const bx = ox - 13.5, bz = pz - 1.5;
    k.box(bx, 1.5, bz, 3.4, 0.95, 0.1, 0xf0ede3, SURF.paint);
    for (const s of [-1.4, 1.4]) k.box(bx + s, 0.55, bz + 0.02, 0.12, 1.1, 0.12, 0x6b5238, SURF.wood);
    boardText(k, spec.extra, bx, 1.5, bz - 0.065, 0.46, 0x8a2a1c);
  }
  for (const x of [ox - 5, ox + 4]) k.box(x, 3.3, pz + 0.34, 0.1, 0.7, 0.1, 0x14405c, SURF.paint);

  // porch clutter: ice chest, bench, bin, life ring
  k.soft(ox + 5.4, 0.62, z0 - 0.55, 1.7, 0.95, 0.75, 0xe6ebee, SURF.gelcoat, { r: 0.07 });
  k.soft(ox + 5.4, 1.13, z0 - 0.55, 1.76, 0.09, 0.81, 0x2f6fa8, SURF.gelcoat, { r: 0.03 });
  boardText(k, 'ICE', ox + 5.4, 0.66, z0 - 0.93, 0.44, 0x1c5c94);
  for (const y of [0.55, 0.95]) k.box(ox - 6.6, y, z0 - 0.32 - (y > 0.7 ? -0.2 : 0), 1.9, y > 0.7 ? 0.3 : 0.08, y > 0.7 ? 0.06 : 0.45, 0x2f6b52, SURF.gelcoat);
  for (const x of [ox - 7.4, ox - 5.8]) k.box(x, 0.35, z0 - 0.35, 0.08, 0.42, 0.4, 0x2b3138, SURF.paint);
  k.cyl(ox - 4.55, 0.14, z0 - 0.4, 0.27, 0.3, 0.8, 0x3d4a52, SURF.paint, { sides: 12 });
  k.add(new THREE.TorusGeometry(0.36, 0.1, 8, 20), 0xe8601c, SURF.vinyl, matrix(ox - 1.4, 2, z0 - 0.12));

  // flagpole with the marina's pennant
  const fx = x0 - 2.2, fz = pz;
  k.cyl(fx, 0, fz, 0.09, 0.05, 8, 0xd5d8dc, SURF.steel, { sides: 9 });
  k.add(new THREE.SphereGeometry(0.11, 8, 6), 0xd9b24a, SURF.steel, matrix(fx, 8.08, fz));
  for (const [dy, c] of [[0, 0x14405c], [-0.34, 0xf0ede3], [-0.68, 0x14405c]]) {
    k.quad([fx, 7.5 + dy, fz], [fx + 1.7, 7.45 + dy * 0.9, fz + 0.12], [fx + 1.7, 7.75 + dy * 0.9, fz + 0.12], [fx, 7.84 + dy, fz], c, SURF.canvas);
    k.quad([fx + 1.7, 7.45 + dy * 0.9, fz + 0.12], [fx, 7.5 + dy, fz], [fx, 7.84 + dy, fz], [fx + 1.7, 7.75 + dy * 0.9, fz + 0.12], c, SURF.canvas);
  }

  // kayak rack beside the building
  const kx = x1 + 1.5;
  for (const z of [oz - 3, oz + 1]) {
    k.box(kx, 0.95, z, 0.1, 1.9, 0.1, 0x6b5238, SURF.wood);
    for (const y of [0.55, 1.15, 1.75]) k.box(kx, y - 0.16, z, 1, 0.07, 0.09, 0x6b5238, SURF.wood);
  }
  const hull = new THREE.SphereGeometry(1, 14, 8);
  [[0.55, 0xc9432f], [1.15, 0xe0a51e], [1.75, 0x2f8a6a]].forEach(([y, c]) => k.add(hull, c, SURF.gelcoat, matrix(kx + 0.05, y, oz - 1, 0, 0, 0, 0.36, 0.17, 2.6)));

  lampPost(k, x0 - 1.2, 0, z0 - 4, 4.4, 7);
}

function parkingPaint(k, stalls) {
  const line = 0xcfccc0;
  for (const [x, z, n] of stalls) {
    const stop = z < 320 ? z - 2.6 : z + 2.6;
    for (let i = 0; i <= n; i++) k.box(x - 3 + i * 6, 0.034, z, 0.12, 0.012, 5.4, line, SURF.matte);
    for (let i = 0; i < n; i++) k.box(x + i * 6, 0.1, stop, 2, 0.14, 0.24, 0xb8b3a6, SURF.rock);
  }
}

function baysideYard(k, rx, rz, rnd, lampPost, width, half, title) {
  const x0 = rx + 10, x1 = x0 + width, z0 = rz - half, z1 = rz + half;
  k.box((x0 + x0 + 30) / 2, 0.05, rz, 30, 0.5, half * 2, 0x8f8b81, SURF.rock);          // concrete apron
  k.box((x0 + 30 + x1) / 2, 0.02, rz, x1 - x0 - 30, 0.46, half * 2, 0x55683a, SURF.rock);   // rough grass behind
  for (let z = z0; z < z1; z += 0.8 + rnd() * 0.6) rock(k, x0 - rnd() * 0.5, 0, z, 0.3 + rnd() * 0.35, rnd);
  for (let x = x0; x < x1; x += 1.6 + rnd()) for (const z of [z0, z1]) rock(k, x, 0, z, 0.35 + rnd() * 0.3, rnd);

  // the shed, its door toward the water
  const sx = rx + 28, H = 5.2;
  k.box(sx, 0.3 + H / 2, rz, 14, H, 18, 0xa89a7a, SURF.seam);
  k.within(matrix(sx, 0.3, rz, 0, Math.PI / 2, 0), () => gable(k, -9, 9, -7, 7, H, 1.9, 0.4, 0x7a3426, 0xa89a7a, SURF.seam));
  const face = sx - 7.04;
  k.box(face, 2.35, rz + 2.5, 0.08, 4.1, 6.2, 0x5f646a, SURF.paint);
  for (let y = 0.65; y < 4.3; y += 0.42) k.box(face - 0.05, y, rz + 2.5, 0.02, 0.06, 6.1, 0x44484d, SURF.paint);
  k.box(face, 1.45, rz - 5.5, 0.08, 2.3, 1.1, 0x2b3138, SURF.gelcoat);
  k.within(matrix(face + 0.02, 0.3, rz - 2.6, 0, Math.PI / 2, 0), () => window_(k, 0, 1.8, 1.6, 1.1));
  k.box(face - 0.06, 4.95, rz - 0.5, 0.1, 0.95, 11.4, 0x6e2418, SURF.gelcoat);
  const w = textWidth(title, 0.66, 'block');
  k.letters(title, (a, b) => [face - 0.125, 4.64 + b, rz - 0.5 - w / 2 + a], 0.66, 0xf6f2e6, { style: 'block' });

  // travel lift, yellow steel
  const Y = 0xd9a21c;
  for (const x of [rx + 13, rx + 19]) for (const z of [rz + 16, rz + 23]) {
    k.box(x, 2.6, z, 0.34, 4.8, 0.34, Y, SURF.gelcoat);
    k.add(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 14), 0x1a1b1e, SURF.rubber, matrix(x, 0.72, z, Math.PI / 2, 0, 0));
  }
  for (const z of [rz + 16, rz + 23]) k.box(rx + 16, 5.1, z, 6.6, 0.4, 0.34, Y, SURF.gelcoat);
  for (const x of [rx + 13, rx + 19]) k.box(x, 5.1, rz + 19.5, 0.3, 0.3, 7.2, Y, SURF.gelcoat);

  // yesterday's repos, up on blocks
  const stored = [['bowrider', 0x1d2c52, rz - 17, 0.33], ['bass', 0xb3261e, rz - 23, 0.22], ['cruiser', 0xf2f2ee, rz - 33, 0.42], ['pontoon', 0x1f7f7a, rz + 36, 0.25]];
  for (const [model, color, z, sit] of stored) {
    const p = boatParts({ model, color }), y = 1.15, x = rx + 17;
    const m = matrix(x, y, z, 0, -Math.PI / 2, 0);
    for (const name of ['solid', 'detail', 'text']) {
      const src = p.geos[name];
      if (!src) continue;
      const g = src.clone().applyMatrix4(m), bk = k.bucket(name);
      for (const [attr, key] of [['position', 'pos'], ['normal', 'nrm'], ['color', 'col'], ['aSurf', 'surf'], ['uv', 'uv']]) for (const v of g.attributes[attr].array) bk[key].push(v);
    }
    for (const dx of [-p.length * 0.28, p.length * 0.24]) {
      k.box(x + dx, (y - sit + 0.3) / 2, z, 0.3, y - sit - 0.3, 1.5, 0x6b5238, SURF.wood);
    }
  }

  // chain-link fence on the land sides
  const posts = [];
  for (let x = x0 + 4; x <= x1; x += 4) posts.push([x, z0 + 1.5], [x, z1 - 1.5]);
  for (let z = z0 + 4; z < z1 - 2; z += 4) posts.push([x1 - 1, z]);
  for (const [x, z] of posts) k.cyl(x, 0.2, z, 0.05, 0.05, 2.1, 0x9aa0a6, SURF.alu, { sides: 5 });
  for (const y of [0.8, 1.5, 2.25]) {
    for (const z of [z0 + 1.5, z1 - 1.5]) k.rod([x0 + 4, y, z], [x1 - 1, y, z], 0.02, 0x9aa0a6, SURF.alu, { sides: 4 });
    k.rod([x1 - 1, y, z0 + 1.5], [x1 - 1, y, z1 - 1.5], 0.02, 0x9aa0a6, SURF.alu, { sides: 4 });
  }
  for (const z of [rz - 8, rz + 12]) lampPost(k, rx + 12, 0.3, z, 4.6, 8);
}

// ---------------- Water ----------------
// Tileable ripples as a normal map: a few octaves of repeating value noise.
function rippleTexture() {
  const N = 256, rnd = mulberry32(91);
  const height = new Float32Array(N * N);
  for (const [cells, amp] of [[8, 1], [16, 0.55], [32, 0.26], [64, 0.1]]) {
    const v = Array.from({ length: cells * cells }, () => rnd());
    const at = (i, j) => v[((j + cells) % cells) * cells + ((i + cells) % cells)];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const gx = (x / N) * cells, gy = (y / N) * cells, i = Math.floor(gx), j = Math.floor(gy);
      let fx = gx - i, fy = gy - j;
      fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      height[y * N + x] += amp * ((at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy);
    }
  }
  const data = new Uint8Array(N * N * 4);
  const h = (x, y) => height[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const nx = (h(x - 1, y) - h(x + 1, y)) * 5, ny = (h(x, y - 1) - h(x, y + 1)) * 5, l = Math.hypot(nx, ny, 1);
    data.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * N + x) * 4);
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function makeWater(W) {
  const time = { value: 0 }, ripple = { value: rippleTexture() };
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.16, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = time; s.uniforms.uRipple = ripple;
    s.vertexShader = 'varying vec3 vSea;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSea = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = 'uniform float uTime;\nuniform sampler2D uRipple;\nvarying vec3 vSea;\n' + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  // shallow and weedy by the shore, deep further out, with patches where the wind ruffles it
  float offshore = smoothstep(0.0, 55.0, vSea.z - ${SHORE_Z.toFixed(1)});
  float gust = texture2D(uRipple, vSea.xz / 190.0 + vec2(uTime * 0.004, 0.0)).r;
  diffuseColor.rgb = mix(vec3(0.028, 0.060, 0.048), vec3(0.006, 0.032, 0.050), offshore) * (0.75 + 0.5 * gust);`)
      .replace('#include <normal_fragment_maps>', `
  vec2 at = vSea.xz;
  vec2 r1 = texture2D(uRipple, at / 7.3 + vec2(0.021, 0.033) * uTime).xy - 0.5;
  vec2 r2 = texture2D(uRipple, vec2(at.y, -at.x) / 17.0 - vec2(0.012, 0.009) * uTime).xy - 0.5;
  vec2 r3 = texture2D(uRipple, at / 59.0 + vec2(-0.004, 0.006) * uTime).xy - 0.5;
  vec2 tilt = r1 * 0.26 + vec2(-r2.y, r2.x) * 0.19 + r3 * 0.12;
  tilt *= 1.0 / (1.0 + length(vViewPosition) * 0.006);
  normal = normalize((viewMatrix * vec4(tilt.x, 1.0, tilt.y, 0.0)).xyz);`);
  };
  mat.customProgramCacheKey = () => 'lake-water';
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W.maxX - W.minX, W.maxZ - W.minZ), mat);
  mesh.rotation.x = -Math.PI / 2; mesh.position.set((W.minX + W.maxX) / 2, WATER_Y, (W.minZ + W.maxZ) / 2);
  mesh.receiveShadow = true;
  mesh.userData.keepUnbaked = true;
  return { mesh, time };
}

// ---------------- Shade and lamp light ----------------
function rectShade(minX, maxX, minZ, maxZ) {
  const ring = (g) => [[minX - g, minZ - g], [(minX + maxX) / 2, minZ - g], [maxX + g, minZ - g], [maxX + g, (minZ + maxZ) / 2],
    [maxX + g, maxZ + g], [(minX + maxX) / 2, maxZ + g], [minX - g, maxZ + g], [minX - g, (minZ + maxZ) / 2]];
  return shadeGeometry(ring(-0.1), ring(0.6), WATER_Y + 0.008, 0.45);
}

function mergeShades(list) {
  const pos = [], col = [];
  for (const g of list) { pos.push(...g.attributes.position.array); col.push(...g.attributes.color.array); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  return out;
}

function lightPools(list) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.45, 'rgba(255,255,255,0.42)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const pos = [], uv = [];
  for (const p of list) {
    const q = [[-1, 1, 0, 0], [1, 1, 1, 0], [1, -1, 1, 1], [-1, -1, 0, 1]];
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(p.x + q[i][0] * p.r, p.y + 0.02, p.z + q[i][1] * p.r); uv.push(q[i][2], q[i][3]); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color: 0xffcf8a, map: new THREE.CanvasTexture(c), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  mesh.userData.keepUnbaked = true;
  mesh.visible = false;
  return mesh;
}
