// The player: your tow truck, getting out on foot, the chase camera and the GPS marker.
// Shared by every site. Sites can add ride modes (the lake adds 'boat'): they set G.mode and G.ride,
// and declare a camera for the mode in site.modes (see src/sites/index.js).
import * as THREE from 'three';
import { makeTowTruck, makeMarker } from './models.js';
import { Vehicle } from './vehicle.js';
import { hasVehicle, makeTowTruckGLB } from './assets.js';
import { peopleReady, makePlayerCharacter } from './people.js';
import { Walker } from './foot.js';
import * as UI from './ui.js';
import { G, keys, piloting } from './game.js';
import { makeHeadlightBeams, makeTorchBeam, spotCookies, flashlightOn, usingLightMap } from './nightlights.js';

// ---------------- Truck ----------------
let truckMesh, spot, beams, torchBeam;
export function buildTruck() {
  const s = G.state, scene = G.scene, truck = G.truck;
  const prev = truck ? { x: truck.x, z: truck.z, rot: truck.rot } : G.world.spawn;
  if (truckMesh) scene.remove(truckMesh);
  const truckColor = s.upgrades.ownTruck ? 0x2f6fd0 : 0xf2b134;
  truckMesh = hasVehicle('towtruck')
    ? makeTowTruckGLB({ color: truckColor })
    : makeTowTruck({ color: truckColor, kind: s.upgrades.wheelLift ? 'wheellift' : 'hook' });
  scene.add(truckMesh);
  if (!spot) buildLamps(scene);
  G.truck = new Vehicle(truckMesh, {
    x: prev.x, z: prev.z, rot: prev.rot, length: truckMesh.userData.length || 6.2, width: truckMesh.userData.width || 2.2,
    maxSpeed: s.upgrades.engine ? 27 : 22, accel: s.upgrades.engine ? 11 : 8.5,
  });
}

// Where a towed car hangs off the back of the truck.
export function hitchPos() {
  const truck = G.truck;
  const back = truck.length / 2 + 0.6;
  return { x: truck.x - truck.fx * back, z: truck.z - truck.fz * back };
}

// One spot light does for the truck's low beams, your flashlight and a boat's bow lamp (one, always:
// adding or removing lights recompiles every material). The shafts in the air are two cheap cones.
function buildLamps(scene) {
  spot = new THREE.SpotLight(0xfff2d0, 0, 60, 0.6, 0.7, 1.3);
  beams = makeHeadlightBeams();
  torchBeam = makeTorchBeam();
  scene.add(spot, spot.target, beams, torchBeam);
}
function throwLight(kind, color, intensity, angle, penumbra, distance, decay) {
  spot.color.setHex(color);
  Object.assign(spot, { intensity, angle, penumbra, distance, decay });
  const map = usingLightMap() ? spotCookies()[kind] : null;    // the beam's shape (not on Low)
  if (spot.map !== map) spot.map = map;
}
export function updateTruckLights(night) {
  const truck = G.truck, driving = night && G.mode === 'truck' && !G.shot;   // G.shot: you're at somebody's door
  for (const m of truckMesh.userData.headlights || []) m.material.emissiveIntensity = driving ? 2.6 : 0;
  for (const m of truckMesh.userData.taillights || []) m.material.emissiveIntensity = night ? (driving ? 1.2 : 0.45) : 0;
  beams.visible = torchBeam.visible = false;
  if (flashlightOn() && !G.shot) {
    const W = G.walker, fx = Math.sin(W.rot), fz = Math.cos(W.rot);
    throwLight('torch', 0xeaf2ff, 170, 0.45, 0.4, 36, 1.3);
    spot.position.set(W.x + fx * 0.35, W.y + 1.3, W.z + fz * 0.35);
    spot.target.position.set(W.x + fx * 8, W.y + 0.1, W.z + fz * 8);
    torchBeam.position.copy(spot.position);
    torchBeam.lookAt(spot.target.position);
    torchBeam.visible = usingLightMap();
  } else if (night && G.mode === 'boat' && G.ride) {
    const R = G.ride, fx = Math.sin(R.rot), fz = Math.cos(R.rot);
    throwLight('headlight', 0xfff2d0, 70, 0.55, 0.8, 45, 1.3);
    spot.position.set(R.x + fx * 3, 2, R.z + fz * 3);
    spot.target.position.set(R.x + fx * 17, 0, R.z + fz * 17);
  } else {
    const fx = truck.fx, fz = truck.fz, x = truck.x + fx * truck.length / 2, z = truck.z + fz * truck.length / 2;
    throwLight('headlight', 0xfff0d0, driving ? 260 : 0, 0.62, 0.6, 62, 1.3);
    spot.position.set(x - fx * 0.2, 1.3, z - fz * 0.2);
    spot.target.position.set(x + fx * 14, 0, z + fz * 14);
    beams.position.set(x, 0.95, z);
    beams.rotation.y = truck.rot;
    beams.visible = driving && usingLightMap();
  }
}

// Driving input + collisions, the odometer, then walking if you're out of the truck.
export function updatePlayer(dt) {
  const truck = G.truck, world = G.world;
  const driveLocked = G.dialogOpen || G.hook.active || G.mode !== 'truck';
  const input = driveLocked ? { throttle: 0, steer: 0, handbrake: true } : {
    throttle: (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0),
    steer: (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0),
    handbrake: !!keys.Space,
  };
  const obstacles = [];
  for (const s of G.sites) if (s.obstacles) obstacles.push(...s.obstacles());
  truck.update(dt, input, world.colliders, obstacles);
  const odo = Math.abs(truck.speed) * dt * (G.state.job?.hooked ? 1.6 : 1);
  if (G.state.company) G.state.company.today.odometer += odo;
  if (G.state.job) G.state.job.odo = (G.state.job.odo || 0) + odo;
  G.atYard = world.placeAt(truck.x, truck.z)?.kind === 'impound';
  if (G.mode === 'foot') {
    const busy = G.dialogOpen || (G.prompt?.hold && keys.KeyE);   // holding E on something (hot-wiring)
    G.walker.update(dt, busy ? {} : {
      fwd: (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0),
      side: (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0),
      run: keys.ShiftLeft || keys.ShiftRight,
    }, world);
  }
}

// ---------------- On foot ----------------
let playerChar = null;
function ensurePlayer() {
  if (!playerChar) { playerChar = makePlayerCharacter(); G.scene.add(playerChar.mesh); }
  playerChar.mesh.visible = true;
  playerChar.last = null;            // you may have been moved: don't read it as a sprint
}
export function toggleOnFoot() {
  const truck = G.truck;
  if (piloting() || G.dialogOpen) return;
  if (G.mode === 'truck') {
    if (Math.abs(truck.speed) > 1) { UI.toast('Stop the truck first.'); return; }
    if (!peopleReady()) { UI.toast('Still loading characters…'); return; }
    ensurePlayer();
    const lx = truck.fz, lz = -truck.fx;                      // driver's side (left of heading)
    G.walker = new Walker(playerChar, { x: truck.x + lx * 2.2, z: truck.z + lz * 2.2, rot: truck.rot });
    G.mode = 'foot';
    UI.toast('On foot. W/S walk, A/D turn, Shift run. F near the truck to get back in.');
  } else if (G.mode === 'foot') {
    if (Math.hypot(G.walker.x - truck.x, G.walker.z - truck.z) > 5) { UI.toast('Walk back to your truck to get in.'); return; }
    backToTruck();
  }
}
export function backToTruck() {
  if (playerChar) playerChar.mesh.visible = false;
  G.walker = null; G.ride = null; G.mode = 'truck';
}
// Hide the on-foot character (you climbed into a site's ride).
export function stowPlayer() { if (playerChar) playerChar.mesh.visible = false; }
// Climb out of a site's ride somewhere other than the truck (e.g. shutting a plane down on the ramp).
export function putOnFoot(x, z, rot) {
  ensurePlayer();
  G.walker = new Walker(playerChar, { x, z, rot });
  G.ride = null; G.mode = 'foot';
}

// The "[F] Get back in the truck" prompt candidate when you're on foot near it.
export function truckPrompt() {
  const W = G.walker, truck = G.truck;
  const dTruck = Math.hypot(W.x - truck.x, W.z - truck.z);
  return dTruck < 4.5 ? { d: dTruck + 1, text: '[F] Get back in the truck', action: () => toggleOnFoot() } : null;
}

// ---------------- Camera ----------------
const CAMS = { truck: [[12, 5.5], [20, 10], [4, 60]], foot: [[5, 2.4], [9, 4.5], [3, 30]] };
let camMode = 0;
export function cycleCamera() { camMode = (camMode + 1) % 3; }
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
export function updateCamera(dt, snap = false) {
  if (G.shot) return G.shot(G.camera);       // a staged shot (someone at the door) holds the camera
  const F = G.focus, camera = G.camera;
  const presets = CAMS[G.mode] || G.sites.find((s) => s.modes?.[G.mode])?.modes[G.mode].cam || CAMS.truck;
  let [dist, height] = presets[camMode];
  if (G.mode === 'truck' && G.state.job?.hooked && camMode !== 2) { dist += 7; height += 3.5; }
  // camera yaw lags behind the heading for a smooth chase feel
  let diff = F.rot - G.camYaw;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  G.camYaw += diff * Math.min(1, dt * (camMode === 2 ? 2 : G.mode === 'foot' ? 6 : 4));
  if (snap) G.camYaw = F.rot;
  const fx = Math.sin(G.camYaw), fz = Math.cos(G.camYaw);
  // Pull the camera in if a building sits between it and the player (not out on the water).
  if (camMode !== 2 && !piloting()) {
    const near = G.world.colliders.filter((b) => !b.vehicleOnly && b.maxX - b.minX > 3 && Math.abs((b.minX + b.maxX) / 2 - F.x) < dist + 40 && Math.abs((b.minZ + b.maxZ) / 2 - F.z) < dist + 40);
    for (let d = 2; d <= dist; d += 0.5) {
      const px = F.x - fx * d, pz = F.z - fz * d;
      if (near.some((b) => px > b.minX - 0.8 && px < b.maxX + 0.8 && pz > b.minZ - 0.8 && pz < b.maxZ + 0.8)) {
        height *= Math.max(0.6, d / dist); dist = Math.max(3.5, d - 1); break;
      }
    }
  }
  const baseY = G.mode === 'foot' ? G.walker.y : (G.ride?.camY || 0);   // camY: a ride off the ground (the plane)
  const want = new THREE.Vector3(F.x - fx * dist, baseY + height, F.z - fz * dist);
  if (snap) camPos.copy(want); else camPos.lerp(want, Math.min(1, dt * 6));
  const ahead = G.mode === 'foot' ? 2 : 6;
  camLook.set(F.x + fx * ahead, baseY + (G.mode === 'foot' ? 1.3 : 1.5), F.z + fz * ahead);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

// ---------------- GPS marker + lightbar ----------------
let wpMarker = null;
export function initPlayer() {
  wpMarker = makeMarker(0x37d67a);
  G.scene.add(wpMarker);
}
export function updateMarkers(t) {
  const truck = G.truck;
  const wp = G.waypointPos();
  wpMarker.visible = !!wp;
  if (wp) {
    wpMarker.position.set(wp.x, 0.05, wp.z);
    const near = Math.hypot(wp.x - truck.x, wp.z - truck.z) < 10;
    wpMarker.userData.icon.visible = !near;
    wpMarker.userData.icon.position.y = 3 + Math.sin(t * 2.5) * 0.3;
    wpMarker.userData.icon.rotation.y = t;
  }
  // Lightbar flashes while hooking or towing
  const flashing = G.hook.active || G.state.job?.hooked;
  (truckMesh.userData.lightbar || []).forEach((m, i) => {
    m.material.emissiveIntensity = flashing ? ((Math.floor(t * 5) + i) % 2 ? 2.2 : 0.1) : 0.15;
  });
}
