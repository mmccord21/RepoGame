// Builds public/models/plane.glb from the downloaded Sketchfab "Cessna172" by KOG_THORNS
// (CC BY 4.0; raw file in assets/plane/, git-ignored).
//
//   node scripts/build-plane.mjs assets/plane/cessna172.glb public/models/plane.glb
//
// What it does:
//  - drops the heavy cockpit detail (buttons, belts, panel text, switches: ~260k triangles),
//    keeps the cabin shell, seats, panel and yokes (simplified) so the windows aren't empty
//  - bakes every transform, scales to a real 172 (11.0 m span) and regroups the exterior into
//    named parts with pivots at their hinges (see PARTS below / src/planemodel.js)
//  - interior textures: base colour only; all textures → max 1024 px WebP; meshopt compression
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { transformMesh, weld, dedup, prune, simplifyPrimitive, textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const [, , SRC, DST] = process.argv;
if (!SRC || !DST) throw new Error('usage: node scripts/build-plane.mjs <in.glb> <out.glb>');
const SPAN = 11.0; // m, wingtip to wingtip

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(SRC);
const root = doc.getRoot();
const scene = root.getDefaultScene() || root.listScenes()[0];

// Mesh nodes by short key: 'ext' for the main body, 'ext.014' etc. for the numbered parts.
const byKey = new Map();
for (const n of root.listNodes()) {
  if (!n.getMesh()) continue;
  const name = n.getName();
  let m;
  if ((m = name.match(/^Cessna_Exterior_Body_MAT_0(\.\d+)?_Body_MAT_0$/))) byKey.set('ext' + (m[1] || ''), n);
  else if (/^Cessna_Exterior_Glass/.test(name)) byKey.set('glass', n);
  else if (/^Cessna_Interior_Interior_Body/.test(name)) byKey.set('cabin', n);
  else if (/^Cessna_Interior_Seats_MAT/.test(name)) byKey.set('seats', n);
  else if (/^Cessna_Interior_Steering_MAT_0_/.test(name)) byKey.set('yoke1', n);
  else if (/^Cessna_Interior_Steering_MAT_0\.001/.test(name)) byKey.set('yoke2', n);
  else if (/^Static_Base_/.test(name)) byKey.set('panel', n);
}

// Part groups. Source model: Y up, nose +Z, +X = the pilot's LEFT. pivot(b) gets the group's
// bounding boxes ({min,max} per key) and returns the hinge point.
const center = (b) => b.min.map((v, i) => (v + b.max[i]) / 2);
const PARTS = {
  body: { keys: ['ext', 'ext.002', 'ext.003', 'ext.004', 'ext.005', 'ext.006', 'ext.007', 'ext.009', 'ext.010', 'ext.011', 'ext.018', 'ext.020'] },
  glass: { keys: ['glass'] },
  interior: { keys: ['cabin', 'seats', 'panel', 'yoke1', 'yoke2'], simplify: 0.2 },
  prop: { keys: ['ext.001', 'ext.024'], pivot: (b) => { const c = center(b['ext.024']); return [c[0], c[1], center(b['ext.001'])[2]]; } },
  aileron_left: { keys: ['ext.014'], pivot: (b) => hingeFront(b['ext.014']) },
  aileron_right: { keys: ['ext.015'], pivot: (b) => hingeFront(b['ext.015']) },
  flap_left: { keys: ['ext.016'], pivot: (b) => hingeFront(b['ext.016']) },
  flap_right: { keys: ['ext.017'], pivot: (b) => hingeFront(b['ext.017']) },
  elevator: { keys: ['ext.012', 'ext.013'], pivot: (b) => { const h = hingeFront(merge(b['ext.012'], b['ext.013'])); return [0, h[1], h[2]]; } },
  rudder: { keys: ['ext.008'], pivot: (b) => { const h = hingeFront(b['ext.008']); return [0, h[1], h[2]]; } },
  nose_gear: { keys: ['ext.019', 'ext.021'], pivot: (b) => { const c = center(b['ext.021']); return [c[0], b['ext.019'].max[1], c[2]]; } },
  wheel_left: { keys: ['ext.022'], pivot: (b) => center(b['ext.022']) },
  wheel_right: { keys: ['ext.023'], pivot: (b) => center(b['ext.023']) },
  navlight_left: { keys: ['ext.025'], pivot: (b) => center(b['ext.025']) },
  navlight_right: { keys: ['ext.026'], pivot: (b) => center(b['ext.026']) },
};
function hingeFront(b) { const c = center(b); return [c[0], c[1], b.max[2]]; } // leading edge (toward the nose)
function merge(a, b) { return { min: a.min.map((v, i) => Math.min(v, b.min[i])), max: a.max.map((v, i) => Math.max(v, b.max[i])) }; }

// 1) Bake world transforms into the vertices (+ uniform scale to SPAN).
for (const n of byKey.values()) transformMesh(n.getMesh(), n.getWorldMatrix());
const bounds = (n) => {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of n.getMesh().listPrimitives()) {
    const a = p.getAttribute('POSITION');
    const lo = a.getMin([]), hi = a.getMax([]);
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], lo[i]); max[i] = Math.max(max[i], hi[i]); }
  }
  return { min, max };
};
const all = [...byKey.values()].map(bounds).reduce(merge);
const k = SPAN / (all.max[0] - all.min[0]);
const S = [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
for (const n of byKey.values()) transformMesh(n.getMesh(), S);
console.log(`scale ${k.toFixed(4)} → span ${SPAN} m`);

// 2) New hierarchy: plane → <part> (pivot node, translation = hinge) → <part>_mesh nodes.
const planeNode = doc.createNode('plane');
const B = Object.fromEntries([...byKey].map(([key, n]) => [key, bounds(n)]));
for (const [name, part] of Object.entries(PARTS)) {
  const p = part.pivot ? part.pivot(B) : [0, 0, 0];
  const pivotNode = doc.createNode(name).setTranslation(p);
  planeNode.addChild(pivotNode);
  part.keys.forEach((key, i) => {
    const src = byKey.get(key);
    if (!src) throw new Error(`missing mesh ${key}`);
    const mesh = src.getMesh();
    transformMesh(mesh, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1]);
    mesh.setName(`${name}_${i}`);
    pivotNode.addChild(doc.createNode(`${name}_mesh${part.keys.length > 1 ? i : ''}`).setMesh(mesh));
    byKey.delete(key);
  });
}
for (const s of root.listScenes()) for (const c of s.listChildren()) s.removeChild(c);
scene.addChild(planeNode);
// The dropped cockpit-detail nodes are now detached; prune() removes them below.

// 3) Interior: base colour only, simplified.
await doc.transform(weld(), dedup());
await MeshoptSimplifier.ready;
const interior = planeNode.listChildren().find((n) => n.getName() === 'interior');
for (const mn of interior.listChildren()) for (const prim of mn.getMesh().listPrimitives()) {
  simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: PARTS.interior.simplify, error: 0.002 });
  const m = prim.getMaterial();
  if (m && !m.getName().startsWith('INT_')) {
    m.setName('INT_' + m.getName());
    m.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null);
    m.setMetallicFactor(0).setRoughnessFactor(0.85);
  }
}
const glassMat = planeNode.listChildren().find((n) => n.getName() === 'glass').listChildren()[0].getMesh().listPrimitives()[0].getMaterial();
glassMat.setName('glass').setMetallicFactor(0.2).setRoughnessFactor(0.08).setBaseColorFactor([0.04, 0.06, 0.08, 0.35]);
root.listMaterials().find((m) => m.getName() === 'Body_MAT')?.setName('body');

// 4) Clean up, textures to WebP, meshopt.
await doc.transform(
  prune(),
  dedup(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 82 }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);
await io.write(DST, doc);

let tris = 0;
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3;
console.log(`wrote ${DST}: ${root.listMeshes().length} meshes, ${Math.round(tris)} triangles, ${root.listTextures().length} textures`);
