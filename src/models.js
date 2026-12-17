// models.js — procedural low-poly models for the repo game.
//
// Conventions: Y up, 1 unit = 1 m, ground at y = 0, every vehicle faces +Z and is
// centred on the origin in x/z. Everything is built from boxes, cylinders and a few
// simple extrusions. Geometries and materials are cached/shared wherever the caller
// is not expected to mutate them; materials the caller animates (lights) are created
// per instance so toggling one vehicle's lights does not affect the others.

import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Public data
// ---------------------------------------------------------------------------

export const CAR_MODELS = {
  sedan: { label: 'sedan', length: 4.6, width: 1.8 },
  pickup: { label: 'pickup truck', length: 5.3, width: 2.0 },
  suv: { label: 'SUV', length: 4.8, width: 1.95 },
  coupe: { label: 'sports coupe', length: 4.4, width: 1.85 },
  van: { label: 'minivan', length: 5.0, width: 1.95 },
  hatch: { label: 'hatchback', length: 4.1, width: 1.75 },
};

export const CAR_COLORS = [
  { name: 'White', hex: 0xf2f2ef },
  { name: 'Black', hex: 0x1d1e21 },
  { name: 'Silver', hex: 0xb7bcc2 },
  { name: 'Red', hex: 0xc0262b },
  { name: 'Blue', hex: 0x2f5fbf },
  { name: 'Dark Green', hex: 0x1f4d33 },
  { name: 'Tan', hex: 0xc9b38b },
  { name: 'Gray', hex: 0x6c7076 },
  { name: 'Maroon', hex: 0x6b1e2a },
  { name: 'Yellow', hex: 0xe8c32e },
  { name: 'Navy', hex: 0x1c2a4f },
];

// Per-model shape parameters (internal). All z values are along the car's length
// (front = +L/2). The cabin is a side-profile trapezoid:
//   bottom edge spans cabin.zb0..zb1 at y = bodyTop, top edge spans zt0..zt1 at
//   y = bodyTop + cabin.h.
const MODEL_SPECS = {
  sedan: {
    r: 0.33, bodyBottom: 0.28, bodyTop: 0.88, wheelZ: 1.4,
    cabin: { zb0: -1.35, zb1: 1.0, zt0: -0.95, zt1: 0.35, h: 0.52 },
  },
  hatch: {
    r: 0.32, bodyBottom: 0.28, bodyTop: 0.88, wheelZ: 1.28,
    cabin: { zb0: -1.9, zb1: 0.8, zt0: -1.8, zt1: 0.15, h: 0.56 },
  },
  coupe: {
    r: 0.33, bodyBottom: 0.24, bodyTop: 0.74, wheelZ: 1.35,
    cabin: { zb0: -1.45, zb1: 0.6, zt0: -0.85, zt1: -0.1, h: 0.42 },
    spoiler: true,
  },
  suv: {
    r: 0.4, bodyBottom: 0.4, bodyTop: 1.1, wheelZ: 1.5,
    cabin: { zb0: -2.22, zb1: 1.1, zt0: -2.15, zt1: 0.55, h: 0.68 },
    roofRails: true,
  },
  van: {
    r: 0.36, bodyBottom: 0.32, bodyTop: 1.0, wheelZ: 1.6,
    cabin: { zb0: -2.36, zb1: 1.6, zt0: -2.3, zt1: 0.95, h: 0.88 },
  },
  pickup: {
    r: 0.4, bodyBottom: 0.42, bodyTop: 1.08, wheelZ: 1.75,
    cabin: { zb0: -0.62, zb1: 0.95, zt0: -0.58, zt1: 0.3, h: 0.66 },
    bed: { z0: -2.55, z1: -0.65 }, // open cargo bed region (z0 = rear of body)
  },
};

// ---------------------------------------------------------------------------
// Shared geometry / material caches
// ---------------------------------------------------------------------------

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1); // scaled per mesh
const geoCache = new Map();
const matCache = new Map();

/** Flat-shaded Lambert material, cached per color. Do not mutate the result. */
function solid(hex) {
  const key = 'solid:' + hex;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color: hex, flatShading: true });
    matCache.set(key, m);
  }
  return m;
}

const GLASS = new THREE.MeshLambertMaterial({ color: 0x1a2530, flatShading: true });
const TIRE = solid(0x1b1b1d);
const HUB = solid(0xc3c7cc);
const TRIM = solid(0x2a2c30); // bumpers, grilles, chassis
const CHROME = solid(0x9aa0a6);

/** Per-instance emissive light material (caller may animate emissive / intensity). */
function lightMat(color, emissive, intensity = 1) {
  return new THREE.MeshLambertMaterial({
    color,
    emissive,
    emissiveIntensity: intensity,
    flatShading: true,
  });
}

function cachedGeo(key, build) {
  let g = geoCache.get(key);
  if (!g) {
    g = build();
    geoCache.set(key, g);
  }
  return g;
}

/** Box mesh from the shared unit box, sized (sx,sy,sz) and centred at (x,y,z). */
function box(mat, sx, sy, sz, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(UNIT_BOX, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

/** Box spanning explicit ranges: x centred, y from y0..y1, z from z0..z1. */
function boxSpan(mat, width, y0, y1, z0, z1, x = 0) {
  return box(mat, width, y1 - y0, z1 - z0, x, (y0 + y1) / 2, (z0 + z1) / 2);
}

/** A square beam of given thickness from point a to point b (THREE.Vector3). */
function beam(mat, thickness, a, b) {
  const len = a.distanceTo(b);
  const m = new THREE.Mesh(UNIT_BOX, mat);
  m.scale.set(thickness, thickness, len);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.lookAt(b); // not yet parented, so local == world
  return m;
}

/**
 * Wheel: tire cylinder with its axis along X plus a hubcap child (so the hub spins
 * with it). Rotate wheel.rotation.x to roll it. Bottom touches y = 0.
 */
function makeWheel(r, width, x, z) {
  const tireGeo = cachedGeo(`tire:${r}:${width}`, () =>
    new THREE.CylinderGeometry(r, r, width, 14).rotateZ(Math.PI / 2));
  // 6-sided hubcap so the spin is visible, slightly wider than the tire.
  const hubGeo = cachedGeo(`hub:${r}:${width}`, () =>
    new THREE.CylinderGeometry(r * 0.55, r * 0.55, width + 0.03, 6).rotateZ(Math.PI / 2));
  const wheel = new THREE.Mesh(tireGeo, TIRE);
  wheel.position.set(x, r, z);
  wheel.add(new THREE.Mesh(hubGeo, HUB));
  return wheel;
}

/** Extruded side-profile trapezoid for the glass cabin, centred in x. */
function cabinGeometry(key, c, width) {
  return cachedGeo(`cabin:${key}:${width}`, () => {
    const s = new THREE.Shape();
    s.moveTo(c.zb0, 0);
    s.lineTo(c.zb1, 0);
    s.lineTo(c.zt1, c.h);
    s.lineTo(c.zt0, c.h);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false });
    // Shape X -> world Z, extrude depth (Z) -> world -X; then centre on x.
    g.rotateY(-Math.PI / 2);
    g.translate(width / 2, 0, 0);
    return g;
  });
}

function enableShadows(group) {
  group.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
}

// ---------------------------------------------------------------------------
// License plate texture
// ---------------------------------------------------------------------------

/** White plate, dark text, thin border, small "HOMESTATE" header. 256x128 canvas. */
export function makePlateTexture(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f7f7f2';
  ctx.fillRect(0, 0, 256, 128);
  // Thin dark border.
  ctx.strokeStyle = '#1c2a4f';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 246, 118);

  // State header.
  ctx.fillStyle = '#2f5fbf';
  ctx.font = 'bold 18px Arial, Helvetica, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('HOMESTATE', 128, 24);

  // Plate number, shrunk to fit if needed.
  const str = String(text ?? '').toUpperCase();
  let size = 64;
  ctx.font = `bold ${size}px "Courier New", monospace`;
  while (size > 20 && ctx.measureText(str).width > 228) {
    size -= 4;
    ctx.font = `bold ${size}px "Courier New", monospace`;
  }
  ctx.fillStyle = '#16181c';
  ctx.fillText(str, 128, 78);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const PLATE_GEO = new THREE.PlaneGeometry(0.42, 0.21).rotateY(Math.PI); // faces -Z

function makePlate(text) {
  const mat = new THREE.MeshBasicMaterial({ map: makePlateTexture(text) });
  return new THREE.Mesh(PLATE_GEO, mat);
}

// ---------------------------------------------------------------------------
// Cars
// ---------------------------------------------------------------------------

/**
 * Internal car builder shared by makeCar and makePoliceCar.
 * Returns the group plus some layout numbers useful for decorating it.
 */
function buildCar(modelId, bodyMat, plateText) {
  const id = MODEL_SPECS[modelId] ? modelId : 'sedan';
  const spec = MODEL_SPECS[id];
  const { length: L, width: W } = CAR_MODELS[id];
  const { r, bodyBottom: yb, bodyTop: yt, cabin: c } = spec;

  const g = new THREE.Group();
  g.name = 'car:' + id;

  const bodyW = W - 0.08;
  const zFront = L / 2 - 0.1; // body faces; bumpers stick out 0.1 beyond
  const zRear = -L / 2 + 0.1;

  // --- Body -------------------------------------------------------------
  if (spec.bed) {
    // Pickup: solid body ahead of the bed, open bed behind.
    const { z1 } = spec.bed;
    g.add(boxSpan(bodyMat, bodyW, yb, yt, z1, zFront));
    // Bed floor (low) + side walls + tailgate.
    g.add(boxSpan(bodyMat, bodyW, yb, yb + 0.22, zRear, z1));
    g.add(boxSpan(bodyMat, 0.08, yb, yt, zRear, z1, bodyW / 2 - 0.04));
    g.add(boxSpan(bodyMat, 0.08, yb, yt, zRear, z1, -bodyW / 2 + 0.04));
    g.add(boxSpan(bodyMat, bodyW, yb, yt, zRear, zRear + 0.08));
  } else {
    g.add(boxSpan(bodyMat, bodyW, yb, yt, zRear, zFront));
  }

  // --- Cabin: dark glass trapezoid with a body-colored roof slab -------------
  const glassW = W * 0.84;
  const cabin = new THREE.Mesh(cabinGeometry(id, c, glassW), GLASS);
  cabin.position.y = yt;
  g.add(cabin);
  const roofY = yt + c.h;
  g.add(boxSpan(bodyMat, glassW + 0.05, roofY, roofY + 0.06, c.zt0 - 0.04, c.zt1 + 0.04));

  if (spec.roofRails) {
    for (const sx of [-1, 1]) {
      g.add(boxSpan(TRIM, 0.05, roofY + 0.06, roofY + 0.12, c.zt0 + 0.1, c.zt1 - 0.1,
        sx * (glassW / 2 - 0.08)));
    }
  }
  if (spec.spoiler) {
    g.add(boxSpan(TRIM, bodyW * 0.9, yt + 0.12, yt + 0.17, zRear + 0.02, zRear + 0.3));
  }

  // --- Bumpers & grille --------------------------------------------------
  const bumpTop = yb + 0.18;
  g.add(boxSpan(TRIM, W, yb - 0.02, bumpTop, zFront - 0.05, L / 2));
  g.add(boxSpan(TRIM, W, yb - 0.02, bumpTop, -L / 2, zRear + 0.05));
  const lightY = yt - 0.13;
  g.add(box(TRIM, bodyW * 0.42, 0.16, 0.04, 0, lightY - 0.04, zFront + 0.01));

  // --- Lights (per-instance materials) -------------------------------------
  const headMat = lightMat(0xfff6d8, 0xfff2c0, 0.9);
  const tailMat = lightMat(0x9e1016, 0xff1a1a, 0.35);
  const lx = bodyW / 2 - 0.25;
  const headlights = [];
  const taillights = [];
  for (const sx of [-1, 1]) {
    const h = box(headMat, 0.34, 0.12, 0.05, sx * lx, lightY, zFront + 0.015);
    const t = box(tailMat, 0.32, 0.12, 0.05, sx * lx, lightY, zRear - 0.015);
    headlights.push(h);
    taillights.push(t);
    g.add(h, t);
  }

  // --- Rear license plate ------------------------------------------------
  const plate = makePlate(plateText || '');
  plate.position.set(0, bumpTop + 0.13, zRear - 0.012);
  g.add(plate);

  // --- Wheels ------------------------------------------------------------
  const wheels = [];
  const wx = W / 2 - 0.12;
  for (const z of [spec.wheelZ, -spec.wheelZ]) {
    for (const sx of [-1, 1]) {
      const w = makeWheel(r, 0.24, sx * wx, z);
      wheels.push(w);
      g.add(w);
    }
  }

  g.userData.model = id;
  g.userData.length = L;
  g.userData.width = W;
  g.userData.wheels = wheels;
  g.userData.headlights = headlights;
  g.userData.taillights = taillights;
  g.userData.plate = plate;

  return { group: g, spec, L, W, bodyW, glassW, roofY, zFront, zRear };
}

/**
 * Civilian car. `model` is a CAR_MODELS key (falls back to 'sedan'), `color` a hex
 * number, `plate` a short string shown on the rear plate.
 */
export function makeCar({ model = 'sedan', color = 0xb7bcc2, plate = '' } = {}) {
  const { group } = buildCar(model, solid(color), plate);
  group.userData.color = color;
  enableShadows(group);
  return group;
}

// ---------------------------------------------------------------------------
// Police car
// ---------------------------------------------------------------------------

/** Black & white sedan with a red/blue light bar and push bar. */
export function makePoliceCar() {
  const { group: g, bodyW, glassW, roofY, zFront, spec } = buildCar('sedan', solid(0x15161a), 'PD-' + (100 + Math.floor(Math.random() * 900)));
  const white = solid(0xf4f4f2);
  const { bodyBottom: yb, bodyTop: yt, cabin: c } = spec;

  // White door panels (slightly wider than the black body so they show through).
  g.add(boxSpan(white, bodyW + 0.02, yb + 0.12, yt - 0.02, -1.0, 0.9));
  // White roof slab over the black one.
  g.add(boxSpan(white, glassW + 0.06, roofY + 0.06, roofY + 0.07, c.zt0, c.zt1));

  // Push bar on the front.
  g.add(boxSpan(TRIM, bodyW * 0.7, yb + 0.05, yb + 0.45, zFront + 0.1, zFront + 0.18));

  // Light bar: dark base, two red lenses on +X and two blue lenses on -X.
  const barY = roofY + 0.07;
  const barZ = (c.zt0 + c.zt1) / 2 + 0.1;
  g.add(boxSpan(TRIM, 1.3, barY, barY + 0.06, barZ - 0.14, barZ + 0.14));
  const redMat = lightMat(0xb3141b, 0xff1a1a, 0.15);
  const blueMat = lightMat(0x1a3fb3, 0x2a5cff, 0.15);
  const lightsRed = [];
  const lightsBlue = [];
  for (const i of [0, 1]) {
    const x = 0.17 + i * 0.32;
    const red = box(redMat, 0.3, 0.13, 0.24, x, barY + 0.125, barZ);
    const blue = box(blueMat, 0.3, 0.13, 0.24, -x, barY + 0.125, barZ);
    lightsRed.push(red);
    lightsBlue.push(blue);
    g.add(red, blue);
  }

  g.name = 'police';
  g.userData.lightsRed = lightsRed;
  g.userData.lightsBlue = lightsBlue;
  enableShadows(g);
  return g;
}

// ---------------------------------------------------------------------------
// Tow truck
// ---------------------------------------------------------------------------

/**
 * Wrecker: cab + hood in front, toolbox body behind, and either a boom with a
 * hanging hook ('hook') or a low wheel-lift arm behind the rear bumper ('wheellift').
 */
export function makeTowTruck({ color = 0xf2b134, kind = 'hook' } = {}) {
  const g = new THREE.Group();
  g.name = 'towtruck:' + kind;
  const L = 6.2;
  const W = 2.2;
  const body = solid(color);
  const zF = L / 2; // 3.1
  const zR = -L / 2; // -3.1

  // Chassis rails.
  g.add(boxSpan(TRIM, 1.1, 0.45, 0.78, zR + 0.1, zF - 0.15));

  // Hood + grille + front bumper.
  g.add(boxSpan(body, 2.0, 0.75, 1.38, 1.9, zF - 0.12));
  g.add(box(TRIM, 1.2, 0.42, 0.04, 0, 1.0, zF - 0.1));
  g.add(boxSpan(CHROME, W, 0.42, 0.72, zF - 0.14, zF + 0.06));

  // Cab: lower body, glass band, roof.
  g.add(boxSpan(body, 2.1, 0.75, 1.5, 0.3, 1.95));
  g.add(boxSpan(GLASS, 2.04, 1.5, 2.12, 0.36, 1.92));
  g.add(boxSpan(body, 2.12, 2.12, 2.26, 0.3, 1.97));

  // Rear: low deck between two body-colored toolboxes.
  g.add(boxSpan(TRIM, 1.2, 0.78, 0.86, -2.9, 0.3));
  for (const sx of [-1, 1]) {
    g.add(boxSpan(body, 0.5, 0.72, 1.38, -2.55, 0.25, sx * 0.83));
  }
  // Rear bumper / underlift housing.
  g.add(boxSpan(TRIM, 2.0, 0.42, 0.75, zR, zR + 0.4));

  // Headache rack behind the cab.
  const dark = solid(0x2b2c30);
  for (const sx of [-1, 1]) g.add(boxSpan(dark, 0.1, 0.86, 2.05, 0.08, 0.2, sx * 0.5));
  g.add(boxSpan(dark, 1.1, 1.95, 2.05, 0.08, 0.2));

  // Tow gear.
  if (kind === 'wheellift') {
    // Hydraulic strut down to a low arm that extends behind the bumper.
    g.add(beam(dark, 0.14, new THREE.Vector3(0, 1.15, -2.5), new THREE.Vector3(0, 0.58, -3.35)));
    g.add(boxSpan(dark, 0.26, 0.45, 0.63, zR - 0.1, -3.8));
    g.add(boxSpan(dark, 1.8, 0.45, 0.62, -3.95, -3.75)); // crossbar
    for (const sx of [-1, 1]) {
      // L-shaped wheel forks.
      g.add(boxSpan(TRIM, 0.12, 0.42, 0.56, -4.35, -3.95, sx * 0.62));
      g.add(boxSpan(TRIM, 0.28, 0.42, 0.56, -4.45, -4.33, sx * 0.5));
    }
  } else {
    // Boom rising backward from the deck; cable and hook hang from its tip.
    const tip = new THREE.Vector3(0, 2.4, -3.55);
    g.add(beam(dark, 0.22, new THREE.Vector3(0, 1.2, -0.3), tip));
    g.add(beam(dark, 0.12, new THREE.Vector3(0, 0.9, -1.0), new THREE.Vector3(0, 1.75, -1.9))); // strut
    const cable = new THREE.Mesh(
      cachedGeo('towcable', () => new THREE.CylinderGeometry(0.02, 0.02, 1.35, 5)),
      dark,
    );
    cable.position.set(0, tip.y - 0.675, tip.z);
    g.add(cable);
    const hook = new THREE.Mesh(
      cachedGeo('towhook', () => new THREE.TorusGeometry(0.14, 0.04, 6, 10, Math.PI * 1.4)),
      CHROME,
    );
    hook.rotation.set(0, Math.PI / 2, Math.PI * 0.8);
    hook.position.set(0, tip.y - 1.45, tip.z);
    g.add(hook);
  }

  // Lights (per-instance materials).
  const headMat = lightMat(0xfff6d8, 0xfff2c0, 0.9);
  const tailMat = lightMat(0x9e1016, 0xff1a1a, 0.35);
  const headlights = [];
  const taillights = [];
  for (const sx of [-1, 1]) {
    const h = box(headMat, 0.36, 0.2, 0.05, sx * 0.75, 1.05, zF - 0.09);
    const t = box(tailMat, 0.28, 0.14, 0.05, sx * 0.82, 0.6, zR - 0.02);
    headlights.push(h);
    taillights.push(t);
    g.add(h, t);
  }

  // Amber light bar on the cab roof: dark base plus 4 lenses with own materials.
  g.add(boxSpan(TRIM, 1.5, 2.26, 2.33, 1.0, 1.35));
  const lightbar = [];
  for (let i = 0; i < 4; i++) {
    const m = lightMat(0xd98a12, 0xffa21a, 0.15);
    const lens = box(m, 0.32, 0.14, 0.3, -0.51 + i * 0.34, 2.4, 1.175);
    lightbar.push(lens);
    g.add(lens);
  }

  // Wheels (bigger, on a longer wheelbase).
  const wheels = [];
  const r = 0.48;
  for (const z of [2.2, -1.9]) {
    for (const sx of [-1, 1]) {
      const w = makeWheel(r, 0.32, sx * (W / 2 - 0.16), z);
      wheels.push(w);
      g.add(w);
    }
  }

  // Anchors.
  const hitch = new THREE.Object3D();
  hitch.name = 'hitch';
  hitch.position.set(0, 0.6, -L / 2 - 0.6);
  g.add(hitch);
  const lampAnchor = new THREE.Object3D();
  lampAnchor.name = 'lampAnchor';
  lampAnchor.position.set(0, 1.05, zF + 0.1);
  g.add(lampAnchor);

  g.userData.kind = kind;
  g.userData.length = L;
  g.userData.width = W;
  g.userData.wheels = wheels;
  g.userData.headlights = headlights;
  g.userData.taillights = taillights;
  g.userData.lightbar = lightbar;
  g.userData.hitch = hitch;
  g.userData.lampAnchor = lampAnchor;
  enableShadows(g);
  return g;
}

// ---------------------------------------------------------------------------
// Person
// ---------------------------------------------------------------------------

/**
 * Blocky ~1.8 m person facing +Z. Limbs are pivot groups at hip/shoulder height,
 * so rotating userData.parts.leftLeg.rotation.x swings the leg.
 */
export function makePerson({ shirt = 0x3a6ea5, pants = 0x2b2f3a, skin = 0xd9a77c } = {}) {
  const g = new THREE.Group();
  g.name = 'person';
  const shirtM = solid(shirt);
  const pantsM = solid(pants);
  const skinM = solid(skin);
  const shoeM = solid(0x1e1e1e);

  const hipY = 0.9;
  const shoulderY = 1.46;

  // Legs: pivot at the hip, leg hangs down from it.
  const makeLeg = (sx) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.12, hipY, 0);
    pivot.add(box(pantsM, 0.2, 0.8, 0.22, 0, -0.4, 0));
    pivot.add(box(shoeM, 0.21, 0.1, 0.3, 0, -0.85, 0.04));
    g.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(1); // character's left is +X when facing +Z
  const rightLeg = makeLeg(-1);

  // Torso and head.
  g.add(box(shirtM, 0.5, 0.62, 0.28, 0, hipY + 0.31, 0));
  g.add(box(skinM, 0.1, 0.06, 0.1, 0, shoulderY + 0.07, 0)); // neck
  g.add(box(skinM, 0.26, 0.26, 0.26, 0, 1.67, 0));

  // Arms: pivot at the shoulder.
  const makeArm = (sx) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.33, shoulderY, 0);
    pivot.add(box(shirtM, 0.14, 0.5, 0.16, 0, -0.25, 0));
    pivot.add(box(skinM, 0.12, 0.14, 0.13, 0, -0.57, 0));
    g.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(1);
  const rightArm = makeArm(-1);

  g.userData.parts = { leftLeg, rightLeg, leftArm, rightArm };
  enableShadows(g);
  return g;
}

// ---------------------------------------------------------------------------
// Objective marker
// ---------------------------------------------------------------------------

const RING_GEO = new THREE.RingGeometry(1.95, 2.2, 48).rotateX(-Math.PI / 2);
const DIAMOND_GEO = new THREE.OctahedronGeometry(0.45, 0);

/**
 * Ground ring (radius ~2.2) plus a slim diamond floating ~3 m up.
 * Animate userData.icon (bob / rotate.y) and userData.ring (pulse scale/opacity).
 */
export function makeMarker(color = 0x37d67a) {
  const g = new THREE.Group();
  g.name = 'marker';

  const ringMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(RING_GEO, ringMat);
  ring.position.y = 0.04;
  ring.renderOrder = 1;
  g.add(ring);

  const iconMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 });
  const icon = new THREE.Group();
  icon.position.y = 3;
  const diamond = new THREE.Mesh(DIAMOND_GEO, iconMat);
  diamond.scale.set(0.7, 1.5, 0.7);
  icon.add(diamond);
  g.add(icon);

  g.userData.ring = ring;
  g.userData.icon = icon;
  return g;
}
