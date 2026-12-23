// Standalone test scene for the flight model (flight-test.html): a runway with an apron, grass,
// trees for a sense of speed, PAPI lights, a chase camera, the HUD and the prep-hook toggles.
// Not part of the game; the airstrip site will build its own scene and reuse src/flight.js.
import * as THREE from 'three';
import { Plane, makeRunway, approachInfo, specFor, PLANE_SPECS, KT, FT } from './flight.js';
import { FlightPilot } from './flightpilot.js';
import { loadPlane } from './planemodel.js';
import { PLANE_TYPES } from './jobs.js';

const DEG = Math.PI / 180;
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- renderer / scene ----------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const sky = new THREE.Color(0x9fc8ea);
scene.background = sky;
scene.fog = new THREE.Fog(sky, 900, 6500);
const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 9000);
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x5a6a3a, 1.1));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 400 });
scene.add(sun, sun.target);

// ---------- airfield ----------
const RWY = makeRunway({ x: 0, z: 0, heading: 0, length: 900, width: 24, name: 'RWY 36/18' });
const PAVED = [
  { minX: 12, maxX: 72, minZ: -386, maxZ: -374 },     // taxiway
  { minX: 70, maxX: 140, minZ: -420, maxZ: -330 },    // apron
];
const groundAt = (x, z) => ({
  height: 0,
  surface: RWY.contains(x, z) || PAVED.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) ? 'runway' : 'grass',
});

const tl = new THREE.TextureLoader();
function tex(path, repX, repY) {
  const t = tl.load(path); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repX, repY);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t;
}
const ground = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), new THREE.MeshStandardMaterial({ color: 0x6f8f42, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
// mown grass around the airfield
const field = new THREE.Mesh(new THREE.PlaneGeometry(500, 1500), new THREE.MeshStandardMaterial({ color: 0x83a24e, roughness: 1 }));
field.rotation.x = -Math.PI / 2; field.position.set(40, 0.02, 0); field.receiveShadow = true; scene.add(field);

// field patchwork so altitude reads from the air
{
  const rng = mulberry(7);
  const cols = [0x9fb85e, 0xc9b878, 0x7fa04e, 0xb4c872, 0xa89560];
  for (let i = 0; i < 140; i++) {
    const w = 150 + rng() * 350, d = 150 + rng() * 450;
    const x = (rng() - 0.5) * 9000, z = (rng() - 0.5) * 9000;
    if (Math.abs(x - 40) < 500 && Math.abs(z) < 1000) continue;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color: cols[i % cols.length], roughness: 1, transparent: true, opacity: 0.55 }));
    m.rotation.x = -Math.PI / 2; m.rotation.z = Math.round(rng() * 3) * 0.05; m.position.set(x, 0.03, z); scene.add(m);
  }
}

const asphalt = new THREE.MeshStandardMaterial({ map: tex('/textures/asphalt_02/diff.jpg', 4, 150), color: 0x8a8a8a, roughness: 0.9 });
const runwayMesh = new THREE.Mesh(new THREE.PlaneGeometry(RWY.width, RWY.length), asphalt);
runwayMesh.rotation.x = -Math.PI / 2; runwayMesh.position.y = 0.05; runwayMesh.receiveShadow = true; scene.add(runwayMesh);
const concrete = new THREE.MeshStandardMaterial({ map: tex('/textures/concrete_pavement/diff.jpg', 6, 6), color: 0xb5b2aa, roughness: 0.9 });
for (const b of PAVED) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(b.maxX - b.minX, b.maxZ - b.minZ), concrete);
  m.rotation.x = -Math.PI / 2; m.position.set((b.minX + b.maxX) / 2, 0.04, (b.minZ + b.maxZ) / 2); m.receiveShadow = true; scene.add(m);
}
// markings
{
  const white = new THREE.MeshBasicMaterial({ color: 0xf4f4f0 });
  const yellow = new THREE.MeshBasicMaterial({ color: 0xe8c33a });
  const stripe = (w, d, x, z, mat = white) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.07, z); scene.add(m); };
  for (let z = -380; z <= 380; z += 50) stripe(0.9, 28, 0, z);                       // centerline dashes
  for (const s of [-1, 1]) {
    for (let i = 0; i < 8; i++) stripe(1.6, 30, (i - 3.5) * 2.6 + (i < 4 ? -1.5 : 1.5), s * 425);   // threshold piano keys
    stripe(5, 45, 6.5, s * 300); stripe(5, 45, -6.5, s * 300);                       // aiming point blocks
  }
  stripe(0.4, RWY.length, 11.6, 0); stripe(0.4, RWY.length, -11.6, 0);               // edge lines
  stripe(60, 0.5, 42, -380, yellow);                                                 // taxi line
}
// hangar, fuel pump, windsock
{
  const m = new THREE.Mesh(new THREE.BoxGeometry(30, 10, 26), new THREE.MeshStandardMaterial({ color: 0x9aa3a8, roughness: 0.7, metalness: 0.3 }));
  m.position.set(158, 5, -375); m.castShadow = m.receiveShadow = true; scene.add(m);
  const door = new THREE.Mesh(new THREE.PlaneGeometry(24, 8), new THREE.MeshStandardMaterial({ color: 0x3a4045 }));
  door.position.set(142.9, 4, -375); door.rotation.y = -Math.PI / 2; scene.add(door);
  const pump = new THREE.Mesh(new THREE.BoxGeometry(1, 1.8, 0.8), new THREE.MeshStandardMaterial({ color: 0xc23a2a }));
  pump.position.set(120, 0.9, -345); pump.castShadow = true; scene.add(pump);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 6), new THREE.MeshStandardMaterial({ color: 0xdddddd }));
  pole.position.set(30, 3, -250); scene.add(pole);
  const sock = new THREE.Mesh(new THREE.ConeGeometry(0.5, 3, 10, 1, true), new THREE.MeshStandardMaterial({ color: 0xff7a1a, side: THREE.DoubleSide }));
  sock.rotation.z = Math.PI / 2; sock.position.set(31.5, 5.8, -250); scene.add(sock);
}
// trees
{
  const rng = mulberry(3), N = 900;
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(3, 9, 7), new THREE.MeshStandardMaterial({ color: 0x3f5f2c, roughness: 1 }), N);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.45, 3), new THREE.MeshStandardMaterial({ color: 0x5b4330 }), N);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  let n = 0;
  while (n < N) {
    // clumps along field edges, clear of the runway, its approaches and the apron
    const x = (rng() - 0.5) * 7000, z = (rng() - 0.5) * 7000;
    if (Math.abs(x) < 220 && Math.abs(z) < 2600) continue;
    const s = 0.7 + rng() * 0.8; sc.set(s, s, s);
    mtx.compose(new THREE.Vector3(x, 1.5 * s + 4.5 * s, z), q, sc); crown.setMatrixAt(n, mtx);
    mtx.compose(new THREE.Vector3(x, 1.5 * s, z), q, sc); trunk.setMatrixAt(n, mtx); n++;
  }
  crown.castShadow = true; scene.add(crown, trunk);
}
// PAPI: four lights left of each aiming point. White over red = on the 3° path.
const papis = [];
for (const s of [1, -1]) {
  const lights = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    m.position.set(s * (18 + i * 3), 0.7, -s * 300); scene.add(m); lights.push(m);
  }
  papis.push({ lights, dirZ: s, x: s * 22, z: -s * 300 });
}
function updatePapis(p) {
  const thr = [3.5, 3.17, 2.83, 2.5];   // outermost first
  for (const papi of papis) {
    const dz = (papi.z - p.position.z) * papi.dirZ;     // > 0 when we're on its approach side
    const ang = Math.atan2(p.position.y - 1, Math.hypot(dz, p.position.x - papi.x)) / DEG;
    papi.lights.forEach((l, i) => l.material.color.set(dz < 0 ? 0x332222 : ang > thr[i] ? 0xffffff : 0xff2020));
  }
}

// ---------- plane ----------
// ?type= picks the airplane (the selector in the panel reloads the page with it).
const TYPE = PLANE_SPECS[new URLSearchParams(location.search).get('type')] ? new URLSearchParams(location.search).get('type') : 'highWing';
for (const [id, t] of Object.entries(PLANE_TYPES)) $('type').add(new Option(t.name, id, false, id === TYPE));
$('type').addEventListener('change', (e) => { location.search = `?type=${e.target.value}`; });
const holder = new THREE.Group();
const plane = new Plane({ mesh: holder, spec: specFor(TYPE), groundAt, runways: [RWY] });
const model = await loadPlane(undefined, { type: TYPE, tailNumber: 'N1FT' });
model.setSit(false);                                   // flight.js pitches it
model.root.position.y = -plane.spec.gearHeight;
holder.add(model.root);
plane.object.traverse((o) => { if (o.isMesh) o.castShadow = true; });
scene.add(plane.object);
let pilot = null;

const STARTS = {
  apron: () => plane.reset({ x: 95, z: -380, heading: -Math.PI / 2 }),
  runway: () => plane.reset({ x: 0, z: -430, heading: 0 }),
  final: () => { plane.reset({ x: 0, z: -2300, y: 2000 * Math.tan(3 * DEG) + plane.spec.gearHeight, heading: 0, speed: plane.spec.vApproach, throttle: 0.3 }); kb.flaps = 2; plane.flapPos = 2; },
  demo: () => { STARTS.runway(); pilot = new FlightPilot(plane, RWY); },
};
function start(kind) {
  pilot = null; crashedShown = false; landed = false;
  plane.fuel = $('lowFuel').checked ? 2 : plane.spec.fuelMax;
  plane.fuelScale = $('lowFuel').checked ? 20 : 1;
  kb.throttle = 0; kb.flaps = 0; kb.pitch = 0; kb.roll = 0; kb.gear = true;
  STARTS[kind]();
  kb.throttle = plane.throttle;
  if (plane.holds.deadBattery) plane.engineRunning = false;
  message({ apron: 'On the apron. Taxi east onto the runway (A/D steer, R throttle, Space brakes).', runway: 'Lined up on the runway. R for full throttle, pull back (S) at the ROTATE cue.',
    final: `On a 2 km final, flaps 20. Keep the glideslope diamond centered, ~${Math.round(plane.spec.vApproach * KT)} kt, flare at the threshold, then brake.`, demo: 'Demo: the autopilot flies a full circuit. Press any flight key to take over.' }[kind]);
}

// ---------- input ----------
const keys = {};
const kb = { pitch: 0, roll: 0, throttle: 0, flaps: 0, gear: true };
let paused = false, timeScale = 1, camMode = 0, muted = false;
const FLIGHT_KEYS = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyX', 'KeyZ'];
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT') return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.code)) e.preventDefault();
  keys[e.code] = true; audio.init();
  if (pilot && FLIGHT_KEYS.includes(e.code)) { pilot = null; kb.throttle = plane.throttle; kb.flaps = plane.flaps; message('You have control.'); }
  if (e.repeat) return;
  const c = e.code;
  if (c === 'KeyX') kb.flaps = Math.min(3, kb.flaps + 1);
  if (c === 'KeyZ') kb.flaps = Math.max(0, kb.flaps - 1);
  if (c === 'KeyG' && plane.spec.retract && !plane.onGround) kb.gear = !kb.gear;
  if (c === 'KeyK') { if (plane.engineRunning) plane.stopEngine(); else { const r = plane.startEngine(); if (!r.ok) message(r.reason); } }
  if (c === 'KeyC') camMode = (camMode + 1) % 3;
  if (c === 'KeyT') { const on = !(plane.assists.wingsLevel || plane.assists.pathHold); setAssists(on, on); }
  if (c === 'KeyP') paused = !paused;
  if (c === 'KeyM') muted = !muted;
  if (c === 'KeyH') $('help').classList.toggle('hidden');
  if (c === 'BracketRight') timeScale = Math.min(8, timeScale * 2);
  if (c === 'BracketLeft') timeScale = Math.max(0.25, timeScale / 2);
  if (c === 'Backspace') start('apron');
  if (c >= 'Digit1' && c <= 'Digit4') start(['apron', 'runway', 'final', 'demo'][+c.slice(5) - 1]);
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('pointerdown', () => audio.init());

document.querySelectorAll('[data-hold]').forEach((el) => el.addEventListener('change', () => { plane.holds[el.dataset.hold] = el.checked; el.blur(); }));
$('flat').addEventListener('change', (e) => { plane.holds.flatTire = e.target.value || null; e.target.blur(); });
document.querySelectorAll('[data-assist]').forEach((el) => el.addEventListener('change', () => { plane.assists[el.dataset.assist] = el.checked; el.blur(); }));
document.querySelectorAll('[data-start]').forEach((el) => el.addEventListener('click', () => { start(el.dataset.start); el.blur(); }));
$('lowFuel').addEventListener('change', (e) => { plane.fuel = e.target.checked ? 2 : plane.spec.fuelMax; plane.fuelScale = e.target.checked ? 20 : 1; e.target.blur(); });
$('invert').addEventListener('change', (e) => e.target.blur());
function setAssists(w, p) {
  plane.assists.wingsLevel = w; plane.assists.pathHold = p;
  document.querySelector('[data-assist=wingsLevel]').checked = w; document.querySelector('[data-assist=pathHold]').checked = p;
}

function readInput(dt) {
  const k = (...c) => c.some((x) => keys[x]);
  const up = k('KeyS', 'ArrowDown') ? 1 : 0, down = k('KeyW', 'ArrowUp') ? 1 : 0;
  const pitchT = ($('invert').checked ? -1 : 1) * (up - down);
  const rollT = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0);
  const ramp = (v, t, r) => (t === 0 ? v + (0 - v) * Math.min(1, dt * 8) : clamp(v + Math.sign(t - v) * r * dt, -1, 1));
  kb.pitch = ramp(kb.pitch, pitchT, 2.2);
  kb.roll = ramp(kb.roll, rollT, 3.5);
  if (k('KeyR')) kb.throttle = Math.min(1, kb.throttle + dt * 0.6);
  if (k('KeyF')) kb.throttle = Math.max(0, kb.throttle - dt * 0.6);
  const rudder = (k('KeyE') ? 1 : 0) - (k('KeyQ') ? 1 : 0) + (plane.onGround ? rollT : 0);
  return { throttle: kb.throttle, pitch: kb.pitch, roll: plane.onGround ? 0 : kb.roll, rudder: clamp(rudder, -1, 1), brake: k('Space') ? 1 : 0, flaps: kb.flaps, gear: kb.gear };
}

// ---------- messages / events ----------
let msgT = 0, crashedShown = false, landed = false;
function message(t, secs = 6) { $('msg').textContent = t; $('msg').style.display = 'block'; msgT = secs; }
function handleEvents() {
  for (const e of plane.drainEvents()) {
    if (e.type === 'gear-up') message('Landed with the gear up. (G lowers it.) Press Backspace to try again.', 999);
    if (e.type === 'liftoff') message(`Wheels up at ${Math.round(e.ias * KT)} kt.`, 3);
    if (e.type === 'stall' && plane.state().agl > 3) message('STALL! Ease off the back pressure and add power.', 4);   // just above the runway it's a normal flare
    if (e.type === 'liftoff') landed = false;
    if (e.type === 'touchdown') {
      landed = true;
      const fpm = Math.round(e.vs * FT * 60);
      const grade = fpm < 150 ? 'Butter' : fpm < 360 ? 'Good landing' : fpm < 520 ? 'Firm' : 'Hard landing! Check the gear';
      message(`${grade} (${fpm} fpm)${e.onRunway ? '' : ' — but that was not the runway'}. Brake (Space) and stop on the runway.`, 5);
    }
    if (e.type === 'stopped' && landed) {
      message(e.onRunway ? 'Stopped on the runway. Landing complete.' : `Stopped on the ${e.surface}. Off the runway: that would cost you.`, 8);
      landed = false;
    }
    if (e.type === 'crash') { message(`CRASH: ${e.cause}. Press Backspace or 1–4 to try again.`, 999); crashedShown = true; }
    if (e.type === 'held') message(e.reasons.slice(0, 2).join('\n'), 3);
    if (e.type === 'left-runway') message(`Off the runway at ${Math.round(e.speed * KT)} kt!`, 3);
    if (e.type === 'engine-out') message('Engine quit: out of fuel. Glide it to the runway.', 6);
  }
}

// ---------- audio (engine drone + stall horn) ----------
const audio = {
  ctx: null,
  init() {
    if (this.ctx) return;
    try {
      const ctx = this.ctx = new AudioContext();
      const master = this.master = ctx.createGain(); master.gain.value = 0.25; master.connect(ctx.destination);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; lp.connect(master);
      this.eng = ctx.createOscillator(); this.eng.type = 'sawtooth'; this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
      this.eng.connect(this.engGain).connect(lp); this.eng.start();
      this.horn = ctx.createOscillator(); this.horn.type = 'square'; this.horn.frequency.value = 520; this.hornGain = ctx.createGain(); this.hornGain.gain.value = 0;
      this.horn.connect(this.hornGain).connect(master); this.horn.start();
    } catch { this.ctx = null; }
  },
  update(s) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, on = !muted;
    this.eng.frequency.setTargetAtTime(s.engineRunning ? 38 + s.throttle * 52 : 0.001, t, 0.15);
    this.engGain.gain.setTargetAtTime(on && s.engineRunning ? 0.35 + s.throttle * 0.3 : 0, t, 0.1);
    this.hornGain.gain.setTargetAtTime(on && s.stallWarning ? 0.08 : 0, t, 0.03);
  },
};

// ---------- HUD ----------
const gsCtx = $('gsCanvas').getContext('2d');
function drawGs(ap, s) {
  const c = gsCtx, W = 320, m = W / 2, sc = 52;
  c.clearRect(0, 0, W, W);
  c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 3;
  c.beginPath(); c.arc(m, m, 150, 0, Math.PI * 2); c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.7)';
  for (let i = -2; i <= 2; i++) if (i) {
    c.beginPath(); c.arc(m + i * sc, m, 7, 0, Math.PI * 2); c.fill();          // loc dots
    c.beginPath(); c.arc(W - 22, m + i * sc, 7, 0, Math.PI * 2); c.fill();     // gs dots
  }
  c.fillRect(m - 40, m - 2, 80, 4); c.fillRect(m - 2, m - 14, 4, 28);           // aircraft symbol
  if (!ap || !ap.established) {
    c.fillStyle = 'rgba(255,255,255,0.45)'; c.font = '600 26px Segoe UI'; c.textAlign = 'center';
    c.fillText('NO GUIDANCE', m, m - 40);
    return;
  }
  // localizer needle: loc > 0 = centerline is to your right
  c.strokeStyle = '#f2b134'; c.lineWidth = 7;
  const lx = m + ap.loc * sc; c.beginPath(); c.moveTo(lx, 20); c.lineTo(lx, W - 20); c.stroke();
  // glideslope diamond: above the path → diamond below center (fly down)
  const gy = m + ap.gs * sc;
  c.fillStyle = '#e04ed8'; c.beginPath(); c.moveTo(W - 22, gy - 18); c.lineTo(W - 8, gy); c.lineTo(W - 22, gy + 18); c.lineTo(W - 36, gy); c.closePath(); c.fill();
}
function hud(dt) {
  const s = plane.state();
  $('ias').textContent = Math.round(s.ias * KT);
  $('alt').textContent = Math.round(s.agl * FT);
  $('vs').textContent = Math.round(s.vs * FT * 60 / 10) * 10;
  $('hdg').textContent = String(Math.round(((-s.heading / DEG) % 360 + 360) % 360)).padStart(3, '0');   // compass: +Z = 360, clockwise
  $('thr').textContent = Math.round(s.throttle * 100);
  $('thrFill').style.width = `${s.throttle * 100}%`;
  $('flaps').textContent = s.hasFlaps ? Math.round(s.flapPos * 10) : '—';
  $('fuel').textContent = s.fuel.toFixed(1);
  $('fuelFill').style.width = `${(s.fuel / plane.spec.fuelMax) * 100}%`;
  const mins = Math.round(s.endurance * 60);
  $('endur').textContent = s.engineRunning && isFinite(s.endurance) ? `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')} left` : '';
  $('eng').textContent = s.engineRunning ? `Engine ${Math.round(s.fuelFlowGph * 10) / 10} gph` : 'Engine OFF (K)';
  $('gnd').textContent = `${s.retract ? `Gear ${s.gearPos >= 1 ? 'down' : s.gearPos <= 0 ? 'UP' : '…'} · ` : ''}${s.onGround ? s.surface : 'airborne'}`;
  $('assistLbl').textContent = `Assists: ${s.assists.wingsLevel || s.assists.pathHold ? 'ON' : 'OFF'}${pilot ? ' · DEMO' : ''}`;
  $('tscale').textContent = `${paused ? 'PAUSED' : timeScale !== 1 ? timeScale + '×' : ''}`;
  $('warn').classList.toggle('on', s.stallWarning && !s.crashed);
  $('warn').textContent = s.stalled ? 'STALL' : 'STALL WARNING';
  $('cue').style.display = s.rotateCue && !pilot ? 'block' : 'none';
  const stuck = s.onGround && s.throttle > 0.3 && s.groundSpeed < 0.5 ? s.stuck : [];
  $('stuck').style.display = stuck.length ? 'block' : 'none'; $('stuck').textContent = stuck.join('\n');
  const ap = s.approach;
  $('rwyName').textContent = ap ? (Math.cos(ap.landingHeading) > 0 ? 'RWY 36' : 'RWY 18') : '';
  drawGs(ap, s);
  let t = '';
  if (ap && s.onGround && s.onRunway) t = `Runway left: ${Math.max(0, Math.round(ap.remaining))} m`;
  else if (ap && ap.established) {
    const dev = ap.gs > 0.6 ? 'HIGH: more descent' : ap.gs < -0.6 ? 'LOW: add power' : 'On glideslope';
    t = `${dev}<br>${(ap.dist / 1000).toFixed(1)} km to touchdown · target ${Math.round(plane.spec.vApproach * KT)} kt`;
  } else if (ap) t = 'Line up with the runway for guidance';
  $('gsText').innerHTML = t;
  if (msgT > 0 && (msgT -= dt) <= 0) $('msg').style.display = 'none';
}

// ---------- camera ----------
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
let camInit = false;
function updateCamera(dt) {
  const p = plane.position, f = plane.fwd();
  const flatF = new THREE.Vector3(f.x, 0, f.z).normalize();
  if (camMode === 1) {                       // cockpit
    const eye = new THREE.Vector3(0.25, 0.75, 0.9).applyQuaternion(plane.q).add(p);
    camera.position.copy(eye);
    camera.up.copy(plane.up());
    camera.lookAt(eye.clone().add(f));
    camera.up.set(0, 1, 0);
    camInit = false; return;
  }
  const dist = camMode === 0 ? 15 : 34, h = camMode === 0 ? 4.2 : 10;
  const wantPos = p.clone().addScaledVector(flatF, -dist).add(new THREE.Vector3(0, h - f.y * dist * 0.5, 0));
  wantPos.y = Math.max(wantPos.y, 1.2);
  const wantLook = p.clone().addScaledVector(f, 8);
  if (!camInit) { camPos.copy(wantPos); camLook.copy(wantLook); camInit = true; }
  camPos.lerp(wantPos, 1 - Math.exp(-dt * 4));
  camLook.lerp(wantLook, 1 - Math.exp(-dt * 8));
  camera.position.copy(camPos); camera.lookAt(camLook);
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const rdt = Math.min(0.05, (now - last) / 1000); last = now;
  tick(rdt);
  renderer.render(scene, camera);
}
function tick(rdt) {
  if (!paused) {
    const dt = rdt * timeScale;
    const input = pilot ? pilot.update() : readInput(rdt);
    if (pilot) { kb.flaps = input.flaps; kb.throttle = input.throttle; }
    plane.update(dt, input);
    model.setControls({ aileron: plane.input.roll, elevator: plane.input.pitch, rudder: plane.input.rudder, flaps: plane.flapPos / 3 });
    model.setGear(plane.gearPos);
    model.spinProp(plane.propSpin);
    handleEvents();
  }
  updatePapis(plane);
  updateCamera(rdt);
  sun.position.copy(plane.position).add(new THREE.Vector3(60, 120, -40)); sun.target.position.copy(plane.position);
  hud(rdt);
  audio.update(plane.state());
}
start('apron');
requestAnimationFrame(frame);

// for the browser console / automated checks
// advance(sec) runs the page's own frame logic (keyboard input included) without waiting for
// requestAnimationFrame, so a background tab can still be tested; it renders once at the end.
window.ft = {
  plane, model, RWY, start, approachInfo, keys, get pilot() { return pilot; }, setTimeScale: (s) => { timeScale = s; },
  advance(sec, step = 1 / 60) { for (let t = 0; t < sec; t += step) tick(step); renderer.render(scene, camera); return plane.state(); },
};

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
