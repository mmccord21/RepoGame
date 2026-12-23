// Plays the recorded samples listed in manifest.js through WebAudio. It knows nothing about the game
// (sites/sound.js does the listening). A sample that's missing or won't decode is simply silent.
import { SOUNDS } from './manifest.js';

const KEY = 'repogame.sound.v1';
const BASE = `${import.meta.env?.BASE_URL || '/'}sounds/`;
const BUSES = ['sfx', 'ambient', 'music', 'ui'];

export const settings = { volume: 0.8, muted: false, music: true };
try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY)) || {}); } catch { /* defaults */ }

let ctx = null, master = null, analyser = null;
const buses = {};
const buffers = new Map();       // file → AudioBuffer (files that failed to load never get in)
const loops = new Map();         // id → { name, level, rate, pan, cutoff, glide, node }
const lastAt = new Map(), lastFile = new Map();
const recent = [];               // one-shots asked for lately, for debugging

// Browsers only let audio start from a click or key press: call this from one.
export function unlock() {
  if (typeof AudioContext === 'undefined') return;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.connect(ctx.destination);
    for (const b of BUSES) { buses[b] = ctx.createGain(); buses[b].connect(master); }
    applySettings();
    ctx.onstatechange = sync;
    for (const def of Object.values(SOUNDS)) for (const file of def.files) load(file, def);
  }
  if (ctx.state === 'suspended' && !document.hidden) ctx.resume();
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (ctx) document.hidden ? ctx.suspend() : ctx.resume(); });
}

export function updateSettings(patch) {
  Object.assign(settings, patch);
  settings.volume = Math.round(Math.max(0, Math.min(1, settings.volume)) * 10) / 10;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private window */ }
  applySettings();
}
function applySettings() {
  if (!ctx) return;
  master.gain.setTargetAtTime(settings.muted ? 0 : settings.volume ** 1.5, ctx.currentTime, 0.02);
  buses.music.gain.setTargetAtTime(settings.music ? 1 : 0, ctx.currentTime, 0.1);
}

// ---------------- Loading ----------------
async function load(file, def) {
  try {
    const res = await fetch(BASE + file);
    // the dev server answers a missing file with the game's HTML page
    if (!res.ok || (res.headers.get('content-type') || '').includes('text/html')) return;
    const buf = await ctx.decodeAudioData(await res.arrayBuffer());
    buffers.set(file, def.loop && def.xfade ? seamless(buf, def.xfade) : buf);
    sync();
  } catch { /* unreadable: stays silent */ }
}

// Make a recording repeat cleanly: trim the silence off both ends (compressed files carry some),
// then fold the last `seconds` over the first ones with an equal-power crossfade.
function seamless(buf, seconds) {
  const first = buf.getChannelData(0);
  let a = 0, b = buf.length;
  while (a < b && Math.abs(first[a]) < 0.001) a++;
  while (b > a && Math.abs(first[b - 1]) < 0.001) b--;
  const fade = Math.min(Math.floor(seconds * buf.sampleRate), Math.floor((b - a) / 3));
  const length = b - a - fade;
  if (length < 64) return buf;
  const out = ctx.createBuffer(buf.numberOfChannels, length, buf.sampleRate);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const from = buf.getChannelData(ch), to = out.getChannelData(ch);
    to.set(from.subarray(a, a + length));
    for (let i = 0; i < fade; i++) {
      const k = (i / fade) * Math.PI / 2;
      to[i] = from[a + i] * Math.sin(k) + from[a + length + i] * Math.cos(k);
    }
  }
  return out;
}

const loaded = (name) => SOUNDS[name]?.files.filter((f) => buffers.has(f)) || [];
export const hasSound = (name) => loaded(name).length > 0;

// source → gain → (low-pass) → pan → bus
function chain(def, buffer, cutoff) {
  const src = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
  src.buffer = buffer;
  src.connect(gain);
  let tail = gain, filter = null;
  if (cutoff) { filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = cutoff; gain.connect(filter); tail = filter; }
  tail.connect(pan);
  pan.connect(buses[def.bus || 'sfx']);
  return { src, gain, pan, filter };
}

// ---------------- One-shots ----------------
// Play a sound once. gain scales the manifest's level, rate is pitch/speed, pan is -1..1.
// Returns { stop(fadeSeconds) }, or null if nothing played.
export function playSound(name, { gain = 1, rate = 1, pan = 0 } = {}) {
  const def = SOUNDS[name];
  if (!def) return null;
  recent.push(name);
  if (recent.length > 60) recent.shift();
  if (!ctx || ctx.state !== 'running' || settings.muted) return null;
  const now = ctx.currentTime;
  if (now - (lastAt.get(name) ?? -1e9) < (def.gap || 0)) return null;
  const files = loaded(name);
  if (!files.length) return null;
  let i = Math.floor(Math.random() * files.length);
  if (files.length > 1 && files[i] === lastFile.get(name)) i = (i + 1) % files.length;
  lastFile.set(name, files[i]);
  lastAt.set(name, now);
  const node = chain(def, buffers.get(files[i]));
  node.src.playbackRate.value = rate;
  node.gain.gain.value = def.gain * gain;
  node.pan.pan.value = pan;
  node.src.start();
  return { stop: (fade = 0.15) => release(node, fade / 3) };
}

// ---------------- Loops ----------------
// Say how loud a loop should be right now (0 = off). Call it as often as you like.
// id lets the same sample run twice (two sirens). glide: seconds to move to the new values.
export function setLoop(name, level, { rate = 1, pan = 0, cutoff = 0, glide = 0.12, id = name } = {}) {
  let loop = loops.get(id);
  if (!(level > 0.003)) {
    if (loop) { if (loop.node) release(loop.node, glide); loops.delete(id); }
    return;
  }
  if (!loop) loops.set(id, loop = { name, node: null });
  Object.assign(loop, { level, rate, pan, cutoff, glide });
  drive(loop);
}

function drive(loop) {
  const def = SOUNDS[loop.name];
  if (!ctx || ctx.state !== 'running' || !def) return;
  if (!loop.node) {
    const file = loaded(loop.name)[0];
    if (!file) return;
    const node = loop.node = chain(def, buffers.get(file), loop.cutoff);
    node.aim = {};
    node.gain.gain.value = 0;
    node.src.playbackRate.value = loop.rate;
    node.src.loop = true;
    // beds start anywhere in the recording, so dawn doesn't always open on the same bird
    node.src.start(0, def.bus === 'ambient' ? Math.random() * node.src.buffer.duration : 0);
  }
  const n = loop.node;
  aim(n, 'gain', n.gain.gain, def.gain * loop.level, loop.glide);
  aim(n, 'rate', n.src.playbackRate, loop.rate, loop.glide);
  aim(n, 'pan', n.pan.pan, loop.pan, loop.glide);
  if (n.filter) aim(n, 'cutoff', n.filter.frequency, loop.cutoff, loop.glide);
}
function aim(node, key, param, value, glide) {
  if (Math.abs((node.aim[key] ?? Infinity) - value) < 0.004) return;
  node.aim[key] = value;
  param.setTargetAtTime(value, ctx.currentTime, glide);
}
function release(node, glide) {
  const now = ctx.currentTime;
  node.gain.gain.cancelScheduledValues(now);
  node.gain.gain.setTargetAtTime(0, now, glide);
  node.src.stop(now + glide * 6 + 0.02);
}
// Start anything that was asked for before its file (or the audio context) was ready.
function sync() { for (const loop of loops.values()) drive(loop); }

// ---------------- Debugging (window.G.sound) ----------------
export function soundDebug() {
  const files = Object.values(SOUNDS).flatMap((d) => d.files);
  return {
    context: ctx?.state || 'not started', settings: { ...settings },
    loaded: [...buffers.keys()], missing: files.filter((f) => !buffers.has(f)),
    loops: Object.fromEntries([...loops].map(([id, l]) => [id, { level: +l.level.toFixed(3), rate: +l.rate.toFixed(2), playing: !!l.node }])),
    recent: [...recent],
  };
}
export const clearRecent = () => { recent.length = 0; };
// Loudness of what's actually coming out, 0..1 RMS.
export function meter() {
  if (!ctx) return 0;
  if (!analyser) { analyser = ctx.createAnalyser(); analyser.fftSize = 2048; master.connect(analyser); }
  const data = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(data);
  return Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length);
}
