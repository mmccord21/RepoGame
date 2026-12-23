// Night: where the light comes from after dark, and what makes it read.
//  - Lamps that never move (streetlights, porch and shop lamps, lit windows, dock lamps) are painted
//    into a top-down light map that every lit material samples by world position, so any number of
//    them costs two texture reads. Builders register them with addLight().
//  - Lights that move or switch (motion-sensor floods, other cars' headlights, police and tow light
//    bars) are a short uniform array the same shader loops over.
//  - The night sky, contact shadows, headlight beams and the flood fixtures are drawn here too.
//  - isLit(x, z) / lightLevel(x, z) answer "would I be seen standing here?" for gameplay.
// Nothing here adds a THREE light, so no material ever recompiles when the night changes.
import * as THREE from 'three';
import { G, mulberry32 } from './game.js';
import { groundHeight } from './characters/ground.js';

const WARM = 0xffc27a;
const DYN = 10;                  // moving lights the shader can take at once

// ============================================================================================
// Shading: every lambert / phong / standard material gets the light map, the moving lights and a
// little darkening at the foot of walls and cars.
// ============================================================================================
// A clone of this texture is itself, so the copy of the uniforms each material gets still points here.
class SharedTexture extends THREE.DataTexture { clone() { return this; } }

const mapTexture = new SharedTexture(new Uint8Array(4), 1, 1);
mapTexture.magFilter = mapTexture.minFilter = THREE.LinearFilter;
mapTexture.generateMipmaps = false;
mapTexture.needsUpdate = true;

// Typed arrays are shared by reference between materials (plain numbers would be copied).
const uniforms = {
  uNlMap: { value: mapTexture },
  uNlRect: { value: new Float32Array(4) },      // minX, minZ, 1 / width, 1 / depth
  uNlParams: { value: new Float32Array(4) },    // lamp strength, moving lights in use, wall-foot shade
  uNlPos: { value: new Float32Array(DYN * 4) }, // xyz, range
  uNlDir: { value: new Float32Array(DYN * 4) }, // xyz, cos of the outer angle (-1: all round)
  uNlCol: { value: new Float32Array(DYN * 4) },
};

const LIT = '#if defined( LAMBERT ) || defined( PHONG ) || defined( STANDARD )';
const VERTEX_PARS = `
${LIT}
  #define NL_LIT
  varying vec3 vNlPos;
#endif
`;
const VERTEX = `
#ifdef NL_LIT
  {
    vec4 nlW = vec4( transformed, 1.0 );
    #ifdef USE_BATCHING
      nlW = batchingMatrix * nlW;
    #endif
    #ifdef USE_INSTANCING
      nlW = instanceMatrix * nlW;
    #endif
    vNlPos = ( modelMatrix * nlW ).xyz;
  }
#endif
`;
const FRAGMENT_PARS = `
${LIT}
  varying vec3 vNlPos;
  uniform sampler2D uNlMap;
  uniform vec4 uNlRect;
  uniform vec4 uNlParams;
  uniform vec4 uNlPos[ ${DYN} ];
  uniform vec4 uNlDir[ ${DYN} ];
  uniform vec4 uNlCol[ ${DYN} ];
  vec3 nlLight( const in vec3 pos, const in vec3 n ) {
    vec3 sum = vec3( 0.0 );
    if ( uNlParams.x > 0.0 ) {
      // sample a little way out from a wall, so its two faces don't light the same
      vec2 uv = ( pos.xz + n.xz * 0.7 - uNlRect.xy ) * uNlRect.zw;
      if ( uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0 ) {
        vec3 low = textureLod( uNlMap, vec2( uv.x, uv.y * 0.5 ), 0.0 ).rgb;        // lamps near head height
        vec3 high = textureLod( uNlMap, vec2( uv.x, uv.y * 0.5 + 0.5 ), 0.0 ).rgb; // tall ones
        sum += ( low * low * ( 1.0 - smoothstep( 2.7, 5.2, pos.y ) )
               + high * high * ( 1.0 - smoothstep( 5.0, 8.8, pos.y ) ) ) * 4.0 * uNlParams.x;
      }
    }
    int count = int( uNlParams.y );
    for ( int i = 0; i < count; i ++ ) {
      vec3 toLight = uNlPos[ i ].xyz - pos;
      float d = length( toLight );
      if ( d >= uNlPos[ i ].w ) continue;
      vec3 l = toLight / max( d, 0.001 );
      float fall = 1.0 - d / uNlPos[ i ].w;
      float cone = uNlDir[ i ].w <= -1.0 ? 1.0 : smoothstep( uNlDir[ i ].w, uNlDir[ i ].w + 0.22, dot( -l, uNlDir[ i ].xyz ) );
      sum += uNlCol[ i ].rgb * ( fall * fall * cone * clamp( dot( n, l ) * 0.65 + 0.35, 0.0, 1.0 ) );
    }
    return sum;
  }
#endif
`;
const FRAGMENT = `
#if defined( RE_IndirectDiffuse ) && ( defined( LAMBERT ) || defined( PHONG ) || defined( STANDARD ) )
  {
    vec3 nlN = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
    if ( uNlParams.x > 0.0 || uNlParams.y > 0.0 ) {
      vec3 nl = nlLight( vNlPos, nlN );
      #ifdef STANDARD
        reflectedLight.indirectDiffuse += nl * material.diffuseContribution;
      #else
        reflectedLight.indirectDiffuse += nl * material.diffuseColor;
      #endif
    }
    // the foot of anything upright is a little darker: it sits on the ground
    float nlFoot = 1.0 - uNlParams.z * ( 1.0 - smoothstep( 0.0, 1.1, vNlPos.y ) ) * ( 1.0 - abs( nlN.y ) );
    reflectedLight.directDiffuse *= nlFoot;
    reflectedLight.indirectDiffuse *= nlFoot;
  }
#endif
`;

let installed = false;
// Call before the first material compiles. Left out on a Low-preset load: nothing extra to run.
export function installNightShading() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;
  C.shadowmap_pars_vertex += VERTEX_PARS;
  C.worldpos_vertex += VERTEX;
  C.lights_pars_begin += FRAGMENT_PARS;
  C.lights_fragment_end += FRAGMENT;
  for (const k of ['lambert', 'phong', 'standard', 'physical']) Object.assign(THREE.ShaderLib[k].uniforms, uniforms);
}
const rich = () => G.quality?.nightRich ?? false;
// True when lamps light the ground themselves, so the painted pools of light under them aren't needed.
export const usingLightMap = () => installed && rich();

// ============================================================================================
// Fixed lamps
// ============================================================================================
const lamps = [];
let mapDirty = true, grid = null;
const _c = new THREE.Color();

// A lamp that never moves. r: how far it reaches (m); i: strength; (nx, nz): the way a wall lamp
// faces, so it doesn't light the back of its own wall.
export function addLight({ x, y = 3, z, r = 6, i = 1, color = WARM, nx = 0, nz = 0 }) {
  _c.set(color);
  lamps.push({ x, y, z, r, i, cr: _c.r, cg: _c.g, cb: _c.b, nx, nz });
  mapDirty = true;
  grid = null;
}

const falloff = (q) => { const a = 1 - q * q; return (a * a) / (1 + 5 * q * q); };
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const facing = (l, dx, dz) => (l.nx || l.nz ? smooth(-0.8, 0.5, dx * l.nx + dz * l.nz) : 1);

function buildMap() {
  mapDirty = false;
  if (!lamps.length) return;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const l of lamps) {
    minX = Math.min(minX, l.x - l.r); maxX = Math.max(maxX, l.x + l.r);
    minZ = Math.min(minZ, l.z - l.r); maxZ = Math.max(maxZ, l.z + l.r);
  }
  minX -= 2; minZ -= 2; maxX += 2; maxZ += 2;
  const ppm = Math.min(1.25, 2000 / (maxX - minX), 2000 / (maxZ - minZ));  // both halves fit 4096
  const W = Math.ceil((maxX - minX) * ppm), H = Math.ceil((maxZ - minZ) * ppm);
  const sum = new Float32Array(W * H * 2 * 3);
  for (const l of lamps) {
    const half = l.y > 4.5 ? H : 0;
    const x0 = Math.max(0, Math.floor((l.x - l.r - minX) * ppm)), x1 = Math.min(W - 1, Math.ceil((l.x + l.r - minX) * ppm));
    const z0 = Math.max(0, Math.floor((l.z - l.r - minZ) * ppm)), z1 = Math.min(H - 1, Math.ceil((l.z + l.r - minZ) * ppm));
    for (let pz = z0; pz <= z1; pz++) {
      const dz = (pz + 0.5) / ppm + minZ - l.z;
      for (let px = x0; px <= x1; px++) {
        const dx = (px + 0.5) / ppm + minX - l.x, d = Math.hypot(dx, dz);
        if (d >= l.r) continue;
        const k = falloff(d / l.r) * facing(l, dx, dz) * l.i;
        const at = ((half + pz) * W + px) * 3;
        sum[at] += l.cr * k; sum[at + 1] += l.cg * k; sum[at + 2] += l.cb * k;
      }
    }
  }
  // stored as the square root of a quarter of the value: more steps in the dim end
  const data = new Uint8Array(W * H * 2 * 4);
  for (let p = 0; p < W * H * 2; p++) {
    for (let k = 0; k < 3; k++) data[p * 4 + k] = Math.round(Math.min(1, Math.sqrt(sum[p * 3 + k] / 4)) * 255);
    data[p * 4 + 3] = 255;
  }
  mapTexture.dispose();               // the size changes, so the GPU copy is made again
  mapTexture.image = { data, width: W, height: H * 2 };
  mapTexture.needsUpdate = true;
  uniforms.uNlRect.value.set([minX, minZ, ppm / W, ppm / H]);
}

// ============================================================================================
// Motion-sensor floodlights
// ============================================================================================
const HOLD = 14;                 // s a flood stays on after the last movement
const floods = [];

// A fixture at (x, y, z) on a wall facing (nx, nz). It switches on when you move in front of it.
export function addFlood({ x, y = 2.6, z, nx = 0, nz = 1 }) {
  floods.push({ x, y, z, nx, nz, left: 0, on: 0 });
}
export const floodList = () => floods;

let lastWalk = null;
function updateFloods(dt, night) {
  const movers = [];
  const truck = G.truck, W = G.walker;
  if (truck && G.mode === 'truck') {
    if (Math.abs(truck.speed) > 0.6) movers.push(truck);
  }
  if (W && G.mode === 'foot') {
    if (lastWalk && Math.hypot(W.x - lastWalk.x, W.z - lastWalk.z) > dt * 0.4) movers.push(W);
    lastWalk = { x: W.x, z: W.z };
  } else lastWalk = null;
  for (const f of floods) {
    if (night) {
      for (const m of movers) {
        const dx = m.x - f.x, dz = m.z - f.z;
        const front = dx * f.nx + dz * f.nz;
        if (front > -1.5 && dx * dx + dz * dz < (m === W ? 72 : 120)) f.left = HOLD;
      }
    } else f.left = 0;
    f.left = Math.max(0, f.left - dt);
    f.on = f.left > 0 ? Math.min(1, f.on + dt * 12) : Math.max(0, f.on - dt * 2.5);
  }
}

// ============================================================================================
// Would you be seen? (for gameplay)
// ============================================================================================
const CELL = 16;
function cellsFor() {
  grid = new Map();
  for (const l of lamps) {
    for (let i = Math.floor((l.x - l.r) / CELL); i <= Math.floor((l.x + l.r) / CELL); i++) {
      for (let j = Math.floor((l.z - l.r) / CELL); j <= Math.floor((l.z + l.r) / CELL); j++) {
        const k = `${i},${j}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(l);
      }
    }
  }
}
// How much (x, z) is inside a cone of light from (ox, oz) pointing along (fx, fz).
function inCone(x, z, ox, oz, fx, fz, range, cos) {
  const dx = x - ox, dz = z - oz, d = Math.hypot(dx, dz);
  if (d > range || d < 0.01) return d < 0.01 ? 1 : 0;
  return smooth(cos - 0.08, cos + 0.05, (dx * fx + dz * fz) / d) * (1 - (d / range) ** 2);
}

// 0 (pitch dark) .. 1 (broad daylight) at a spot on the ground.
export function lightLevel(x, z) {
  const night = G.world?.night ?? 0;
  if (night < 0.3) return 1;
  let v = 0.05 + (1 - night);                       // moonlight, and what's left of the day
  if (!grid) cellsFor();
  for (const l of grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) || []) {
    const dx = x - l.x, dz = z - l.z, d = Math.hypot(dx, dz);
    if (d < l.r) v += falloff(d / l.r) * facing(l, dx, dz) * l.i * (l.y > 4.5 ? 0.6 : 0.8);
  }
  for (const f of floods) if (f.on > 0) v += inCone(x, z, f.x, f.z, f.nx, f.nz, 12, 0.3) * f.on;
  const t = G.truck;
  if (t && truckLightsOn()) v += inCone(x, z, t.x + t.fx * t.length / 2, t.z + t.fz * t.length / 2, t.fx, t.fz, 30, 0.88);
  const W = G.walker;
  if (W && G.mode === 'foot' && flashlightOn()) v += inCone(x, z, W.x, W.z, Math.sin(W.rot), Math.cos(W.rot), 18, 0.92);
  return Math.min(1, v);
}
export const isLit = (x, z) => lightLevel(x, z) > 0.28;

// ---------------- Truck lamps and the flashlight ----------------
let torch = true;
export const dark = () => { const h = G.state?.hours ?? 12; return h < 6.5 || h >= 19; };
// Headlights are on while you're at the wheel; you kill them when you get out.
export const truckLightsOn = () => dark() && G.mode === 'truck';
export const flashlightOn = () => torch && dark() && G.mode === 'foot';
addEventListener('keydown', (e) => {
  if (e.code === 'KeyL' && !e.repeat && G.mode === 'foot' && !G.phoneOpen && !G.dialogOpen) torch = !torch;
});

// ============================================================================================
// Spot cookies and beams
// ============================================================================================
function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const blob = (g, x, y, rx, ry, a) => {
  g.save(); g.translate(x, y); g.scale(rx, ry);
  const grd = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  grd.addColorStop(0, `rgba(255,255,255,${a})`); grd.addColorStop(0.55, `rgba(255,255,255,${a * 0.55})`); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill(); g.restore();
};
let cookies = null;
// What the spot light throws: low beams (two hot spots, little above the cut-off) or a torch ring.
export function spotCookies() {
  cookies ||= {
    headlight: canvasTex(256, (g, s) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
      g.globalCompositeOperation = 'lighter';
      blob(g, s * 0.5, s * 0.6, s * 0.49, s * 0.3, 0.55);
      blob(g, s * 0.34, s * 0.55, s * 0.2, s * 0.15, 0.6);
      blob(g, s * 0.66, s * 0.55, s * 0.2, s * 0.15, 0.6);
      blob(g, s * 0.5, s * 0.52, s * 0.13, s * 0.1, 0.45);
      const cut = g.createLinearGradient(0, s * 0.36, 0, s * 0.52);
      cut.addColorStop(0, 'rgba(0,0,0,0.92)'); cut.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = cut; g.fillRect(0, 0, s, s * 0.52);
    }),
    torch: canvasTex(256, (g, s) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
      g.globalCompositeOperation = 'lighter';
      blob(g, s / 2, s / 2, s * 0.5, s * 0.5, 0.45);
      blob(g, s / 2, s / 2, s * 0.24, s * 0.24, 0.75);
      g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = s * 0.03;
      g.beginPath(); g.arc(s / 2, s / 2, s * 0.34, 0, Math.PI * 2); g.stroke();
    }),
  };
  return cookies;
}

// The shafts you see in night air: thin additive cones, brightest at the lamp and seen edge-on.
const beamStrength = { value: 0 };
function beamMaterial(color, k) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: beamStrength, uK: { value: k } },
    vertexShader: `varying float vT; varying vec3 vN; varying vec3 vView;
      void main() {
        vT = uv.y;                       // 1 at the lamp, 0 at the far end
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vView = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; uniform float uStrength; uniform float uK;
      varying float vT; varying vec3 vN; varying vec3 vView;
      void main() {
        float edge = pow(abs(dot(normalize(vN), normalize(vView))), 2.0);
        float near = smoothstep(0.5, 4.0, length(vView));
        gl_FragColor = vec4(uColor, uK * uStrength * edge * vT * vT * near);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}
function cone(length, radius, x = 0, dip = 0) {
  const g = new THREE.ConeGeometry(radius, length, 20, 1, true);
  g.translate(0, -length / 2, 0);        // apex at the origin
  g.rotateX(-Math.PI / 2);               // pointing +z
  g.scale(1, 0.55, 1);
  g.rotateX(dip);
  g.translate(x, 0, 0);
  return g;
}
const mergeGeo = (list) => {
  const out = new THREE.BufferGeometry();
  const pos = [], nrm = [], uv = [];
  for (const g of list) {
    const n = g.toNonIndexed();
    pos.push(...n.attributes.position.array); nrm.push(...n.attributes.normal.array); uv.push(...n.attributes.uv.array);
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return out;
};
export function makeHeadlightBeams() {
  const m = new THREE.Mesh(mergeGeo([cone(11, 1.9, -0.72, 0.09), cone(11, 1.9, 0.72, 0.09)]), beamMaterial(0xfff0d2, 0.065));
  m.frustumCulled = false; m.visible = false; m.userData.keepUnbaked = true; m.renderOrder = 2;
  return m;
}
export function makeTorchBeam() {
  const m = new THREE.Mesh(mergeGeo([cone(7, 1.5)]), beamMaterial(0xeaf2ff, 0.1));
  m.frustumCulled = false; m.visible = false; m.userData.keepUnbaked = true; m.renderOrder = 2;
  return m;
}

// ============================================================================================
// Contact shadows: a soft dark patch under every car and person, and along the foot of buildings.
// ============================================================================================
const shadowSources = [];
// fn(add) is called every frame; add(x, z, rot, width, length, { y, strength, core }) lays a patch.
export function addShadowSource(fn) { shadowSources.push(fn); }

const MAX_BLOBS = 320;
const contactShared = { uAmount: { value: 1 } };
let blobs = null, blobShade = null, skirts = null;

function contactMaterials() {
  const fade = '1.0 - smoothstep(80.0, 150.0, -mv.z)';
  const base = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
  const blobMat = new THREE.ShaderMaterial({
    ...base, uniforms: contactShared,
    vertexShader: `attribute vec2 aShade; varying vec2 vP; varying vec2 vShade; varying float vFade;
      void main() {
        vP = position.xz * 2.0; vShade = aShade;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vFade = ${fade};
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float uAmount; varying vec2 vP; varying vec2 vShade; varying float vFade;
      void main() {
        vec2 q = max(abs(vP) - vec2(vShade.y), 0.0) / max(1.0 - vShade.y, 0.001);
        float a = 1.0 - smoothstep(0.0, 1.0, length(q));
        gl_FragColor = vec4(0.0, 0.0, 0.0, a * vShade.x * uAmount * vFade);
      }`,
  });
  const skirtMat = new THREE.ShaderMaterial({
    ...base, uniforms: contactShared, side: THREE.DoubleSide,
    vertexShader: `attribute float aAlpha; varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vA = aAlpha * (${fade});
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float uAmount; varying float vA;
      void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, vA * vA * uAmount); }`,
  });
  return { blobMat, skirtMat };
}

// A ring round each building footprint (dark at the wall, gone 1.3 m out) and a disc under each tree.
function buildSkirts(material) {
  const pos = [], alpha = [];
  const tri = (a, b, c) => { for (const [x, z, k, y] of [a, b, c]) { pos.push(x, y ?? 0.095, z); alpha.push(k); } };
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  const lm = G.world.landmark;            // its collider is a loose square round it: no ring there
  for (const c of G.world.colliders) {
    const w = c.maxX - c.minX, d = c.maxZ - c.minZ;
    if (c.vehicleOnly || Math.min(w, d) < 1.2 || Math.max(w, d) > 70) continue;
    if (lm && Math.abs((c.minX + c.maxX) / 2 - lm.x) < 8 && Math.abs((c.minZ + c.maxZ) / 2 - lm.z) < 8) continue;
    const s = Math.min(1.3, 0.45 * Math.min(w, d) + 0.3), k = 0.82;
    const inner = [[c.minX, c.minZ], [c.maxX, c.minZ], [c.maxX, c.maxZ], [c.minX, c.maxZ]];
    const out = [[[-s, 0], [0, -s]], [[0, -s], [s, 0]], [[s, 0], [0, s]], [[0, s], [-s, 0]]];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, [ax, az] = inner[i], [bx, bz] = inner[j];
      const [ox, oz] = out[i][1], [px, pz] = out[j][0];              // the edge's outward offset at both ends
      quad([ax, az, k], [bx, bz, k], [bx + px, bz + pz, 0], [ax + ox, az + oz, 0]);
      const [e1, e2] = out[i];                                       // round the corner
      const mx = (e1[0] + e2[0]) * 0.72, mz = (e1[1] + e2[1]) * 0.72;
      tri([ax, az, k], [ax + e2[0], az + e2[1], 0], [ax + mx, az + mz, 0]);
      tri([ax, az, k], [ax + mx, az + mz, 0], [ax + e1[0], az + e1[1], 0]);
    }
  }
  for (const t of G.world.treeSpots) {
    if (t.far) continue;
    const r = 1.5 * (t.s || 1);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, b = ((i + 1) / 12) * Math.PI * 2;
      tri([t.x, t.z, 0.75], [t.x + Math.cos(a) * r, t.z + Math.sin(a) * r, 0], [t.x + Math.cos(b) * r, t.z + Math.sin(b) * r, 0]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aAlpha', new THREE.Float32BufferAttribute(alpha, 1));
  const m = new THREE.Mesh(g, material);
  m.userData.keepUnbaked = true; m.frustumCulled = false; m.renderOrder = -2;
  return m;
}

function buildContacts(scene) {
  const { blobMat, skirtMat } = contactMaterials();
  const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  blobShade = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BLOBS * 2), 2);
  quad.setAttribute('aShade', blobShade);
  blobs = new THREE.InstancedMesh(quad, blobMat, MAX_BLOBS);
  blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  blobShade.setUsage(THREE.DynamicDrawUsage);
  blobs.frustumCulled = false; blobs.userData.keepUnbaked = true; blobs.renderOrder = -1;
  skirts = buildSkirts(skirtMat);
  scene.add(skirts, blobs);
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
function updateContacts() {
  const cam = G.camera.position;
  let n = 0;
  const add = (x, z, rot, width, length, { y = 0.065, strength = 0.62, core = 0.5 } = {}) => {
    if (n >= MAX_BLOBS || Math.abs(x - cam.x) > 150 || Math.abs(z - cam.z) > 150) return;
    blobs.setMatrixAt(n, _m.compose(_p.set(x, y, z), _q.setFromAxisAngle(UP, rot), _s.set(width, 1, length)));
    blobShade.array[n * 2] = strength; blobShade.array[n * 2 + 1] = core;
    n++;
  };
  const car = (c, x = c.x, z = c.z, rot = c.rot) => {
    if ((c.v ?? c).mesh?.visible === false) return;            // hidden (a door scene), so no shadow either
    add(x, z, rot, c.width * 1.45, c.length * 1.18, { strength: 0.7, core: 0.55 });
  };
  for (const c of G.parked) car(c);
  for (const c of G.traffic) car(c, c.v.x, c.v.z, c.v.rot);
  if (G.target && G.target.mesh?.visible) car(G.target);
  if (G.cop) car(G.cop.v);
  if (G.truck) car(G.truck);
  for (const t of G.tarps) if (!t.lifted) add(t.x, t.z, 0, 2.9, 5.6, { strength: 0.6, core: 0.6 });
  if (G.targetTarp?.visible) add(G.targetTarp.position.x, G.targetTarp.position.z, G.target?.rot || 0, 2.9, 5.6, { strength: 0.6, core: 0.6 });
  const person = (mesh) => {
    if (!mesh?.visible) return;
    const { x, y, z } = mesh.position;
    add(x, z, 0, 1.15, 1.15, { y: Math.max(y, groundHeight(x, z)) + 0.02, strength: 0.6, core: 0.1 });
  };
  for (const p of G.people) if (Math.abs(p.x - cam.x) < 70 && Math.abs(p.z - cam.z) < 70) person(p.mesh);
  person(G.owner?.mesh);
  if (G.mode === 'foot' && G.walker && G.walker.mesh?.visible !== false) add(G.walker.x, G.walker.z, 0, 1.15, 1.15, { y: Math.max(G.walker.y, groundHeight(G.walker.x, G.walker.z)) + 0.02, strength: 0.6, core: 0.1 });
  for (const fn of shadowSources) fn(add);
  blobs.count = n;
  blobs.instanceMatrix.needsUpdate = true;
  blobShade.needsUpdate = true;
}

// ============================================================================================
// Night sky: stars and a moon, all in one dome drawn where nothing else is.
// ============================================================================================
// Which way the moon is (and where the moonlight comes from): east at dusk, north at midnight,
// west by dawn. `lift` raises it for the light, so shadows aren't endless.
export function moonDirection(h, out, lift = 0) {
  const t = Math.max(0, Math.min(1, ((((h + 6) % 24) + 24) % 24) / 12));
  const a = t * Math.PI;
  return out.set(Math.cos(a), 0.2 + 0.16 * Math.sin(a) + lift, Math.sin(a) * 0.9 + 0.12).normalize();
}

const SKY = { zenith: 0x060a18, horizon: 0x151d36 };
let dome = null;
function buildSky(scene) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uFade: { value: 0 }, uTime: { value: 0 }, uMoon: { value: new THREE.Vector3(0, 1, 0) },
      uZenith: { value: new THREE.Color(SKY.zenith) }, uHorizon: { value: new THREE.Color(SKY.horizon) },
    },
    vertexShader: `varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;   // as far as it gets
      }`,
    fragmentShader: `uniform float uFade; uniform float uTime; uniform vec3 uMoon; uniform vec3 uZenith; uniform vec3 uHorizon;
      varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.13)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      // one layer of stars: a few cells of a 3D grid hold one
      vec3 stars(vec3 d, float scale, float rare, float size) {
        vec3 p = d * scale, c = floor(p);
        float h = hash(c);
        if (h < rare) return vec3(0.0);
        vec3 at = c + 0.3 + 0.4 * vec3(hash(c + 7.0), hash(c + 13.0), hash(c + 29.0));
        float r = length(p - normalize(at) * scale);
        float k = smoothstep(size, 0.0, r) * (0.25 + 1.7 * pow(fract(h * 97.0), 3.0));   // few bright, many faint
        k *= 0.8 + 0.2 * sin(uTime * (1.5 + 3.0 * fract(h * 31.0)) + h * 300.0);
        return mix(vec3(0.75, 0.84, 1.0), vec3(1.0, 0.9, 0.76), fract(h * 53.0)) * k;
      }
      void main() {
        vec3 d = normalize(vDir);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(up, 0.55));
        col += vec3(0.030, 0.018, 0.012) * pow(1.0 - up, 6.0);                 // the town's own glow
        float clear = smoothstep(0.02, 0.22, d.y);
        float moonCos = dot(d, uMoon);
        float band = noise(d * 3.0 + 5.0) * noise(d * 9.0);                     // clumps the small stars
        col += (stars(d, 210.0, 0.9955, 0.5) + stars(d, 420.0, 0.996 - band * 0.03, 0.55) * 0.3) * clear * (1.0 - smoothstep(0.985, 0.999, moonCos));
        // the moon: a lit disc with darker seas, and a halo
        const float R = 0.024;
        float away = sqrt(max(0.0, 2.0 - 2.0 * moonCos));
        if (away < R * 1.1) {
          vec3 sea = d * 90.0;
          float face = 1.0 - 0.34 * smoothstep(0.42, 0.72, noise(sea) * 0.7 + noise(sea * 2.7) * 0.3);
          face *= 0.86 + 0.14 * sqrt(max(0.0, 1.0 - (away * away) / (R * R)));
          col = mix(col, vec3(1.25, 1.3, 1.38) * face, smoothstep(R * 1.06, R * 0.94, away));
        }
        col += vec3(0.20, 0.25, 0.38) * (exp(-away * 26.0) * 0.55 + exp(-away * 5.0) * 0.12) * smoothstep(R * 0.9, R * 1.3, away);
        gl_FragColor = vec4(col, uFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
  });
  dome = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), material);
  dome.frustumCulled = false; dome.renderOrder = -10; dome.visible = false; dome.userData.keepUnbaked = true;
  scene.add(dome);
}
// How much of the night sky is over the painted dusk or dawn one.
export function skyFade(h) {
  if (h >= 12) return smooth(18.85, 19.6, h);
  return 1 - smooth(5.6, 6.5, h);
}

// ============================================================================================
// Flood fixtures
// ============================================================================================
let fixtures = null, halos = null;
function buildFixtures(scene) {
  if (!floods.length) return;
  const n = floods.length;
  fixtures = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.14, 0.1), new THREE.MeshBasicMaterial(), n);
  floods.forEach((f, i) => {
    _m.compose(_p.set(f.x + f.nx * 0.08, f.y, f.z + f.nz * 0.08), _q.setFromAxisAngle(UP, Math.atan2(f.nx, f.nz)), _s.set(1, 1, 1));
    fixtures.setMatrixAt(i, _m);
    fixtures.setColorAt(i, _c.set(0x3a3e44));
  });
  fixtures.computeBoundingSphere();
  fixtures.userData.keepUnbaked = true;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(-1000), 3));
  const glow = canvasTex(64, (g) => blob(g, 32, 32, 32, 32, 1));
  halos = new THREE.Points(geo, new THREE.PointsMaterial({ map: glow, color: 0xfff1d8, size: 0.9, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  halos.frustumCulled = false; halos.userData.keepUnbaked = true;
  scene.add(fixtures, halos);
}
function updateFixtures() {
  if (!fixtures) return;
  const pos = halos.geometry.attributes.position;
  let any = false;
  floods.forEach((f, i) => {
    if (f.on === f.shown) return;
    f.shown = f.on; any = true;
    fixtures.setColorAt(i, _c.set(0x3a3e44).lerp(new THREE.Color(3, 2.8, 2.5), f.on));
    if (f.on > 0.05) pos.setXYZ(i, f.x + f.nx * 0.2, f.y, f.z + f.nz * 0.2); else pos.setXYZ(i, 0, -1000, 0);
  });
  if (any) { fixtures.instanceColor.needsUpdate = true; pos.needsUpdate = true; }
}

// ============================================================================================
// Moving lights
// ============================================================================================
let used = 0;
function lamp(x, y, z, range, color, k, dx = 0, dy = -1, dz = 0, cos = -1) {
  if (used >= DYN) return;
  const i = used++ * 4;
  _c.set(color);
  uniforms.uNlPos.value.set([x, y, z, range], i);
  uniforms.uNlDir.value.set([dx, dy, dz, cos], i);
  uniforms.uNlCol.value.set([_c.r * k, _c.g * k, _c.b * k, 0], i);
}
const headlamps = (c, k = 2.6) => {
  const fx = Math.sin(c.rot), fz = Math.cos(c.rot), ahead = (c.length || 4.6) / 2;
  lamp(c.x + fx * ahead, 1.0, c.z + fz * ahead, 22, 0xffeecb, k, fx * 0.975, -0.22, fz * 0.975, 0.78);
};
function movingLights(t, night) {
  used = 0;
  const F = G.focus;
  if (!F) return;
  for (const f of floods) {
    if (f.on <= 0 || Math.hypot(f.x - F.x, f.z - F.z) > 90) continue;
    lamp(f.x + f.nx * 0.5, f.y, f.z + f.nz * 0.5, 15, 0xfff0d8, 2.6 * f.on, f.nx * 0.72, -0.7, f.nz * 0.72, 0.15);
    if (used >= 3) break;
  }
  const beat = Math.floor(t * 6) % 2;
  if (G.cop) lamp(G.cop.v.x, 2.1, G.cop.v.z, 24, beat ? 0xff2a20 : 0x2a50ff, 3.2);
  const P = G.patrol?.boat;
  if (P) lamp(P.x, 2.4, P.z, 24, beat ? 0x2a50ff : 0xff2a20, 3.2);
  if (!night) return;
  const truck = G.truck;
  if (truck && truck.mesh?.visible !== false) {
    if (G.hook.active || G.state.job?.hooked) {
      lamp(truck.x, 2.8, truck.z, 16, 0xffa018, Math.floor(t * 5) % 2 ? 2.6 : 0.5);
    }
    const back = truck.length / 2 + 0.2;      // tail lamps on the road behind
    lamp(truck.x - truck.fx * back, 0.9, truck.z - truck.fz * back, 4.5, 0xff2a18, G.mode === 'truck' ? 1.6 : 0.5);
  }
  const cars = G.traffic.map((c) => c.v);
  if (G.cop) cars.push(G.cop.v);
  if (G.target?.mode === 'driving') cars.push(G.target);
  cars.sort((a, b) => Math.hypot(a.x - F.x, a.z - F.z) - Math.hypot(b.x - F.x, b.z - F.z));
  for (const c of cars) {
    if (used >= DYN || Math.hypot(c.x - F.x, c.z - F.z) > 110) break;
    headlamps(c);
  }
}

// A door scene hides things while the game loop is paused: redo what follows them.
export function restageNightLights() {
  if (!built) return;
  if (blobs.visible) updateContacts();
  if (usingLightMap()) { movingLights(clock, dark()); uniforms.uNlParams.value[1] = used; }
}

// ============================================================================================
// Per frame
// ============================================================================================
let built = false, clock = 0;
// Models that list where their lamps are (the airfield buildings, the flight school).
function adoptLamps(scene) {
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    for (const p of o.userData.lightSpots || []) {
      const w = o.localToWorld(p.clone());
      addLight({ x: w.x, y: w.y, z: w.z, r: w.y > 4.5 ? 17 : 9, i: 1.15 });
    }
  });
}
// Called once a frame from updateLighting. `night` is the on/off switch for lamps and headlights.
export function updateNightLights(dt, hours, night) {
  clock += dt;
  if (!built) {                      // every site has been built by now
    built = true;
    adoptLamps(G.scene);
    buildContacts(G.scene);
    buildSky(G.scene);
    buildFixtures(G.scene);
  }
  const show = rich();
  const amount = G.world.night;
  if (mapDirty && installed && show) buildMap();
  updateFloods(dt, night);

  const fade = skyFade(hours);
  dome.visible = show && fade > 0.005;          // not on Low: one more draw, which it can't spare
  if (dome.visible) {
    dome.material.uniforms.uFade.value = fade;
    dome.material.uniforms.uTime.value = clock;
    moonDirection(hours, dome.material.uniforms.uMoon.value);
    dome.material.uniforms.uHorizon.value.copy(G.scene.fog.color);   // the distance fades into the sky
  }

  blobs.visible = skirts.visible = show;
  if (show) {
    contactShared.uAmount.value = 0.85 + 0.15 * amount;
    updateContacts();
  }
  if (fixtures) fixtures.visible = halos.visible = show;
  if (show) updateFixtures();
  beamStrength.value = show ? Math.max(0, Math.min(1, (amount - 0.3) / 0.5)) : 0;

  const params = uniforms.uNlParams.value;
  if (usingLightMap()) {
    movingLights(clock, night);
    params[0] = smooth(0.1, 0.65, amount);      // lamps come on through the sunset
    params[1] = used;
    params[2] = 0.38;
  } else params[0] = params[1] = params[2] = 0;
}

// For the console: G.night.isLit(x, z), and what's registered.
G.night = { isLit, lightLevel, lamps, floods, uniforms, mapTexture };
export const houseHash = (x, z) => mulberry32((Math.round(x * 10) * 73856093) ^ (Math.round(z * 10) * 19349663))();
