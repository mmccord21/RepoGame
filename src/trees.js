// Realistic procedural trees via EZ-Tree (MIT, github.com/dgreenheck/ez-tree).
// A few variants are generated once, then instanced at every tree spot in town.
// Yard trees use a detailed version; the distant border forest uses a lighter one with no shadows.
import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';

const TILE = 200;   // meters per culling tile

const VARIANTS = [
  { preset: 'Oak Medium', height: 10, weight: 3 },
  { preset: 'Ash Medium', height: 11, weight: 2 },
  { preset: 'Aspen Medium', height: 12, weight: 1 },
  { preset: 'Oak Small', height: 7, weight: 2 },
  { preset: 'Pine Medium', height: 12, weight: 1 },
];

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
  return { tree: t, scale: v.height / Math.max(0.001, box.max.y - box.min.y), baseY: -box.min.y };
}

// EZ-Tree's wind shader replaces <project_vertex> and drops the per-instance transform; put it back.
// Also give the leaves an alpha-tested shadow so shadows are leaf-shaped, not square cards.
function patchLeaves(mat) {
  const orig = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    orig(shader, renderer);
    shader.vertexShader = shader.vertexShader.replace(
      'mvPosition = modelViewMatrix * mvPosition;',
      '#ifdef USE_INSTANCING\n  mvPosition = instanceMatrix * mvPosition;\n#endif\n  mvPosition = modelViewMatrix * mvPosition;',
    );
  };
  mat.customProgramCacheKey = () => 'ezleaf-instanced';
  mat.needsUpdate = true;
}

// spots: [{x, z, s, far?}]
export function buildTrees(scene, spots, rng, { allLight = false } = {}) {
  const group = new THREE.Group();
  const leafMats = new Set();
  const stats = { tris: 0 };
  const total = VARIANTS.reduce((a, v) => a + v.weight, 0);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0);

  for (const light of [false, true]) {
    const mine = spots.filter((s) => (allLight || !!s.far) === light);
    if (!mine.length) continue;
    const buckets = VARIANTS.map(() => []);
    for (const s of mine) {
      let r = rng() * total, k = 0;
      while (r > VARIANTS[k].weight) { r -= VARIANTS[k].weight; k++; }
      buckets[k].push(s);
    }
    VARIANTS.forEach((v, k) => {
      if (!buckets[k].length) return;
      const b = makeVariant(v, 1000 + k * 77, light);
      // split into map tiles so trees behind the camera get frustum-culled
      const tiles = new Map();
      for (const s of buckets[k]) {
        const key = `${Math.floor(s.x / TILE)},${Math.floor(s.z / TILE)}`;
        if (!tiles.has(key)) tiles.set(key, []);
        tiles.get(key).push(s);
      }
      for (const list of tiles.values()) for (const src of [b.tree.branchesMesh, b.tree.leavesMesh]) {
        const im = new THREE.InstancedMesh(src.geometry, src.material, list.length);
        list.forEach((s, i) => {
          const sz = b.scale * (0.75 + 0.3 * (s.s ?? 1));
          m4.compose(pos.set(s.x, b.baseY * sz, s.z), q.setFromAxisAngle(yAxis, rng() * Math.PI * 2), sc.set(sz, sz, sz));
          im.setMatrixAt(i, m4);
        });
        if (src === b.tree.leavesMesh) {
          im.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: src.material.map, alphaTest: src.material.alphaTest });
          leafMats.add(src.material);
        }
        im.castShadow = !light; im.receiveShadow = true;
        im.userData.far = light && !allLight;
        im.computeBoundingSphere();
        group.add(im);
        stats.tris += (src.geometry.index ? src.geometry.index.count : src.geometry.attributes.position.count) / 3 * list.length;
      }
    });
  }
  scene.add(group);
  return {
    group, stats,
    // drive the built-in wind sway
    update(time) { for (const m of leafMats) if (m.userData.shader) m.userData.shader.uniforms.uTime.value = time; },
  };
}
