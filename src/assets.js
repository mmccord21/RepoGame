// Loads the realistic vehicle models (public/models/*.glb), normalizes them to the game's
// conventions (front = +Z, centered, wheels on y=0), and builds:
//  - dynamic instances (player truck, police, the target car) with spinning wheels and lights
//  - instanced batches for parked cars (one draw call per model part, recolored per car)
// If a model fails to load, callers fall back to the procedural box models in models.js.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makePlateTexture, CAR_MODELS } from './models.js';

const FILES = ['towtruck', 'police', 'sedan', 'pickup', 'suv', 'hatch', 'coupe', 'van'];
export const VEHICLES = {};
const V = () => new THREE.Vector3();

export async function loadVehicles(onProgress) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let done = 0;
  await Promise.all(FILES.map(async (id) => {
    try {
      const gltf = await loader.loadAsync(`/models/${id}.glb`);
      VEHICLES[id] = prepare(id, gltf.scene);
      if (CAR_MODELS[id]) {
        // low-detail version used for the (many) parked cars
        try { VEHICLES[id].lod = prepare(id, (await loader.loadAsync(`/models/lod/${id}.glb`)).scene); }
        catch (e) { console.warn(`No LOD for ${id}`, e); }
      }
      if (CAR_MODELS[id]) { CAR_MODELS[id].length = VEHICLES[id].length; CAR_MODELS[id].width = VEHICLES[id].width; }
    } catch (e) {
      console.warn(`Vehicle model ${id} failed to load; using fallback.`, e);
    }
    onProgress?.(++done / FILES.length);
  }));
}

const boxOf = (o) => new THREE.Box3().setFromObject(o);
const findMeshes = (root, re) => { const out = []; root.traverse((o) => { if (o.isMesh && (re.test(o.name) || re.test(o.parent?.name || ''))) out.push(o); }); return out; };

function prepare(id, scene) {
  const root = new THREE.Group();
  root.add(scene);
  root.updateMatrixWorld(true);

  // 1) Orient so the front points +Z.
  let box = boxOf(scene);
  const size = box.getSize(V()), center = box.getCenter(V());
  const heads = findMeshes(scene, /headlights?_(ucb|u)/i);
  const headC = heads.length ? boxOf(heads[0]).getCenter(V()) : null;
  let yaw;
  if (size.x > size.z) yaw = (!headC || headC.x > center.x) ? -Math.PI / 2 : Math.PI / 2;
  else yaw = (!headC || headC.z > center.z) ? 0 : Math.PI;
  scene.rotation.y = yaw;
  root.updateMatrixWorld(true);

  // 2) Center on x/z, wheels on the ground.
  box = boxOf(scene);
  const c2 = box.getCenter(V());
  scene.position.x -= c2.x; scene.position.z -= c2.z; scene.position.y -= box.min.y;
  root.updateMatrixWorld(true);
  box = boxOf(scene);
  const dims = box.getSize(V());

  // 3) Materials: shadows, find the paintable body material.
  let bodyMat = null;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    if (/bodymat|_body$/i.test(o.material.name) && !o.material.map) bodyMat = o.material;
  });

  // 4) Wheels → pivots at each wheel's center so they can spin about local X.
  const wheels = [];
  for (const w of findMeshes(scene, /wh(e+)l+stock/i)) {
    const wc = boxOf(w).getCenter(V());
    const pivot = new THREE.Object3D();
    pivot.name = 'wheelPivot';
    pivot.position.copy(wc);
    root.add(pivot);
    pivot.attach(w);
    wheels.push(pivot);
  }
  root.updateMatrixWorld(true);

  // 5) Useful anchor boxes.
  const plates = findMeshes(root, /numberplate/i).map(boxOf).sort((a, b) => a.min.z - b.min.z);
  const rearPlate = plates.length ? plates[0] : null;
  const headBox = heads.length ? boxOf(heads[0]) : null;
  const tails = findMeshes(root, /brakelights|taillights_ucb/i);
  const windshield = findMeshes(root, /windshield/i)[0];
  const lightbar = findMeshes(root, /lightbar/i)[0] || null;

  // 6) Merged static parts (by material) for instanced parked cars.
  const parts = mergeByMaterial(root);

  return {
    id, root, bodyMat, parts, lightbar,
    length: dims.z, width: dims.x, height: dims.y,
    rearPlate, headBox, tails, windshield: windshield ? boxOf(windshield) : null,
  };
}

function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const groups = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    // Convert quantized (int16/int8) attributes to float BEFORE transforming, or they get mangled.
    const g = new THREE.BufferGeometry();
    for (const [n, attr] of Object.entries(o.geometry.attributes)) g.setAttribute(n, toFloat32(attr));
    if (o.geometry.index) g.setIndex(o.geometry.index.clone());
    g.applyMatrix4(o.matrixWorld);
    if (!groups.has(o.material)) groups.set(o.material, []);
    groups.get(o.material).push(g);
  });
  const parts = [];
  for (const [mat, geos] of groups) {
    // keep only attributes every geometry has; make indexing consistent
    const names = Object.keys(geos[0].attributes).filter((n) => geos.every((g) => g.attributes[n]));
    const anyIndexed = geos.some((g) => g.index), allIndexed = geos.every((g) => g.index);
    const clean = geos.map((g) => {
      let h = (anyIndexed && !allIndexed) ? g.toNonIndexed() : g;
      for (const n of Object.keys(h.attributes)) {
        if (!names.includes(n)) h.deleteAttribute(n);
        else h.setAttribute(n, toFloat32(h.getAttribute(n))); // compressed files mix int16/float types
      }
      for (const n of Object.keys(h.morphAttributes)) delete h.morphAttributes[n];
      return h;
    });
    const merged = mergeGeometries(clean, false);
    if (merged) parts.push({ geometry: merged, material: mat });
  }
  return parts;
}

function toFloat32(a) {
  if (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute && !a.normalized) return a;
  const out = new Float32Array(a.count * a.itemSize);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
  return new THREE.BufferAttribute(out, a.itemSize);
}

// ---------- Dynamic instances ----------
const paintCache = new Map();
function paint(t, color) {
  const key = `${t.id}:${color}`;
  if (!paintCache.has(key)) {
    const m = t.bodyMat.clone();
    m.color.setHex(color);
    m.metalness = Math.max(m.metalness, 0.35);
    m.roughness = Math.min(m.roughness, 0.45);
    paintCache.set(key, m);
  }
  return paintCache.get(key);
}

function instance(t, { color } = {}) {
  const g = t.root.clone(true);
  if (color != null && t.bodyMat) {
    const m = paint(t, color);
    g.traverse((o) => { if (o.isMesh && o.material === t.bodyMat) o.material = m; });
  }
  g.userData.wheels = g.children.filter((c) => c.name === 'wheelPivot');
  // headlights / taillights get their own emissive material so they can be switched on
  const lights = (re, emissive, intensity) => {
    const out = [];
    g.traverse((o) => {
      if (o.isMesh && re.test(o.name)) {
        o.material = o.material.clone();
        o.material.emissive = new THREE.Color(emissive);
        o.material.emissiveMap = o.material.map || null;
        o.material.emissiveIntensity = intensity;
        out.push(o);
      }
    });
    return out;
  };
  g.userData.headlights = lights(/headlights?_(ucb|u)/i, 0xfff2cc, 0);
  g.userData.taillights = lights(/brakelights/i, 0xff2a1a, 0);
  g.userData.length = t.length; g.userData.width = t.width;
  return g;
}

function addPlate(g, t, text) {
  if (!t.rearPlate) return;
  const b = t.rearPlate, s = b.getSize(V()), c = b.getCenter(V());
  const w = Math.max(0.42, s.x * 0.95), h = w * 0.5;
  const mat = new THREE.MeshStandardMaterial({ map: makePlateTexture(text), roughness: 0.5 });
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  p.position.set(c.x, c.y, b.min.z - 0.02);
  p.rotation.y = Math.PI;
  g.add(p);
  g.userData.plate = p;
}

export function hasVehicle(id) { return !!VEHICLES[id]; }

export function makeCarGLB({ model, color, plate, lod = false }) {
  const t = (lod && VEHICLES[model].lod) || VEHICLES[model];
  const g = instance(t, { color });
  if (plate) addPlate(g, t, plate);
  return g;
}

export function makeTowTruckGLB({ color = 0xf2b134 } = {}) {
  const t = VEHICLES.towtruck;
  const g = instance(t, { color });
  addPlate(g, t, 'BIG-RIK');
  // amber light bar on the cab roof, just behind the windshield
  const ws = t.windshield;
  const roofZ = ws ? ws.min.z - 0.35 : t.length * 0.15;
  const roofY = ws ? ws.max.y + 0.06 : t.height;
  const lightbar = [];
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.3), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 }));
  base.position.set(0, roofY, roofZ); g.add(base);
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.26),
      new THREE.MeshStandardMaterial({ color: 0xffa200, emissive: 0xff8c00, emissiveIntensity: 0.15, roughness: 0.3 }));
    m.position.set(-0.54 + i * 0.36, roofY + 0.12, roofZ);
    g.add(m); lightbar.push(m);
  }
  g.userData.lightbar = lightbar;
  g.userData.hitch = new THREE.Object3D();
  g.userData.hitch.position.set(0, 0.6, -t.length / 2 - 0.3);
  g.add(g.userData.hitch);
  const anchor = new THREE.Object3D();
  anchor.position.set(0, t.headBox ? t.headBox.getCenter(V()).y : 1, t.length / 2);
  g.add(anchor);
  g.userData.lampAnchor = anchor;
  return g;
}

export function makePoliceGLB() {
  const t = VEHICLES.police;
  const g = instance(t, {});
  addPlate(g, t, `PD-${100 + Math.floor(Math.random() * 900)}`);
  // flash the roof light bar: its own texture already has red and blue lenses
  let bar = null;
  g.traverse((o) => { if (o.isMesh && /lightbar/i.test(o.name)) bar = o; });
  if (bar) {
    bar.material = bar.material.clone();
    bar.material.emissiveMap = bar.material.map;
    bar.material.emissive = new THREE.Color(0xffffff);
    bar.material.emissiveIntensity = 0.2;
    g.userData.setFlash = (phase) => {
      bar.material.emissive.setHex(phase ? 0xff2020 : 0x2040ff);
      bar.material.emissiveIntensity = 3;
    };
  }
  g.userData.lightsRed = []; g.userData.lightsBlue = [];
  return g;
}

// ---------- Parked cars: instanced batches ----------
// placements: [{model, color, x, z, rot}]
export function buildParkedBatch(placements) {
  const group = new THREE.Group();
  const byModel = new Map();
  for (const p of placements) {
    if (!VEHICLES[p.model]) continue;
    if (!byModel.has(p.model)) byModel.set(p.model, []);
    byModel.get(p.model).push(p);
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), pos = V(), col = new THREE.Color();
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (const [model, list] of byModel) {
    const t = VEHICLES[model].lod || VEHICLES[model];
    for (const part of t.parts) {
      const isBody = part.material === t.bodyMat;
      let mat = part.material;
      if (isBody) {
        mat = part.material.clone();
        mat.color.setHex(0xffffff);
        mat.metalness = Math.max(mat.metalness, 0.35);
        mat.roughness = Math.min(mat.roughness, 0.45);
      }
      const im = new THREE.InstancedMesh(part.geometry, mat, list.length);
      list.forEach((p, i) => {
        m4.compose(pos.set(p.x, 0, p.z), q.setFromAxisAngle(yAxis, p.rot), one);
        im.setMatrixAt(i, m4);
        if (isBody) im.setColorAt(i, col.setHex(p.color));
      });
      im.castShadow = true; im.receiveShadow = true;
      im.computeBoundingSphere();
      group.add(im);
    }
  }
  return group;
}

// ---------- Static props (CC0 Poly Haven models), drawn as instanced batches ----------
const propLoader = new GLTFLoader();
propLoader.setMeshoptDecoder(MeshoptDecoder);

export async function loadProp(name) {
  const gltf = await propLoader.loadAsync(`/models/${name}.glb`);
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  return { root, box: boxOf(root), parts: mergeByMaterial(root) };
}

// transforms: [{x, y=0, z, rot, scale=1}]
export function buildPropBatch(tpl, transforms) {
  const group = new THREE.Group();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = V(), pos = V(), yAxis = new THREE.Vector3(0, 1, 0);
  for (const part of tpl.parts) {
    const im = new THREE.InstancedMesh(part.geometry, part.material, transforms.length);
    transforms.forEach((t, i) => {
      const s = t.scale ?? 1;
      m4.compose(pos.set(t.x, t.y ?? 0, t.z), q.setFromAxisAngle(yAxis, t.rot ?? 0), sc.set(s, s, s));
      im.setMatrixAt(i, m4);
    });
    im.castShadow = true; im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }
  return group;
}
