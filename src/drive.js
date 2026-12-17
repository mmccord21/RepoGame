// Road routing on the town grid + a simple AI driver (used by the debtor's car and ambient traffic).
// Coordinates: forward = (sin rot, cos rot); "right" of a heading (dx, dz) is (-dz, dx).

export function makeRoadGraph(world) {
  const grid = world.roads.filter((r) => !r.spur);   // spur roads (e.g. to the marina) aren't part of the grid
  const xs = [...new Set(grid.filter((r) => r.axis === 'z').map((r) => r.coord))].sort((a, b) => a - b); // N–S roads (x = const)
  const zs = [...new Set(grid.filter((r) => r.axis === 'x').map((r) => r.coord))].sort((a, b) => a - b); // E–W roads (z = const)
  return { xs, zs };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Snap a point onto the nearest road centerline.
function snap(g, p) {
  let ns = null, ew = null;
  g.xs.forEach((x, i) => { const d = Math.abs(p.x - x); if (!ns || d < ns.d) ns = { x, z: clamp(p.z, g.zs[0], g.zs.at(-1)), axis: 'ns', i, d }; });
  g.zs.forEach((z, j) => { const d = Math.abs(p.z - z); if (!ew || d < ew.d) ew = { x: clamp(p.x, g.xs[0], g.xs.at(-1)), z, axis: 'ew', j, d }; });
  return ns.d <= ew.d ? ns : ew;
}

// The two intersections bounding a snapped point's road segment.
function bounds(g, s) {
  if (s.axis === 'ns') {
    let k = 0; while (k < g.zs.length - 2 && g.zs[k + 1] <= s.z) k++;
    return [[s.i, k], [s.i, k + 1]];
  }
  let k = 0; while (k < g.xs.length - 2 && g.xs[k + 1] <= s.x) k++;
  return [[k, s.j], [k + 1, s.j]];
}

const P = (g, [i, j]) => ({ x: g.xs[i], z: g.zs[j] });
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Shortest road route between two arbitrary points. Returns road points (A, intersections…, B).
export function route(g, from, to) {
  const A = snap(g, from), B = snap(g, to);
  const ba = bounds(g, A), bb = bounds(g, B);
  const sameSeg = ba[0] + '' === bb[0] + '' && ba[1] + '' === bb[1] + '';
  if (sameSeg) return [A, B];
  // Dijkstra over intersections
  const key = ([i, j]) => `${i},${j}`;
  const D = new Map(), prev = new Map(), done = new Set();
  for (const n of ba) { D.set(key(n), dist(A, P(g, n))); prev.set(key(n), null); }
  const targets = new Map(bb.map((n) => [key(n), dist(P(g, n), B)]));
  let best = null, bestCost = Infinity;
  while (true) {
    let cur = null, cd = Infinity;
    for (const [k, d] of D) if (!done.has(k) && d < cd) { cd = d; cur = k; }
    if (cur === null || cd >= bestCost) break;
    done.add(cur);
    if (targets.has(cur) && cd + targets.get(cur) < bestCost) { bestCost = cd + targets.get(cur); best = cur; }
    const [i, j] = cur.split(',').map(Number);
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (a < 0 || b < 0 || a >= g.xs.length || b >= g.zs.length) continue;
      const k = `${a},${b}`, nd = cd + dist(P(g, [i, j]), P(g, [a, b]));
      if (!D.has(k) || nd < D.get(k)) { D.set(k, nd); prev.set(k, cur); }
    }
  }
  if (!best) return [A, B];
  const nodes = [];
  for (let k = best; k; k = prev.get(k)) nodes.unshift(P(g, k.split(',').map(Number)));
  return [A, ...nodes, B];
}

// Offset a list of road points into the right-hand lane.
export function laneOffset(points, lane = 3.3) {
  const out = [];
  for (let k = 0; k < points.length; k++) {
    const a = points[Math.max(0, k - 1)], b = points[k], c = points[Math.min(points.length - 1, k + 1)];
    let dx = (k > 0 ? b.x - a.x : c.x - b.x), dz = (k > 0 ? b.z - a.z : c.z - b.z);
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    out.push({ x: b.x - dz * lane, z: b.z + dx * lane });
  }
  return out;
}

export function randomIntersection(g, rng) {
  return P(g, [Math.floor(rng() * g.xs.length), Math.floor(rng() * g.zs.length)]);
}

// Steers a Vehicle along a list of waypoints. Last waypoint may carry {rot} to park precisely.
export class AIDriver {
  constructor(vehicle, { cruise = 11 } = {}) {
    this.v = vehicle; this.cruise = cruise;
    this.path = []; this.i = 0; this.done = true; this.reverse = 0; this.stuck = 0; this.detour = 0; this.blockedT = 0;
  }
  setPath(points, { reverseFirst = 0 } = {}) {
    this.path = points; this.i = 0; this.done = points.length === 0; this.reverse = reverseFirst; this.stuck = 0;
  }
  // blockers: [{x, z}] — anything this car should brake for.
  update(dt, colliders, blockers = []) {
    const v = this.v;
    if (this.done) { v.update(dt, { throttle: 0, steer: 0, handbrake: true }, colliders); return; }
    if (this.reverse > 0) { this.reverse -= dt; v.update(dt, { throttle: -0.6, steer: 0 }, colliders); return; }
    const last = this.i === this.path.length - 1;
    let wp = this.path[this.i];
    let d = Math.hypot(wp.x - v.x, wp.z - v.z);
    if (d < (last ? 1.2 : 4.5)) {
      if (last) { // park precisely
        v.x = wp.x; v.z = wp.z; if (wp.rot !== undefined) v.rot = wp.rot; v.speed = 0; v.sync();
        this.done = true; return;
      }
      this.i++; wp = this.path[this.i]; d = Math.hypot(wp.x - v.x, wp.z - v.z);
    }
    // When blocked for a while, swing out to the left and go around.
    let aimX = wp.x, aimZ = wp.z;
    if (this.detour > 0) {
      this.detour -= dt;
      const fx0 = Math.sin(v.rot), fz0 = Math.cos(v.rot);
      aimX = v.x + fx0 * 8 + fz0 * 3.5; aimZ = v.z + fz0 * 8 - fx0 * 3.5;   // left of heading
    }
    let diff = Math.atan2(aimX - v.x, aimZ - v.z) - v.rot;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const steer = clamp(diff * 2.4, -1, 1);
    let want = Math.abs(diff) > 0.6 ? 4.5 : this.cruise;
    const remain = this.path.length - this.i;
    if (remain <= 2) want = Math.min(want, 2 + d * 0.35);
    // brake for anything in front of us
    const fx = Math.sin(v.rot), fz = Math.cos(v.rot);
    const circles = [];
    let blocked = false;
    for (const b of blockers) {
      if (b === v) continue;
      const rx = b.x - v.x, rz = b.z - v.z;
      if (Math.abs(rx) > 14 || Math.abs(rz) > 14) continue;
      circles.push({ x: b.x, z: b.z, r: 1.3 });
      const ahead = rx * fx + rz * fz, side = Math.abs(rx * fz - rz * fx);
      if (this.detour <= 0 && ahead > 0 && ahead < 11 && side < 2.4) { want = Math.min(want, Math.max(0, (ahead - 5) * 0.8)); blocked = true; }
    }
    this.blockedT = blocked && Math.abs(v.speed) < 0.5 ? (this.blockedT || 0) + dt : 0;
    if (this.blockedT > 2.5) { this.detour = 2.2; this.blockedT = 0; }
    let throttle = 0, handbrake = false;
    if (v.speed < want - 0.5) throttle = 1;
    else if (v.speed > want + 1) throttle = -1;
    if (want < 0.3 && v.speed < 0.6) { throttle = 0; handbrake = true; }
    v.update(dt, { throttle, steer, handbrake }, colliders, circles);
    // unstick: if we're trying to move but can't, hop to the next waypoint
    if (want > 1 && Math.abs(v.speed) < 0.4) this.stuck += dt; else this.stuck = 0;
    if (this.stuck > 3) {
      this.stuck = 0; v.x = wp.x; v.z = wp.z;
      const nx = this.path[Math.min(this.i + 1, this.path.length - 1)];
      v.rot = Math.atan2(nx.x - wp.x, nx.z - wp.z) || v.rot; v.sync();
    }
  }
}
