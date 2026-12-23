// Water effects for a moving boat: a foam trail that follows the path actually taken (prop wash
// plus the two spreading arms of the V), and spray thrown off the bow at speed.
import * as THREE from 'three';
import { mulberry32 } from './game.js';

const SAMPLES = 56, LIFE = 6.5, SPRAY = 140;

function foamTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const g = c.getContext('2d'), r = mulberry32(77);
  // blobs and streaks, drawn twice where they cross an edge so the strip tiles along its length
  for (let i = 0; i < 2400; i++) {
    const x = r() * 128, y = r() * 256, rx = 0.8 + r() * r() * 5, ry = rx * (1 + r() * 3);
    g.fillStyle = `rgba(255,255,255,${0.08 + r() * 0.4})`;
    for (const dy of [-256, 0, 256]) { g.beginPath(); g.ellipse(x, y + dy, rx, ry, 0, 0, Math.PI * 2); g.fill(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
function dropTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d'), grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

let foam = null, drop = null;

// Three strips (wash, port arm, starboard arm), each three vertices wide so the edges stay soft.
function stripGeometry() {
  const verts = SAMPLES * 3 * 3;
  const g = new THREE.BufferGeometry(), idx = [];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(verts * 2), 2).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(verts * 4), 4).setUsage(THREE.DynamicDrawUsage));
  for (let s = 0; s < 3; s++) for (let i = 0; i < SAMPLES - 1; i++) for (let j = 0; j < 2; j++) {
    const a = (s * SAMPLES + i) * 3 + j, b = a + 3;
    idx.push(a, a + 1, b + 1, a, b + 1, b);
  }
  g.setIndex(idx);
  return g;
}

export class Wake {
  constructor() {
    foam ||= foamTexture(); drop ||= dropTexture();
    this.group = new THREE.Group();
    this.trail = new THREE.Mesh(stripGeometry(), new THREE.MeshBasicMaterial({
      map: foam, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
    }));
    const pos = new THREE.BufferAttribute(new Float32Array(SPRAY * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.spray = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', pos), new THREE.PointsMaterial({
      map: drop, size: 0.11, transparent: true, opacity: 0.45, depthWrite: false,
    }));
    for (const o of [this.trail, this.spray]) { o.frustumCulled = false; o.userData.keepUnbaked = true; this.group.add(o); }
    this.rnd = mulberry32(5);
    this.reset();
  }

  reset() {
    this.points = [];      // newest first: stern position, sideways direction, age, strength, distance run
    this.drops = Array.from({ length: SPRAY }, () => ({ t: 0, x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0 }));
    this.next = 0; this.due = 0;
    this.trail.geometry.setDrawRange(0, 0);
    this.spray.geometry.attributes.position.array.fill(-10);
    this.spray.geometry.attributes.position.needsUpdate = true;
  }

  // boat: a Boat (x, z, fx, fz, speed, length, width); light: 0 (night) to 1 (day)
  update(boat, dt, waterY, light = 1) {
    const strength = Math.min(1, Math.max(0, Math.abs(boat.speed) - 1) / 9);
    const sx = boat.x - boat.fx * boat.length / 2, sz = boat.z - boat.fz * boat.length / 2;
    const head = { x: sx, z: sz, nx: boat.fz, nz: -boat.fx, age: 0, s: strength, v: Math.abs(boat.speed), d: 0 };
    const prev = this.points[1];
    if (!this.points.length) this.points.push(head, { ...head });
    else {
      const moved = Math.hypot(sx - prev.x, sz - prev.z);
      head.d = prev.d + moved;          // distance run, so the foam stays put on the water
      this.points[0] = head;
      if (moved > 0.9) this.points.unshift({ ...head });
    }
    for (let i = 1; i < this.points.length; i++) this.points[i].age += dt;
    while (this.points.length > 2 && (this.points.length > SAMPLES || this.points[this.points.length - 1].age > LIFE)) this.points.pop();
    this.build(boat.width, waterY + 0.035);
    this.trail.material.color.setScalar(0.25 + 0.75 * light);
    this.spray.material.color.setScalar(0.3 + 0.7 * light);
    this.updateSpray(boat, dt, waterY);
  }

  build(width, y) {
    const g = this.trail.geometry, pos = g.attributes.position.array, uv = g.attributes.uv.array, col = g.attributes.color.array;
    const n = this.points.length;
    for (let s = 0; s < 3; s++) for (let i = 0; i < SAMPLES; i++) {
      const p = this.points[Math.min(i, n - 1)];
      const fade = Math.max(0, 1 - p.age / LIFE);
      const side = s === 0 ? 0 : s === 1 ? 1 : -1;
      const offset = side * (width * 0.42 + p.age * p.v * 0.2);
      const half = side ? 0.22 + p.age * 0.22 : width * 0.3 + p.age * 0.34;
      const alpha = i >= n ? 0 : p.s * (side ? fade * 0.5 * Math.min(1, p.age * 4) : fade * fade * 0.95);
      for (let j = 0; j < 3; j++) {
        const k = (s * SAMPLES + i) * 3 + j, across = offset + (j - 1) * half;
        pos[k * 3] = p.x + p.nx * across; pos[k * 3 + 1] = y + s * 0.002; pos[k * 3 + 2] = p.z + p.nz * across;
        uv[k * 2] = j / 2; uv[k * 2 + 1] = p.d / (side ? 3.5 : 6);
        col.set([1, 1, 1, j === 1 ? alpha : 0], k * 4);
      }
    }
    for (const a of Object.values(g.attributes)) a.needsUpdate = true;
    g.setDrawRange(0, Infinity);
  }

  updateSpray(boat, dt, waterY) {
    const v = Math.abs(boat.speed), r = this.rnd;
    this.due += v > 5 ? (v - 5) * 22 * dt : 0;
    for (; this.due >= 1; this.due--) {
      const d = this.drops[this.next = (this.next + 1) % SPRAY], side = r() < 0.5 ? 1 : -1;
      const along = boat.length * (0.12 + r() * 0.18), out = boat.width * 0.42;
      const nx = boat.fz * side, nz = -boat.fx * side;
      d.x = boat.x + boat.fx * along + nx * out; d.z = boat.z + boat.fz * along + nz * out; d.y = waterY + 0.1;
      const push = 0.8 + r() * 1.8;
      d.vx = boat.fx * v * 0.62 + nx * push; d.vz = boat.fz * v * 0.62 + nz * push; d.vy = 1 + r() * v * 0.14;
      d.t = 0.35 + r() * 0.35;
    }
    const pos = this.spray.geometry.attributes.position;
    this.drops.forEach((d, i) => {
      if (d.t > 0) { d.t -= dt; d.vy -= 9.8 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; }
      pos.setXYZ(i, d.x, d.t > 0 ? d.y : -10, d.z);
    });
    pos.needsUpdate = true;
  }
}
