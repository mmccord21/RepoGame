// Renderer, scene, camera, skies (HDRI + fallback), bloom, the time-of-day grade and the graphics-quality presets.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { PRESETS, loadGfx, saveGfx } from './quality.js';
import { G } from './game.js';
import { installNightShading, updateNightLights } from './nightlights.js';

const canvas = document.getElementById('game');
export const gfx = loadGfx();
// Before anything compiles: the night shading goes into every lit material (not on a Low load).
if (PRESETS[gfx.preset].nightRich) installNightShading();
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 1500);
// Image-based lighting for reflections on PBR materials (cars, glass, chrome).
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(makeSkyEnv(), 0.03).texture;
// A simple outdoor environment for reflections: sky gradient above, dark ground below, soft sun spot.
function makeSkyEnv() {
  const env = new THREE.Scene();
  const geo = new THREE.SphereGeometry(50, 32, 16);
  const cols = [];
  const pos = geo.attributes.position, c = new THREE.Color();
  const sky = new THREE.Color(0x8fb8e0), horizon = new THREE.Color(0xd8e4ee), ground = new THREE.Color(0x3a3d36);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 50;
    if (y > 0) c.copy(horizon).lerp(sky, Math.min(1, y * 1.6)); else c.copy(horizon).lerp(ground, Math.min(1, -y * 4));
    cols.push(c.r * 0.9, c.g * 0.9, c.b * 0.9);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  env.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const sun = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.4, 1.2) }));
  sun.position.set(25, 35, 15);
  env.add(sun);
  return env;
}
// Real skies (CC0 HDRIs from Poly Haven): used as the background and for image-based lighting.
const sky = {};
const fallbackEnv = scene.environment;
for (const k of ['day', 'dusk']) {
  new HDRLoader().load(`/hdri/${k}.hdr`, (tex) => {
    tex.mapping = THREE.EquirectangularReflectionMapping;
    sky[k] = tex;
    sky[k + 'Env'] = pmrem.fromEquirectangular(tex).texture;
  });
}
export function applySky(h, grade = gradeAt(h)) {
  const isDay = h >= 7.5 && h < 17.5;
  const isDusk = (h >= 5.6 && h < 7.5) || (h >= 17.5 && h < 19.6);
  const tex = isDay ? sky.day : isDusk ? sky.dusk : null;
  if (tex) {
    scene.background = tex;
    // the sunset HDR is far brighter than the daytime one: the grade holds each down by the hour
    scene.backgroundIntensity = isDay ? grade.day : grade.dusk;
    scene.environment = isDay ? sky.dayEnv : sky.duskEnv;
  } else {
    if (scene.background && !scene.background.isColor) { scene.background = null; G.world.setTimeOfDay(h); }
    scene.backgroundIntensity = 1;
    scene.environment = sky.dayEnv || fallbackEnv;
  }
}

// ---------------- Time-of-day grade ----------------
// One row per hour of note, blended between. exposure; how bright the sunset and daytime skies are;
// reflections (image-based light); bloom strength and threshold; saturation; contrast (s-curve);
// lift (tint in the shadows); gain (tint in the lights); vignette.
const row = (h, exposure, dusk, day, env, glow, threshold, saturation, contrast, lift, gain, vignette) =>
  ({ h, v: [exposure, dusk, day, env, glow, threshold, saturation, contrast, ...lift, ...gain, vignette] });
const NIGHT = [1.18, 0.12, 0.8, 0.10, 0.7, 0.84, 0.92, 0.12, [0.002, 0.008, 0.022], [0.98, 1.0, 1.04], 0.36];
const NOON = [1.05, 0.55, 1.0, 0.70, 0.05, 1.0, 1.03, 0.07, [0, 0, 0], [1, 1, 1], 0.14];
const GRADE = [
  row(0, ...NIGHT),
  row(5.2, ...NIGHT),
  row(6.3, 0.92, 0.34, 0.8, 0.30, 0.35, 0.9, 1.04, 0.09, [0.006, 0.006, 0.02], [1.05, 0.99, 0.95], 0.26),
  row(7.5, 0.98, 0.55, 0.75, 0.55, 0.12, 1.0, 1.05, 0.08, [0.004, 0.004, 0.01], [1.03, 0.99, 0.96], 0.18),
  row(9, ...NOON),
  row(16, ...NOON),
  row(17.5, 0.98, 0.52, 0.82, 0.52, 0.12, 0.97, 1.09, 0.10, [0.004, 0.002, 0.012], [1.05, 0.99, 0.92], 0.2),
  row(18.75, 0.98, 0.25, 0.8, 0.40, 0.3, 0.93, 1.12, 0.14, [0.01, 0.007, 0.032], [1.07, 0.98, 0.92], 0.26),
  row(19.6, 1.05, 0.13, 0.8, 0.14, 0.55, 0.86, 1.02, 0.14, [0.004, 0.006, 0.028], [1.0, 0.99, 1.02], 0.32),
  row(20.5, ...NIGHT),
  row(24, ...NIGHT),
];
const now = new Array(GRADE[0].v.length);
export function gradeAt(h) {
  let i = 0;
  while (i < GRADE.length - 2 && h >= GRADE[i + 1].h) i++;
  const a = GRADE[i], b = GRADE[i + 1], k = Math.max(0, Math.min(1, (h - a.h) / (b.h - a.h)));
  for (let n = 0; n < now.length; n++) now[n] = a.v[n] + (b.v[n] - a.v[n]) * k;
  const [exposure, dusk, day, env, glow, threshold, saturation, contrast, l0, l1, l2, g0, g1, g2, vignette] = now;
  return { exposure, dusk, day, env, glow, threshold, saturation, contrast, lift: [l0, l1, l2], gain: [g0, g1, g2], vignette };
}

// Post-processing: bloom makes headlights, streetlights and lightbars glow at night.
export const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
export const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.4, 0.85);
composer.addPass(bloom);
const output = new OutputPass();
composer.addPass(output);
// The grade runs in the output pass, on the finished picture, so it costs no pass of its own.
const grading = {
  uLift: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3(1, 1, 1) },
  uSat: { value: 1 }, uContrast: { value: 0 }, uVignette: { value: 0 },
};
Object.assign(output.uniforms, grading);
output.material.fragmentShader = output.material.fragmentShader
  .replace('void main() {', 'uniform vec3 uLift; uniform vec3 uGain; uniform float uSat; uniform float uContrast; uniform float uVignette;\n\t\tvoid main() {')
  .replace(/}\s*$/, `
      vec3 c = gl_FragColor.rgb;
      c = c * uGain + uLift * ( 1.0 - c );
      c = mix( vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), c, uSat );
      c = mix( c, c * c * ( 3.0 - 2.0 * c ), uContrast );
      c *= 1.0 - uVignette * smoothstep( 0.24, 0.8, length( ( vUv - 0.5 ) * vec2( 1.0, 0.86 ) ) );
      c += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 255.0;  // no banding in the night sky
      gl_FragColor.rgb = clamp( c, 0.0, 1.0 );
    }`);
export function resize() {
  const q = PRESETS[gfx.preset];
  const pr = Math.min(devicePixelRatio, q.pixelRatio);
  renderer.setPixelRatio(pr);
  composer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------------- Graphics quality ----------------
export function applyQuality(name) {
  if (name) { gfx.preset = name; saveGfx(gfx); }
  const q = G.quality = PRESETS[gfx.preset];
  resize();
  const sun = G.world.sun;
  sun.castShadow = q.shadows;
  if (sun.shadow.mapSize.x !== q.shadowSize) { sun.shadow.mapSize.set(q.shadowSize, q.shadowSize); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  bloom.enabled = q.bloom;
  camera.far = q.viewDist + 80; camera.updateProjectionMatrix();
  for (const s of G.sites) s.applyQuality?.(q);
  G.trees?.group.children.forEach((m) => { if (m.userData.far) m.visible = q.farTrees; });
}

// Night/day: exposure, sky, bloom, reflections, fog distance, grade and lamps follow the clock.
// Called once per frame.
export function updateLighting(dt, hours, night) {
  const grade = gradeAt(hours);
  G.world.setTimeOfDay(hours);
  applySky(hours, grade);
  const vd = G.quality.viewDist / 520;
  scene.fog.near *= vd; scene.fog.far *= vd;
  renderer.toneMappingExposure = grade.exposure;
  bloom.strength += (grade.glow - bloom.strength) * Math.min(1, dt * 2);
  bloom.threshold = grade.threshold;
  scene.environmentIntensity = grade.env;
  grading.uLift.value.fromArray(grade.lift);
  grading.uGain.value.fromArray(grade.gain);
  grading.uSat.value = grade.saturation;
  grading.uContrast.value = grade.contrast;
  grading.uVignette.value = grade.vignette;
  updateNightLights(dt, hours, night);
}

export function render(frameNo) {
  if (G.quality.shadows && frameNo % G.quality.shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
  if (G.quality.bloom) composer.render(); else renderer.render(scene, camera);
}
