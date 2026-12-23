// A small flock wheeling over the streets near you by day. Two triangles a bird, one draw call.
import * as THREE from 'three';

const COUNT = 12;

export function makeBirds() {
  const pos = new Float32Array(COUNT * 2 * 3 * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x2c2f36, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  mesh.userData.keepUnbaked = true;
  const birds = Array.from({ length: COUNT }, (_, i) => ({
    a: (i / COUNT) * Math.PI * 1.3 + Math.random() * 0.5,
    r: 14 + Math.random() * 12,
    h: 19 + Math.random() * 9,
    w: 0.28 + Math.random() * 0.06,     // turn rate
    flap: 6 + Math.random() * 3,
    phase: Math.random() * 7,
  }));
  const anchor = { x: 0, z: 0, set: false };

  // focus: where the player is; the flock drifts after it slowly.
  function update(dt, t, focus, night) {
    mesh.visible = night < 0.4;
    if (!mesh.visible) return;
    if (!anchor.set) { anchor.x = focus.x; anchor.z = focus.z - 40; anchor.set = true; }
    const k = Math.min(1, dt * 0.08);
    anchor.x += (focus.x + Math.sin(t * 0.05) * 50 - anchor.x) * k;
    anchor.z += (focus.z + Math.cos(t * 0.037) * 50 - anchor.z) * k;
    let n = 0;
    const put = (x, y, z) => { pos[n++] = x; pos[n++] = y; pos[n++] = z; };
    for (const b of birds) {
      b.a += b.w * dt;
      const x = anchor.x + Math.cos(b.a) * b.r, z = anchor.z + Math.sin(b.a) * b.r;
      const y = b.h + Math.sin(t * 0.7 + b.phase) * 1.5;
      const fx = -Math.sin(b.a), fz = Math.cos(b.a);      // heading
      const rx = -fz, rz = fx;                             // right
      const lift = Math.sin(t * b.flap + b.phase) * 0.22;
      for (const s of [-1, 1]) {
        put(x + fx * 0.28, y, z + fz * 0.28);
        put(x - fx * 0.18, y, z - fz * 0.18);
        put(x + rx * 0.62 * s - fx * 0.12, y + lift, z + rz * 0.62 * s - fz * 0.12);
      }
    }
    geometry.attributes.position.needsUpdate = true;
  }
  return { mesh, update };
}
