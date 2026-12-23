// Procedural trees via EZ-Tree (MIT, github.com/dgreenheck/ez-tree), with two levels of detail.
// A few variants are generated once. Trees near the camera are drawn in full (a few thousand
// triangles each); everything further out is a pair of crossed cards showing a picture of the same
// tree, taken once at startup (8 triangles). Both are instanced, so the whole town's trees cost a
// couple of dozen draw calls.
import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';
import { renderer } from './render.js';
import { G } from './game.js';

const VARIANTS = [
  { preset: 'Oak Medium', height: 10, weight: 3 },
  { preset: 'Ash Medium', height: 11, weight: 2 },
  { preset: 'Aspen Medium', height: 12, weight: 1 },
  { preset: 'Oak Small', height: 7, weight: 2 },
  { preset: 'Pine Medium', height: 12, weight: 1 },
];
const SMALL = 3;          // the variant for spots marked small (front yards)
const DEFAULT_NEAR = 70;  // m, when the quality preset doesn't say

function makeVariant(v, seed, light) {
  const t = new Tree();
  t.loadPreset(v.preset);
  const o = t.options;
  o.seed = seed;
  const leafScale = light ? 0.3 : 0.42;
  o.leaves.count = Math.max(3, Math.round(o.leaves.count * leafScale));
  o.leaves.size *= light ? 1.6 : 1.3;               // fewer, bigger leaves keep the canopy full
  // trim mesh resolution (fewer rings around / along each branch)
  for (const k of Object.keys(o.branch.segments)) o.branch.segments[k] = Math.max(3, Math.round(o.branch.segments[k] * (light ? 0.45 : 0.7)));
  for (const k of Object.keys(o.branch.sections)) o.branch.sections[k] = Math.max(2, Math.round(o.branch.sections[k] * (light ? 0.5 : 0.75)));
  t.generate();
  patchLeaves(t.leavesMesh.material);
  const box = new THREE.Box3().setFromObject(t);
  return { tree: t, box, scale: v.height / Math.max(0.001, box.max.y - box.min.y), baseY: -box.min.y };
}

// EZ-Tree's wind shader replaces <project_vertex> and drops the per-instance transform; put it back.
// Also give the leaves an alpha-tested shadow so shadows are leaf-shaped, not square cards.
function patchLeaves(mat) {
  const orig = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    orig(shader, r);
    shader.vertexShader = shader.vertexShader.replace(
      'mvPosition = modelViewMatrix * mvPosition;',
      '#ifdef USE_INSTANCING\n  mvPosition = instanceMatrix * mvPosition;\n#endif\n  mvPosition = modelViewMatrix * mvPosition;',
    );
  };
  mat.customProgramCacheKey = () => 'ezleaf-instanced';
  mat.needsUpdate = true;
}

// ---------------- Far trees ----------------
// EZ-Tree loads its bark and leaf textures in the background; the picture has to wait for them.
const texturesReady = (variants) => variants.every((v) => [v.tree.branchesMesh, v.tree.leavesMesh]
  .every((m) => !m.material.map || m.material.map.image?.width > 0));

function photograph(variant) {
  const { box, tree } = variant;
  const half = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z);
  // one texture, two pictures: from the side (left half) and from above (right half, for flying)
  const target = new THREE.WebGLRenderTarget(512, 256, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  const studio = new THREE.Scene();
  for (const m of [tree.branchesMesh, tree.leavesMesh]) studio.add(new THREE.Mesh(m.geometry, m.material));
  const key = new THREE.DirectionalLight(0xffffff, 1.7);
  key.position.set(0.4, 1, 0.8);
  studio.add(new THREE.AmbientLight(0xffffff, 2.1), key);
  const side = new THREE.OrthographicCamera(-half, half, box.max.y, box.min.y, 0.1, half * 4 + 10);
  side.position.set(0, 0, half * 2 + 5);
  const above = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, box.max.y - box.min.y + 20);
  above.position.set(0, box.max.y + 5, 0);
  above.rotation.x = -Math.PI / 2;

  const oldTarget = renderer.getRenderTarget(), oldColor = renderer.getClearColor(new THREE.Color()), oldAlpha = renderer.getClearAlpha();
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x3a5326, 0);   // transparent, but leaf-green so the edges don't go dark
  renderer.clear();
  const autoClear = renderer.autoClear;
  renderer.autoClear = false;
  for (const [cam, x] of [[side, 0], [above, 256]]) {
    target.viewport.set(x, 0, 256, 256);
    renderer.setRenderTarget(target);
    renderer.render(studio, cam);
  }
  renderer.autoClear = autoClear;
  renderer.setRenderTarget(oldTarget);
  renderer.setClearColor(oldColor, oldAlpha);

  // two crossed upright cards (front and back) plus a flat one seen from above; normals all point
  // up so they light evenly
  const pos = [], uv = [], nrm = [];
  for (const [dx, dz] of [[1, 0], [0, 1]]) {
    const corner = (u, v) => [(u * 2 - 1) * half * dx, box.min.y + v * (box.max.y - box.min.y), (u * 2 - 1) * half * dz, u, v];
    const q = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
    for (const k of [0, 1, 2, 0, 2, 3, 1, 0, 3, 1, 3, 2]) { pos.push(...q[k].slice(0, 3)); uv.push(q[k][3] / 2, q[k][4]); nrm.push(0, 1, 0); }
  }
  const crown = box.min.y + 0.62 * (box.max.y - box.min.y);
  for (const [x, z] of [[-1, 1], [1, 1], [1, -1], [-1, 1], [1, -1], [-1, -1]]) {
    pos.push(x * half, crown, z * half); uv.push(0.5 + (x + 1) / 4, (1 - z) / 2); nrm.push(0, 1, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  const material = new THREE.MeshLambertMaterial({ map: target.texture, alphaTest: 0.35 });
  return { geometry, material };
}

// spots: [{x, z, s, far?, small?}]
export function buildTrees(scene, spots, rng, { allLight = false } = {}) {
  const group = new THREE.Group();
  const variants = VARIANTS.map((v, k) => makeVariant(v, 1000 + k * 77, allLight));
  const total = VARIANTS.reduce((a, v) => a + v.weight, 0);
  const q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0);

  const trees = spots.map((s) => {
    let r = rng() * total, k = 0;
    while (r > VARIANTS[k].weight) { r -= VARIANTS[k].weight; k++; }
    if (s.small) k = SMALL;
    const sz = variants[k].scale * (0.75 + 0.3 * (s.s ?? 1)) * (s.small ? 0.85 : 1);
    q.setFromAxisAngle(yAxis, rng() * Math.PI * 2);
    return { x: s.x, z: s.z, k, far: !!s.far, matrix: new THREE.Matrix4().compose(pos.set(s.x, variants[k].baseY * sz, s.z), q, sc.set(sz, sz, sz)) };
  });

  const instanced = (geometry, material, count, { shadow = false, far = false } = {}) => {
    const im = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
    im.count = 0;
    im.frustumCulled = false;     // instances move in and out as you drive; cheaper than re-bounding
    im.castShadow = shadow; im.receiveShadow = true;
    im.userData.far = far;        // main.js hides these on the low preset (the border forest)
    group.add(im);
    return im;
  };
  const near = variants.map((v, k) => {
    const n = trees.filter((t) => t.k === k).length;
    const parts = [v.tree.branchesMesh, v.tree.leavesMesh].map((m) => instanced(m.geometry, m.material, n, { shadow: true }));
    const leaves = parts[1];
    leaves.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leaves.material.map, alphaTest: leaves.material.alphaTest });
    return parts;
  });
  let cards = null;   // per variant: [yard trees, border forest]
  const leafMats = variants.map((v) => v.tree.leavesMesh.material);

  let lastX = NaN, lastZ = 0, lastY = 0, lastRange = 0;
  function sort(force) {
    const cam = G.camera.position, range = G.quality?.treeDist ?? DEFAULT_NEAR;
    if (!force && range === lastRange && Math.hypot(cam.x - lastX, cam.y - lastY, cam.z - lastZ) < 3) return;
    lastX = cam.x; lastY = cam.y; lastZ = cam.z; lastRange = range;
    for (const parts of near) for (const m of parts) m.count = 0;
    if (cards) for (const pair of cards) for (const m of pair) m.count = 0;
    for (const t of trees) {
      if (!cards || Math.hypot(t.x - cam.x, cam.y, t.z - cam.z) < range) {
        for (const m of near[t.k]) m.setMatrixAt(m.count++, t.matrix);
      } else {
        const m = cards[t.k][t.far ? 1 : 0];
        m.setMatrixAt(m.count++, t.matrix);
      }
    }
    for (const list of [...near, ...(cards || [])]) for (const m of list) m.instanceMatrix.needsUpdate = true;
  }

  // Until the pictures are taken, draw everything near the camera in full and nothing else.
  function makeCards() {
    if (!texturesReady(variants)) { setTimeout(makeCards, 100); return; }
    cards = variants.map((v, k) => {
      const card = photograph(v);
      return [false, true].map((far) => instanced(card.geometry, card.material, trees.filter((t) => t.k === k && t.far === far).length, { far }));
    });
    for (const pair of cards) pair[1].visible = G.quality?.farTrees ?? true;
    sort(true);
  }
  scene.add(group);
  sort(true);
  makeCards();

  return {
    group,
    // re-split near/far as the camera moves, and drive the built-in wind sway
    update(time) {
      sort(false);
      for (const m of leafMats) if (m.userData.shader) m.userData.shader.uniforms.uTime.value = time;
    },
  };
}
