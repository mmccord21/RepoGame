// planemodel.js — loads the single-engine plane (public/models/plane.glb, built by
// scripts/build-plane.mjs) with a procedural placeholder if the file is missing.
//
// CONVENTIONS (same as the cars): Y up, 1 unit = 1 m, nose toward +Z, wings along X,
// +X = the pilot's LEFT. Wheels touch y = 0; centred on the bounding box in x/z.
// Real size of a four-seat high-wing trainer: 11.0 m span, ~8.2 m long, ~2.7 m tall.
//
// loadPlane() → {
//   root        THREE.Group to add to the scene (move/rotate this)
//   parts       { prop, aileronLeft, aileronRight, flapLeft, flapRight, elevator, rudder,
//                 noseGear, wheelLeft, wheelRight, navLeft, navRight, body, glass, interior }
//               Movable parts are pivot nodes sitting on their hinge line:
//                 prop       spin about local Z (thrust axis)
//                 ailerons, flaps, elevator   rotate about local X
//                 rudder, noseGear            rotate about local Y
//               Main wheels sit inside fairings (wheel pants), so they are not spun.
//   setControls({ aileron, elevator, rudder, flaps })  aileron/elevator/rudder −1..1
//               (+aileron = roll right, +elevator = pull/nose up, +rudder = yaw right,
//               which also steers the nose wheel); flaps 0..1 (0, 10, 20, 30°)
//   spinProp(angleRad)   sets prop.rotation.z
//   setTailNumber(text)  paints the registration on both sides of the rear fuselage
//   setLights(on)        nav lights (red left, green right) + flashing tail beacon
//   update(time)         flashes the beacon when lights are on
//   dims        Vector3 (x = span, y = height, z = length)
//   mainGearZ   z of the main wheels (where tie-down / parking spots should line up)
//   source      'glb' | 'placeholder'
// }
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

let gltfPromise = null;
const DEG = Math.PI / 180;
const MAX = { aileron: 18 * DEG, elevator: 22 * DEG, rudder: 20 * DEG, flaps: 30 * DEG, steer: 12 * DEG };

export async function loadPlane(url = '/models/plane.glb', { tailNumber = '' } = {}) {
  let p;
  try {
    if (!gltfPromise) {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      gltfPromise = loader.loadAsync(url);
    }
    const gltf = await gltfPromise;
    p = prepare(gltf.scene.clone(true), 'glb');
  } catch (e) {
    console.warn('Plane model failed to load; using placeholder.', e);
    gltfPromise = null;
    p = prepare(makePlaceholderPlane(), 'placeholder');
  }
  if (tailNumber) p.setTailNumber(tailNumber);
  return p;
}

function prepare(scene, source) {
  const root = new THREE.Group();
  root.name = 'plane';
  root.add(scene);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    if (o.material?.name === 'glass') { o.castShadow = false; o.material.depthWrite = false; }
  });
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const c = box.getCenter(new THREE.Vector3());
  scene.position.x -= c.x; scene.position.z -= c.z; scene.position.y -= box.min.y;
  root.updateMatrixWorld(true);
  const dims = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3());

  const get = (n) => scene.getObjectByName(n) || null;
  const parts = {
    prop: get('prop'), aileronLeft: get('aileron_left'), aileronRight: get('aileron_right'),
    flapLeft: get('flap_left'), flapRight: get('flap_right'), elevator: get('elevator'), rudder: get('rudder'),
    noseGear: get('nose_gear'), wheelLeft: get('wheel_left'), wheelRight: get('wheel_right'),
    navLeft: get('navlight_left'), navRight: get('navlight_right'),
    body: get('body'), glass: get('glass'), interior: get('interior'),
  };
  const mainGearZ = parts.wheelLeft ? root.worldToLocal(parts.wheelLeft.getWorldPosition(new THREE.Vector3())).z : 0;

  // Lights: emissive nav lights at the wingtips, a tail beacon on top of the fin.
  const navMat = (col) => new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 3 });
  const navL = navMat(0xff2a1a), navR = navMat(0x2aff5a);
  const lightBulb = (parent, mat) => {
    if (!parent) return;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), mat);
    parent.add(m);
  };
  lightBulb(parts.navLeft, navL);
  lightBulb(parts.navRight, navR);
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0xff2010, emissive: 0xff2010, emissiveIntensity: 0 });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), beaconMat);
  beacon.position.set(0, dims.y + 0.02, -dims.z * 0.45);
  if (parts.rudder) { // sits just ahead of the rudder, on top of the fin
    const r = root.worldToLocal(parts.rudder.getWorldPosition(new THREE.Vector3()));
    beacon.position.set(0, dims.y + 0.02, r.z + 0.1);
  }
  root.add(beacon);
  let lightsOn = true;

  const tail = makeTailDecals(root, scene, dims);

  const setControls = ({ aileron = 0, elevator = 0, rudder = 0, flaps = 0 } = {}) => {
    if (parts.aileronRight) parts.aileronRight.rotation.x = aileron * MAX.aileron;   // + = trailing edge up
    if (parts.aileronLeft) parts.aileronLeft.rotation.x = -aileron * MAX.aileron;
    if (parts.elevator) parts.elevator.rotation.x = elevator * MAX.elevator;
    if (parts.rudder) parts.rudder.rotation.y = rudder * MAX.rudder;              // + = trailing edge to the right
    if (parts.noseGear) parts.noseGear.rotation.y = rudder * MAX.steer;
    for (const f of [parts.flapLeft, parts.flapRight]) if (f) f.rotation.x = -THREE.MathUtils.clamp(flaps, 0, 1) * MAX.flaps;
  };

  return {
    root, parts, dims, mainGearZ, source,
    setControls,
    spinProp: (a) => { if (parts.prop) parts.prop.rotation.z = a; },
    setTailNumber: tail.set,
    setLights: (on) => { lightsOn = !!on; navL.emissiveIntensity = navR.emissiveIntensity = on ? 3 : 0; if (!on) beaconMat.emissiveIntensity = 0; },
    update: (time) => { if (lightsOn) beaconMat.emissiveIntensity = (time % 1.2) < 0.12 ? 6 : 0; },
  };
}

/** Registration painted on both sides of the rear fuselage (found by raycasting the body). */
function makeTailDecals(root, scene, dims) {
  root.updateMatrixWorld(true);
  const body = scene.getObjectByName('body') || scene;
  const ray = new THREE.Raycaster();
  const hit = (o, d) => { ray.set(o, d); return ray.intersectObject(body, true)[0] || null; };
  const z = -dims.z * 0.16;
  // fuselage top/bottom at z (on the centreline), then the side skin halfway up
  const top = hit(new THREE.Vector3(0, dims.y + 1, z), new THREE.Vector3(0, -1, 0));
  const bot = hit(new THREE.Vector3(0, -1, z), new THREE.Vector3(0, 1, 0));
  const y = top && bot ? (top.point.y + bot.point.y) / 2 : dims.y * 0.45;
  const h = top && bot ? (top.point.y - bot.point.y) * 0.3 : 0.25;
  const decals = [];
  for (const s of [1, -1]) {
    const side = hit(new THREE.Vector3(s * 3, y, z), new THREE.Vector3(-s, 0, 0));
    const x = side ? side.point.x + s * 0.012 : s * 0.4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(h * 5, h), new THREE.MeshStandardMaterial({
      transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, visible: false,
    }));
    m.position.set(x, y, z);
    m.rotation.y = s * Math.PI / 2; // +X side reads nose-left; -X side reads nose-right
    m.name = 'tailNumber';
    root.add(m);
    decals.push(m);
  }
  let tex = null;
  return {
    set(text) {
      tex?.dispose();
      const c = document.createElement('canvas');
      c.width = 512; c.height = 102;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#16233a';
      ctx.font = 'bold 84px Arial, Helvetica, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(text || '').toUpperCase(), 256, 54);
      tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      for (const d of decals) { d.material.map = tex; d.material.visible = !!text; d.material.needsUpdate = true; }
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
    const w = new THREE.Mesh(wgeo, dark); w.name = n; w.position.set(x, 0.22, z); g.add(w);
  }
  for (const [n, x] of [['navlight_left', 5.5], ['navlight_right', -5.5]]) {
    const o = new THREE.Object3D(); o.name = n; o.position.set(x, 2.05, 0.6); g.add(o);
  }
  return g;
}
