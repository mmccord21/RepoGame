// Big Rick's yard: a face for the office, the gate sign, floodlights and the clutter in the corners.
// world.js owns the fence, the office block, the parking spots and the yard's place record; nothing
// here goes near the parking rows or the lane in from the gate.
import { label } from './signs.js';

const DARK = 0x2f3338, TRIM = 0xf3f0e8, GLASS = 0x2b3b4c, METAL = 0x9aa0a6, WOOD = 0x8a6a4c, RICK = 0xf2b134;

// yard: { x0, x1, z0, z1, gate, office: { x, z, w, h, d } }. collide([minX, maxX, minZ, maxZ]) in world terms.
export function buildImpound(b, atlas, yard, rnd, collide) {
  const { x0, x1, z0, z1, gate, office: o } = yard;
  const cz = (z0 + z1) / 2;
  const window = (x, y, w, h, glow) => {
    b.wall('paint', x - w / 2 - 0.12, x + w / 2 + 0.12, y - h / 2 - 0.12, y + h / 2 + 0.12, 0.02, TRIM);
    b.wall('glass', x - w / 2, x + w / 2, y - h / 2, y + h / 2, 0.04, GLASS, { glow });
    b.detail(() => b.wall('paint', x - 0.04, x + 0.04, y - h / 2, y + h / 2, 0.055, TRIM));
  };

  // the office: door and counter window on the east face, where you pull up
  b.frame(o.x + o.w / 2, o.z, Math.PI / 2);
  window(2.2, 2.0, 3.4, 1.4, [0.9, 0.65, 0.3, 0]);
  b.wall('paint', -3.6, -2.0, 0, 2.55, 0.02, TRIM);
  b.wall('paint', -3.45, -2.15, 0.05, 2.4, 0.045, 0x5a3a24);
  b.wall('glass', -3.25, -2.35, 1.2, 2.1, 0.065, GLASS, { glow: [0.6, 0.45, 0.2, 0] });
  for (const x of [-2.8, 2.2]) b.light(x, 1.9, 0.8, { nz: 1, r: 6, i: 0.8, color: 0xffbd6e });   // door and counter window
  label(b, atlas, atlas.tag('OFFICE', { bg: '#1a1408', fg: '#f2b134' }, 192, 64), 0, 3.6, 0.06, 0, 2.6, 0.87, 0.9);
  b.box('metal', 4.2, 1.9, 0.25, 0.9, 0.7, 0.5, 0xc4c8cc, { bottom: true });
  b.frame(o.x, o.z + o.d / 2, 0);
  for (const x of [-3.6, 2.4]) window(x, 2.1, 2.6, 1.3, [0.3, 0.22, 0.1, 0]);
  b.frame();

  // a flag on the roof
  const fx = o.x - 4.5, fz = o.z;
  b.cyl('paint', fx, o.h + 0.4, fz, 0.07, 0.05, 4.2, METAL, 6);
  const seg = 6, fw = 2.6, top = o.h + 4.5, bot = top - 1.4;
  for (let i = 0; i < seg; i++) {
    const a = fx + 0.06 + (i * fw) / seg, c = a + fw / seg, sa = (i / seg) * 0.28, sc = ((i + 1) / seg) * 0.28;
    b.quad2('paint', [a, bot, fz], [c, bot, fz], [c, top, fz], [a, top, fz], i < 2 ? 0x1f3d6b : RICK, { sway: [sa, sc, sc, sa] });
  }

  // the gate sign, readable from the street and from inside the yard
  const sz = cz - gate / 2 - 6, k = atlas.board("Big Rick's Towing & Impound", { bg: '#b88322', fg: '#1a1408', border: '#1a1408', sub: '24 HOUR TOWING  ·  RELEASES AT OFFICE' });
  b.box('paint', x1 + 0.1, 4.2, sz, 0.24, 2.72, 10.3, DARK, { bottom: true });
  label(b, atlas, k, x1 + 0.23, 4.2, sz, Math.PI / 2, 10, 2.5, 0.85);
  label(b, atlas, k, x1 - 0.03, 4.2, sz, -Math.PI / 2, 10, 2.5, 0.85);

  // floodlights in three corners
  for (const [x, z] of [[x1 - 3, z1 - 3], [x0 + 3, z1 - 3], [x1 - 3, z0 + 3]]) {
    b.cyl('paint', x, 0, z, 0.16, 0.1, 7.2, 0x6d7378, 6, { top: false });
    b.box('paint', x, 7.3, z, 0.9, 0.35, 0.5, DARK, { bottom: true });
    b.quad('glass', [x - 0.35, 7.11, z - 0.2], [x + 0.35, 7.11, z - 0.2], [x + 0.35, 7.11, z + 0.2], [x - 0.35, 7.11, z + 0.2], 0xb8bcc2, { glow: [2.6, 2.2, 1.5, 0] });
    b.quad('pool', [x - 11, 0.09, z + 11], [x + 11, 0.09, z + 11], [x + 11, 0.09, z - 11], [x - 11, 0.09, z - 11], 0xffffff, { uvs: [[0, 0], [1, 0], [1, 1], [0, 1]] });
    b.light(x, 7.0, z, { r: 23, i: 1.35, color: 0xfff0d4 });
    collide([x - 0.22, x + 0.22, z - 0.22, z + 0.22]);
  }

  // a shipping container, tyre stacks, drums and scrap, all in the two east corners
  const box = { x: x1 - 8, z: z0 + 4.2, w: 6.2, d: 2.5 };
  b.box('metal', box.x, 1.3, box.z, box.w, 2.6, box.d, 0xa4492f);
  b.box('paint', box.x, 2.64, box.z, box.w + 0.06, 0.08, box.d + 0.06, DARK);
  b.detail(() => { for (const u of [-0.9, 0, 0.9]) b.box('paint', box.x + box.w / 2 + 0.03, 1.3, box.z + u * 0.9, 0.05, 2.4, 0.07, DARK); });
  collide([box.x - box.w / 2 - 0.05, box.x + box.w / 2 + 0.1, box.z - box.d / 2 - 0.05, box.z + box.d / 2 + 0.05]);
  for (const [x, z, n] of [[x1 - 4, z0 + 10, 5], [x1 - 5, z0 + 10.3, 3], [x1 - 4.4, z0 + 11.2, 2]]) {
    for (let i = 0; i < n; i++) b.cyl('paint', x, i * 0.27, z, 0.44, 0.44, 0.25, 0x1d1e21, 10);
  }
  collide([x1 - 5.5, x1 - 3.5, z0 + 9.5, z0 + 11.7]);
  for (let i = 0; i < 6; i++) {
    b.cyl('metal', x1 - 9 + (i % 3) * 0.8, 0, z1 - 5 + Math.floor(i / 3) * 0.8, 0.34, 0.34, 0.95, [0x2e6da4, 0xb3302a, 0x4a5a4e][Math.floor(rnd() * 3)], 9);
  }
  collide([x1 - 9.4, x1 - 7, z1 - 5.4, z1 - 3.8]);
  b.detail(() => {   // bumpers and panels nobody came back for
    for (let i = 0; i < 9; i++) {
      b.box(rnd() < 0.5 ? 'metal' : 'paint', x1 - 14 + rnd() * 2.4, 0.12 + i * 0.07, z1 - 4 + rnd() * 1.2, 1.2 + rnd(), 0.1, 0.35, [0x8a8f96, 0x2f5f9e, 0x9c4f41, 0xcfd2d6][Math.floor(rnd() * 4)]);
    }
    for (let k = 0; k < 4; k++) b.box('wood', x1 - 15.5, 0.1 + k * 0.17, z0 + 5, 1.3, 0.15, 1.1, WOOD);
  });
  collide([x1 - 14.8, x1 - 10.6, z1 - 4.6, z1 - 2.4]);
  collide([x1 - 16.2, x1 - 14.8, z0 + 4.4, z0 + 5.6]);
}
