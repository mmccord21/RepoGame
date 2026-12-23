// What's around a house: lawn, mailbox with the house number, picket fence, shrubs, flowers,
// privacy fences between back yards, sheds, patios, washing lines and trash bins.
//
// Yard frame: x across the lot (0 = the front walk), z = 0 at the property line by the street,
// running back to negative z. `gx` is the driveway centre in this frame, `xa`..`xb` the lot edges.

const TRIM = 0xf3f0e8, WOOD = 0x8a6a4c, DARK = 0x3a3e44, CONCRETE = 0xa9a59c;
const GRASS = [0x5f863c, 0x567c38, 0x668c42, 0x748240];
const FLOWERS = [0xd8433b, 0xe8b62c, 0x9b5cc4, 0xf2f2f2, 0xe86f9a];
const BINS = [0x27503a, 0x2b4a73, 0x40444a];
const WASH = [0xd96a5a, 0x5a8fd9, 0xf2f2f2, 0xf0c95a, 0x4c5b6b];

const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length)];

// [from, to] minus the gaps, as a list of intervals.
function spans(from, to, gaps) {
  let out = [[from, to]];
  for (const [g0, g1] of gaps) {
    out = out.flatMap(([a, c]) => (g1 <= a || g0 >= c ? [[a, c]] : [[a, g0], [g1, c]].filter(([p, q]) => q - p > 1.4)));
  }
  return out;
}

// plate(x, y, z, rot, w, h) puts the house number there. Returns footprints to collide with.
export function buildYard(b, rnd, { xa, xb, gx, house, plate }) {
  const feet = [];
  const { w, d, setback, porchDepth } = house;
  const driveL = gx - 2.15, driveR = gx + 2.15;
  const outer = Math.sign(gx) || 1;

  // lawn (under the walks and driveway), stopping at the sidewalk
  const tint = pick(GRASS, rnd);
  b.quad('lawn', [xa, 0.012, -2], [xb, 0.012, -2], [xb, 0.012, -35], [xa, 0.012, -35], tint);

  // mailbox at the curb end of the walk, with the house number on both sides and the front
  const mx = -Math.sign(gx) * 1.25, mz = -2.4;
  b.box('paint', mx, 0.55, mz, 0.1, 1.1, 0.1, WOOD);
  b.box('paint', mx, 1.2, mz, 0.26, 0.26, 0.5, pick([DARK, TRIM, 0x8e2f2a, 0x1f3d5c], rnd));
  b.detail(() => b.box('paint', mx + 0.16, 1.34, mz - 0.1, 0.03, 0.2, 0.12, 0xc0392b));
  for (const s of [-1, 1]) plate(mx + s * 0.135, 1.2, mz, s > 0 ? Math.PI / 2 : -Math.PI / 2, 0.42, 0.2);
  plate(mx, 1.2, mz + 0.256, 0, 0.25, 0.14);

  // picket fence along the sidewalk, on some houses
  if (rnd() < 0.3) {
    const z = -2.25;
    for (const [a, c] of spans(xa + 0.35, xb - 0.35, [[-0.85, 0.85], [driveL, driveR], [mx - 0.3, mx + 0.3]])) {
      for (const y of [0.24, 0.62]) b.slat('paint', (a + c) / 2, y, z - 0.035, c - a, 0.07, TRIM);
      b.detail(() => { for (let x = a; x <= c; x += 0.17) b.slat('paint', x, 0.42, z, 0.08, 0.84, TRIM); });
      for (let x = a; x < c - 0.1; x += 2.2) feet.push([x, Math.min(c, x + 2.2), z - 0.08, z + 0.08]);
    }
  }

  // shrubs against the house or around the porch
  const front = -setback;
  const leaf = pick([0x5d8240, 0x749a4a, 0x4e7342, 0x8a9c4c], rnd);
  b.detail(() => {
    if (porchDepth) {
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
        const x = s * (2.0 + k * 1.05);
        if (Math.abs(x) < w / 2) b.blob('leaf', x, 0.3, front + porchDepth + 0.6, 0.45, 0.38 + rnd() * 0.16, 0.4, leaf, rnd);
      }
    } else {
      for (const s of [-1, 1]) for (let x = 1.7; x < w / 2 - 0.2; x += 0.95) {
        b.blob('leaf', s * x, 0.34, front + 0.55, 0.5, 0.4 + rnd() * 0.25, 0.42, leaf, rnd);
      }
    }
  });
  // flowers beside the walk
  if (rnd() < 0.55) {
    const col = pick(FLOWERS, rnd);
    b.detail(() => {
      for (let z = -3.2; z > front + porchDepth + 1.4; z -= 0.42) for (const s of [-1, 1]) {
        b.blob('leaf', s * (0.95 + rnd() * 0.12), 0.1, z, 0.17, 0.12, 0.17, 0x4f7034, rnd, 0);
        b.blob('paint', s * (0.95 + rnd() * 0.16), 0.22, z + rnd() * 0.2, 0.07, 0.06, 0.07, col, rnd, 0);
      }
    });
  }

  // trash bins by the driveway
  if (rnd() < 0.45) {
    for (let k = 0; k < 2; k++) {
      const x = gx + outer * 2.45, z = -3.2 - k * 0.8;
      const col = pick(BINS, rnd);
      if (x < xa + 0.4 || x > xb - 0.4) break;
      b.detail(() => {
        b.box('paint', x, 0.55, z, 0.62, 1.05, 0.66, col);
        b.box('paint', x, 1.11, z, 0.68, 0.08, 0.72, DARK);
      });
    }
  }

  // ---- back yard ----
  const back = -(setback + d);
  // privacy fence along the lot line behind the houses
  const zf0 = back + 3, zf1 = -34.8;
  b.box('wood', xa + 0.05, 0.85, (zf0 + zf1) / 2, 0.06, 1.7, zf0 - zf1, WOOD);
  b.detail(() => { for (let z = zf0; z > zf1; z -= 2.4) b.box('paint', xa + 0.05, 0.9, z, 0.13, 1.82, 0.13, 0x6b5039); });

  const patioX = (rnd() - 0.5) * (w - 4);
  b.ground(() => b.flat('concrete', patioX - 1.7, patioX + 1.7, back - 3.5, back - 0.9, 0.05, CONCRETE));
  if (rnd() < 0.6) {
    b.detail(() => {
      b.cyl('paint', patioX, 0.07, back - 2.3, 0.05, 0.05, 0.68, DARK, 6, { top: false });
      b.cyl('paint', patioX, 0.75, back - 2.3, 0.6, 0.6, 0.05, TRIM, 10);
      for (const s of [-1, 1]) {
        b.box('paint', patioX + s * 0.95, 0.45, back - 2.3, 0.45, 0.07, 0.45, DARK);
        b.box('paint', patioX + s * 1.16, 0.75, back - 2.3, 0.05, 0.6, 0.45, DARK);
      }
    });
  }
  if (rnd() < 0.45) {
    const sx = xa + 2.4, sz = -31.5, col = pick([0x9c4f41, 0x6f849c, 0x8d8f86], rnd);
    b.box('siding', sx, 1.05, sz, 2.6, 2.1, 2.2, col);
    b.box('shingle', sx, 2.18, sz, 2.9, 0.16, 2.5, 0x6a6d73);
    b.box('paint', sx, 0.9, sz + 1.13, 0.9, 1.75, 0.06, TRIM);
    feet.push([sx - 1.3, sx + 1.3, sz - 1.1, sz + 1.1]);
  } else if (rnd() < 0.7) {
    const lz = -29;
    b.detail(() => {
      for (const x of [xa + 2.5, xa + 7.5]) b.box('paint', x, 1.05, lz, 0.1, 2.1, 0.1, 0x8b8f94);
      b.slat('paint', xa + 5, 2.02, lz, 5, 0.02, TRIM);
      for (let x = xa + 3; x < xa + 7; x += 0.55 + rnd() * 0.4) {
        const h = 0.45 + rnd() * 0.5;   // washing: held at the line, stirring at the hem
        b.quad2('paint', [x, 2.0 - h, lz], [x + 0.42, 2.0 - h, lz], [x + 0.42, 2.0, lz], [x, 2.0, lz], pick(WASH, rnd), { sway: [0.09, 0.09, 0, 0] });
      }
    });
  }
  feet.push([xa - 0.03, xa + 0.13, zf1, zf0]);
  return feet;
}
