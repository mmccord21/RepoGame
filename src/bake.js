// Merge static child meshes into one mesh per material to cut draw calls.
// Materials with userData.worldUV = <meters per tile> get world-space UVs (box-projected),
// so textures tile at a real-world size no matter how each piece was scaled.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// root: Object3D whose static mesh descendants get merged (result is added back under root).
// keep(mesh) -> true to leave a mesh alone (animated, instanced, unique textures...).
export function bakeStatic(root, keep = () => false) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const byMat = new Map();
  const victims = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o === root || Array.isArray(o.material)) return;
    const worldUV = o.material.userData.worldUV;
    if ((o.material.map && !worldUV) || keep(o)) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    if (worldUV) boxProjectUV(g, worldUV);
    const k = o.material.uuid;
    if (!byMat.has(k)) byMat.set(k, { mat: o.material, geos: [], cast: false });
    const e = byMat.get(k);
    e.geos.push(g);
    e.cast ||= o.castShadow;
    victims.push(o);
  });
  for (const o of victims) o.parent.remove(o);
  for (const { mat, geos, cast } of byMat.values()) {
    if (!geos.every((g) => g.attributes.uv)) for (const g of geos) if (g.attributes.uv) g.deleteAttribute('uv');
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = cast; m.receiveShadow = true;
    root.add(m);
  }
  return root;
}

function boxProjectUV(g, tile) {
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else if (ax >= az) { u = p.getZ(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
