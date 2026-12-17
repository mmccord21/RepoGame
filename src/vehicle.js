// Arcade vehicle physics on the XZ plane.
// Heading `rot` is yaw in radians; forward vector = (sin rot, 0, cos rot).

export class Vehicle {
  constructor(mesh, opts = {}) {
    this.mesh = mesh;
    this.x = opts.x ?? 0;
    this.z = opts.z ?? 0;
    this.rot = opts.rot ?? 0;
    this.speed = 0;
    this.maxSpeed = opts.maxSpeed ?? 24;      // m/s forward (~54 mph)
    this.maxReverse = opts.maxReverse ?? 7;
    this.accel = opts.accel ?? 9;
    this.brake = opts.brake ?? 22;
    this.turnRate = opts.turnRate ?? 1.9;     // rad/s at full steer
    this.length = opts.length ?? 5;
    this.width = opts.width ?? 2;
    this.steerVis = 0;
    this.wheelSpin = 0;
    this.sync();
  }

  get fx() { return Math.sin(this.rot); }
  get fz() { return Math.cos(this.rot); }

  // Two collision circles along the body (front and rear).
  circles() {
    const r = this.width / 2 + 0.15;
    const off = this.length / 2 - r;
    return [
      { x: this.x + this.fx * off, z: this.z + this.fz * off, r },
      { x: this.x - this.fx * off, z: this.z - this.fz * off, r },
    ];
  }

  update(dt, input, colliders, obstacles = []) {
    const { throttle = 0, steer = 0, handbrake = false } = input;
    const speedCap = this.speedCap ?? this.maxSpeed;

    if (throttle > 0) {
      if (this.speed < -0.5) this.speed += this.brake * dt;
      else this.speed += this.accel * throttle * dt * (1 - Math.max(0, this.speed) / speedCap * 0.6);
    } else if (throttle < 0) {
      if (this.speed > 0.5) this.speed -= this.brake * dt;
      else this.speed -= this.accel * 0.7 * dt;
    } else {
      // rolling drag
      const drag = 3.5 * dt;
      if (Math.abs(this.speed) <= drag) this.speed = 0;
      else this.speed -= Math.sign(this.speed) * drag;
    }
    if (handbrake) {
      const hb = 16 * dt;
      if (Math.abs(this.speed) <= hb) this.speed = 0;
      else this.speed -= Math.sign(this.speed) * hb;
    }
    this.speed = Math.max(-this.maxReverse, Math.min(speedCap, this.speed));

    // Steering scales with speed so you can't spin in place.
    const steerFactor = Math.min(1, Math.abs(this.speed) / 5) * Math.sign(this.speed);
    const highSpeedDamp = 1 - Math.min(0.45, Math.abs(this.speed) / speedCap * 0.45);
    this.rot += steer * this.turnRate * steerFactor * highSpeedDamp * dt * (handbrake ? 1.5 : 1);
    this.steerVis += (steer - this.steerVis) * Math.min(1, dt * 8);

    this.x += this.fx * this.speed * dt;
    this.z += this.fz * this.speed * dt;

    this.resolveCollisions(colliders, obstacles);
    this.wheelSpin += this.speed * dt / 0.4;
    this.sync();
  }

  resolveCollisions(colliders, obstacles) {
    let hit = false;
    for (let iter = 0; iter < 2; iter++) {
      for (const c of this.circles()) {
        for (const b of colliders) {
          // quick reject
          if (c.x < b.minX - c.r || c.x > b.maxX + c.r || c.z < b.minZ - c.r || c.z > b.maxZ + c.r) continue;
          const px = Math.max(b.minX, Math.min(c.x, b.maxX));
          const pz = Math.max(b.minZ, Math.min(c.z, b.maxZ));
          let dx = c.x - px, dz = c.z - pz;
          let d = Math.hypot(dx, dz);
          if (d < c.r) {
            if (d < 1e-4) { // center inside box: push along shortest axis
              const l = c.x - b.minX, r = b.maxX - c.x, t = c.z - b.minZ, bt = b.maxZ - c.z;
              const m = Math.min(l, r, t, bt);
              if (m === l) { dx = -1; dz = 0; d = 0; this.x -= l + c.r; }
              else if (m === r) { this.x += r + c.r; }
              else if (m === t) { this.z -= t + c.r; }
              else { this.z += bt + c.r; }
            } else {
              const push = c.r - d;
              this.x += (dx / d) * push;
              this.z += (dz / d) * push;
            }
            hit = true;
          }
        }
        for (const o of obstacles) {
          const dx = c.x - o.x, dz = c.z - o.z;
          const d = Math.hypot(dx, dz);
          const min = c.r + o.r;
          if (d < min && d > 1e-4) {
            const push = min - d;
            this.x += (dx / d) * push;
            this.z += (dz / d) * push;
            hit = true;
          }
        }
      }
    }
    if (hit) {
      this.lastImpact = Math.abs(this.speed);
      this.speed *= 0.55;
    } else this.lastImpact = 0;
  }

  sync() {
    this.mesh.position.set(this.x, 0, this.z);
    this.mesh.rotation.y = this.rot;
    const wheels = this.mesh.userData.wheels;
    if (wheels) for (const w of wheels) w.rotation.x = this.wheelSpin;
  }
}

// Obstacle circles for a parked vehicle (two circles along its length).
export function carObstacles(x, z, rot, length, width) {
  const r = width / 2;
  const off = length / 2 - r;
  const fx = Math.sin(rot), fz = Math.cos(rot);
  return [
    { x: x + fx * off, z: z + fz * off, r },
    { x: x - fx * off, z: z - fz * off, r },
  ];
}
