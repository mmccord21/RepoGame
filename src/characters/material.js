// One shader for every person. Colours come from a per-person palette (one entry per slot), and
// details too fine for the low-poly mesh (belt, zip, open jacket front, stripes, plaid, lips,
// stubble) are painted per pixel in the model's rest pose, so they stick to the body.
import * as THREE from 'three';
import { SLOT, SLOTS } from './rig.js';

const VERTEX_PARS = /* glsl */`
attribute float slot;
attribute vec4 puff;
attribute float ao;
uniform vec4 uPal[${SLOTS}];
uniform float uPuff[${SLOTS}];
uniform float uGirth;
uniform float uBlink;
uniform vec4 uFace;      // eye height, mouth height, mouth depth, lip strength
uniform vec4 uEye;       // eye spacing, eye depth, brow height
varying vec4 vPal;
varying vec3 vRest;
varying float vSlot;
varying float vAo;
`;

const VERTEX = /* glsl */`
int hhSlot = int(slot + 0.5);
vPal = uPal[hhSlot];
vSlot = slot;
vAo = ao;
vec3 transformed = vec3(position);
// the source eyes and brows are heavy black blocks: slim them, and blink
if (hhSlot == ${SLOT.EYE}) {
  float cx = sign(position.x) * uEye.x;
  transformed.x = cx + (position.x - cx) * 0.55;
  transformed.y = mix(uFace.x + (position.y - uFace.x) * 0.62, uFace.x, uBlink);
}
if (hhSlot == ${SLOT.BROW}) transformed.y = uEye.z + (position.y - uEye.z) * 0.6;
vRest = transformed;
transformed += puff.xyz * (uPuff[hhSlot] + uGirth * puff.w);
`;

const FRAGMENT_PARS = /* glsl */`
uniform vec4 uFace;
uniform vec4 uEye;
uniform float uBlink;
uniform vec4 uBelt;      // rgb, height
uniform vec4 uInner;     // shirt colour under an open jacket, half width of the opening
uniform vec4 uPattern;   // rgb, kind (1 stripes, 2 plaid, 3 pinstripe)
uniform vec4 uBand;      // rgb, height (reflective band)
uniform vec4 uCut;       // zip strength, collar height, stubble strength, waist height
uniform float uFill;     // soft light on this person alone, so a face reads at a doorway at night
varying vec4 vPal;
varying vec3 vRest;
varying float vSlot;
varying float vAo;
`;

const FRAGMENT = /* glsl */`
int hhSlot = int(vSlot + 0.5);
vec3 hhColor = vPal.rgb;
float hhRough = vPal.a;
bool torsoCloth = (hhSlot == ${SLOT.TOP} || hhSlot == ${SLOT.TOP2} || hhSlot == ${SLOT.TOP3});
if (torsoCloth) {
  float ax = abs(vRest.x);
  if (uPattern.a > 0.5 && hhSlot == ${SLOT.TOP}) {
    float kind = uPattern.a;
    float h = step(0.62, fract(vRest.y * (kind > 2.5 ? 2.0 : 17.0)));
    float v = step(0.62, fract((vRest.x + vRest.z * 0.4) * (kind > 2.5 ? 55.0 : 17.0)));
    float p = kind < 1.5 ? h : (kind < 2.5 ? (h + v) * 0.5 : v * step(0.8, fract(vRest.x * 55.0)));
    hhColor = mix(hhColor, uPattern.rgb, p);
  }
  if (ax < 0.2 && vRest.z > 0.045 && vRest.y > uCut.w && vRest.y < 1.53) {
    if (uInner.a > 0.0) {
      float w = mix(0.012, uInner.a, smoothstep(uCut.w + 0.12, 1.47, vRest.y));
      if (ax < w) { hhColor = uInner.rgb; hhRough = 0.9; }
      else if (ax < w + 0.016) hhColor *= 0.72;          // lapel / placket edge
    } else if (uCut.x > 0.0 && ax < 0.007) hhColor = mix(hhColor, vec3(0.03), uCut.x);
  }
  if (uCut.y > 0.0 && ax < 0.13 && vRest.y > uCut.y) hhColor *= 0.45;
  if (uBand.a > 0.0 && abs(vRest.y - uBand.a) < 0.016) { hhColor = uBand.rgb; hhRough = 0.35; }
}
if (uBelt.a > 0.0 && (torsoCloth || hhSlot == ${SLOT.BOTTOM} || hhSlot == ${SLOT.BOTTOM2}) && abs(vRest.y - uBelt.a) < 0.022 && abs(vRest.x) < 0.24) {
  hhColor = uBelt.rgb; hhRough = 0.45;
  if (abs(vRest.x) < 0.019 && vRest.z > 0.05) { hhColor = vec3(0.24, 0.19, 0.1); hhRough = 0.3; }
}
if (hhSlot == ${SLOT.SKIN} && vRest.z > uFace.z - 0.06 && vRest.y < uFace.x) {
  if (uCut.z > 0.0) {
    float jaw = smoothstep(uFace.y + 0.028, uFace.y + 0.006, vRest.y) * step(uFace.y - 0.07, vRest.y) * step(abs(vRest.x), 0.075);
    hhColor = mix(hhColor, hhColor * vec3(0.42, 0.4, 0.42), jaw * uCut.z);
  }
  // whites of the eyes around the (dark) source irises
  vec2 e = vec2((abs(vRest.x) - uEye.x) / 0.017, (vRest.y - uFace.x) / 0.0072);
  float white = (1.0 - smoothstep(0.7, 1.0, length(e))) * step(uEye.y - 0.035, vRest.z) * (1.0 - uBlink);
  hhColor = mix(hhColor, vec3(0.55, 0.52, 0.5), white);
  vec2 m = vec2(vRest.x / 0.027, (vRest.y - uFace.y - vRest.x * vRest.x * 4.0) / 0.0065);
  float lips = (1.0 - smoothstep(0.55, 1.1, length(m))) * step(uFace.z - 0.025, vRest.z) * uFace.w;
  hhColor = mix(hhColor, hhColor * vec3(0.66, 0.36, 0.36), lips);
}
// a little grain so cloth and hair don't look like moulded plastic
if (hhSlot != ${SLOT.EYE} && hhRough > 0.5) {
  vec3 q = vRest * 190.0;
  float grain = fract(sin(dot(floor(q), vec3(12.9898, 78.233, 37.719))) * 43758.5453) - 0.5;
  float fade = 1.0 - smoothstep(0.5, 1.6, length(fwidth(q)));
  hhColor *= 1.0 + grain * fade * ((hhSlot == ${SLOT.SKIN} || hhSlot == ${SLOT.UPARM} || hhSlot == ${SLOT.FOREARM}) ? 0.05 : 0.13);
}
bool bare = (hhSlot == ${SLOT.SKIN} || hhSlot == ${SLOT.HAIR});
diffuseColor.rgb = hhColor * (bare ? mix(1.0, vAo, 0.4) : vAo);
`;

export function makePersonMaterial() {
  const u = {
    uPal: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4(0.5, 0.5, 0.5, 0.8)) },
    uPuff: { value: new Array(SLOTS).fill(0) },
    uGirth: { value: 0 },
    uBlink: { value: 0 },
    uFace: { value: new THREE.Vector4(1.7, 1.63, 0.13, 1) },
    uEye: { value: new THREE.Vector4(0.037, 0.14, 1.71, 0) },
    uBelt: { value: new THREE.Vector4(0, 0, 0, 0) },
    uInner: { value: new THREE.Vector4(0, 0, 0, 0) },
    uPattern: { value: new THREE.Vector4(0, 0, 0, 0) },
    uBand: { value: new THREE.Vector4(0, 0, 0, 0) },
    uCut: { value: new THREE.Vector4(0, 0, 0, 1) },
    uFill: { value: 0 },
  };
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  m.userData.uniforms = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <color_fragment>', FRAGMENT)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = hhRough;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * uFill * (0.4 + 0.6 * max(dot(normal, vec3(0.45, 0.45, 0.77)), 0.0));`);
  };
  m.customProgramCacheKey = () => 'hh-person';
  return m;
}
