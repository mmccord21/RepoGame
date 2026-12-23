// The business blocks: storefronts by trade, their parking lots and signs, and Big Rick's yard.
//
// A shop is written in its own frame: the front wall is the z = 0 plane, +z faces the street,
// the body runs back to z = -DEPTH and x runs along the front. The street edge of the lot is at
// z = FRONT, parked cars sit between z = 3.8 and z = 9.2, and the walk along the front is z < 3.5.
// world.js owns the footprint, the parking spots and the pole-sign post's collider.
import { label } from './signs.js';
import { newsBoxes, bench, trashCan } from './street.js';

export const FRONT = 18.5;     // m from the street edge of the lot to the front wall
export const DEPTH = 15;       // m front to back

const TRIM = 0xf3f0e8, DARK = 0x2f3338, METAL = 0x9aa0a6, CONCRETE = 0xa9a59c, GLASS = 0x2b3b4c, WOOD = 0x8a6a4c;
const OFF = [0, 0, 0, 0];

const BOARDS = {
  "Dusty's Tavern": { bg: '#2b1a10', fg: '#ffb347', serif: true, sub: 'COLD BEER  ·  POOL  ·  OPEN LATE' },
  'The Rusty Anchor': { bg: '#13233f', fg: '#e8e2d0', serif: true, sub: 'TAVERN  ·  LIVE MUSIC FRIDAYS' },
  'Hendrix Auto Body': { bg: '#b3302a', fg: '#ffffff', sub: 'COLLISION  ·  PAINT  ·  FRAME' },
  'Tri-County Warehouse': { bg: '#3c4a52', fg: '#f2e9c8', sub: 'STORAGE & DISTRIBUTION' },
  'Mercy Clinic': { bg: '#f4f7f8', fg: '#1d5f9e', border: '#1d5f9e', sub: 'WALK-INS WELCOME' },
  'Valley Feed & Supply': { bg: '#6b2f1c', fg: '#f5e6c4', serif: true, sub: 'FEED  ·  FENCING  ·  SEED' },
  'Lakeview Apartments': { bg: '#2f3b34', fg: '#efe6cf', serif: true, sub: 'NOW LEASING' },
  'Pine Ridge Apartments': { bg: '#3b4a2f', fg: '#efe6cf', serif: true, sub: '1 & 2 BEDROOM UNITS' },
  'Starlite Motel': { bg: '#1b1a3a', fg: '#ffe36e', serif: true, sub: 'CLEAN ROOMS  ·  DAILY & WEEKLY' },
  'Iron Works Gym': { bg: '#1c1c1e', fg: '#ffc21a', sub: 'OPEN 5 TO 10' },
  "Rosie's Diner": { bg: '#b8322e', fg: '#fff6e6', serif: true, sub: 'PIE  ·  COFFEE  ·  ALL-DAY BREAKFAST' },
  'Quick Stop': { bg: '#1f7a4d', fg: '#ffffff', sub: 'SNACKS  ·  COFFEE  ·  ICE' },
  'Hometown Hardware': { bg: '#a4271d', fg: '#fff4d6', sub: 'KEYS CUT  ·  LUMBER  ·  PAINT' },
  'Sunrise Plastics': { bg: '#2c5878', fg: '#ffd35c', sub: 'MOLDING & FABRICATION' },
  // Cedar Valley
  'The Pitchfork': { bg: '#3a2412', fg: '#f0c46a', serif: true, sub: 'BEER  ·  DARTS  ·  FISH FRY' },
  'Miller Grain Co.': { bg: '#6a5a34', fg: '#fbf0cf', serif: true, sub: 'GRAIN  ·  FEED  ·  SCALES' },
  'Prairie View Apartments': { bg: '#4a4a2c', fg: '#f0e8c8', serif: true, sub: 'NOW LEASING' },
  'Harvest Motor Inn': { bg: '#3a1f10', fg: '#ffcf5a', serif: true, sub: 'CLEAN ROOMS  ·  TRUCK PARKING' },
  'The Grange Diner': { bg: '#7c3426', fg: '#fdf0d5', serif: true, sub: 'BREAKFAST ALL DAY  ·  PIE' },
  'Cedar Valley Co-op': { bg: '#2f5a2c', fg: '#f4f1d8', sub: 'SEED  ·  HARDWARE  ·  PROPANE' },
  // Westfield
  'The Copper Tap': { bg: '#3b2116', fg: '#f2b27a', serif: true, sub: 'CRAFT BEER  ·  KITCHEN' },
  'Grove Auto Body': { bg: '#23414f', fg: '#ffffff', sub: 'COLLISION  ·  PAINT' },
  'Westfield Clinic': { bg: '#f4f7f8', fg: '#2a6f55', border: '#2a6f55', sub: 'WALK-INS WELCOME' },
  'Maple Grove Apartments': { bg: '#35452f', fg: '#efe6cf', serif: true, sub: '1 & 2 BEDROOM UNITS' },
  'Linden Motor Lodge': { bg: '#1f3326', fg: '#d9f27a', serif: true, sub: 'DAILY & WEEKLY' },
  'Westfield Fitness': { bg: '#1f2a36', fg: '#6fd3ff', sub: 'OPEN 5 TO 10' },
  'Brick Oven Diner': { bg: '#8f3b28', fg: '#fff3e0', serif: true, sub: 'PIZZA  ·  SOUP  ·  COFFEE' },
  'Corner Market': { bg: '#1b5f78', fg: '#ffffff', sub: 'GROCERIES  ·  DELI' },
};
const boardKey = (atlas, name) => atlas.board(name, BOARDS[name] || {});

// ---------------- Parts ----------------
// Walls, flat roof and parapet. front/side = [surface, colour].
function shell(b, L, H, front, side = front, cap = 0x2b2b2b) {
  const x0 = -L / 2, x1 = L / 2, D = DEPTH;
  b.wall(front[0], x0, x1, 0, H, 0, front[1]);
  b.quad(side[0], [x1, 0, 0], [x1, 0, -D], [x1, H, -D], [x1, H, 0], side[1]);
  b.quad(side[0], [x1, 0, -D], [x0, 0, -D], [x0, H, -D], [x1, H, -D], side[1]);
  b.quad(side[0], [x0, 0, -D], [x0, 0, 0], [x0, H, 0], [x0, H, -D], side[1]);
  b.flat('concrete', x0, x1, -D, 0, H - 0.25, 0x66676c);
  for (const z of [0, -D]) b.box('paint', 0, H - 0.05, z, L + 0.3, 0.42, 0.3, cap, { bottom: true });
  for (const x of [x0, x1]) b.box('paint', x, H - 0.05, -D / 2, 0.3, 0.42, D - 0.3, cap, { bottom: true });
}
// Do `fn` on a side or back wall, with x running along it and z pointing out.
const onSide = (b, L, side, fn) => (side === 'left' ? b.within(-L / 2, -DEPTH / 2, -Math.PI / 2, fn)
  : side === 'right' ? b.within(L / 2, -DEPTH / 2, Math.PI / 2, fn) : b.within(0, -DEPTH, Math.PI, fn));

// What a lit window or door throws onto the walk in front of it: a few small lamps along its width.
function spill(b, x, z, w, glow) {
  const lum = Math.max(glow[0], glow[2]);
  if (lum < 0.2) return;
  const n = Math.max(1, Math.round(w / 4));
  for (let i = 0; i < n; i++) {
    b.light(x - w / 2 + ((i + 0.5) * w) / n, 1.7, z + 0.7, { nz: 1, r: 5.5, i: Math.min(0.95, lum * 1.05), color: glow[2] > glow[0] ? 0x7f9cff : 0xffc27e });
  }
}

// A framed window centred at (x, y); mullions split it into that many + 1 panes.
function pane(b, x, y, w, h, { z = 0, glow = OFF, frame = TRIM, mullions = 0 } = {}) {
  b.wall('paint', x - w / 2 - 0.12, x + w / 2 + 0.12, y - h / 2 - 0.12, y + h / 2 + 0.12, z + 0.02, frame);
  b.wall('glass', x - w / 2, x + w / 2, y - h / 2, y + h / 2, z + 0.04, GLASS, { glow });
  if (y < 3.5) spill(b, x, z, w, glow);
  b.detail(() => {
    for (let i = 1; i <= mullions; i++) {
      const u = x - w / 2 + (i * w) / (mullions + 1);
      b.wall('paint', u - 0.04, u + 0.04, y - h / 2, y + h / 2, z + 0.055, frame);
    }
    b.box('paint', x, y - h / 2 - 0.1, z + 0.08, w + 0.3, 0.1, 0.16, frame);
  });
}

function door(b, x, { w = 1.6, h = 2.45, color = 0x3a3e44, glow = OFF, frame = TRIM, double = false } = {}) {
  b.wall('paint', x - w / 2 - 0.12, x + w / 2 + 0.12, 0, h + 0.14, 0.025, frame);
  b.wall('paint', x - w / 2, x + w / 2, 0.04, h, 0.045, color);
  b.wall('glass', x - w / 2 + 0.14, x + w / 2 - 0.14, 0.85, h - 0.18, 0.065, GLASS, { glow });
  spill(b, x, 0, w, glow);
  if (double) b.wall('paint', x - 0.04, x + 0.04, 0.04, h, 0.075, color);
  b.detail(() => { for (const s of double ? [-0.14, 0.14] : [w / 2 - 0.22]) b.box('paint', x + s, 1.1, 0.1, 0.06, 0.34, 0.06, METAL); });
}

// Striped fabric awning with a valance that stirs in the breeze.
function awning(b, x0, x1, y, depth, colors, drop = 0.55) {
  const n = Math.max(2, Math.round((x1 - x0) / 0.8)), w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const a = x0 + i * w, c = a + w, col = colors[i % colors.length];
    b.quad('paint', [a, y - drop, depth], [c, y - drop, depth], [c, y, 0.06], [a, y, 0.06], col);
    b.quad('paint', [c, y - drop - 0.02, depth], [a, y - drop - 0.02, depth], [a, y - 0.02, 0.06], [c, y - 0.02, 0.06], 0x55504a);
    b.quad2('paint', [a, y - drop - 0.24, depth], [c, y - drop - 0.24, depth], [c, y - drop, depth], [a, y - drop, depth], col, { sway: [0.025, 0.025, 0, 0] });
  }
  for (const x of [x0, x1]) b.quad2('paint', [x, y - drop, 0.06], [x, y - drop, depth], [x, y - drop, depth], [x, y, 0.06], colors[0]);
}

// Lit tubing: coloured by day, glowing (and sometimes buzzing) after dark.
function neon(b, x0, x1, y0, y1, color, glow, flicker = 0, z = 0.09) {
  b.wall('glass', x0, x1, y0, y1, z, color, { glow: [...glow, flicker] });
}

function sign(b, atlas, name, y, w, { x = 0, z = 0.12, glow = 0.85 } = {}) {
  b.wall('paint', x - w / 2 - 0.1, x + w / 2 + 0.1, y - w / 8 - 0.1, y + w / 8 + 0.1, z - 0.05, DARK);
  label(b, atlas, boardKey(atlas, name), x, y, z, 0, w, w / 4, glow);
}
const tag = (b, atlas, text, style, x, y, z, w, h, glow = 0) => label(b, atlas, atlas.tag(text, style), x, y, z, 0, w, h, glow);

function roofUnits(b, rnd, L, H) {
  const n = 2 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + 3 + ((i + rnd() * 0.6) / n) * (L - 6), z = -2.5 - rnd() * (DEPTH - 5);
    b.box('metal', x, H + 0.3, z, 2.2, 1.1, 1.6, 0xb8bcc2);
    b.detail(() => {
      b.cyl('paint', x - 0.4, H + 0.85, z, 0.5, 0.5, 0.1, DARK, 8);
      b.cyl('paint', x + 1.9, H - 0.25, z + 0.5, 0.14, 0.14, 0.8, METAL, 6);
    });
  }
}

function dumpster(b, collide, x, z) {
  b.box('metal', x, 0.75, z, 2.3, 1.35, 1.4, 0x2f5a3c);
  b.detail(() => {
    b.box('paint', x, 1.47, z - 0.05, 2.36, 0.08, 1.5, DARK);
    for (const s of [-1, 1]) b.box('paint', x + s * 0.95, 0.05, z + 0.55, 0.16, 0.14, 0.16, 0x1c1d20);
  });
  collide([x - 1.2, x + 1.2, z - 0.75, z + 0.75]);
}

function picnicTable(b, collide, x, z, umbrella) {
  b.box('wood', x, 0.76, z, 1.8, 0.08, 0.85, WOOD);
  b.detail(() => {
    for (const s of [-1, 1]) {
      b.box('wood', x, 0.46, z + s * 0.72, 1.8, 0.07, 0.28, WOOD);
      b.box('paint', x + s * 0.72, 0.38, z, 0.1, 0.76, 1.5, DARK);
    }
  });
  if (umbrella) {
    b.cyl('paint', x, 0.8, z, 0.04, 0.04, 1.6, METAL, 6, { top: false });
    b.cyl('paint', x, 2.25, z, 1.35, 0.06, 0.5, umbrella, 8);
  }
  collide([x - 0.95, x + 0.95, z - 0.9, z + 0.9]);
}

// A planter box with shrubs.
function planter(b, rnd, collide, x, z, w) {
  b.box('concrete', x, 0.25, z, w, 0.5, 0.7, CONCRETE);
  b.detail(() => {
    for (let u = -w / 2 + 0.35; u < w / 2 - 0.2; u += 0.65) b.blob('leaf', x + u, 0.68, z, 0.4, 0.34, 0.3, 0x5d8240, rnd);
  });
  collide([x - w / 2, x + w / 2, z - 0.36, z + 0.36]);
}

function bikeRack(b, x, z) {
  b.detail(() => {
    for (let i = 0; i < 4; i++) {
      const u = x + i * 0.55;
      for (const t of [-0.3, 0.3]) b.box('paint', u, 0.4, z + t, 0.05, 0.8, 0.05, METAL);
      b.box('paint', u, 0.8, z, 0.05, 0.05, 0.65, METAL);
    }
  });
}

function vending(b, collide, x, z, color) {
  b.box('paint', x, 1.0, z, 1.0, 2.0, 0.75, color);
  b.wall('glass', x - 0.36, x + 0.14, 0.75, 1.8, z + 0.385, 0x9fc4d8, { glow: [0.5, 0.7, 0.9, 0] });
  b.light(x, 1.4, z + 0.9, { nz: 1, r: 3.5, i: 0.6, color: 0x9fc8ff });
  b.wall('paint', x + 0.22, x + 0.4, 0.8, 1.5, z + 0.385, DARK);
  collide([x - 0.52, x + 0.52, z - 0.4, z + 0.4]);
}

function iceChest(b, atlas, collide, x, z) {
  b.box('paint', x, 0.75, z, 1.9, 1.5, 0.85, 0xf2f4f6);
  tag(b, atlas, 'ICE', { bg: '#2e7fc2' }, x, 1.02, z + 0.44, 1.2, 0.48, 0.5);
  collide([x - 0.95, x + 0.95, z - 0.43, z + 0.43]);
}

// ---------------- Trades ----------------
function bar(c) {
  const { b, atlas, s, rnd, collide } = c, L = s.bd, H = s.bh, anchor = s.name === 'The Rusty Anchor';
  const brick = anchor ? 0x97939c : 0xc0705a;
  shell(b, L, H, ['brick', brick]);
  for (const [x0, x1] of [[-L / 2, -1.3], [1.3, L / 2]]) b.wall('wood', x0, x1, 0, 1.05, 0.03, anchor ? 0x33466b : 0x6e3226);
  door(b, 0, { w: 1.7, color: 0x4a2c1c, glow: [0.6, 0.35, 0.12, 0], frame: 0x2a1a10 });
  const tubes = [[0xff5a9a, [2.4, 0.3, 1.0]], [0x46d8e8, [0.3, 1.8, 2.2]], [0xffb03a, [2.4, 1.3, 0.2]], [0x7ae85a, [0.6, 2.0, 0.4]]];
  [-11.5, -6.5, 6.5, 11.5].forEach((x, i) => {
    pane(b, x, 2.05, 2.6, 1.4, { glow: [0.45, 0.26, 0.1, 0], frame: 0x2a1a10, mullions: 1 });
    const [col, glow] = tubes[(i + (anchor ? 2 : 0)) % 4];
    neon(b, x - 0.8, x + 0.8, 2.22, 2.3, col, glow, i === 1 ? 0.8 : 0);
    neon(b, x - 0.55, x + 0.55, 1.95, 2.02, col, glow, i === 1 ? 0.8 : 0);
    b.light(x, 2.2, 0.55, { nz: 1, r: 5, i: 0.75, color: col });
  });
  b.quad('shingle', [-2.1, 2.85, 1.0], [2.1, 2.85, 1.0], [2.1, 3.2, 0.02], [-2.1, 3.2, 0.02], 0x6a6d73);
  b.quad('paint', [2.1, 2.83, 1.0], [-2.1, 2.83, 1.0], [-2.1, 3.18, 0.02], [2.1, 3.18, 0.02], 0x2a1a10);
  sign(b, atlas, s.name, H - 1.05, 7, { glow: 1.0 });
  tag(b, atlas, 'OPEN', { bg: '#1d0a10', fg: '#ff5a7a' }, -3.7, 1.95, 0.08, 1.15, 0.46, 1.5);
  if (anchor) {   // an anchor on the wall
    for (const [x, y, w, h] of [[8.9, 3.9, 0.14, 1.5], [8.9, 4.45, 0.8, 0.12], [8.9, 3.2, 1.1, 0.14], [8.35, 3.4, 0.14, 0.4], [9.45, 3.4, 0.14, 0.4], [8.9, 4.75, 0.32, 0.3]]) b.box('paint', x, y, 0.06, w, h, 0.1, 0x3a2a20);
  }
  // patio with strung lights at one end, bins and kegs at the other
  const p0 = L / 2 + 1.5, p1 = L / 2 + 11;
  for (const [dx, z] of [[2.5, -2], [7, -5.5], [3, -10]]) picnicTable(b, collide, p0 + dx, z, null);
  for (const x of [p0, p1]) for (const z of [1.5, -13]) { b.box('wood', x, 1.55, z, 0.14, 3.1, 0.14, WOOD); collide([x - 0.1, x + 0.1, z - 0.1, z + 0.1]); }
  b.detail(() => {
    for (const z of [1.5, -5.75, -13]) {
      for (let x = p0; x < p1 - 0.5; x += 0.95) {
        b.slat('paint', x + 0.47, 3.04, z, 0.95, 0.02, DARK);
        b.wall('glass', x + 0.4, x + 0.54, 2.86, 3.02, z + 0.01, 0xffe2a0, { glow: [2.2, 1.5, 0.6, 0] });
      }
    }
  });
  for (const z of [1.5, -5.75, -13]) b.light((p0 + p1) / 2, 2.8, z, { r: 7.5, i: 0.8, color: 0xffd08a });
  dumpster(b, collide, -L / 2 - 3, -11);
  for (const [dx, z] of [[1.5, -4], [2.4, -4.3], [1.9, -5.2]]) b.cyl('metal', -L / 2 - dx, 0, z, 0.34, 0.34, 0.75, METAL, 8);
  collide([-L / 2 - 2.8, -L / 2 - 1.1, -5.6, -3.6]);
  roofUnits(b, rnd, L, H);
}

function diner(c) {
  const { b, atlas, s, rnd, collide } = c, L = s.bd, H = s.bh, red = 0xb8322e, warm = [0.55, 0.4, 0.22, 0];
  shell(b, L, H, ['stucco', 0xefe4cc], ['stucco', 0xefe4cc], red);
  b.wall('paint', -L / 2, L / 2, 0, 0.85, 0.02, red);
  b.wall('paint', -L / 2, L / 2, H - 1.25, H - 0.65, 0.02, red);
  for (const y of [0.9, H - 1.32, H - 0.58]) b.box('metal', 0, y, 0.04, L, 0.1, 0.1, 0xdfe4ea);
  for (const x of [-9.6, 9.6]) pane(b, x, 2.05, 14.6, 1.8, { glow: warm, mullions: 6, frame: 0xc9ced6 });
  door(b, 0, { w: 1.9, color: 0xb9c0c8, glow: warm, frame: 0xc9ced6, double: true });
  awning(b, -17.2, -2.2, 3.55, 1.35, [red, 0xf4efe4], 0.45);
  awning(b, 2.2, 17.2, 3.55, 1.35, [red, 0xf4efe4], 0.45);
  // the rooftop sign, lit on both faces
  for (const x of [-4, 4]) b.box('paint', x, H + 0.6, -1.2, 0.2, 1.5, 0.2, DARK);
  b.box('paint', 0, H + 2.1, -1.2, 10.3, 2.65, 0.18, DARK, { bottom: true });
  const k = boardKey(atlas, s.name);
  label(b, atlas, k, 0, H + 2.1, -1.09, 0, 10, 2.5, 1.0);
  label(b, atlas, k, 0, H + 2.1, -1.31, Math.PI, 10, 2.5, 1.0);
  tag(b, atlas, 'EAT', { bg: '#14070a', fg: '#ff4a3a' }, -18.1, 2.4, 0.08, 1.3, 0.55, 1.6);
  tag(b, atlas, 'PIE', { bg: '#07140c', fg: '#5aff8a' }, 18.1, 2.4, 0.08, 1.3, 0.55, 1.6);
  for (const [dx, z, col] of [[3, -1, red], [7, -6, 0x2e6da4], [3.5, -11, red]]) picnicTable(b, collide, L / 2 + dx, z, col);
  newsBoxes(b, -4.2, 0.55, 0); bench(b, 4.6, 0.6, 0);
  collide([-5.1, -3.3, 0.3, 0.8]); collide([3.7, 5.5, 0.3, 0.95]);
  dumpster(b, collide, -L / 2 - 3, -11);
  roofUnits(b, rnd, L, H);
}

function store(c) {
  const { b, atlas, s, rnd, collide } = c, L = s.bd, H = s.bh, hardware = s.name === 'Hometown Hardware';
  const main = hardware ? 0xa4271d : 0x1f7a4d, lit = [0.55, 0.45, 0.28, 0];
  shell(b, L, H, ['stucco', 0xe9ddc0], ['brick', 0xc0806a]);
  b.wall('paint', -L / 2, L / 2, H - 1.95, H - 0.4, 0.03, main);
  b.wall('brick', -L / 2, -16.5, 0, 1.1, 0.02, 0xc0806a); b.wall('brick', 16.5, L / 2, 0, 1.1, 0.02, 0xc0806a);
  sign(b, atlas, s.name, H - 1.18, 8.6, { z: 0.16 });
  for (const x of [-8.6, 8.6]) pane(b, x, 1.75, 13.4, 2.5, { glow: lit, mullions: 4, frame: 0x3a3e44 });
  door(b, 0, { w: 2.2, h: 2.7, color: 0x3a3e44, glow: lit, frame: 0x3a3e44, double: true });
  awning(b, -15.4, -1.8, 3.6, 1.25, [main, 0xf4efe4], 0.45);
  awning(b, 1.8, 15.4, 3.6, 1.25, [main, 0xf4efe4], 0.45);
  for (const x of [-22.5, 22.5]) pane(b, x, 2.0, 3.2, 1.3, { glow: [0.12, 0.1, 0.08, 0] });
  if (hardware) {
    tag(b, atlas, 'SALE', { bg: '#f2c32e', fg: '#8a1a12' }, -12.5, 2.4, 0.07, 1.9, 0.75);
    tag(b, atlas, 'KEYS CUT', { bg: '#1c1c1e', fg: '#fff4d6' }, 11.5, 2.4, 0.07, 2.4, 0.75);
    // lumber racks
    for (const [x, len] of [[18.5, 4.5], [23.6, 4]]) {
      for (let k = 0; k < 5; k++) b.box('wood', x + (rnd() - 0.5) * 0.3, 0.22 + k * 0.22, 0.95, len, 0.16, 1.1, [0xc9a06a, 0xb98a55, 0xd6b07a][k % 3]);
      collide([x - len / 2 - 0.1, x + len / 2 + 0.1, 0.35, 1.55]);
    }
    // plant tables
    for (const x of [-19, -23]) {
      b.box('wood', x, 0.55, 0.85, 3, 0.12, 0.9, WOOD);
      b.detail(() => {
        for (let u = -1.2; u <= 1.2; u += 0.48) {
          b.cyl('paint', x + u, 0.61, 0.85, 0.13, 0.17, 0.24, 0xb5653f, 6, { top: false });
          b.blob('leaf', x + u, 0.98, 0.85, 0.2, 0.2, 0.2, 0x5d8240, rnd, 0);
          if (rnd() < 0.5) b.blob('paint', x + u, 1.12, 0.92, 0.07, 0.06, 0.07, [0xd8433b, 0xe8b62c, 0x9b5cc4][Math.floor(rnd() * 3)], rnd, 0);
        }
        for (const u of [-1.35, 1.35]) b.box('paint', x + u, 0.26, 0.85, 0.1, 0.52, 0.8, DARK);
      });
      collide([x - 1.5, x + 1.5, 0.38, 1.32]);
    }
    // wheelbarrows by the door
    b.detail(() => {
      for (const x of [4.2, 5.8]) {
        b.box('metal', x, 0.62, 0.9, 0.9, 0.32, 1.0, x > 5 ? 0x2f5a3c : 0xa4271d);
        b.cyl('paint', x, 0, 1.3, 0.2, 0.2, 0.16, 0x1c1d20, 8);
        for (const t of [-0.35, 0.35]) b.box('paint', x + t, 0.28, 0.55, 0.06, 0.56, 0.06, DARK);
      }
    });
    collide([3.7, 6.3, 0.35, 1.5]);
  } else {
    tag(b, atlas, 'ATM', { bg: '#1f4a8a' }, -4.3, 2.2, 0.07, 1.2, 0.6, 0.8);
    tag(b, atlas, 'COFFEE', { bg: '#3a2416', fg: '#f5e6c4' }, -12, 2.4, 0.07, 2.4, 0.75, 0.6);
    tag(b, atlas, 'OPEN', { bg: '#081a10', fg: '#6aff9a' }, 3.7, 2.0, 0.09, 1.2, 0.5, 1.5);
    iceChest(b, atlas, collide, 17.4, 0.6);
    for (const [x, col] of [[20, 0xb3302a], [21.3, 0x2e6da4]]) vending(b, collide, x, 0.5, col);
    // propane cage
    b.detail(() => {
      for (let x = -20; x <= -17.4; x += 0.32) b.box('paint', x, 0.75, 1.0, 0.05, 1.5, 0.05, METAL);
      for (const y of [0.1, 1.5]) b.box('paint', -18.7, y, 1.0, 2.7, 0.07, 0.07, METAL);
      for (let x = -19.6; x <= -17.8; x += 0.6) b.cyl('paint', x, 0.1, 0.55, 0.22, 0.22, 0.6, 0xf2f2ee, 8);
    });
    b.box('paint', -18.7, 1.6, 0.6, 2.8, 0.1, 0.95, 0x2e6da4);
    collide([-20.1, -17.3, 0.15, 1.1]);
    newsBoxes(b, -23, 0.55, 0); collide([-24, -22, 0.3, 0.8]);
  }
  trashCan(b, -2.9, 0.6); collide([-3.25, -2.55, 0.25, 0.95]);
  dumpster(b, collide, -L / 2 - 3, -11);
  roofUnits(b, rnd, L, H);
}

function motel(c) {
  const { b, atlas, s, rnd, collide } = c, L = s.bd, H = s.bh, up = H / 2, teal = 0x2f6f73;
  shell(b, L, H, ['stucco', 0xe9d88f], ['stucco', 0xd9c77e], teal);
  let n = 0;
  for (let x = -L / 2 + 2.6; x < L / 2 - 1.8; x += 4.4) {
    if (Math.abs(x) < 6) continue;
    n++;
    for (let f = 0; f < 2; f++) {
      const y = f * up, h = Math.min(2.15, up - 0.45);
      b.wall('paint', x - 1.65, x - 0.45, y, y + h + 0.1, 0.02, TRIM);
      b.wall('paint', x - 1.55, x - 0.55, y + 0.03, y + h, 0.04, teal);
      b.detail(() => b.box('paint', x - 0.72, y + 1.05, 0.08, 0.08, 0.08, 0.06, METAL));
      label(b, atlas, atlas.number(`${(f + 1) * 100 + n}`), x - 1.05, y + h - 0.35, 0.06, 0, 0.46, 0.23);
      const r = rnd();
      pane(b, x + 0.8, y + h - 0.75, 1.8, 1.15, { glow: r < 0.4 ? [1.0, 0.6, 0.25, 0] : r < 0.5 ? [0.25, 0.45, 1.0, 0.7] : OFF, mullions: 1 });
      // walkway lamp by each door
      b.wall('glass', x - 0.33, x - 0.21, y + h - 0.2, y + h, 0.06, 0x8a8f96, { glow: [1.6, 1.1, 0.5, 0] });
      if (f === 0) b.light(x - 0.27, y + h - 0.1, 0.45, { nz: 1, r: 4.5, i: 0.7, color: 0xffbf6a });
    }
  }
  // upper walkway, roof overhang, posts and stairs
  b.box('concrete', 0, up - 0.09, 0.82, L + 0.2, 0.18, 1.64, CONCRETE, { bottom: true });
  b.box('paint', 0, H - 0.3, 0.9, L + 0.3, 0.16, 1.8, teal, { bottom: true });
  for (let x = -L / 2 + 0.4; x <= L / 2 - 0.3; x += (L - 0.8) / 13) {   // odd count: none in front of the office
    b.box('paint', x, (H - 0.35) / 2, 1.55, 0.12, H - 0.35, 0.12, TRIM);
    collide([x - 0.1, x + 0.1, 1.45, 1.65]);
  }
  b.box('paint', 0, up + 1.0, 1.55, L, 0.07, 0.07, TRIM);
  b.detail(() => { for (let x = -L / 2 + 0.6; x < L / 2 - 0.5; x += 0.3) b.slat('paint', x, up + 0.5, 1.55, 0.05, 0.98, TRIM); });
  for (const side of [-1, 1]) {
    const steps = 11;
    for (let i = 0; i < steps; i++) {
      const x = side * (L / 2 + 0.3 + (steps - 1 - i) * 0.32);
      b.box('concrete', x, ((i + 1) * up) / steps - 0.09, 0.85, 0.34, 0.18, 1.3, CONCRETE, { bottom: true });
    }
    b.quad2('paint', [side * (L / 2 + 3.6), 0.9, 1.52], [side * (L / 2 + 0.1), up + 0.9, 1.52], [side * (L / 2 + 0.1), up + 1.0, 1.52], [side * (L / 2 + 3.6), 1.0, 1.52], TRIM);
    collide([Math.min(side * (L / 2 + 0.1), side * (L / 2 + 3.7)), Math.max(side * (L / 2 + 0.1), side * (L / 2 + 3.7)), 0.15, 1.6]);
  }
  // the office in the middle
  pane(b, -2.6, 1.55, 4.2, 2.0, { glow: [0.75, 0.55, 0.3, 0], mullions: 2, frame: teal });
  door(b, 1.2, { w: 1.3, h: Math.min(2.4, up - 0.3), color: teal, glow: [0.7, 0.5, 0.28, 0] });
  tag(b, atlas, 'OFFICE', { bg: '#1b1a3a', fg: '#ffe36e' }, 3.7, 1.9, 0.07, 1.5, 0.55, 0.9);
  vending(b, collide, -L / 2 + 0.9, 0.5, 0xb3302a);
  iceChest(b, atlas, collide, 5.4, 0.55);
  dumpster(b, collide, -L / 2 - 3, -12);
  roofUnits(b, rnd, L, H);
}

function apartment(c) {
  const { b, atlas, s, rnd, collide } = c, L = s.bd, H = s.bh;
  const floors = Math.max(3, Math.floor(H / 3.3)), fh = H / floors;
  const wall = s.color, trim = 0xf0ece0;
  shell(b, L, H, ['stucco', wall], ['stucco', wall], 0x55483c);
  b.wall('brick', -L / 2, L / 2, 0, fh, 0.02, 0xb07a68);
  for (let f = 1; f < floors; f++) b.box('paint', 0, f * fh, 0.05, L, 0.14, 0.1, trim);
  const night = () => { const r = rnd(); return r < 0.34 ? [0.95, 0.58, 0.24, 0] : r < 0.42 ? [0.25, 0.45, 1.0, 0.65] : OFF; };
  const bays = 11, step = (L - 4) / bays;
  for (let k = 0; k < bays; k++) {
    const x = -L / 2 + 2 + step * (k + 0.5), balcony = k % 2 === 0;
    for (let f = 0; f < floors; f++) {
      const y = f * fh;
      if (f === 0 && Math.abs(x) < 5) continue;                      // the entrance
      if (f > 0 && balcony) {
        pane(b, x, y + 1.25, 2.0, 2.2, { z: 0.02, glow: night(), mullions: 1 });
        b.box('concrete', x, y + 0.06, 0.62, 3.0, 0.14, 1.24, CONCRETE, { bottom: true });
        b.box('paint', x, y + 1.08, 1.2, 3.0, 0.07, 0.07, DARK);
        for (const u of [-1.47, 1.47]) b.box('paint', x + u, y + 1.08, 0.62, 0.07, 0.07, 1.2, DARK);
        b.detail(() => {
          for (let u = -1.4; u <= 1.41; u += 0.2) b.slat('paint', x + u, y + 0.6, 1.2, 0.035, 0.94, DARK);
          if (rnd() < 0.35) b.blob('leaf', x + (rnd() - 0.5) * 2, y + 0.4, 0.95, 0.25, 0.3, 0.2, 0x5d8240, rnd, 0);
        });
      } else pane(b, x, y + fh * 0.55, 1.9, Math.min(1.5, fh - 1.4), { glow: night(), mullions: 1 });
    }
  }
  for (const side of ['left', 'right']) onSide(b, L, side, () => {
    for (let f = 0; f < floors; f++) for (const x of [-3.6, 3.6]) pane(b, x, f * fh + fh * 0.55, 1.4, 1.3, { glow: night() });
  });
  onSide(b, L, 'back', () => {
    for (let f = 0; f < floors; f++) for (let x = -L / 2 + 4; x < L / 2 - 2; x += 6) pane(b, x, f * fh + fh * 0.55, 1.4, 1.3, { glow: night() });
  });
  // entrance: glass doors under a canopy, the name above it
  pane(b, -3.1, 1.6, 2.4, 2.4, { glow: [0.7, 0.55, 0.32, 0], mullions: 1, frame: DARK });
  pane(b, 3.1, 1.6, 2.4, 2.4, { glow: [0.7, 0.55, 0.32, 0], mullions: 1, frame: DARK });
  door(b, 0, { w: 2.2, h: 2.7, color: DARK, glow: [0.8, 0.6, 0.34, 0], double: true });
  b.box('paint', 0, 3.0, 1.1, 6.4, 0.2, 2.2, 0x55483c, { bottom: true });
  for (const x of [-3.0, 3.0]) { b.box('paint', x, 1.5, 2.05, 0.14, 3.0, 0.14, DARK); collide([x - 0.12, x + 0.12, 1.93, 2.17]); }
  sign(b, atlas, s.name, fh + 0.35, 5.6, { z: 0.2, glow: 0.7 });
  for (const x of [-20, -12.5, 12.5, 20]) planter(b, rnd, collide, x, 0.6, 4);
  b.detail(() => { for (let k = 0; k < 6; k++) b.box('metal', 4.9 + k * 0.34, 1.35, 0.1, 0.3, 0.42, 0.14, 0x8b9096); });
  bikeRack(b, -L / 2 + 1, 0.9);
  dumpster(b, collide, -L / 2 - 3, -12);
  roofUnits(b, rnd, L, H);
}

function gym(c) {
  const { b, atlas, s, rnd, collide } = c, L = s.bd, H = s.bh, lit = [0.42, 0.46, 0.55, 0];
  shell(b, L, H, ['metal', 0x6a6d74], ['metal', 0x5c5f66], 0xe0a81c);
  b.wall('paint', -L / 2, L / 2, 4.45, 4.8, 0.02, 0xe0a81c);
  for (const x of [-11, 11]) pane(b, x, 2.3, 17, 3.7, { glow: lit, mullions: 7, frame: DARK });
  door(b, 0, { w: 2.2, h: 2.8, color: DARK, glow: lit, frame: 0xe0a81c, double: true });
  sign(b, atlas, s.name, H - 0.95, 7, { glow: 1.0 });
  // a giant dumbbell on the roof
  b.box('metal', 0, H + 1.15, -0.8, 5.4, 0.28, 0.28, 0xb8bcc2);
  for (const side of [-1, 1]) {
    b.box('paint', side * 2.3, H + 1.15, -0.8, 0.45, 1.75, 1.2, 0x26272a, { bottom: true });
    b.box('paint', side * 2.85, H + 1.15, -0.8, 0.4, 1.2, 0.85, 0x26272a, { bottom: true });
    b.box('paint', side * 1.4, H + 0.35, -0.8, 0.14, 1.4, 0.14, DARK);
  }
  tag(b, atlas, '24/7 KEY ACCESS', { bg: '#1c1c1e', fg: '#ffc21a' }, 23, 2.2, 0.07, 3.6, 0.9, 0.6);
  bikeRack(b, -24, 0.9);
  bench(b, 4.6, 0.6, 0); collide([3.7, 5.5, 0.3, 0.95]);
  trashCan(b, -2.9, 0.6); collide([-3.25, -2.55, 0.25, 0.95]);
  dumpster(b, collide, -L / 2 - 3, -11);
  roofUnits(b, rnd, L, H);
}

// A roll-up door with its slats.
function rollUp(b, x, w, y0, h, color = 0xd8d9da) {
  b.wall('paint', x - w / 2 - 0.16, x + w / 2 + 0.16, y0, y0 + h + 0.18, 0.02, DARK);
  b.wall('metal', x - w / 2, x + w / 2, y0 + 0.02, y0 + h, 0.04, color);
  b.detail(() => { for (let y = y0 + 0.3; y < y0 + h - 0.1; y += 0.3) b.wall('paint', x - w / 2, x + w / 2, y, y + 0.03, 0.05, 0x8d8f92); });
}
// A stack of tyres.
function tyres(b, x, z, n) {
  for (let i = 0; i < n; i++) b.cyl('paint', x, i * 0.27, z, 0.42, 0.42, 0.25, 0x1d1e21, 9);
}
function barrel(b, x, z, color) { b.cyl('metal', x, 0, z, 0.34, 0.34, 0.95, color, 9); }
// Stacked goods on a pallet.
function pallet(b, rnd, x, z, color) {
  b.box('wood', x, 0.09, z, 1.35, 0.16, 1.1, WOOD);
  const n = 1 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) b.box('paint', x + (rnd() - 0.5) * 0.1, 0.46 + i * 0.56, z, 1.15, 0.54, 0.95, color);
}

const WORK = {
  'Hendrix Auto Body'(c) {
    const { b, atlas, s, rnd, collide } = c, L = s.bd, H = s.bh;
    shell(b, L, H, ['metal', 0xa9adb3], ['metal', 0x969aa1], 0xb3302a);
    b.wall('paint', -L / 2, L / 2, 0, 0.7, 0.02, 0xb3302a);
    for (const x of [8.6, 14.4, 20.2]) rollUp(b, x, 4.4, 0, 3.7);
    sign(b, atlas, s.name, H - 1.6, 9, { glow: 0.7 });
    pane(b, -5.2, 1.7, 4.4, 1.8, { glow: [0.1, 0.09, 0.07, 0], mullions: 2, frame: DARK });
    door(b, 0, { w: 1.4, color: 0xb3302a });
    tag(b, atlas, 'OFFICE', { bg: '#1c1c1e', fg: '#fff' }, -3.4, 3.0, 0.07, 1.6, 0.55);
    tag(b, atlas, 'FREE ESTIMATES', { bg: '#f2c32e', fg: '#1c1c1e' }, -17, 2.3, 0.07, 6, 1.0);
    for (const [x, n] of [[-22.5, 4], [-23.5, 3], [-22.9, 2]]) tyres(b, x, x === -22.9 ? 1.6 : 0.75, n);
    collide([-24, -22, 0.3, 2.05]);
    barrel(b, 24, 0.7, 0x2e6da4); barrel(b, 24.8, 0.8, 0xb3302a); collide([23.6, 25.2, 0.35, 1.15]);
    b.detail(() => {   // a bumper and a door panel waiting for paint
      b.box('metal', -13, 0.45, 0.35, 2.2, 0.45, 0.25, 0x8a8f96);
      b.box('paint', -10.6, 0.65, 0.2, 1.2, 1.25, 0.09, 0x2f5f9e);
    });
    collide([-14.2, -9.9, 0.1, 0.55]);
  },
  'Tri-County Warehouse'(c) {
    const { b, atlas, s, rnd, collide } = c, L = s.bd, H = s.bh;
    shell(b, L, H, ['metal', 0xc2ac86], ['metal', 0xae9a77], 0x3c4a52);
    for (const [i, x] of [-20, -10.5, 10.5, 20].entries()) {
      b.box('concrete', x, 0.45, 0.7, 4.6, 0.9, 1.4, CONCRETE);
      for (const u of [-1.5, 1.5]) b.box('paint', x + u, 0.65, 1.46, 0.35, 0.5, 0.14, 0x1c1d20);
      rollUp(b, x, 3.6, 0.9, 3.2);
      label(b, atlas, atlas.number(`DOCK ${i + 1}`), x, 4.6, 0.06, 0, 1.3, 0.65);
      collide([x - 2.35, x + 2.35, 0, 1.55]);
    }
    for (let x = -23; x <= 23; x += 5.75) if (Math.abs(x) > 6) pane(b, x, H - 1.1, 3.2, 0.8, { glow: [0.1, 0.1, 0.09, 0], mullions: 3, frame: DARK });
    sign(b, atlas, s.name, H - 1.55, 8.4, { glow: 0.6 });
    door(b, 0, { w: 1.4, color: 0x3c4a52 });
    b.quad('metal', [-1.5, 2.8, 1.1], [1.5, 2.8, 1.1], [1.5, 3.1, 0.02], [-1.5, 3.1, 0.02], 0x3c4a52);
    for (const [x, z] of [[-25.6, 0.9], [-27, 0.9], [25.6, 0.9], [27, 0.9]]) pallet(b, rnd, x, z, rnd() < 0.5 ? 0xb89a6a : 0x8d99a3);
    collide([-27.8, -24.8, 0.3, 1.5]); collide([24.8, 27.8, 0.3, 1.5]);
  },
  'Mercy Clinic'(c) {
    const { b, atlas, s, rnd, collide } = c, L = s.bd, H = s.bh, blue = 0x1d5f9e, lit = [0.45, 0.55, 0.62, 0];
    shell(b, L, H, ['stucco', 0xf1f4f5], ['stucco', 0xe2e8ea], blue);
    b.wall('paint', -L / 2, L / 2, 0, 0.6, 0.02, 0x8fa4b4);
    for (const y of [1.9, H - 1.9]) for (const x of [-15.5, 15.5]) pane(b, x, y, 20, 1.5, { glow: y < 3 ? [0.3, 0.36, 0.4, 0] : [0.08, 0.1, 0.12, 0], mullions: 9, frame: 0x6f8798 });
    door(b, 0, { w: 2.6, h: 2.8, color: 0x8fa4b4, glow: lit, double: true });
    b.box('paint', 0, 3.25, 1.2, 6, 0.32, 2.4, blue, { bottom: true });
    for (const x of [-2.8, 2.8]) { b.box('paint', x, 1.55, 2.2, 0.16, 3.1, 0.16, METAL); collide([x - 0.12, x + 0.12, 2.08, 2.32]); }
    for (const x of [-4.4, 4.4]) {   // the clinic's blue plus
      b.wall('paint', x - 0.2, x + 0.2, H - 1.8, H - 0.6, 0.05, blue);
      b.wall('paint', x - 0.6, x + 0.6, H - 1.4, H - 1.0, 0.051, blue);
    }
    sign(b, atlas, s.name, H - 1.15, 7, { glow: 0.9 });
    for (const x of [-10, 10]) planter(b, rnd, collide, x, 0.6, 5);
    bench(b, -5.2, 0.6, 0); collide([-6.1, -4.3, 0.3, 0.95]);
    trashCan(b, 4.6, 0.6); collide([4.25, 4.95, 0.25, 0.95]);
  },
  'Valley Feed & Supply'(c) {
    const { b, atlas, s, rnd, collide } = c, L = s.bd, H = s.bh, red = 0x9c4432;
    shell(b, L, H, ['wood', red], ['wood', 0x8a3c2c], TRIM);
    // false front over the door
    b.wall('wood', -9, 9, H, H + 2.1, 0.001, red);
    b.quad('wood', [9, H, -0.2], [-9, H, -0.2], [-9, H + 2.1, -0.2], [9, H + 2.1, -0.2], 0x6e3024);
    b.box('paint', 0, H + 2.2, -0.1, 18.3, 0.22, 0.32, TRIM, { bottom: true });
    for (const x of [-9, 9]) b.box('paint', x, H + 1.05, -0.1, 0.22, 2.1, 0.3, TRIM);
    sign(b, atlas, s.name, H + 0.85, 8, { glow: 0.5 });
    for (const x of [-10, 10]) {   // sliding barn doors with white bracing
      b.box('paint', x, 4.05, 0.12, 6.4, 0.14, 0.14, DARK);
      b.wall('wood', x - 2.3, x + 2.3, 0, 3.9, 0.04, 0x7a3425);
      for (const u of [-2.25, 0, 2.25]) b.wall('paint', x + u - 0.09, x + u + 0.09, 0, 3.9, 0.055, TRIM);
      for (const y of [0.1, 3.8]) b.wall('paint', x - 2.3, x + 2.3, y - 0.09, y + 0.09, 0.056, TRIM);
      for (const u of [-1.12, 1.12]) for (const dir of [-1, 1]) {
        b.quad('paint', [x + u - dir * 1.05 - 0.09, 0.2, 0.06], [x + u - dir * 1.05 + 0.09, 0.2, 0.06], [x + u + dir * 1.05 + 0.09, 3.7, 0.06], [x + u + dir * 1.05 - 0.09, 3.7, 0.06], TRIM);
      }
    }
    door(b, 0, { w: 1.6, color: 0x4a2c1c });
    for (const x of [-22, -17, 17, 22]) pane(b, x, 2.4, 2.2, 1.4, { glow: [0.12, 0.09, 0.05, 0], mullions: 1 });
    for (let k = 0; k < 14; k++) {   // feed sacks
      const col = k % 3 === 0 ? 0xd8cbb0 : 0xc9b48a;
      b.box('paint', -21.5 + (k % 5) * 0.85 + (rnd() - 0.5) * 0.1, 0.14 + Math.floor(k / 5) * 0.27, 0.85, 0.75, 0.26, 1.0, col);
    }
    collide([-22, -17.6, 0.3, 1.4]);
    for (const [x, y] of [[17.6, 0.35], [19, 0.35], [20.4, 0.35], [18.3, 1.02], [19.7, 1.02]]) b.box('wood', x, y, 0.9, 1.3, 0.66, 0.8, 0xd6b24a);   // hay bales
    collide([16.9, 21.1, 0.45, 1.35]);
    b.box('metal', 6, 0.35, 1.0, 2.4, 0.5, 0.8, 0x8b9096); collide([4.8, 7.2, 0.55, 1.45]);
  },
  'Sunrise Plastics'(c) {
    const { b, atlas, s, rnd, collide } = c, L = s.bd, H = s.bh;
    shell(b, L, H, ['metal', 0x6f93b5], ['metal', 0x62839f], 0xf2b83a);
    b.wall('paint', -L / 2, L / 2, H - 0.75, H - 0.45, 0.02, 0xf2b83a);
    for (let x = -23; x <= 23; x += 5.75) pane(b, x, H - 2.3, 4.2, 1.0, { glow: [0.35, 0.4, 0.42, 0], mullions: 4, frame: DARK });
    for (const x of [-17, 17]) rollUp(b, x, 4.2, 0, 3.6);
    pane(b, -5, 1.7, 3.6, 1.7, { glow: [0.12, 0.11, 0.09, 0], mullions: 2, frame: DARK });
    door(b, 0, { w: 1.5, color: 0x2c5878 });
    sign(b, atlas, s.name, 3.95, 6.4, { glow: 0.7 });
    for (const z of [-3.4, -8.6]) {   // resin silos
      const x = L / 2 + 3.4;
      b.cyl('metal', x, 0.6, z, 2.1, 2.1, 8, 0xd6dade, 12);
      b.cyl('paint', x, 8.6, z, 2.1, 0.4, 1.0, 0xb8bcc2, 12);
      for (const [u, v] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) b.box('paint', x + u, 0.35, z + v, 0.2, 0.75, 0.2, DARK);
      collide([x - 2.15, x + 2.15, z - 2.15, z + 2.15]);
    }
    for (const z of [-4, -10]) b.box('metal', 6, H + 0.35, z, 30, 0.45, 0.45, 0xc9ced4);
    for (const x of [22.4, 23.3, 24.2]) barrel(b, x, 0.6, 0x2e6da4);
    collide([22, 24.6, 0.25, 0.95]);
  },
};

// Other towns' businesses built on the same plans.
WORK['Miller Grain Co.'] = WORK['Sunrise Plastics'];      // the bins suit a grain dealer
WORK['Grove Auto Body'] = WORK['Hendrix Auto Body'];
WORK['Westfield Clinic'] = WORK['Mercy Clinic'];

function work(c) {
  (WORK[c.s.name] || WORK['Tri-County Warehouse'])(c);
  roofUnits(c.b, c.rnd, c.s.bd, c.s.bh);
  dumpster(c.b, c.collide, -c.s.bd / 2 - 3, -11);
}

// ---------------- The lot ----------------
// Wheel stops, lamp posts, the roadside sign and corner planters.
function lot(c) {
  const { b, atlas, s, rnd, collide } = c;
  for (let z = s.cz - 27; z <= s.cz + 27; z += 3.4) {
    if (Math.abs(z - s.cz) < 3) continue;
    b.ground(() => b.box('concrete', s.inward * (z - s.cz), 0.09, 3.55, 1.7, 0.13, 0.26, 0xd6d0bc));
  }
  for (const x of [-31, 31]) {
    const z = 6.5;
    b.cyl('paint', x, 0, z, 0.14, 0.09, 6.2, 0x6d7378, 6, { top: false });
    b.box('paint', x, 6.27, z, 0.75, 0.2, 0.5, DARK, { bottom: true });
    b.quad('glass', [x - 0.3, 6.15, z - 0.2], [x + 0.3, 6.15, z - 0.2], [x + 0.3, 6.15, z + 0.2], [x - 0.3, 6.15, z + 0.2], 0xb8bcc2, { glow: [2.4, 2.0, 1.3, 0] });
    b.quad('pool', [x - 8, 0.085, z + 8], [x + 8, 0.085, z + 8], [x + 8, 0.085, z - 8], [x - 8, 0.085, z - 8], 0xffffff, { uvs: [[0, 0], [1, 0], [1, 1], [0, 1]] });
    b.light(x, 5.9, z, { r: 17, i: 1.2, color: 0xffe9c4 });
    collide([x - 0.2, x + 0.2, z - 0.2, z + 0.2]);
  }
  // the roadside sign on the post world.js collides with
  const px = -26 * s.inward, pz = FRONT - 2.5, k = boardKey(atlas, s.name);
  b.box('paint', px, 2.1, pz, 0.32, 4.2, 0.32, 0x55585e);
  b.box('paint', px, 5.0, pz, 6.3, 1.72, 0.2, DARK, { bottom: true });
  b.light(px, 4.4, pz, { r: 8, i: 0.55, color: s.kind === 'motel' ? 0xff8a8a : 0xffe2b8 });
  label(b, atlas, k, px, 5.0, pz + 0.11, 0, 6.1, 1.525, 1.0);
  label(b, atlas, k, px, 5.0, pz - 0.11, Math.PI, 6.1, 1.525, 1.0);
  if (s.kind === 'motel') {
    const v = atlas.tag('VACANCY', { bg: '#14070a', fg: '#ff5a6a' }, 256, 64);
    b.box('paint', px, 3.75, pz, 3.2, 0.82, 0.18, DARK, { bottom: true });
    label(b, atlas, v, px, 3.75, pz + 0.1, 0, 3.0, 0.75, 1.7);
    label(b, atlas, v, px, 3.75, pz - 0.1, Math.PI, 3.0, 0.75, 1.7);
  }
  for (const x of [-31.5, 31.5]) planter(b, rnd, collide, x, 16.6, 3);
}

const TRADES = { bar, diner, store, motel, apartment, gym, work };

// ---------------- Entry ----------------
// s: a record from world.shops. collide([x0, x1, z0, z1]) takes shop-frame footprints.
export function buildShop(b, atlas, s, rnd, collide) {
  b.frame(s.frontX + s.inward * FRONT, s.cz, -s.inward * Math.PI / 2);
  const c = { b, atlas, s, rnd, collide };
  (TRADES[s.kind] || work)(c);
  lot(c);
  b.frame();
}
