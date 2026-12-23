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
const buffers = new Map();       // name → its takes, as AudioBuffers (a file that fails to load adds none)
const got = new Set();           // files that loaded
const decoding = new Map();      // file → promise, so two sounds cut from one file decode it once
const loops = new Map();         // id → { name, level, rate, pan, cutoff, glide, node }
const lastAt = new Map(), lastTake = new Map();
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
    const all = Object.entries(SOUNDS).flatMap(([name, def]) => def.files.map((file) => load(name, def, file)));
    Promise.all(all).then(() => decoding.clear());     // drop the uncut recordings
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
async function decode(file) {
  try {
    const res = await fetch(BASE + file);
    // the dev server answers a missing file with the game's HTML page
    if (!res.ok || (res.headers.get('content-type') || '').includes('text/html')) return null;
    return await ctx.decodeAudioData(await res.arrayBuffer());
  } catch { return null; }          // unreadable: stays silent
}
async function load(name, def, file) {
  if (!decoding.has(file)) decoding.set(file, decode(file));
  const whole = await decoding.get(file);
  if (!whole) return;
  const takes = buffers.get(name) || [];
  for (const [from, to] of def.slices || [[def.from, def.to]]) {
    const part = cut(whole, from, to, def);
    takes.push(def.loop && def.xfade ? seamless(part, def.xfade) : part);
  }
  buffers.set(name, takes);
  got.add(file);
  sync();
}

// Just the stretch the manifest asks for. A one-shot cut short gets quick fades so it doesn't click.
function cut(buf, from = 0, to = buf.duration, def) {
  const rate = buf.sampleRate, a = Math.floor(from * rate), b = Math.min(buf.length, Math.ceil(to * rate));
  if (a <= 0 && b >= buf.length) return buf;
  const out = ctx.createBuffer(buf.numberOfChannels, b - a, rate);
  const fadeIn = Math.floor(0.004 * rate), fadeOut = Math.floor((def.fadeOut || 0.03) * rate);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const data = out.getChannelData(ch);
    data.set(buf.getChannelData(ch).subarray(a, b));
    if (def.loop) continue;          // seamless() joins the ends itself
    for (let i = 0; i < fadeIn && i < data.length; i++) data[i] *= i / fadeIn;
    for (let i = 0; i < fadeOut && i < data.length; i++) data[data.length - 1 - i] *= i / fadeOut;
  }
  return out;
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

const takesOf = (name) => buffers.get(name) || [];
export const hasSound = (name) => takesOf(name).length > 0;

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
  const takes = takesOf(name);
  if (!takes.length) return null;
  let i = Math.floor(Math.random() * takes.length);
  if (takes.length > 1 && i === lastTake.get(name)) i = (i + 1) % takes.length;
  lastTake.set(name, i);
  lastAt.set(name, now);
  const node = chain(def, takes[i]);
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
    const buffer = takesOf(loop.name)[0];
    if (!buffer) return;
    const node = loop.node = chain(def, buffer, loop.cutoff);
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
  const files = [...new Set(Object.values(SOUNDS).flatMap((d) => d.files))];
  return {
    context: ctx?.state || 'not started', settings: { ...settings },
    loaded: [...got], missing: files.filter((f) => !got.has(f)),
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
