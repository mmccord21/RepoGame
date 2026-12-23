// The boats: lofted hulls with decks, cockpits, seats, consoles, windscreens, rails and motors.
// Bow points +Z, waterline at y = 0. Four repo types (bass, bowrider, pontoon, cruiser) and the lake patrol.
// Geometry comes out in buckets (see boatkit.js) so lake.js can merge a whole pier into a few draws.
import * as THREE from 'three';
import { Kit, SURF, matrix, meshes, merge, textWidth, shadeGeometry } from './boatkit.js';

// Hull lines. stern/bow = sheer height, chine = chine height aft, p = bow fullness, rake = stem rake,
// gw = gunwale width.
const HULLS = {
  bass:     { L: 5.6, W: 2.3, stern: 0.46, bow: 0.57, draft: 0.26, chine: -0.08, p: 2.7, transom: 0.93, rake: 0.5,  gw: 0.11 },
  bowrider: { L: 6.4, W: 2.5, stern: 0.66, bow: 0.82, draft: 0.38, chine: -0.04, p: 2.1, transom: 0.94, rake: 0.65, gw: 0.17 },
  cruiser:  { L: 9.0, W: 3.1, stern: 0.98, bow: 1.36, draft: 0.5,  chine: 0.04,  p: 2.0, transom: 0.92, rake: 0.95, gw: 0.2 },
  patrol:   { L: 7.0, W: 2.6, stern: 0.66, bow: 0.92, draft: 0.4,  chine: -0.02, p: 2.2, transom: 0.95, rake: 0.7,  gw: 0.2 },
  pontoon:  { L: 7.2, W: 2.6 },
};

const WHITE = 0xc6c4bc, CREAM = 0xbdb49c, BLACK = 0x17181b, DARK = 0x24262b, STEEL = 0xc9cdd2,
  ALU = 0xaeb3b9, RUBBER = 0x1d1e21, TEAK = 0x9a6c42, GLASS = 0x2b4352, WARM = 0x2c2416;

const lum = (c) => { const k = new THREE.Color(c); return k.r * 0.21 + k.g * 0.72 + k.b * 0.07; };
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, t) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };

// Stripe and accent colours that show up against the hull colour.
function livery(color) {
  const c = new THREE.Color(color).getHex();
  const light = lum(color) > 0.35;
  const accent = { 0xb3261e: 0xe4e2da, 0x1d2c52: 0xc3342a, 0x1a1a1a: 0xc3342a, 0x1f7f7a: 0xe4e2da, 0xb8bcc2: 0x1d2c52 }[c]
    ?? (light ? 0x1e3a63 : 0xe4e2da);
  return { main: color, accent, light, ink: light ? 0x14181f : 0xf0ede4 };
}

// ---------------- Hull shape ----------------
function shape(h) {
  const hw = h.W / 2;
  const beam = (u) => hw * (u < 0.5 ? lerp(h.transom, 1, Math.sin(u * Math.PI)) : Math.max(0, 1 - ((u - 0.5) / 0.5) ** h.p));
  const sheer = (u) => lerp(h.stern, h.bow, u * u);
  const keel = (u) => (u < 0.62 ? -h.draft : lerp(-h.draft, sheer(u) * 0.2, ((u - 0.62) / 0.38) ** 2));
  const chineY = (u) => lerp(h.chine, Math.max(h.chine, sheer(u) * 0.46), smooth(0.55, 1, u));
  const chineB = (u) => beam(u) * (0.91 - 0.32 * smooth(0.45, 1, u));
  const zAt = (u, y) => {
    const k = Math.min(1, Math.max(0, (y - keel(u)) / (sheer(u) - keel(u))));
    return -h.L / 2 + u * (h.L - h.rake * (1 - k));
  };
  // topsides: t = 0 at the chine, 1 at the sheer. Rounded aft, flared at the bow.
  const side = (u, t, s = 1, out = 0) => {
    const y = lerp(chineY(u), sheer(u), t), cb = chineB(u);
    const x = cb + (beam(u) - cb) * Math.max(0, t) ** lerp(0.55, 1.5, smooth(0.5, 1, u));
    return [s * (x + out), y, zAt(u, y)];
  };
  const xAtY = (u, y) => side(u, (y - chineY(u)) / (sheer(u) - chineY(u)))[0];
  const uAt = (z, t) => {      // station whose topside is at length z
    let u = (z + h.L / 2) / h.L;
    for (let i = 0; i < 3; i++) u = Math.min(1, Math.max(0, u + (z - side(u, t)[2]) / h.L));
    return u;
  };
  return { ...h, beam, sheer, keel, chineY, chineB, zAt, side, xAtY, uAt };
}

// Stations along the hull: closer together toward the bow, plus any segment joints.
function stations(joints = [], n = 16) {
  const set = new Set(joints);
  for (let i = 0; i <= n; i++) set.add(1 - (1 - i / n) ** 1.45);
  return [...set].sort((a, b) => a - b).filter((u, i, all) => !i || u - all[i - 1] > 0.012 || joints.includes(u));
}

// Topsides, bottom and transom. `bands(u)` returns the stripe edges (t values, ascending).
function hullSkin(k, sh, us, { colors, bands, bottom = 0x23262b, surf = SURF.gelcoat }) {
  for (const s of [1, -1]) {
    k.sheet(us.map((u) => [[0, sh.keel(u), sh.zAt(u, sh.keel(u))],
      [s * sh.chineB(u) * 0.56, lerp(sh.keel(u), sh.chineY(u), 0.4), sh.zAt(u, lerp(sh.keel(u), sh.chineY(u), 0.4))],
      sh.side(u, 0, s)]), () => ({ color: bottom, surf: SURF.paint }), { flip: s < 0 });
    k.sheet(us.map((u) => [0, ...bands(u), 1].map((t) => sh.side(u, t, s))), (j) => ({ color: colors[j], surf }), { flip: s < 0 });
  }
  const ts = [0, ...bands(0), 1], z = -sh.L / 2;
  const right = [[0, sh.keel(0), z], [sh.chineB(0) * 0.56, lerp(sh.keel(0), sh.chineY(0), 0.4), z], ...ts.map((t) => sh.side(0, t))];
  const ring = [...right, ...right.slice(1).reverse().map(([x, y]) => [-x, y, z])];
  const mid = [0, (sh.keel(0) + sh.sheer(0)) / 2, z];
  ring.forEach((p, i) => k.tri(mid, ring[(i + 1) % ring.length], p, colors[1], surf));
}

// Gunwale caps, decks, cockpit liner and floor. segs: [{ to, floor? | drop, crown, color, surf }]
function hullTop(k, sh, us, segs, { cap = WHITE, liner = WHITE }) {
  const inner = (u) => Math.max(0, sh.beam(u) - sh.gw);
  const top = (u) => sh.sheer(u) + 0.014;
  const floorX = (u, f) => Math.max(0, Math.min(inner(u) - 0.02, sh.xAtY(u, f) - 0.05));
  const z = (u) => sh.zAt(u, sh.sheer(u));
  let from = 0;
  const parts = segs.map((g) => { const part = { ...g, from, us: us.filter((u) => u >= from - 1e-6 && u <= g.to + 1e-6) }; from = g.to; return part; });
  for (const s of [1, -1]) {
    k.sheet(us.map((u) => [sh.side(u, 1, s), [s * inner(u), top(u), z(u)]]), () => ({ color: cap, surf: SURF.gelcoat }), { flip: s < 0 });
    for (const g of parts) {
      if (g.floor != null) {
        k.sheet(g.us.map((u) => [[s * inner(u), top(u), z(u)], [s * floorX(u, g.floor), g.floor, z(u)]]), () => ({ color: liner, surf: SURF.gelcoat }), { flip: s < 0 });
        k.sheet(g.us.map((u) => [[s * floorX(u, g.floor), g.floor, z(u)], [0, g.floor, z(u)]]), () => ({ color: g.color, surf: g.surf }), { flip: s < 0 });
      } else {
        const y = (u) => sh.sheer(u) - (g.drop || 0), c = g.crown || 0;
        k.sheet(g.us.map((u) => [[s * inner(u), top(u), z(u)], [s * inner(u), y(u), z(u)]]), () => ({ color: cap, surf: SURF.gelcoat }), { flip: s < 0 });
        k.sheet(g.us.map((u) => [[s * inner(u), y(u), z(u)], [s * inner(u) * 0.55, y(u) + c * 0.75, z(u)], [0, y(u) + c, z(u)]]), () => ({ color: g.color, surf: g.surf }), { flip: s < 0 });
      }
    }
  }
  // bulkheads where a deck meets a cockpit
  parts.forEach((g, i) => {
    const next = parts[i + 1];
    if (!next || (g.floor == null) === (next.floor == null)) return;
    const well = g.floor != null ? g : next, deck = well === g ? next : g;
    const u = g.to, f = floorX(u, well.floor), t = inner(u), y = sh.sheer(u) - (deck.drop || 0);
    const a = [-f, well.floor, z(u)], b = [f, well.floor, z(u)], c = [t, y, z(u)], d = [-t, y, z(u)];
    if (well === next) k.quad(a, b, c, d, liner, SURF.gelcoat);
    else k.quad(b, a, d, c, liner, SURF.gelcoat);
    if (deck.crown) k.tri(...(well === next ? [d, c, [0, y + deck.crown, z(u)]] : [c, d, [0, y + deck.crown, z(u)]]), liner, SURF.gelcoat);
  });
  return { inner, top, z, floorX };
}

// Points along the sheer from one stern corner, round the bow, to the other.
const sheerLine = (sh, us, out = 0, dy = 0) => {
  const half = (s) => us.map((u) => { const [x, y, z] = sh.side(u, 1, s, u > 0.99 ? 0 : out); return [x, y + dy, z]; });
  return [...half(1), ...half(-1).reverse().slice(1)];
};

// ---------------- Fittings ----------------
function outboard(k, x, z, transomY, accent, scale = 1) {
  k.within(matrix(x, 0, z, 0, 0, 0, scale, 1, scale), () => {
    const y = transomY;
    k.box(0, y - 0.2, -0.07, 0.3, 0.34, 0.14, DARK, SURF.paint);                       // clamp bracket
    k.box(0, y - 0.04, -0.14, 0.36, 0.16, 0.3, DARK, SURF.paint);                      // jack plate
    k.soft(0, y + 0.25, -0.34, 0.44, 0.42, 0.62, BLACK, SURF.gelcoat, { r: 0.16 });    // cowling
    k.soft(0, y + 0.22, -0.35, 0.452, 0.07, 0.52, accent, SURF.gelcoat, { r: 0.02 });
    k.soft(0, y + 0.47, -0.4, 0.26, 0.05, 0.34, DARK, SURF.matte, { r: 0.02 });
    k.soft(0, y - 0.03, -0.32, 0.34, 0.16, 0.46, 0x50545b, SURF.paint, { r: 0.05 });
    k.box(0, (y - 0.5) / 2, -0.3, 0.13, y + 0.42, 0.22, DARK, SURF.paint);             // leg
    k.box(0, -0.13, -0.38, 0.28, 0.025, 0.44, DARK, SURF.paint);
    k.rod([0, -0.4, -0.54], [0, -0.4, -0.14], 0.07, DARK, SURF.paint, { r1: 0.02, open: false });
    k.box(0, -0.55, -0.3, 0.025, 0.2, 0.2, DARK, SURF.paint);
  });
}

function cleat(k, x, y, z, ry = 0) {
  k.within(matrix(x, y, z, 0, ry, 0), () => {
    k.box(0, 0.025, -0.04, 0.025, 0.05, 0.025, STEEL, SURF.steel, { to: 'detail' });
    k.box(0, 0.025, 0.04, 0.025, 0.05, 0.025, STEEL, SURF.steel, { to: 'detail' });
    k.box(0, 0.06, 0, 0.035, 0.022, 0.2, STEEL, SURF.steel, { to: 'detail' });
  });
}

// Small things that can disappear at a distance are collected in their own kit, then filed as 'detail'.
function fine(k, fn) {
  const d = new Kit();
  d.m.copy(k.m);
  fn(d);
  const src = d.buckets.solid;
  if (!src) return;
  const out = k.bucket('detail');
  for (const key of Object.keys(src)) for (let i = 0; i < src[key].length; i++) out[key].push(src[key][i]);
}

function rail(k, points, height, baseY, every = 3) {
  fine(k, (d) => {
    const top = points.map(([x, y, z]) => [x, y + height, z]);
    d.tube(top, 0.022, STEEL, SURF.steel, { sides: 5 });
    points.forEach((p, i) => {
      if (i % every === 0 || i === points.length - 1) d.rod([p[0], p[1] + (baseY || 0), p[2]], top[i], 0.017, STEEL, SURF.steel, { sides: 4 });
    });
  });
}

function wheel(k, x, y, z) {
  fine(k, (d) => d.within(matrix(x, y, z, -0.45, 0, 0), () => {
    d.add(new THREE.TorusGeometry(0.17, 0.022, 6, 16), BLACK, SURF.rubber);
    for (let a = 0; a < 3; a++) {
      const t = a * 2.094;
      d.rod([0, 0, 0], [Math.sin(t) * 0.16, Math.cos(t) * 0.16, 0], 0.012, STEEL, SURF.steel, { sides: 4 });
    }
    d.rod([0, 0, 0], [0, 0, 0.14], 0.035, STEEL, SURF.steel);
  }));
}

// Console with a dash, gauges, wheel and throttle; (x, floor, z) is the middle of its foot.
function console_(k, x, floor, z, w, h, color) {
  k.soft(x, floor + h / 2, z, w, h, 0.42, color, SURF.gelcoat, { r: 0.08 });
  k.box(x, floor + h + 0.005, z - 0.07, w - 0.06, 0.05, 0.28, BLACK, SURF.matte, { rx: -0.42 });
  fine(k, (d) => {
    for (const dx of [-0.13, 0, 0.13]) d.add(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 10), 0xdfe6ea, SURF.lens, matrix(x + dx, floor + h + 0.05, z - 0.06, -0.42, 0, 0));
    d.rod([x - w / 2 - 0.03, floor + h - 0.2, z - 0.08], [x - w / 2 - 0.05, floor + h + 0.03, z - 0.02], 0.018, STEEL, SURF.steel);
  });
  wheel(k, x, floor + h - 0.08, z - 0.3);
}

// A padded helm seat on a post.
function seat(k, x, floor, z, accent, ry = 0) {
  k.within(matrix(x, floor, z, 0, ry, 0), () => {
    k.cyl(0, 0, 0, 0.09, 0.05, 0.26, STEEL, SURF.steel);
    k.soft(0, 0.32, 0, 0.48, 0.13, 0.46, CREAM, SURF.vinyl, { r: 0.06 });
    k.soft(0, 0.62, -0.22, 0.48, 0.52, 0.12, CREAM, SURF.vinyl, { r: 0.06, rx: -0.14 });
    k.soft(0, 0.63, -0.16, 0.2, 0.4, 0.035, accent, SURF.vinyl, { r: 0.015, rx: -0.14 });
  });
}

// Upholstered bench, backrest toward local -z.
function bench(k, x, floor, z, w, accent, ry = 0) {
  k.within(matrix(x, floor, z, 0, ry, 0), () => {
    k.soft(0, 0.1, 0, w, 0.2, 0.5, WHITE, SURF.gelcoat, { r: 0.04 });
    k.soft(0, 0.27, 0.01, w - 0.04, 0.15, 0.5, CREAM, SURF.vinyl, { r: 0.06 });
    k.soft(0, 0.52, -0.21, w - 0.04, 0.4, 0.13, CREAM, SURF.vinyl, { r: 0.06, rx: -0.14 });
    k.soft(0, 0.55, -0.135, w - 0.14, 0.09, 0.03, accent, SURF.vinyl, { r: 0.012, rx: -0.14 });
  });
}

// Glass along a path of foot points, leaning back, in a bright frame.
function windscreen(k, foot, h, rake = 0.18, frame = STEEL) {
  const head = foot.map(([x, y, z]) => [x * 0.95, y + h, z - rake]);
  for (let i = 0; i < foot.length - 1; i++) k.quad(foot[i], foot[i + 1], head[i + 1], head[i], GLASS, SURF.lens, { to: 'glass' });
  k.tube(head, 0.022, frame, SURF.steel, { sides: 5 });
  fine(k, (d) => {
    d.tube(foot, 0.02, frame, SURF.steel, { sides: 4 });
    for (let i = 0; i < foot.length; i++) d.rod(foot[i], head[i], 0.016, frame, SURF.steel, { sides: 4 });
  });
}

function navLights(k, sh, u) {
  for (const [s, color] of [[1, 0xd9261c], [-1, 0x1fae52]]) {
    const [x, y, z] = sh.side(u, 1, s, -0.07);
    fine(k, (d) => d.soft(x, y + 0.045, z, 0.06, 0.05, 0.12, color, SURF.lens, { r: 0.02 }));
  }
}

function anchorLight(k, x, y, z, h = 0.9) {
  fine(k, (d) => {
    d.rod([x, y, z], [x, y + h, z], 0.014, STEEL, SURF.steel, { sides: 4 });
    d.add(new THREE.SphereGeometry(0.045, 8, 6), 0xfff1cf, SURF.lamp, matrix(x, y + h + 0.03, z));
  });
}

function platform(k, sh, y, depth, width) {
  const z = -sh.L / 2 - depth / 2;
  k.soft(0, y, z, width, 0.09, depth, WHITE, SURF.gelcoat, { r: 0.04 });
  k.box(0, y + 0.052, z - 0.01, width - 0.16, 0.012, depth - 0.1, TEAK, SURF.teak);
  fine(k, (d) => { for (const x of [-width * 0.36, width * 0.36]) d.rod([x, y, z - depth / 2 + 0.08], [x, -0.1, -sh.L / 2 + 0.02], 0.022, STEEL, SURF.steel); });
}

// ---------------- The boats ----------------
function bass(k, col) {
  const sh = shape(HULLS.bass), lv = livery(col);
  const joints = [0.17, 0.53];
  const us = stations(joints);
  const bands = (u) => { const a = lerp(0.16, 0.7, smooth(0.25, 0.85, u)); return [0.1, a, Math.min(0.97, a + lerp(0.34, 0.14, u))]; };
  hullSkin(k, sh, us, { colors: [BLACK, lv.main, lv.accent, lv.main], bands, surf: SURF.sparkle });
  const carpet = 0x50555c;
  const t = hullTop(k, sh, us, [{ to: 0.17, drop: 0.01, color: carpet, surf: SURF.carpet }, { to: 0.53, floor: 0.2, color: carpet, surf: SURF.carpet },
    { to: 1, drop: 0.01, color: carpet, surf: SURF.carpet }], { cap: lv.main, liner: DARK });
  k.tube(sheerLine(sh, us, 0.012, -0.015), 0.034, RUBBER, SURF.rubber, { sides: 5 });
  const floor = 0.2, deck = sh.sheer(0.7);
  // side console with a wind deflector, two low bucket seats
  const zc = t.z(0.46);
  console_(k, -0.5, floor, zc, 0.56, 0.36, lv.main);
  windscreen(k, [[-0.24, floor + 0.37, zc + 0.08], [-0.32, floor + 0.37, zc + 0.19], [-0.7, floor + 0.37, zc + 0.19], [-0.78, floor + 0.37, zc + 0.08]], 0.2, 0.1, DARK);
  for (const x of [-0.5, 0.42]) seat(k, x, floor - 0.04, t.z(0.3), lv.accent);
  // bow: casting seat, hatches, trolling motor
  const zs = t.z(0.72);
  k.cyl(0, deck, zs, 0.1, 0.035, 0.42, STEEL, SURF.steel);
  k.soft(0, deck + 0.47, zs, 0.38, 0.1, 0.36, CREAM, SURF.vinyl, { r: 0.05 });
  k.soft(0, deck + 0.62, zs - 0.17, 0.38, 0.24, 0.08, CREAM, SURF.vinyl, { r: 0.035 });
  fine(k, (d) => {
    const lid = (x, z, w, len) => d.box(x, sh.sheer(sh.uAt(z, 1)) - 0.004, z, w, 0.006, len, 0x3b3f46, SURF.carpet);
    lid(0.36, t.z(0.62), 0.34, 0.7); lid(-0.36, t.z(0.62), 0.34, 0.7); lid(0, t.z(0.83), 0.4, 0.42);
    lid(0.45, t.z(0.09), 0.5, 0.45); lid(-0.45, t.z(0.09), 0.5, 0.45);
  });
  const nose = sh.zAt(0.96, sh.sheer(0.96));
  k.soft(-0.1, deck + 0.05, nose - 0.5, 0.14, 0.08, 0.42, BLACK, SURF.paint, { r: 0.03 });
  k.rod([-0.1, deck + 0.07, nose - 0.35], [-0.1, deck + 0.11, nose + 0.28], 0.03, DARK, SURF.paint);
  k.soft(-0.1, deck + 0.13, nose + 0.3, 0.14, 0.14, 0.2, BLACK, SURF.gelcoat, { r: 0.06 });
  navLights(k, sh, 0.9);
  for (const u of [0.06, 0.55, 0.86]) for (const s of [1, -1]) { const [x, y, z] = sh.side(u, 1, s, -0.06); cleat(k, x, y + 0.01, z); }
  k.soft(0, sh.stern - 0.04, -sh.L / 2 - 0.02, 0.62, 0.1, 0.1, DARK, SURF.rubber);
  outboard(k, 0, -sh.L / 2, sh.stern, lv.accent, 1.08);
  return { sh, lv, us, name: { u: 0.2, t: 0.52, h: 0.19 }, reg: { u: 0.74, t: 0.34, h: 0.14 }, helm: [-0.5, floor, zc - 0.55], cleatU: [0.06, 0.86] };
}

function bowrider(k, col) {
  const sh = shape(HULLS.bowrider), lv = livery(col);
  const joints = [0.13, 0.85];
  const us = stations(joints);
  const bands = (u) => { const a = 0.24 + 0.1 * u * u; return [0.12, a, a + lerp(0.2, 0.07, u)]; };
  hullSkin(k, sh, us, { colors: [lv.light ? DARK : WHITE, lv.main, lv.accent, lv.main], bands });
  const floor = 0.2;
  const t = hullTop(k, sh, us, [{ to: 0.13, drop: 0.03, color: WHITE, surf: SURF.nonskid }, { to: 0.85, floor, color: 0x8b8f93, surf: SURF.carpet },
    { to: 1, drop: 0, crown: 0.04, color: WHITE, surf: SURF.nonskid }], {});
  k.tube(sheerLine(sh, us, 0.012, -0.02), 0.038, RUBBER, SURF.rubber, { sides: 5 });
  k.tube(sheerLine(sh, us, 0.03, -0.02), 0.012, STEEL, SURF.steel, { sides: 4 });
  // sun pad and stern bench
  const zPad = t.z(0.065);
  for (const x of [-0.5, 0.5]) k.soft(x, sh.stern + 0.04, zPad, 0.9, 0.12, 0.62, CREAM, SURF.vinyl, { r: 0.055 });
  k.soft(0, sh.stern + 0.108, zPad, 1.9, 0.012, 0.09, lv.accent, SURF.vinyl, { r: 0.005 });
  bench(k, 0, floor, t.z(0.18), 2 * t.floorX(0.18, floor) - 0.06, lv.accent);
  // helm seats, twin consoles and a wraparound windscreen with a walk-through
  for (const x of [-0.58, 0.58]) seat(k, x, floor, t.z(0.4), lv.accent);
  const zd = t.z(0.54);
  console_(k, -0.66, floor, zd, 0.66, 0.6, WHITE);
  k.soft(0.66, floor + 0.3, zd, 0.66, 0.6, 0.42, WHITE, SURF.gelcoat, { r: 0.08 });
  for (const s of [1, -1]) {
    const at = (u, inset) => [s * (t.inner(u) - inset), sh.sheer(u) + 0.02, t.z(u)];
    windscreen(k, [at(0.45, -0.02), at(0.53, 0), at(0.58, 0.1), [s * 0.3, floor + 0.64, t.z(0.6)]], 0.36, 0.2);
  }
  // open bow: side cushions and a filler at the point
  for (const s of [1, -1]) {
    const x0 = t.floorX(0.64, floor), x1 = t.floorX(0.82, floor), z0 = t.z(0.64), z1 = t.z(0.82);
    const ry = Math.atan2(s * (x1 - x0), z1 - z0), len = Math.hypot(x1 - x0, z1 - z0);
    const mx = s * ((x0 + x1) / 2 - 0.22), mz = (z0 + z1) / 2;
    k.soft(mx, floor + 0.14, mz, 0.42, 0.28, len, WHITE, SURF.gelcoat, { r: 0.05, ry });
    k.soft(mx, floor + 0.33, mz, 0.42, 0.11, len - 0.04, CREAM, SURF.vinyl, { r: 0.05, ry });
    k.soft(mx + s * 0.19, floor + 0.47, mz, 0.09, 0.24, len - 0.1, CREAM, SURF.vinyl, { r: 0.04, ry });
  }
  const front = sh.zAt(0.85, sh.sheer(0.85));
  k.soft(0, floor + 0.2, front - 0.16, 2 * t.floorX(0.83, floor), 0.4, 0.32, CREAM, SURF.vinyl, { r: 0.08 });
  for (const s of [1, -1]) rail(k, us.filter((u) => u >= 0.62 && u <= 0.99).map((u) => sh.side(u, 1, s, -0.05)), 0.17, 0, 2);
  navLights(k, sh, 0.93);
  for (const u of [0.05, 0.93]) for (const s of [1, -1]) { const [x, y, z] = sh.side(u, 1, s, -0.08); cleat(k, x, y + 0.012, z); }
  platform(k, sh, 0.18, 0.46, 2.1);
  outboard(k, 0, -sh.L / 2 - 0.3, sh.stern - 0.12, lv.accent, 1);
  anchorLight(k, 0.92, sh.stern, -sh.L / 2 + 0.2, 0.75);
  return { sh, lv, us, name: { u: 0.22, t: 0.55, h: 0.19 }, reg: { u: 0.76, t: 0.66, h: 0.13 }, helm: [-0.66, floor, zd - 0.55], cleatU: [0.05, 0.93] };
}

function cruiser(k, col) {
  const sh = shape(HULLS.cruiser), lv = livery(col);
  const joints = [0.05, 0.34];
  const us = stations(joints, 20);
  const bands = () => [0.16, 0.68, 0.79];
  hullSkin(k, sh, us, { colors: [lv.light ? lv.accent : WHITE, lv.main, lv.accent, lv.main], bands });
  const floor = 0.46;
  const t = hullTop(k, sh, us, [{ to: 0.05, drop: 0, color: WHITE, surf: SURF.nonskid }, { to: 0.34, floor, color: TEAK, surf: SURF.teak },
    { to: 1, drop: 0, crown: 0.09, color: WHITE, surf: SURF.nonskid }], {});
  k.tube(sheerLine(sh, us, 0.015, -0.03), 0.045, RUBBER, SURF.rubber, { sides: 5 });
  k.tube(sheerLine(sh, us, 0.045, -0.03), 0.015, STEEL, SURF.steel, { sides: 4 });

  // cabin: tapering trunk with a raked windscreen
  const u0 = 0.34, u1 = 0.64, u2 = 0.75, rise = 0.74;
  const half = (u) => Math.max(0.2, sh.beam(u) - sh.gw - 0.24);
  const base = (u) => sh.sheer(u) + 0.02, roof = sh.sheer(u0) + rise;
  const zc = (u) => sh.zAt(u, sh.sheer(u));
  const cu = [u0, 0.42, 0.5, 0.57, u1];
  for (const s of [1, -1]) {
    k.sheet(cu.map((u) => [[s * half(u), base(u), zc(u)], [s * half(u) * 0.9, roof - 0.06, zc(u)], [s * half(u) * 0.78, roof, zc(u)]]), () => ({ color: WHITE, surf: SURF.gelcoat }), { flip: s < 0 });
    k.sheet(cu.map((u) => [[s * half(u) * 0.78, roof, zc(u)], [0, roof + 0.07, zc(u)]]), () => ({ color: WHITE, surf: SURF.gelcoat }), { flip: s < 0 });
    // side windows, lit from inside after dark
    const at = (u, f) => [s * (lerp(half(u), half(u) * 0.9, f) + 0.012), lerp(base(u), roof - 0.06, f), zc(u)];
    for (const [a, b] of [[0.37, 0.49], [0.515, 0.625]]) {
      const q = [at(a, 0.34), at(b, 0.34), at(b, 0.86), at(a, 0.86)];
      if (s > 0) q.reverse();
      k.quad(...q, WARM, SURF.lamp);
      k.quad(...q.map(([x, y, z]) => [x + s * 0.012, y, z]), GLASS, SURF.lens, { to: 'glass' });
    }
  }
  // windscreen: from the roof edge down to the foredeck
  const top = [[-half(u1) * 0.78, roof, zc(u1)], [0, roof + 0.07, zc(u1) + 0.1], [half(u1) * 0.78, roof, zc(u1)]];
  const foot = [[-half(u2), base(u2), zc(u2)], [0, base(u2) + 0.09, zc(u2) + 0.22], [half(u2), base(u2), zc(u2)]];
  for (let i = 0; i < 2; i++) k.quad(foot[i], foot[i + 1], top[i + 1], top[i], 0x141d25, SURF.lens);
  k.tri(foot[0], top[0], [-half(u1), base(u1), zc(u1)], WHITE, SURF.gelcoat).tri([-half(u1), base(u1), zc(u1)], top[0], [-half(u1) * 0.9, roof - 0.06, zc(u1)], WHITE, SURF.gelcoat);
  k.tri(top[2], foot[2], [half(u1), base(u1), zc(u1)], WHITE, SURF.gelcoat).tri(top[2], [half(u1), base(u1), zc(u1)], [half(u1) * 0.9, roof - 0.06, zc(u1)], WHITE, SURF.gelcoat);
  for (let i = 0; i < 3; i++) k.rod(foot[i], top[i], 0.028, WHITE, SURF.gelcoat, { sides: 5 });
  // cabin roof: tinted skylights in a raised frame, and a grab rail down each side
  for (const [u, w] of [[0.44, 0.46], [0.55, 0.62]]) {
    k.soft(0, roof + 0.075, zc(u), w + 0.09, 0.05, w + 0.09, CREAM, SURF.gelcoat, { r: 0.02 });
    k.soft(0, roof + 0.105, zc(u), w, 0.035, w, GLASS, SURF.lens, { r: 0.012 });
  }
  fine(k, (d) => {
    for (const s of [1, -1]) {
      const at = (u, y) => [s * half(u) * 0.64, roof + y, zc(u)];
      d.tube([at(0.37, 0.02), at(0.39, 0.13), at(0.5, 0.13), at(0.61, 0.13), at(0.63, 0.02)], 0.018, STEEL, SURF.steel, { sides: 5 });
      d.rod(at(0.5, 0.02), at(0.5, 0.13), 0.014, STEEL, SURF.steel, { sides: 4 });
    }
  });
  // aft bulkhead with a companionway door
  const za = zc(u0), ha = half(u0);
  k.quad([ha, floor, za], [-ha, floor, za], [-ha * 0.9, roof - 0.06, za], [ha * 0.9, roof - 0.06, za], WHITE, SURF.gelcoat);
  k.quad([ha * 0.9, roof - 0.06, za], [-ha * 0.9, roof - 0.06, za], [-ha * 0.78, roof, za], [ha * 0.78, roof, za], WHITE, SURF.gelcoat);
  k.tri([ha * 0.78, roof, za], [-ha * 0.78, roof, za], [0, roof + 0.07, za], WHITE, SURF.gelcoat);
  k.box(0.28, floor + 0.62, za - 0.012, 0.66, 1.2, 0.02, DARK, SURF.gelcoat);
  k.box(0.28, floor + 0.86, za - 0.026, 0.46, 0.6, 0.012, WARM, SURF.lamp);
  // flybridge arch, sun roof over the cockpit, antennas
  const za2 = za - 0.5, roofAt = roof + 0.62;
  for (const s of [1, -1]) {
    k.tube([[s * (ha + 0.12), sh.sheer(0.29), za2 - 0.3], [s * (ha + 0.04), roof + 0.2, za2], [s * ha * 0.82, roofAt, za2 + 0.12]], 0.07, WHITE, SURF.gelcoat, { sides: 8 });
    k.rod([s * (ha - 0.05), sh.sheer(0.12), zc(0.12)], [s * (ha - 0.05), roofAt, zc(0.14)], 0.028, STEEL, SURF.steel);
  }
  k.soft(0, roofAt + 0.05, (za2 + zc(0.14)) / 2, ha * 1.9, 0.09, za2 - zc(0.14) + 0.6, WHITE, SURF.gelcoat, { r: 0.04 });
  k.soft(0, roofAt + 0.17, za2 + 0.1, 0.5, 0.13, 0.3, WHITE, SURF.gelcoat, { r: 0.06 });
  fine(k, (d) => {
    for (const x of [-0.7, 0.7]) d.rod([x, roofAt + 0.08, za2], [x * 1.12, roofAt + 1.15, za2 - 0.5], 0.012, WHITE, SURF.paint, { sides: 4 });
  });
  anchorLight(k, 0, roofAt + 0.2, za2 + 0.1, 0.45);
  // cockpit, with the lower helm on the bulkhead beside the door
  k.box(-0.8, floor + 1.02, za - 0.07, 0.72, 0.34, 0.12, BLACK, SURF.matte, { rx: -0.3 });
  wheel(k, -0.8, floor + 0.86, za - 0.2);
  bench(k, 0, floor, zc(0.09), 2.1, lv.accent);
  k.cyl(0.55, floor, zc(0.21), 0.04, 0.04, 0.52, STEEL, SURF.steel);
  k.soft(0.55, floor + 0.55, zc(0.21), 0.6, 0.05, 0.6, TEAK, SURF.teak, { r: 0.02 });
  // foredeck: hatch, rails, anchor
  k.soft(0, sh.sheer(0.83) + 0.1, zc(0.83), 0.56, 0.06, 0.56, GLASS, SURF.lens, { r: 0.02 });
  for (const s of [1, -1]) rail(k, us.filter((u) => u >= 0.4 && u <= 0.995).map((u) => sh.side(u, 1, s, -0.07)), 0.6, 0, 3);
  const bow = sh.zAt(1, sh.bow);
  k.box(0, sh.bow + 0.04, bow - 0.1, 0.16, 0.08, 0.5, STEEL, SURF.steel);
  k.rod([0, sh.bow + 0.02, bow + 0.1], [0, sh.bow - 0.32, bow + 0.14], 0.028, STEEL, SURF.steel);
  k.tube([[-0.2, sh.bow - 0.24, bow + 0.08], [0, sh.bow - 0.34, bow + 0.15], [0.2, sh.bow - 0.24, bow + 0.08]], 0.028, STEEL, SURF.steel, { sides: 5 });
  // portholes
  fine(k, (d) => {
    for (const s of [1, -1]) for (const u of [0.48, 0.57, 0.66]) {
      const p = sh.side(u, 0.46, s, 0.004), q = sh.side(u + 0.03, 0.46, s, 0.004);
      const ry = Math.atan2(q[0] - p[0], q[2] - p[2]);
      d.within(matrix(...p, 0, ry, 0), () => {
        d.soft(0, 0, 0, 0.025, 0.18, 0.36, STEEL, SURF.steel, { r: 0.012 });
        d.soft(0, 0, 0, 0.04, 0.12, 0.29, 0x10161c, SURF.lens, { r: 0.012 });
      });
    }
  });
  navLights(k, sh, 0.95);
  for (const u of [0.03, 0.62, 0.92]) for (const s of [1, -1]) { const [x, y, z] = sh.side(u, 1, s, -0.09); cleat(k, x, y + 0.012, z); }
  platform(k, sh, 0.22, 0.62, 2.6);
  fine(k, (d) => {
    for (const x of [0.72, 1.06]) d.rod([x, 0.24, -sh.L / 2 - 0.04], [x, 1.14, -sh.L / 2 - 0.04], 0.018, STEEL, SURF.steel, { sides: 5 });
    for (const y of [0.45, 0.67, 0.89]) d.rod([0.72, y, -sh.L / 2 - 0.04], [1.06, y, -sh.L / 2 - 0.04], 0.014, STEEL, SURF.steel, { sides: 4 });
  });
  return { sh, lv, us, name: { u: 0.2, t: 0.28, h: 0.26 }, reg: { u: 0.78, t: 0.4, h: 0.17 }, helm: [-0.8, floor, za - 0.5], cleatU: [0.03, 0.92] };
}

function patrol(k) {
  const sh = shape(HULLS.patrol), navy = 0x17294a, lv = { main: 0xdfe2e6, accent: navy, light: true, ink: navy };
  const joints = [0.07, 0.83];
  const us = stations(joints);
  hullSkin(k, sh, us, { colors: [navy, lv.main, navy, lv.main], bands: (u) => [0.14, 0.62 + 0.1 * u, 0.78 + 0.1 * u] });
  const floor = 0.22;
  const t = hullTop(k, sh, us, [{ to: 0.07, drop: 0.02, color: ALU, surf: SURF.nonskid }, { to: 0.83, floor, color: 0x6c737c, surf: SURF.nonskid },
    { to: 1, drop: 0, crown: 0.03, color: 0x6c737c, surf: SURF.nonskid }], { cap: ALU, liner: 0xcfd3d8 });
  // inflatable collar
  k.tube(sheerLine(sh, us.filter((u) => u < 0.98), 0.03, 0.02), 0.17, navy, SURF.rubber, { sides: 9 });
  k.tube(sheerLine(sh, us.filter((u) => u < 0.98), 0.19, 0.02), 0.028, BLACK, SURF.rubber, { sides: 4 });
  const zc = t.z(0.48);
  console_(k, 0, floor, zc, 0.86, 0.86, WHITE);
  windscreen(k, [[0.44, floor + 0.87, zc + 0.02], [0.3, floor + 0.87, zc + 0.2], [-0.3, floor + 0.87, zc + 0.2], [-0.44, floor + 0.87, zc + 0.02]], 0.36, 0.12, DARK);
  bench(k, 0, floor, t.z(0.22), 1.2, navy);
  const roof = 2.3;
  for (const s of [1, -1]) {
    k.tube([[s * 0.55, floor, zc + 0.3], [s * 0.6, roof - 0.3, zc + 0.16], [s * 0.55, roof, zc + 0.05]], 0.03, ALU, SURF.alu, { sides: 6 });
    k.tube([[s * 0.55, floor, zc - 0.55], [s * 0.6, roof - 0.3, zc - 0.62], [s * 0.55, roof, zc - 0.55]], 0.03, ALU, SURF.alu, { sides: 6 });
  }
  k.soft(0, roof + 0.05, zc - 0.25, 1.5, 0.1, 1.35, navy, SURF.gelcoat, { r: 0.045 });
  for (const s of [1, -1]) {
    const w = textWidth('LAKE PATROL', 0.13, 'block');
    k.box(s * 0.752, roof + 0.05, zc - 0.25, 0.012, 0.19, w + 0.14, WHITE, SURF.gelcoat);
    k.letters('LAKE PATROL', (x, y) => [s * 0.762, roof - 0.015 + y, zc - 0.25 + s * (w / 2 - x)], 0.13, navy, { style: 'block' });
  }
  k.soft(0, roof + 0.13, zc - 0.25, 0.9, 0.06, 0.26, BLACK, SURF.gelcoat, { r: 0.025 });   // lightbar base
  k.cyl(0.5, roof + 0.1, zc + 0.25, 0.04, 0.04, 0.1, STEEL, SURF.steel);
  k.soft(0.5, roof + 0.27, zc + 0.27, 0.18, 0.16, 0.16, BLACK, SURF.gelcoat, { r: 0.07 });
  k.soft(0.5, roof + 0.27, zc + 0.35, 0.12, 0.11, 0.02, 0xfff1cf, SURF.lamp, { r: 0.008 });
  fine(k, (d) => d.rod([-0.6, roof + 0.1, zc - 0.7], [-0.66, roof + 1.4, zc - 1.05], 0.012, BLACK, SURF.paint, { sides: 4 }));
  k.add(new THREE.TorusGeometry(0.2, 0.055, 8, 16), 0xe8601c, SURF.vinyl, matrix(-0.64, 1.3, zc - 0.58, 0, Math.PI / 2, 0));
  for (const s of [1, -1]) rail(k, us.filter((u) => u >= 0.72 && u <= 0.96).map((u) => sh.side(u, 1, s, -0.12)), 0.42, 0.1, 2);
  navLights(k, sh, 0.9);
  for (const x of [-0.34, 0.34]) outboard(k, x, -sh.L / 2, sh.stern, WHITE, 0.92);
  return { sh, lv, us, name: { u: 0.34, t: 0.22, h: 0.22, style: 'block' }, reg: null, helm: [0, floor, zc - 0.58], cleatU: [0.05, 0.9], roof: [roof + 0.21, zc - 0.25] };
}

function pontoon(k, col) {
  const { L, W } = HULLS.pontoon, lv = livery(col);
  const deckY = 0.44, rear = -L / 2 + 0.1, front = L / 2 - 0.12, top = deckY + 0.06;
  for (const x of [-0.86, 0.86]) {
    k.rod([x, 0.04, rear + 0.1], [x, 0.04, front - 0.85], 0.31, ALU, SURF.alu, { sides: 14 });
    k.rod([x, 0.04, front - 0.85], [x, 0.17, front - 0.05], 0.31, ALU, SURF.alu, { sides: 14, r1: 0.05, open: false });
    k.add(new THREE.CircleGeometry(0.31, 14), ALU, SURF.alu, matrix(x, 0.04, rear + 0.1, 0, Math.PI, 0));
    k.box(x, 0.35, -0.3, 0.09, 0.09, L - 1.4, ALU, SURF.alu);
    fine(k, (d) => { for (const z of [-2.2, -0.6, 1, 2.3]) d.box(x, 0.33, z, 0.66, 0.03, 0.06, 0x8b9097, SURF.alu); });
  }
  k.box(0, deckY, (rear + front) / 2, W, 0.1, front - rear, ALU, SURF.alu);
  k.box(0, deckY + 0.053, (rear + front) / 2, W - 0.1, 0.012, front - rear - 0.1, 0x7d776a, SURF.carpet);

  // perimeter fence: coloured panels between aluminium rails, open at the gates
  const panel = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), ry = Math.atan2(x1 - x0, z1 - z0);
    k.within(matrix((x0 + x1) / 2, top, (z0 + z1) / 2, 0, ry, 0), () => {
      k.box(0, 0.3, 0, 0.035, 0.46, len - 0.04, lv.main, SURF.gelcoat);
      for (const s of [1, -1]) k.box(s * 0.02, 0.2, 0, 0.008, 0.09, len - 0.08, lv.accent, SURF.gelcoat);
      k.rod([0, 0.62, -len / 2], [0, 0.62, len / 2], 0.028, ALU, SURF.alu, { open: false });
      for (const z of [-len / 2, len / 2]) k.rod([0, 0, z], [0, 0.62, z], 0.026, ALU, SURF.alu);
      fine(k, (d) => d.rod([0, 0.06, -len / 2], [0, 0.06, len / 2], 0.02, ALU, SURF.alu, { sides: 4 }));
    });
  };
  const x = W / 2 - 0.1, zf = front - 0.42, zr = rear + 0.75;
  for (const s of [1, -1]) {
    panel(s * x, zr, s * x, -0.05);
    panel(s * x, 0.75, s * x, zf);
    panel(s * x, zf, s * 0.42, zf);
  }
  panel(-x, zr, -0.1, zr);
  panel(0.55, zr, x, zr);

  // lounges, helm, table
  const floor = deckY + 0.06;
  for (const s of [1, -1]) {
    bench(k, s * (x - 0.33), floor, 1.75, 1.7, lv.accent, -s * Math.PI / 2);
    bench(k, s * (x - 0.33), floor, -1.95, 1.3, lv.accent, -s * Math.PI / 2);
  }
  bench(k, -0.55, floor, zr + 0.36, 0.9, lv.accent);
  console_(k, -0.68, floor, -0.25, 0.64, 0.62, lv.main);
  windscreen(k, [[-0.36, floor + 0.63, -0.18], [-0.42, floor + 0.63, -0.05], [-0.94, floor + 0.63, -0.05], [-1, floor + 0.63, -0.18]], 0.22, 0.08, DARK);
  seat(k, -0.68, floor, -0.95, lv.accent);
  k.cyl(0.5, floor, 1.75, 0.045, 0.045, 0.5, ALU, SURF.alu);
  k.soft(0.3, floor + 0.53, 1.75, 0.55, 0.04, 0.55, WHITE, SURF.gelcoat, { r: 0.015 });

  // bimini top
  const canvas = lv.light ? lv.accent : lv.main, bz0 = -2.35, bz1 = 0.15, by = 2.5;
  const arch = (z, dy) => [-1.12, -0.75, -0.35, 0, 0.35, 0.75, 1.12].map((ax) => [ax, by - 0.17 * (ax / 1.12) ** 2 + dy, z]);
  const rows = [arch(bz0, -0.07), arch((bz0 + bz1) / 2, 0.03), arch(bz1, -0.07)];
  k.sheet(rows, () => ({ color: canvas, surf: SURF.canvas }), { flip: true });
  k.sheet(rows.map((r) => r.map(([ax, y, z]) => [ax, y - 0.015, z])), () => ({ color: canvas, surf: SURF.canvas }));
  for (const z of [bz0, (bz0 + bz1) / 2, bz1]) k.tube(arch(z, z === bz0 || z === bz1 ? -0.075 : 0.02), 0.018, ALU, SURF.alu, { sides: 4 });
  for (const s of [1, -1]) for (const z of [bz0, bz1]) k.rod([s * x, top + 0.62, -1.1], [s * 1.12, by - 0.24, z], 0.024, ALU, SURF.alu);

  for (const s of [1, -1]) {
    fine(k, (d) => d.soft(s * (x - 0.05), top + 0.66, zf - 0.05, 0.06, 0.05, 0.1, s > 0 ? 0xd9261c : 0x1fae52, SURF.lens, { r: 0.02 }));
    for (const z of [rear + 0.35, front - 0.3]) cleat(k, s * (W / 2 - 0.05), deckY + 0.05, z);
  }
  anchorLight(k, 0.9, floor, zr - 0.2, 1.5);
  outboard(k, 0, rear + 0.1, 0.42, lv.accent, 0.95);

  // names go flat on the side panels
  const letters = (kit, text, z, y, h, style) => {
    const w = textWidth(text, h, style);
    for (const s of [1, -1]) kit.letters(text, (a, b) => [s * (x + 0.03), y + b, z + s * (w / 2 - a)], h, lv.ink, { style });
  };
  return { lv, letters, helm: [-0.68, floor, -0.72], cleats: [[W / 2 - 0.05, deckY + 0.1, front - 0.3], [-W / 2 + 0.05, deckY + 0.1, front - 0.3], [W / 2 - 0.05, deckY + 0.1, rear + 0.35], [-W / 2 + 0.05, deckY + 0.1, rear + 0.35]], rubY: deckY };
}

// Dark water under a tied-up hull, in the boat's own frame at the waterline.
function footprint(info, h) {
  const ring = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    // a squarish stern, a pointed bow (round ends for the pontoons)
    const z = s * h.L / 2, x = c * h.W / 2 * (info.sh ? Math.min(1.5, 1 / Math.max(0.01, Math.abs(c)) ** 0.5) * (s > 0.5 ? 1 - (s - 0.5) ** 2 * 1.6 : 1) : 1);
    ring.push([Math.max(-h.W / 2, Math.min(h.W / 2, x)), z]);
  }
  const grow = (k, add) => ring.map(([x, z]) => [x * k + Math.sign(x) * add, z + Math.sign(z) * add]);
  return shadeGeometry(grow(0.82, 0), grow(1.05, 0.45), 0.012, 0.55);
}

const BUILD = { bass, bowrider, cruiser, patrol, pontoon };
const bodies = new Map();

function body(model, color) {
  const key = `${model}:${color}`;
  let b = bodies.get(key);
  if (!b) {
    const k = new Kit();
    const info = BUILD[model](k, color);
    b = { info, geos: { solid: k.geometry('solid'), detail: k.geometry('detail'), glass: k.geometry('glass'), text: k.geometry('text') } };
    bodies.set(key, b);
  }
  return b;
}

// Name and registration painted on both sides of the hull, following its curve.
function lettering(info, name, reg) {
  const k = new Kit();
  if (info.letters) {          // pontoon: flat panels
    if (name) info.letters(k, name, -1.6, 0.82, 0.17, 'name');
    if (reg) info.letters(k, reg, 2, 0.82, 0.13, 'block');
  } else {
    const { sh, lv } = info;
    const paint = (text, spec, style) => {
      if (!text || !spec) return;
      let h = spec.h, w = textWidth(text, h, style);
      const max = sh.L * 0.3;
      if (w > max) { h *= max / w; w = max; }
      const zc = sh.side(spec.u, spec.t)[2];
      for (const s of [1, -1]) {
        k.letters(text, (x, y) => {
          const z = zc + s * (w / 2 - x);
          const u0 = sh.uAt(z, spec.t), t = spec.t + y / (sh.sheer(u0) - sh.chineY(u0));
          return sh.side(sh.uAt(z, t), t, s, 0.014);
        }, h, lv.ink, { style });
      }
    };
    paint(name, info.name, info.name.style || 'name');
    paint(reg, info.reg, 'block');
  }
  return k.geometry('text');
}

// Geometry buckets and measurements for one boat, without making any meshes.
export function boatParts({ model = 'bass', color = 0xf2f2ee, name = '', reg = '' } = {}) {
  if (!BUILD[model]) model = 'bass';
  const b = body(model, model === 'patrol' ? 0 : color), info = b.info, h = HULLS[model];
  const geos = { ...b.geos };
  const text = lettering(info, model === 'patrol' ? 'LAKE PATROL' : name, reg);
  if (text) geos.text = geos.text ? merge([{ geos: { text: geos.text } }, { geos: { text } }]).text : text;
  // the shade it throws on the water when tied up
  geos.shade = b.shade ||= footprint(info, h);
  // where dock lines and fenders go: [port bow, starboard bow, port stern, starboard stern]
  const cleats = info.cleats || [info.cleatU[1], info.cleatU[0]].flatMap((u) => [1, -1].map((s) => {
    const [x, y, z] = info.sh.side(u, 1, s, -0.06);
    return [x, y + 0.06, z];
  }));
  return {
    geos, length: h.L, width: model === 'patrol' ? h.W + 0.35 : h.W, cleats, helm: info.helm, model, roof: info.roof,
    rubY: info.rubY ?? h.stern,
  };
}

export function makeBoat(opts = {}) {
  const parts = boatParts(opts);
  const g = meshes({ ...parts.geos, shade: null });
  Object.assign(g.userData, { length: parts.length, width: parts.width, helm: parts.helm, parts });
  if (parts.model === 'patrol') {
    const [y, z] = parts.roof;
    const lamp = (color, x) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.11, 0.2), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.1, roughness: 0.25 }));
      m.position.set(x, y, z);
      g.add(m);
      return m;
    };
    g.userData.lightsRed = [lamp(0xff2a2a, 0.25)];
    g.userData.lightsBlue = [lamp(0x2a5bff, -0.25)];
  }
  return g;
}
