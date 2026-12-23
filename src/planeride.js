// The 'plane' ride mode, shared by every site that lets you fly (the flight school's lessons, the
// plane repo in src/sites/planerepo.js). It owns what flying a flight.js Plane by keyboard needs:
// the keys → control inputs, the ride proxy the camera and minimap follow, the camera range and
// fog while flying, and the instrument panel at the bottom of the screen.
//
// One plane is flown at a time. A site calls enterRide(plane, opts) to climb in and exitRide()
// when it is done (then player.backToTruck(), or put the walker back, as the site needs). Each frame
// the site steps its own plane with plane.update(dt, readInput(dt)), calls applyFlightFog(t) and
// renderHud(...). The chase camera for mode 'plane' is declared once (flightschool.modes.plane).
import { KT, FT } from './flight.js';
import { G, keys } from './game.js';
import { stowPlayer } from './player.js';

export const MODE = 'plane';
export const CAM = [[16, 5], [30, 10], [6, 90]];   // chase camera [dist, height] for the 3 views
const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const kb = { pitch: 0, roll: 0, throttle: 0, flaps: 0, gear: true };   // gear: retractables, true = down
let active = null;           // { plane, onBackspace, onKey }
let savedFar = null, lastFogT = -1, hud = null;

// The object G.ride points at while flying: x, z, rot for the camera/minimap; camY lifts the chase camera.
export function rideProxy(plane) {
  return {
    get x() { return plane.position.x; },
    get z() { return plane.position.z; },
    get rot() { return plane.heading; },
    get camY() { return Math.max(0, plane.position.y - plane.spec.gearHeight); },
    get speed() { return plane.state().groundSpeed; },
  };
}

// Climb in. opts: throttle/flaps the levers start at, onBackspace() (the site's "end it" menu),
// onKey(code) for any extra keys the site wants while flying.
export function enterRide(plane, { throttle = 0, flaps = 0, onBackspace = null, onKey = null } = {}) {
  active = { plane, onBackspace, onKey };
  kb.pitch = kb.roll = 0; kb.throttle = throttle; kb.flaps = flaps; kb.gear = plane.gearDown ?? true;
  if (G.mode === 'foot') stowPlayer();
  G.mode = MODE; G.ride = rideProxy(plane);
  if (savedFar == null) savedFar = G.camera.far;
  G.camera.far = Math.max(G.camera.far, 2600); G.camera.updateProjectionMatrix();
}

// Climb out: camera range back, panel off. The caller decides where the player goes next.
export function exitRide() {
  active = null;
  kb.pitch = kb.roll = kb.throttle = 0; kb.flaps = 0;
  if (savedFar != null) { G.camera.far = savedFar; G.camera.updateProjectionMatrix(); savedFar = null; }
  if (hud) hud.style.display = 'none';
}

export const activePlane = () => (G.mode === MODE ? active?.plane || null : null);
export const flying = (plane) => G.mode === MODE && active?.plane === plane;

// Keys → flight-model input. R/F throttle, W/S pitch, A/D roll (steer on the ground), Q/E rudder,
// X/Z flaps and G gear (keydown below), Space brakes. A dialog on screen holds the controls neutral.
export function readInput(dt) {
  const plane = active.plane;
  const k = (...c) => c.some((x) => keys[x]);
  if (G.dialogOpen) return { throttle: kb.throttle, pitch: 0, roll: 0, rudder: 0, brake: plane.onGround ? 1 : 0, flaps: kb.flaps, gear: kb.gear };
  const up = k('KeyS', 'ArrowDown') ? 1 : 0, down = k('KeyW', 'ArrowUp') ? 1 : 0;
  const rollT = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0);
  const ramp = (v, t, r) => (t === 0 ? v + (0 - v) * Math.min(1, dt * 8) : clamp(v + Math.sign(t - v) * r * dt, -1, 1));
  kb.pitch = ramp(kb.pitch, up - down, 2.2);
  kb.roll = ramp(kb.roll, rollT, 3.5);
  if (k('KeyR')) kb.throttle = Math.min(1, kb.throttle + dt * 0.6);
  if (k('KeyF')) kb.throttle = Math.max(0, kb.throttle - dt * 0.6);
  const rudder = (k('KeyE') ? 1 : 0) - (k('KeyQ') ? 1 : 0) + (plane.onGround ? rollT : 0);
  return { throttle: kb.throttle, pitch: kb.pitch, roll: plane.onGround ? 0 : kb.roll, rudder: clamp(rudder, -1, 1), brake: k('Space') ? 1 : 0, flaps: kb.flaps, gear: kb.gear };
}

addEventListener('keydown', (e) => {
  if (!active || G.mode !== MODE || G.phoneOpen || G.mapOpen || G.cardOpen || G.overlayOpen || e.repeat) return;
  if (e.code === 'KeyX') kb.flaps = Math.min(3, kb.flaps + 1);
  if (e.code === 'KeyZ') kb.flaps = Math.max(0, kb.flaps - 1);
  if (e.code === 'KeyG' && active.plane.spec.retract && !active.plane.onGround) kb.gear = !kb.gear;
  if (e.code === 'Backspace' && active.onBackspace) { e.preventDefault(); active.onBackspace(); }
  active?.onKey?.(e.code, e);
});

// Town-scale fog (set fresh every frame by the clock) whites out the ground from 400 ft: open it up
// with height. Safe to call more than once a frame (pass the frame time).
export function applyFlightFog(t) {
  const plane = activePlane();
  if (!plane || !G.scene.fog || t === lastFogT) return;
  lastFogT = t;
  const k = 1 + clamp((plane.position.y - 3) / 35, 0, 4);
  G.scene.fog.near *= k; G.scene.fog.far *= k;
}

// ---------------- Instrument panel ----------------
function makeHud() {
  const el = document.createElement('div');
  el.id = 'planeHud';
  el.style.cssText = 'position:fixed;left:50%;bottom:34px;transform:translateX(-50%);min-width:520px;max-width:780px;padding:10px 14px;background:rgba(12,16,22,0.78);border:1px solid rgba(255,255,255,0.15);border-radius:10px;color:#e8eef5;font:13px "Segoe UI",sans-serif;z-index:20;display:none;pointer-events:none';
  document.body.appendChild(el);
  return el;
}

// title / right: the header line (e.g. lesson name, STEP 3 / 11). text: what to do now.
// extra: one line of guidance (HTML). fuel: add a FUEL cell (reads the gauge, which can lie).
export function renderHud(plane, { title = '', right = '', text = '', extra = '', fuel = false, footer = null } = {}) {
  hud ||= makeHud();
  const on = flying(plane) && !G.phoneOpen && !G.mapOpen && !G.overlayOpen;
  hud.style.display = on ? 'block' : 'none';
  if (!on) return;
  const s = plane.state();
  const ias = Math.round(s.ias * KT), alt = Math.round(s.agl * FT), vs = Math.round(s.vs * FT * 60);
  const hdg = Math.round(((s.heading / DEG + 720) % 360) / 10) * 10 || 360;   // -X reads 270
  const cells = [
    ['IAS', `${ias} kt`], ['ALT', `${alt} ft`], ['V/S', `${vs > 0 ? '+' : ''}${vs}`], ['HDG', String(hdg).padStart(3, '0')],
    ['THR', `${Math.round(s.throttle * 100)}%`], ['FLAPS', s.hasFlaps ? `${s.flaps * 10}°` : '—'],
  ];
  if (s.retract) cells.push(['GEAR', s.gearPos >= 1 ? 'DOWN' : s.gearPos <= 0 ? 'UP' : '…']);
  if (fuel) {
    const g = s.fuelGauge, low = g < plane.spec.fuelMax * 0.15;
    cells.push(['FUEL', `<span style="color:${low ? '#ff5a4a' : 'inherit'}">${g.toFixed(1)} gal</span>`]);
  }
  const html = cells.map(([k, v]) => `<div style="text-align:center"><div style="font-size:10px;color:#9fb0c2">${k}</div><div style="font-size:17px;font-weight:600">${v}</div></div>`).join('');
  let line = extra;
  if (s.stallWarning) line = '<span style="color:#ff5a4a;font-weight:700">STALL WARNING — nose down, power up</span>';
  if (s.retract && !s.onGround && s.gearPos < 0.6 && s.agl < 45 && s.vs < -0.5) line = '<span style="color:#ff5a4a;font-weight:700">GEAR UP — press G</span>';
  if (!s.engineRunning && !s.crashed && !s.onGround) line = `<span style="color:#ff5a4a;font-weight:700">ENGINE OUT — best glide ~${Math.round(plane.spec.vApproach * KT)} kt, pick a field</span>`;
  hud.innerHTML = `<div style="display:flex;justify-content:space-between;color:#c9a227;font-size:11px;letter-spacing:1px;margin-bottom:4px"><span>${title.toUpperCase()}</span><span>${right}</span></div>
    <div style="font-size:14px;margin-bottom:6px">${text}</div>
    <div style="display:grid;grid-template-columns:repeat(${cells.length},1fr);gap:6px;margin-bottom:4px">${html}</div>
    <div style="min-height:18px">${line}</div>
    <div style="font-size:11px;color:#8494a6;margin-top:4px">${footer ?? 'R/F throttle · W/S pitch · A/D roll / steer · Q/E rudder · X/Z flaps · Space brakes · C camera · Backspace end'}${s.retract ? ' · G gear' : ''}</div>`;
}
