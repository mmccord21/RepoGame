// Standalone test scene for the pre-flight walk-around (preflight-test.html). Not part of the game.
// A random plane job (jobs.js + prep.js) sits on a tie-down spot on an apron next to a runway.
// Walk around it and do or skip items (src/preflight.js), then climb in and taxi / take off with the
// flight model (src/flight.js) to feel what you skipped.
import * as THREE from 'three';
import { Plane, makeRunway, KT, FT, SINGLE_PROP } from './flight.js';
import { loadPlane } from './planemodel.js';
import { loadPeople, makeCharacter, peopleReady } from './people.js';
import { Walker } from './foot.js';
import { startPreflight } from './preflight.js';
import { generatePlaneJob, forcePlaneType } from './jobs.js';
import { rollCase, PREFLIGHT_EFFECTS } from './prep.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DEG = Math.PI / 180;
const FUEL_SCALE = 20;   // the cruise is a time-compressed map sequence in the game; burn fast here so fuel effects show

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const sky = new THREE.Color(0x9fc8ea); scene.background = sky; scene.fog = new THREE.Fog(sky, 700, 5000);
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 8000);
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x5a6a3a, 1.1));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 1, far: 300 });
scene.add(sun, sun.target);

// ---------- airfield: runway along Z at x = 0, apron to the east, plane parked nose-west ----------
const RWY = makeRunway({ x: 0, z: 0, heading: 0, length: 900, width: 24, name: 'RWY 36' });
const PAVED = [
  { minX: 12, maxX: 34, minZ: -338, maxZ: -322 },   // taxiway
  { minX: 32, maxX: 110, minZ: -370, maxZ: -290 },  // apron
];
const PARK = { x: 62, z: -330, heading: -Math.PI / 2 };
const groundAt = (x, z) => ({ height: 0, surface: RWY.contains(x, z) || PAVED.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) ? 'runway' : 'grass' });
const tl = new THREE.TextureLoader();
const tex = (p, rx, ry) => { const t = tl.load(p); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.colorSpace = THREE.SRGBColorSpace; return t; };
{
  const g = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshStandardMaterial({ color: 0x75944a, roughness: 1 }));
  g.rotation.x = -Math.PI / 2; g.receiveShadow = true; scene.add(g);
  const rw = new THREE.Mesh(new THREE.PlaneGeometry(RWY.width, RWY.length), new THREE.MeshStandardMaterial({ map: tex('/textures/asphalt_02/diff.jpg', 4, 150), color: 0x8a8a8a, roughness: 0.9 }));
  rw.rotation.x = -Math.PI / 2; rw.position.y = 0.04; rw.receiveShadow = true; scene.add(rw);
  const concrete = new THREE.MeshStandardMaterial({ map: tex('/textures/concrete_pavement/diff.jpg', 8, 8), color: 0xb5b2aa, roughness: 0.9 });
  for (const b of PAVED) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(b.maxX - b.minX, b.maxZ - b.minZ), concrete);
    m.rotation.x = -Math.PI / 2; m.position.set((b.minX + b.maxX) / 2, 0.03, (b.minZ + b.maxZ) / 2); m.receiveShadow = true; scene.add(m);
  }
  const white = new THREE.MeshBasicMaterial({ color: 0xf4f4f0 }), yellow = new THREE.MeshBasicMaterial({ color: 0xe8c33a });
  const stripe = (w, d, x, z, mat = white) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.06, z); scene.add(m); };
  for (let z = -380; z <= 380; z += 50) stripe(0.9, 28, 0, z);
  stripe(0.4, RWY.length, 11.6, 0); stripe(0.4, RWY.length, -11.6, 0);
  stripe(PARK.x - 10, 0.4, (PARK.x + 10) / 2, -330, yellow);                   // lead-in line to the runway
  for (const dz of [-14, 0, 14]) { stripe(0.3, 9, PARK.x + 1, PARK.z + dz + 5, yellow); stripe(0.3, 9, PARK.x + 1, PARK.z + dz - 5, yellow); }   // tie-down rows
  const hangar = new THREE.Mesh(new THREE.BoxGeometry(26, 9, 22), new THREE.MeshStandardMaterial({ color: 0x9aa3a8, roughness: 0.7, metalness: 0.3 }));
  hangar.position.set(98, 4.5, -390); hangar.castShadow = hangar.receiveShadow = true; scene.add(hangar);
  // a couple of other parked planes' tie-down blocks
  for (const dz of [-14, 14]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.4), new THREE.MeshStandardMaterial({ color: 0x555555 })); b.position.set(PARK.x, 0.1, PARK.z + dz); scene.add(b); }
}
const HANGAR_BOX = { minX: 85, maxX: 111, minZ: -401, maxZ: -379 };

// ---------- state ----------
let p3d = null, plane = null, walker = null, pf = null, job = null, result = null, mode = 'loading';
let seed = +(new URLSearchParams(location.search).get('seed')) || Math.floor(Math.random() * 1e6);
const keys = {};
const kb = { throttle: 0, flaps: 0, pitch: 0, roll: 0 };
const WORLD = { places: [{ id: 'h1', kind: 'home', name: '12 Oak St', open: [0, 24], parking: [{}] }, { id: 'h2', kind: 'home', name: '40 Elm Ave', open: [0, 24], parking: [{}] }] };

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function rollJob() {
  const rng = mulberry(seed);
  forcePlaneType('highWing');                    // this page flies the high-wing; flight-test.html has every type
  const j = generatePlaneJob(WORLD, rng, { tier: 1 + Math.floor(rng() * 3) });
  rollCase(j, rng);
  // The test plane is always out on the ramp. A hangar/shop plane was pulled out, often with the tow bar.
  if (j.plane.parked !== 'tiedown') j.plane.towed = rng() < 0.6;
  // Prep is assumed done for keys and battery (not this minigame's job).
  for (const k of ['keysOffice', 'keysFbo', 'keysMissing', 'planeBattery', 'hangared']) if (j.cond[k]) j.fixed[k] = true;
  return j;
}

function showJob() {
  $('seed').textContent = seed;
  $('jobDesc').textContent = `${job.vehicle.tail} · ${job.vehicle.desc} · ${job.plane.parked === 'tiedown' ? 'on a tie-down' : `pulled out of the ${job.plane.parked}${job.plane.towed ? ' with a tow bar' : ''}`}`;
  const h = job.plane.hidden, c = job.cond, f = [];
  const tag = (t, bad) => f.push(`<span class="${bad ? 'bad' : ''}">${t}</span>`);
  if (c.propChain) tag('prop chain', true);
  if (c.planeFlat) tag('flat left main', true);
  if (c.planeFuel) tag('low fuel', true);
  if ($('showHidden').checked) {
    tag(`pitot cover ${h.pitotCover ? 'on' : 'off'}`, h.pitotCover);
    if (h.water) tag('water in fuel', true);
    if (h.capLoose) tag('fuel cap loose', true);
    if (h.oilLow) tag('oil low', true);
    if (!h.water && !h.capLoose && !h.oilLow) tag('no hidden faults');
  }
  $('facts').innerHTML = f.join('');
}

async function init() {
  p3d = await loadPlane('/models/plane.glb');
  p3d.root.position.y = -SINGLE_PROP.gearHeight;   // planemodel: wheels at y=0; flight model: origin at the CG
  plane = new Plane({ mesh: p3d.root, groundAt, runways: [RWY], fuelScale: FUEL_SCALE });
  plane.object.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(plane.object);
  try { await loadPeople(); } catch (e) { console.warn(e); }
  newJob();
  requestAnimationFrame(frame);
}

function newJob() { job = rollJob(); showJob(); startWalk(); }

function startWalk() {
  pf?.dispose();
  for (const m of leftBehind) m.removeFromParent();
  leftBehind = [];
  result = null; mode = 'walk';
  plane.holds = { tieDown: false, chocks: false, gustLock: false, flatTire: null, pitotCover: false, deadBattery: false };
  plane.applyPreflight();
  plane.reset({ x: PARK.x, z: PARK.z, heading: PARK.heading, engine: false });
  plane.object.updateMatrixWorld(true);
  p3d.setTailNumber(job.vehicle.tail);
  pf = startPreflight(job, p3d, { overlay: document.body });
  // the walker arrives from the hangar side, behind the right wing
  if (!walker) {
    const char = peopleReady() ? makeCharacter(mulberry(seed + 1)) : stubCharacter();
    walker = new Walker(char, { x: PARK.x + 7, z: PARK.z - 7, rot: -Math.PI / 4 });
    scene.add(walker.mesh);
  } else { walker.x = PARK.x + 7; walker.z = PARK.z - 7; walker.rot = -Math.PI / 4; walker.speed = 0; }
  walker.mesh.visible = true;
  $('fly').style.display = 'none'; $('result').textContent = '';
  help();
  message(`Walk around ${job.vehicle.tail}. Do what you need, but the clock is running.`, 5);
}
let leftBehind = [];

function depart() {
  if (mode !== 'walk') return;
  result = pf.depart();
  mode = 'fly';
  walker.mesh.visible = false;
  // physical conditions from the case sheet (the checklist only decides whether they surprise you)
  if (job.cond.planeFlat && !job.fixed.planeFlat) plane.holds.flatTire = 'left';
  plane.fuel = job.cond.planeFuel && !job.fixed.planeFuel ? 10 : plane.spec.fuelMax;
  plane.applyPreflight(result.effects, result.detail);
  // chocks you left in stay on the ramp when it hops them (ropes stay tied to the plane)
  for (const id of ['chocks']) for (const m of pf.props[id] || []) { scene.attach(m); leftBehind.push(m); }
  kb.throttle = 0; kb.flaps = 0; kb.pitch = 0; kb.roll = 0;
  const armed = Object.keys(result.effects);
  $('armed').innerHTML = armed.length ? armed.map((e) => `<div>⚠ ${e}: ${PREFLIGHT_EFFECTS[e]}</div>`).join('') : '<div style="color:#37d67a">Nothing armed. Clean walk-around.</div>';
  const m = Math.floor(result.time / 60), s = Math.round(result.time % 60);
  $('result').innerHTML = `Walk-around took ${m}:${String(s).padStart(2, '0')} · noise ${result.noise.toFixed(2)} · ${result.done.length} done, ${result.skipped.length} skipped` +
    (result.findings.length ? `<br>Found: ${result.findings.map((f) => f.text).join(' ')}` : '');
  $('fly').style.display = 'block';
  help();
  message('In the seat. K starts the engine. Taxi west down the yellow line to the runway, turn right, full power.', 7);
  return result;
}

function doAll() { if (mode !== 'walk') return; for (const it of pf.items) if (!it.done) { const p = p3d.root.localToWorld(it.spot.clone()); for (let i = 0; i < 400 && !it.done; i++) pf.update(0.05, { x: p.x, z: p.z, interact: true }); } }

function stubCharacter() {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.1, 4, 8), new THREE.MeshStandardMaterial({ color: 0x3366aa }));
  mesh.geometry.translate(0, 0.85, 0); mesh.castShadow = true;
  return { mesh, mixer: { update() {} }, play() {} };
}

function help() {
  $('help').innerHTML = mode === 'walk'
    ? '<b>W/S</b> walk · <b>A/D</b> turn · <b>Shift</b> run · hold <b>E</b> at a yellow marker · <b>Enter</b> climb in and go · <b>N</b> new job'
    : '<b>K</b> engine · <b>R/F</b> throttle · <b>A/D</b> steer / roll · <b>W/S</b> nose down / up · <b>Q/E</b> rudder · <b>Space</b> brakes · <b>X/Z</b> flaps · <b>Backspace</b> back to the walk-around · <b>N</b> new job';
}

// ---------- messages ----------
let msgT = 0;
function message(t, secs = 6, cls = '') { const m = $('msg'); m.textContent = t; m.className = `panel ${cls}`; m.style.display = 'block'; msgT = secs; }
function skipText(effect) { return result?.events.find((e) => e.effect === effect)?.text || PREFLIGHT_EFFECTS[effect]; }
function handleEvents() {
  for (const e of plane.drainEvents()) {
    if (e.type === 'preflight') {
      message(skipText(e.effect) + (e.noise ? '\n(NOISE: heads turn across the field.)' : ''), 7, 'warn');
    }
    if (e.type === 'held' && !(msgT > 0 && $('msg').classList.contains('warn'))) message(e.reasons.slice(0, 2).join('\n'), 3);
    if (e.type === 'liftoff') message(`Wheels up (true airspeed ${Math.round(e.ias * KT)} kt).`, 3);
    if (e.type === 'crash') message(`CRASH: ${e.cause}. Backspace to walk around again, N for a new job.`, 999, 'warn');
    if (e.type === 'engine-out') message(e.cause === 'oil' ? 'The engine seizes. No oil pressure. Glide it down.' : 'Engine quit: out of fuel. Glide it down.', 8, 'warn');
    if (e.type === 'touchdown') message(`Touchdown, ${Math.round(e.vs * FT * 60)} fpm.`, 3);
  }
}

// ---------- input ----------
addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'Enter'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  const c = e.code;
  if (c === 'KeyN') { seed = Math.floor(Math.random() * 1e6); newJob(); }
  if (mode === 'walk' && (c === 'Enter' || c === 'NumpadEnter')) depart();
  if (mode === 'fly') {
    if (c === 'Backspace') startWalk();
    if (c === 'KeyK') { if (plane.engineRunning) plane.stopEngine(); else { const r = plane.startEngine(); if (!r.ok) message(r.reason, 6, 'warn'); else message('Engine running. R for power, A/D to steer.', 3); } }
    if (c === 'KeyX') kb.flaps = Math.min(3, kb.flaps + 1);
    if (c === 'KeyZ') kb.flaps = Math.max(0, kb.flaps - 1);
  }
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
$('reroll').onclick = (e) => { e.target.blur(); seed = Math.floor(Math.random() * 1e6); newJob(); };
$('restart').onclick = (e) => { e.target.blur(); startWalk(); };
$('doAll').onclick = (e) => { e.target.blur(); doAll(); };
$('go').onclick = (e) => { e.target.blur(); depart(); };
$('showHidden').onchange = (e) => { e.target.blur(); showJob(); };

const k = (...c) => c.some((x) => keys[x]);
function flyInput(dt) {
  const up = k('KeyS', 'ArrowDown') ? 1 : 0, down = k('KeyW', 'ArrowUp') ? 1 : 0;
  const rollT = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0);
  const ramp = (v, t, r) => (t === 0 ? v + (0 - v) * Math.min(1, dt * 8) : clamp(v + Math.sign(t - v) * r * dt, -1, 1));
  kb.pitch = ramp(kb.pitch, up - down, 2.2); kb.roll = ramp(kb.roll, rollT, 3.5);
  if (k('KeyR')) kb.throttle = Math.min(1, kb.throttle + dt * 0.6);
  if (k('KeyF')) kb.throttle = Math.max(0, kb.throttle - dt * 0.6);
  const rudder = (k('KeyE') ? 1 : 0) - (k('KeyQ') ? 1 : 0) + (plane.onGround ? rollT : 0);
  return { throttle: kb.throttle, pitch: kb.pitch, roll: plane.onGround ? 0 : kb.roll, rudder: clamp(rudder, -1, 1), brake: k('Space') ? 1 : 0, flaps: kb.flaps };
}

// ---------- camera ----------
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
let camInit = false, camOverride = null;   // camOverride: { pos, look } for screenshots (pft.view)
function updateCamera(dt) {
  let wantPos, wantLook;
  if (mode === 'walk') {
    const f = new THREE.Vector3(Math.sin(walker.rot), 0, Math.cos(walker.rot));
    wantPos = new THREE.Vector3(walker.x, 2.4, walker.z).addScaledVector(f, -4.2);
    wantLook = new THREE.Vector3(walker.x, 1.1, walker.z).addScaledVector(f, 1.5);
  } else {
    const p = plane.position, f = plane.fwd(), flat = new THREE.Vector3(f.x, 0, f.z).normalize();
    wantPos = p.clone().addScaledVector(flat, -15).add(new THREE.Vector3(0, 4.2 - f.y * 7, 0)); wantPos.y = Math.max(wantPos.y, 1.2);
    wantLook = p.clone().addScaledVector(f, 8);
  }
  if (camOverride) { camera.position.copy(camOverride.pos); camera.lookAt(camOverride.look); return; }
  if (!camInit) { camPos.copy(wantPos); camLook.copy(wantLook); camInit = true; }
  camPos.lerp(wantPos, 1 - Math.exp(-dt * 5)); camLook.lerp(wantLook, 1 - Math.exp(-dt * 8));
  camera.position.copy(camPos); camera.lookAt(camLook);
}

// ---------- HUD ----------
function hud(dt) {
  if (mode === 'fly') {
    const s = plane.state();
    $('ias').textContent = Math.round(s.ias * KT);
    $('alt').textContent = Math.round(s.agl * FT);
    $('thr').textContent = Math.round(s.throttle * 100);
    $('flaps').textContent = Math.round(s.flapPos * 10);
    $('fuel').textContent = s.fuelGauge.toFixed(1);
    $('eng').textContent = s.crashed ? 'WRECKED' : s.propBent ? 'Prop bent' : s.engineRunning ? 'Engine on' : 'Engine off (K)';
    $('lStall').classList.toggle('on', s.stallWarning && !s.crashed);
    $('lOil').classList.toggle('on', s.oilWarning);
    $('lFuel').classList.toggle('on', s.fuelGauge < plane.spec.fuelMax * 0.15 && s.engineRunning);
    $('lPower').classList.toggle('on', s.engineRunning && s.power < 0.95);
    $('lHeld').classList.toggle('on', s.onGround && s.throttle > 0.3 && s.groundSpeed < 0.3 && s.stuck.length > 0);
  }
  if (msgT > 0 && (msgT -= dt) <= 0) $('msg').style.display = 'none';
}

// ---------- loop ----------
let last = performance.now(), clock = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  tick(dt);
  renderer.render(scene, camera);
}
function tick(dt) {
  clock += dt;
  if (mode === 'walk') {
    walker.update(dt, { fwd: (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0), side: (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0), run: k('ShiftLeft', 'ShiftRight') },
      { colliders: [...pf.colliders(), HANGAR_BOX] });
    pf.update(dt, { x: walker.x, z: walker.z, interact: k('KeyE') });
  } else if (mode === 'fly') {
    plane.update(dt, flyInput(dt));
    handleEvents();
  }
  p3d.setControls({ aileron: plane.input.roll, elevator: plane.input.pitch, rudder: plane.input.rudder, flaps: plane.flapPos / 3 });
  p3d.spinProp(plane.propSpin);
  p3d.update(clock);
  updateCamera(dt);
  const focus = mode === 'walk' ? new THREE.Vector3(walker.x, 0, walker.z) : plane.position;
  sun.position.copy(focus).add(new THREE.Vector3(30, 60, -20)); sun.target.position.copy(focus);
  hud(dt);
}

init();

// for the browser console / automated checks: advance(sec) runs the frame logic without rAF
window.pft = {
  get pf() { return pf; }, get plane() { return plane; }, get job() { return job; }, get result() { return result; }, get walker() { return walker; }, get mode() { return mode; },
  keys, depart, doAll, startWalk, newJob: (s) => { seed = s ?? Math.floor(Math.random() * 1e6); newJob(); },
  doItems(ids) { for (const it of pf.items) if (ids.includes(it.id) && !it.done) { const p = p3d.root.localToWorld(it.spot.clone()); for (let i = 0; i < 400 && !it.done; i++) pf.update(0.05, { x: p.x, z: p.z, interact: true }); } },
  advance(sec, step = 1 / 60) { for (let t = 0; t < sec; t += step) tick(step); renderer.render(scene, camera); return plane.state(); },
  render() { renderer.render(scene, camera); },
  view(pos, look) { camOverride = pos ? { pos: new THREE.Vector3(...pos), look: new THREE.Vector3(...look) } : null; },
};
