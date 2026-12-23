// Street furniture: curbs, crosswalks, utility poles with sagging wires, stop signs, street-name
// blades, hydrants, road wear and the things that stand on a sidewalk (benches, bins, mail and news
// boxes, bus shelters). Upright things are placed inside the builder's current frame, so they work
// in world coordinates and on a shop front alike. The ground-level ones expect world coordinates.
import * as THREE from 'three';
import { label } from './signs.js';

const PAINT = 0xa9a69c, CURB = 0x8f8c85, POLE = 0x6e5a48, METAL = 0x8b9096, DARK = 0x2f3338;

// ---------------- Ground level ----------------
// Curbs round a block, dropped where driveways cross. cuts = { north, south: [[x0, x1]], east, west: [[z0, z1]] }
export function curbs(b, x0, z0, size, cuts = {}) {
  const x1 = x0 + size, z1 = z0 + size;
  const run = (from, to, gaps = [], emit) => {
    let at = from;
    for (const [g0, g1] of [...gaps].sort((a, c) => a[0] - c[0])) {
      if (g0 > at) emit(at, Math.min(g0, to));
      at = Math.max(at, g1);
    }
    if (to > at) emit(at, to);
  };
  b.ground(() => {
    b.frame();
    for (const [z, gaps] of [[z0 + 0.09, cuts.south], [z1 - 0.09, cuts.north]]) {
      run(x0, x1, gaps, (a, c) => b.box('paint', (a + c) / 2, 0.065, z, c - a, 0.13, 0.18, CURB));
    }
    for (const [x, gaps] of [[x0 + 0.09, cuts.west], [x1 - 0.09, cuts.east]]) {
      run(z0 + 0.18, z1 - 0.18, gaps, (a, c) => b.box('paint', x, 0.065, (a + c) / 2, 0.18, 0.13, c - a, CURB));
    }
  });
}

// Zebra crossings and stop lines on the approaches of the intersection at (X, Z).
// has = which approaches exist: { xp, xn, zp, zn }.
export function crossings(b, X, Z, rw, has) {
  const h = rw / 2;
  b.ground(() => {
    b.frame();
    for (const s of [-1, 1]) {
      const a = s * (h + 0.7), c = s * (h + 2.9), l0 = s * (h + 3.6), l1 = s * (h + 4.1);
      // stop lines cover only the lane coming in (drive on the right)
      if (s > 0 ? has.xp : has.xn) {
        for (let t = -h + 0.6; t < h - 0.6; t += 1.15) b.flat('paint', X + Math.min(a, c), X + Math.max(a, c), Z + t, Z + t + 0.55, 0.051, PAINT);
        b.flat('paint', X + Math.min(l0, l1), X + Math.max(l0, l1), Z + Math.min(0, -s * h), Z + Math.max(0, -s * h), 0.051, PAINT);
      }
      if (s > 0 ? has.zp : has.zn) {
        for (let t = -h + 0.6; t < h - 0.6; t += 1.15) b.flat('paint', X + t, X + t + 0.55, Z + Math.min(a, c), Z + Math.max(a, c), 0.052, PAINT);
        b.flat('paint', X + Math.min(0, s * h), X + Math.max(0, s * h), Z + Math.min(l0, l1), Z + Math.max(l0, l1), 0.052, PAINT);
      }
    }
  });
}

// Manhole covers and patched asphalt along one block of road. axis: 'x' (east-west) or 'z'.
export function roadWear(b, rnd, axis, from, to, at, rw) {
  b.ground(() => {
    b.frame();
    for (let t = from + 10 + rnd() * 8; t < to - 10; t += 24 + rnd() * 30) {
      const o = at + (rnd() - 0.5) * (rw - 4);
      b.disc('paint', axis === 'x' ? t : o, 0.028, axis === 'x' ? o : t, 0.45, 0x26272a, 12);
      if (rnd() < 0.4) {
        const u = t + 5 + rnd() * 6, v = at + (rnd() < 0.5 ? -1 : 1) * (1.4 + rnd() * 3.5), len = 1.5 + rnd() * 3, wid = 0.8 + rnd() * 1.4;
        const tone = rnd() < 0.5 ? 0x3c3d40 : 0x45464a;
        if (axis === 'x') b.flat('concrete', u, u + len, v - wid / 2, v + wid / 2, 0.026, tone);
        else b.flat('concrete', v - wid / 2, v + wid / 2, u, u + len, 0.026, tone);
      }
    }
  });
}

// ---------------- Upright ----------------
export function stopSign(b, atlas, x, z, facing) {
  b.within(x, z, facing, () => {
    b.cyl('paint', 0, 0, 0, 0.05, 0.05, 2.15, METAL, 6);
    const R = 0.47, uv = atlas.uvs(atlas.stop());
    const cu = (uv[0][0] + uv[2][0]) / 2, cv = (uv[0][1] + uv[2][1]) / 2, du = (uv[2][0] - uv[0][0]) / 2, dv = (uv[2][1] - uv[0][1]) / 2;
    for (let k = 0; k < 8; k++) {
      const a0 = (k + 0.5) * Math.PI / 4, a1 = (k + 1.5) * Math.PI / 4;
      const p = (a) => [Math.cos(a) * R, 2.5 + Math.sin(a) * R, 0.06];
      const t = (a) => [cu + Math.cos(a) * du, cv + Math.sin(a) * dv];
      b.tri('sign', [0, 2.5, 0.06], p(a0), p(a1), 0xffffff, { uvs: [[cu, cv], t(a0), t(a1)] });
      const q = (a) => [Math.cos(a) * R, 2.5 + Math.sin(a) * R, 0.05];
      b.tri('paint', [0, 2.5, 0.05], q(a1), q(a0), METAL);
    }
  });
}

export function streetNames(b, atlas, x, z, ewName, nsName) {
  const ew = atlas.street(ewName), ns = atlas.street(nsName);
  b.within(x, z, 0, () => {
    b.cyl('paint', 0, 0, 0, 0.05, 0.05, 3.25, METAL, 6);
    for (const rot of [0, Math.PI]) label(b, atlas, ew, 0, 3.12, Math.cos(rot) * 0.02, rot, 1.5, 0.45);
    for (const rot of [Math.PI / 2, -Math.PI / 2]) label(b, atlas, ns, Math.sin(rot) * 0.02, 3.6, 0, rot, 1.5, 0.45);
  });
}

export function hydrant(b, x, z) {
  b.within(x, z, 0, () => {
    b.cyl('paint', 0, 0, 0, 0.2, 0.17, 0.62, 0xc0392b, 8, { top: false });
    b.cyl('paint', 0, 0.62, 0, 0.2, 0.04, 0.2, 0xc0392b, 8);
    b.detail(() => b.box('paint', 0, 0.42, 0, 0.55, 0.13, 0.13, 0xa93226));
  });
}

// These face +z of their own frame (turn them to face the road).
export function bench(b, x, z, rot) {
  b.within(x, z, rot, () => {
    b.box('wood', 0, 0.46, 0, 1.7, 0.08, 0.5, 0x8a6a4c);
    b.detail(() => {
      for (const y of [0.72, 0.94]) b.box('wood', 0, y, -0.24, 1.7, 0.14, 0.06, 0x8a6a4c);
      for (const s of [-0.75, 0.75]) { b.box('paint', s, 0.22, 0, 0.08, 0.44, 0.46, DARK); b.box('paint', s, 0.72, -0.27, 0.08, 0.56, 0.06, DARK); }
    });
  });
}

export function trashCan(b, x, z) {
  b.within(x, z, 0, () => {
    b.cyl('metal', 0, 0, 0, 0.3, 0.34, 0.95, 0x4a5a4e, 8, { top: false });
    b.cyl('paint', 0, 0.95, 0, 0.37, 0.2, 0.14, DARK, 8);
  });
}

export function mailDrop(b, x, z, rot) {
  b.within(x, z, rot, () => {
    b.box('paint', 0, 0.75, 0, 0.62, 0.95, 0.55, 0x1f4a8a);
    b.box('paint', 0, 1.28, 0, 0.56, 0.12, 0.49, 0x1f4a8a);
    b.detail(() => {
      for (const s of [-0.24, 0.24]) b.box('paint', s, 0.14, 0, 0.08, 0.28, 0.45, DARK);
      b.box('paint', 0, 1.06, 0.29, 0.4, 0.06, 0.04, DARK);
    });
  });
}

export function newsBoxes(b, x, z, rot) {
  b.within(x, z, rot, () => {
    [0xc0392b, 0x2e6da4, 0xd8a62a].forEach((col, k) => {
      const u = (k - 1) * 0.55;
      b.box('paint', u, 0.62, 0, 0.45, 0.85, 0.42, col);
      b.detail(() => {
        b.box('paint', u, 0.1, 0, 0.08, 0.2, 0.1, DARK);
        b.wall('glass', u - 0.16, u + 0.16, 0.66, 0.96, 0.215, 0x2b3b4c);
      });
    });
  });
}

export function busShelter(b, atlas, x, z, rot) {
  b.within(x, z, rot, () => {
    for (const s of [-1.75, 1.75]) for (const t of [-0.6, 0.55]) b.box('paint', s, 1.2, t, 0.09, 2.4, 0.09, DARK);
    b.box('metal', 0, 2.46, 0, 3.9, 0.12, 1.55, 0x3f6b86);
    b.quad2('glass', [-1.7, 0.35, -0.6], [1.7, 0.35, -0.6], [1.7, 2.05, -0.6], [-1.7, 2.05, -0.6], 0x8fa9b8);
    b.box('wood', -0.3, 0.46, -0.32, 2.2, 0.08, 0.4, 0x8a6a4c);
    b.detail(() => { for (const s of [-1.2, 0.6]) b.box('paint', s, 0.22, -0.32, 0.08, 0.44, 0.36, DARK); });
    const tag = atlas.tag('BUS', { bg: '#1f4a8a' });
    label(b, atlas, tag, 1.15, 2.22, 0.6, 0, 0.9, 0.34);
  });
}

// ---------------- Power lines ----------------
// Poles with a crossarm; which side of the pole gets a transformer is up to the caller.
export function pole(b, x, z, transformer) {
  b.within(x, z, 0, () => {
    b.cyl('paint', 0, 0, 0, 0.17, 0.12, 9.6, POLE, 6);
    b.box('paint', 0, 9.25, 0, 0.12, 0.12, 1.9, POLE);
    if (transformer) b.cyl('paint', 0, 7.7, 0.36, 0.3, 0.3, 0.85, METAL, 8);
    b.detail(() => { for (const o of [-0.8, 0, 0.8]) b.cyl('paint', 0, 9.3, o, 0.04, 0.03, 0.16, 0x9fb7a8, 5); });
  });
}

// Three wires along each run of poles, plus a drop from the nearest pole to each house.
// runs: [[{x, z}, ...]] each in order of x; drops: [{run, x, y, z}]. Returns one line object.
export function wires(runs, drops) {
  const pts = [];
  const wire = (a, c, sag, steps) => {
    let prev = a;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const p = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (c[2] - a[2]) * t];
      pts.push(...prev, ...p);
      prev = p;
    }
  };
  for (const poles of runs) {
    for (let i = 0; i + 1 < poles.length; i++) {
      for (const o of [-0.8, 0, 0.8]) wire([poles[i].x, 9.46, poles[i].z + o], [poles[i + 1].x, 9.46, poles[i + 1].z + o], 0.45, 8);
    }
  }
  for (const d of drops) {
    const poles = runs[d.run];
    let best = poles[0];
    for (const p of poles) if (Math.abs(p.x - d.x) < Math.abs(best.x - d.x)) best = p;
    wire([best.x, 8.4, best.z], [d.x, d.y, d.z], 0.3, 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.computeBoundingSphere();
  const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x1d1f22, transparent: true, opacity: 0.8 }));
  lines.userData.keepUnbaked = true;
  return lines;
}
