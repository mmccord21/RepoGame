// planemodel.js — loads the single-engine plane (public/models/plane.glb) and normalizes it
// to the game's conventions, with a procedural placeholder if the file is missing.
//
// Result of loadPlane():
//   root      THREE.Group. Y up, 1 unit = 1 m, nose toward +Z, wings along X,
//             centred on x/z, wheels touching y = 0.
//   prop      Object3D pivot at the spinner; spin it with prop.rotation.z (local Z = thrust axis)
//   spinProp(angleRad)  convenience: sets prop.rotation.z
//   parts     { prop, wheels: [...], body } where found (see PLANE_NOTES)
//   dims      Vector3 (x = wingspan, y = height, z = length), metres
//   source    'glb' | 'placeholder'
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

let gltfPromise = null;

export async function loadPlane(url = '/models/plane.glb') {
  try {
    if (!gltfPromise) {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      gltfPromise = loader.loadAsync(url);
    }
    const gltf = await gltfPromise;
    return prepare(gltf.scene.clone(true), 'glb');
  } catch (e) {
    console.warn('Plane model failed to load; using placeholder.', e);
    gltfPromise = null;
    return prepare(makePlaceholderPlane(), 'placeholder');
  }
}

function prepare(scene, source) {
  const root = new THREE.Group();
  root.name = 'plane';
  root.add(scene);
  scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const c = box.getCenter(new THREE.Vector3());
  scene.position.x -= c.x; scene.position.z -= c.z; scene.position.y -= box.min.y;
  root.updateMatrixWorld(true);
  const dims = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3());
  const prop = scene.getObjectByName('prop') || null;
  const wheels = [];
  scene.traverse((o) => { if (/^wheel_/.test(o.name)) wheels.push(o); });
  return {
    root, prop, dims, source,
    parts: { prop, wheels, body: scene },
    spinProp: (a) => { if (prop) prop.rotation.z = a; },
  };
}

/** Code-built stand-in with the same conventions and part names. */
export function makePlaceholderPlane() {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.5 });
  const red = new THREE.MeshStandardMaterial({ color: 0xa8231d, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d2228, roughness: 0.3, metalness: 0.3 });
  const b = (m, w, h, d, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); g.add(o); return o; };
  b(white, 1.15, 1.25, 4.2, 0, 1.35, 0.6);          // cabin/fuselage
  b(white, 0.6, 0.7, 3.4, 0, 1.45, -3.1);           // tail cone
  b(dark, 1.17, 0.55, 1.6, 0, 1.75, 1.0);           // windows
  b(white, 11, 0.14, 1.5, 0, 2.05, 0.6);            // high wing
  b(red, 3.4, 0.08, 0.9, 0, 1.55, -4.4);            // stabilizer
  b(red, 0.08, 1.4, 1.0, 0, 2.2, -4.5);             // fin
  const prop = new THREE.Group(); prop.name = 'prop'; prop.position.set(0, 1.35, 2.85); g.add(prop);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.9, 0.04), dark); prop.add(blade);
  const wgeo = new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12).rotateZ(Math.PI / 2);
  for (const [n, x, z] of [['wheel_nose', 0, 2.2], ['wheel_left', -1.25, -0.1], ['wheel_right', 1.25, -0.1]]) {
    const w = new THREE.Mesh(wgeo, dark); w.name = n; w.position.set(x, 0.22, z); g.add(w);
  }
  return g;
}
