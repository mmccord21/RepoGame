// Every sound the game knows, and the recorded files behind it (served from public/sounds/).
// A file that isn't there just stays silent, so entries can be listed before their sample exists.
//
//   files   one, or several variants picked at random (never the same one twice running)
//   gain    level of this sample against the others, 0..1
//   bus     'sfx' (default) | 'ambient' | 'music' | 'ui'
//   loop    true for beds and motors; xfade (seconds) blends the tail into the head at load time,
//           so a recording that wasn't cut as a loop still repeats without a click
//   gap     one-shots of the same name closer together than this (seconds) are dropped
//   from, to   use only this stretch of the recording (seconds); fadeOut softens a one-shot's end
//   slices     [[from, to], ...]: several takes cut from one recording, used as variants
//
// gain can be above 1 for a quiet recording.
//
// Credits for every file are in CREDITS.md.

const n = (stem, count, ext = 'ogg') => Array.from({ length: count }, (_, i) => `${stem}_${i + 1}.${ext}`);

export const SOUNDS = {
  // ---- truck ----
  truckIdle: { files: ['truck_idle.ogg'], from: 4, to: 20, loop: true, xfade: 0.3, gain: 5 },          // a quiet recording
  truckDrive: { files: ['truck_drive.ogg'], from: 0.6, to: 4.8, loop: true, xfade: 0.3, gain: 0.8 },
  brake: { files: ['brake.ogg'], from: 0.05, to: 1.5, fadeOut: 0.3, gain: 0.5, gap: 0.8 },
  truckDoor: { files: ['truck_door.ogg'], from: 3.05, to: 3.8, fadeOut: 0.15, gain: 0.8, gap: 0.3 },   // the shut
  winch: { files: ['winch.ogg'], from: 0.5, to: 4, loop: true, xfade: 0.25, gain: 0.35 },
  chain: { files: ['chain.ogg'], slices: [[0, 1], [2.45, 3.6], [4, 4.8], [6, 6.6], [7, 8.3]], fadeOut: 0.15, gain: 0.5, gap: 0.2 },
  hookClunk: { files: ['hook_clunk.ogg'], gain: 0.8, gap: 0.5 },

  // ---- on foot and at the door ----
  knock: { files: ['knock.ogg'], from: 0.29, to: 1.05, gain: 0.9, gap: 1.2 },
  stepHard: { files: n('step_hard', 5), gain: 0.5, gap: 0.12 },
  stepGrass: { files: n('step_grass', 5), gain: 0.55, gap: 0.12 },
  stepWood: { files: n('step_wood', 5), gain: 0.55, gap: 0.12 },

  // ---- trouble ----
  tension: { files: ['tension.ogg'], from: 23.5, to: 68, loop: true, xfade: 1.5, gain: 0.6, bus: 'music' },
  ownerShoutM: { files: ['owner_shout_m.ogg'], gain: 0.85, gap: 1.5 },
  ownerShoutF: { files: ['owner_shout_f.ogg'], slices: [[0.36, 1.9], [2.85, 4.5]], fadeOut: 0.2, gain: 4, gap: 1.5 },
  siren: { files: ['siren.ogg'], loop: true, xfade: 0.2, gain: 0.5 },

  // ---- outdoors ----
  birds: { files: ['birds.ogg'], from: 2, to: 40, loop: true, xfade: 2, gain: 3.5, bus: 'ambient' },
  crickets: { files: ['crickets.ogg'], loop: true, xfade: 2, gain: 0.5, bus: 'ambient' },
  water: { files: ['water.ogg'], to: 30, loop: true, xfade: 1.5, gain: 1.1, bus: 'ambient' },

  // ---- boat and plane ----
  boatMotor: { files: ['boat_motor.ogg'], from: 6, to: 22, loop: true, xfade: 0.3, gain: 0.45 },
  planeEngine: { files: ['plane_engine.ogg'], from: 20, to: 36, loop: true, xfade: 0.4, gain: 3 },     // one quiet recording:
  planeStart: { files: ['plane_engine.ogg'], from: 4.6, to: 9, fadeOut: 1.5, gain: 2.5, gap: 1 },      // the catch, then the idle
  stallHorn: { files: ['stall_horn.ogg'], from: 1.4, to: 3.15, loop: true, xfade: 0.05, gain: 1 },

  // ---- phone and interface ----
  phoneRing: { files: ['phone_ring.ogg'], from: 0.4, loop: true, gain: 1.8, bus: 'ui' },      // the file's own tail is the gap
  tap: { files: ['tap.wav'], gain: 0.35, bus: 'ui', gap: 0.06 },
};
