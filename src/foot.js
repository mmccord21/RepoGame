// On-foot player: a townsperson model you control with WASD (camera-relative), Shift to run.
// Walks on land and on the marina docks; can't walk into the water or through buildings.

import { groundHeight } from './characters/ground.js';

export class Walker {
  constructor(char, { x, z, rot }) {
    this.char = char; this.mesh = char.mesh;
    this.x = x; this.z = z; this.y = 0; this.rot = rot; this.speed = 0;
    this.r = 0.35;
    this.y = groundHeight(x, z);
    char.play('Idle', { fade: 0 });
    this.sync();
  }

  // input: {fwd, side, run}; world: { colliders, lake }
  update(dt, input, world) {
    const { fwd = 0, side = 0, run = false } = input;
    // tank-style: A/D turn, W/S walk forward/back along the facing (steady with a chase camera)
    this.rot -= side * 2.6 * dt;
    const target = fwd ? (run && fwd > 0 ? 5.2 : 1.9) * Math.sign(fwd) : 0;
    this.speed += (target - this.speed) * Math.min(1, dt * 8);
    if (Math.abs(this.speed) > 0.01) {
      const mx = Math.sin(this.rot), mz = Math.cos(this.rot);
      const nx = this.x + mx * this.speed * dt, nz = this.z + mz * this.speed * dt;
      if (this.canStand(nx, nz, world)) { this.x = nx; this.z = nz; }
      else if (this.canStand(nx, this.z, world)) this.x = nx;
      else if (this.canStand(this.x, nz, world)) this.z = nz;
    }
    this.push(world.colliders);
    const lake = world.lake;
    const onDock = lake?.onDock(this.x, this.z);
    const wantY = onDock ? lake.dockY : groundHeight(this.x, this.z);
    this.y += (wantY - this.y) * Math.min(1, dt * 12);
    const sp = Math.abs(this.speed);
    const turning = !!side && sp <= 0.3;                          // shuffle round, don't pivot on glued feet
    this.char.play(sp > 3 ? 'Run' : sp > 0.3 || turning ? 'Walk' : 'Idle');
    this.sync();                                                  // first, so the stride matches this move
    this.glance(dt, sp < 0.05 && !turning);
    this.char.mixer.update(dt);
  }

  // Stand still for a moment and you start looking around.
  glance(dt, still) {
    this.idle = still ? (this.idle || 0) + dt : 0;
    const beat = Math.floor(this.idle / 3.2);
    if (beat < 1 || beat % 3 === 0) { this.char.gaze = null; return; }
    const yaw = this.rot + Math.sin(beat * 2.4) * 1.1;
    this.char.gaze = { x: this.x + Math.sin(yaw) * 6, y: this.y + 1.5, z: this.z + Math.cos(yaw) * 6 };
  }

  canStand(x, z, world) {
    const lake = world.lake;
    if (lake && z > lake.shoreZ - 0.5 && !lake.onDock(x, z)) return false;   // that's the lake
    return true;
  }

  push(colliders) {
    for (const b of colliders) {
      if (b.vehicleOnly) continue;
      if (this.x < b.minX - 1 || this.x > b.maxX + 1 || this.z < b.minZ - 1 || this.z > b.maxZ + 1) continue;
      const px = Math.max(b.minX, Math.min(this.x, b.maxX)), pz = Math.max(b.minZ, Math.min(this.z, b.maxZ));
      const dx = this.x - px, dz = this.z - pz, d = Math.hypot(dx, dz);
      if (d < this.r && d > 1e-4) { this.x += dx / d * (this.r - d); this.z += dz / d * (this.r - d); }
    }
  }

  sync() {
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.y = this.rot;
  }
}
