// Ambient sound, synthesised with WebAudio so there are no audio files to load: wind, birds by day,
// crickets after dark, a dog somewhere down the block, the truck's engine and your footsteps.
const KEY = 'repogame.sound.v1';
const VOLUME = 0.8;

let ctx = null, master, noise, windGain, engine;
let on = true;
try { on = localStorage.getItem(KEY) !== 'off'; } catch (e) { /* private mode */ }
let birdT = 1, cricketT = 0, dogT = 18, stepT = 0, windT = 0;

export const isOn = () => on;
export function toggle() {
  on = !on;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* ignore */ }
  master?.gain.setTargetAtTime(on ? VOLUME : 0, ctx.currentTime, 0.05);
}

const rand = (a, b) => a + Math.random() * (b - a);

function init() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = on ? VOLUME : 0;
  master.connect(ctx.destination);

  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  // wind: looped noise, well muffled
  const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 340;
  windGain = ctx.createGain(); windGain.gain.value = 0.04;
  src.connect(lp).connect(windGain).connect(master); src.start();

  // engine: two detuned oscillators through a filter that opens as you speed up
  const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 220; filter.Q.value = 2;
  const gain = ctx.createGain(); gain.gain.value = 0;
  const oscs = [['sawtooth', 1], ['square', 0.502]].map(([type, ratio]) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = 40 * ratio; o.connect(filter); o.start();
    return { o, ratio };
  });
  filter.connect(gain).connect(master);
  engine = { oscs, filter, gain };

  document.addEventListener('visibilitychange', () => { if (document.hidden) ctx.suspend(); else ctx.resume(); });
}

// A short sound: connects source → (filter) → envelope → pan → master.
function play(source, { at = 0, attack = 0.005, dur, peak, filter, pan = 0 }) {
  const t = ctx.currentTime + at, g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = source;
  if (filter) {
    const f = ctx.createBiquadFilter(); f.type = filter[0]; f.frequency.value = filter[1];
    node = node.connect(f);
  }
  const p = ctx.createStereoPanner(); p.pan.value = pan;
  node.connect(g).connect(p).connect(master);
  source.start(t); source.stop(t + dur + 0.02);
}
const tone = (type, from, to, dur, at = 0) => {
  const o = ctx.createOscillator(), t = ctx.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
  return o;
};
const hiss = () => { const s = ctx.createBufferSource(); s.buffer = noise; return s; };

function chirp() {
  const pan = rand(-0.9, 0.9), base = rand(2600, 4200), n = 2 + Math.floor(rand(0, 4)), up = Math.random() < 0.5;
  for (let i = 0; i < n; i++) {
    const at = i * rand(0.09, 0.14), dur = rand(0.05, 0.09);
    play(tone('sine', base, base * (up ? 1.35 : 0.72), dur, at), { at, dur, peak: 0.022, pan });
  }
}
function cricket() {
  const pan = rand(-0.9, 0.9), f = rand(4100, 4500);
  for (let i = 0; i < 3; i++) play(tone('sine', f, f, 0.035, i * 0.055), { at: i * 0.055, dur: 0.035, peak: 0.011, pan });
}
function bark() {
  const pan = rand(-1, 1), pitch = rand(0.75, 1.3), n = 2 + Math.floor(rand(0, 3));
  for (let i = 0; i < n; i++) {
    const at = i * 0.27 + rand(0, 0.05);
    play(tone('sawtooth', 430 * pitch, 190 * pitch, 0.13, at), { at, attack: 0.012, dur: 0.14, peak: 0.05, filter: ['lowpass', 1100], pan });
    play(hiss(), { at, dur: 0.1, peak: 0.025, filter: ['bandpass', 900 * pitch], pan });
  }
}
function step(running) {
  play(hiss(), { dur: 0.07, peak: running ? 0.13 : 0.08, filter: ['lowpass', rand(650, 950)] });
}

// state: { night 0..1, engine: bool, speed m/s, walking: 0 | walk speed }
export function update(dt, { night = 0, engine: running = false, speed = 0, walking = 0 }) {
  if (!ctx) { if (!on) return; init(); }
  if (ctx.state === 'suspended' && !document.hidden) ctx.resume();
  if (!on || ctx.state !== 'running') return;
  const now = ctx.currentTime;

  windT += dt;
  windGain.gain.setTargetAtTime(0.035 + 0.025 * Math.sin(windT * 0.21) * Math.sin(windT * 0.07), now, 0.4);

  const v = Math.min(Math.abs(speed), 27);
  const level = running ? 0.022 + v * 0.0017 : 0;
  engine.gain.gain.cancelScheduledValues(now);
  engine.gain.gain.setTargetAtTime(level, now, 0.08);
  engine.gain.gain.setTargetAtTime(level * 0.3, now + 0.3, 0.3);   // fades if the game pauses and stops calling
  for (const { o, ratio } of engine.oscs) o.frequency.setTargetAtTime((38 + v * 4.1) * ratio, now, 0.1);
  engine.filter.frequency.setTargetAtTime(190 + v * 34, now, 0.15);

  birdT -= dt; cricketT -= dt; dogT -= dt; stepT -= dt;
  if (birdT <= 0) { if (night < 0.35) chirp(); birdT = rand(1.2, 5.5); }
  if (cricketT <= 0) { if (night > 0.55) cricket(); cricketT = rand(0.25, 0.8); }
  if (dogT <= 0) { bark(); dogT = night > 0.5 ? rand(14, 40) : rand(30, 80); }
  if (walking > 0.3 && stepT <= 0) { step(walking > 3); stepT = walking > 3 ? 0.29 : 0.5; }
}
