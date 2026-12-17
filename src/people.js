// Animated townspeople: Quaternius "Ultimate Modular Men/Women" (CC0), optimized into public/people.
// Each character is a skinned clone with its own AnimationMixer; clips are shared.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';

const FILES = [
  'm_Casual_2', 'm_Casual_Hoodie', 'm_Farmer', 'm_Suit', 'm_Worker', 'm_Punk', 'm_Beach',
  'w_Casual', 'w_Formal', 'w_Suit', 'w_Worker', 'w_Punk',
];
const TEMPLATES = [];

export async function loadPeople() {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const results = await Promise.all(FILES.map((f) => loader.loadAsync(`/people/${f}.glb`).catch((e) => {
    console.warn(`Character ${f} failed to load`, e); return null;
  })));
  for (const g of results) {
    if (!g) continue;
    g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    TEMPLATES.push({ scene: g.scene, clips: Object.fromEntries(g.animations.map((a) => [a.name, a])) });
  }
}

export const peopleReady = () => TEMPLATES.length > 0;

// Returns a character controller: { mesh, mixer, play(name, opts) }
export function makeCharacter(rng) {
  const t = TEMPLATES[Math.floor(rng() * TEMPLATES.length)];
  const mesh = skeletonClone(t.scene);
  const mixer = new THREE.AnimationMixer(mesh);
  return {
    mesh, mixer, currentName: null, current: null,
    play(name, { fade = 0.25, loop = true, timeScale = 1, offset = 0 } = {}) {
      if (this.currentName === name) return;
      const clip = t.clips[name] || t.clips.Idle;
      const a = mixer.clipAction(clip);
      a.reset();
      a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      a.clampWhenFinished = !loop;
      a.timeScale = timeScale;
      a.time = offset;
      a.play();
      if (this.current) a.crossFadeFrom(this.current, fade, false);
      this.current = a; this.currentName = name;
    },
  };
}
