// airstripmodels.js — procedural low-poly props for the rural airstrip site.
//
// Conventions (same as models.js): Y up, 1 unit = 1 m, ground at y = 0. Every builder
// returns a THREE.Group centred on its own origin; the doc comment says which way it
// faces. Materials and geometries are cached and shared: do not mutate them. Things a
// caller animates (doors, windsock, beacon) hang off `group.userData` as functions.
//
// Night-friendly: every light fixture uses an emissive material bright enough to pass
// the game's night bloom threshold (0.8), so lights glow without real THREE.Lights.
// setAirfieldLights(on) switches all runway/taxiway/building lights at once (the
// pilot-controlled lighting at small fields: off until someone keys the radio).
//
// Textured materials carry userData.worldUV (meters per tile) like world.js, so
// bake.js can merge them, and they also have correct UVs if they are not baked.
//
// Builders:
//   makeRunway({ length, width, ends })       along Z, centred; ends[0] painted at -Z
//   makeTaxiway({ length, width, holdShort })  from z = 0 to z = +length
//   makeApron({ width, depth })                 concrete pad, centred
//   makeTHangarRow({ units })                   doors face +Z; userData.setDoor(i, t)
//   makeHangar({ width, depth, height })        doors face +Z; userData.setDoors(t)
//   makeFBO({ sign })                           door faces +Z
//   makeFuelPump()                              pump faces +Z, tank behind it (-Z)
//   makeWindsock()                              userData.setWind(fromYaw, speed01), update(t)
//   makeTieDown()                               painted T + three rings, nose toward +Z
//   makeBeacon()                                rotating green/white beacon, update(t)
//   makeLightRow(points, color)                 instanced edge-light fixtures
//   makeAirstrip(opts)                          a complete sample field (used by airstrip-test.html)

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// Caches and shared materials
// ---------------------------------------------------------------------------

const matCache = new Map();
const geoCache = new Map();
const texCache = new Map();
const texLoader = new THREE.TextureLoader();

function cached(map, key, make) {
  let v = map.get(key);
  if (!v) { v = make(); map.set(key, v); }
  return v;
}

/** CC0 PBR set from public/textures/<name>/ (diff/nor/rough), shared between materials. */
function texSet(name) {
  return cached(texCache, name, () => {
    const load = (f, srgb) => {
      const t = texLoader.load(`/textures/${name}/${f}.jpg`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    return { map: load('diff', true), normalMap: load('nor'), roughnessMap: load('rough') };
  });
}

/** Textured material; `tile` = meters per texture repeat. */
function pbr(name, tile, color = 0xffffff, extra = {}) {
  return cached(matCache, `pbr:${name}:${tile}:${color}`, () => {
    const m = new THREE.MeshStandardMaterial({ ...texSet(name), color, roughness: 1, metalness: 0, ...extra });
    m.userData.worldUV = tile;
    return m;
  });
}

function flat(color, roughness = 0.8, metalness = 0) {
  return cached(matCache, `flat:${color}:${roughness}:${metalness}`, () =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness }));
}

/** Painted markings: drawn just above the surface they sit on. */
function paint(color) {
  return cached(matCache, `paint:${color}`, () => new THREE.MeshStandardMaterial({
    color, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
}

// Light materials are registered so setAirfieldLights can switch them all.
const LIGHT_MATS = new Set();
let lightsOn = true;
function lightMat(color, intensity = 2.5) {
  return cached(matCache, `light:${color}:${intensity}`, () => {
    const m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.4 });
    m.userData.onIntensity = intensity;
    if (!lightsOn) m.emissiveIntensity = 0;
    LIGHT_MATS.add(m);
    return m;
  });
}

/** Turn every airfield light (edge lights, building lights, windows, beacon) on or off. */
export function setAirfieldLights(on) {
  lightsOn = !!on;
  for (const m of LIGHT_MATS) m.emissiveIntensity = lightsOn ? m.userData.onIntensity : 0;
}

export const LIGHT_COLORS = {
  runway: 0xfff2c8,   // runway edge (white/amber)
  taxi: 0x3b6cff,     // taxiway edge (blue)
  threshold: 0x34ff6a, // runway ends (green)
  red: 0xff3020,
  warm: 0xffc070,     // wall packs, windows
};

/** Corrugated sheet-metal texture (procedural, shared). */
function corrugatedTex() {
  return cached(texCache, 'corrugated', () => {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 4;
    const ctx = c.getContext('2d');
    for (let x = 0; x < 64; x++) {
      const v = 0.78 + 0.22 * Math.sin((x / 64) * Math.PI * 2 * 4);
      const g = Math.round(255 * v);
      ctx.fillStyle = `rgb(${g},${g},${g})`;
      ctx.fillRect(x, 0, 1, 4);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Sheet metal (siding/roofs/doors) with ribs every 0.25 m. */
function metal(color) {
  return cached(matCache, `metal:${color}`, () => {
    const m = new THREE.MeshStandardMaterial({ color, map: corrugatedTex(), roughness: 0.55, metalness: 0.35 });
    m.userData.tile = 1; // UV scale handled in boxGeo (not baked with worldUV: ribs must run one way)
    return m;
  });
}

/** Text on a transparent canvas, for signs and runway numbers. */
function textTex(text, { w = 256, h = 64, font = 'bold 44px Arial, Helvetica, sans-serif', fg = '#ffffff', bg = null } = {}) {
  return cached(texCache, `text:${text}:${w}:${h}:${font}:${fg}:${bg}`, () => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); }
    ctx.fillStyle = fg;
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 2);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  });
}

function textMat(text, opts = {}, emissive = false) {
  return cached(matCache, `textmat:${text}:${JSON.stringify(opts)}:${emissive}`, () => {
    const map = textTex(text, opts);
    const m = new THREE.MeshStandardMaterial({
      map, transparent: !opts.bg, alphaTest: opts.bg ? 0 : 0.3, roughness: 0.9,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      ...(emissive ? { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.6 } : {}),
    });
    return m;
  });
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

/** Box geometry whose UVs repeat every `tile` meters (ribs/planks keep their size). */
function boxGeo(w, h, d, tile) {
  return cached(geoCache, `box:${w}:${h}:${d}:${tile}`, () => {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    // face order: +x, -x, +y, -y, +z, -z (4 verts each); [u extent, v extent]
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
    }
    return g;
  });
}

/** Box mesh sized (w,h,d) with its centre at (x,y,z). Textured materials get tiled UVs. */
function blk(mat, w, h, d, x = 0, y = 0, z = 0) {
  const tile = mat.userData.worldUV || mat.userData.tile;
  const m = tile ? new THREE.Mesh(boxGeo(w, h, d, tile), mat) : new THREE.Mesh(UNIT_BOX, mat);
  if (!tile) m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** Box resting on y0 (bottom face at y0). */
function blkOn(mat, w, h, d, x, y0, z) { return blk(mat, w, h, d, x, y0 + h / 2, z); }

/** Flat horizontal strip (w along X, l along Z) at height y, UVs tiled in meters. */
function strip(mat, w, l, x = 0, y = 0, z = 0) {
  const tile = mat.userData.worldUV || 0;
  const g = cached(geoCache, `strip:${w}:${l}:${tile}`, () => {
    const p = new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2);
    if (tile) {
      const uv = p.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / tile, uv.getY(i) * l / tile);
    }
    return p;
  });
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.receiveShadow = true;
  return m;
}

/** One mesh from many painted rectangles [{x, z, w, l}] at height y (one draw call). */
function paintRects(mat, rects, y) {
  if (!rects.length) return new THREE.Group();
  const geos = rects.map((r) => new THREE.PlaneGeometry(r.w, r.l).rotateX(-Math.PI / 2).translate(r.x, y, r.z));
  const m = new THREE.Mesh(mergeGeometries(geos), mat);
  m.receiveShadow = true;
  return m;
}

function cyl(mat, rTop, rBot, h, seg = 10) {
  const g = cached(geoCache, `cyl:${rTop}:${rBot}:${h}:${seg}`, () => new THREE.CylinderGeometry(rTop, rBot, h, seg));
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** Vertical sign/label plane facing +Z. */
function label(text, w, h, opts = {}, emissive = false) {
  const g = cached(geoCache, `plane:${w}:${h}`, () => new THREE.PlaneGeometry(w, h));
  return new THREE.Mesh(g, textMat(text, opts, emissive));
}

// Shared palette
const C = {
  asphalt: 0x8d8d8a,
  taxiAsphalt: 0x7d7d7a,
  shoulder: 0xa89a80,
  concrete: 0xc9c7c0,
  white: 0xecebe4,
  yellow: 0xe0b21c,
  steel: 0x5a5e63,
  darkSteel: 0x2c2f33,
  hangar: 0xaeb3b5,
  tHangar: 0xb9a98a,   // faded tan
  trim: 0x6e2a24,      // barn red trim
  door: 0xd6d6cf,
  roof: 0x7c8287,
  interior: 0x2a2b2d,
  orange: 0xf06a14,
};

// ---------------------------------------------------------------------------
// Light fixtures
// ---------------------------------------------------------------------------

const FIXTURE_POLE = new THREE.CylinderGeometry(0.035, 0.045, 0.34, 6).translate(0, 0.17, 0);
const FIXTURE_GLOBE = new THREE.CylinderGeometry(0.075, 0.09, 0.16, 8).translate(0, 0.42, 0);

/**
 * Edge-light fixtures at the given ground points ([x, z] pairs or Vector3s), one
 * instanced draw call for the poles and one for the globes.
 */
export function makeLightRow(points, color = LIGHT_COLORS.runway) {
  const g = new THREE.Group();
  g.name = 'lightRow';
  const n = points.length;
  if (!n) return g;
  const poles = new THREE.InstancedMesh(FIXTURE_POLE, flat(0xd9c22e, 0.7), n);
  const globes = new THREE.InstancedMesh(FIXTURE_GLOBE, lightMat(color), n);
  const m = new THREE.Matrix4();
  points.forEach((p, i) => {
    const x = Array.isArray(p) ? p[0] : p.x, z = Array.isArray(p) ? p[1] : p.z;
    m.makeTranslation(x, 0, z);
    poles.setMatrixAt(i, m);
    globes.setMatrixAt(i, m);
  });
  g.add(poles, globes);
  return g;
}

/** Wall-pack lamp facing +Z (a small box with a glowing lens). */
function wallPack() {
  const g = new THREE.Group();
  g.add(blk(flat(C.darkSteel), 0.36, 0.26, 0.2, 0, 0, 0.1));
  const lens = blk(lightMat(LIGHT_COLORS.warm, 3), 0.28, 0.06, 0.16, 0, -0.14, 0.12);
  lens.castShadow = false;
  g.add(lens);
  return g;
}

// ---------------------------------------------------------------------------
// Runway, taxiway, apron
// ---------------------------------------------------------------------------

/**
 * Paved runway along Z, centred on the origin, surface at y ≈ 0.03.
 * `ends` are the painted runway numbers: ends[0] at the -Z end (read by a pilot landing
 * toward +Z), ends[1] at the +Z end. Includes gravel shoulders, threshold bars,
 * numbers, centreline dashes, edge lights (white) and threshold lights (green).
 * userData: { length, width, thresholds: { a: Vector3, b: Vector3 } }
 */
export function makeRunway({ length = 900, width = 18, ends = ['9', '27'], lights = true } = {}) {
  const g = new THREE.Group();
  g.name = 'runway';
  const L = length, W = width, hl = L / 2;

  g.add(strip(pbr('gravel_road', 4, C.shoulder), W + 6, L + 12, 0, 0.012, 0));
  g.add(strip(pbr('asphalt_02', 5, C.asphalt), W, L, 0, 0.03, 0));

  // Markings (white): threshold bars, centreline, plus the numbers.
  const yP = 0.035;
  const rects = [];
  const barW = 1.8, barL = 30, barStart = 6;
  const nBars = Math.max(2, Math.floor(W / 4.5)) & ~1; // even, split around the centreline
  for (const s of [-1, 1]) { // -1 = -Z end, +1 = +Z end
    const zBar = s * (hl - barStart - barL / 2);
    for (let i = 0; i < nBars / 2; i++) {
      const off = 2.2 + i * (barW + 1.6) + barW / 2;
      rects.push({ x: off, z: zBar, w: barW, l: barL }, { x: -off, z: zBar, w: barW, l: barL });
    }
    rects.push({ x: 0, z: s * (hl - 0.6), w: W - 1, l: 1.2 }); // threshold line across
  }
  const numLen = 18, numStart = barStart + barL + 6;
  const dashStart = numStart + numLen + 12;
  for (let z = -hl + dashStart; z + 30 <= hl - dashStart; z += 50) rects.push({ x: 0, z: z + 15, w: 0.45, l: 30 });
  g.add(paintRects(paint(C.white), rects, yP));

  const numW = Math.min(W * 0.55, 10);
  ends.forEach((txt, i) => {
    if (!txt) return;
    const mat = textMat(String(txt), { w: 256, h: 512, font: 'bold 400px "Arial Narrow", Arial, sans-serif' });
    const geo = cached(geoCache, `num:${numW}:${numLen}`, () => new THREE.PlaneGeometry(numW, numLen).rotateX(-Math.PI / 2));
    const m = new THREE.Mesh(geo, mat);
    const s = i === 0 ? -1 : 1;
    m.position.set(0, yP, s * (hl - numStart - numLen / 2));
    // End 0 is read looking toward +Z: rotate so the text's top points +Z.
    if (i === 0) m.rotation.y = Math.PI;
    m.receiveShadow = true;
    g.add(m);
  });

  if (lights) {
    const edge = [], thr = [];
    const n = Math.max(2, Math.round(L / 60));
    for (let i = 0; i <= n; i++) {
      const z = -hl + (L * i) / n;
      edge.push([W / 2 + 1, z], [-W / 2 - 1, z]);
    }
    for (const s of [-1, 1]) for (let x = -W / 2; x <= W / 2 + 0.01; x += W / 5) thr.push([x, s * (hl + 1.5)]);
    g.add(makeLightRow(edge, LIGHT_COLORS.runway), makeLightRow(thr, LIGHT_COLORS.threshold));
  }

  g.userData = {
    length: L, width: W,
    thresholds: { a: new THREE.Vector3(0, 0, -hl), b: new THREE.Vector3(0, 0, hl) },
  };
  return g;
}

/**
 * Taxiway from z = 0 to z = +length, centred on x = 0, with a yellow centreline, blue
 * edge lights and (optionally) a hold-short line near z = 0 (where it meets the runway).
 */
export function makeTaxiway({ length = 60, width = 8, holdShort = true, lights = true } = {}) {
  const g = new THREE.Group();
  g.name = 'taxiway';
  g.add(strip(pbr('gravel_road', 4, C.shoulder), width + 3, length, 0, 0.01, length / 2));
  g.add(strip(pbr('asphalt_02', 5, C.taxiAsphalt), width, length, 0, 0.028, length / 2));
  const rects = [{ x: 0, z: length / 2, w: 0.3, l: length }];
  if (holdShort) {
    const z0 = 9; // a few metres off the runway edge
    rects.push({ x: 0, z: z0, w: width - 0.6, l: 0.3 }, { x: 0, z: z0 + 0.6, w: width - 0.6, l: 0.3 });
    for (let x = -width / 2 + 0.8; x < width / 2 - 0.5; x += 1.6) {
      rects.push({ x, z: z0 + 1.5, w: 0.3, l: 0.9 }, { x, z: z0 + 2.4, w: 0.3, l: 0.9 });
    }
  }
  g.add(paintRects(paint(C.yellow), rects, 0.033));
  if (lights) {
    const pts = [];
    for (let z = 6; z <= length - 2; z += 25) pts.push([width / 2 + 0.8, z], [-width / 2 - 0.8, z]);
    g.add(makeLightRow(pts, LIGHT_COLORS.taxi));
  }
  g.userData = { length, width };
  return g;
}

/** Concrete apron centred on the origin, surface at y ≈ 0.03. */
export function makeApron({ width = 90, depth = 60 } = {}) {
  const g = new THREE.Group();
  g.name = 'apron';
  g.add(strip(pbr('concrete_pavement', 3, C.concrete), width, depth, 0, 0.025, 0));
  return g;
}

/**
 * Tie-down spot: yellow painted T (nose toward +Z) and three anchor rings (wings at
 * x = ±span/2, tail behind). userData.anchors: { left, right, tail } (local Vector3s);
 * userData.spot = where the main wheels go.
 */
export function makeTieDown({ span = 10 } = {}) {
  const g = new THREE.Group();
  g.name = 'tieDown';
  const y = 0.034;
  g.add(paintRects(paint(C.yellow), [
    { x: 0, z: 0, w: span * 0.8, l: 0.25 },
    { x: 0, z: -3.4, w: 0.25, l: 6.8 },
  ], y));
  const ringGeo = cached(geoCache, 'ring', () => new THREE.TorusGeometry(0.09, 0.022, 5, 10).rotateY(Math.PI / 2).translate(0, 0.1, 0));
  const baseGeo = cached(geoCache, 'ringBase', () => new THREE.CylinderGeometry(0.12, 0.12, 0.03, 8).translate(0, 0.015, 0));
  const anchors = { left: new THREE.Vector3(-span / 2, 0, -0.4), right: new THREE.Vector3(span / 2, 0, -0.4), tail: new THREE.Vector3(0, 0, -6.8) };
  for (const [k, p] of Object.entries(anchors)) {
    const base = new THREE.Mesh(baseGeo, flat(C.steel, 0.6, 0.4));
    const ring = new THREE.Mesh(ringGeo, flat(C.steel, 0.4, 0.7));
    base.position.copy(p); ring.position.copy(p);
    base.name = ring.name = 'anchor_' + k;
    g.add(base, ring);
  }
  g.userData = { anchors, spot: new THREE.Vector3(0, 0, -1.2) };
  return g;
}

// ---------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------

/**
 * Row of T-hangar bays along X, doors facing +Z, footprint `units * bayW` by `depth`.
 * Each bay has a top-hinged door that swings up and out ("bifold" style).
 * userData: { doors: [pivot Object3D], setDoor(i, t 0..1), bays: [{ center, doorZ, label }],
 *             colliders: [{minX,maxX,minZ,maxZ}] (local, walls only), lightSpots: [Vector3] }
 */
export function makeTHangarRow({ units = 6, bayW = 13, depth = 10, height = 4.4, doorH = 3.4, prefix = 'A', color = C.tHangar } = {}) {
  const g = new THREE.Group();
  g.name = 'tHangarRow';
  const W = units * bayW, hw = W / 2, hd = depth / 2, t = 0.15;
  const wall = metal(color), roofM = metal(C.roof), doorM = metal(C.door), trimM = flat(C.trim, 0.7);
  const inside = flat(C.interior, 0.95);

  g.add(strip(pbr('concrete_pavement', 3, C.concrete), W, depth, 0, 0.02, 0)); // floor slab
  g.add(blkOn(wall, W, height, t, 0, 0, -hd + t / 2));                       // back wall
  for (let i = 0; i <= units; i++) {                                           // end + party walls
    const x = -hw + i * bayW;
    g.add(blkOn(i === 0 || i === units ? wall : inside, t, height, depth, x + (i === 0 ? t / 2 : i === units ? -t / 2 : 0), 0, 0));
  }
  // Roof: low single slope, higher at the door side, slight overhang.
  const roof = blk(roofM, W + 0.6, 0.12, depth + 1.0, 0, height + 0.25, 0.2);
  roof.rotation.x = -0.05;
  g.add(roof);
  g.add(blkOn(wall, W, height - doorH, t, 0, doorH, hd - t / 2));            // header over doors
  g.add(blkOn(trimM, W + 0.1, 0.18, 0.12, 0, height - 0.1, hd + 0.02));       // fascia trim
  g.add(blk(inside, W, 0.05, depth, 0, height - 0.02, 0));                     // ceiling (dark inside)

  const doors = [], bays = [], lightSpots = [];
  const doorGeoW = bayW - 0.3;
  for (let i = 0; i < units; i++) {
    const cx = -hw + bayW * (i + 0.5);
    // Door: pivot along the top edge; the panel hangs down from it.
    const pivot = new THREE.Object3D();
    pivot.name = `door_${i}`;
    pivot.position.set(cx, doorH, hd - 0.05);
    const panel = blk(doorM, doorGeoW, doorH - 0.04, 0.08, 0, -doorH / 2, 0);
    panel.name = `doorPanel_${i}`;
    pivot.add(panel);
    pivot.add(blk(trimM, doorGeoW, 0.14, 0.1, 0, -doorH + 0.1, 0.01));       // bottom rail
    g.add(pivot);
    doors.push(pivot);

    const name = `${prefix}${i + 1}`;
    const lab = label(name, 1.2, 0.6, { w: 128, h: 64, font: 'bold 44px Arial, sans-serif', fg: '#1d1d1d', bg: '#e9e3d0' });
    lab.position.set(cx, doorH + (height - doorH) / 2, hd + 0.01);
    g.add(lab);
    const lamp = wallPack();
    lamp.position.set(cx + bayW * 0.3, doorH + 0.45, hd);
    g.add(lamp);
    lightSpots.push(new THREE.Vector3(cx + bayW * 0.3, doorH + 0.3, hd + 0.3));
    bays.push({ center: new THREE.Vector3(cx, 0, 0), doorZ: hd, label: name });
  }

  const setDoor = (i, tt) => {
    const d = doors[i];
    if (d) d.rotation.x = -THREE.MathUtils.clamp(tt, 0, 1) * 1.4; // swings up and out toward +Z
  };
  const colliders = [{ minX: -hw, maxX: hw, minZ: -hd, maxZ: -hd + t }];
  for (let i = 0; i <= units; i++) { const x = -hw + i * bayW; colliders.push({ minX: x - t, maxX: x + t, minZ: -hd, maxZ: hd }); }
  g.userData = { doors, setDoor, bays, colliders, lightSpots, width: W, depth };
  return g;
}

/**
 * Large maintenance/storage hangar, doors facing +Z. Two sliding door leaves run on a
 * track and stack past the side walls when open. A dim interior light (THREE.PointLight,
 * no shadows) shows the inside when the doors open.
 * userData: { setDoors(t 0..1), doors: [left, right], interiorLight, colliders, lightSpots, doorWidth }
 */
export function makeHangar({ width = 26, depth = 22, height = 7.5, doorH = 6, sign = 'HANGAR 1', interiorLight = true } = {}) {
  const g = new THREE.Group();
  g.name = 'hangar';
  const hw = width / 2, hd = depth / 2, t = 0.2;
  const wall = metal(C.hangar), roofM = metal(C.roof), doorM = metal(C.door), trimM = flat(C.trim, 0.7);
  const inside = flat(0x3a3c3f, 0.95);

  g.add(strip(pbr('concrete_pavement', 3, C.concrete), width, depth, 0, 0.02, 0));
  g.add(blkOn(wall, width, height, t, 0, 0, -hd + t / 2));
  g.add(blkOn(wall, t, height, depth, -hw + t / 2, 0, 0));
  g.add(blkOn(wall, t, height, depth, hw - t / 2, 0, 0));
  g.add(blkOn(wall, width, height - doorH, t, 0, doorH, hd - t / 2)); // header
  g.add(blk(inside, width - 0.4, 0.05, depth - 0.4, 0, height - 0.05, 0));

  // Low gable roof: two sloped slabs plus gable triangles.
  const rise = 1.6, run = hw + 0.4;
  const slope = Math.atan2(rise, run), slabW = Math.hypot(run, rise);
  for (const s of [-1, 1]) {
    const slab = blk(roofM, slabW, 0.15, depth + 0.8, s * run / 2, height + rise / 2, 0);
    slab.rotation.z = -s * slope;
    g.add(slab);
  }
  const gable = cached(geoCache, `gable:${width}:${rise}`, () => {
    const sh = new THREE.Shape();
    sh.moveTo(-hw, 0); sh.lineTo(hw, 0); sh.lineTo(0, rise); sh.closePath();
    return new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false });
  });
  for (const z of [-hd, hd - t]) {
    const m = new THREE.Mesh(gable, wall);
    m.position.set(0, height, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  g.add(blkOn(trimM, width + 0.2, 0.2, 0.15, 0, height - 0.15, hd + 0.03));

  // Door track (extends past both walls) and two leaves.
  const doorWidth = width - 0.6, leafW = doorWidth / 2;
  const trackHalf = hw + leafW + 0.3;
  g.add(blkOn(flat(C.darkSteel, 0.5, 0.6), trackHalf * 2, 0.15, 0.2, 0, doorH, hd + 0.25));
  for (const s of [-1, 1]) g.add(blkOn(flat(C.darkSteel, 0.5, 0.6), 0.25, doorH + 0.15, 0.25, s * trackHalf, 0, hd + 0.25)); // track end posts
  const doors = [-1, 1].map((s) => {
    const leaf = new THREE.Group();
    leaf.name = s < 0 ? 'doorLeft' : 'doorRight';
    leaf.add(blkOn(doorM, leafW, doorH - 0.05, 0.12, 0, 0.02, 0));
    leaf.add(blkOn(trimM, leafW, 0.25, 0.14, 0, 0.02, 0.01));
    leaf.position.set(s * leafW / 2, 0, hd + 0.2);
    leaf.userData.closedX = s * leafW / 2;
    leaf.userData.openX = s * (hw + leafW / 2 + 0.2);
    g.add(leaf);
    return leaf;
  });
  const setDoors = (tt) => {
    const k = THREE.MathUtils.clamp(tt, 0, 1);
    for (const d of doors) d.position.x = THREE.MathUtils.lerp(d.userData.closedX, d.userData.openX, k);
  };

  const s = label(sign, 6, 1.2, { w: 512, h: 96, font: 'bold 64px Arial, sans-serif', fg: '#f4f1e6', bg: '#6e2a24' });
  s.position.set(0, doorH + (height - doorH) / 2, hd + 0.02);
  g.add(s);

  // Side office door + wall pack (+X wall), wall packs either side of the main doors.
  const office = blkOn(flat(0x4a5560, 0.7), 0.1, 2.1, 1.0, hw + 0.03, 0, hd - 4);
  g.add(office);
  const lightSpots = [];
  for (const [x, y, z, ry] of [[hw + 0.05, 2.6, hd - 4, Math.PI / 2], [-hw + 1.2, doorH + 0.6, hd, 0], [hw - 1.2, doorH + 0.6, hd, 0]]) {
    const lamp = wallPack();
    lamp.position.set(x, y, z);
    lamp.rotation.y = ry;
    g.add(lamp);
    lightSpots.push(new THREE.Vector3(x, y - 0.2, z));
  }

  // Interior: ceiling light panels (emissive) + an optional point light.
  const panelM = lightMat(0xdfe8ff, 1.6);
  for (const x of [-hw / 2, hw / 2]) for (const z of [-hd / 2, hd / 4]) {
    const p = blk(panelM, 2.4, 0.06, 0.5, x, height - 0.12, z);
    p.castShadow = false;
    g.add(p);
  }
  let light = null;
  if (interiorLight) {
    light = new THREE.PointLight(0xdfe8ff, 60, depth * 1.6, 1.6);
    light.position.set(0, height - 1, 0);
    g.add(light);
  }

  const colliders = [
    { minX: -hw, maxX: hw, minZ: -hd, maxZ: -hd + t },
    { minX: -hw, maxX: -hw + t, minZ: -hd, maxZ: hd },
    { minX: hw - t, maxX: hw, minZ: -hd, maxZ: hd },
  ];
  g.userData = { setDoors, doors, interiorLight: light, colliders, lightSpots, doorWidth, width, depth };
  return g;
}

/**
 * FBO / pilot shack: small wood-sided building with a gable roof, door and windows
 * facing +Z, lit windows, porch light and a sign. userData: { colliders, door (mesh), lightSpots }
 */
export function makeFBO({ sign = 'PILOT LOUNGE · FUEL', width = 9, depth = 6, height = 3 } = {}) {
  const g = new THREE.Group();
  g.name = 'fbo';
  const hw = width / 2, hd = depth / 2;
  const wood = pbr('weathered_plank_siding', 2.5, 0xc8b8a0);
  g.add(blkOn(flat(0x8a8780, 0.9), width + 0.4, 0.25, depth + 0.4, 0, 0, 0)); // footing
  g.add(blkOn(wood, width, height, depth, 0, 0.25, 0));
  // Roof (shingles), ridge along X.
  const rise = 1.3, run = hd + 0.5, slope = Math.atan2(rise, run), slabW = Math.hypot(run, rise);
  const roofM = pbr('roof', 2, 0x7a6e66);
  for (const s of [-1, 1]) {
    const slab = blk(roofM, width + 0.8, 0.14, slabW, 0, 0.25 + height + rise / 2, s * run / 2);
    slab.rotation.x = s * slope;
    g.add(slab);
  }
  const gable = cached(geoCache, `fbogable:${depth}:${rise}`, () => {
    const sh = new THREE.Shape();
    sh.moveTo(-hd, 0); sh.lineTo(hd, 0); sh.lineTo(0, rise); sh.closePath();
    return new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: false }).rotateY(Math.PI / 2);
  });
  for (const x of [-hw, hw - 0.1]) {
    const m = new THREE.Mesh(gable, flat(0xb9a58a, 0.9));
    m.position.set(x, 0.25 + height, 0);
    m.castShadow = true;
    g.add(m);
  }
  // Door, windows (glowing at night), porch.
  const trimM = flat(C.trim, 0.7);
  const door = blkOn(flat(0x5b3a2a, 0.8), 1.0, 2.1, 0.08, -hw + 2, 0.25, hd + 0.03);
  door.name = 'door';
  g.add(door);
  const winM = lightMat(LIGHT_COLORS.warm, 0.9);
  for (const x of [0.6, hw - 1.6]) {
    g.add(blk(trimM, 1.5, 1.1, 0.06, x, 1.75, hd + 0.03));
    const w = blk(winM, 1.3, 0.9, 0.06, x, 1.75, hd + 0.05);
    w.castShadow = false;
    g.add(w);
  }
  const sideWin = blk(winM, 0.06, 0.9, 1.3, -hw - 0.03, 1.75, -0.6); sideWin.castShadow = false; g.add(sideWin);
  g.add(blkOn(pbr('weathered_plank_siding', 2.5, 0x9b8a72), width * 0.55, 0.2, 2, -hw + width * 0.275, 0, hd + 1.2)); // porch deck
  g.add(blkOn(flat(0x9b8a72), 0.12, 0.85, 0.12, -hw + width * 0.55 - 0.1, 0.2, hd + 2.1));
  const s = label(sign, 4.4, 0.55, { w: 512, h: 64, font: 'bold 38px Arial, sans-serif', fg: '#f4f1e6', bg: '#24384f' });
  s.position.set(0.8, 0.25 + height - 0.4, hd + 0.04);
  g.add(s);
  const lamp = wallPack();
  lamp.position.set(-hw + 2, 2.75, hd);
  g.add(lamp);
  // A bench by the door and a flag-less pole would be next; kept minimal.
  g.add(blkOn(flat(0x6b5a48), 1.6, 0.45, 0.45, -hw + 3.6, 0.2, hd + 0.6));
  g.userData = {
    door,
    colliders: [{ minX: -hw, maxX: hw, minZ: -hd, maxZ: hd }],
    lightSpots: [new THREE.Vector3(-hw + 2, 2.5, hd + 0.3)],
    width, depth,
  };
  return g;
}

/**
 * Self-serve fuel station: concrete pad, pump cabinet with hose (faces +Z), and an
 * above-ground tank with a containment curb behind it (-Z). userData: { pumpSpot
 * (where a plane's wing should stop, local), colliders, lightSpots }
 */
export function makeFuelPump({ grade = '100LL' } = {}) {
  const g = new THREE.Group();
  g.name = 'fuelPump';
  g.add(strip(pbr('concrete_pavement', 3, 0xd4d2cb), 10, 12, 0, 0.03, -2));
  // Pump cabinet + island.
  g.add(blkOn(flat(0xb9b6ae, 0.9), 2.2, 0.2, 1.2, 0, 0, 0));
  const cab = blkOn(flat(0xc23a2a, 0.55, 0.1), 0.9, 1.6, 0.6, 0, 0.2, 0);
  cab.name = 'pump';
  g.add(cab);
  g.add(blkOn(flat(0xeeeeea, 0.6), 0.92, 0.35, 0.62, 0, 1.45, 0));
  const face = label(grade, 0.7, 0.28, { w: 128, h: 48, font: 'bold 34px Arial, sans-serif', fg: '#c23a2a', bg: '#f2f2ee' }, true);
  face.position.set(0, 1.62, 0.32);
  g.add(face);
  const screen = blk(lightMat(0x9fe0ff, 1.2), 0.4, 0.22, 0.02, 0, 1.2, 0.31);
  screen.castShadow = false;
  g.add(screen);
  // Hose reel on the side + hose drooping to the nozzle holster.
  const reel = cyl(flat(0x222222, 0.7), 0.32, 0.32, 0.18, 12);
  reel.rotation.z = Math.PI / 2;
  reel.position.set(0.58, 1.0, 0);
  g.add(reel);
  const hose = new THREE.Mesh(
    cached(geoCache, 'hose', () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.66, 0.75, 0.05), new THREE.Vector3(0.85, 0.35, 0.3),
      new THREE.Vector3(0.7, 0.25, 0.45), new THREE.Vector3(0.48, 0.9, 0.33),
    ]), 16, 0.025, 5)),
    flat(0x151515, 0.8));
  hose.castShadow = true;
  g.add(hose);
  // Bollards.
  for (const x of [-1.2, 1.2]) {
    const b = cyl(flat(C.yellow, 0.6), 0.1, 0.1, 1.0, 8);
    b.position.set(x, 0.5, 0.75);
    g.add(b);
  }
  // Tank on saddles inside a low curb.
  const tz = -5.5;
  const curbM = flat(0xa9a7a0, 0.95);
  g.add(blkOn(curbM, 6.4, 0.45, 0.2, 0, 0.02, tz - 1.9), blkOn(curbM, 6.4, 0.45, 0.2, 0, 0.02, tz + 1.9));
  g.add(blkOn(curbM, 0.2, 0.45, 3.8, -3.1, 0.02, tz), blkOn(curbM, 0.2, 0.45, 3.8, 3.1, 0.02, tz));
  for (const x of [-1.6, 1.6]) g.add(blkOn(flat(C.steel, 0.6, 0.4), 0.3, 0.7, 1.6, x, 0.02, tz));
  const tank = cyl(flat(0xe8e6de, 0.45, 0.2), 1.1, 1.1, 5, 14);
  tank.rotation.z = Math.PI / 2;
  tank.position.set(0, 1.65, tz);
  g.add(tank);
  const tankLabel = label(`AVGAS ${grade}`, 2.4, 0.45, { w: 256, h: 48, font: 'bold 34px Arial, sans-serif', fg: '#c23a2a', bg: '#e8e6de' });
  tankLabel.position.set(0, 1.65, tz + 1.12);
  g.add(tankLabel);
  // Light pole with a flood head over the pad.
  const pole = cyl(flat(C.steel, 0.6, 0.4), 0.07, 0.09, 6, 8);
  pole.position.set(-3.5, 3, 1.5);
  g.add(pole);
  g.add(blk(flat(C.steel, 0.6, 0.4), 1.2, 0.1, 0.1, -3.0, 5.95, 1.5));
  const head = blk(lightMat(LIGHT_COLORS.warm, 3), 0.5, 0.08, 0.35, -2.5, 5.88, 1.5);
  head.castShadow = false;
  g.add(head);
  g.userData = {
    pumpSpot: new THREE.Vector3(0, 0, 4),
    colliders: [{ minX: -0.5, maxX: 0.5, minZ: -0.35, maxZ: 0.35 }, { minX: -3.2, maxX: 3.2, minZ: tz - 2, maxZ: tz + 2 }],
    lightSpots: [new THREE.Vector3(-2.5, 5.7, 1.5)],
  };
  return g;
}

/**
 * Lit windsock on a 6 m pole. The sock points downwind.
 * userData.setWind(fromYaw, speed01): fromYaw = direction the wind blows FROM, as a
 *   yaw about +Y where 0 = from +Z (so the sock then points toward -Z); speed01 0..1
 *   (0 = hangs limp, ~0.5 ≈ 8 kt, 1 = 15 kt+ and fully extended).
 * userData.update(timeSeconds): gentle flutter; call each frame.
 */
export function makeWindsock({ height = 6 } = {}) {
  const g = new THREE.Group();
  g.name = 'windsock';
  const poleM = flat(0xd8d8d2, 0.6, 0.2);
  const pole = cyl(poleM, 0.06, 0.09, height, 8);
  pole.position.y = height / 2;
  g.add(pole);
  g.add(blkOn(flat(0x9a9890), 0.9, 0.2, 0.9, 0, 0, 0));
  // Segmented-circle style marker ring around the base.
  const ringRects = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ringRects.push({ a });
  }
  const segGeo = cached(geoCache, 'segcircle', () => mergeGeometries(ringRects.map(({ a }) =>
    new THREE.BoxGeometry(2.2, 0.2, 0.6).rotateY(-a).translate(Math.sin(a) * 9, 0.1, Math.cos(a) * 9))));
  const ring = new THREE.Mesh(segGeo, flat(0xe9e6da, 0.8));
  ring.receiveShadow = true;
  g.add(ring);

  // Swivel at the top of the pole.
  const swivel = new THREE.Object3D();
  swivel.name = 'swivel';
  swivel.position.y = height;
  g.add(swivel);
  const hoop = new THREE.Mesh(cached(geoCache, 'hoop', () => new THREE.TorusGeometry(0.42, 0.025, 5, 16)), flat(0x333333, 0.5, 0.5));
  hoop.position.z = 0.45;
  swivel.add(hoop);
  swivel.add(blk(flat(0x333333, 0.5, 0.5), 0.05, 0.05, 0.5, 0, 0, 0.22));
  // Floodlights on the pole lighting the sock (glow only).
  const flood = blk(lightMat(LIGHT_COLORS.warm, 3), 0.18, 0.1, 0.18, 0.22, height - 0.5, 0);
  flood.castShadow = false;
  g.add(flood);
  const top = blk(lightMat(LIGHT_COLORS.red, 3), 0.12, 0.12, 0.12, 0, height + 0.12, 0);
  top.castShadow = false;
  g.add(top);

  // Sock: 5 tapered segments, alternating orange/white, each hinged on the previous.
  const SEGS = 5, segLen = 0.72, r0 = 0.42, r1 = 0.2;
  const sockMats = [C.orange, 0xf2f0ea].map((c) => cached(matCache, `sock:${c}`, () =>
    new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, side: THREE.DoubleSide })));
  const segs = [];
  let parent = new THREE.Object3D();
  parent.position.z = 0.45;
  swivel.add(parent);
  const root = parent;
  for (let i = 0; i < SEGS; i++) {
    const ra = r0 + (r1 - r0) * (i / SEGS), rb = r0 + (r1 - r0) * ((i + 1) / SEGS);
    const geo = cached(geoCache, `sock:${i}`, () =>
      new THREE.CylinderGeometry(rb, ra, segLen, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, segLen / 2));
    const m = new THREE.Mesh(geo, sockMats[i % 2]);
    m.castShadow = true;
    const hinge = new THREE.Object3D();
    if (i > 0) hinge.position.z = segLen;
    hinge.add(m);
    parent.add(hinge);
    segs.push(hinge);
    parent = hinge;
  }

  let yaw = 0, speed = 0.5;
  const setWind = (fromYaw, speed01) => { yaw = fromYaw; speed = THREE.MathUtils.clamp(speed01, 0, 1); };
  const update = (time = 0) => {
    swivel.rotation.y = yaw + Math.PI + Math.sin(time * 0.9) * 0.06 * speed;
    const droop = (1 - speed) * 1.25;                  // how far the sock sags (rad, total)
    root.rotation.x = droop * 0.55;
    segs.forEach((s, i) => {
      if (i === 0) return;
      s.rotation.x = droop * 0.12 + Math.sin(time * 6 + i) * 0.05 * (0.3 + speed);
      s.rotation.y = Math.sin(time * 4.3 + i * 0.7) * 0.04 * (0.3 + speed);
    });
  };
  update(0);
  g.userData = { setWind, update, colliders: [{ minX: -0.2, maxX: 0.2, minZ: -0.2, maxZ: 0.2 }] };
  return g;
}

/** Rotating airport beacon (alternating green/white) on a short tower. userData.update(time). */
export function makeBeacon({ height = 9 } = {}) {
  const g = new THREE.Group();
  g.name = 'beacon';
  const legM = flat(0x9aa0a6, 0.6, 0.5);
  for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) {
    const leg = cyl(legM, 0.05, 0.05, height, 6);
    leg.position.set(x * 0.6, height / 2, z * 0.6);
    leg.rotation.set(z * 0.06, 0, -x * 0.06);
    g.add(leg);
  }
  g.add(blkOn(flat(0x6d7278, 0.6, 0.4), 1.2, 0.12, 1.2, 0, height - 0.1, 0));
  const head = new THREE.Object3D();
  head.position.y = height + 0.4;
  g.add(head);
  head.add(blk(flat(0x2c2f33, 0.5, 0.5), 0.5, 0.5, 0.5, 0, 0, 0));
  const lensG = blk(lightMat(LIGHT_COLORS.threshold, 4), 0.36, 0.36, 0.04, 0, 0, 0.27);
  const lensW = blk(lightMat(0xffffff, 4), 0.36, 0.36, 0.04, 0, 0, -0.27);
  lensG.castShadow = lensW.castShadow = false;
  head.add(lensG, lensW);
  g.userData = { update: (time = 0) => { head.rotation.y = time * 2.1; }, colliders: [{ minX: -0.6, maxX: 0.6, minZ: -0.6, maxZ: 0.6 }] };
  return g;
}

// ---------------------------------------------------------------------------
// A complete sample field
// ---------------------------------------------------------------------------

/**
 * Assembles a small rural field. Runway along Z at x = 0; the apron and buildings sit
 * east of it (+X), joined by a taxiway at z = taxiZ. Returns a Group whose userData has:
 *   update(time)        windsock flutter + beacon
 *   setWind(yaw, s01)   forwards to the windsock
 *   tHangars, hangar, fbo, fuel, windsock, beacon, runway (the sub-groups)
 *   anchors: named Vector3s in field space (runway ends, tie-down spots, hangar
 *            door fronts, fuel spot, FBO door)
 *   colliders: wall boxes in field space [{minX,maxX,minZ,maxZ}]
 */
export function makeAirstrip({ runwayLength = 900, runwayWidth = 18, ends = ['9', '27'], tieDowns = 4, ground = false } = {}) {
  const field = new THREE.Group();
  field.name = 'airstrip';
  const colliders = [];
  const place = (obj, x, z, yaw = 0) => {
    obj.position.set(x, 0, z);
    obj.rotation.y = yaw;
    field.add(obj);
    obj.updateMatrix();
    for (const c of obj.userData.colliders || []) {
      // yaw is a multiple of 90° in this layout, so boxes stay axis-aligned
      const pts = [[c.minX, c.minZ], [c.maxX, c.maxZ]].map(([x0, z0]) => new THREE.Vector3(x0, 0, z0).applyMatrix4(obj.matrix));
      colliders.push({ minX: Math.min(pts[0].x, pts[1].x), maxX: Math.max(pts[0].x, pts[1].x), minZ: Math.min(pts[0].z, pts[1].z), maxZ: Math.max(pts[0].z, pts[1].z) });
    }
    return obj;
  };
  const toField = (obj, v) => v.clone().applyMatrix4(obj.matrix);

  if (ground) {
    const grass = strip(pbr('sparse_grass', 6, 0x9a9a8a), runwayLength * 0.6 + 400, runwayLength + 400, 60, 0, 0);
    field.add(grass);
  }

  const runway = place(makeRunway({ length: runwayLength, width: runwayWidth, ends }), 0, 0);
  const taxiZ = -runwayLength * 0.12;
  const apronX = 80, apronW = 100, apronD = 70, apronZ = taxiZ - 10;
  // Taxiway runs +X from the runway centreline to the apron edge.
  const taxi = makeTaxiway({ length: apronX - apronW / 2 + 2, width: 8 });
  place(taxi, 0, taxiZ, Math.PI / 2);
  place(makeApron({ width: apronW, depth: apronD }), apronX, apronZ);

  // Buildings along the apron's far (+X) and back (-Z) edges, doors facing the apron.
  const tRow = place(makeTHangarRow({ units: 6 }), apronX + 4, apronZ - apronD / 2 - 5);
  const hangar = place(makeHangar(), apronX + apronW / 2 + 11, apronZ + 8, -Math.PI / 2);
  const fbo = place(makeFBO(), apronX - 18, apronZ + apronD / 2 + 4, Math.PI);
  const fuel = place(makeFuelPump(), apronX - 34, apronZ + 18, Math.PI / 2);
  const sock = place(makeWindsock(), -32, taxiZ - 120);
  const beacon = place(makeBeacon(), apronX + 22, apronZ + apronD / 2 + 10);

  const tieSpots = [];
  for (let i = 0; i < tieDowns; i++) {
    const td = place(makeTieDown(), apronX - 10 + i * 13, apronZ + 14, Math.PI);
    tieSpots.push(toField(td, td.userData.spot));
  }

  const anchors = {
    runwayEndA: toField(runway, runway.userData.thresholds.a),
    runwayEndB: toField(runway, runway.userData.thresholds.b),
    taxiwayEntry: new THREE.Vector3(12, 0, taxiZ),
    apronCenter: new THREE.Vector3(apronX, 0, apronZ),
    tieDowns: tieSpots,
    tieDownYaw: Math.PI, // plane heading (yaw, nose = +Z at 0) when parked on a tie-down
    tHangarDoors: tRow.userData.bays.map((b) => toField(tRow, new THREE.Vector3(b.center.x, 0, b.doorZ + 6))),
    hangarDoor: toField(hangar, new THREE.Vector3(0, 0, hangar.userData.depth / 2 + 8)),
    hangarInside: toField(hangar, new THREE.Vector3(0, 0, 0)),
    fuelSpot: toField(fuel, fuel.userData.pumpSpot),
    fboDoor: toField(fbo, new THREE.Vector3(-fbo.userData.width / 2 + 2, 0, fbo.userData.depth / 2 + 1.5)),
    windsock: sock.position.clone(),
  };

  field.userData = {
    runway, taxi, tHangars: tRow, hangar, fbo, fuel, windsock: sock, beacon,
    anchors, colliders,
    setWind: (yaw, s) => sock.userData.setWind(yaw, s),
    update: (time) => { sock.userData.update(time); beacon.userData.update(time); },
  };
  return field;
}
