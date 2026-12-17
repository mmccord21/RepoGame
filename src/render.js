// Renderer, scene, camera, skies (HDRI + fallback), bloom and the graphics-quality presets.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { PRESETS, loadGfx, saveGfx } from './quality.js';
import { G } from './game.js';

const canvas = document.getElementById('game');
export const gfx = loadGfx();
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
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
export function applySky(h) {
  const isDay = h >= 7.5 && h < 17.5;
  const isDusk = (h >= 5.6 && h < 7.5) || (h >= 17.5 && h < 19.6);
  const tex = isDay ? sky.day : isDusk ? sky.dusk : null;
  if (tex) {
    scene.background = tex;
    // fade the dusk sky in/out at the edges of night
    let k = 1;
    if (isDusk) k = h < 12 ? Math.min(1, (h - 5.6) / 0.9) : Math.min(1, (19.6 - h) / 0.9);
    scene.backgroundIntensity = isDay ? 1 : 0.25 + 0.75 * k;
    scene.environment = isDay ? sky.dayEnv : sky.duskEnv;
  } else {
    if (scene.background && !scene.background.isColor) { scene.background = null; G.world.setTimeOfDay(h); }
    scene.backgroundIntensity = 1;
    scene.environment = sky.dayEnv || fallbackEnv;
  }
}

// Post-processing: bloom makes headlights, streetlights and lightbars glow at night.
export const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
export const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.4, 0.85);
composer.addPass(bloom);
composer.addPass(new OutputPass());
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

// Night/day: bloom, IBL strength and fog distance follow the clock. Called once per frame.
export function updateLighting(dt, hours, night) {
  G.world.setTimeOfDay(hours);
  applySky(hours);
  const vd = G.quality.viewDist / 520;
  scene.fog.near *= vd; scene.fog.far *= vd;
  bloom.strength += ((night ? 0.9 : 0.05) - bloom.strength) * Math.min(1, dt * 2);
  bloom.threshold = night ? 0.8 : 1.0;
  scene.environmentIntensity = night ? 0.12 : 0.7;
}

export function render(frameNo) {
  if (G.quality.shadows && frameNo % G.quality.shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
  if (G.quality.bloom) composer.render(); else renderer.render(scene, camera);
}
