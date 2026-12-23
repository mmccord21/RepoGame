// One person in the scene: skeleton, animation mixer and a light procedural layer on top
// (head turns, blinking, idle poses, feet matched to real speed).
// Callers keep the old interface: { mesh, mixer: { update(dt) }, play(name, opts) }.
import * as THREE from 'three';
import { makePersonMaterial } from './material.js';
import { dress } from './looks.js';

// Arm directions in the person's own space: +x their left, +y up, +z forward.
const POSES = {
  crossed: {
    armL: [0.3, -0.93, 0.22], foreL: [-0.97, 0.03, 0.22], handL: [-0.75, 0.1, -0.65],
    armR: [-0.3, -0.92, 0.27], foreR: [0.95, 0.18, 0.24], handR: [0.75, 0.3, -0.6],
  },
  hips: {
    armL: [0.64, -0.75, -0.16], foreL: [-0.26, -0.96, 0.08], handL: [-0.12, -0.97, 0.2],
    armR: [-0.64, -0.75, -0.16], foreR: [0.26, -0.96, 0.08], handR: [0.12, -0.97, 0.2],
  },
  phone: { armR: [-0.12, -0.94, 0.3], foreR: [0.32, 0.34, 0.88], head: 0.36, phone: true },
  film: { armR: [-0.2, -0.3, 0.93], foreR: [0.14, 0.72, 0.68], phone: true },
  talk: { armR: [-0.22, -0.94, 0.24], foreR: [-0.12, 0.04, 0.99], gesture: true },
  knock: { armR: [-0.2, -0.35, 0.91], foreR: [0.08, 0.82, 0.56], handR: [0.04, 0.35, 0.94], rap: true },
};
export const POSE_NAMES = Object.keys(POSES);

const LOCOMOTION = new Set(['Walk', 'Run']);
const UP = new THREE.Vector3(0, 1, 0);
const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), side = new THREE.Vector3();
const q = new THREE.Quaternion(), qb = new THREE.Quaternion(), qp = new THREE.Quaternion(), qr = new THREE.Quaternion();

function setWorldQuaternion(bone, world, weight) {
  bone.parent.getWorldQuaternion(qp).invert();
  world.premultiply(qp);
  if (weight >= 1) bone.quaternion.copy(world); else bone.quaternion.slerp(world, weight);
}
// Point a limb (bone -> child) along a world direction.
function aim(bone, child, dir, weight) {
  bone.getWorldPosition(a); child.getWorldPosition(b);
  q.setFromUnitVectors(b.sub(a).normalize(), dir);
  bone.getWorldQuaternion(qb).premultiply(q);
  setWorldQuaternion(bone, qb, weight);
}
function turn(bone, axis, angle) {
  q.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(qb).premultiply(q);
  setWorldQuaternion(bone, qb, 1);
}

let phoneGeometry = null, phoneMaterial = null;
function makePhone() {
  if (!phoneGeometry) {
    phoneGeometry = new THREE.BoxGeometry(0.07, 0.14, 0.011).toNonIndexed();
    const n = phoneGeometry.attributes.position.count, colors = new Float32Array(n * 3);
    const normal = phoneGeometry.attributes.normal;
    for (let i = 0; i < n; i++) colors.set(normal.getZ(i) > 0.5 ? [0.5, 0.72, 1] : [0.015, 0.015, 0.02], i * 3);
    phoneGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    phoneMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });
  }
  return new THREE.Mesh(phoneGeometry, phoneMaterial);
}

export class Character {
  constructor(rig, outfit, look, { seed = 1, extra } = {}) {
    this.rig = rig;
    this.look = look;
    this.mesh = new THREE.Group();
    this.mesh.name = 'character';
    const bones = rig.skeleton.clone(true);
    this.mesh.add(bones);
    this.bones = {};
    bones.traverse((o) => { if (o.name) this.bones[o.name] = o; });
    const skeleton = new THREE.Skeleton(rig.boneNames.map((n) => this.bones[n]), rig.boneInverses);

    this.material = makePersonMaterial();
    dress(this.material, look, outfit, rig);
    const skin = new THREE.SkinnedMesh(outfit.geometry, this.material);
    skin.bind(skeleton, rig.bindMatrix);
    skin.castShadow = true; skin.receiveShadow = true;
    skin.boundingSphere = outfit.geometry.boundingSphere.clone();   // don't re-measure posed vertices
    this.mesh.add(skin);
    this.skin = skin;
    if (extra) for (const m of extra(skeleton)) this.mesh.add(m);

    this.mesh.scale.set(look.height * look.width, look.height, look.height * look.width);
    this.bones.Head?.scale.setScalar(look.headScale);

    this.mixer3 = new THREE.AnimationMixer(this.mesh);
    this.mixer = { update: (dt) => this.update(dt) };
    this.current = null; this.currentName = null;
    this.pose = null; this.poseName = null; this.poseWeight = 0;
    this.gaze = null; this.yaw = 0; this.pitch = 0;
    this.saved = [];
    this.last = null;
    this.phone = null;
    let s = seed >>> 0;
    this.random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    this.time = this.random() * 20;
    this.blinkIn = this.random() * 4;
  }

  play(name, { fade = 0.25, loop = true, timeScale = 1, offset = 0 } = {}) {
    if (this.currentName === name) return;
    const clip = this.rig.clips[name] || this.rig.clips.Idle;
    const next = this.mixer3.clipAction(clip);
    const prev = this.current;
    // keep the stride phase when changing gait, so the legs don't jump
    const phase = prev && prev !== next && LOCOMOTION.has(name) && LOCOMOTION.has(prev.getClip().name)
      ? (prev.time / prev.getClip().duration) % 1 : null;
    next.reset();
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    next.clampWhenFinished = !loop;
    next.timeScale = timeScale;
    next.time = phase != null ? phase * clip.duration : offset % clip.duration;
    next.play();
    if (prev && prev !== next) { if (fade > 0) next.crossFadeFrom(prev, fade, false); else prev.stop(); }
    this.current = next; this.currentName = name;
  }

  // Feet: play walk and run at the rate that matches how far the body actually moved.
  matchStride(dt) {
    const p = this.mesh.position;
    if (!this.last) this.last = p.clone();
    const dx = p.x - this.last.x, dz = p.z - this.last.z;
    this.last.copy(p);
    const action = this.current;
    if (!action || !(dt > 0) || !LOCOMOTION.has(action.getClip().name)) return;
    const speed = Math.hypot(dx, dz) / dt;
    if (speed > 15) return;                                   // teleported
    let rate = 0.8;                                           // turning on the spot: small steps
    if (speed > 0.15) {
      const natural = this.rig.speeds[action.getClip().name] * this.look.height;
      const backwards = dx * Math.sin(this.mesh.rotation.y) + dz * Math.cos(this.mesh.rotation.y) < 0;
      // the run clip is a short-strided jog: past ~1.85x the legs look frantic, so allow a little glide
      rate = THREE.MathUtils.clamp(speed / natural, 0.55, 1.85) * (backwards ? -1 : 1);
    }
    action.timeScale += (rate - action.timeScale) * Math.min(1, dt * 12);
  }

  update(dt) {
    // hand the bones back to the mixer exactly as it left them
    for (const [bone, value] of this.saved) bone.quaternion.copy(value);
    this.saved.length = 0;
    this.matchStride(dt);
    this.mixer3.update(dt);
    this.time += dt;
    this.blink(dt);
    this.applyPose(dt);
    this.applyGaze(dt);
    this.placePhone();
  }

  blink(dt) {
    this.blinkIn -= dt;
    if (this.blinkIn < -0.12) this.blinkIn = 1.8 + this.random() * 4;
    this.material.userData.uniforms.uBlink.value = this.blinkIn < 0 ? 1 : 0;
  }

  keep(bone) {
    if (!this.saved.some(([x]) => x === bone)) this.saved.push([bone, bone.quaternion.clone()]);
    return bone;
  }

  applyPose(dt) {
    if (this.pose && (this.poseName === this.pose || this.poseWeight <= 0)) this.poseName = this.pose;
    const want = this.pose && this.pose === this.poseName ? 1 : 0;
    this.poseWeight = THREE.MathUtils.clamp(this.poseWeight + Math.sign(want - this.poseWeight) * dt * 2.4, 0, 1);
    const pose = POSES[this.poseName];
    if (!pose || this.poseWeight <= 0) return;
    const w = this.poseWeight * this.poseWeight * (3 - 2 * this.poseWeight);
    this.mesh.getWorldQuaternion(qr);
    for (const s of ['L', 'R']) {
      const upper = pose[`arm${s}`], fore = pose[`fore${s}`];
      if (!upper) continue;
      const arm = this.bones[`UpperArm${s}`], elbow = this.bones[`LowerArm${s}`], wrist = this.bones[`Wrist${s}`];
      if (!arm || !elbow || !wrist) continue;
      aim(this.keep(arm), elbow, d.fromArray(upper).normalize().applyQuaternion(qr), w);
      d.fromArray(fore);
      if (pose.gesture) {
        const beat = Math.max(0, Math.sin(this.time * 0.9));      // talk in bursts
        d.y += Math.sin(this.time * 6) * 0.3 * beat;
        d.x += Math.sin(this.time * 3.7) * 0.22 * beat;
      }
      if (pose.rap) d.z += Math.max(0, Math.sin(this.time * 17)) * 0.45;   // knuckles on wood
      aim(this.keep(elbow), wrist, d.normalize().applyQuaternion(qr), w);
      const hand = pose[`hand${s}`], finger = this.bones[`Middle1${s}`];
      if (hand && finger) aim(this.keep(wrist), finger, d.fromArray(hand).normalize().applyQuaternion(qr), w);
    }
  }

  // Turn head and neck toward this.gaze (a world point), within what a neck can do.
  applyGaze(dt) {
    let yaw = 0, pitch = 0;
    if (this.gaze) {
      this.mesh.updateWorldMatrix(true, false);
      a.copy(this.gaze);
      this.mesh.worldToLocal(a);
      const toward = Math.atan2(a.x, a.z);
      if (Math.abs(toward) < 2.2) {
        yaw = THREE.MathUtils.clamp(toward, -1.15, 1.15);
        pitch = THREE.MathUtils.clamp(Math.atan2(1.65 - a.y, Math.hypot(a.x, a.z)), -0.35, 0.4);
      }
    }
    pitch += (POSES[this.poseName]?.head || 0) * this.poseWeight;
    const k = Math.min(1, dt * 5);
    this.yaw += (yaw - this.yaw) * k;
    this.pitch += (pitch - this.pitch) * k;
    if (Math.abs(this.yaw) < 0.01 && Math.abs(this.pitch) < 0.01) return;
    this.mesh.getWorldQuaternion(qr);
    side.set(1, 0, 0).applyQuaternion(qr);
    for (const name of ['Neck', 'Head']) {
      const bone = this.bones[name];
      if (!bone) continue;
      this.keep(bone);
      turn(bone, UP, this.yaw / 2);
      turn(bone, side, this.pitch / 2);
    }
  }

  placePhone() {
    const show = POSES[this.poseName]?.phone && this.poseWeight > 0.55;
    if (!show) { if (this.phone) this.phone.visible = false; return; }
    if (!this.phone) { this.phone = makePhone(); this.mesh.add(this.phone); }
    const wrist = this.bones.WristR, elbow = this.bones.LowerArmR, head = this.bones.Head;
    if (!wrist || !elbow || !head) return;
    this.phone.visible = true;
    wrist.getWorldPosition(a); elbow.getWorldPosition(b);
    a.addScaledVector(d.subVectors(a, b).normalize(), 0.09);
    a.y += 0.035;                                  // sits up out of the fist
    this.mesh.worldToLocal(this.phone.position.copy(a));
    head.getWorldPosition(b); b.y += 0.08;
    this.phone.lookAt(b);
  }
}
