// Sound: not a place. It watches G and plays the recorded samples in sound/manifest.js, so no other
// site has to call it. It runs its own frame loop because site update() stops while a menu is up
// (and the engine shouldn't drone on behind the phone). Anything else can make a noise with
// playSound(name), or without importing this: dispatchEvent(new CustomEvent('gamesound', { detail: name })).
import { G, keys, chasing } from '../game.js';
import { activePlane } from '../planeride.js';
import { atDoor } from '../doorstep.js';
import { groundHeight } from '../characters/ground.js';
import { playSound, setLoop, hasSound, unlock, settings, updateSettings, soundDebug, clearRecent, meter } from '../sound/engine.js';

export { playSound };

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ramp = (a, b, v) => clamp01((v - a) / (b - a));     // 0 at a, 1 at b
const jitter = (by = 0.08) => 1 + (Math.random() - 0.5) * 2 * by;

const GEARS = [0, 0.28, 0.58, 1.01];      // share of top speed where the truck changes up
const STRIKE = { Walk: 0.06, Run: 0.98 }; // where in the clip a foot lands (and again half a cycle on)

export const sound = {
  id: 'sound',
  name: 'Sound',

  init() {
    for (const type of ['pointerdown', 'keydown']) addEventListener(type, unlock, { capture: true });
    addEventListener('click', (e) => { if (e.target.closest?.('button')) playSound('tap'); }, { capture: true });
    addEventListener('keydown', onKey);
    addEventListener('gamesound', (e) => {
      const d = e.detail;
      if (typeof d === 'string') playSound(d);
      else if (d) playSound(d.name, d);
    });
    G.sound = { play: playSound, debug: soundDebug, clearRecent, meter };
    requestAnimationFrame(frame);
  },

  settingsHtml() {
    const button = (act, label, on, arg = '') => `<button class="${on ? '' : 'ghost'}" data-act="${act}" data-arg="${arg}" style="margin:6px 6px 0 0">${label}</button>`;
    return `<div class="card"><h3>Sound</h3><div class="meta">Volume ${Math.round(settings.volume * 100)}%${settings.muted ? ' · muted' : ''}</div>
      ${button('sndVol', 'Quieter', false, '-0.1')}${button('sndVol', 'Louder', false, '0.1')}${button('sndMute', settings.muted ? 'Unmute' : 'Mute', settings.muted)}${button('sndMusic', `Music: ${settings.music ? 'on' : 'off'}`, false)}</div>`;
  },

  phoneAction(act, arg) {
    if (act === 'sndVol') updateSettings({ volume: settings.volume + Number(arg), muted: false });
    else if (act === 'sndMute') updateSettings({ muted: !settings.muted });
    else if (act === 'sndMusic') updateSettings({ music: !settings.music });
  },
};

const paused = () => G.phoneOpen || G.mapOpen || G.callOpen || G.cardOpen || G.overlayOpen;

// Knocking. The door scene (doorstep.js) knocks in time with the hand, so this only covers a door
// nobody comes to. Caught while the prompt is still up, then judged once the game has answered it.
function onKey(e) {
  if (e.code !== 'KeyE' || e.repeat || G.dialogOpen || paused()) return;
  if (!G.prompt?.text?.startsWith('[E] Knock')) return;
  setTimeout(() => { if (!atDoor() && (G.dialogOpen || G.cardOpen)) playSound('knock'); });
}

// How loud and which side something at (x, z) is: full within `ref` metres, gone by `max`.
function at(x, z, ref, max) {
  const F = G.focus, d = Math.hypot(x - F.x, z - F.z);
  const k = d <= ref ? 1 : clamp01(1 - (d - ref) / (max - ref));
  const cam = G.camera, m = cam.matrixWorld.elements;          // first column: the camera's right
  const cx = x - cam.position.x, cz = z - cam.position.z;
  const side = (cx * m[0] + cz * m[2]) / (Math.hypot(cx, cz) || 1);
  return { gain: k * k, pan: Math.max(-1, Math.min(1, side)) * 0.7 * clamp01(d / ref) };
}

// ---------------- The frame loop ----------------
let last = 0, title = null;
const was = {};                 // last frame's values, to catch things as they happen
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  title ||= document.getElementById('title');
  if (!G.truck || !title.classList.contains('hidden') || G.leaving) return;
  const still = paused();
  const plane = activePlane();
  menus();
  truck(still);
  onFoot(dt, still);
  hooking(dt, still);
  tension(dt, still);
  trouble(dt, still);
  outdoors(still, plane);
  boat(still);
  flying(still, plane);
  setLoop('phoneRing', G.call?.stage === 'ring' ? 1 : 0, { glide: 0.02 });
}

function menus() {
  const open = !!(G.phoneOpen || G.mapOpen);
  if (was.menu !== undefined && was.menu !== open) playSound('tap');
  was.menu = open;
}

// ---------------- Truck: engine, brakes, doors ----------------
let brakeSound = null;
function truck(still) {
  const t = G.truck, mode = G.mode;
  if (was.mode !== mode) {
    if ((was.mode === 'truck' && mode === 'foot') || (was.mode === 'foot' && mode === 'truck')) playSound('truckDoor');
    was.mode = mode;
  }

  const speed = Math.abs(t.speed), share = clamp01(speed / t.maxSpeed);
  // a three-speed box: revs climb through each gear, drop at the change
  let gear = 0;
  while (gear < GEARS.length - 2 && share > GEARS[gear + 1]) gear++;
  const inGear = (share - GEARS[gear]) / (GEARS[gear + 1] - GEARS[gear]);
  const rate = share < 0.02 ? 1 : 0.9 + inGear * 0.32 + gear * 0.08;
  const moving = ramp(0.02, 0.2, share);
  const pedal = mode === 'truck' && !G.dialogOpen && (keys.KeyW || keys.ArrowUp || keys.KeyS || keys.ArrowDown);

  // Full from the cab; idling where you left it when you're out on foot or in the boat.
  let near = 1, pan = 0;
  if (mode === 'plane') near = 0;
  else if (mode !== 'truck') { const s = at(t.x, t.z, 4, 35); near = s.gain * 0.6; pan = s.pan; }
  if (still) near *= 0.35;
  const driveSample = hasSound('truckDrive');
  setLoop('truckIdle', near * (driveSample ? 1 - 0.75 * moving : 1), { rate: driveSample ? 1 + share * 0.3 : rate, pan });
  setLoop('truckDrive', near * moving * (pedal ? 1 : 0.7), { rate, pan });

  const braking = !still && mode === 'truck' && !G.dialogOpen && !G.hook.active && speed > 4
    && !!(keys.Space || ((keys.KeyS || keys.ArrowDown) && t.speed > 0) || ((keys.KeyW || keys.ArrowUp) && t.speed < 0));
  if (braking && !was.braking && speed > 7) brakeSound = playSound('brake', { gain: clamp01(speed / 18), rate: jitter(0.05) });
  if (!braking && brakeSound) { brakeSound.stop(0.25); brakeSound = null; }
  was.braking = braking;
}

// ---------------- Footsteps ----------------
function surfaceAt(x, z) {
  const world = G.world;
  if (world.lake?.onDock(x, z)) return 'stepWood';
  const place = world.placeAt(x, z);
  if (place) return place.kind === 'home' ? 'stepGrass' : 'stepHard';
  // streetNameAt also covers the roads out of town; a kerb height means you're on the sidewalk
  return world.streetNameAt(x, z) || groundHeight(x, z) > 0.05 ? 'stepHard' : 'stepGrass';
}
function onFoot(dt, still) {
  const W = G.walker;
  const action = W?.char.current;
  if (G.mode !== 'foot' || still || G.dialogOpen || !action || Math.abs(W.speed) < 0.35) { was.half = null; return; }
  // step with the animation: two footfalls a cycle, whether walking, running or backing up
  const clip = action.getClip();
  const phase = action.time / clip.duration - (STRIKE[clip.name] ?? 0);
  const half = Math.floor((((phase % 1) + 1) % 1) * 2);
  if (was.half != null && half !== was.half) {
    const running = Math.abs(W.speed) > 3;
    playSound(surfaceAt(W.x, W.z), { gain: running ? 1 : 0.6, rate: jitter() * (running ? 1.05 : 0.95) });
  }
  was.half = half;
}

// ---------------- Winch and chains ----------------
let chainIn = 0;
function hooking(dt, still) {
  const h = G.hook, job = G.state.job;
  const on = h.active && !still;
  setLoop('winch', on ? 1 : 0, { rate: 0.92 + 0.18 * Math.min(1, h.progress), glide: 0.08 });
  // chains rattle while you rig it, and now and then while it's on the hook
  const towing = !on && !still && job?.hooked && !job.kind && Math.abs(G.truck.speed) > 4;
  if (on || towing) {
    chainIn -= dt;
    if (chainIn <= 0) {
      playSound('chain', { gain: on ? 1 : 0.35, rate: jitter(0.1) });
      chainIn = on ? 0.55 + Math.random() * 0.6 : 2.5 + Math.random() * 3;
    }
  } else chainIn = 0;
  if (was.hooking && job?.hooked) playSound('hookClunk');
  was.hooking = h.active;
}

// ---------------- Tension ----------------
let heat = 0;
function tension(dt, still) {
  const h = G.hook, job = G.state.job;
  // blown cover is as bad as it gets, until you've got it on the hook and shaken everyone off
  const blown = h.blown ? (chasing() || G.owner || !job?.hooked ? 1 : 0.45) : 0;
  const want = Math.max(clamp01(h.alert / 100), blown, chasing() ? 1 : 0);
  heat += (want - heat) * Math.min(1, dt * (want > heat ? 3 : 0.7));
  const g = ramp(0.06, 0.85, heat);
  setLoop('tension', still ? g * 0.35 : g, { cutoff: 500 + 9000 * g * g, glide: 0.25 });
}

// ---------------- The owner, the police, the lake patrol ----------------
let shoutIn = 0;
function trouble(dt, still) {
  const o = G.owner;
  if (o !== was.owner) { shoutIn = 0; was.owner = o; }
  if (o && !still) {
    shoutIn -= dt;
    if (shoutIn <= 0) {
      const s = at(o.x, o.z, 6, 60);
      playSound(G.state.job?.debtor.gender === 'f' ? 'ownerShoutF' : 'ownerShoutM', { gain: 0.35 + 0.65 * s.gain, pan: s.pan, rate: jitter(0.06) });
      shoutIn = 3 + Math.random() * 2;
    }
  }
  siren('siren', G.cop?.v, G.copTimer, still);
  const patrol = G.patrol?.boat;
  siren('patrolSiren', patrol, G.patrolTimer, still);
  const s = patrol && !still ? at(patrol.x, patrol.z, 10, 140) : null;
  setLoop('boatMotor', s ? s.gain : 0, { id: 'patrolMotor', rate: 0.85 + 0.6 * clamp01(Math.abs(patrol?.speed || 0) / 14), pan: s?.pan });
}
// Loud and close once they're on you; faint and growing while they're still on the way.
function siren(id, from, timer, still) {
  let level = 0, pan = 0;
  if (from) { const s = at(from.x, from.z, 12, 230); level = 0.2 + 0.8 * s.gain; pan = s.pan; }
  else if (timer > 0) level = 0.05 + 0.15 * clamp01(1 - timer / 24);
  setLoop('siren', still ? 0 : level, { id, pan });
}

// ---------------- Birds, crickets, water ----------------
function outdoors(still, plane) {
  const h = G.state.hours;
  const day = ramp(5.2, 6.8, h) * (1 - ramp(18.2, 19.8, h));
  const night = Math.max(1 - ramp(4.8, 6.4, h), ramp(19, 20.6, h));
  const dawn = 1 + 0.5 * clamp01(1 - Math.abs(h - 6.8) / 1.5);
  const ground = plane ? clamp01(1 - (G.ride.camY || 0) / 50) : 1;     // left behind as you climb
  const bed = (still ? 0.4 : 1) * ground;
  setLoop('birds', Math.min(1, day * dawn * 0.75) * bed, { glide: 0.8 });
  setLoop('crickets', night * bed, { glide: 0.8 });
  const lake = G.world.lake;
  const wet = lake ? clamp01(1 - (lake.shoreZ - G.focus.z) / 60) : 0;
  setLoop('water', wet * bed, { glide: 0.5 });
}

// ---------------- Boat and plane ----------------
function boat(still) {
  const b = G.mode === 'boat' ? G.ride : null;
  const share = b ? clamp01(Math.abs(b.speed) / b.maxSpeed) : 0;
  setLoop('boatMotor', b && !still ? 0.55 + 0.45 * share : 0, { rate: 0.8 + 0.75 * share });
}
function flying(still, plane) {
  const running = !!plane?.engineRunning;
  // the starter only when you turn the key on the ground, not when a lesson begins in the air
  if (running && was.running === false && plane.onGround) playSound('planeStart');
  was.running = plane ? running : false;
  const speed = plane ? clamp01(plane.airspeed() / 60) : 0;
  setLoop('planeEngine', running && !still ? 0.55 + 0.45 * plane.throttle : 0,
    { rate: running ? 0.75 + 0.55 * plane.throttle + 0.12 * speed : 0.75, glide: 0.15 });
  setLoop('stallHorn', plane?.stallWarning && !still ? 1 : 0, { glide: 0.02 });
}
