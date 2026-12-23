// planemodel.js — turns a plane type into a model: the four-seat high-wing is the GLB
// (public/models/plane.glb, built by scripts/build-plane.mjs; a procedural placeholder if the file
// is missing), every other type is code-built by planebuild.js.
//
// CONVENTIONS (same as the cars): Y up, 1 unit = 1 m, nose toward +Z, wings along X,
// +X = the pilot's LEFT. With the fuselage level the main wheels touch y = 0.
// Real size of a four-seat high-wing trainer: 11.0 m span, ~8.2 m long, ~2.7 m tall.
//
// loadPlane(url, { type, paint, tailNumber, still }) → {
//   root        THREE.Group to add to the scene (move/rotate this)
//   type        a jobs.js PLANE_TYPES key (default 'highWing')
//   paint       { color, trim } hex (a jobs.js PLANE_COLORS entry); the GLB only takes `color`
//   still       true for scenery and parked look-alikes: merged to a few draw calls, nothing moves
//   parts       { prop, aileronLeft, aileronRight, flapLeft, flapRight, elevator, rudder, noseGear,
//                 tailWheel, wheelLeft, wheelRight, gearLeft, gearRight, navLeft, navRight, body,
//                 glass, interior }   (missing ones are null)
//               Movable parts are pivot nodes sitting on their hinge line:
//                 prop       spin about local Z (thrust axis)
//                 ailerons, flaps, elevator   rotate about local X
//                 rudder, noseGear, tailWheel rotate about local Y
//   setControls({ aileron, elevator, rudder, flaps })  aileron/elevator/rudder −1..1
//               (+aileron = roll right, +elevator = pull/nose up, +rudder = yaw right,
//               which also steers the nose or tail wheel); flaps 0..1 (0, 10, 20, 30°)
//   spinProp(angleRad)   sets prop.rotation.z
//   setGear(pos)         retractables: 0 up … 1 down
//   setSit(on)           taildraggers: nose-up, as parked (on by default). Off when flight.js
//                        takes over, because its pitch already includes it.
//   setTailNumber(text)  paints the registration on both sides of the rear fuselage
//   setLights(on)        nav lights (red left, green right) + flashing tail beacon
//   update(time)         flashes the beacon when lights are on
//   dims        Vector3 (x = span, y = height, z = length)
//   mainGearZ   z of the main wheels (where tie-down / parking spots should line up)
//   layout      walk-around points for preflight.js (null = it measures the model itself)
//   source      'glb' | 'placeholder' | 'built'
// }
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildPlane, paintFor, glassMaterial, BUILT_TYPES } from './planebuild.js';

let glbPromise = null;
const DEG = Math.PI / 180;
const MAX = { aileron: 18 * DEG, elevator: 22 * DEG, rudder: 20 * DEG, flaps: 30 * DEG, steer: 12 * DEG };
const windowMaterial = new THREE.MeshStandardMaterial({ color: 0x1c2c3e, roughness: 0.08, metalness: 0.7 });
windowMaterial.name = 'window';

export async function loadPlane(url = '/models/plane.glb', { type = 'highWing', paint = null, tailNumber = '', still = false } = {}) {
  let p;
  if (BUILT_TYPES.includes(type)) {
    const m = buildPlane(type);
    const mat = paintFor(type, paint?.color, paint?.trim);
    p = assemble(builtParts(m, mat), {
      source: 'built', type, still, sit: m.sit, mainZ: m.mainZ, layout: m.pf, paint, decals: decalGeometry(m),
    });
  } else {
    try {
      if (!glbPromise) {
        const loader = new GLTFLoader();
        loader.setMeshoptDecoder(MeshoptDecoder);
        glbPromise = loader.loadAsync(url).then((gltf) => readParts(gltf.scene));
      }
      p = fromParts(await glbPromise, 'glb', { paint, still });
    } catch (e) {
      console.warn('Plane model failed to load; using placeholder.', e);
      glbPromise = null;
      p = fromParts(readParts(makePlaceholderPlane()), 'placeholder', { paint, still });
    }
  }
  if (tailNumber) p.setTailNumber(tailNumber);
  return p;
}

// Every model is first reduced to { name: { pivot: Vector3, meshes: [{ geometry, material }] } },
// one mesh per material in each part.

// A Float32 copy (the GLB is quantised) with the node's transform baked in.
function flatten(mesh, matrix) {
  const src = mesh.geometry, g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const a = src.attributes[name];
    if (!a) continue;
    const out = new Float32Array(a.count * a.itemSize);
    const get = ['getX', 'getY', 'getZ', 'getW'];
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a[get[k]](i);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  g.setIndex(src.index ? src.index.clone() : [...Array(src.attributes.position.count).keys()]);
  return g.applyMatrix4(matrix);
}

function byMaterial(list) {
  const groups = new Map();
  for (const { geometry, material } of list) (groups.get(material) || groups.set(material, []).get(material)).push(geometry);
  return [...groups].map(([material, gs]) => ({ material, geometry: gs.length > 1 ? mergeGeometries(gs) : gs[0] }));
}

function readParts(scene) {
  scene.updateMatrixWorld(true);
  const parts = {};
  const holder = scene.getObjectByName('body')?.parent || scene;   // the GLB wraps them in a 'plane' node
  for (const node of holder.children) {
    if (!node.name) continue;
    const pivot = node.getWorldPosition(new THREE.Vector3());
    const list = [];
    node.traverse((o) => {
      if (!o.isMesh) return;
      const m = new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z).multiply(o.matrixWorld);
      if (o.material.name === 'glass') o.material.depthWrite = false;
      list.push({ geometry: flatten(o, m), material: o.material });
    });
    parts[node.name] = { pivot, meshes: byMaterial(list) };
  }
  return parts;
}

const tints = new Map();
// Put the GLB (or placeholder) parts on their wheels, centred on the bounding box.
function fromParts(parts, source, { paint, still }) {
  const box = new THREE.Box3(), b = new THREE.Box3();
  for (const p of Object.values(parts)) for (const { geometry } of p.meshes) {
    geometry.computeBoundingBox();
    box.union(b.copy(geometry.boundingBox).translate(p.pivot));
  }
  const c = box.getCenter(new THREE.Vector3());
  const shift = new THREE.Vector3(-c.x, -box.min.y, -c.z);
  const moved = {};
  const tint = (mat) => {   // the GLB's own livery, washed with the case's colour
    if (paint?.color === undefined || mat.name !== 'body') return mat;
    const key = `${mat.uuid}:${paint.color}`;
    let m = tints.get(key);
    if (!m) {
      tints.set(key, (m = mat.clone()));
      m.color.setHex(paint.color).lerp(new THREE.Color(0xffffff), 0.08);
    }
    return m;
  };
  for (const [name, p] of Object.entries(parts)) {
    moved[name] = { pivot: p.pivot.clone().add(shift), meshes: p.meshes.map((m) => ({ geometry: m.geometry, material: tint(m.material) })) };
  }
  const mainZ = moved.wheel_left ? moved.wheel_left.pivot.z : 0;
  return assemble(moved, { source, type: 'highWing', still, sit: 0, mainZ, layout: null, paint, decals: null });
}

function builtParts(m, mat) {
  const parts = {};
  for (const [name, p] of Object.entries(m.parts)) {
    const meshes = [];
    if (p.paint) meshes.push({ geometry: p.paint, material: mat });
    if (p.glass) meshes.push({ geometry: p.glass, material: glassMaterial });
    parts[name] = { pivot: new THREE.Vector3(...p.pivot), meshes };
  }
  return parts;
}

// A parked plane never moves: everything but the cabin interior in one mesh per material, with the
// windows solid so the empty cabin does not show. Cached, because a ramp repeats models.
const stills = new WeakMap();
function stillMeshes(parts, key) {
  let cache = stills.get(key[0]);
  if (!cache) stills.set(key[0], (cache = new Map()));
  let out = cache.get(key[1]);
  if (out) return out;
  const list = [];
  for (const [name, p] of Object.entries(parts)) {
    if (name === 'interior') continue;
    for (const { geometry, material } of p.meshes) {
      let mat = material;
      // code-built glass already points at the window swatch of the paint atlas
      if (material === glassMaterial) mat = parts.body.meshes[0].material;
      else if (material.name === 'glass') mat = windowMaterial;
      list.push({ geometry: geometry.clone().translate(p.pivot.x, p.pivot.y, p.pivot.z), material: mat });
    }
  }
  cache.set(key[1], (out = byMaterial(list)));
  return out;
}

const PART_KEYS = {
  prop: 'prop', aileron_left: 'aileronLeft', aileron_right: 'aileronRight', flap_left: 'flapLeft', flap_right: 'flapRight',
  elevator: 'elevator', rudder: 'rudder', nose_gear: 'noseGear', tail_wheel: 'tailWheel', wheel_left: 'wheelLeft',
  wheel_right: 'wheelRight', gear_left: 'gearLeft', gear_right: 'gearRight', navlight_left: 'navLeft',
  navlight_right: 'navRight', body: 'body', glass: 'glass', interior: 'interior',
};

function assemble(partList, { source, type, still, sit, mainZ, layout, paint, decals }) {
  const root = new THREE.Group();
  root.name = 'plane';
  const attitude = new THREE.Group();          // taildraggers pitch about their main wheels
  attitude.position.z = mainZ;
  const model = new THREE.Group();
  model.position.z = -mainZ;
  attitude.add(model);
  root.add(attitude);

  const mesh = (m, parent) => {
    const o = new THREE.Mesh(m.geometry, m.material);
    const glass = m.material === glassMaterial || m.material.name === 'glass';
    o.castShadow = !glass;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  };

  const parts = Object.fromEntries(Object.values(PART_KEYS).map((k) => [k, null]));
  const bounds = new THREE.Box3(), b = new THREE.Box3();
  for (const p of Object.values(partList)) for (const { geometry } of p.meshes) {
    geometry.computeBoundingBox();
    bounds.union(b.copy(geometry.boundingBox).translate(p.pivot));
  }
  const dims = bounds.getSize(new THREE.Vector3());

  if (still) {
    const body = new THREE.Group();
    body.name = 'body';
    model.add(body);
    // same geometry and materials → same merged result
    const first = partList.body.meshes[0];
    for (const m of stillMeshes(partList, [first.geometry, first.material.uuid])) mesh(m, body);
    parts.body = body;
  } else {
    for (const [name, p] of Object.entries(partList)) {
      const node = new THREE.Group();
      node.name = name;
      node.position.copy(p.pivot);
      for (const m of p.meshes) mesh(m, node);
      model.add(node);
      if (PART_KEYS[name]) parts[PART_KEYS[name]] = node;
    }
  }

  // Lights: emissive nav lights at the wingtips, a tail beacon on top of the fin.
  let navL = null, navR = null, beaconMat = null, lightsOn = !still;
  if (!still) {
    const navMat = (col) => new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 3 });
    navL = navMat(0xff2a1a); navR = navMat(0x2aff5a);
    if (parts.navLeft) parts.navLeft.add(new THREE.Mesh(BULB, navL));
    if (parts.navRight) parts.navRight.add(new THREE.Mesh(BULB, navR));
    beaconMat = new THREE.MeshStandardMaterial({ color: 0xff2010, emissive: 0xff2010, emissiveIntensity: 0 });
    const beacon = new THREE.Mesh(BULB, beaconMat);
    beacon.position.set(0, bounds.max.y + 0.02, partList.rudder ? partList.rudder.pivot.z + 0.1 : -dims.z * 0.45);
    model.add(beacon);
  }

  const tail = makeTailNumber(model, decals || decalPlanes(model, dims), paint);

  const setControls = ({ aileron = 0, elevator = 0, rudder = 0, flaps = 0 } = {}) => {
    if (parts.aileronRight) parts.aileronRight.rotation.x = aileron * MAX.aileron;   // + = trailing edge up
    if (parts.aileronLeft) parts.aileronLeft.rotation.x = -aileron * MAX.aileron;
    if (parts.elevator) parts.elevator.rotation.x = elevator * MAX.elevator;
    if (parts.rudder) parts.rudder.rotation.y = rudder * MAX.rudder;              // + = trailing edge to the right
    if (parts.noseGear) parts.noseGear.rotation.y = -rudder * MAX.steer;
    if (parts.tailWheel) parts.tailWheel.rotation.y = rudder * MAX.steer * 1.8;
    for (const f of [parts.flapLeft, parts.flapRight]) if (f) f.rotation.x = -THREE.MathUtils.clamp(flaps, 0, 1) * MAX.flaps;
  };
  // Mains fold in toward the belly, the nose wheel back under the cowl.
  const setGear = (pos) => {
    if (!parts.gearLeft) return;
    const up = 1 - THREE.MathUtils.clamp(pos, 0, 1);
    parts.gearLeft.rotation.z = -up * Math.PI / 2;
    parts.gearRight.rotation.z = up * Math.PI / 2;
    if (parts.noseGear) parts.noseGear.rotation.x = up * 1.15 * Math.PI / 2;
  };
  const setSit = (on) => { attitude.rotation.x = on ? -sit : 0; };
  setSit(true);

  return {
    root, parts, dims, mainGearZ: mainZ, source, type, sit, layout,
    setControls, setGear, setSit,
    spinProp: (a) => { if (parts.prop) parts.prop.rotation.z = a; },
    setTailNumber: tail.set,
    setLights: (on) => {
      if (!beaconMat) return;
      lightsOn = !!on;
      navL.emissiveIntensity = navR.emissiveIntensity = on ? 3 : 0;
      if (!on) beaconMat.emissiveIntensity = 0;
    },
    update: (time) => { if (lightsOn) beaconMat.emissiveIntensity = (time % 1.2) < 0.12 ? 6 : 0; },
  };
}
const BULB = new THREE.SphereGeometry(0.05, 8, 6);

// ---------------- registration ----------------
// Code-built planes: a strip of skin on each side, following the fuselage loft, nose to the left
// on the left side and to the right on the right side so the letters read correctly.
const decalCache = new Map();
function decalGeometry(m) {
  let g = decalCache.get(m);
  if (g) return g;
  const F = m.fuselage, { z, y, h } = m.decal, L = h * 2.5, NZ = 12, NY = 4;
  const sides = [1, -1].map((s) => {
    const geo = new THREE.PlaneGeometry(1, 1, NZ, NY);
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      const zz = z + (s > 0 ? L - 2 * L * u : -L + 2 * L * u), yy = y + (v - 0.5) * h;
      pos.setXYZ(i, s * (F.half(zz, yy) + 0.008), yy, zz);
    }
    geo.computeVertexNormals();
    return geo;
  });
  decalCache.set(m, (g = mergeGeometries(sides)));
  return g;
}
// The GLB: two flat panels, placed by raycasting the body.
function decalPlanes(model, dims) {
  const root = model.parent.parent;
  root.updateMatrixWorld(true);
  const body = model.getObjectByName('body') || model;
  const ray = new THREE.Raycaster();
  const hit = (o, d) => { ray.set(o, d); return ray.intersectObject(body, true)[0] || null; };
  const z = -dims.z * 0.16;
  // fuselage top/bottom at z (on the centreline), then the side skin halfway up
  const top = hit(new THREE.Vector3(0, dims.y + 1, z), new THREE.Vector3(0, -1, 0));
  const bot = hit(new THREE.Vector3(0, -1, z), new THREE.Vector3(0, 1, 0));
  const y = top && bot ? (top.point.y + bot.point.y) / 2 : dims.y * 0.45;
  const h = top && bot ? (top.point.y - bot.point.y) * 0.3 : 0.25;
  return mergeGeometries([1, -1].map((s) => {
    const side = hit(new THREE.Vector3(s * 3, y, z), new THREE.Vector3(-s, 0, 0));
    const x = side ? side.point.x + s * 0.012 : s * 0.4;
    // +X side reads nose-left; -X side reads nose-right
    return new THREE.PlaneGeometry(h * 5, h).rotateY(s * Math.PI / 2).translate(x, y, z);
  }));
}

const decalMaterials = new Map();
const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;
function decalMaterial(text, halo) {
  const key = `${text}:${halo}`;
  let m = decalMaterials.get(key);
  if (m) return m;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 102;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 84px Arial, Helvetica, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = 9; ctx.strokeStyle = hex(halo);   // readable over any stripe
  ctx.strokeText(text, 256, 54);
  ctx.fillStyle = '#16233a';
  ctx.fillText(text, 256, 54);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4 });
  decalMaterials.set(key, m);
  return m;
}
function makeTailNumber(model, geometry, paint) {
  const mesh = new THREE.Mesh(geometry);
  mesh.name = 'tailNumber';
  mesh.visible = false;
  model.add(mesh);
  return {
    set(text) {
      mesh.visible = !!text;
      if (text) mesh.material = decalMaterial(String(text).toUpperCase(), paint?.color ?? 0xf2f2ee);
    },
  };
}

/** Code-built stand-in with the same conventions and part names. */
export function makePlaceholderPlane() {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.5 });
  const red = new THREE.MeshStandardMaterial({ color: 0xa8231d, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d2228, roughness: 0.3, metalness: 0.3 });
  const b = (m, w, h, d, x, y, z, parent = g) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); parent.add(o); return o; };
  const body = new THREE.Group(); body.name = 'body'; g.add(body);
  b(white, 1.15, 1.25, 4.2, 0, 1.35, 0.6, body);
  b(white, 0.6, 0.7, 3.4, 0, 1.45, -3.1, body);
  b(dark, 1.17, 0.55, 1.6, 0, 1.75, 1.0, body);
  b(white, 11, 0.14, 1.5, 0, 2.05, 0.6, body);
  b(red, 3.4, 0.08, 0.9, 0, 1.55, -4.4, body);
  b(red, 0.08, 1.4, 1.0, 0, 2.2, -4.5, body);
  const prop = new THREE.Group(); prop.name = 'prop'; prop.position.set(0, 1.35, 2.85); g.add(prop);
  prop.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.9, 0.04), dark));
  const wgeo = new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12).rotateZ(Math.PI / 2);
  for (const [n, x, z] of [['nose_gear', 0, 2.2], ['wheel_left', 1.25, -0.1], ['wheel_right', -1.25, -0.1]]) {
    const w = new THREE.Group(); w.name = n; w.position.set(x, 0.22, z); w.add(new THREE.Mesh(wgeo, dark)); g.add(w);
  }
  for (const [n, x] of [['navlight_left', 5.5], ['navlight_right', -5.5]]) {
    const o = new THREE.Object3D(); o.name = n; o.position.set(x, 2.05, 0.6); g.add(o);
  }
  return g;
}
