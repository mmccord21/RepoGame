// Height of whatever someone is standing on. The town is flat, but roads, lots and kerbed
// sidewalks sit a few centimetres proud of the grass: enough to swallow a pair of shoes.
import { G } from '../game.js';

const SIDEWALK = 2, KERB = 0.08, PAVED = 0.035;
let grid = null;

function streets() {
  if (!grid) {
    const streets = (G.world?.roads || []).filter((r) => r.width === 14);
    const ns = streets.filter((r) => r.axis === 'z').map((r) => r.coord);
    const ew = streets.filter((r) => r.axis === 'x').map((r) => r.coord);
    if (!ns.length || !ew.length) return null;
    grid = { ns, ew, minX: Math.min(...ns), maxX: Math.max(...ns), minZ: Math.min(...ew), maxZ: Math.max(...ew) };
  }
  return grid;
}

// Move a spot that's out in the traffic back onto the kerb.
export function offStreet(x, z) {
  const g = streets();
  if (!g || x < g.minX - 7 || x > g.maxX + 7 || z < g.minZ - 7 || z > g.maxZ + 7) return { x, z };
  for (const c of g.ns) if (Math.abs(x - c) < 7.4) x = c + (x < c ? -7.7 : 7.7);
  for (const c of g.ew) if (Math.abs(z - c) < 7.4) z = c + (z < c ? -7.7 : 7.7);
  return { x, z };
}

export function groundHeight(x, z) {
  if (!streets()) return PAVED;
  if (x < grid.minX || x > grid.maxX || z < grid.minZ || z > grid.maxZ) return PAVED;
  let edge = Infinity;                       // distance in from the nearest street edge
  for (const c of grid.ns) edge = Math.min(edge, Math.abs(x - c) - 7);
  for (const c of grid.ew) edge = Math.min(edge, Math.abs(z - c) - 7);
  return edge >= 0 && edge <= SIDEWALK ? KERB : PAVED;
}
