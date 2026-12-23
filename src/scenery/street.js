// Street furniture: curbs, crosswalks, utility poles with sagging wires, stop signs, street-name
// blades, a hydrant and road wear. Written in world coordinates (builder frame at the origin).
import * as THREE from 'three';

const PAINT = 0xd8d5cb, CURB = 0x8f8c85, POLE = 0x6e5a48, METAL = 0x8b9096;

// ---------------- Lettering atlas ----------------
// One texture for every sign and house number, so they're all one draw call.
export function makeSignAtlas(labels) {
  const COLS = 4, ROWS = Math.ceil(labels.length / COLS), CW = 256, CH = 128;
  const c = document.createElement('canvas');
  c.width = COLS * CW; c.height = ROWS * CH;
  const g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const cells = new Map();
  labels.forEach(({ text, kind }, i) => {
    const x = (i % COLS) * CW, y = Math.floor(i / COLS) * CH;
    let box = [x, y, CW, CH];
    if (kind === 'stop') {
      box = [x + 64, y, 128, 128];
      g.fillStyle = '#b3261e'; g.fillRect(x, y, CW, CH);
      g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath();
      for (let k = 0; k < 8; k++) { const a = (k + 0.5) * Math.PI / 4; g.lineTo(x + 128 + Math.cos(a) * 57, y + 64 + Math.sin(a) * 57); }
      g.closePath(); g.stroke();
      g.fillStyle = '#fff'; g.font = 'bold 40px Segoe UI, sans-serif'; g.fillText(text, x + 128, y + 66);
    } else {
      g.fillStyle = kind === 'street' ? '#1f6b45' : '#22252a'; g.fillRect(x, y, CW, CH);
      if (kind === 'street') { g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(x + 8, y + 24, CW - 16, CH - 48); }
      g.fillStyle = '#fff'; g.font = `bold ${kind === 'street' ? 46 : 96}px Segoe UI, sans-serif`;
      g.fillText(text, x + 128, y + 66);
    }
    cells.set(text, box);
  });
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const material = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.55 });
  // texture coordinates of a label's corners: bottom-left, bottom-right, top-right, top-left
  const uvs = (text) => {
    const [x, y, w, h] = cells.get(text) || [0, 0, 1, 1];
    const u0 = x / c.width, u1 = (x + w) / c.width, v1 = 1 - y / c.height, v0 = 1 - (y + h) / c.height;
    return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  };
  return { material, uvs };
}

// A flat label centred at (x, y, z) in the current frame, facing `rot` (0 = +z).
export function label(b, atlas, text, x, y, z, rot, w, h) {
  const cx = Math.cos(rot) * w / 2, cz = -Math.sin(rot) * w / 2;
  b.quad('sign', [x - cx, y - h / 2, z - cz], [x + cx, y - h / 2, z + cz], [x + cx, y + h / 2, z + cz], [x - cx, y + h / 2, z - cz], 0xffffff, { uvs: atlas.uvs(text) });
}

// ---------------- Ground-level ----------------
// Curbs round a block, dropped where driveways cross. cuts = { north: [[x0, x1]], south: [...] }
export function curbs(b, x0, z0, size, cuts) {
  const x1 = x0 + size, z1 = z0 + size;
  for (const [z, gaps] of [[z0 + 0.09, cuts.south], [z1 - 0.09, cuts.north]]) {
    let from = x0;
    for (const [g0, g1] of [...gaps].sort((a, c) => a[0] - c[0])) {
      if (g0 > from) b.box('paint', (from + g0) / 2, 0.065, z, g0 - from, 0.13, 0.18, CURB);
      from = Math.max(from, g1);
    }
    if (x1 > from) b.box('paint', (from + x1) / 2, 0.065, z, x1 - from, 0.13, 0.18, CURB);
  }
  for (const x of [x0 + 0.09, x1 - 0.09]) b.box('paint', x, 0.065, (z0 + z1) / 2, 0.18, 0.13, size - 0.36, CURB);
}

const flat = (b, x0, x1, z0, z1, y, color) => b.quad('paint', [x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color);

// Zebra crossings and stop lines on all four approaches of the intersection at (X, Z).
export function crossings(b, X, Z, rw) {
  const h = rw / 2;
  for (const s of [-1, 1]) {
    const a = s * (h + 0.7), c = s * (h + 2.9);
    for (let t = -h + 0.6; t < h - 0.6; t += 1.15) {
      flat(b, X + Math.min(a, c), X + Math.max(a, c), Z + t, Z + t + 0.55, 0.051, PAINT);
      flat(b, X + t, X + t + 0.55, Z + Math.min(a, c), Z + Math.max(a, c), 0.052, PAINT);
    }
    // stop lines cover only the lane coming in (drive on the right)
    const l0 = s * (h + 3.6), l1 = s * (h + 4.1);
    flat(b, X + Math.min(l0, l1), X + Math.max(l0, l1), Z + Math.min(0, -s * h), Z + Math.max(0, -s * h), 0.051, PAINT);
    flat(b, X + Math.min(0, s * h), X + Math.max(0, s * h), Z + Math.min(l0, l1), Z + Math.max(l0, l1), 0.052, PAINT);
  }
}

export function roadWear(b, rnd, x0, x1, z, rw) {
  for (let x = x0 + 12; x < x1 - 10; x += 17 + rnd() * 20) {
    const pz = z + (rnd() - 0.5) * (rw - 4);
    b.cyl('paint', x, 0.012, pz, 0.45, 0.45, 0.016, 0x26272a, 14);   // manhole cover
  }
}

// ---------------- Upright ----------------
export function stopSign(b, atlas, x, z, facing) {
  b.cyl('paint', x, 0, z, 0.05, 0.05, 2.15, METAL, 6);
  b.frame(x, z, facing);
  const R = 0.47, uv = atlas.uvs('STOP');
  const cu = (uv[0][0] + uv[2][0]) / 2, cv = (uv[0][1] + uv[2][1]) / 2, du = (uv[2][0] - uv[0][0]) / 2, dv = (uv[2][1] - uv[0][1]) / 2;
  for (let k = 0; k < 8; k++) {
    const a0 = (k + 0.5) * Math.PI / 4, a1 = (k + 1.5) * Math.PI / 4;
    const p = (a) => [Math.cos(a) * R, 2.5 + Math.sin(a) * R, 0.06];
    const t = (a) => [cu + Math.cos(a) * du, cv + Math.sin(a) * dv];
    b.tri('sign', [0, 2.5, 0.06], p(a0), p(a1), 0xffffff, { uvs: [[cu, cv], t(a0), t(a1)] });
    const q = (a) => [Math.cos(a) * R, 2.5 + Math.sin(a) * R, 0.05];
    b.tri('paint', [0, 2.5, 0.05], q(a1), q(a0), METAL);
  }
  b.frame();
}

export function streetNames(b, atlas, x, z, ewName, nsName) {
  b.cyl('paint', x, 0, z, 0.05, 0.05, 3.25, METAL, 6);
  for (const rot of [0, Math.PI]) label(b, atlas, ewName, x, 3.12, z + Math.cos(rot) * 0.02, rot, 1.5, 0.45);
  for (const rot of [Math.PI / 2, -Math.PI / 2]) label(b, atlas, nsName, x + Math.sin(rot) * 0.02, 3.6, z, rot, 1.5, 0.45);
}

export function hydrant(b, x, z) {
  b.cyl('paint', x, 0, z, 0.2, 0.17, 0.62, 0xc0392b, 10);
  b.cyl('paint', x, 0.62, z, 0.2, 0.04, 0.2, 0xc0392b, 10);
  b.box('paint', x, 0.42, z, 0.55, 0.13, 0.13, 0xa93226);
}

// Poles along an east-west street with three wires between them and a drop to each house.
// poles: [{x, z}] in order of x; drops: [{x, y, z}] house eaves. Returns the wire line object.
export function powerLines(b, poles, drops) {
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
  poles.forEach(({ x, z }, i) => {
    b.cyl('paint', x, 0, z, 0.17, 0.12, 9.6, POLE, 8);
    b.box('paint', x, 9.25, z, 0.12, 0.12, 1.9, POLE);
    for (const o of [-0.8, 0, 0.8]) b.cyl('paint', x, 9.3, z + o, 0.04, 0.03, 0.16, 0x9fb7a8, 6);
    if (i % 3 === 1) b.cyl('paint', x, 7.7, z + 0.36, 0.3, 0.3, 0.85, METAL, 10);
    const next = poles[i + 1];
    if (next) for (const o of [-0.8, 0, 0.8]) wire([x, 9.46, z + o], [next.x, 9.46, next.z + o], 0.45, 10);
  });
  for (const d of drops) {
    let best = poles[0];
    for (const p of poles) if (Math.abs(p.x - d.x) < Math.abs(best.x - d.x)) best = p;
    wire([best.x, 8.4, best.z], [d.x, d.y, d.z], 0.3, 8);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x1d1f22, transparent: true, opacity: 0.85 }));
}
