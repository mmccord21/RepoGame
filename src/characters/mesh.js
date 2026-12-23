// Triangle-soup helpers for the characters: smooth the faceted source normals, bake a little
// crevice shading, weld vertices (less skinning work) and join pieces into one geometry.
// A "piece" is { count, position, normal, puff, ao, skinIndex, skinWeight, slot, index }.
import * as THREE from 'three';

// Faces meeting at a sharper angle than this keep a hard edge.
const CREASE = { skin: 85, default: 62 };
const HAIRISH = /hair|moustache|brow|^red$|pink|darkbrown/i;

export function smoothPiece(t) {
  const corners = t.slot.length, faces = corners / 3;
  const faceN = new Float32Array(faces * 3), angle = new Float32Array(corners);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
  const pid = new Int32Array(corners), points = new Map(), at = [];
  for (let i = 0; i < corners; i++) {
    const x = t.position[i * 3], y = t.position[i * 3 + 1], z = t.position[i * 3 + 2];
    const key = `${Math.round(x * 2000)},${Math.round(y * 2000)},${Math.round(z * 2000)}`;
    let p = points.get(key);
    if (p === undefined) { p = points.size; points.set(key, p); at.push({ x, y, z, corners: [], near: new Set() }); }
    pid[i] = p;
    at[p].corners.push(i);
  }
  for (let f = 0; f < faces; f++) {
    a.fromArray(t.position, f * 9); b.fromArray(t.position, f * 9 + 3); c.fromArray(t.position, f * 9 + 6);
    n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
    n.toArray(faceN, f * 3);
    const v = [a, b, c];
    for (let k = 0; k < 3; k++) {
      e1.subVectors(v[(k + 1) % 3], v[k]); e2.subVectors(v[(k + 2) % 3], v[k]);
      angle[f * 3 + k] = e1.lengthSq() && e2.lengthSq() ? e1.angleTo(e2) : 0;
      at[pid[f * 3 + k]].near.add(pid[f * 3 + (k + 1) % 3]).add(pid[f * 3 + (k + 2) % 3]);
    }
  }
  // fully smooth direction per point: used to thicken jackets and heavier people, and for crevices
  const round = new Float32Array(at.length * 3);
  for (let p = 0; p < at.length; p++) {
    n.set(0, 0, 0);
    for (const i of at[p].corners) n.addScaledVector(e1.fromArray(faceN, (i / 3 | 0) * 3), angle[i]);
    n.normalize().toArray(round, p * 3);
  }
  // crevices (collar, armpit, waistband, hairline) sit a little darker
  let ao = new Float32Array(at.length);
  for (let p = 0; p < at.length; p++) {
    const P = at[p];
    n.fromArray(round, p * 3);
    let sum = 0, num = 0;
    for (const q of P.near) {
      e1.set(at[q].x - P.x, at[q].y - P.y, at[q].z - P.z);
      if (!e1.lengthSq()) continue;
      sum += e1.normalize().dot(n); num++;
    }
    ao[p] = 1 - THREE.MathUtils.clamp((num ? sum / num : 0) * 0.55, 0, 0.3);
  }
  const soft = new Float32Array(at.length);
  for (let p = 0; p < at.length; p++) {
    let sum = ao[p] * 2, num = 2;
    for (const q of at[p].near) { sum += ao[q]; num++; }
    soft[p] = sum / num;
  }
  ao = soft;

  const out = { position: [], normal: [], puff: [], ao: [], skinIndex: [], skinWeight: [], slot: [], index: [] };
  const welded = new Map();
  for (let i = 0; i < corners; i++) {
    const f = i / 3 | 0, p = pid[i], cls = t.cls[i];
    const crease = Math.cos(THREE.MathUtils.degToRad(cls === 'skin' || HAIRISH.test(cls) ? CREASE.skin : CREASE.default));
    e2.fromArray(faceN, f * 3);
    n.set(0, 0, 0);
    for (const j of at[p].corners) {
      if (t.cls[j] !== cls) continue;
      e1.fromArray(faceN, (j / 3 | 0) * 3);
      if (e1.dot(e2) >= crease) n.addScaledVector(e1, angle[j]);
    }
    if (!n.lengthSq()) n.copy(e2);
    n.normalize();
    const key = `${p},${Math.round(n.x * 60)},${Math.round(n.y * 60)},${Math.round(n.z * 60)},${t.slot[i]},${t.skinIndex[i * 4]},${t.skinIndex[i * 4 + 1]}`;
    let v = welded.get(key);
    if (v === undefined) {
      v = welded.size;
      welded.set(key, v);
      out.position.push(t.position[i * 3], t.position[i * 3 + 1], t.position[i * 3 + 2]);
      out.normal.push(n.x, n.y, n.z);
      out.puff.push(round[p * 3], round[p * 3 + 1], round[p * 3 + 2], t.fat[i]);
      out.ao.push(ao[p]);
      for (let k = 0; k < 4; k++) { out.skinIndex.push(t.skinIndex[i * 4 + k]); out.skinWeight.push(t.skinWeight[i * 4 + k]); }
      out.slot.push(t.slot[i]);
    }
    out.index.push(v);
  }
  out.count = welded.size;
  return out;
}

export function mergePieces(pieces) {
  let verts = 0, indices = 0;
  for (const p of pieces) { verts += p.count; indices += p.index.length; }
  const position = new Float32Array(verts * 3), normal = new Float32Array(verts * 3), puff = new Float32Array(verts * 4);
  const ao = new Uint8Array(verts), slot = new Uint8Array(verts);
  const skinIndex = new Uint8Array(verts * 4), skinWeight = new Float32Array(verts * 4);
  const index = verts > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let v = 0, i = 0;
  for (const p of pieces) {
    position.set(p.position, v * 3); normal.set(p.normal, v * 3); puff.set(p.puff, v * 4);
    skinIndex.set(p.skinIndex, v * 4); skinWeight.set(p.skinWeight, v * 4); slot.set(p.slot, v);
    for (let k = 0; k < p.count; k++) ao[v + k] = Math.round(p.ao[k] * 255);
    for (let k = 0; k < p.index.length; k++) index[i + k] = p.index[k] + v;
    v += p.count; i += p.index.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('puff', new THREE.BufferAttribute(puff, 4));
  g.setAttribute('ao', new THREE.BufferAttribute(ao, 1, true));
  g.setAttribute('slot', new THREE.BufferAttribute(slot, 1));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.25);
  return g;
}

// A procedural piece (hat, glasses...) stuck rigidly to one bone.
export function rigidPiece(geometry, boneIndex, slot) {
  const g = geometry.index ? geometry : geometry.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count;
  const index = g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i);
  const out = {
    count: n, position: g.attributes.position.array, normal: g.attributes.normal.array, index,
    puff: new Float32Array(n * 4), ao: new Float32Array(n).fill(1), slot: new Uint8Array(n).fill(slot),
    skinIndex: new Uint8Array(n * 4), skinWeight: new Float32Array(n * 4),
  };
  for (let i = 0; i < n; i++) { out.skinIndex[i * 4] = boneIndex; out.skinWeight[i * 4] = 1; }
  return out;
}
