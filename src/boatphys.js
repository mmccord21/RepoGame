// Arcade boat handling: thrust along the heading, momentum that drifts in turns,
// bow lift at speed, roll into turns, bobbing on the swell.
export class Boat {
  constructor(mesh, { x = 0, z = 0, rot = 0, length = 6, width = 2.4, maxSpeed = 15, thrust = 5 } = {}) {
    Object.assign(this, { mesh, x, z, rot, length, width, maxSpeed, thrust });
    this.vx = 0; this.vz = 0; this.speed = 0; this.t = Math.random() * 10; this.pitch = 0; this.roll = 0; this.y = 0.05;
    this.sync(0);
  }
  get fx() { return Math.sin(this.rot); }
  get fz() { return Math.cos(this.rot); }

  // input {throttle -1..1, steer -1..1}; lake gives inWater(x,z) and boatColliders
  update(dt, input, lake) {
    const { throttle = 0, steer = 0 } = input;
    const fx = this.fx, fz = this.fz;
    // forward speed component, thrust and water drag
    let fwd = this.vx * fx + this.vz * fz;
    let lat = this.vx * fz - this.vz * fx;                  // sideways slip
    fwd += throttle * (throttle > 0 ? this.thrust : this.thrust * 0.6) * dt;
    fwd -= fwd * (throttle ? 0.15 : 0.45) * dt;             // drag (more when coasting)
    fwd = Math.max(-this.maxSpeed * 0.3, Math.min(this.maxSpeed, fwd));
    lat -= lat * 1.6 * dt;                                  // hull resists slipping sideways, but not instantly → drift
    // steering works best with some speed, a little at idle (outboard thrust)
    const steerAuth = Math.min(1, Math.abs(fwd) / 4) * Math.sign(fwd || 1) + (throttle ? 0.25 : 0);
    this.rot += steer * 0.9 * steerAuth * dt;
    const nfx = Math.sin(this.rot), nfz = Math.cos(this.rot);
    this.vx = nfx * fwd + nfz * lat; this.vz = nfz * fwd - nfx * lat;
    this.speed = fwd;
    let nx = this.x + this.vx * dt, nz = this.z + this.vz * dt;

    // keep in the lake; bounce off docks
    let hit = false;
    if (!lake.inWater(nx, nz)) { nx = this.x; nz = this.z; hit = true; }
    const r = this.width / 2 + 0.2, off = this.length / 2 - r;
    for (const b of lake.boatColliders) {
      for (const s of [-off, 0, off]) {
        const cx = nx + nfx * s, cz = nz + nfz * s;
        if (cx < b.minX - r || cx > b.maxX + r || cz < b.minZ - r || cz > b.maxZ + r) continue;
        const px = Math.max(b.minX, Math.min(cx, b.maxX)), pz = Math.max(b.minZ, Math.min(cz, b.maxZ));
        const dx = cx - px, dz = cz - pz, d = Math.hypot(dx, dz);
        if (d < r) {
          const push = r - (d || 0.001);
          nx += (d ? dx / d : 0) * push; nz += (d ? dz / d : -1) * push; hit = true;
        }
      }
    }
    if (hit) { this.vx *= -0.25; this.vz *= -0.25; this.lastImpact = Math.abs(fwd); } else this.lastImpact = 0;
    this.x = nx; this.z = nz;
    // attitude: bow lifts with speed, roll into turns
    const s01 = Math.min(1, Math.abs(fwd) / this.maxSpeed);
    this.pitch += ((-0.09 * s01 * Math.sign(fwd)) - this.pitch) * Math.min(1, dt * 2);
    this.roll += ((-steer * 0.12 * s01) - this.roll) * Math.min(1, dt * 3);
    this.sync(dt);
  }

  sync(dt) {
    this.t += dt;
    const bob = Math.sin(this.t * 1.7) * 0.05 + Math.sin(this.t * 0.9 + 1) * 0.03;
    // lift as the bow rises, enough that the cockpit sole stays above the water at the stern
    this.mesh.position.set(this.x, this.y + bob + Math.abs(this.pitch) * this.length * 0.42, this.z);
    this.mesh.rotation.set(this.pitch + Math.sin(this.t * 1.3) * 0.012, this.rot, this.roll + Math.sin(this.t * 1.1) * 0.015, 'YXZ');
  }
}
