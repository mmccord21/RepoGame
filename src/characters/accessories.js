// Small procedural extras modelled around the head and hips: caps, beanies, glasses, the
// player's radio. They're welded into the outfit's one mesh, so they cost no extra draw calls.
import * as THREE from 'three';
import { SLOT } from './rig.js';
import { rigidPiece } from './mesh.js';

// Where a cap sits on this head: an ellipsoid around the top of the skull, tipped back a little.
function crown(info) {
  const { skull, all, eyeY } = info;
  const cy = eyeY + 0.048;
  const z = (skull.min.z + Math.min(skull.max.z, info.eyeZ)) / 2;
  const top = Math.min(all.max.y, skull.max.y + 0.035);
  return { c: new THREE.Vector3(0, cy, z), r: new THREE.Vector3(0.108, top - cy + 0.012, 0.128), tilt: -0.2 };
}

const shape = (g, h) => g.scale(h.r.x, h.r.y, h.r.z).rotateX(h.tilt).translate(h.c.x, h.c.y, h.c.z);

// Flatten whatever hair would poke through the hat.
export function fitHair(part, info) {
  const h = crown(info);
  const position = part.position.slice();
  const v = new THREE.Vector3(), axis = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i < part.count; i++) {
    if (part.slot[i] !== SLOT.HAIR) continue;
    v.fromArray(position, i * 3).sub(h.c).applyAxisAngle(axis, -h.tilt);
    if (v.y < -0.012) continue;
    v.divide(h.r);
    const len = v.length();
    if (len > 0.9) v.multiplyScalar(0.9 / len);
    v.multiply(h.r).applyAxisAngle(axis, h.tilt).add(h.c);
    v.toArray(position, i * 3);
  }
  return { ...part, position };
}

function brim(h) {
  const N = 10, pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * 2 - 1, a = t * 1.05;
    const x = Math.sin(a) * h.r.x * 1.01, z = Math.cos(a) * h.r.z * 1.01;
    pos.push(x, 0.004, z);
    pos.push(x * 1.06, -0.012 - 0.014 * t * t, z + 0.08 * (1 - 0.6 * t * t));
  }
  for (let i = 0; i < N; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  // underside, so it doesn't vanish when seen from below
  const n = pos.length / 3;
  for (let i = 0; i < n; i++) pos.push(pos[i * 3], pos[i * 3 + 1] - 0.006, pos[i * 3 + 2]);
  const top = idx.length;
  for (let i = 0; i < top; i += 3) idx.push(n + idx[i], n + idx[i + 2], n + idx[i + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.rotateX(h.tilt * 0.35).translate(h.c.x, h.c.y, h.c.z);
}

// `badge` gives a plain cap with a small patch; otherwise the front panel takes the second colour.
export function cap(rig, info, badge = false) {
  const h = crown(info), head = rig.boneNames.indexOf('Head');
  const F = Math.PI / 2, W = 0.62;                    // SphereGeometry: phi = PI/2 faces +Z
  const front = new THREE.SphereGeometry(1, 6, 6, F - W, W * 2, 0, F + 0.08);
  const rest = new THREE.SphereGeometry(1, 14, 6, F + W, Math.PI * 2 - W * 2, 0, F + 0.08);
  const button = new THREE.SphereGeometry(0.011, 6, 4).translate(0, h.r.y, 0).rotateX(h.tilt).translate(h.c.x, h.c.y, h.c.z);
  const patch = badge ? [rigidPiece(new THREE.BoxGeometry(0.048, 0.03, 0.006)
    .rotateX(-0.42).translate(0, h.r.y * 0.46, h.r.z * 0.9).rotateX(h.tilt).translate(h.c.x, h.c.y, h.c.z), head, SLOT.HAT2)] : [];
  return [
    ...patch,
    rigidPiece(shape(front, h), head, badge ? SLOT.HAT : SLOT.HAT2),
    rigidPiece(shape(rest, h), head, SLOT.HAT),
    rigidPiece(button, head, SLOT.HAT),
    rigidPiece(brim(h), head, SLOT.HAT),
  ];
}

export function beanie(rig, info) {
  const h = crown(info), head = rig.boneNames.indexOf('Head');
  h.r.y *= 1.12; h.tilt = -0.3;
  const dome = new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2);
  const band = new THREE.CylinderGeometry(1.045, 1.06, 0.34, 16, 1, true).translate(0, 0.14, 0);
  return [rigidPiece(shape(dome, h), head, SLOT.HAT), rigidPiece(shape(band, h), head, SLOT.HAT2)];
}

export function glasses(rig, info, dark) {
  const head = rig.boneNames.indexOf('Head');
  const { eyeX, eyeY, eyeZ } = info;
  const z = eyeZ + 0.012, out = [];
  const add = (g) => out.push(rigidPiece(g, head, SLOT.GLASS));
  for (const s of [-1, 1]) {
    if (dark) add(new THREE.CylinderGeometry(0.023, 0.023, 0.004, 12).rotateX(Math.PI / 2).scale(1.15, 0.8, 1).translate(s * eyeX * 1.05, eyeY, z));
    else add(new THREE.TorusGeometry(0.021, 0.0026, 4, 12).scale(1.15, 0.85, 1).translate(s * eyeX * 1.05, eyeY, z));
    add(new THREE.BoxGeometry(0.004, 0.006, 0.13).translate(s * 0.094, eyeY + 0.006, z - 0.064));
    add(new THREE.BoxGeometry(0.094 - eyeX - 0.02, 0.005, 0.005).translate(s * (0.094 + eyeX + 0.02) / 2, eyeY + 0.006, z - 0.002));
  }
  add(new THREE.BoxGeometry(eyeX * 0.75, 0.004, 0.004).translate(0, eyeY + 0.006, z));
  return out;
}

// Handheld radio on the right hip and a ring of keys on the left.
export function toolBelt(rig) {
  const hips = rig.boneNames.indexOf('Hips'), y = rig.bind.Hips.y + 0.09;
  const x = 0.19;
  return [
    rigidPiece(new THREE.BoxGeometry(0.045, 0.12, 0.07).translate(-x, y, 0.02), hips, SLOT.EXTRA),
    rigidPiece(new THREE.CylinderGeometry(0.006, 0.006, 0.09, 6).translate(-x, y + 0.1, 0), hips, SLOT.EXTRA),
    rigidPiece(new THREE.TorusGeometry(0.026, 0.005, 5, 10).rotateY(Math.PI / 2).translate(x + 0.012, y - 0.02, 0.03), hips, SLOT.JEWEL),
    rigidPiece(new THREE.BoxGeometry(0.006, 0.055, 0.018).translate(x + 0.014, y - 0.07, 0.03), hips, SLOT.JEWEL),
  ];
}
