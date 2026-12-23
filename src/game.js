// Shared game object and small helpers. Every system and site imports G from here.
// G holds the save (G.state), the player (G.truck / G.walker / G.ride), the shared world,
// the noise meter (G.hook), and the live entities the HUD reads (G.target, G.cop, G.owner...).
// main.js fills in world/scene/camera at startup; sites are listed in G.sites (see src/sites/index.js).

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const rng = mulberry32((Date.now() & 0xffffffff) >>> 0);

// Keys currently held down (by KeyboardEvent.code).
export const keys = {};

export const G = {
  world: null, scene: null, camera: null,
  sites: [],                       // site modules, in update order
  state: null,
  placeById: {}, impound: null,
  parked: [], target: null, people: [], owner: null, cop: null, copTimer: 0,
  traffic: [], tarps: [], tarpProgress: 0,
  // mode: 'truck' | 'foot' | a ride mode a site adds ('boat'). G.ride is the vehicle you pilot in a ride mode.
  mode: 'truck', walker: null, ride: null, boating: null, marina: null, boatTarget: null, patrol: null, patrolTimer: 0, hotwire: 0,
  get focus() { return this.mode === 'foot' ? this.walker : this.mode === 'truck' ? this.truck : this.ride; },
  hook: { active: false, progress: 0, alert: 0, blown: false },
  prompt: null, dialogOpen: false, phoneOpen: false, mapOpen: false,
  waypointId: null, camYaw: 0, fastForward: false,
  waypointPos() {
    for (const site of this.sites) { const w = site.waypoint?.(); if (w) return w; }
    const away = this.awayWaypoint?.();         // what you're after is in another town: the highway
    if (away) return away;
    let p = null;
    if (this.waypointId) p = this.placeById[this.waypointId];
    else if (this.state.job?.hooked) p = this.impound;
    return p ? { x: p.door.x, z: p.door.z, name: p.name } : null;
  },
  colliderRemove(c) { const i = this.world.colliders.indexOf(c); if (i >= 0) this.world.colliders.splice(i, 1); },
};

// Piloting a site's own vehicle (a boat now, a plane later) rather than the truck or on foot.
export const piloting = () => G.mode !== 'truck' && G.mode !== 'foot';
// Any site has police (or the lake patrol) on the way or on you.
export const chasing = () => G.sites.some((s) => s.chasing?.());
// Rebuild every site's parked/moored props for a case seed.
export function populateSites(seed) { for (const s of G.sites) s.populate?.(seed); }

export const absHours = () => (G.state.day - 1) * 24 + G.state.hours;
export function fmtHour(h) { const hr = Math.floor(h), m = Math.floor((h - hr) * 60); return `${hr % 12 || 12}:${String(m).padStart(2, '0')} ${hr < 12 ? 'AM' : 'PM'}`; }
export function fmt() { return `Day ${G.state.day}, ${fmtHour(G.state.hours)}`; }
