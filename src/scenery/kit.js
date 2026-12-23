// Small geometry kit for detailed static scenery. Shapes are written in a local frame, collected into
// one bucket per material, and built into one mesh per material per chunk (a city block), so a whole
// street costs a handful of draw calls and blocks behind the camera get frustum-culled.
// Textures are painted on canvases here, so new scenery needs no downloaded assets.
import * as THREE from 'three';
import { mulberry32 } from '../game.js';

// ---------------- Materials ----------------
function canvasTex(w, h, draw, { srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), mulberry32(w * 31 + h));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const grey = (v) => `rgb(${v | 0},${v | 0},${v | 0})`;

// Lap siding: 8 boards per tile, each with a shadow line along its lower edge.
const clapboard = () => canvasTex(256, 256, (g, r) => {
  for (let i = 0; i < 8; i++) {
    const y = i * 32;
    g.fillStyle = grey(238 + r() * 12); g.fillRect(0, y, 256, 32);
    g.fillStyle = grey(252); g.fillRect(0, y + 2, 256, 3);
    g.fillStyle = grey(198); g.fillRect(0, y + 26, 256, 3);
    g.fillStyle = grey(140); g.fillRect(0, y + 29, 256, 3);
    g.fillStyle = grey(205); g.fillRect((r() * 256) | 0, y, 2, 29);
  }
});

// Asphalt shingles: staggered tabs in slightly different shades.
const shingles = () => canvasTex(256, 256, (g, r) => {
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
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.18})`; g.fillRect(r() * 256, r() * 256, 2, 2); }
});

// Mown lawn: thousands of short blades.
const turf = () => canvasTex(256, 256, (g, r) => {
  g.fillStyle = grey(205); g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    g.strokeStyle = grey(150 + r() * 105); g.lineWidth = 1.4;
    const x = r() * 256, y = r() * 256;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 5, y - 3 - r() * 4); g.stroke();
  }
});

// Foliage for shrubs: overlapping little leaves.
const foliage = () => canvasTex(128, 128, (g, r) => {
  g.fillStyle = grey(96); g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 520; i++) {
    g.fillStyle = grey(130 + r() * 125);
    g.beginPath(); g.ellipse(r() * 128, r() * 128, 5 + r() * 3, 2.5 + r() * 2, r() * Math.PI, 0, Math.PI * 2); g.fill();
  }
});

export function makeMaterials() {
  const loader = new THREE.TextureLoader();
  const file = (path, srgb) => {
    const t = loader.load(path);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.8, ...o });
  const uniforms = { uNight: { value: 0 }, uTime: { value: 0 } };

  // Window glass: reflective by day; per-window lamp or TV glow (aGlow.a > 0 flickers) after dark.
  const glass = std({ roughness: 0.1, metalness: 0.65 });
  glass.onBeforeCompile = (s) => {
    s.uniforms.uNight = uniforms.uNight; s.uniforms.uTime = uniforms.uTime;
    s.vertexShader = 'attribute vec4 aGlow;\nvarying vec4 vGlow;\n'
      + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGlow = aGlow;');
    s.fragmentShader = 'uniform float uNight;\nuniform float uTime;\nvarying vec4 vGlow;\n'
      + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  float flick = 1.0 - step(0.5, vGlow.a) * (0.4 + 0.35 * sin(uTime * 7.3 + vGlow.a * 40.0) * sin(uTime * 2.1 + vGlow.a * 13.0));
  totalEmissiveRadiance += vGlow.rgb * uNight * flick;`);
  };
  glass.customProgramCacheKey = () => 'scenery-glass';

  return {
    uniforms,
    // tile = metres covered by one copy of the texture
    mats: {
      siding: { material: std({ map: clapboard(), roughness: 0.85 }), tile: 1.3 },
      shingle: { material: std({ map: shingles(), roughness: 0.95 }), tile: 2.2 },
      paint: { material: std({ roughness: 0.7 }), tile: 1 },
      brick: { material: std({ map: file('/textures/red_brick/diff.jpg', true), normalMap: file('/textures/red_brick/nor.jpg'), roughness: 0.9 }), tile: 2.4 },
      lawn: { material: std({ map: turf(), roughness: 1 }), tile: 2.6, cast: false },
      leaf: { material: std({ map: foliage(), roughness: 0.9 }), tile: 0.6 },
      glass: { material: glass, tile: 1, cast: false, glow: true },
    },
  };
}

// ---------------- Builder ----------------
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3(), _n = new THREE.Vector3(), _col = new THREE.Color();
const NO_GLOW = [0, 0, 0, 0];

export class Builder {
  constructor(mats) {
    this.mats = mats;
    this.buckets = new Map();
    this.m = new THREE.Matrix4();
  }

  // Everything written after this is rotated by `rot` about y and moved to (x, z).
  frame(x = 0, z = 0, rot = 0) { this.m.makeRotationY(rot).setPosition(x, 0, z); return this; }

  bucket(key) {
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, b = { pos: [], nrm: [], uv: [], col: [], glow: [] });
    return b;
  }

  vert(b, p, n, u, v, col, glow) {
    b.pos.push(p.x, p.y, p.z); b.nrm.push(n.x, n.y, n.z); b.uv.push(u, v);
    b.col.push(col.r, col.g, col.b); b.glow.push(...glow);
  }

  // Triangle a-b-c, counter-clockwise seen from the front. Textures run along `ref` (default a→b).
  tri(key, a, b, c, color, { glow = NO_GLOW, ref, uvs } = {}) {
    const bk = this.bucket(key), tile = this.mats[key]?.tile || 1;
    _a.set(...a).applyMatrix4(this.m); _b.set(...b).applyMatrix4(this.m); _c.set(...c).applyMatrix4(this.m);
    _n.subVectors(_b, _a).cross(_e1.subVectors(_c, _a)).normalize();
    if (ref) _e1.set(...ref[1]).sub(_e2.set(...ref[0])).transformDirection(this.m);
    else _e1.subVectors(_b, _a).normalize();
    _e2.crossVectors(_n, _e1);
    _col.set(color);
    [_a, _b, _c].forEach((p, i) => this.vert(bk, p, _n, uvs ? uvs[i][0] : p.dot(_e1) / tile, uvs ? uvs[i][1] : p.dot(_e2) / tile, _col, glow));
  }

  // Quad a-b-c-d counter-clockwise; a→b is the horizontal edge.
  quad(key, a, b, c, d, color, opts = {}) {
    const ref = [a, b];
    this.tri(key, a, b, c, color, { ...opts, ref, uvs: opts.uvs && [opts.uvs[0], opts.uvs[1], opts.uvs[2]] });
    this.tri(key, a, c, d, color, { ...opts, ref, uvs: opts.uvs && [opts.uvs[0], opts.uvs[2], opts.uvs[3]] });
  }

  // Both sides of a quad (thin things seen from either side).
  quad2(key, a, b, c, d, color, opts) { this.quad(key, a, b, c, d, color, opts); this.quad(key, b, a, d, c, color, opts); }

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

  // Upright tapered cylinder from y0 up, smooth-shaded.
  cyl(key, x, y0, z, r0, r1, h, color, sides = 8) {
    const bk = this.bucket(key);
    _col.set(color);
    const ring = (i, r, y) => {
      const a = (i / sides) * Math.PI * 2;
      return [new THREE.Vector3(x + Math.cos(a) * r, y, z - Math.sin(a) * r).applyMatrix4(this.m), new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)).transformDirection(this.m)];
    };
    for (let i = 0; i < sides; i++) {
      const p = [ring(i, r0, y0), ring(i + 1, r0, y0), ring(i + 1, r1, y0 + h), ring(i, r1, y0 + h)];
      for (const k of [0, 1, 2, 0, 2, 3]) this.vert(bk, p[k][0], p[k][1], 0, 0, _col, NO_GLOW);
    }
    const top = new THREE.Vector3(x, y0 + h, z);
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      this.tri(key, [top.x, top.y, top.z], [x + Math.cos(a) * r1, y0 + h, z - Math.sin(a) * r1], [x + Math.cos(b) * r1, y0 + h, z - Math.sin(b) * r1], color);
    }
  }

  // A lumpy rounded shape for shrubs.
  blob(key, x, y, z, rx, ry, rz, color, rnd) {
    const bk = this.bucket(key);
    const ico = new THREE.IcosahedronGeometry(1, 2), p = ico.attributes.position;
    const jitter = new Map();
    const base = new THREE.Color(color), shade = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      const id = `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`;
      if (!jitter.has(id)) jitter.set(id, [0.8 + rnd() * 0.45, 0.7 + rnd() * 0.6]);
      const [k, light] = jitter.get(id);
      const n = v.clone().transformDirection(this.m);
      v.multiplyScalar(k).multiply(_a.set(rx, ry, rz)).add(_b.set(x, y, z)).applyMatrix4(this.m);
      this.vert(bk, v, n, (v.x + v.z) / this.mats[key].tile || 0, v.y / this.mats[key].tile || 0, shade.copy(base).multiplyScalar(light), NO_GLOW);
    }
    ico.dispose();
  }

  // Build one mesh per material. extra = { key: material } for buckets outside the shared set.
  build(extra = {}) {
    const group = new THREE.Group();
    for (const [key, b] of this.buckets) {
      const def = this.mats[key] || extra[key];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      if (def.glow) g.setAttribute('aGlow', new THREE.Float32BufferAttribute(b.glow, 4));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, def.material);
      m.castShadow = def.cast ?? true; m.receiveShadow = true;
      m.userData.keepUnbaked = true;   // already merged per block; bakeStatic would undo the culling
      group.add(m);
    }
    this.buckets.clear();
    return group;
  }
}
