// Detailed houses, built from the kit: five styles (craftsman, ranch, colonial, cape, foursquare) with
// real windows, doors, porches, chimneys, shutters and attached garages.
//
// A house is written in its own frame: the front wall is the z = 0 plane, +z faces the street,
// the body runs back to z = -d, and x is across the lot.

import { houseHash } from '../nightlights.js';

export const STYLES = ['craftsman', 'ranch', 'colonial', 'cape', 'foursquare'];
export const WALLS = [0x8fa68e, 0xe6dcc3, 0x6f849c, 0xeeebe2, 0xb98a68, 0x9c4f41, 0x66776c, 0xcbb072, 0xa9b0b5, 0x49607c];
export const ROOFS = [0x6a6d73, 0x86705c, 0x928a80, 0x8a4c42, 0x5c6a74];
const DOORS = [0x8e2f2a, 0x1f3d5c, 0x2f5a3c, 0x5a3a24, 0xd29b35, 0x33373c];
const TRIM = 0xf3f0e8, CONCRETE = 0xa9a59c, DARK = 0x3a3e44, DECK = 0x8a7a66, KNOB = 0xc9a23a;
const BASE = 0.4;   // floor height above the yard

const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length)];

// ---------------- Roofs ----------------
// A sloped roof face with a soffit under it and a fascia board along the eave (a→b).
function slope(b, a, b2, c, d, color) {
  b.quad('shingle', a, b2, c, d, color);
  const low = (p) => [p[0], p[1] - 0.1, p[2]];
  b.quad('paint', low(b2), low(a), low(d), low(c), TRIM);
  b.quad('paint', [a[0], a[1] - 0.18, a[2]], [b2[0], b2[1] - 0.18, b2[2]], b2, a, TRIM);
}

// Ridge along x, gable ends on the side walls.
function gableX(b, { y, w, d, rise, over, roof, wall }) {
  const W = w / 2 + over, yE = y - over * (rise / (d / 2)), yR = y + rise;
  slope(b, [-W, yE, over], [W, yE, over], [W, yR, -d / 2], [-W, yR, -d / 2], roof);
  slope(b, [W, yE, -d - over], [-W, yE, -d - over], [-W, yR, -d / 2], [W, yR, -d / 2], roof);
  b.tri('siding', [w / 2, y, 0], [w / 2, y, -d], [w / 2, yR - 0.06, -d / 2], wall);
  b.tri('siding', [-w / 2, y, -d], [-w / 2, y, 0], [-w / 2, yR - 0.06, -d / 2], wall);
  b.box('paint', 0, yR + 0.02, -d / 2, W * 2, 0.1, 0.22, DARK);
}

// Ridge along z, gable ends on the front and back walls.
function gableZ(b, { x = 0, z = 0, y, w, d, rise, over, roof, wall }) {
  const W = w / 2 + over, yE = y - over * (rise / (w / 2)), yR = y + rise;
  slope(b, [x + W, yE, z + over], [x + W, yE, z - d - over], [x, yR, z - d - over], [x, yR, z + over], roof);
  slope(b, [x - W, yE, z - d - over], [x - W, yE, z + over], [x, yR, z + over], [x, yR, z - d - over], roof);
  b.tri('siding', [x - w / 2, y, z], [x + w / 2, y, z], [x, yR - 0.06, z], wall);
  b.tri('siding', [x + w / 2, y, z - d], [x - w / 2, y, z - d], [x, yR - 0.06, z - d], wall);
}

// Four sloped faces.
function hip(b, { y, w, d, rise, over, roof }) {
  const W = w / 2 + over, D = d / 2 + over, zc = -d / 2, r = Math.max(0.01, W - D);
  const yE = y - over * (rise / (d / 2)), yR = y + rise;
  slope(b, [-W, yE, zc + D], [W, yE, zc + D], [r, yR, zc], [-r, yR, zc], roof);
  slope(b, [W, yE, zc - D], [-W, yE, zc - D], [-r, yR, zc], [r, yR, zc], roof);
  const side = (s) => {
    const a = [s * W, yE, zc + s * D], c = [s * W, yE, zc - s * D];
    b.tri('shingle', a, c, [s * r, yR, zc], roof);
    b.quad('paint', [a[0], yE - 0.18, a[2]], [c[0], yE - 0.18, c[2]], c, a, TRIM);
  };
  side(1); side(-1);
  b.quad('paint', [-W, yE - 0.1, zc - D], [W, yE - 0.1, zc - D], [W, yE - 0.1, zc + D], [-W, yE - 0.1, zc + D], TRIM);
}

// ---------------- Openings ----------------
// (u across the wall, v height, n out from the wall) → point, for each of the four walls.
function wallPoint(wall, w, d, u, v, n) {
  if (wall === 'front') return [u, v, n];
  if (wall === 'back') return [-u, v, -d - n];
  if (wall === 'right') return [w / 2 + n, v, -d / 2 - u];
  return [-w / 2 - n, v, -d / 2 + u];
}

const OUT = { front: [0, 1], back: [0, -1], right: [1, 0], left: [-1, 0] };   // which way each wall faces

function makeWalls(b, w, d, rnd) {
  const sides = (wall) => wall === 'left' || wall === 'right';
  const box = (wall, u, v, n, su, sv, sn, color, key = 'paint') => {
    const p = wallPoint(wall, w, d, u, v, n);
    b.box(key, p[0], p[1], p[2], sides(wall) ? sn : su, sv, sides(wall) ? su : sn, color);
  };
  const face = (key, wall, u0, v0, u1, v1, n, color, opts) => {
    const P = (u, v) => wallPoint(wall, w, d, u, v, n);
    b.quad(key, P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1), color, opts);
  };
  // What shows in a window after dark.
  const glow = () => {
    const r = rnd();
    if (r < 0.4) { const k = 0.7 + rnd() * 0.55; return [k, k * 0.55, k * 0.2, 0]; }
    if (r < 0.49) return [0.3, 0.5, 1.15, 0.6 + rnd() * 0.4];
    return [0, 0, 0, 0];
  };
  const window = (wall, u, v, ww, wh, { shutters = null } = {}) => {
    face('paint', wall, u - ww / 2 - 0.11, v - wh / 2 - 0.1, u + ww / 2 + 0.11, v + wh / 2 + 0.12, 0.015, TRIM);
    const lit = glow();
    face('glass', wall, u - ww / 2, v - wh / 2, u + ww / 2, v + wh / 2, 0.03, 0x2b3b4c, { glow: lit });
    if (lit[2] > 0 && v < 3) {            // a lit downstairs window spills a little onto the ground
      const p = wallPoint(wall, w, d, u, v, 0.5), [nx, nz] = OUT[wall], tv = lit[3] > 0;
      b.light(p[0], p[1], p[2], { nx, nz, r: 4.4, i: tv ? 0.35 : 0.55 * lit[0], color: tv ? 0x6f8cff : 0xffa64d });
    }
    if (shutters != null) {
      for (const k of [-1, 1]) {
        const c = u + k * (ww / 2 + 0.32);
        face('paint', wall, c - 0.2, v - wh / 2 - 0.07, c + 0.2, v + wh / 2 + 0.07, 0.04, shutters);
      }
    }
    b.detail(() => {
      box(wall, u, v + wh / 2 + 0.06, 0.05, ww + 0.24, 0.12, 0.1, TRIM);
      box(wall, u, v - wh / 2 - 0.05, 0.07, ww + 0.3, 0.1, 0.16, TRIM);
      face('paint', wall, u - 0.025, v - wh / 2, u + 0.025, v + wh / 2, 0.045, TRIM);
      face('paint', wall, u - ww / 2, v + 0.015, u + ww / 2, v + 0.065, 0.046, TRIM);
    });
  };
  const door = (wall, u, color) => {
    box(wall, u, BASE + 1.1, 0.03, 1.26, 2.26, 0.06, TRIM);
    box(wall, u, BASE + 1.05, 0.06, 1.0, 2.1, 0.06, color);
    face('glass', wall, u - 0.3, BASE + 1.45, u + 0.3, BASE + 1.85, 0.1, 0x2b3b4c, { glow: [0.35, 0.22, 0.1, 0] });
    b.detail(() => box(wall, u + 0.34, BASE + 1.0, 0.12, 0.08, 0.08, 0.06, KNOB));
  };
  return { box, face, window, door };
}

// Covered front porch with columns, railing and steps.
function porch(b, { w, depth, roof, yWall, yFront, brickPiers }) {
  const W = w / 2 - 0.05;
  b.box('paint', 0, (BASE - 0.06) / 2 + 0.03, depth / 2, W * 2, BASE - 0.06, depth, 0x6f665a);
  b.box('paint', 0, BASE, depth / 2 + 0.02, W * 2 + 0.1, 0.08, depth + 0.04, DECK);
  b.box('paint', 0, 0.1, depth + 0.5, 1.9, 0.2, 0.34, CONCRETE);
  b.box('paint', 0, 0.16, depth + 0.18, 1.9, 0.32, 0.34, CONCRETE);
  const zc = depth - 0.18;
  for (const x of [-W + 0.22, -1.25, 1.25, W - 0.22]) {
    if (brickPiers) {
      b.box('brick', x, BASE + 0.45, zc, 0.42, 0.9, 0.42, 0xffffff);
      b.box('paint', x, BASE + 0.94, zc, 0.5, 0.08, 0.5, CONCRETE);
      b.box('paint', x, (BASE + 0.98 + yFront) / 2, zc, 0.22, yFront - BASE - 0.98, 0.22, TRIM);
    } else b.box('paint', x, (BASE + yFront) / 2, zc, 0.18, yFront - BASE, 0.18, TRIM);
  }
  b.detail(() => {
    const rail = (x0, x1, z) => {
      b.box('paint', (x0 + x1) / 2, BASE + 0.92, z, x1 - x0, 0.09, 0.09, TRIM);
      for (let x = x0 + 0.12; x < x1 - 0.05; x += 0.22) b.slat('paint', x, BASE + 0.47, z, 0.045, 0.86, TRIM);
    };
    rail(-W + 0.4, -1.4, zc); rail(1.4, W - 0.4, zc);
    for (const x of [-W + 0.22, W - 0.22]) {
      b.box('paint', x, BASE + 0.92, zc / 2, 0.09, 0.09, zc, TRIM);
      for (let z = 0.2; z < zc - 0.2; z += 0.22) b.box('paint', x, BASE + 0.47, z, 0.045, 0.86, 0.045, TRIM);
    }
  });
  const E = W + 0.3;
  slope(b, [-E, yFront, depth + 0.28], [E, yFront, depth + 0.28], [E, yWall, 0], [-E, yWall, 0], roof);
  for (const x of [-E, E]) b.quad2('paint', [x, yFront - 0.14, depth + 0.28], [x, yFront, depth + 0.28], [x, yWall, 0], [x, yWall - 0.14, 0], TRIM);
  b.box('paint', 0, yFront - 0.14, zc, W * 2, 0.2, 0.16, TRIM);
}

// Two concrete steps and a little hood over a door with no porch.
function stoop(b, { hood, roof }) {
  b.box('paint', 0, 0.2, 0.3, 1.8, 0.4, 0.6, CONCRETE);
  b.box('paint', 0, 0.1, 0.76, 1.8, 0.2, 0.34, CONCRETE);
  if (hood === 'gable') {
    gableZ(b, { x: 0, z: 0.95, y: 2.85, w: 1.9, d: 0.95, rise: 0.55, over: 0.12, roof, wall: TRIM });
    for (const x of [-0.86, 0.86]) b.box('paint', x, (BASE + 2.85) / 2, 0.85, 0.13, 2.85 - BASE, 0.13, TRIM);
  } else {
    slope(b, [-1.0, 2.66, 0.85], [1.0, 2.66, 0.85], [1.0, 2.92, 0], [-1.0, 2.92, 0], roof);
  }
}

function chimney(b, x, z, top) {
  b.box('brick', x, top / 2, z, 0.52, top, 1.15, 0xffffff);
  b.detail(() => {
    b.box('paint', x, top + 0.07, z, 0.66, 0.14, 1.3, CONCRETE);
    b.box('paint', x, top + 0.3, z - 0.2, 0.24, 0.32, 0.24, DARK);
  });
}

function dormer(b, W, x, { H, d, rise, roof, wall, glow }) {
  const zF = -d * 0.13, yBase = H + rise * (-zF / (d / 2)) - 0.05;
  const top = yBase + 1.15, zBack = -((top + 0.4 - H) / rise) * (d / 2);
  b.quad('siding', [x - 0.7, yBase, zF], [x + 0.7, yBase, zF], [x + 0.7, top, zF], [x - 0.7, top, zF], wall);
  for (const s of [-1, 1]) b.quad2('siding', [x + s * 0.7, yBase, zF], [x + s * 0.7, yBase, zBack], [x + s * 0.7, top, zBack], [x + s * 0.7, top, zF], wall);
  gableZ(b, { x, z: zF, y: top, w: 1.4, d: zF - zBack, rise: 0.55, over: 0.14, roof, wall });
  const yc = yBase + 0.6;
  b.quad('glass', [x - 0.42, yc - 0.4, zF + 0.02], [x + 0.42, yc - 0.4, zF + 0.02], [x + 0.42, yc + 0.4, zF + 0.02], [x - 0.42, yc + 0.4, zF + 0.02], 0x2b3b4c, { glow });
  b.wall('paint', x - 0.52, x + 0.52, yc - 0.5, yc + 0.5, zF + 0.01, TRIM);
  b.detail(() => {
    for (const [bx, by, sx, sy] of [[0, 0.45, 1.04, 0.1], [0, -0.45, 1.04, 0.1], [-0.47, 0, 0.1, 0.8], [0.47, 0, 0.1, 0.8], [0, 0, 0.05, 0.8]]) {
      b.box('paint', x + bx, yc + by, zF + 0.05, sx, sy, 0.06, TRIM);
    }
  });
}

// ---------------- Whole house ----------------
// opts: { style, w, d, wall, roof, garageX (null = no garage) }
// Returns footprints [x0, x1, z0, z1] for collisions, and the porch depth.
export function buildHouse(b, rnd, { style, w, d, wall, roof, garageX }) {
  const two = style === 'colonial' || style === 'foursquare';
  const H = two ? 6.0 : style === 'craftsman' ? 3.55 : 3.25;
  const door = pick(DOORS, rnd);
  const shutter = pick([DARK, 0x2f4a3a, 0x7a2e28, 0x2a3d55], rnd);
  const W = makeWalls(b, w, d, rnd);
  const feet = [[-w / 2, w / 2, -d, 0]];
  let porchDepth = 0;

  // foundation, walls, corner boards
  b.box('paint', 0, BASE / 2, -d / 2, w + 0.1, BASE, d + 0.1, CONCRETE);
  for (const s of ['front', 'right', 'back', 'left']) {
    const half = s === 'front' || s === 'back' ? w / 2 : d / 2;
    W.face('siding', s, -half, BASE, half, H, 0, wall);
    for (const k of [-1, 1]) W.box(s, k * (half - 0.06), (BASE + H) / 2, 0.02, 0.14, H - BASE, 0.05, TRIM);
    W.box(s, 0, H - 0.08, 0.02, half * 2, 0.16, 0.05, TRIM);
    if (two) W.box(s, 0, 3.25, 0.02, half * 2, 0.14, 0.05, TRIM);
  }
  W.door('front', 0, door);
  // porch light: most people leave it on
  W.box('front', 0.95, 2.28, 0.06, 0.2, 0.08, 0.14, DARK);
  const porchLit = rnd() < 0.75;
  W.face('glass', 'front', 0.89, 2.02, 1.01, 2.24, 0.1, 0x8a8f96, { glow: porchLit ? [2.6, 1.7, 0.8, 0] : [0, 0, 0, 0] });
  if (porchLit) b.light(0.95, 2.15, 0.45, { nz: 1, r: 7, i: 1.15, color: 0xffb25c });
  W.box('front', 0.95, 1.99, 0.06, 0.16, 0.05, 0.12, DARK);
  const chimneySide = garageX != null ? -Math.sign(garageX) : (rnd() < 0.5 ? -1 : 1);

  const wx = w * 0.29;
  if (style === 'craftsman') {
    for (const s of [-1, 1]) W.window('front', s * wx, 1.95, 1.7, 1.35);
    const rise = w * 0.23;
    gableZ(b, { y: H, w, d, rise, over: 0.75, roof, wall });
    W.window('front', 0, H + rise * 0.4, 1.3, 0.75);
    porchDepth = 2.4;
    porch(b, { w, depth: porchDepth, roof, yWall: 3.4, yFront: 2.85, brickPiers: true });
  } else if (style === 'ranch') {
    for (const s of [-1, 1]) W.window('front', s * (wx + 0.15), 1.9, 1.6, 1.25, { shutters: shutter });
    hip(b, { y: H, w, d, rise: 1.6, over: 0.7, roof });
    stoop(b, { hood: 'flat', roof });
    chimney(b, chimneySide * (w / 2 + 0.24), -d * 0.62, H + 2.1);
  } else if (style === 'colonial') {
    for (const s of [-1, 1]) W.window('front', s * wx, 1.9, 1.3, 1.35, { shutters: shutter });
    for (const u of [-wx, 0, wx]) W.window('front', u, 4.6, 1.15, 1.3, { shutters: shutter });
    gableX(b, { y: H, w, d, rise: 2.0, over: 0.4, roof, wall });
    stoop(b, { hood: 'gable', roof });
    chimney(b, chimneySide * (w / 2 + 0.24), -d / 2, H + 2.7);
  } else if (style === 'cape') {
    for (const s of [-1, 1]) W.window('front', s * wx, 1.9, 1.5, 1.3, { shutters: shutter });
    const rise = 3.0;
    gableX(b, { y: H, w, d, rise, over: 0.4, roof, wall });
    for (const s of [-1, 1]) dormer(b, W, s * w * 0.24, { H, d, rise, roof, wall, glow: rnd() < 0.4 ? [0.8, 0.45, 0.18, 0] : [0, 0, 0, 0] });
    stoop(b, { hood: 'flat', roof });
    chimney(b, chimneySide * (w / 2 + 0.24), -d / 2, H + rise + 0.6);
  } else {
    for (const s of [-1, 1]) { W.window('front', s * wx, 1.95, 1.6, 1.35); W.window('front', s * wx, 4.65, 1.3, 1.3); }
    hip(b, { y: H, w, d, rise: 2.0, over: 0.7, roof });
    porchDepth = 2.3;
    porch(b, { w, depth: porchDepth, roof, yWall: 3.45, yFront: 2.9, brickPiers: false });
  }

  // sides and back
  for (const s of ['left', 'right']) {
    for (const u of [-d * 0.24, d * 0.24]) {
      W.window(s, u, 1.9, 1.1, 1.15);
      if (two) W.window(s, u, 4.6, 1.1, 1.15);
    }
  }
  for (const u of [-w * 0.27, w * 0.27]) { W.window('back', u, 1.9, 1.4, 1.2); if (two) W.window('back', u, 4.6, 1.2, 1.2); }
  W.door('back', 0, TRIM);
  b.box('paint', 0, 0.15, -d - 0.5, 1.6, 0.3, 0.9, CONCRETE);
  b.detail(() => { for (const s of [-1, 1]) b.box('paint', s * (w / 2 + 0.08), H / 2 + 0.1, 0.08, 0.09, H - 0.2, 0.09, TRIM); });   // downspouts

  if (porchDepth) feet.push([-w / 2, w / 2, 0, porchDepth]);
  if (garageX != null) {
    garage(b, garageX, wall, roof);
    feet.push([garageX - 1.95, garageX + 1.95, -9.5, -4.5]);
  }
  // some houses have a motion-sensor floodlight, over the garage door if there is one
  const here = b.point(0, 0, 0);
  if (houseHash(here.x, here.z) < 0.45) {
    if (garageX != null) b.flood(garageX, 2.55, -4.4);
    else b.flood(w / 2 - 0.4, 2.7, 0.08);
  }
  return { feet, porchDepth, door };
}

function garage(b, x, wall, roof) {
  const z = -4.5, w = 3.9, d = 5.0, H = 2.75, x0 = x - w / 2, x1 = x + w / 2;
  b.quad('siding', [x0, 0, z], [x1, 0, z], [x1, H, z], [x0, H, z], wall);
  b.quad('siding', [x1, 0, z], [x1, 0, z - d], [x1, H, z - d], [x1, H, z], wall);
  b.quad('siding', [x0, 0, z - d], [x0, 0, z], [x0, H, z], [x0, H, z - d], wall);
  b.quad('siding', [x1, 0, z - d], [x0, 0, z - d], [x0, H, z - d], [x1, H, z - d], wall);
  gableZ(b, { x, z, y: H, w, d, rise: 0.95, over: 0.28, roof, wall });
  b.box('paint', x, 1.17, z + 0.02, 3.2, 2.34, 0.06, TRIM);
  b.wall('paint', x - 1.48, x + 1.48, 0.09, 2.19, z + 0.055, 0xd6d2c7);
  b.detail(() => {
    for (let i = 0; i < 4; i++) b.box('paint', x, 0.33 + i * 0.54, z + 0.07, 2.95, 0.48, 0.04, 0xe2ded3);
    b.box('paint', x, 2.55, z + 0.1, 0.2, 0.16, 0.1, DARK);
  });
}
