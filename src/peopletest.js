// Stand-alone viewer for the characters (/people-test.html). Not part of the game.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { loadPeople, makeCharacter, makePlayerCharacter } from './people.js';
import { POSE_NAMES } from './characters/character.js';

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('view'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8ea2b4);
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
new HDRLoader().load('/hdri/day.hdr', (t) => {
  t.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = new THREE.PMREMGenerator(renderer).fromEquirectangular(t).texture;
});
const sun = new THREE.DirectionalLight(0xfff0dd, 2);
sun.position.set(6, 10, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12 });
scene.add(sun, new THREE.HemisphereLight(0xbfd4ff, 0x584a3a, 0.5));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x6f6d68, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.domElement.style.width = `${innerWidth}px`; renderer.domElement.style.height = `${innerHeight}px`;
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const stage = new THREE.Group();
scene.add(stage);
let actors = [];
function clear() { stage.clear(); actors = []; }
function look(px, py, pz, tx, ty, tz) { camera.position.set(px, py, pz); camera.lookAt(tx, ty, tz); }

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const RAW = ['m_Casual_2', 'm_Casual_Hoodie', 'm_Farmer', 'm_Suit', 'm_Worker', 'm_Punk', 'm_Beach',
  'w_Casual', 'w_Formal', 'w_Suit', 'w_Worker', 'w_Punk'];
let rawCache = null;
async function loadRaw() {
  if (rawCache) return rawCache;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  rawCache = await Promise.all(RAW.map((f) => loader.loadAsync(`/people/${f}.glb`)));
  return rawCache;
}

let loaded = null;
const ready = () => (loaded ||= loadPeople());
function place(ch, x, z, rot = 0, clip = 'Idle', offset = 0) {
  ch.mesh.position.set(x, 0, z); ch.mesh.rotation.y = rot;
  ch.play(clip, { fade: 0, offset });
  stage.add(ch.mesh);
  actors.push({ ch, update: (dt) => ch.update(dt) });
  return ch;
}

const views = {
  // The repo agent: front, side, back and walking.
  async player() {
    await ready(); clear();
    place(makePlayerCharacter(), -1.35, 0, 0);
    place(makePlayerCharacter(), -0.3, 0, Math.PI / 2);
    place(makePlayerCharacter(), 0.75, 0, Math.PI);
    place(makePlayerCharacter(), 1.8, 0, Math.PI * 0.8, 'Walk', 0.3);
    look(0.2, 1.45, 4.6, 0.2, 0.95, 0);
  },
  async crowd() {
    await ready(); clear();
    const rng = mulberry(11);
    for (let i = 0; i < 24; i++) {
      const row = Math.floor(i / 8), col = i % 8;
      place(makeCharacter(rng), (col - 3.5) * 0.85 + row * 0.25, -row * 1.5, (rng() - 0.5) * 0.9, i % 3 ? 'Idle_Neutral' : 'Idle', rng() * 2);
    }
    look(0, 2.5, 6.4, 0, 0.8, -1.3);
  },
  async poses() {
    await ready(); clear();
    const rng = mulberry(5);
    POSE_NAMES.forEach((name, i) => {
      const ch = place(makeCharacter(rng), (i - (POSE_NAMES.length - 1) / 2) * 1.05, 0, 0);
      ch.pose = name;
    });
    look(0, 1.5, 5.2, 0, 0.95, 0);
  },
  // Walking and running on the spot with the ground sliding under them: feet should stick.
  async walk() {
    await ready(); clear();
    const rng = mulberry(9);
    [['Walk', 0.9], ['Walk', 1.9], ['Run', 3.5], ['Run', 5.2]].forEach(([clip, speed], i) => {
      const ch = place(makeCharacter(rng), -4, -i * 1.3, Math.PI / 2, clip);
      actors.push({ update: (dt) => { ch.mesh.position.x += speed * dt; if (ch.mesh.position.x > 4) { ch.mesh.position.x = -4; ch.last = null; } } });
    });
    look(0, 2.2, 7, 0, 0.8, -1.8);
  },
  async raw() {
    clear();
    const all = await loadRaw();
    all.forEach((g, i) => {
      stage.add(g.scene);
      g.scene.position.set((i % 6 - 2.5) * 1.2, 0, i < 6 ? 0 : -2.2);
      const mixer = new THREE.AnimationMixer(g.scene);
      mixer.clipAction(g.animations.find((a) => a.name === 'Idle')).play();
      actors.push({ update: (dt) => mixer.update(dt) });
    });
    look(0, 2.4, 9, 0, 0.8, -0.8);
  },
};

export const PT = { scene, camera, renderer, stage, views, look, mulberry, actors: () => actors, clear, add: (a) => actors.push(a) };
window.PT = PT;

for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => views[b.dataset.view]?.();

let last = performance.now();
let frozen = false;
PT.freeze = (v) => { frozen = v; };
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!frozen) for (const a of actors) a.update(dt);
  renderer.render(scene, camera);
  document.getElementById('stats').textContent = `calls ${renderer.info.render.calls} · tris ${renderer.info.render.triangles}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
await views.player();
