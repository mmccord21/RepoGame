// A simple scripted pilot for the flight model: takes off, flies a list of waypoints, then lands on
// the glideslope and brakes to a stop. Used by flight-test.html ("demo" mode) and the headless check;
// later it can fly an owner's plane in or out of a site. Pure logic: reads plane.state(), returns input.
import { approachInfo, KT } from './flight.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// A left-hand circuit around a runway (rw from makeRunway), taking off toward rw.heading.
// speed scales the leg speeds for slower or faster types (1 = the four-seat high-wing).
export function circuitWaypoints(rw, { side = 1, offset = 900, alt = 250, speed = 1 } = {}) {
  const f = { x: Math.sin(rw.heading), z: Math.cos(rw.heading) };
  const l = { x: f.z * side, z: -f.x * side };                // left of the runway direction (side=1)
  const P = (a, c, h, kt, flaps) => ({ x: rw.x + f.x * a + l.x * c, z: rw.z + f.z * a + l.z * c, alt: rw.elevation + h, kt: kt * speed, flaps });
  const L = rw.length / 2;
  return [
    P(L + 700, 0, 180, 75, 1),           // climb out
    P(L + 1000, offset, alt, 85, 0),     // crosswind
    P(-L - 300, offset, alt, 80, 0),     // downwind, abeam the threshold
    P(-L - 1300, offset, 170, 70, 2),    // turn base
    P(-L - 1700, offset * 0.45, 120, 68, 2), // base; then intercept final
  ];
}

export class FlightPilot {
  constructor(plane, rw, waypoints) {
    this.speed = plane.spec.vApproach * KT / 65;
    this.plane = plane; this.rw = rw; this.wps = waypoints || circuitWaypoints(rw, { speed: this.speed }); this.i = 0;
    this.phase = 'takeoff'; this.ias = 0;
  }

  update() {
    const p = this.plane, s = p.state(), ap = approachInfo(p, this.rw, { landingHeading: this.rw.heading });
    const out = { throttle: 0, pitch: 0, roll: 0, rudder: 0, brake: 0, flaps: 0, gear: this.phase === 'takeoff' || this.phase === 'final' || this.phase === 'flare' || this.phase === 'rollout' };
    const hdg = s.heading, ias = s.tas;   // fly by true airspeed so a covered pitot doesn't fool the demo
    // heading -> bank (roll input commands bank with the wings-level assist)
    const steerTo = (x, z, maxBank = 30) => {
      const want = Math.atan2(x - p.position.x, z - p.position.z);
      const err = wrapAngle(want - hdg);                // + = target is to the left
      const full = p.spec.maxBank * 180 / Math.PI;   // bank that full stick asks for
      out.roll = clamp(-err * 2.2 * 55 / full, -maxBank / full, maxBank / full);
      return err;
    };
    const holdVs = (vsT) => { out.pitch = clamp((vsT - s.vs) * 0.35, -1, 1); };
    const holdSpeed = (kt, base = 0.6) => { out.throttle = clamp(base + (kt / KT - ias) * 0.12, 0, 1); };
    const centerline = (lead = 250) => {
      // aim at a point `lead` m further along the runway centerline, in the takeoff/landing direction
      const h = this.rw.heading, f = { x: Math.sin(h), z: Math.cos(h) };
      const along = this.rw.local(p.position.x, p.position.z).along + lead;
      return { x: this.rw.x + f.x * along, z: this.rw.z + f.z * along };
    };

    if (this.phase === 'takeoff') {
      out.throttle = 1; out.flaps = 1;
      const c = centerline(); const err = wrapAngle(Math.atan2(c.x - p.position.x, c.z - p.position.z) - hdg);
      out.rudder = clamp(-err * 3, -1, 1);
      if (ias > s.vRotate) out.pitch = 0.4;
      if (!s.onGround && s.agl > 4) this.phase = 'climb';
    } else if (this.phase === 'climb' || this.phase === 'circuit') {
      const wp = this.wps[this.i];
      out.flaps = wp.flaps ?? 0;
      steerTo(wp.x, wp.z, 30);
      holdVs(clamp((wp.alt - s.altitude) * 0.15, -3, 4));
      holdSpeed(wp.kt ?? 80 * this.speed, 0.6);
      if (Math.hypot(wp.x - p.position.x, wp.z - p.position.z) < 250) {
        this.i++; this.phase = 'circuit';
        if (this.i >= this.wps.length) this.phase = 'final';
      }
    } else if (this.phase === 'final') {
      out.flaps = 3;
      const c = centerline(clamp(ap.dist * 0.3, 250, 700)); steerTo(c.x, c.z, 25);
      const vsPath = -s.groundSpeed * Math.tan(3 * Math.PI / 180);
      holdVs(vsPath - ap.gsDev * 0.25);
      holdSpeed(65 * this.speed, 0.35);
      if (s.agl < 7) this.phase = 'flare';
    } else if (this.phase === 'flare') {
      out.flaps = 3; out.throttle = 0; out.roll = 0;
      holdVs(-0.6);
      const c = centerline(); const err = wrapAngle(Math.atan2(c.x - p.position.x, c.z - p.position.z) - hdg);
      out.rudder = clamp(-err * 2, -0.5, 0.5);
      if (s.onGround) this.phase = 'rollout';
    } else if (this.phase === 'rollout') {
      out.flaps = 3; out.throttle = 0; out.brake = s.groundSpeed < 25 ? 1 : 0.3;
      const c = centerline(); const err = wrapAngle(Math.atan2(c.x - p.position.x, c.z - p.position.z) - hdg);
      out.rudder = clamp(-err * 3, -1, 1);
      if (s.groundSpeed < 0.3) this.phase = 'stopped';
    } else {
      out.brake = 1;
    }
    return out;
  }
}
