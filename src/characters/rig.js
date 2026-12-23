// Turns the Quaternius modular character files into something cheap to draw and easy to vary.
// The packs are modular: every man shares one skeleton and every woman another, so any head,
// top, legs and shoes of one rig can be mixed. Each part is preprocessed once (faceted normals
// smoothed, vertices welded, materials turned into palette "slots") and an outfit is just those
// parts joined into ONE skinned mesh, so a person costs one draw call instead of about a dozen.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergePieces, smoothPiece } from './mesh.js';

export const SLOT = {
  SKIN: 0, SKIN2: 1, UPARM: 2, FOREARM: 3, HAND: 4, HAIR: 5, BROW: 6, EYE: 7,
  TOP: 8, TOP2: 9, BOTTOM: 10, BOTTOM2: 11, SHOE: 12, SHOE2: 13, HAT: 14, HAT2: 15,
  SHIN: 16, TOP3: 17, EXTRA: 18, JEWEL: 19, GLASS: 20,
};
export const SLOTS = 21;
export const SKIN_SLOTS = new Set([SLOT.SKIN, SLOT.SKIN2, SLOT.UPARM, SLOT.FOREARM, SLOT.HAND, SLOT.SHIN]);

const FILES = {
  m: ['m_Casual_2', 'm_Casual_Hoodie', 'm_Farmer', 'm_Suit', 'm_Worker', 'm_Punk', 'm_Beach'],
  w: ['w_Casual', 'w_Formal', 'w_Suit', 'w_Worker', 'w_Punk'],
};
const CLIPS = ['Idle', 'Idle_Neutral', 'Walk', 'Run', 'Wave', 'Punch_Right', 'Interact'];
export const RIGS = {};

export async function loadRigs() {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  await Promise.all(Object.entries(FILES).map(async ([id, files]) => {
    const loaded = await Promise.all(files.map((f) => loader.loadAsync(`/people/${f}.glb`)
      .then((gltf) => ({ file: f, gltf }))
      .catch((e) => { console.warn(`Character ${f} failed to load`, e); return null; })));
    const ok = loaded.filter(Boolean);
    if (ok.length) RIGS[id] = buildRig(id, ok);
  }));
}

const partOf = (o) => {
  const tag = `${o.name} ${o.parent?.name || ''}`;
  if (/pistol/i.test(tag)) return null;          // nobody in this town carries one
  if (/head/i.test(tag)) return 'head';
  if (/body/i.test(tag)) return 'body';
  if (/legs|pants/i.test(tag)) return 'legs';
  if (/feet/i.test(tag)) return 'feet';
  return null;
};

function buildRig(id, loaded) {
  const rig = { id, parts: { head: {}, body: {}, legs: {}, feet: {} }, outfits: new Map() };
  for (const { file, gltf } of loaded) {
    gltf.scene.updateMatrixWorld(true);
    const meshes = [];
    gltf.scene.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
    if (!meshes.length) continue;
    const ref = meshes[0].skeleton;
    // bind world = where the vertices really are in the T-pose, in metres with the feet at y = 0
    const toWorld = ref.bones[0].matrixWorld.clone().multiply(ref.boneInverses[0]);
    if (!rig.skeleton) setupSkeleton(rig, gltf, ref, toWorld, meshes[0].bindMatrix);
    const byPart = {};
    for (const m of meshes) {
      const part = partOf(m);
      if (part) (byPart[part] ||= []).push(m);
    }
    for (const [part, list] of Object.entries(byPart)) {
      rig.parts[part][file] = buildPart(rig, file, part, list, ref, toWorld);
    }
  }
  return rig;
}

// The bone hierarchy (cloned for every person), its bind pose and the pruned animation clips.
function setupSkeleton(rig, gltf, ref, toWorld, bindMatrix) {
  rig.boneNames = ref.bones.map((b) => b.name);
  rig.boneInverses = ref.boneInverses.map((m) => m.clone());
  rig.bindMatrix = bindMatrix.clone().multiply(toWorld.clone().invert());
  rig.bind = {};
  ref.bones.forEach((b, i) => {
    rig.bind[b.name] = new THREE.Vector3().setFromMatrixPosition(toWorld.clone().multiply(ref.boneInverses[i].clone().invert()));
  });
  const scene = gltf.scene.clone(true);
  const drop = [];
  scene.traverse((o) => { if (o.isMesh) drop.push(o); });
  for (const m of drop) m.removeFromParent();
  for (const o of [...scene.children]) pruneEmpty(o);
  rig.skeleton = scene;
  rig.clips = pruneClips(scene, gltf.animations.filter((a) => CLIPS.includes(a.name)));
  rig.speeds = { Walk: strideSpeed(rig, 'Walk', 1.3), Run: strideSpeed(rig, 'Run', 4) };
}

function pruneEmpty(o) {
  for (const c of [...o.children]) pruneEmpty(c);
  if (!o.children.length && !o.isBone) o.removeFromParent();
}

// Most bone tracks never move. Put their value into the rest pose once and drop the track:
// the mixer then has about a quarter of the work to do per person per frame.
function pruneClips(scene, clips) {
  const byName = new Map();
  for (const c of clips) for (const t of c.tracks) {
    if (!byName.has(t.name)) byName.set(t.name, []);
    byName.get(t.name).push(t);
  }
  const drop = new Set();
  for (const [name, tracks] of byName) {
    const size = tracks[0].getValueSize();
    const v = tracks[0].values;
    if (!tracks.every((t) => t.values.every((x, i) => Math.abs(x - v[i % size]) < 1e-4))) continue;
    const [node, prop] = name.split('.');
    const bone = scene.getObjectByName(node);
    if (!bone || !bone[prop]) continue;
    const value = bone[prop].clone().fromArray(v, 0);
    const restMatches = bone[prop].toArray().every((x, i) => Math.abs(x - v[i]) < 1e-4);
    if (tracks.length < clips.length && !restMatches) continue;
    bone[prop].copy(value);
    drop.add(name);
  }
  return Object.fromEntries(clips.map((c) => [c.name, new THREE.AnimationClip(c.name, c.duration, c.tracks.filter((t) => !drop.has(t.name)))]));
}

// How fast the feet move backwards while they're on the ground: the speed the clip was walked at.
// Playing the clip at (real speed / this) keeps feet planted instead of skating.
function strideSpeed(rig, name, fallback) {
  const clip = rig.clips[name];
  if (!clip) return fallback;
  const root = rig.skeleton.clone(true);
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  const feet = ['FootL', 'FootR'].map((n) => root.getObjectByName(n));
  if (feet.some((f) => !f)) return fallback;
  const N = 60, frames = [];
  for (let i = 0; i <= N; i++) {
    mixer.setTime((i / N) * clip.duration * 0.9999);
    root.updateMatrixWorld(true);
    frames.push(feet.map((f) => f.getWorldPosition(new THREE.Vector3())));
  }
  const floor = Math.min(...frames.flat().map((p) => p.y));
  let sum = 0, n = 0;
  for (let i = 0; i < N; i++) for (let k = 0; k < 2; k++) {
    const a = frames[i][k], b = frames[i + 1][k];
    const v = (a.z - b.z) / (clip.duration / N);
    if (a.y < floor + 0.035 && v > 0) { sum += v; n++; }
  }
  mixer.stopAllAction();
  const speed = n > 4 ? sum / n : fallback;
  return THREE.MathUtils.clamp(speed, fallback * 0.5, fallback * 2);
}

// How much each bone's flesh grows when someone is heavier.
const FAT = {
  Abdomen: 1, Torso: 0.75, Hips: 0.65, Body: 0.65, Chest: 0.5, UpperLegL: 0.4, UpperLegR: 0.4,
  UpperArmL: 0.3, UpperArmR: 0.3, ShoulderL: 0.25, ShoulderR: 0.25, Neck: 0.2, LowerLegL: 0.15, LowerLegR: 0.15,
  LowerArmL: 0.15, LowerArmR: 0.15,
};

const regionOf = (bone) => {
  if (/^UpperArm/.test(bone)) return SLOT.UPARM;
  if (/^LowerArm/.test(bone)) return SLOT.FOREARM;
  if (/^(Wrist|Index|Middle|Ring|Pinky|Thumb)/.test(bone)) return SLOT.HAND;
  if (/^(UpperLeg|LowerLeg|Foot|PT)/.test(bone)) return SLOT.SHIN;
  return null;
};

function roleFor(file, part, material, count, rank) {
  if (material === 'Skin') return SLOT.SKIN;
  if (material === 'Skin_Darker') return SLOT.SKIN2;
  if (part === 'head') {
    if (material === 'Eye' || (material === 'Brown' && count <= 100)) return SLOT.EYE;
    if (material === 'Eyebrows' || (material === 'Hair_Brown' && count <= 100)) return SLOT.BROW;
    if (material === 'Earrings') return SLOT.JEWEL;
    if (material === 'Worker_Yellow') return SLOT.HAT;
    if (file === 'm_Farmer' && material === 'Beige') return SLOT.HAT;
    if (file === 'm_Farmer' && material === 'Red') return SLOT.HAT2;
    if (file === 'w_Punk' && material === 'Black') return SLOT.EXTRA;
    return SLOT.HAIR;
  }
  if (part === 'body') return [SLOT.TOP, SLOT.TOP2, SLOT.TOP3][Math.min(rank, 2)];
  if (part === 'legs') return rank === 0 ? SLOT.BOTTOM : SLOT.BOTTOM2;
  return rank === 0 ? SLOT.SHOE : SLOT.SHOE2;
}

// One part (say, a head) as plain triangle data in bind-world space, with palette slots.
function buildPart(rig, file, part, meshes, ref, toWorld) {
  const count = (m) => m.geometry.attributes.position.count;
  const cloth = meshes.filter((m) => !/^Skin/.test(m.material.name)).sort((a, b) => count(b) - count(a));
  const tris = { position: [], skinIndex: [], skinWeight: [], slot: [], cls: [], fat: [] };
  const colors = {};
  const v = new THREE.Vector3();
  const inv0 = ref.boneInverses[0].clone().invert();
  for (const m of meshes) {
    const g = m.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    // quantized files store each mesh in its own box; bring them all into the reference skin's space
    const matrix = toWorld.clone().multiply(inv0).multiply(m.skeleton.boneInverses[0]);
    const role = roleFor(file, part, m.material.name, count(m), cloth.indexOf(m));
    colors[role] ||= m.material.color.clone();
    const idx = g.index ? g.index.array : null;
    const n = idx ? idx.length : pos.count;
    for (let t = 0; t < n; t += 3) {
      const corner = [0, 1, 2].map((c) => (idx ? idx[t + c] : t + c));
      let slot = role;
      if (role === SLOT.SKIN && part !== 'head') {
        // split bare skin by limb, so sleeves, gloves and shorts can be coloured separately
        const votes = new Map();
        for (const i of corner) for (let k = 0; k < 4; k++) {
          const r = regionOf(rig.boneNames[si.getComponent(i, k)]);
          votes.set(r, (votes.get(r) || 0) + sw.getComponent(i, k));
        }
        slot = [...votes].sort((a, b) => b[1] - a[1])[0][0] ?? role;
      }
      for (const i of corner) {
        v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
        tris.position.push(v.x, v.y, v.z);
        let fat = 0, total = 0;
        for (let k = 0; k < 4; k++) {
          const j = si.getComponent(i, k), w = sw.getComponent(i, k);
          tris.skinIndex.push(j); tris.skinWeight.push(w);
          fat += (FAT[rig.boneNames[j]] || 0) * w; total += w;
        }
        tris.fat.push(total ? fat / total : 0);
        tris.slot.push(slot);
        tris.cls.push(SKIN_SLOTS.has(slot) ? 'skin' : `${m.material.name}`);
      }
    }
  }
  const piece = smoothPiece(tris);
  piece.colors = colors;
  piece.info = part === 'head' ? headInfo(piece) : null;
  return piece;
}

// Where the face is, so hats, glasses, the mouth and blinking land in the right place.
function headInfo(piece) {
  const skull = new THREE.Box3(), eyes = [new THREE.Box3(), new THREE.Box3()], all = new THREE.Box3(), brows = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < piece.count; i++) {
    v.fromArray(piece.position, i * 3);
    all.expandByPoint(v);
    const s = piece.slot[i];
    if (s === SLOT.SKIN) skull.expandByPoint(v);
    if (s === SLOT.EYE) eyes[v.x < 0 ? 0 : 1].expandByPoint(v);
    if (s === SLOT.BROW) brows.expandByPoint(v);
  }
  const eye = eyes.map((b) => (b.isEmpty() ? null : b.getCenter(new THREE.Vector3())));
  const eyeY = eye[0]?.y ?? skull.max.y - 0.14;
  const eyeX = eye[1]?.x ?? 0.037;
  const eyeZ = eye[1] ? eyes[1].max.z : skull.max.z - 0.03;
  // the front of the face just under the nose
  let mouthZ = 0;
  const mouthY = eyeY - 0.068;
  for (let i = 0; i < piece.count; i++) {
    v.fromArray(piece.position, i * 3);
    if (piece.slot[i] === SLOT.SKIN && Math.abs(v.x) < 0.035 && Math.abs(v.y - mouthY) < 0.02) mouthZ = Math.max(mouthZ, v.z);
  }
  const browY = brows.isEmpty() ? eyeY + 0.022 : (brows.min.y + brows.max.y) / 2;
  return { skull, all, eyeX, eyeY, eyeZ, browY, mouthY, mouthZ: mouthZ || eyeZ };
}

// An outfit: one geometry, shared by everyone wearing it.
export function outfitGeometry(rig, spec, extras) {
  const key = [spec.head, spec.body, spec.legs, spec.feet, spec.hat || '', spec.glasses || '', spec.key || ''].join('|');
  let out = rig.outfits.get(key);
  if (out) return out;
  const pick = (part, file) => rig.parts[part][file] || Object.values(rig.parts[part])[0];
  const head = pick('head', spec.head);
  const pieces = [head, pick('body', spec.body), pick('legs', spec.legs), pick('feet', spec.feet)];
  const colors = Object.assign({}, ...pieces.map((p) => p.colors));
  const { list, hairFit } = extras(head.info);
  if (hairFit) pieces[0] = hairFit(head);
  const geometry = mergePieces([...pieces, ...list]);
  out = { geometry, colors, info: head.info, pieces };
  rig.outfits.set(key, out);
  return out;
}
