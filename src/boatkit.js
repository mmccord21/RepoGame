// Geometry builder and shared materials for the boats and the marina.
// Everything solid uses ONE material: colour, roughness, metalness and a surface pattern are stored
// per vertex, so a whole pier of moored boats (hulls, seats, rails, motors) is a single draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Surface presets: [roughness, metalness, pattern]. Patterns are drawn in the shader.
export const SURF = {
  gelcoat: [0.22, 0.0, 0], sparkle: [0.24, 0.35, 1], paint: [0.55, 0, 0], matte: [0.9, 0, 0],
  rubber: [0.75, 0, 0], vinyl: [0.55, 0, 2], carpet: [1, 0, 3], nonskid: [0.8, 0, 4], teak: [0.6, 0, 5],
  steel: [0.22, 0.95, 0], alu: [0.42, 0.85, 0], canvas: [0.95, 0, 2], lamp: [0.4, 0, 6], lens: [0.15, 0.1, 0],
  plank: [0.88, 0, 7], plankZ: [0.88, 0, 12], siding: [0.75, 0, 8], seam: [0.45, 0.55, 9], rock: [0.95, 0, 10], wood: [0.85, 0, 11],
};

export const night = { value: 0 };   // lamps and cabin windows glow by this much

let solidMat = null, farMat = null, glassMat = null, textMat = null, shadeMat = null, atlas = null;

export function materials() {
  if (!solidMat) build();
  return { solid: solidMat, far: farMat, glass: glassMat, text: textMat, shade: shadeMat };
}

const NOISE = `
float bkHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float bkNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bkHash(i), bkHash(i + vec3(1,0,0)), f.x), mix(bkHash(i + vec3(0,1,0)), bkHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(bkHash(i + vec3(0,0,1)), bkHash(i + vec3(1,0,1)), f.x), mix(bkHash(i + vec3(0,1,1)), bkHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// Noise that fades out before it can shimmer in the distance.
float bkGrain(vec3 p, float freq) {
  float k = 1.0 - smoothstep(0.35, 1.1, length(fwidth(p)) * freq);
  return mix(0.5, bkNoise(p * freq), k);
}
float bkLine(float v, float width) {          // thin dark groove every 1.0 of v
  float f = abs(fract(v + 0.5) - 0.5), w = fwidth(v);
  return (1.0 - smoothstep(width, width + max(w, 0.001), f)) * (1.0 - smoothstep(0.25, 0.6, w));
}
`;

function build() {
  solidMat = new THREE.MeshStandardMaterial({ vertexColors: true });
  solidMat.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = 'attribute vec3 aSurf;\nvarying vec3 vSurf;\nvarying vec3 vAt;\n' + s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n  vSurf = aSurf;\n  vAt = position;');
    s.fragmentShader = 'uniform float uNight;\nvarying vec3 vSurf;\nvarying vec3 vAt;\n' + NOISE + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  int pat = int(vSurf.z + 0.5);
  if (pat == 1) diffuseColor.rgb *= 0.8 + 0.4 * bkGrain(vAt, 90.0);                                   // metal flake
  else if (pat == 2) diffuseColor.rgb *= 0.95 + 0.1 * bkGrain(vAt, 14.0);                             // vinyl, canvas
  else if (pat == 3) diffuseColor.rgb *= 0.7 + 0.6 * bkGrain(vAt, 55.0);                              // carpet
  else if (pat == 4) diffuseColor.rgb *= 0.86 + 0.28 * bkGrain(vAt, 70.0);                            // non-skid
  else if (pat == 5) diffuseColor.rgb *= (0.85 + 0.3 * bkNoise(vec3(vAt.x * 30.0, vAt.y * 8.0, vAt.z * 2.5))) * (1.0 - 0.75 * bkLine(vAt.x / 0.09, 0.07));   // teak strips
  else if (pat == 7) diffuseColor.rgb *= 0.82 + 0.36 * bkNoise(vec3(vAt.x * 3.0, vAt.y * 25.0, vAt.z * 22.0));                       // weathered planks
  else if (pat == 8) diffuseColor.rgb *= (0.94 + 0.12 * bkGrain(vAt, 9.0)) * (1.0 - 0.45 * bkLine(vAt.y / 0.19, 0.06));              // lap siding
  else if (pat == 9) diffuseColor.rgb *= 1.0 - 0.45 * bkLine((vAt.x + vAt.z) / 0.42, 0.06);                                           // standing seam
  else if (pat == 10) diffuseColor.rgb *= 0.65 + 0.45 * bkGrain(vAt, 5.0) + 0.25 * bkGrain(vAt, 23.0);                                 // rock
  else if (pat == 11) diffuseColor.rgb *= 0.7 + 0.6 * bkNoise(vec3(vAt.x * 18.0, vAt.y * 1.5, vAt.z * 18.0));                        // upright timber
  else if (pat == 12) diffuseColor.rgb *= 0.82 + 0.36 * bkNoise(vec3(vAt.x * 22.0, vAt.y * 25.0, vAt.z * 3.0));                      // planks the other way
  float bkRough = vSurf.x, bkMetal = vSurf.y;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = bkRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = bkMetal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  if (pat == 6) totalEmissiveRadiance += diffuseColor.rgb * uNight * 1.5;');
  };
  solidMat.customProgramCacheKey = () => 'boatkit-solid';

  // Scenery across the lake: the haze never quite swallows it.
  farMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  farMat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>',
      '#ifdef USE_FOG\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * 0.8, smoothstep(fogNear, fogFar, vFogDepth) * 0.68);\n#endif');
  };
  farMat.customProgramCacheKey = () => 'boatkit-far';

  // Windscreens and cabin windows: tinted, reflective, see-through.
  glassMat = new THREE.MeshStandardMaterial({
    vertexColors: true, transparent: true, opacity: 0.5, roughness: 0.04, metalness: 0.7, depthWrite: false, side: THREE.DoubleSide,
  });

  atlas = glyphAtlas();
  textMat = new THREE.MeshStandardMaterial({
    map: atlas.texture, vertexColors: true, alphaTest: 0.45, roughness: 0.35, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });

  // Soft dark water right under a moored hull or pier, so they sit in the lake instead of on it.
  shadeMat = new THREE.MeshBasicMaterial({
    color: 0x04121a, vertexColors: true, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
}

// A patch of shade: solid inside `inner`, fading out to `outer` (two rings of [x, z] of equal length).
export function shadeGeometry(inner, outer, y, alpha) {
  const pos = [], col = [];
  const put = ([x, z], a) => { pos.push(x, y, z); col.push(1, 1, 1, a); };
  const mid = inner.reduce((m, [x, z]) => [m[0] + x / inner.length, m[1] + z / inner.length], [0, 0]);
  const up = (a, b, c) => ((b[0][1] - a[0][1]) * (c[0][0] - a[0][0]) - (b[0][0] - a[0][0]) * (c[0][1] - a[0][1])) >= 0;
  const tri = (a, b, c) => { for (const [p, al] of up(a, b, c) ? [a, b, c] : [a, c, b]) put(p, al); };
  inner.forEach((p, i) => {
    const j = (i + 1) % inner.length;
    tri([mid, alpha], [p, alpha], [inner[j], alpha]);
    tri([p, alpha], [outer[i], 0], [outer[j], 0]);
    tri([p, alpha], [outer[j], 0], [inner[j], alpha]);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  return g;
}

// ---------------- Lettering ----------------
// One texture of white characters in two styles, used for boat names, registration numbers and signs.
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&-\'. ';
const CELL = 64, COLS = 16;
const FONTS = { name: 'italic bold 48px Georgia, "Times New Roman", serif', block: 'bold 48px Arial, Helvetica, sans-serif' };

function glyphAtlas() {
  const styles = Object.keys(FONTS), rows = Math.ceil(CHARS.length / COLS);
  const c = document.createElement('canvas');
  c.width = CELL * COLS; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'center';
  const glyphs = {};
  styles.forEach((style, s) => {
    g.font = FONTS[style];
    glyphs[style] = {};
    [...CHARS].forEach((ch, i) => {
      const col = i % COLS, row = s * rows + Math.floor(i / COLS);
      const x = col * CELL + CELL / 2, y = row * CELL + CELL / 2;
      g.fillText(ch, x, y + 2);
      const w = Math.min(CELL - 4, ch === ' ' ? 18 : g.measureText(ch).width + 4);
      glyphs[style][ch] = { u0: (x - w / 2) / c.width, u1: (x + w / 2) / c.width, v0: 1 - (row + 1) * CELL / c.height, v1: 1 - row * CELL / c.height, w: w / CELL };
    });
  });
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { texture, glyphs };
}

// Width in metres of `text` at letter height `h`.
export function textWidth(text, h, style = 'name') {
  materials();
  return [...text.toUpperCase()].reduce((sum, ch) => sum + (atlas.glyphs[style][ch]?.w || 0) * h, 0);
}

// ---------------- Builder ----------------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _c = new THREE.Color(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export const matrix = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));

const roundedCache = new Map();
function rounded(w, h, d, r) {
  const key = `${w},${h},${d},${r}`;
  let g = roundedCache.get(key);
  if (!g) roundedCache.set(key, g = new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.01, h / 2.01, d / 2.01)));
  return g;
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
const cylCache = new Map();
function cylinder(r0, r1, sides, open) {
  const key = `${r0},${r1},${sides},${open}`;
  let g = cylCache.get(key);
  if (!g) cylCache.set(key, g = new THREE.CylinderGeometry(r1, r0, 1, sides, 1, open));
  return g;
}

export class Kit {
  constructor() {
    this.buckets = {};
    this.m = new THREE.Matrix4();   // everything added is transformed by this
  }

  bucket(name) {
    return this.buckets[name] ||= { pos: [], nrm: [], col: [], surf: [], uv: [] };
  }

  // Run `fn` with a local frame (inside the current one).
  within(m, fn) {
    const prev = this.m;
    this.m = prev.clone().multiply(m);
    fn();
    this.m = prev;
    return this;
  }

  vert(bk, p, n, color, surf, u = 0, v = 0) {
    bk.pos.push(p.x, p.y, p.z); bk.nrm.push(n.x, n.y, n.z);
    bk.col.push(color.r, color.g, color.b); bk.surf.push(surf[0], surf[1], surf[2]); bk.uv.push(u, v);
  }

  // Any three.js geometry, placed by `m` (in the current frame).
  add(geo, color, surf = SURF.paint, m = null, { to = 'solid' } = {}) {
    const bk = this.bucket(to);
    _m.copy(this.m);
    if (m) _m.multiply(m);
    const nm = new THREE.Matrix3().getNormalMatrix(_m);
    const flip = _m.determinant() < 0;
    const P = geo.attributes.position, N = geo.attributes.normal, I = geo.index;
    const count = I ? I.count : P.count;
    _c.set(color);
    for (let k = 0; k < count; k++) {
      const t = flip && k % 3 ? k + (k % 3 === 1 ? 1 : -1) : k;
      const i = I ? I.getX(t) : t;
      _a.fromBufferAttribute(P, i).applyMatrix4(_m);
      _n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      this.vert(bk, _a, _n, _c, surf);
    }
    return this;
  }

  box(x, y, z, w, h, d, color, surf, { rx = 0, ry = 0, rz = 0, to } = {}) {
    return this.add(BOX, color, surf, matrix(x, y, z, rx, ry, rz, w, h, d), { to });
  }

  // Box with rounded edges (cushions, cowlings, lockers).
  soft(x, y, z, w, h, d, color, surf, { r = 0.07, rx = 0, ry = 0, rz = 0 } = {}) {
    return this.add(rounded(w, h, d, r), color, surf, matrix(x, y, z, rx, ry, rz));
  }

  // Upright cylinder from y0 to y0 + h.
  cyl(x, y0, z, r0, r1, h, color, surf, { sides = 8, open = false } = {}) {
    return this.add(cylinder(r0, r1, sides, open), color, surf, matrix(x, y0 + h / 2, z, 0, 0, 0, 1, h, 1));
  }

  // A rod between two points.
  rod(a, b, r, color, surf, { sides = 6, r1 = r, open = true } = {}) {
    _a.set(...a); _b.set(...b);
    const len = _b.sub(_a).length();
    if (len < 1e-5) return this;
    const q = new THREE.Quaternion().setFromUnitVectors(UP, _b.clone().divideScalar(len));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...a).add(new THREE.Vector3(...b)).multiplyScalar(0.5), q, new THREE.Vector3(1, len, 1));
    return this.add(cylinder(r, r1, sides, open), color, surf, m);
  }

  // A tube along a polyline (rails, rub strips, ropes). Smooth round the bends.
  tube(points, r, color, surf, { sides = 6, to = 'solid', closed = false } = {}) {
    const pts = points.map((p) => new THREE.Vector3(...p).applyMatrix4(this.m));
    if (closed) pts.push(pts[0].clone());
    const bk = this.bucket(to), n = pts.length;
    const rings = [];
    let normal = null;
    for (let i = 0; i < n; i++) {
      const t = pts[Math.min(n - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize();
      if (!normal) normal = Math.abs(t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      normal.addScaledVector(t, -normal.dot(t)).normalize();
      const side = t.clone().cross(normal);
      rings.push(Array.from({ length: sides + 1 }, (_, k) => {
        const a = (k / sides) * Math.PI * 2;
        const d = normal.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a));
        return [pts[i].clone().addScaledVector(d, r), d];
      }));
    }
    _c.set(color);
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) {
      const q = [rings[i][k], rings[i + 1][k], rings[i + 1][k + 1], rings[i][k + 1]];
      for (const j of [0, 2, 1, 0, 3, 2]) this.vert(bk, q[j][0], q[j][1], _c, surf);
    }
    return this;
  }

  // Triangle, front face counter-clockwise, flat shaded.
  tri(a, b, c, color, surf, { to = 'solid' } = {}) {
    const bk = this.bucket(to);
    const p = [a, b, c].map((v) => new THREE.Vector3(...v).applyMatrix4(this.m));
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize();
    _c.set(color);
    for (const v of p) this.vert(bk, v, n, _c, surf);
    return this;
  }

  quad(a, b, c, d, color, surf, opts) { return this.tri(a, b, c, color, surf, opts).tri(a, c, d, color, surf, opts); }

  // A smooth-shaded sheet through rows[i][j] (i runs along, j across). `paint(j, i)` colours each
  // band j, so stripes have crisp edges while the shading stays smooth.
  // Rows run bow-ward and j runs upward for the +x side; pass flip for the other side.
  sheet(rows, paint, { to = 'solid', flip = false } = {}) {
    const bk = this.bucket(to);
    const P = rows.map((row) => row.map((v) => new THREE.Vector3(...v).applyMatrix4(this.m)));
    const ni = P.length, nj = P[0].length;
    const N = P.map((row) => row.map(() => new THREE.Vector3()));
    const tris = [];
    for (let i = 0; i < ni - 1; i++) for (let j = 0; j < nj - 1; j++) {
      const a = [i, j], b = [i + 1, j], c = [i + 1, j + 1], d = [i, j + 1];
      tris.push({ v: flip ? [a, b, c] : [a, c, b], i, j }, { v: flip ? [a, c, d] : [a, d, c], i, j });
    }
    for (const t of tris) {
      const [a, b, c] = t.v.map(([i, j]) => P[i][j]);
      const n = b.clone().sub(a).cross(c.clone().sub(a));      // length weights by area
      for (const [i, j] of t.v) N[i][j].add(n);
    }
    for (const row of N) for (const n of row) { if (n.lengthSq() < 1e-12) n.set(0, 1, 0); else n.normalize(); }
    for (const t of tris) {
      const { color, surf } = paint(t.j, t.i);
      _c.set(color);
      for (const [i, j] of t.v) this.vert(bk, P[i][j], N[i][j], _c, surf);
    }
    return this;
  }

  // Lettering. `at(x, y)` maps metres from the start of the baseline (x along, y up) to a point.
  letters(text, at, h, color, { style = 'name', to = 'text' } = {}) {
    materials();
    const bk = this.bucket(to), n = new THREE.Vector3();
    let x = 0;
    _c.set(color);
    for (const ch of text.toUpperCase()) {
      const g = atlas.glyphs[style][ch];
      if (!g) continue;
      const w = g.w * h;
      if (ch !== ' ') {
        const p = [at(x, 0), at(x + w, 0), at(x + w, h), at(x, h)].map((v) => new THREE.Vector3(...v).applyMatrix4(this.m));
        n.copy(p[1]).sub(p[0]).cross(p[3].clone().sub(p[0])).normalize();
        const uv = [[g.u0, g.v0], [g.u1, g.v0], [g.u1, g.v1], [g.u0, g.v1]];
        for (const k of [0, 1, 2, 0, 2, 3]) this.vert(bk, p[k], n, _c, SURF.paint, uv[k][0], uv[k][1]);
      }
      x += w;
    }
    return this;
  }

  geometry(name) {
    const b = this.buckets[name];
    if (!b?.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    g.setAttribute('aSurf', new THREE.Float32BufferAttribute(b.surf, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

// Turn geometries ({solid, detail, glass, text, shade}, any of them null) into meshes under a group.
export function meshes(geos, { cast = true } = {}) {
  const mats = materials(), group = new THREE.Group();
  const add = (geo, mat, name, shadow, receive = true) => {
    if (!geo) return;
    const m = new THREE.Mesh(geo, mat);
    m.name = name; m.castShadow = shadow; m.receiveShadow = receive;
    m.userData.keepUnbaked = true;
    group.add(m);
  };
  add(geos.solid, mats.solid, 'solid', cast);
  add(geos.detail, mats.solid, 'detail', false);
  add(geos.glass, mats.glass, 'glass', false);
  add(geos.text, mats.text, 'text', false);
  add(geos.shade, mats.shade, 'shade', false, false);
  return group;
}

// Merge several {solid, detail, glass, text, shade} sets (each with its own matrix) into one.
export function merge(sets) {
  const out = {};
  for (const name of ['solid', 'detail', 'glass', 'text', 'shade']) {
    const list = sets.filter((s) => s.geos[name]).map((s) => {
      if (!s.matrix) return s.geos[name];
      const g = s.geos[name].clone();
      g.applyMatrix4(s.matrix);
      return g;
    });
    out[name] = list.length ? mergeGeometries(list, false) : null;
    if (out[name]) out[name].computeBoundingSphere();
  }
  return out;
}
