// Small geometry kit for detailed static scenery. Shapes are written in a local frame, collected
// into a few buckets and built into as few meshes as possible:
//   - every opaque surface (siding, shingles, brick, ...) uses ONE material that picks a layer of a
//     texture array per vertex, so a whole city block is one draw call;
//   - each block has a base mesh (always drawn, frustum-culled) and a detail mesh (railings,
//     pickets, shrubs, ...) that is only drawn near the camera;
//   - flat ground paint, window glass and sign lettering are one mesh each for the whole town.
// Textures are painted on canvases here, so scenery needs no downloaded assets.
import * as THREE from 'three';
import { mulberry32 } from '../game.js';
import { addLight, addFlood } from '../nightlights.js';

// ---------------- Surfaces ----------------
// Painters draw in a 256 x 256 space (scaled up to the real layer size).
const grey = (v) => `rgb(${v | 0},${v | 0},${v | 0})`;
const speckle = (g, r, n, alpha, size = 2) => {
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(0,0,0,${r() * alpha})`; g.fillRect(r() * 256, r() * 256, size, size); }
};

const PAINTERS = {
  paint: (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256); },

  // Lap siding: 8 boards per tile, each with a shadow line along its lower edge.
  siding: (g, r) => {
    for (let i = 0; i < 8; i++) {
      const y = i * 32;
      g.fillStyle = grey(238 + r() * 12); g.fillRect(0, y, 256, 32);
      g.fillStyle = grey(252); g.fillRect(0, y + 2, 256, 3);
      g.fillStyle = grey(198); g.fillRect(0, y + 26, 256, 3);
      g.fillStyle = grey(140); g.fillRect(0, y + 29, 256, 3);
      g.fillStyle = grey(205); g.fillRect((r() * 256) | 0, y, 2, 29);
    }
  },

  // Asphalt shingles: staggered tabs in slightly different shades.
  shingle: (g, r) => {
    for (let row = 0; row < 10; row++) {
      const y = row * 25.6;
      for (let x = -r() * 30; x < 256;) {
        const w = 22 + r() * 16;
        g.fillStyle = grey(196 + r() * 58); g.fillRect(x, y, w, 26);
        g.fillStyle = grey(120); g.fillRect(x + w - 2, y + 8, 2, 18);
        x += w;
      }
      g.fillStyle = grey(105); g.fillRect(0, y + 22, 256, 4);
    }
    speckle(g, r, 2500, 0.18);
  },

  // Mown lawn: thousands of short blades.
  lawn: (g, r) => {
    g.fillStyle = grey(205); g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      g.strokeStyle = grey(150 + r() * 105); g.lineWidth = 1.4;
      const x = r() * 256, y = r() * 256;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 5, y - 3 - r() * 4); g.stroke();
    }
  },

  // Foliage for shrubs: overlapping little leaves.
  leaf: (g, r) => {
    g.fillStyle = grey(96); g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 520; i++) {
      g.fillStyle = grey(130 + r() * 125);
      g.beginPath(); g.ellipse(r() * 256, r() * 256, 10 + r() * 6, 5 + r() * 4, r() * Math.PI, 0, Math.PI * 2); g.fill();
    }
  },

  // Running-bond brick with pale mortar. Tinted by the vertex colour.
  brick: (g, r) => {
    g.fillStyle = grey(215); g.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 16; row++) {
      const off = (row % 2) * 16;
      for (let x = -32 + off; x < 256; x += 32) {
        const v = 135 + r() * 70;
        g.fillStyle = `rgb(${v | 0},${(v * 0.9) | 0},${(v * 0.86) | 0})`;
        g.fillRect(x + 1.5, row * 16 + 1.5, 29, 13);
      }
    }
    speckle(g, r, 2500, 0.16);
  },

  stucco: (g, r) => {
    g.fillStyle = grey(240); g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5000; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * 0.09})` : `rgba(255,255,255,${r() * 0.5})`; g.fillRect(r() * 256, r() * 256, 3, 3); }
  },

  // Corrugated / standing-seam metal: vertical ribs.
  metal: (g, r) => {
    for (let x = 0; x < 256; x += 32) {
      g.fillStyle = grey(232); g.fillRect(x, 0, 32, 256);
      g.fillStyle = grey(255); g.fillRect(x + 3, 0, 5, 256);
      g.fillStyle = grey(176); g.fillRect(x + 25, 0, 4, 256);
      g.fillStyle = grey(208); g.fillRect(x + 29, 0, 3, 256);
    }
    speckle(g, r, 900, 0.1, 3);
  },

  concrete: (g, r) => {
    g.fillStyle = grey(228); g.fillRect(0, 0, 256, 256);
    speckle(g, r, 3500, 0.14);
    g.fillStyle = grey(165); g.fillRect(0, 0, 256, 2); g.fillRect(0, 0, 2, 256);
  },

  // Upright boards with dark gaps (fences, barn walls, decks).
  wood: (g, r) => {
    for (let x = 0; x < 256; x += 25.6) {
      g.fillStyle = grey(200 + r() * 50); g.fillRect(x, 0, 25.6, 256);
      g.fillStyle = grey(110); g.fillRect(x, 0, 2, 256);
      for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(0,0,0,${0.06 + r() * 0.1})`; g.fillRect(x + 3 + r() * 20, r() * 256, 1.5, 20 + r() * 40); }
    }
  },
};

const NAMES = Object.keys(PAINTERS);
// layer = slice of the texture array; tile = metres covered by one copy of it
const TILES = { paint: 1, siding: 1.3, shingle: 2.2, lawn: 2.6, leaf: 0.6, brick: 2.4, stucco: 3, metal: 1.6, concrete: 3, wood: 2.5 };
const SURFACES = Object.fromEntries(NAMES.map((n, i) => [n, { layer: i, tile: TILES[n] }]));
SURFACES.glass = SURFACES.sign = SURFACES.pool = { layer: 0, tile: 1 };
const SHARED = new Set(['glass', 'sign', 'pool']);   // one mesh town-wide, own material

const LAYER = 512;
function textureArray() {
  const data = new Uint8Array(LAYER * LAYER * 4 * NAMES.length);
  const c = document.createElement('canvas'); c.width = c.height = LAYER;
  const g = c.getContext('2d', { willReadFrequently: true });
  const row = LAYER * 4;
  NAMES.forEach((name, layer) => {
    g.setTransform(LAYER / 256, 0, 0, LAYER / 256, 0, 0);
    PAINTERS[name](g, mulberry32(1000 + layer));
    const px = g.getImageData(0, 0, LAYER, LAYER).data;
    // flipped, so v = 0 is the bottom of the picture (as for canvas textures)
    for (let y = 0; y < LAYER; y++) data.set(px.subarray(y * row, (y + 1) * row), layer * LAYER * row + (LAYER - 1 - y) * row);
  });
  const t = new THREE.DataArrayTexture(data, LAYER, LAYER, NAMES.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.45, 'rgba(255,255,255,0.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

// ---------------- Materials ----------------
export function makeMaterials(signTexture) {
  const uniforms = { uNight: { value: 0 }, uTime: { value: 0 } };
  const atlas = { value: textureArray() };
  const patch = (material, key, { vertex = '', vertexDecl = '', fragDecl = '', find, add }) => {
    material.onBeforeCompile = (s) => {
      s.uniforms.uNight = uniforms.uNight; s.uniforms.uTime = uniforms.uTime; s.uniforms.uAtlas = atlas;
      s.vertexShader = vertexDecl + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex}`);
      s.fragmentShader = fragDecl + s.fragmentShader.replace(find, add);
    };
    material.customProgramCacheKey = () => key;
    return material;
  };

  // All opaque surfaces. aLayer = (texture layer, sway in metres for cloth and flags).
  const solid = patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.85 }), 'scenery-solid', {
    vertexDecl: 'attribute vec2 aLayer;\nvarying vec3 vAtlas;\nuniform float uTime;\n',
    vertex: `  vAtlas = vec3(uv, aLayer.x);
  if (aLayer.y > 0.0) transformed += vec3(sin(uTime * 2.6 + position.x * 1.7 + position.y * 3.1), 0.0, cos(uTime * 2.1 + position.z * 1.9 + position.y * 2.3)) * aLayer.y;`,
    fragDecl: 'uniform highp sampler2DArray uAtlas;\nvarying vec3 vAtlas;\n',
    find: '#include <map_fragment>',
    add: 'diffuseColor *= texture(uAtlas, vec3(vAtlas.xy, floor(vAtlas.z + 0.5)));',
  });

  const glowDecl = { vertexDecl: 'attribute vec4 aGlow;\nvarying vec4 vGlow;\n', vertex: '  vGlow = aGlow;', find: '#include <emissivemap_fragment>' };
  // Window glass and neon: reflective by day; per-window lamp or TV glow (aGlow.a > 0 flickers) after dark.
  const glass = patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.65, roughness: 0.1 }), 'scenery-glass', {
    ...glowDecl,
    fragDecl: 'uniform float uNight;\nuniform float uTime;\nvarying vec4 vGlow;\n',
    add: `#include <emissivemap_fragment>
  float flick = 1.0 - step(0.5, vGlow.a) * (0.4 + 0.35 * sin(uTime * 7.3 + vGlow.a * 40.0) * sin(uTime * 2.1 + vGlow.a * 13.0));
  totalEmissiveRadiance += vGlow.rgb * uNight * flick;`,
  });
  // Lettering: lit signs keep their own colours after dark.
  const sign = patch(new THREE.MeshStandardMaterial({ map: signTexture, vertexColors: true, roughness: 0.55, alphaTest: 0.5 }), 'scenery-sign', {
    ...glowDecl,
    fragDecl: 'uniform float uNight;\nvarying vec4 vGlow;\n',
    add: `#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * vGlow.rgb * uNight;`,
  });
  // Pools of light under lot and shop lamps.
  const pool = new THREE.MeshBasicMaterial({ color: 0xffd9a0, map: glowTexture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });

  return { uniforms, solid, glass, sign, pool };
}

// ---------------- Builder ----------------
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3(), _n = new THREE.Vector3(), _col = new THREE.Color();
const NO_GLOW = [0, 0, 0, 0];
const ICOS = [0, 1].map((detail) => new THREE.IcosahedronGeometry(1, detail));
const bucket = () => ({ pos: [], nrm: [], uv: [], col: [], glow: [], layer: [] });

export class Builder {
  constructor() {
    this.chunks = new Map();
    this.shared = { ground: bucket(), glass: bucket(), sign: bucket(), pool: bucket() };
    this.level = 'base';
    this.m = new THREE.Matrix4();
    this.chunk('misc', 0, 0);
  }

  // Which city block (or other area) the following geometry belongs to; (x, z) is its middle.
  chunk(key, x, z) {
    let c = this.chunks.get(key);
    if (!c) this.chunks.set(key, c = { x, z, base: bucket(), detail: bucket() });
    this.cur = c;
    return this;
  }

  as(level, fn) {
    const prev = this.level;
    this.level = level;
    fn();
    this.level = prev;
    return this;
  }
  detail(fn) { return this.as('detail', fn); }   // small things: only drawn near the camera
  ground(fn) { return this.as('ground', fn); }   // flat things on the ground: cast no shadow

  // Night lamps, placed and faced in the current frame (see nightlights.js).
  point(x, y, z) { return new THREE.Vector3(x, y, z).applyMatrix4(this.m); }
  light(x, y, z, { nx = 0, nz = 0, ...lamp } = {}) {
    const p = this.point(x, y, z), n = new THREE.Vector3(nx, 0, nz).transformDirection(this.m);
    addLight({ ...lamp, x: p.x, y: p.y, z: p.z, nx: n.x, nz: n.z });
    return this;
  }
  flood(x, y, z, nx = 0, nz = 1) {      // a motion-sensor floodlight
    const p = this.point(x, y, z), n = new THREE.Vector3(nx, 0, nz).transformDirection(this.m);
    addFlood({ x: p.x, y: p.y, z: p.z, nx: n.x, nz: n.z });
    return this;
  }

  // Everything written after this is rotated by `rot` about y and moved to (x, y, z).
  frame(x = 0, z = 0, rot = 0, y = 0) { this.m.makeRotationY(rot).setPosition(x, y, z); return this; }

  // The same, but inside the current frame and only for what `fn` writes (a side wall, say).
  within(x, z, rot, fn) {
    const prev = this.m.clone();
    this.m.multiply(new THREE.Matrix4().makeRotationY(rot).setPosition(x, 0, z));
    fn();
    this.m.copy(prev);
    return this;
  }

  bucket(key) {
    if (SHARED.has(key)) return this.shared[key];
    if (this.level === 'ground' || key === 'lawn') return this.shared.ground;
    return this.cur[this.level];
  }

  vert(b, p, n, u, v, col, glow, layer, sway = 0) {
    b.pos.push(p.x, p.y, p.z); b.nrm.push(n.x, n.y, n.z); b.uv.push(u, v);
    b.col.push(col.r, col.g, col.b); b.glow.push(glow[0], glow[1], glow[2], glow[3]); b.layer.push(layer, sway);
  }

  // Triangle a-b-c, counter-clockwise seen from the front. Textures run along `ref` (default a→b).
  tri(key, a, b, c, color, { glow = NO_GLOW, ref, uvs, sway } = {}) {
    const bk = this.bucket(key), { tile, layer } = SURFACES[key];
    _a.set(...a).applyMatrix4(this.m); _b.set(...b).applyMatrix4(this.m); _c.set(...c).applyMatrix4(this.m);
    _n.subVectors(_b, _a).cross(_e1.subVectors(_c, _a)).normalize();
    if (ref) _e1.set(...ref[1]).sub(_e2.set(...ref[0])).transformDirection(this.m);
    else _e1.subVectors(_b, _a).normalize();
    _e2.crossVectors(_n, _e1);
    _col.set(color);
    this.vert(bk, _a, _n, uvs ? uvs[0][0] : _a.dot(_e1) / tile, uvs ? uvs[0][1] : _a.dot(_e2) / tile, _col, glow, layer, sway?.[0]);
    this.vert(bk, _b, _n, uvs ? uvs[1][0] : _b.dot(_e1) / tile, uvs ? uvs[1][1] : _b.dot(_e2) / tile, _col, glow, layer, sway?.[1]);
    this.vert(bk, _c, _n, uvs ? uvs[2][0] : _c.dot(_e1) / tile, uvs ? uvs[2][1] : _c.dot(_e2) / tile, _col, glow, layer, sway?.[2]);
  }

  // Quad a-b-c-d counter-clockwise; a→b is the horizontal edge.
  quad(key, a, b, c, d, color, opts = {}) {
    const ref = [a, b], { uvs, sway } = opts;
    this.tri(key, a, b, c, color, { ...opts, ref, uvs: uvs && [uvs[0], uvs[1], uvs[2]], sway: sway && [sway[0], sway[1], sway[2]] });
    this.tri(key, a, c, d, color, { ...opts, ref, uvs: uvs && [uvs[0], uvs[2], uvs[3]], sway: sway && [sway[0], sway[2], sway[3]] });
  }

  // Both sides of a quad (thin things seen from either side).
  quad2(key, a, b, c, d, color, opts = {}) {
    const { sway, uvs } = opts;
    this.quad(key, a, b, c, d, color, opts);
    this.quad(key, b, a, d, c, color, { ...opts, sway: sway && [sway[1], sway[0], sway[3], sway[2]], uvs: uvs && [uvs[1], uvs[0], uvs[3], uvs[2]] });
  }

  // A rectangle standing in the plane z = const, facing +z.
  wall(key, x0, x1, y0, y1, z, color, opts) { this.quad(key, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], color, opts); }

  // A flat rectangle on the ground (or any level), facing up.
  flat(key, x0, x1, z0, z1, y, color) { this.quad(key, [x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color); }

  // Axis-aligned box in the local frame, centred at (x, y, z). The bottom is skipped unless asked for.
  box(key, x, y, z, w, h, d, color, { bottom = false } = {}) {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y - h / 2, y1 = y + h / 2, z0 = z - d / 2, z1 = z + d / 2;
    this.quad(key, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color);
    this.quad(key, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color);
    this.quad(key, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color);
    this.quad(key, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
    this.quad(key, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color);
    if (bottom) this.quad(key, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
  }

  // A thin upright board: just its front and back (for pickets, balusters and rails).
  slat(key, x, y, z, w, h, color) { this.quad2(key, [x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z], color); }

  // Upright tapered cylinder from y0 up, smooth-shaded.
  cyl(key, x, y0, z, r0, r1, h, color, sides = 8, { top = true } = {}) {
    const bk = this.bucket(key), { layer, tile } = SURFACES[key];
    _col.set(color);
    const ring = (i, r, y) => {
      const a = (i / sides) * Math.PI * 2;
      return [new THREE.Vector3(x + Math.cos(a) * r, y, z - Math.sin(a) * r).applyMatrix4(this.m), new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)).transformDirection(this.m)];
    };
    for (let i = 0; i < sides; i++) {
      const p = [ring(i, r0, y0), ring(i + 1, r0, y0), ring(i + 1, r1, y0 + h), ring(i, r1, y0 + h)];
      for (const k of [0, 1, 2, 0, 2, 3]) this.vert(bk, p[k][0], p[k][1], (i + (k === 1 || k === 2 ? 1 : 0)) * r0 * 6.3 / sides / tile, p[k][0].y / tile, _col, NO_GLOW, layer);
    }
    if (!top) return;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      this.tri(key, [x, y0 + h, z], [x + Math.cos(a) * r1, y0 + h, z - Math.sin(a) * r1], [x + Math.cos(b) * r1, y0 + h, z - Math.sin(b) * r1], color);
    }
  }

  // A flat round patch (manhole covers).
  disc(key, x, y, z, r, color, sides = 10) {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      this.tri(key, [x, y, z], [x + Math.cos(a) * r, y, z - Math.sin(a) * r], [x + Math.cos(b) * r, y, z - Math.sin(b) * r], color);
    }
  }

  // A lumpy rounded shape for shrubs. detail 1 = 80 triangles, 0 = 20 (flowers).
  blob(key, x, y, z, rx, ry, rz, color, rnd, detail = 1) {
    const bk = this.bucket(key), { layer, tile } = SURFACES[key];
    const p = ICOS[detail].attributes.position;
    const jitter = new Map();
    const base = new THREE.Color(color), shade = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      const id = `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`;
      if (!jitter.has(id)) jitter.set(id, [0.8 + rnd() * 0.45, 0.7 + rnd() * 0.6]);
      const [k, light] = jitter.get(id);
      const n = v.clone().transformDirection(this.m);
      v.multiplyScalar(k).multiply(_a.set(rx, ry, rz)).add(_b.set(x, y, z)).applyMatrix4(this.m);
      this.vert(bk, v, n, (v.x + v.z) / tile, v.y / tile, shade.copy(base).multiplyScalar(light), NO_GLOW, layer);
    }
  }

  // Build the meshes. Returns { group, lods } — lods are the near-only detail groups.
  build(mats) {
    const group = new THREE.Group(), lods = [];
    const mesh = (b, material, { cast = true, receive = true, glow = false, layer = true, dx = 0, dz = 0 } = {}) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      if (glow) g.setAttribute('aGlow', new THREE.Float32BufferAttribute(b.glow, 4));
      if (layer) g.setAttribute('aLayer', new THREE.Float32BufferAttribute(b.layer, 2));
      if (dx || dz) g.translate(-dx, 0, -dz);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, material);
      m.castShadow = cast; m.receiveShadow = receive;
      m.userData.keepUnbaked = true;   // already merged; bakeStatic would undo the culling
      return m;
    };
    for (const c of this.chunks.values()) {
      if (c.base.pos.length) group.add(mesh(c.base, mats.solid));
      if (c.detail.pos.length) {
        const lod = new THREE.LOD();
        lod.position.set(c.x, 0, c.z);
        lod.addLevel(mesh(c.detail, mats.solid, { dx: c.x, dz: c.z }), 0);
        lod.addLevel(new THREE.Object3D(), 130);
        lods.push(lod);
        group.add(lod);
      }
    }
    const { ground, glass, sign, pool } = this.shared;
    if (ground.pos.length) group.add(mesh(ground, mats.solid, { cast: false }));
    if (glass.pos.length) group.add(mesh(glass, mats.glass, { cast: false, glow: true, layer: false }));
    if (sign.pos.length) group.add(mesh(sign, mats.sign, { cast: false, glow: true, layer: false }));
    if (pool.pos.length) group.add(mesh(pool, mats.pool, { cast: false, receive: false, layer: false }));
    this.chunks.clear();
    return { group, lods };
  }
}
