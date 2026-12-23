// planebuild.js — the code-built aircraft (everything but the four-seat high-wing, which is the GLB).
//
// buildPlane(type) → { parts, sit, pf, decal, height }, cached per type:
//   parts   { name: { pivot: [x,y,z], paint: BufferGeometry|null, glass: BufferGeometry|null } }
//           names as in planemodel.js (body, prop, aileron_left, …, nose_gear, tail_wheel, gear_left…)
//   sit     nose-up angle (rad) a taildragger rests at (0 for nose-wheel planes)
//   pf      where the pre-flight walk-around finds things, in the parked frame (preflight.js)
//   decal   where the tail number goes
// paintFor(type, base, trim) → material for those paint geometries (one texture per paint job).
//
// CONVENTIONS (planemodel.js): Y up, metres, nose +Z, +X = the pilot's LEFT. The origin is the
// centre of gravity seen from above; with the fuselage level the MAIN wheels touch y = 0.
// gearHeight / mainsBehind come from flight.js PLANE_SPECS, so the model sits where it flies.
//
// Every paint job is one texture atlas: fuselage skin, wing skin, fin skin and a row of flat
// colour swatches (tyres, metal, window glass …), so a whole plane is one material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PLANE_SPECS } from './flight.js';

const TEX = 512;
const ROWS = { fus: [0, 256], wing: [256, 128], fin: [384, 64], sw: [448, 64] };   // [top px, height]
const SWATCHES = ['base', 'trim', 'rubber', 'metal', 'dark', 'window', 'red', 'interior'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const uvAt = (px, py) => [clamp(px, 0.5, TEX - 0.5) / TEX, 1 - clamp(py, 0.5, TEX - 0.5) / TEX];
const swatchUV = (name) => uvAt((SWATCHES.indexOf(name) + 0.5) * (TEX / SWATCHES.length), ROWS.sw[0] + ROWS.sw[1] / 2);

// ---------------- geometry helpers ----------------
function geometry(pos, uv, index) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function swatch(g, name) {
  const [u, v] = swatchUV(name), n = g.attributes.position.count;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { uv[i * 2] = u; uv[i * 2 + 1] = v; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (!g.index) g.setIndex([...Array(n).keys()]);
  return g;
}

// Triangles collected strip by strip; each strip keeps its own vertices (hard edges between them).
function collector() {
  const pos = [], uv = [], index = [];
  const vert = (p, t) => { pos.push(p[0], p[1], p[2]); uv.push(t[0], t[1]); return pos.length / 3 - 1; };
  return {
    vert,
    tri: (a, b, c) => index.push(a, b, c),
    // rows[i][j] = { p, t }: quads between consecutive rows
    grid(rows) {
      const ids = rows.map((r) => r.map((q) => vert(q.p, q.t)));
      for (let i = 0; i + 1 < ids.length; i++) for (let j = 0; j + 1 < ids[i].length; j++) {
        index.push(ids[i][j], ids[i + 1][j], ids[i + 1][j + 1], ids[i][j], ids[i + 1][j + 1], ids[i][j + 1]);
      }
      return ids;
    },
    // a closed piece: make the winding face outward (positive volume)
    closed() {
      let v = 0;
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), o = new THREE.Vector3(pos[0], pos[1], pos[2]);
      for (let i = 0; i < index.length; i += 3) {
        a.fromArray(pos, index[i] * 3).sub(o); b.fromArray(pos, index[i + 1] * 3).sub(o); c.fromArray(pos, index[i + 2] * 3).sub(o);
        v += a.dot(b.cross(c));
      }
      if (v < 0) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
      return geometry(pos, uv, index);
    },
    open() { return geometry(pos, uv, index); },
  };
}

// An open skin over the fuselage: turn its faces away from the centreline.
function outward(g, centreY) {
  const p = g.attributes.position, n = g.attributes.normal, k = Math.floor(p.count / 2);
  if (n.getX(k) * p.getX(k) + n.getY(k) * (p.getY(k) - centreY(p.getZ(k))) < 0) {
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
    g.computeVertexNormals();
  }
  return g;
}

// ---------------- fuselage (a loft of superellipse stations, nose first) ----------------
// station: [z, centreY, halfWidth, heightAbove, heightBelow, squareness]  (2 = ellipse, 4 = boxy)
function fuselage(rows, { n = 28, sub = 3, noseCap = 'dark' } = {}) {
  const S = rows.map(([z, y, w, t, b, e = 2.4]) => ({ z, y, w, t, b, e }));
  const keys = ['y', 'w', 't', 'b', 'e'];
  const slope = (i, k) => {   // monotone slopes, so the smoothing never bulges between stations
    const a = S[Math.max(0, i - 1)], m = S[i], c = S[Math.min(S.length - 1, i + 1)];
    const d0 = i > 0 ? (m[k] - a[k]) / (m.z - a.z) : null, d1 = i < S.length - 1 ? (c[k] - m[k]) / (c.z - m.z) : null;
    if (d0 === null) return d1; if (d1 === null) return d0;
    if (d0 * d1 <= 0) return 0;
    return 2 * d0 * d1 / (d0 + d1);
  };
  const at = (z) => {
    z = clamp(z, S[S.length - 1].z, S[0].z);
    let i = 0; while (i < S.length - 2 && z < S[i + 1].z) i++;
    const a = S[i], b = S[i + 1], h = b.z - a.z, u = (z - a.z) / h, u2 = u * u, u3 = u2 * u, out = { z };
    for (const k of keys) out[k] = (2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * h * slope(i, k) + (-2 * u3 + 3 * u2) * b[k] + (u3 - u2) * h * slope(i + 1, k);
    return out;
  };
  const pow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), 2 / e);
  const point = (z, th, off = 0) => {
    const s = at(z), c = Math.cos(th);
    return [(s.w + off) * pow(Math.sin(th), s.e), s.y + ((c >= 0 ? s.t : s.b) + off) * pow(c, s.e), z];
  };
  const zMax = S[0].z, zMin = S[S.length - 1].z;
  const skinUV = (z, th) => uvAt((z - zMin) / (zMax - zMin) * TEX, th / (Math.PI * 2) * ROWS.fus[1]);
  const half = (z, y) => {   // half width of the skin at height y
    const s = at(z), rel = Math.min(1, Math.abs(y - s.y) / (y >= s.y ? s.t : s.b));
    return s.w * Math.pow(1 - Math.pow(rel, s.e), 1 / s.e);
  };

  const zs = [];
  for (let i = 0; i + 1 < S.length; i++) for (let k = 0; k < sub; k++) zs.push(lerp(S[i].z, S[i + 1].z, k / sub));
  zs.push(zMin);
  const C = collector();
  const rings = zs.map((z) => Array.from({ length: n + 1 }, (_, j) => { const th = j / n * Math.PI * 2; return { p: point(z, th), t: skinUV(z, th) }; }));
  const ids = C.grid(rings);
  // end caps: a fan to the middle of the first and last rings
  for (const [i, flip, sw] of [[0, false, noseCap], [zs.length - 1, true, 'base']]) {
    const s = at(zs[i]), t = swatchUV(sw), mid = C.vert([0, s.y, zs[i]], t), ring = rings[i].map((q) => C.vert(q.p, t));
    for (let j = 0; j < n; j++) flip ? C.tri(mid, ring[j + 1], ring[j]) : C.tri(mid, ring[j], ring[j + 1]);
  }
  const geo = C.closed();
  // the seam down the top shares one normal
  const nor = geo.attributes.normal;
  for (const row of ids) {
    const a = row[0], b = row[n], v = new THREE.Vector3(nor.getX(a) + nor.getX(b), nor.getY(a) + nor.getY(b), nor.getZ(a) + nor.getZ(b)).normalize();
    nor.setXYZ(a, v.x, v.y, v.z); nor.setXYZ(b, v.x, v.y, v.z);
  }

  // A patch of skin lifted `off` above the surface (windows, panels). th0/th1 may depend on z.
  const patch = (z0, z1, th0, th1, { off = 0.008, sw = 'window', nz = 8, nt = 6 } = {}) => {
    const P = collector(), f = (v) => (typeof v === 'function' ? v : () => v), a = f(th0), b = f(th1), t = swatchUV(sw);
    P.grid(Array.from({ length: nz + 1 }, (_, i) => {
      const z = lerp(z0, z1, i / nz), u = i / nz;
      return Array.from({ length: nt + 1 }, (_, j) => ({ p: point(z, lerp(a(u), b(u), j / nt), off), t }));
    }));
    return outward(P.open(), (z) => at(z).y);
  };
  return { geo, at, point, patch, half, zMin, zMax };
}

// ---------------- wings and tail surfaces ----------------
const CHORD = [0, 0.015, 0.05, 0.12, 0.23, 0.38, 0.55, 0.72, 0.87, 1];
const thick = (c, t) => 5 * t * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);

// st: [{ s, le, chord, y, t }] by increasing span position s; t = thickness / chord.
function stationAt(st, s) {
  let i = 0; while (i < st.length - 2 && s > st[i + 1].s) i++;
  const a = st[i], b = st[i + 1], u = clamp((s - a.s) / (b.s - a.s), 0, 1);
  return { s, le: lerp(a.le, b.le, u), chord: lerp(a.chord, b.chord, u), y: lerp(a.y || 0, b.y || 0, u), t: lerp(a.t, b.t, u) };
}
// A closed slice of a flying surface between span s0..s1 and chord c0..c1 (0 = leading edge).
// map(s, lift, z) places it: a wing is (x, height, z), a fin is (thickness, height, z).
function surface(st, { s0 = st[0].s, s1 = st[st.length - 1].s, c0 = 0, c1 = 1, map, uv }) {
  const ss = [s0, ...st.map((q) => q.s).filter((s) => s > s0 + 1e-3 && s < s1 - 1e-3), s1];
  const cs = [c0, ...CHORD.filter((c) => c > c0 + 0.01 && c < c1 - 0.01), c1];
  const rings = ss.map((s) => {
    const q = stationAt(st, s);
    const pt = (c, side) => ({ p: map(s, q.y + side * thick(c, q.t) * q.chord, q.le - c * q.chord), t: uv(s, c), c, h: side * thick(c, q.t) * q.chord });
    return { upper: [...cs].reverse().map((c) => pt(c, 1)), lower: cs.map((c) => pt(c, -1)) };
  });
  const C = collector();
  C.grid(rings.map((r) => r.upper));
  C.grid(rings.map((r) => [r.upper[r.upper.length - 1], r.lower[0]]));
  C.grid(rings.map((r) => r.lower));
  C.grid(rings.map((r) => [r.lower[r.lower.length - 1], r.upper[0]]));
  for (const [r, fwd] of [[rings[0], true], [rings[rings.length - 1], false]]) {
    const loop = [...r.upper, ...r.lower], flat = loop.map((q) => new THREE.Vector2(q.c, q.h * 8));
    const want = Math.sign(THREE.ShapeUtils.area(flat)) * (fwd ? 1 : -1);
    const ids = loop.map((q) => C.vert(q.p, q.t));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, [])) {
      const area = (flat[b].x - flat[a].x) * (flat[c].y - flat[a].y) - (flat[c].x - flat[a].x) * (flat[b].y - flat[a].y);
      Math.sign(area) === want ? C.tri(ids[a], ids[b], ids[c]) : C.tri(ids[a], ids[c], ids[b]);
    }
  }
  return C.closed();
}

// ---------------- struts, wheels, propellers ----------------
function tube(a, b, r, sw = 'metal', { seg = 7, flat = 1 } = {}) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  if (flat !== 1) g.scale(1, 1, flat);                       // streamlined section
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(A.x + d.x * len / 2, A.y + d.y * len / 2, A.z + d.z * len / 2);
  return swatch(g, sw);
}
function box(w, h, d, x, y, z, sw, rot) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rot) g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)));
  return swatch(g.translate(x, y, z), sw);
}
// Tyre and hub, axle along X.
function wheel(x, y, z, r, width) {
  const t = Math.min(width / 2, r * 0.45);
  const tyre = new THREE.TorusGeometry(r - t, t, 10, 20).rotateY(Math.PI / 2).translate(x, y, z);
  const hub = new THREE.CylinderGeometry((r - t) * 0.95, (r - t) * 0.95, width * 0.75, 12).rotateZ(Math.PI / 2).translate(x, y, z);
  return [swatch(tyre, 'rubber'), swatch(hub, 'metal')];
}
// A teardrop fairing over a wheel.
function pant(x, y, z, r, width, sw = 'base') {
  const g = new THREE.SphereGeometry(1, 16, 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const pz = p.getZ(i), py = p.getY(i);
    p.setXYZ(i, p.getX(i) * width, Math.max(py * r * 1.25, -r * 0.45), pz > 0 ? pz * r * 1.6 : pz * r * 2.5);
  }
  g.computeVertexNormals();
  return swatch(g.translate(x, y, z), sw);
}
function propeller(y, z, R, blades, { spinner = 0.19, angle = 0.5 } = {}) {
  const out = [];
  for (let k = 0; k < blades; k++) {
    const len = R - 0.1, g = new THREE.BoxGeometry(0.15, len, 0.03, 1, 8, 1), p = g.attributes.position;
    const tipped = [];
    for (let i = 0; i < p.count; i++) {
      const t = p.getY(i) / len + 0.5, w = 0.55 + 0.6 * Math.sin(Math.PI * clamp(t * 0.85 + 0.08, 0, 1));
      const x = p.getX(i) * w, zz = p.getZ(i) * (1.6 - t), a = lerp(0.75, 0.22, t);
      p.setXYZ(i, x * Math.cos(a) + zz * Math.sin(a), p.getY(i), -x * Math.sin(a) + zz * Math.cos(a));
      tipped.push(t > 0.86);
    }
    g.computeVertexNormals();
    swatch(g, 'dark');
    const uv = g.attributes.uv, tip = swatchUV('trim');
    tipped.forEach((on, i) => { if (on) uv.setXY(i, tip[0], tip[1]); });
    g.translate(0, 0.1 + len / 2, 0).rotateZ(angle + k / blades * Math.PI * 2).translate(0, y, z);
    out.push(g);
  }
  const cone = new THREE.LatheGeometry([[spinner, -0.08], [spinner * 0.95, 0.05], [spinner * 0.7, 0.19], [spinner * 0.35, 0.29], [0.001, 0.32]]
    .map(([a, b]) => new THREE.Vector2(a, b)), 16).rotateX(Math.PI / 2).translate(0, y, z);
  out.push(swatch(cone, 'trim'));
  return out;
}

// ---------------- assembling ----------------
function kit() {
  const parts = {};
  const part = (name, pivot = [0, 0, 0]) => (parts[name] ||= { pivot, paint: [], glass: [] });
  return {
    parts, part,
    add: (name, ...g) => part(name).paint.push(...g.flat()),
    glass: (g) => part('body').glass.push(g),
    finish() {
      for (const p of Object.values(parts)) {
        for (const k of ['paint', 'glass']) {
          if (!p[k].length) { p[k] = null; continue; }
          const g = mergeGeometries(p[k]);
          g.translate(-p.pivot[0], -p.pivot[1], -p.pivot[2]);
          p[k] = g;
        }
      }
      return parts;
    },
  };
}

// A whole wing (both sides): fixed skin, plus flaps and ailerons as their own parts.
// flap / aileron: [s0, s1] span range; hinge: chord fraction.
function wing(k, st, { flap = null, aileron = null, hinge = 0.74 } = {}) {
  const span = st[st.length - 1].s;
  const uv = (s, c) => uvAt(s / span * TEX, ROWS.wing[0] + c * ROWS.wing[1]);
  for (const side of [1, -1]) {
    const map = (s, h, z) => [side * s, h, z];
    const tag = side > 0 ? 'left' : 'right';
    const cuts = [st[0].s, ...(flap || []), ...(aileron || []), span].sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const s0 = cuts[i], s1 = cuts[i + 1];
      if (s1 - s0 < 0.02) continue;
      const mid = (s0 + s1) / 2;
      const moving = (flap && mid > flap[0] && mid < flap[1]) ? 'flap' : (aileron && mid > aileron[0] && mid < aileron[1]) ? 'aileron' : null;
      k.add('body', surface(st, { s0, s1, c1: moving ? hinge : 1, map, uv }));
      if (!moving) continue;
      const q = stationAt(st, mid);
      k.part(`${moving}_${tag}`, [side * mid, q.y, q.le - hinge * q.chord]);
      k.add(`${moving}_${tag}`, surface(st, { s0: s0 + 0.03, s1: s1 - 0.03, c0: hinge + 0.015, map, uv }));
    }
  }
}
// Horizontal tail (both sides) with the elevator.
function stabiliser(k, st, hinge = 0.58) {
  const span = st[st.length - 1].s, uv = (s, c) => uvAt(s / span * TEX, ROWS.wing[0] + c * ROWS.wing[1]);
  const q = stationAt(st, span * 0.45);
  k.part('elevator', [0, q.y, q.le - hinge * q.chord]);
  for (const side of [1, -1]) {
    const map = (s, h, z) => [side * s, h, z];
    k.add('body', surface(st, { c1: hinge, map, uv }));
    k.add('elevator', surface(st, { s0: st[0].s + 0.05, s1: span - 0.03, c0: hinge + 0.02, map, uv }));
  }
}
// Vertical tail: st.s is height, with the rudder behind the hinge.
function fin(k, st, hinge = 0.6) {
  const s0 = st[0].s, s1 = st[st.length - 1].s;
  const map = (s, h, z) => [h, s, z];
  const uv = (s, c) => uvAt((s - s0) / (s1 - s0) * TEX, ROWS.fin[0] + c * ROWS.fin[1]);
  const q = stationAt(st, lerp(s0, s1, 0.45));
  k.part('rudder', [0, q.s, q.le - hinge * q.chord]);
  k.add('body', surface(st, { c1: hinge, map, uv }));
  k.add('rudder', surface(st, { c0: hinge + 0.02, map, uv }));
}

function navLights(k, x, y, z) {
  k.part('navlight_left', [x, y, z]); k.part('navlight_right', [-x, y, z]);
}

// ---------------- pre-flight points ----------------
// Level-frame numbers in; parked-frame (a taildragger's nose up) layout out.
function walkaround({ sit, mainZ, half, nose, tail, height, fus, wingY, le, te, low = false, propY, propZ, noseGear = null, mainX, tie = null, gust = null }) {
  const P = (x, y, z) => {
    const c = Math.cos(sit), s = Math.sin(sit), dz = z - mainZ;
    return [x, y * c + dz * s, -y * s + dz * c + mainZ];
  };
  const flatZ = (z, y = 1) => P(0, y, z)[2];
  const Z0 = flatZ(te, wingY), Z1 = flatZ(le, wingY), mid = (Z0 + Z1) / 2;
  const front = low ? Z1 + 0.55 : Z1 + 0.35, back = low ? Z0 - 0.55 : Z0 - 0.1;
  const noseZ = flatZ(nose, propY), tailZ = flatZ(tail, 1), gearZ = noseGear === null ? null : flatZ(noseGear, 0.2);
  const tipX = tie ?? half - 0.7;
  const tailwheel = noseGear === null;
  const tailwheelZ = tailZ + 0.5;
  const pitotX = low ? Math.max(half * 0.66, fus + 2.5) : half * 0.66;
  const spots = {
    gustLock: [fus + 0.6, low ? back : mid + 0.5],
    fuelQty: [low ? fus + 0.5 : fus + 0.6, low ? front : mid - 0.9],
    propChain: [0, flatZ(propZ, propY) + 0.85],
    towBar: tailwheel ? [1.1, tailwheelZ - 0.6] : [-1.2, noseZ + 0.1],
    oil: [1.0, Math.max(noseZ - 0.6, low ? front + 0.95 : 0)],
    chocks: tailwheel ? [-(mainX + 0.7), flatZ(mainZ, 0.3) + 0.45] : [-0.9, gearZ - 0.2],
    sumpLeft: [low ? fus + 1.5 : fus + 1.4, low ? front : mid],
    capLeft: [half * (low ? 0.68 : 0.6), back],
    pitot: [pitotX, front],
    tieLeft: [low ? half + 0.45 : tipX + 0.2, mid + (low ? 0 : 0.2)],
    tieTail: [tailwheel ? -0.9 : 0.9, tailZ + 0.3],
    tieRight: [low ? -(half + 0.45) : -(tipX + 0.2), mid + (low ? 0 : 0.2)],
    tires: tailwheel ? [-(mainX + 0.2), low ? back : flatZ(mainZ, 0.3) - 0.75] : [-1.7, low ? back : flatZ(mainZ, 0.3) - 0.4],
  };
  const tieTop = (s) => P(s * tipX, wingY, (le + te) / 2);
  const box_ = (x0, x1, z0, z1) => ({ minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
  const body = [box_(-fus, fus, Z0 - 0.6, noseZ - 0.3), box_(-0.35, 0.35, tailZ + 0.4, Z0 - 0.6)];
  if (low) body.push(box_(fus, half - 0.1, Z0, Z1), box_(-half + 0.1, -fus, Z0, Z1));
  return {
    dims: [half * 2, height, nose - tail], nose: noseZ, tail: tailZ, spots, body, tailwheel,
    ties: { tieLeft: tieTop(1), tieRight: tieTop(-1), tieTail: P(0, 0.95, tail + 0.45) },
    chocks: tailwheel ? [[-mainX, flatZ(mainZ, 0.25) - 0.36], [-mainX, flatZ(mainZ, 0.25) + 0.36]] : [[0, gearZ - 0.3], [0, gearZ + 0.3]],
    pitotFlag: [pitotX - 0.25, P(0, wingY, le)[1] - 0.3, Z1 - 0.3],
    gustFlag: gust ? P(...gust) : P(fus + 0.04, low ? wingY + 0.75 : wingY - 0.5, le - 0.2),
    propHub: P(0, propY, propZ),
    chainLow: tailwheel ? [mainX * 0.6, 0.55, flatZ(mainZ, 0.5)] : [0, 0.35, gearZ + 0.1],
    tow: tailwheel ? { from: [0, 0.14, tailwheelZ - 0.5], to: [0, 0.06, tailwheelZ - 2.2] } : { from: [0, 0.22, gearZ], to: [0, 0.08, gearZ + 1.9] },
  };
}

// ============================================================================================
// The types
// ============================================================================================
const PI = Math.PI;

// Halvard Pipit: two-seat low-wing with a bubble canopy and a T-tail.
function trainer(k, spec) {
  const mz = -spec.mainsBehind;
  const F = fuselage([
    [2.35, 1.17, 0.22, 0.22, 0.22, 2.2], [2.05, 1.16, 0.41, 0.34, 0.38, 2.4], [1.4, 1.16, 0.52, 0.40, 0.45, 2.8],
    [0.6, 1.19, 0.57, 0.40, 0.49, 2.8], [-0.4, 1.21, 0.55, 0.40, 0.47, 2.6], [-1.3, 1.25, 0.42, 0.36, 0.36, 2.4],
    [-2.5, 1.33, 0.22, 0.22, 0.22, 2.2], [-3.5, 1.40, 0.11, 0.16, 0.13, 2], [-3.95, 1.43, 0.03, 0.06, 0.05, 2],
  ]);
  k.add('body', F.geo);
  k.add('body', F.patch(2.05, 1.25, -0.42, 0.42, { sw: 'dark', off: 0.004 }));                 // anti-glare panel
  k.add('body', F.patch(2.3, 2.12, 0.55, 1.4, { sw: 'dark' }), F.patch(2.3, 2.12, -1.4, -0.55, { sw: 'dark' }));   // cooling inlets
  // canopy: a bubble over two side-by-side seats
  const canopy = (z0, z1, sw, off, th = 1.0) => {
    const C = collector(), nz = 14, nt = 12, t = swatchUV(sw);
    C.grid(Array.from({ length: nz + 1 }, (_, i) => {
      const u = i / nz, z = lerp(z0, z1, u), s = F.at(z), base = s.y + s.t * 0.7;
      const h = 0.62 * Math.pow(Math.sin(PI * clamp(u * 0.88 + 0.06, 0, 1)), 0.6);
      return Array.from({ length: nt + 1 }, (_, j) => {
        const a = lerp(-th, th, j / nt) * PI / 2;
        return { p: [Math.sin(a) * (s.w * 0.9 + off), base + Math.cos(a) * (h + off), z], t };
      });
    }));
    return outward(C.open(), (z) => F.at(z).y);
  };
  k.glass(canopy(1.25, -1.0, 'window', 0));
  for (const z of [0.42, -0.45]) k.add('body', canopy(z, z - 0.07, 'dark', 0.012));
  for (const x of [-0.24, 0.24]) {
    k.add('body', box(0.3, 0.4, 0.1, x, 1.76, -0.3, 'interior', [-0.2, 0, 0]), box(0.16, 0.14, 0.08, x, 1.99, -0.37, 'interior'));
  }
  k.add('body', box(0.8, 0.12, 0.14, 0, 1.66, 0.62, 'interior', [-0.3, 0, 0]));
  // wing
  const half = 4.9;
  wing(k, [
    { s: 0.35, le: 0.62, chord: 1.45, y: 0.86, t: 0.15 }, { s: 4.6, le: 0.5, chord: 1.05, y: 1.23, t: 0.12 },
    { s: 4.82, le: 0.44, chord: 0.9, y: 1.25, t: 0.11 }, { s: half, le: 0.3, chord: 0.55, y: 1.26, t: 0.09 },
  ], { flap: [0.75, 2.7], aileron: [2.75, 4.5] });
  // T-tail
  fin(k, [
    { s: 1.38, le: -2.45, chord: 1.55, t: 0.09 }, { s: 1.75, le: -2.85, chord: 1.18, t: 0.09 }, { s: 2.66, le: -3.35, chord: 0.72, t: 0.08 },
  ], 0.62);
  stabiliser(k, [{ s: 0, le: -3.3, chord: 0.72, y: 2.68, t: 0.1 }, { s: 1.35, le: -3.45, chord: 0.55, y: 2.68, t: 0.09 }, { s: 1.55, le: -3.55, chord: 0.35, y: 2.68, t: 0.08 }]);
  // gear: spring legs and wheel pants
  for (const s of [1, -1]) {
    const n = s > 0 ? 'wheel_left' : 'wheel_right';
    k.add('body', tube([s * 0.42, 0.88, mz + 0.1], [s * 1.17, 0.3, mz], 0.045, 'base', { flat: 1.9 }));
    k.part(n, [s * 1.22, 0.2, mz]);
    k.add(n, wheel(s * 1.22, 0.2, mz, 0.2, 0.15), pant(s * 1.22, 0.24, mz, 0.2, 0.13, 'trim'));
  }
  k.part('nose_gear', [0, 0.78, 1.65]);
  k.add('nose_gear', tube([0, 0.82, 1.62], [0, 0.22, 1.7], 0.045), wheel(0, 0.18, 1.7, 0.18, 0.12), pant(0, 0.23, 1.7, 0.17, 0.11, 'trim'));
  k.part('prop', [0, 1.17, 2.42]);
  k.add('prop', propeller(1.17, 2.42, 0.88, 2));
  k.add('body', tube([0.22, 0.72, 1.5], [0.24, 0.62, 1.15], 0.035, 'metal'));   // exhaust
  navLights(k, half, 1.26, 0.1);
  return {
    decal: { z: -1.9, y: 1.3, h: 0.24 },
    height: 2.75,
    fuselage: F,
    pf: { half, nose: 2.75, tail: -4.0, height: 2.75, fus: 0.58, wingY: 0.92, le: 0.62, te: -0.83, low: true, propY: 1.17, propZ: 2.42, noseGear: 1.7, mainX: 1.22 },
  };
}

// Redfern Yearling: tandem fabric taildragger, open cowl, strut-braced high wing.
function taildragger(k, spec) {
  const mz = -spec.mainsBehind;
  const F = fuselage([
    [2.1, 1.26, 0.24, 0.22, 0.24, 2.2], [1.85, 1.25, 0.34, 0.30, 0.38, 2.6], [1.15, 1.25, 0.36, 0.34, 0.45, 3.2],
    [0.7, 1.36, 0.40, 0.56, 0.55, 3.6], [-0.7, 1.36, 0.38, 0.56, 0.52, 3.6], [-1.3, 1.30, 0.30, 0.36, 0.42, 3],
    [-2.6, 1.27, 0.17, 0.25, 0.26, 2.6], [-3.9, 1.28, 0.05, 0.17, 0.12, 2.4],
  ], { noseCap: 'dark' });
  k.add('body', F.geo);
  // windscreen and tandem side windows
  k.add('body', F.patch(1.08, 0.68, -0.85, 0.85, { off: 0.012, nt: 10 }));
  for (const s of [1, -1]) {
    k.add('body', F.patch(0.6, -0.05, s * 0.55, s * 1.3), F.patch(-0.14, -0.82, s * 0.55, s * 1.3));
    k.add('body', tube(F.point(0.64, s * 0.52, 0.012), F.point(-0.85, s * 0.52, 0.012), 0.018, 'trim'));
  }
  // exposed cylinder heads and exhaust
  for (const s of [1, -1]) {
    for (const z of [1.78, 1.55]) k.add('body', box(0.2, 0.17, 0.15, s * 0.42, 1.24, z, 'metal'), box(0.04, 0.2, 0.17, s * 0.48, 1.24, z, 'dark'));
    k.add('body', tube([s * 0.3, 0.98, 1.65], [s * 0.34, 0.78, 1.3], 0.035, 'dark'));
  }
  const half = 5.35;
  wing(k, [
    { s: 0.1, le: 0.62, chord: 1.55, y: 1.97, t: 0.13 }, { s: 4.8, le: 0.62, chord: 1.55, y: 2.08, t: 0.13 },
    { s: 5.1, le: 0.55, chord: 1.38, y: 2.09, t: 0.11 }, { s: 5.28, le: 0.42, chord: 1.05, y: 2.09, t: 0.1 }, { s: half, le: 0.22, chord: 0.6, y: 2.1, t: 0.08 },
  ], { flap: null, aileron: [2.9, 5.05], hinge: 0.76 });
  for (const s of [1, -1]) {   // lift struts in a V, and a jury strut
    const foot = [s * 0.38, 0.9, 0.35];
    k.add('body', tube(foot, [s * 2.75, 1.95, 0.3], 0.03, 'base', { flat: 2 }), tube([s * 0.38, 0.9, -0.1], [s * 2.75, 1.95, -0.55], 0.03, 'base', { flat: 2 }));
    k.add('body', tube([s * 1.6, 1.4, 0.33], [s * 1.6, 2.0, 0.1], 0.015, 'base'));
  }
  // rounded fin and stabiliser
  fin(k, [
    { s: 1.36, le: -2.85, chord: 1.3, t: 0.05 }, { s: 1.62, le: -3.2, chord: 1.0, t: 0.05 }, { s: 2.05, le: -3.4, chord: 0.9, t: 0.05 },
    { s: 2.34, le: -3.55, chord: 0.66, t: 0.04 }, { s: 2.47, le: -3.75, chord: 0.34, t: 0.04 },
  ], 0.45);
  stabiliser(k, [
    { s: 0, le: -3.0, chord: 1.05, y: 1.35, t: 0.05 }, { s: 1.0, le: -3.15, chord: 0.95, y: 1.35, t: 0.05 },
    { s: 1.45, le: -3.35, chord: 0.7, y: 1.35, t: 0.04 }, { s: 1.65, le: -3.6, chord: 0.35, y: 1.35, t: 0.04 },
  ], 0.52);
  for (const s of [1, -1]) k.add('body', tube([s * 1.0, 1.36, -3.55], [0, 2.1, -3.75], 0.008, 'metal'), tube([s * 1.0, 1.34, -3.55], [s * 0.1, 1.17, -3.6], 0.008, 'metal'));
  // gear: V legs ahead of the centre of gravity, fat tyres, a little tailwheel
  for (const s of [1, -1]) {
    const n = s > 0 ? 'wheel_left' : 'wheel_right';
    k.add('body', tube([s * 0.34, 0.88, mz + 0.35], [s * 0.92, 0.3, mz], 0.03, 'base', { flat: 1.8 }), tube([s * 0.34, 0.88, mz - 0.45], [s * 0.92, 0.3, mz], 0.03, 'base', { flat: 1.8 }));
    k.add('body', tube([s * 0.92, 0.3, mz], [0, 0.6, mz - 0.02], 0.02, 'metal'));
    k.part(n, [s * 1.0, 0.3, mz]);
    k.add(n, wheel(s * 1.02, 0.3, mz, 0.3, 0.22));
  }
  const ty = tailwheelY(spec, -3.75);
  k.part('tail_wheel', [0, 1.16, -3.62]);
  k.add('tail_wheel', tube([0, 1.18, -3.5], [0, ty + 0.11, -3.75], 0.022), wheel(0, ty + 0.11, -3.75, 0.11, 0.08));
  k.part('prop', [0, 1.26, 2.14]);
  k.add('prop', propeller(1.26, 2.14, 0.96, 2, { spinner: 0.13 }));
  navLights(k, half, 2.1, -0.1);
  return {
    decal: { z: -1.75, y: 1.31, h: 0.24 },
    height: 2.5, fuselage: F,
    pf: { half, nose: 2.45, tail: -4.05, height: 2.5, fus: 0.45, wingY: 2.0, le: 0.62, te: -0.93, propY: 1.26, propZ: 2.14, mainX: 1.02 },
  };
}
// Where the tailwheel's bottom goes so the plane sits at its sit angle (level frame).
const tailwheelY = (spec, z) => Math.abs(z + spec.mainsBehind) * Math.tan(spec.sitPitch);

// Vantor Whimbrel: sleek four-seat retractable with tip tanks and a swept fin.
function lowWing(k, spec) {
  const mz = -spec.mainsBehind;
  const F = fuselage([
    [3.0, 1.24, 0.19, 0.19, 0.19, 2.2], [2.75, 1.23, 0.40, 0.34, 0.40, 2.3], [2.0, 1.22, 0.55, 0.45, 0.53, 2.6],
    [1.1, 1.28, 0.63, 0.55, 0.57, 2.8], [0.3, 1.36, 0.65, 0.68, 0.63, 2.8], [-0.8, 1.36, 0.58, 0.62, 0.55, 2.6],
    [-2.2, 1.38, 0.34, 0.36, 0.33, 2.3], [-3.8, 1.45, 0.13, 0.19, 0.16, 2], [-4.6, 1.48, 0.03, 0.08, 0.07, 2],
  ]);
  k.add('body', F.geo);
  k.add('body', F.patch(2.7, 1.75, -0.4, 0.4, { sw: 'dark', off: 0.004 }));
  k.add('body', F.patch(2.98, 2.8, 0.5, 1.45, { sw: 'dark' }), F.patch(2.98, 2.8, -1.45, -0.5, { sw: 'dark' }));
  k.add('body', F.patch(1.55, 0.8, -1.0, 1.0, { off: 0.012, nt: 12 }));                         // windscreen
  for (const s of [1, -1]) {
    k.add('body', F.patch(0.72, -0.02, s * 0.62, s * 1.2), F.patch(-0.14, -0.9, s * 0.62, s * 1.16));
    k.add('body', F.patch(-1.0, -1.55, s * 0.68, (u) => s * lerp(1.08, 0.7, u)));              // pointed rear window
  }
  const half = 5.0;
  wing(k, [
    { s: 0.4, le: 0.95, chord: 2.05, y: 0.9, t: 0.14 }, { s: 1.3, le: 0.72, chord: 1.75, y: 0.99, t: 0.14 },
    { s: half, le: 0.3, chord: 0.98, y: 1.42, t: 0.11 },
  ], { flap: [0.85, 2.85], aileron: [2.9, 4.7] });
  for (const s of [1, -1]) {   // tip tanks: capsules with a trim nose
    const tank = new THREE.CapsuleGeometry(0.2, 1.15, 6, 14).rotateX(PI / 2).translate(s * (half + 0.14), 1.43, -0.12);
    k.add('body', swatch(tank, 'base'));
    k.add('body', swatch(new THREE.SphereGeometry(0.203, 14, 8, 0, PI * 2, 0, PI / 2).rotateX(PI / 2).translate(s * (half + 0.14), 1.43, 0.46), 'trim'));
  }
  fin(k, [
    { s: 1.45, le: -2.55, chord: 1.95, t: 0.07 }, { s: 1.85, le: -3.2, chord: 1.38, t: 0.08 }, { s: 2.75, le: -4.0, chord: 0.82, t: 0.07 },
    { s: 2.92, le: -4.22, chord: 0.55, t: 0.06 },
  ], 0.62);
  stabiliser(k, [
    { s: 0, le: -3.35, chord: 1.15, y: 1.45, t: 0.09 }, { s: 1.85, le: -3.95, chord: 0.66, y: 1.5, t: 0.08 }, { s: 2.02, le: -4.1, chord: 0.45, y: 1.5, t: 0.07 },
  ]);
  // retractable gear: mains fold inward into the wing, the nose wheel folds back under the cowl
  for (const s of [1, -1]) {
    const n = s > 0 ? 'gear_left' : 'gear_right', x = s * 1.45;
    k.part(n, [x, 0.88, mz]);
    k.add(n, tube([x, 0.9, mz], [x, 0.25, mz], 0.045), tube([x, 0.6, mz], [x - s * 0.02, 0.85, mz + 0.22], 0.022), wheel(x, 0.25, mz, 0.25, 0.17),
      box(0.03, 0.5, 0.34, x + s * 0.11, 0.58, mz, 'base'));
  }
  k.part('nose_gear', [0, 0.86, 1.95]);
  k.add('nose_gear', tube([0, 0.9, 1.93], [0, 0.21, 2.08], 0.045), wheel(0, 0.2, 2.08, 0.2, 0.13));
  k.part('prop', [0, 1.24, 3.08]);
  k.add('prop', propeller(1.24, 3.08, 0.96, 3, { spinner: 0.22 }));
  k.add('body', tube([-0.25, 0.75, 2.0], [-0.27, 0.66, 1.6], 0.04, 'metal'));
  navLights(k, half + 0.34, 1.43, 0);
  return {
    decal: { z: -2.05, y: 1.4, h: 0.3 },
    height: 2.92, fuselage: F,
    pf: { half: half + 0.35, nose: 3.4, tail: -4.65, height: 2.92, fus: 0.66, wingY: 0.96, le: 0.82, te: -1.0, low: true, propY: 1.24, propZ: 3.08, noseGear: 2.08, mainX: 1.45, tie: 4.3 },
  };
}

// Tarbox Muskeg: boxy bush hauler on tundra tyres, big wing, big round cowl, belly pod.
function bush(k, spec) {
  const mz = -spec.mainsBehind;
  const F = fuselage([
    [2.55, 1.62, 0.50, 0.50, 0.50, 2], [2.3, 1.62, 0.61, 0.60, 0.60, 2], [1.55, 1.62, 0.60, 0.58, 0.60, 2.4],
    [1.0, 1.72, 0.66, 0.82, 0.68, 4.5], [-0.8, 1.72, 0.66, 0.82, 0.68, 4.5], [-1.9, 1.68, 0.46, 0.55, 0.50, 3.5],
    [-3.4, 1.66, 0.20, 0.28, 0.26, 2.8], [-4.55, 1.72, 0.06, 0.17, 0.12, 2.4],
  ], { noseCap: 'dark' });
  k.add('body', F.geo);
  // the engine face inside the cowl ring
  const ring = new THREE.TorusGeometry(0.45, 0.07, 8, 28).translate(0, 1.62, 2.54);
  k.add('body', swatch(ring, 'trim'));
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * PI * 2;
    k.add('body', tube([Math.sin(a) * 0.14, 1.62 + Math.cos(a) * 0.14, 2.56], [Math.sin(a) * 0.38, 1.62 + Math.cos(a) * 0.38, 2.56], 0.055, 'metal', { seg: 6 }));
  }
  k.add('body', F.patch(1.5, 1.04, -0.9, 0.9, { off: 0.012, nt: 12 }));
  for (const s of [1, -1]) {
    k.add('body', F.patch(0.9, 0.12, s * 0.5, s * 1.3), F.patch(0.02, -0.72, s * 0.5, s * 1.3), F.patch(-0.84, -1.45, s * 0.55, (u) => s * lerp(1.25, 0.9, u)));
    k.add('body', tube([s * 0.4, 1.1, 2.0], [s * 0.45, 0.82, 1.55], 0.05, 'dark'));
    k.add('body', box(0.28, 0.04, 0.5, s * 0.78, 1.02, 0.5, 'dark'));                          // boarding step
  }
  // cargo pod
  const pod = fuselage([[1.45, 0.95, 0.08, 0.08, 0.08], [1.1, 0.93, 0.34, 0.2, 0.2, 3], [-0.6, 0.93, 0.36, 0.22, 0.2, 3], [-1.4, 1.02, 0.08, 0.08, 0.06]], { n: 20, noseCap: 'trim' });
  k.add('body', swatch(pod.geo, 'trim'));
  const half = 5.95;
  wing(k, [
    { s: 0.1, le: 0.82, chord: 1.8, y: 2.55, t: 0.15 }, { s: 5.45, le: 0.82, chord: 1.78, y: 2.74, t: 0.14 },
    { s: 5.75, le: 0.74, chord: 1.55, y: 2.75, t: 0.12 }, { s: half, le: 0.55, chord: 1.0, y: 2.62, t: 0.09 },
  ], { flap: [0.8, 3.35], aileron: [3.4, 5.5], hinge: 0.72 });
  for (const s of [1, -1]) {
    k.add('body', tube([s * 0.62, 1.12, 0.45], [s * 3.1, 2.55, 0.45], 0.045, 'base', { flat: 2.2 }), tube([s * 0.62, 1.12, -0.05], [s * 3.1, 2.55, -0.4], 0.04, 'base', { flat: 2.2 }));
    k.add('body', tube([s * 1.85, 1.84, 0.45], [s * 1.85, 2.6, 0.2], 0.022, 'base'));
  }
  fin(k, [
    { s: 1.8, le: -3.0, chord: 1.75, t: 0.08 }, { s: 2.2, le: -3.5, chord: 1.3, t: 0.08 }, { s: 3.15, le: -3.85, chord: 1.0, t: 0.07 },
    { s: 3.38, le: -4.0, chord: 0.72, t: 0.06 },
  ], 0.55);
  stabiliser(k, [
    { s: 0, le: -3.55, chord: 1.3, y: 1.82, t: 0.08 }, { s: 2.0, le: -3.7, chord: 1.05, y: 1.82, t: 0.07 }, { s: 2.22, le: -3.9, chord: 0.75, y: 1.82, t: 0.06 },
  ], 0.55);
  for (const s of [1, -1]) k.add('body', tube([s * 1.4, 1.8, -4.15], [s * 0.12, 1.6, -4.0], 0.02, 'metal'));
  // tall bungee gear on tundra tyres
  for (const s of [1, -1]) {
    const n = s > 0 ? 'wheel_left' : 'wheel_right', x = s * 1.38;
    k.add('body', tube([s * 0.52, 1.12, mz + 0.45], [s * 1.22, 0.47, mz], 0.05, 'base', { flat: 1.6 }), tube([s * 0.52, 1.12, mz - 0.55], [s * 1.22, 0.47, mz], 0.05, 'base', { flat: 1.6 }));
    k.add('body', tube([s * 1.22, 0.47, mz], [0, 0.82, mz], 0.035, 'metal'), tube([s * 1.05, 0.65, mz], [s * 0.6, 1.28, mz], 0.055, 'metal'));
    k.part(n, [x, 0.46, mz]);
    k.add(n, wheel(x, 0.46, mz, 0.46, 0.4));
  }
  const ty = tailwheelY(spec, -4.45);
  k.part('tail_wheel', [0, 1.55, -4.25]);
  k.add('tail_wheel', tube([0, 1.62, -4.1], [0, ty + 0.2, -4.45], 0.045), wheel(0, ty + 0.2, -4.45, 0.2, 0.16));
  k.part('prop', [0, 1.62, 2.66]);
  k.add('prop', propeller(1.62, 2.66, 1.18, 3, { spinner: 0.2 }));
  navLights(k, half, 2.65, 0.1);
  return {
    decal: { z: -2.25, y: 1.68, h: 0.32 },
    height: 3.38, fuselage: F,
    pf: { half, nose: 3.0, tail: -4.75, height: 3.38, fus: 0.68, wingY: 2.55, le: 0.82, te: -0.98, propY: 1.62, propZ: 2.66, mainX: 1.38 },
  };
}

// Corvin Gadfly: single-seat aerobatic biplane, open cockpit, radial engine, wires everywhere.
function biplane(k, spec) {
  const mz = -spec.mainsBehind;
  const F = fuselage([
    [1.95, 1.36, 0.50, 0.50, 0.50, 2], [1.7, 1.36, 0.57, 0.57, 0.57, 2], [1.2, 1.34, 0.48, 0.50, 0.52, 2.2],
    [0.4, 1.33, 0.44, 0.48, 0.54, 2.6], [-0.6, 1.36, 0.40, 0.46, 0.48, 2.6], [-1.8, 1.39, 0.23, 0.30, 0.29, 2.3], [-3.05, 1.43, 0.06, 0.17, 0.12, 2],
  ], { noseCap: 'dark' });
  k.add('body', F.geo);
  const ring = new THREE.TorusGeometry(0.46, 0.085, 10, 28).translate(0, 1.36, 1.94);
  k.add('body', swatch(ring, 'trim'));
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * PI * 2;
    k.add('body', tube([Math.sin(a) * 0.13, 1.36 + Math.cos(a) * 0.13, 1.97], [Math.sin(a) * 0.4, 1.36 + Math.cos(a) * 0.4, 1.97], 0.07, 'metal', { seg: 7 }));
    k.add('body', tube([Math.sin(a) * 0.3, 1.36 + Math.cos(a) * 0.3, 1.98], [Math.sin(a) * 0.3, 1.36 + Math.cos(a) * 0.3, 2.02], 0.1, 'dark', { seg: 8 }));
  }
  // open cockpit: a dark tub, coaming, windscreen and headrest fairing
  k.add('body', F.patch(0.0, -0.72, -0.62, 0.62, { sw: 'interior', off: 0.006 }));
  const rim = new THREE.TorusGeometry(0.3, 0.04, 6, 24).rotateX(PI / 2).scale(1, 1, 1.25).translate(0, F.at(-0.36).y + F.at(-0.36).t + 0.005, -0.36);
  k.add('body', swatch(rim, 'dark'));
  const screen = new THREE.CylinderGeometry(0.3, 0.34, 0.24, 16, 1, true, -0.9, 1.8).translate(0, F.at(0.05).y + F.at(0.05).t + 0.1, -0.24);
  k.glass(swatch(screen, 'window'));
  k.add('body', box(0.26, 0.24, 0.1, 0, 1.86, -0.7, 'interior'));
  const hump = new THREE.SphereGeometry(1, 16, 10).scale(0.2, 0.22, 0.75).translate(0, 1.79, -1.2);
  k.add('body', swatch(hump, 'trim'));
  // two staggered wings, rounded tips; ailerons on the lower pair
  const tips = (x0, le, chord, y0, y1, half) => [
    { s: x0, le, chord, y: y0, t: 0.12 }, { s: half - 0.45, le: le - 0.02, chord, y: y1, t: 0.12 },
    { s: half - 0.2, le: le - 0.08, chord: chord * 0.85, y: y1, t: 0.1 }, { s: half, le: le - 0.3, chord: chord * 0.42, y: y1, t: 0.08 },
  ];
  wing(k, tips(0.0, 0.92, 1.08, 2.36, 2.4, 3.25), {});
  wing(k, tips(0.35, 0.42, 0.98, 0.93, 1.08, 3.0), { aileron: [1.3, 2.65], hinge: 0.7 });
  for (const s of [1, -1]) {
    for (const z of [0.5, -0.05]) k.add('body', tube([s * 2.15, 1.04, z - 0.28], [s * 2.25, 2.37, z + 0.2], 0.028, 'base', { flat: 1.8 }));
    k.add('body', tube([s * 2.15, 1.04, -0.33], [s * 2.25, 2.37, 0.7], 0.02, 'base'));          // N strut diagonal
    for (const z of [0.4, -0.02]) k.add('body', tube([s * 0.42, 1.05, z], [s * 2.2, 2.36, z + 0.2], 0.008, 'metal', { seg: 4 }), tube([s * 0.3, 1.85, z + 0.25], [s * 2.15, 1.05, z - 0.25], 0.008, 'metal', { seg: 4 }));
    k.add('body', tube([s * 0.3, 1.76, 0.75], [s * 0.45, 2.37, 0.7], 0.022, 'metal'), tube([s * 0.3, 1.78, 0.2], [s * 0.45, 2.37, 0.2], 0.022, 'metal'), tube([s * 0.3, 1.76, 0.75], [s * 0.45, 2.37, 0.2], 0.014, 'metal'));
  }
  fin(k, [
    { s: 1.45, le: -2.2, chord: 1.15, t: 0.06 }, { s: 1.72, le: -2.5, chord: 0.95, t: 0.06 }, { s: 2.2, le: -2.68, chord: 0.82, t: 0.05 },
    { s: 2.46, le: -2.85, chord: 0.58, t: 0.05 }, { s: 2.56, le: -3.02, chord: 0.3, t: 0.04 },
  ], 0.45);
  stabiliser(k, [
    { s: 0, le: -2.35, chord: 0.9, y: 1.43, t: 0.06 }, { s: 0.9, le: -2.5, chord: 0.78, y: 1.43, t: 0.05 }, { s: 1.22, le: -2.7, chord: 0.55, y: 1.43, t: 0.05 },
    { s: 1.36, le: -2.9, chord: 0.28, y: 1.43, t: 0.04 },
  ], 0.5);
  for (const s of [1, -1]) k.add('body', tube([s * 0.85, 1.45, -2.85], [0, 2.2, -3.0], 0.007, 'metal', { seg: 4 }));
  for (const s of [1, -1]) {
    const n = s > 0 ? 'wheel_left' : 'wheel_right', x = s * 0.9;
    k.add('body', tube([s * 0.35, 0.95, mz + 0.2], [s * 0.86, 0.3, mz], 0.038, 'base', { flat: 2.2 }), tube([s * 0.3, 0.92, mz - 0.45], [s * 0.86, 0.3, mz], 0.024, 'metal'));
    k.part(n, [x, 0.25, mz]);
    k.add(n, wheel(x, 0.25, mz, 0.25, 0.15), pant(x, 0.3, mz, 0.24, 0.15, 'trim'));
  }
  const ty = tailwheelY(spec, -2.95);
  k.part('tail_wheel', [0, 1.3, -2.82]);
  k.add('tail_wheel', tube([0, 1.34, -2.7], [0, ty + 0.1, -2.95], 0.022), wheel(0, ty + 0.1, -2.95, 0.1, 0.07));
  k.part('prop', [0, 1.36, 2.12]);
  k.add('prop', propeller(1.36, 2.12, 0.98, 2, { spinner: 0.16 }));
  navLights(k, 3.25, 2.4, 0.55);
  return {
    decal: { z: -1.55, y: 1.39, h: 0.22 },
    height: 2.56, fuselage: F,
    pf: { half: 3.25, nose: 2.45, tail: -3.15, height: 2.56, fus: 0.55, wingY: 1.02, le: 0.6, te: -0.56, low: true, propY: 1.36, propZ: 2.12, mainX: 0.9, tie: 2.6, gust: [0.45, 1.66, -0.25] },
  };
}

// ============================================================================================
// Liveries. rel = height on the fuselage, −1 belly … 0 middle … 1 top. Returns 'base' | 'trim' | 'dark'.
// ============================================================================================
const stripe = (v, mid, w) => Math.abs(v - mid) < w;
const LIVERY = {
  trainer: {
    fus: (z, rel) => (z > 2.02 || rel < -0.72 || stripe(rel, -0.12 + Math.max(0, -1 - z) * 0.2, 0.11) || stripe(rel, -0.36 + Math.max(0, -1 - z) * 0.2, 0.04) ? 'trim' : 'base'),
    wing: (s, c) => (s > 0.93 ? 'trim' : s < 0.2 && c > 0.62 ? 'dark' : stripe(s, 0.82, 0.03) ? 'trim' : 'base'),
    fin: (h, c) => (h > 0.62 && h < 0.82 ? 'trim' : 'base'),
  },
  taildragger: {
    fus: (z, rel) => (z > 1.15 || stripe(rel, -0.08, 0.07) || stripe(rel, -0.27, 0.025) ? 'trim' : 'base'),
    wing: (s, c) => (s > 0.91 || stripe(s, 0.86, 0.012) ? 'trim' : 'base'),
    fin: (h, c) => (c > 0.45 && h > 0.15 ? 'trim' : 'base'),
  },
  lowWing: {
    fus: (z, rel) => {
      const lift = Math.max(0, 0.3 - z) * 0.16;                 // the stripes sweep up toward the tail
      return stripe(rel, -0.18 + lift, 0.13) ? 'trim' : stripe(rel, 0.05 + lift, 0.028) || stripe(rel, -0.42 + lift, 0.028) ? 'trim' : rel < -0.82 ? 'dark' : 'base';
    },
    wing: (s, c) => (stripe(s - c * 0.12, 0.66, 0.035) || stripe(s - c * 0.12, 0.75, 0.014) ? 'trim' : 'base'),
    fin: (h, c) => (stripe(h + c * 0.5, 0.82, 0.13) || stripe(h + c * 0.5, 0.58, 0.035) ? 'trim' : 'base'),
  },
  bush: {
    fus: (z, rel) => (rel < -0.08 || z > 2.28 ? 'trim' : stripe(rel, 0.04, 0.035) ? 'dark' : 'base'),
    wing: (s, c) => (s > 0.86 || c < 0.07 ? 'trim' : stripe(s, 0.82, 0.014) ? 'dark' : 'base'),
    fin: (h, c) => (h > 0.68 ? 'trim' : stripe(h, 0.62, 0.03) ? 'dark' : 'base'),
  },
  biplane: {
    fus: (z, rel) => (z > 1.62 || (Math.abs(rel) < 0.55 - Math.max(0, 1.4 - z) * 0.14) ? 'trim' : 'base'),
    wing: (s, c) => ((s > 0.3 && Math.floor((s + c * 0.16) * 11) % 2 === 0) || s > 0.93 ? 'trim' : 'base'),
    fin: (h, c) => (Math.floor((h - c * 0.5) * 7 + 10) % 2 === 0 ? 'trim' : 'base'),
  },
};

const BUILDERS = { trainer, taildragger, lowWing, bush, biplane };
export const BUILT_TYPES = Object.keys(BUILDERS);
const built = new Map();

export function buildPlane(type) {
  let m = built.get(type);
  if (m) return m;
  const spec = PLANE_SPECS[type], k = kit();
  const info = (BUILDERS[type] || trainer)(k, spec);
  const sit = spec.sitPitch || 0;
  const pf = walkaround({ ...info.pf, sit, mainZ: -spec.mainsBehind });
  const d = info.decal, F = info.fuselage, L = d.h * 2.5;
  const decal = { ...d, x: F.half(d.z, d.y), yaw: Math.atan((F.half(d.z + L, d.y) - F.half(d.z - L, d.y)) / (2 * L)) };
  m = { parts: k.finish(), sit, pf, decal, height: info.height, mainZ: -spec.mainsBehind, fuselage: F };
  built.set(type, m);
  return m;
}

// ---------------- paint ----------------
const paints = new Map();
const hexRGB = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];

function canvasTexture(rgb, srgb) {
  const c = document.createElement('canvas');
  c.width = c.height = TEX;
  c.getContext('2d').putImageData(new ImageData(rgb, TEX, TEX), 0, 0);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function paintFor(type, base = 0xf2f2ee, trim = 0xb3261e) {
  const key = `${type}:${base}:${trim}`;
  let m = paints.get(key);
  if (m) return m;
  const F = buildPlane(type).fuselage, L = LIVERY[type];
  const colors = { base: hexRGB(base), trim: hexRGB(trim), rubber: [26, 27, 29], metal: [150, 156, 163], dark: [34, 37, 42], window: [28, 42, 58], red: [190, 30, 24], interior: [46, 42, 38] };
  // roughness, metalness of each
  const finish = { base: [0.38, 0.08], trim: [0.36, 0.1], rubber: [0.95, 0], metal: [0.34, 0.85], dark: [0.55, 0.2], window: [0.06, 0.75], red: [0.4, 0.1], interior: [0.85, 0] };
  const rgb = new Uint8ClampedArray(TEX * TEX * 4), orm = new Uint8ClampedArray(TEX * TEX * 4);
  const set = (px, py, name) => {
    const i = (py * TEX + px) * 4, c = colors[name], f = finish[name];
    rgb[i] = c[0]; rgb[i + 1] = c[1]; rgb[i + 2] = c[2]; rgb[i + 3] = 255;
    orm[i] = 255; orm[i + 1] = f[0] * 255; orm[i + 2] = f[1] * 255; orm[i + 3] = 255;
  };
  for (let px = 0; px < TEX; px++) {
    const z = F.zMin + ((px + 0.5) / TEX) * (F.zMax - F.zMin), s = F.at(z);
    for (let py = 0; py < ROWS.fus[1]; py++) {
      const y = F.point(z, ((py + 0.5) / ROWS.fus[1]) * Math.PI * 2)[1];
      set(px, py, L.fus(z, (y - s.y) / (y >= s.y ? s.t : s.b)));
    }
    const u = (px + 0.5) / TEX;
    for (let py = 0; py < ROWS.wing[1]; py++) set(px, ROWS.wing[0] + py, L.wing(u, (py + 0.5) / ROWS.wing[1]));
    for (let py = 0; py < ROWS.fin[1]; py++) set(px, ROWS.fin[0] + py, L.fin(u, (py + 0.5) / ROWS.fin[1]));
    const name = SWATCHES[Math.floor(px / (TEX / SWATCHES.length))];
    for (let py = 0; py < ROWS.sw[1]; py++) set(px, ROWS.sw[0] + py, name);
  }
  const mr = canvasTexture(orm, false);
  m = new THREE.MeshStandardMaterial({ map: canvasTexture(rgb, true), roughnessMap: mr, metalnessMap: mr, roughness: 1, metalness: 1 });
  m.name = 'paint';
  paints.set(key, m);
  return m;
}

export const glassMaterial = new THREE.MeshStandardMaterial({ color: 0x1c2c3e, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
glassMaterial.name = 'glass';
