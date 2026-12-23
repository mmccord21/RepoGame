// Arcade-sim flight model for single-engine prop planes (DESIGN.md §10). PLANE_SPECS has one entry
// per type in jobs.js PLANE_TYPES: pass { spec: specFor(model) } to fly that one.
//
// HOW TO PLUG INTO A SITE
// -----------------------
//   import { Plane, makeRunway, approachInfo, KT, FT } from './flight.js';
//   const rwy = makeRunway({ x: 0, z: 0, heading: 0, length: 900, width: 24 });
//   const plane = new Plane({ x: 0, z: -400, heading: 0, groundAt: (x, z) => site.ground(x, z) });
//   scene.add(plane.object);               // a THREE.Group whose transform the model drives
//   plane.runways = [rwy];                 // optional: enables glideslope guide + "stopped on runway"
//   // each frame:
//   plane.update(dt, { throttle, pitch, roll, rudder, brake, flaps, gear });
//   for (const e of plane.drainEvents()) ...   // liftoff, touchdown {vs, hard, onRunway}, stall, stall-recovered,
//                                              // stopped {onRunway}, left-runway, held {reasons}, crash {cause}, engine-out,
//                                              // gear-up (landed with the wheels still in the wells)
//   hud(plane.state());                    // snapshot of everything the HUD needs (see state())
//
// - Input is plain numbers: throttle 0..1 (lever position), pitch/roll/rudder -1..1 (pitch +1 = pull
//   back / nose up, roll +1 = right, rudder +1 = right; on the ground rudder also steers the nosewheel),
//   brake 0..1, flaps = notch 0..3, gear = true/false for retractables (ignored on the ground).
//   The model owns no DOM and no keyboard.
// - Taildraggers (spec.tailwheel) sit nose-high, fly the tail up as speed builds and pull left under
//   power; hold them straight with rudder.
// - groundAt(x, z) returns { height, surface } where surface is a key of SURFACES ('runway', 'grass',
//   'dirt'). Default: flat grass at height 0. Obstacles (hangars, trucks) are the site's job: read
//   plane.position and plane.radius and call plane.crash('hangar') if you want.
// - Prep hooks ("will it even fly?"): set plane.holds.* from the condition sheet / pre-flight
//   checklist. tieDown and chocks keep it from moving at all; gustLock locks the yoke (it still taxis
//   but cannot rotate); flatTire ('left' | 'right' | 'nose') drags and pulls to one side; pitotCover
//   makes the airspeed indicator read 0 (stall horn still works, it is a separate vane);
//   deadBattery stops startEngine(). plane.whyStuck() returns readable reasons for the UI.
// - Pre-flight checklist (src/preflight.js): plane.applyPreflight(result.effects, result.detail) arms the
//   consequences of skipped items (flags from prep.js PREFLIGHT_EFFECTS). Each one emits
//   { type: 'preflight', effect } once when it bites, so the host can show that item's skip text.
//   No call (or no flags) = no effect. Call it after reset() and with the engine off.
// - Fuel: plane.fuel in US gallons, burn from fuelFlowGph(throttle). opts.fuelScale speeds burn up
//   for short scenes (the cruise itself is a time-compressed map sequence, not this model).
// - Assists (plane.assists): wingsLevel (stick commands a bank angle, releases to level) and
//   pathHold (neutral stick holds your climb/descent path and auto-pulls in turns). Both on by
//   default, both toggleable. Stalls are always possible: pull hard when slow.
// - Coordinates follow vehicle.js: heading `rot` is yaw, forward = (sin rot, 0, cos rot). Internals are
//   SI (m, m/s, kg); use KT and FT to convert for display.
import * as THREE from 'three';

export const KT = 1.943844;   // m/s -> knots
export const FT = 3.28084;    // m -> feet
const G = 9.81, RHO = 1.225;
const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const approach = (v, t, r) => (v < t ? Math.min(t, v + r) : Math.max(t, v - r));

export const SURFACES = {
  runway: { roll: 0.02, brake: 0.55, label: 'runway' },
  grass: { roll: 0.07, brake: 0.3, label: 'grass' },
  dirt: { roll: 0.05, brake: 0.35, label: 'dirt strip' },
};

// A light single (think generic high-wing four-seater). Tune here, not in update().
export const SINGLE_PROP = {
  name: 'Single-engine prop',
  mass: 1000,            // kg, loaded
  wingArea: 16,          // m²
  cl0: 0.3, clAlpha: 4.6, // lift = cl0 + clAlpha * alpha (rad)
  alphaStall: 15 * DEG,  // critical angle of attack
  cd0: 0.03, cdInduced: 0.05,
  thrust: 4600,          // N static at full throttle
  vThrustZero: 80,       // m/s where the prop stops pulling
  vRotate: 55 / KT,      // m/s; the "ROTATE" cue (indicated)
  vApproach: 65 / KT,    // m/s; target speed on final with full flaps
  flapCl: [0, 0.18, 0.38, 0.6], flapCd: [0, 0.008, 0.022, 0.045], flapTrim: [0, 1, 2, 3].map((d) => d * DEG),
  gearHeight: 1.15,      // CG above the wheel bottoms, nose wheel down
  mainsBehind: 0.3,      // main gear axle this far behind the CG (rotation point)
  tailStrike: 13 * DEG,
  fuelMax: 40,           // US gal
  burnIdle: 1.6, burnFull: 10, // gal/h
  radius: 5.5,           // collision radius for the site
};

// Handling knobs every spec has; the values here are the four-seat high-wing's.
const HANDLING = {
  maxBank: 55 * DEG,     // bank at full stick (wings-level assist)
  rollRate: 1.6,         // rad/s
  pitchRate: 0.25,       // climb/dive rate change at full stick (path hold)
  rudderRate: 0.35,      // rad/s of yaw from full rudder in the air
  stallBite: 1,          // how hard a wing drops in a stall
  tailwheel: false, sitPitch: 0,  // taildragger: nose-up attitude it sits at on the ground
  torque: 0,             // rad/s of left swing at full power on the ground
  rollMul: 1,            // rolling drag off the pavement (big tires < 1)
  retract: false, gearDrag: 0,    // retractable gear, and the drag it adds while down
};
const NO_FLAPS = [0, 0, 0, 0];

// Every type is a single-engine piston (DESIGN §7 chapter 4). Speeds are indicated; fuel matches
// jobs.js PLANE_TYPES; gearHeight / mainsBehind match the model in planebuild.js.
export const PLANE_SPECS = {
  highWing: SINGLE_PROP,
  // Two-seat low-wing with a T-tail: light, lively, slow.
  trainer: {
    ...SINGLE_PROP, name: 'Two-seat trainer', mass: 760, wingArea: 12.6, cl0: 0.28, cd0: 0.033,
    thrust: 3400, vThrustZero: 75, vRotate: 53 / KT, vApproach: 62 / KT,
    gearHeight: 1.18, mainsBehind: 0.35, fuelMax: 26, burnIdle: 1.1, burnFull: 6.5, radius: 5,
    rollRate: 2, pitchRate: 0.27, stallBite: 0.7,
  },
  // Fabric two-seater on a tailwheel: floats off the ground at walking-pace speeds, and is slow doing it.
  taildragger: {
    ...SINGLE_PROP, name: 'Two-seat taildragger', mass: 600, wingArea: 16.5, cl0: 0.35, alphaStall: 16 * DEG, cd0: 0.046,
    thrust: 2700, vThrustZero: 58, vRotate: 42 / KT, vApproach: 52 / KT,
    gearHeight: 1.25, mainsBehind: -0.75, tailStrike: 12 * DEG, fuelMax: 36, burnIdle: 1.1, burnFull: 6, radius: 5.5,
    rollRate: 1.3, maxBank: 50 * DEG, tailwheel: true, sitPitch: 11 * DEG, torque: 0.045, rollMul: 0.8,
  },
  // Heavy, slick, retractable: fast and it does not like to be slow.
  lowWing: {
    ...SINGLE_PROP, name: 'Low-wing retractable', mass: 1250, wingArea: 15.5, cl0: 0.25, clAlpha: 4.8, cd0: 0.024,
    thrust: 6200, vThrustZero: 105, vRotate: 65 / KT, vApproach: 75 / KT,
    gearHeight: 1.25, mainsBehind: 0.35, fuelMax: 64, burnIdle: 2, burnFull: 13, radius: 5.5,
    rollRate: 1.7, stallBite: 1.35, retract: true, gearDrag: 0.012, rudderRate: 0.3,
  },
  // Bush hauler: huge flaps, huge tires, short takeoffs, a strong pull to the left.
  bush: {
    ...SINGLE_PROP, name: 'Bush plane', mass: 1150, wingArea: 18.5, cl0: 0.45, clAlpha: 4.7, alphaStall: 17 * DEG, cd0: 0.045,
    thrust: 6800, vThrustZero: 70, vRotate: 47 / KT, vApproach: 56 / KT,
    flapCl: [0, 0.25, 0.55, 0.85], flapCd: [0, 0.012, 0.035, 0.075], flapTrim: [0, 1, 2, 3].map((d) => d * DEG),
    gearHeight: 1.55, mainsBehind: -0.85, tailStrike: 11 * DEG, fuelMax: 56, burnIdle: 2.2, burnFull: 14, radius: 6,
    rollRate: 1.25, maxBank: 50 * DEG, stallBite: 0.6, tailwheel: true, sitPitch: 10 * DEG, torque: 0.055, rollMul: 0.35,
  },
  // Aerobatic biplane: rolls like a top, stops flying abruptly, no flaps, lots of drag.
  biplane: {
    ...SINGLE_PROP, name: 'Aerobatic biplane', mass: 640, wingArea: 11.2, cl0: 0.2, clAlpha: 4.2, alphaStall: 18 * DEG, cd0: 0.055,
    thrust: 5200, vThrustZero: 90, vRotate: 55 / KT, vApproach: 70 / KT,
    flapCl: NO_FLAPS, flapCd: NO_FLAPS, flapTrim: NO_FLAPS,
    gearHeight: 1.3, mainsBehind: -0.75, tailStrike: 12 * DEG, fuelMax: 28, burnIdle: 2, burnFull: 13, radius: 3.8,
    rollRate: 3.2, maxBank: 75 * DEG, pitchRate: 0.34, rudderRate: 0.5, stallBite: 1.3, tailwheel: true, sitPitch: 11 * DEG, torque: 0.06,
  },
};
export const specFor = (model) => PLANE_SPECS[model] || SINGLE_PROP;

export class Plane {
  constructor(opts = {}) {
    this.spec = { ...HANDLING, ...SINGLE_PROP, ...(opts.spec || {}) };
    this.object = opts.mesh ? wrap(opts.mesh) : makePlaceholderPlane();
    this.groundAt = opts.groundAt || (() => ({ height: 0, surface: 'grass' }));
    this.runways = opts.runways || [];
    this.wind = opts.wind || new THREE.Vector3();          // steady wind, m/s (blowing toward)
    this.fuelScale = opts.fuelScale ?? 1;
    this.fuel = opts.fuel ?? this.spec.fuelMax;
    this.assists = { wingsLevel: true, pathHold: true, ...(opts.assists || {}) };
    this.holds = { tieDown: false, chocks: false, gustLock: false, flatTire: null, pitotCover: false, deadBattery: false, ...(opts.holds || {}) };
    this.events = [];
    this.applyPreflight();
    this.reset({ x: opts.x ?? 0, z: opts.z ?? 0, heading: opts.heading ?? 0, y: opts.y, speed: opts.speed ?? 0, engine: opts.engine ?? true });
  }

  get radius() { return this.spec.radius; }

  // Put the plane somewhere. With y above the ground (and speed) it starts flying.
  reset({ x = 0, z = 0, heading = 0, y, speed = 0, pitch = 0, engine = true, throttle } = {}) {
    const g = this.groundAt(x, z), s = this.spec;
    if (y === undefined && s.tailwheel) pitch ||= s.sitPitch;      // parked: on its tail
    this.position = new THREE.Vector3(x, y ?? g.height + s.gearHeight * Math.cos(pitch) + s.mainsBehind * Math.sin(pitch), z);
    this.gearDown = true; this.gearPos = 1; this.bellied = false;
    this.q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch, heading, 0, 'YXZ'));
    this.velocity = this.fwd().multiplyScalar(speed);
    this.throttle = throttle ?? 0; this.flaps = 0; this.flapPos = 0;
    this.onGround = y === undefined || y - g.height <= s.gearHeight + 0.05;
    this.engineRunning = engine && this.fuel > 0;
    this.crashed = null; this.stalled = false; this.stallWarning = false;
    this.alpha = 0; this.lastTouchdownVs = 0; this.airTime = 0; this.stoppedFired = this.onGround;
    this.rates = { p: 0, q: 0, r: 0 }; this.wingDrop = 0; this.propSpin = 0; this.strainT = 0;
    this.input = { pitch: 0, roll: 0, rudder: 0, brake: 0 };
    this.sync();
  }

  // ----- body axes (local +Z forward, +Y up, +X left) -----
  fwd() { return new THREE.Vector3(0, 0, 1).applyQuaternion(this.q); }
  up() { return new THREE.Vector3(0, 1, 0).applyQuaternion(this.q); }
  right() { return new THREE.Vector3(-1, 0, 0).applyQuaternion(this.q); }
  get heading() { const f = this.fwd(); return Math.atan2(f.x, f.z); }
  get pitch() { return Math.asin(clamp(this.fwd().y, -1, 1)); }
  get bank() { const r = this.right(), u = this.up(); return Math.atan2(-r.y, u.y); }

  get hasFlaps() { return this.spec.flapCl.some((c) => c > 0); }

  startEngine() {
    if (this.engineRunning) return { ok: true };
    if (this.bellied) return { ok: false, reason: 'The prop is curled from the belly landing.' };
    // pre-flight: a prop chain or tow bar left on bites the first time the engine turns over
    if (this.propBent) return { ok: false, reason: 'The prop is bent. This plane is not flying today.' };
    if (this.pre.propChained) { this.propBent = true; this.preEvent('propChained'); return { ok: false, reason: 'The starter grinds against the prop chain and something bends.' }; }
    if (this.pre.towBarOn) { this.preEvent('towBarOn'); this.crash('prop strike: the tow bar was still on'); return { ok: false, reason: 'The prop hit the tow bar.' }; }
    if (this.holds.deadBattery) return { ok: false, reason: 'Dead battery. The prop barely turns over.' };
    if (this.fuel <= 0) return { ok: false, reason: 'No fuel.' };
    this.engineRunning = true; this.emit('engine-start'); return { ok: true };
  }
  stopEngine() { if (this.engineRunning) { this.engineRunning = false; this.emit('engine-stop'); } }

  fuelFlowGph(throttle = this.throttle) {
    return this.engineRunning ? this.spec.burnIdle + (this.spec.burnFull - this.spec.burnIdle) * throttle : 0;
  }

  // Readable reasons it won't go, for the prompt / checklist UI.
  whyStuck() {
    const h = this.holds, out = [];
    if (h.tieDown) out.push('Still tied down. Untie the wing and tail ropes.');
    if (h.chocks) out.push('Wheel chocks are in.');
    if (h.gustLock) out.push('Gust lock is on: the yoke will not move.');
    if (h.flatTire) out.push(`Flat ${h.flatTire} tire: it drags and pulls ${h.flatTire === 'nose' ? 'hard' : 'to the ' + h.flatTire}.`);
    if (h.pitotCover) out.push('Pitot cover is on: the airspeed indicator reads zero.');
    if (this.pre.chocked) out.push('Chocks are still in. It takes a burst of power to hop them.');
    if (this.ropeTaut) out.push(this.pre.anchoredSide === 'towbar' ? 'The tow bar is still on the tailwheel and dug in. Shut down and take it off.'
      : `Still tied down at the ${this.pre.anchoredSide === 'tail' ? 'tail' : (this.pre.anchoredSide || 'left') + ' wing'}. Shut down and untie it.`);
    if (this.propBent) out.push('Prop is bent.');
    if (!this.engineRunning) out.push(h.deadBattery ? 'Engine is off and the battery is dead.' : 'Engine is off.');
    if (this.fuel <= 0) out.push('Out of fuel.');
    return out;
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }

  // ----- pre-flight checklist consequences (see src/preflight.js and prep.js PREFLIGHT_EFFECTS) -----
  // effects: { controlsLocked, noAirspeed, anchored, chocked, propChained, towBarOn, engineStumble,
  //            fuelSiphon, fuelSurprise, oilPressure, flatTire } (missing = false)
  // detail: { anchoredSide: 'left' | 'right' | 'tail', flatSide: 'left' | 'right' | 'nose' }
  applyPreflight(effects = {}, detail = {}) {
    this.pre = { ...effects, anchoredSide: detail.anchoredSide || null };
    this.preFired = {}; this.propBent = false; this.anchor = null; this.ropeTaut = false;
    this.hopT = 0; this.stumbleT = 0; this.oilT = 0; this.powerMul = 1;
    this.preTiming = { stumbleFor: 60, oilWarn: 25, oilFail: 60 };   // seconds (stumble: at full power)
    if (effects.controlsLocked) this.holds.gustLock = true;           // existing hold: yoke locked
    if (effects.noAirspeed) this.holds.pitotCover = true;             // existing hold: IAS reads 0
    if (effects.towBarTail) { this.pre.anchored = true; this.pre.anchoredSide = 'towbar'; }   // taildragger: the bar digs in
    if (effects.flatTire && !this.holds.flatTire) this.holds.flatTire = detail.flatSide || 'left';
    if ((effects.propChained || effects.towBarOn) && this.engineRunning) this.engineRunning = false;  // must go through startEngine()
  }
  preEvent(effect, data = {}) {
    if (this.preFired[effect]) return;
    this.preFired[effect] = true; this.emit('preflight', { effect, ...data });
  }
  // Per frame: decide what the armed consequences do right now. Sets this.powerMul (thrust factor).
  preflightTick(dt) {
    const e = this.pre, T = this.preTiming;
    this.powerMul = 1;
    if (this.engineRunning && (this.propBent || e.propChained || e.towBarOn)) { this.engineRunning = false; this.startEngine(); }   // reset() with engine on
    if (e.controlsLocked && this.onGround && this.airspeed() > this.spec.vRotate * 0.9 && this.pitchDemand > 0.3) this.preEvent('controlsLocked');
    if (e.noAirspeed && this.onGround && this.airspeed() > 15) this.preEvent('noAirspeed');
    if (e.flatTire && this.onGround && Math.hypot(this.velocity.x, this.velocity.z) > 2) this.preEvent('flatTire');
    // water in the fuel: surges at full power for the first minute of it
    if (e.engineStumble && this.engineRunning && this.throttle > 0.8 && this.stumbleT < T.stumbleFor) {
      this.stumbleT += dt;
      if (this.stumbleT > 4) {
        this.preEvent('engineStumble');
        const t = this.stumbleT;
        this.powerMul = Math.sin(t * 2.3) * Math.sin(t * 5.1) > 0.25 ? 0.3 : 0.8;
      }
    }
    if (e.fuelSiphon && !this.onGround && this.engineRunning) this.preEvent('fuelSiphon');
    if (e.fuelSurprise && this.engineRunning && this.fuel < this.spec.fuelMax * 0.15) this.preEvent('fuelSurprise');
    // low oil: a warning a while into the flight, then the engine quits if you are still up there
    if (e.oilPressure && this.engineRunning && !this.onGround) {
      this.oilT += dt;
      if (this.oilT > T.oilWarn) this.preEvent('oilPressure');
      if (this.oilT > T.oilWarn + T.oilFail) { this.engineRunning = false; this.emit('engine-out', { cause: 'oil' }); }
    }
  }
  // What the fuel gauge shows. Skipping the by-eye check on a low plane: the gauges read high until the light.
  fuelGauge() {
    return this.pre.fuelSurprise && !this.preFired.fuelSurprise ? Math.min(this.spec.fuelMax, this.fuel + this.spec.fuelMax * 0.35) : this.fuel;
  }
  drainEvents() { const e = this.events; this.events = []; return e; }
  crash(cause) {
    if (this.crashed) return;
    this.crashed = cause; this.engineRunning = false; this.velocity.set(0, 0, 0);
    this.emit('crash', { cause });
  }

  update(dt, input = {}) {
    // input
    this.throttle = clamp(input.throttle ?? this.throttle, 0, 1);
    this.flaps = clamp(Math.round(input.flaps ?? this.flaps), 0, 3);
    const lock = this.holds.gustLock ? 0 : 1;
    this.pitchDemand = input.pitch || 0;
    const target = { pitch: clamp(input.pitch || 0, -1, 1) * lock, roll: clamp(input.roll || 0, -1, 1) * lock, rudder: clamp(input.rudder || 0, -1, 1), brake: clamp(input.brake || 0, 0, 1) };
    for (const k in target) this.input[k] = approach(this.input[k], target[k], dt * 6);   // a little stick travel
    this.flapPos = approach(this.flapPos, this.flaps, dt * 0.6);
    if (this.spec.retract) {
      if (input.gear !== undefined && !this.onGround) this.gearDown = !!input.gear;
      this.gearPos = approach(this.gearPos, this.gearDown ? 1 : 0, dt * 0.45);   // a couple of seconds in transit
    }

    if (this.crashed) { this.sync(); return; }
    this.preflightTick(dt);
    const steps = Math.ceil(dt / (1 / 120));
    for (let i = 0; i < steps; i++) this.step(dt / steps);

    // fuel
    if (this.engineRunning) {
      this.fuel = Math.max(0, this.fuel - this.fuelFlowGph() / 3600 * dt * this.fuelScale * (this.pre.fuelSiphon ? 2 : 1));
      if (this.fuel <= 0) { this.engineRunning = false; this.emit('engine-out', { cause: 'fuel' }); }
    }
    this.propSpin += (this.engineRunning ? 30 + 160 * this.throttle : this.airspeed() * 0.3) * dt;
    this.sync();
  }

  airVelocity() { return this.velocity.clone().sub(this.wind); }
  airspeed() { return this.airVelocity().length(); }

  step(dt) {
    const s = this.spec, inp = this.input, m = s.mass;
    const fwd = this.fwd(), up = this.up(), right = this.right();
    const air = this.airVelocity(), V = air.length();
    const inv = this.q.clone().invert();
    const vb = air.clone().applyQuaternion(inv);                  // body-frame airflow
    const alpha = V > 1 ? Math.atan2(-vb.y, vb.z) : 0;
    const slip = V > 1 ? Math.atan2(vb.x, Math.max(1, vb.z)) : 0;   // + = moving toward the left wing
    this.alpha = alpha;
    const qS = 0.5 * RHO * V * V * s.wingArea;
    const flapCl = lerpArr(s.flapCl, this.flapPos), flapCd = lerpArr(s.flapCd, this.flapPos);

    // ---- lift curve with stall ----
    const aStall = s.alphaStall;
    this.stallT = this.stalled ? (this.stallT || 0) + dt : 0;
    if (!this.stalled && alpha > aStall && V > 5 && !this.onGround) {
      this.stalled = true; this.wingDrop = (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.6); this.emit('stall');
    } else if (this.stalled && ((alpha < aStall - 3 * DEG && this.stallT > 1.2) || this.onGround)) { this.stalled = false; this.emit('stall-recovered'); }
    let cl;
    if (alpha <= aStall) cl = s.cl0 + s.clAlpha * alpha;
    else { const clMax = s.cl0 + s.clAlpha * aStall; cl = clMax * (this.stalled ? 0.62 : 1) - (alpha - aStall) * 1.2; cl = Math.max(cl, 0.35); }
    cl = clamp(cl, -1.2, 2.5) + flapCl;
    // ground effect: within about half a wingspan the air cushions you (helps the flare)
    const agl0 = this.position.y - this.groundAt(this.position.x, this.position.z).height - s.gearHeight;
    const ge = clamp(1 - agl0 / 6, 0, 1);
    cl *= 1 + 0.12 * ge;
    this.stallWarning = !this.onGround && V > 3 && (alpha > aStall - 4 * DEG || this.stalled);

    const force = new THREE.Vector3(0, -m * G, 0);
    let liftDir = up.clone();
    // lift ⟂ to the airflow, in the body's up direction
    if (V > 0.5) {
      const dir = air.clone().divideScalar(V);
      liftDir = up.clone().addScaledVector(dir, -up.dot(dir)).normalize();
      force.addScaledVector(liftDir, qS * cl);
      const cd = s.cd0 + flapCd + (s.retract ? s.gearDrag * this.gearPos : 0) + s.cdInduced * (1 - 0.4 * ge) * cl * cl + (this.stalled ? 0.12 : 0);
      force.addScaledVector(dir, -qS * cd);
      // keel effect: kill sideways airflow (arcade: strong weathervane)
      force.addScaledVector(right, vb.x * m * 1.5);   // vb.x>0 = moving left → push right
    }
    // thrust
    if (this.engineRunning) force.addScaledVector(fwd, s.thrust * this.throttle * this.powerMul * Math.max(0, 1 - Math.max(0, vb.z) / s.vThrustZero));

    // ---- angular rates (body: p roll-right, q nose-up, r yaw-right) ----
    const eff = clamp(V / 25, 0, 1.2);         // control authority grows with airspeed
    const bank = this.bank, pitch = this.pitch;
    let p = 0, qn = 0, r = 0;
    if (!this.onGround) {
      // roll
      if (this.assists.wingsLevel) {
        const want = inp.roll * s.maxBank;
        p = clamp((want - bank) * 2.2, -s.rollRate, s.rollRate) * Math.min(1, eff);
      } else p = inp.roll * s.rollRate * Math.min(1, eff);
      // a stall drops a wing; gentler close to the ground and with the wings-level assist,
      // so a stalled flare is a hard landing rather than a cartwheel
      if (this.stalled) p += this.wingDrop * s.stallBite * clamp(agl0 / 20, 0.1, 1) * (this.assists.wingsLevel ? 0.5 : 1);
      // pitch: the stick picks an angle of attack; the nose chases it
      let want;
      const alphaFor = (cl) => (cl - flapCl - s.cl0) / s.clAlpha;
      if (this.assists.pathHold && V > 8) {
        // stick = climb/dive *rate*; neutral stick holds the current path (and pulls in a bank).
        // Neutral never stalls you by itself (it mushes with the horn on); pulling can.
        const gamma = Math.asin(clamp(air.y / V, -1, 1));
        const cb = Math.max(Math.cos(clamp(bank, -60 * DEG, 60 * DEG)), 0.5);
        const rate = inp.pitch * s.pitchRate;
        want = alphaFor(m * (V * rate + G * Math.cos(gamma)) / cb / Math.max(qS, 1));
        want = clamp(want, -6 * DEG, inp.pitch > 0.05 ? aStall + 8 * DEG : aStall - 2.5 * DEG);
      } else {
        want = 2 * DEG + lerpArr(s.flapTrim, this.flapPos) + inp.pitch * (inp.pitch > 0 ? 14 : 10) * DEG;
      }
      want = Math.min(want, Math.max(alphaFor(4.2 * m * G / Math.max(qS, 1)), 4 * DEG));   // ~4g limit
      qn = clamp((want - alpha) * 4.5 * Math.min(1, eff), -1.2, 1.2);
      if (V > 8) qn += clamp(force.dot(liftDir) / (m * V), -1, 1);   // follow the flight path as it curves
      if (this.stalled) qn -= 0.5;              // nose drops in a stall
      if (V < 12) qn += -0.6 * Math.cos(pitch) * (1 - V / 12);   // too slow: the nose falls through
      // yaw: weathervane into the airflow, plus rudder
      r = -slip * 3 * Math.min(1, eff) + inp.rudder * s.rudderRate * Math.min(1, eff);
    }
    this.rates = { p, q: qn, r };
    this.rotateBody(p, qn, r, dt);

    // ---- ground ----
    const gnd = this.groundAt(this.position.x, this.position.z);
    const surf = SURFACES[gnd.surface] || SURFACES.grass;
    let held = this.holds.tieDown || this.holds.chocks;
    // pre-flight: chocks left in hold it until a sustained burst of power hops them (loud);
    // one tie-down left on lets it roll to the end of the rope, swinging toward that side, then holds it.
    const pre = this.pre;
    if (pre.chocked && this.onGround) {
      this.hopT = this.engineRunning && this.throttle > 0.7 ? this.hopT + dt : 0;
      if (this.hopT > 1.2) { pre.chocked = false; this.preEvent('chocked', { noise: true }); }
      else held = true;
    }
    if (pre.anchored && this.onGround) {
      this.anchor ||= this.position.clone();
      if (!this.ropeTaut && Math.hypot(this.position.x - this.anchor.x, this.position.z - this.anchor.z) > 1.4) { this.ropeTaut = true; this.preEvent('anchored', { side: pre.anchoredSide }); }
      if (this.ropeTaut) held = true;
    }
    if (this.onGround) {
      const f2 = this.fwd(); const r2 = this.right();
      const flatHoriz = new THREE.Vector3(f2.x, 0, f2.z).normalize();
      const sideH = new THREE.Vector3(r2.x, 0, r2.z).normalize();
      const lift = force.y + m * G;                     // everything but gravity, vertical
      const N = Math.max(0, m * G - lift);
      let along = this.velocity.dot(flatHoriz), side = this.velocity.dot(sideH);
      // longitudinal forces
      let ax = force.dot(flatHoriz) / m;
      const flat = this.holds.flatTire;
      let rollMu = surf.roll * (gnd.surface === 'runway' ? 1 : s.rollMul) + (flat ? (flat === 'nose' ? 0.35 : 0.22) : 0) + (this.bellied ? 0.35 : 0);
      const brakeMu = surf.brake * this.input.brake;
      const resist = (rollMu + brakeMu) * N / m;
      if (along > 0.05) ax -= resist; else if (ax > 0) ax = Math.max(0, ax - resist * 1.4); else ax = 0;
      along = Math.max(0, along + ax * dt);
      if (along < 0.05 && ax <= 0) along = 0;
      // sideways grip
      side *= Math.exp(-10 * dt);
      const pitchNow = this.pitch;
      let newPitch;
      if (s.tailwheel) {
        // sits on its tail; the airflow flies the tail up as speed builds, unless the stick holds it down
        const tailUp = clamp((V - s.vRotate * 0.45) / (s.vRotate * 0.35), 0, 1);
        let want = s.sitPitch + (2 * DEG - s.sitPitch) * tailUp;
        if (this.input.pitch > 0) want += (s.sitPitch - want) * this.input.pitch;
        else want += this.input.pitch * 2 * DEG * tailUp;
        newPitch = clamp(approach(pitchNow, want, 0.32 * dt), 0, s.tailStrike);
      } else {
        // nose wheel holds it down until the elevator can lift it
        const elev = clamp((V - s.vRotate * 0.75) / (s.vRotate * 0.3), 0, 1);
        let pitchRate = this.input.pitch > 0 ? this.input.pitch * 0.25 * elev : 0;
        pitchRate -= (1 - elev) * 0.35 + (this.input.pitch <= 0 ? 0.15 : 0);
        if (V > s.vRotate * 0.75 && this.input.pitch > 0) pitchRate += (lift / (m * G)) * 0.1;
        newPitch = clamp(pitchNow + pitchRate * dt, 0, s.tailStrike);
      }
      // yaw: nose- or tailwheel steering while that wheel is down, rudder once it is fast
      const steering = s.tailwheel ? newPitch > s.sitPitch - 3 * DEG : newPitch < 1 * DEG;
      const steerMax = steering ? 0.65 / (1 + along / 9) : 0;
      let yawRate = this.input.rudder * steerMax * Math.min(1, along / 2.5)   // rudder +1 = right = yaw-right
        + this.input.rudder * (s.tailwheel ? 0.4 : 0.25) * Math.min(1, eff * eff);
      if (s.torque && this.engineRunning) yawRate -= s.torque * this.throttle * clamp(along / 8, 0, 1) * (steering ? 0.5 : 1);
      const pull = 0.07 * Math.min(1, along / 4) * (steering ? 1 : 0.4);
      if (flat === 'left') yawRate -= pull;
      if (flat === 'right') yawRate += pull;
      if (pre.anchored) yawRate += (pre.anchoredSide === 'left' ? -0.6 : pre.anchoredSide === 'right' ? 0.6 : 0) * Math.min(1, along / 1.5);
      if (held) {
        if (this.engineRunning && this.throttle > 0.3) { this.strainT += dt; if (this.strainT > 0.6) { this.strainT = -2; this.emit('held', { reasons: this.whyStuck() }); } }
        along = 0; side = 0; yawRate = 0;
      }
      const heading = this.heading - yawRate * dt;   // heading increases to the left (toward +X)
      this.q.setFromEuler(new THREE.Euler(-newPitch, heading, 0, 'YXZ'));
      const nf = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
      const ns = new THREE.Vector3(-Math.cos(heading), 0, Math.sin(heading));
      let vy = this.velocity.y + (force.y / m) * dt;
      this.velocity.copy(nf).multiplyScalar(along).addScaledVector(ns, side);
      this.velocity.y = Math.max(0, vy);
    } else {
      this.velocity.addScaledVector(force, dt / m);
    }

    this.position.addScaledVector(this.velocity, dt);

    // ---- ground contact ----
    const gp = this.pitch;
    const wheelsUp = s.retract && this.gearPos < 0.6;
    const contactH = (s.gearHeight - (wheelsUp ? 0.6 : 0)) * Math.cos(gp) + s.mainsBehind * Math.sin(Math.max(0, gp));
    const h = this.position.y - gnd.height - contactH;
    if (h <= 0) {
      if (!this.onGround) this.touchdown(-this.velocity.y, gp);
      if (this.crashed) return;
      this.position.y = gnd.height + contactH;
      this.velocity.y = Math.max(0, this.velocity.y);
    } else if (this.onGround && h > 0.08) {
      this.onGround = false; this.airTime = 0; this.emit('liftoff', { ias: this.ias() });
    }
    if (!this.onGround) this.airTime += dt;
    // rolled off the paved runway at speed (overrun, veered off): the site decides what that costs
    const onRw = this.onGround && !!this.runwayUnder();
    if (this.onGround && this.wasOnRunway && !onRw && Math.hypot(this.velocity.x, this.velocity.z) > 8) this.emit('left-runway', { speed: Math.hypot(this.velocity.x, this.velocity.z) });
    this.wasOnRunway = onRw;
    // stopped (for "you need to stop on the runway")
    const gs = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.onGround && gs < 0.3 && !this.stoppedFired) {
      this.stoppedFired = true;
      this.emit('stopped', { onRunway: !!this.runwayUnder(), surface: gnd.surface });
    } else if (gs > 3) this.stoppedFired = false;
  }

  touchdown(vs, pitch) {
    const bank = Math.abs(this.bank);
    this.lastTouchdownVs = vs;
    if (vs > 5 || bank > 28 * DEG || pitch < -9 * DEG) return this.crash(vs > 5 ? 'hit the ground too hard' : bank > 28 * DEG ? 'caught a wingtip' : 'went in nose first');
    this.onGround = true; this.stalled = false;
    if (this.spec.retract && this.gearPos < 0.6 && !this.bellied) {
      this.bellied = true; this.engineRunning = false;
      this.emit('gear-up', { vs });
    }
    // settle the wings level, keep the nose attitude (clamped)
    const heading = this.heading;
    this.q.setFromEuler(new THREE.Euler(-clamp(pitch, 0, this.spec.tailStrike), heading, 0, 'YXZ'));
    this.emit('touchdown', { vs, hard: vs > 2.6, onRunway: !!this.runwayUnder(), airTime: this.airTime });
  }

  rotateBody(p, qn, r, dt) {
    const w = new THREE.Vector3(-qn, -r, p);   // local axes: nose-up = -X, yaw-right = -Y, roll-right = +Z
    const a = w.length() * dt;
    if (a < 1e-9) return;
    this.q.multiply(new THREE.Quaternion().setFromAxisAngle(w.normalize(), a)).normalize();
  }

  // Indicated airspeed: what the gauge says. A covered pitot reads zero.
  ias() { return this.holds.pitotCover ? 0 : this.airspeed(); }

  runwayUnder() { return this.runways.find((rw) => rw.contains(this.position.x, this.position.z)) || null; }

  // Everything a HUD needs, in SI units (use KT / FT to convert).
  state() {
    const gnd = this.groundAt(this.position.x, this.position.z);
    const V = this.airspeed();
    const rw = this.runways.length ? nearestApproach(this) : null;
    return {
      ias: this.ias(), tas: V, groundSpeed: Math.hypot(this.velocity.x, this.velocity.z),
      altitude: this.position.y, agl: Math.max(0, this.position.y - gnd.height - this.spec.gearHeight),
      vs: this.velocity.y, heading: this.heading, pitch: this.pitch, bank: this.bank, alpha: this.alpha,
      throttle: this.throttle, flaps: this.flaps, flapPos: this.flapPos, fuel: this.fuel, fuelFlowGph: this.fuelFlowGph(),
      fuelGauge: this.fuelGauge(), power: this.engineRunning ? this.powerMul : 0, oilWarning: !!this.preFired.oilPressure,
      preflight: { ...this.pre }, propBent: this.propBent,
      endurance: this.fuelFlowGph() > 0 ? this.fuel / this.fuelFlowGph() / this.fuelScale : Infinity, // hours of game time
      engineRunning: this.engineRunning, onGround: this.onGround, surface: gnd.surface,
      stallWarning: this.stallWarning, stalled: this.stalled, crashed: this.crashed,
      retract: !!this.spec.retract, gearDown: this.gearDown, gearPos: this.gearPos, bellied: this.bellied, hasFlaps: this.hasFlaps,
      rotateCue: this.onGround && this.ias() >= this.spec.vRotate,
      vRotate: this.spec.vRotate, vApproach: this.spec.vApproach,
      holds: { ...this.holds }, stuck: this.whyStuck(), assists: { ...this.assists },
      onRunway: !!this.runwayUnder(), approach: rw,
    };
  }

  sync() {
    const o = this.object;
    o.position.copy(this.position);
    o.quaternion.copy(this.q);
    const ud = o.userData;
    if (ud.prop) ud.prop.rotation.z = -this.propSpin;
    if (ud.elevator) ud.elevator.rotation.x = -this.input.pitch * 0.35;
    if (ud.aileronL) ud.aileronL.rotation.x = this.input.roll * 0.35;
    if (ud.aileronR) ud.aileronR.rotation.x = -this.input.roll * 0.35;
    if (ud.rudder) ud.rudder.rotation.y = -this.input.rudder * 0.4;
    if (ud.flapL) ud.flapL.rotation.x = this.flapPos * 0.22;
    if (ud.flapR) ud.flapR.rotation.x = this.flapPos * 0.22;
    if (ud.noseWheel) ud.noseWheel.rotation.y = this.onGround ? -this.input.rudder * 0.5 : 0;
  }
}

// ---------- runways + glideslope ----------

// heading: direction of the runway's "forward" (same convention as everything else).
export function makeRunway({ x = 0, z = 0, heading = 0, length = 900, width = 24, elevation = 0, name = 'RWY' } = {}) {
  const dir = new THREE.Vector2(Math.sin(heading), Math.cos(heading));
  return {
    x, z, heading, length, width, elevation, name, dir,
    // local coords: along (+ toward heading), across
    local(px, pz) { const dx = px - x, dz = pz - z; return { along: dx * dir.x + dz * dir.y, across: dx * dir.y - dz * dir.x }; },
    contains(px, pz) { const l = this.local(px, pz); return Math.abs(l.along) <= length / 2 && Math.abs(l.across) <= width / 2; },
  };
}

// Glideslope + localizer to whichever end of the runway the plane is heading for.
// gs/loc are in "dots" (-2.5..2.5): gs > 0 = above the path (go down), loc > 0 = aim point is to your right.
// Pass landingHeading to pin the direction; otherwise it picks the end whose approach you are on
// (beyond either end of the runway), or the one you are pointing at when you are alongside it.
export function approachInfo(plane, rw, { glide = 3 * DEG, aim = 150, landingHeading } = {}) {
  const p = plane.position, l = rw.local(p.x, p.z);
  const hdg = plane.heading;
  const sign = landingHeading !== undefined ? (Math.cos(landingHeading - rw.heading) >= 0 ? 1 : -1)
    : l.along < -rw.length / 2 ? 1 : l.along > rw.length / 2 ? -1 : (Math.cos(hdg - rw.heading) >= 0 ? 1 : -1);
  const along = l.along * sign, across = l.across * sign;
  const aimAlong = -rw.length / 2 + aim;           // aim point, measured in landing direction
  const dist = aimAlong - along;                   // m to the aim point (negative once past it)
  const pathH = rw.elevation + Math.max(0, dist) * Math.tan(glide);
  const height = p.y - plane.spec.gearHeight;
  const angle = Math.atan2(height - rw.elevation, Math.max(1, dist));
  const gsDots = clamp((angle - glide) / (0.25 * DEG) / 1.4, -2.5, 2.5);
  const locAngle = Math.atan2(across, Math.max(30, dist + rw.length));
  const locDots = clamp(-locAngle / (0.5 * DEG), -2.5, 2.5);
  const runwayHdg = rw.heading + (sign < 0 ? Math.PI : 0);
  const remaining = rw.length / 2 - along;         // runway left ahead of you
  return {
    runway: rw.name, landingHeading: runwayHdg, dist, distThreshold: -rw.length / 2 - along,
    pathHeight: pathH, gsDev: height - pathH, gs: gsDots, loc: locDots, across, remaining,
    established: dist > 0 && dist < 6000 && Math.abs(locDots) < 2.5 && Math.cos(hdg - runwayHdg) > 0.7,
  };
}

function nearestApproach(plane) {
  let best = null, bd = Infinity;
  for (const rw of plane.runways) { const d = Math.hypot(plane.position.x - rw.x, plane.position.z - rw.z); if (d < bd) { bd = d; best = rw; } }
  return best ? approachInfo(plane, best) : null;
}

function lerpArr(a, t) { const i = Math.min(a.length - 2, Math.floor(t)); return a[i] + (a[i + 1] - a[i]) * (t - i); }

// ---------- placeholder model ----------

function wrap(mesh) { const g = new THREE.Group(); g.add(mesh); return g; }

// Boxes-and-cylinders high-wing single. Origin at the CG, +Z forward, wheels gearHeight below.
export function makePlaceholderPlane({ color = 0xf2f0ea, stripe = 0xb8342a } = {}) {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.1 });
  const red = new THREE.MeshStandardMaterial({ color: stripe, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.7 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x5a7690, roughness: 0.1, metalness: 0.6 });
  const add = (geo, mat, x, y, z, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  // fuselage
  add(box(1.15, 1.3, 3.0), white, 0, 0.15, 0.7);              // cabin
  add(box(1.17, 0.5, 2.2), glass, 0, 0.55, 0.9);               // windows band
  add(box(1.0, 0.95, 1.2), white, 0, 0.05, 2.8);               // cowling
  add(box(1.18, 0.16, 5.2), red, 0, -0.1, 0.2);                // stripe
  const boom = add(box(0.7, 0.75, 3.8), white, 0, 0.3, -2.6); boom.scale.set(1, 1, 1);
  add(box(0.4, 0.45, 1.0), white, 0, 0.45, -4.7);              // tail cone
  // spinner + prop
  const spin = add(new THREE.ConeGeometry(0.3, 0.5, 12), white, 0, 0.05, 3.6); spin.rotation.x = Math.PI / 2;
  const prop = new THREE.Group(); prop.position.set(0, 0.05, 3.45); g.add(prop);
  add(box(0.14, 1.9, 0.05), dark, 0, 0, 0, prop);
  // wing (high), flaps, ailerons
  add(box(10.8, 0.14, 1.5), white, 0, 0.88, 0.75);
  const hinge = (x, w, mat) => { const p = new THREE.Group(); p.position.set(x, 0.88, -0.02); g.add(p); add(box(w, 0.08, 0.38), mat, 0, 0, -0.19, p); return p; };
  const flapL = hinge(1.8, 2.6, white), flapR = hinge(-1.8, 2.6, white);
  const aileronL = hinge(4.15, 2.0, red), aileronR = hinge(-4.15, 2.0, red);
  for (const s of [1, -1]) { const st = add(box(0.07, 1.45, 0.12), dark, s * 1.55, 0.05, 0.75); st.rotation.z = s * 0.78; }
  // tail
  add(box(3.4, 0.08, 0.8), white, 0, 0.5, -4.55);
  const elevator = new THREE.Group(); elevator.position.set(0, 0.5, -4.95); g.add(elevator); add(box(3.4, 0.06, 0.4), red, 0, 0, -0.2, elevator);
  const fin = add(box(0.1, 1.25, 1.0), white, 0, 1.2, -4.6); fin.rotation.x = -0.25;
  const rudder = new THREE.Group(); rudder.position.set(0, 1.2, -5.15); g.add(rudder); add(box(0.08, 1.2, 0.35), red, 0, 0, -0.17, rudder);
  // gear: wheel bottoms at y = -gearHeight
  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.18, 14); wheelGeo.rotateZ(Math.PI / 2);
  const gh = SINGLE_PROP.gearHeight;
  for (const s of [1, -1]) {
    add(wheelGeo, dark, s * 1.2, -gh + 0.28, -SINGLE_PROP.mainsBehind);
    const leg = add(box(0.08, 0.85, 0.12), dark, s * 0.85, -0.6, -SINGLE_PROP.mainsBehind); leg.rotation.z = -s * 0.75;
  }
  const noseWheel = new THREE.Group(); noseWheel.position.set(0, -0.45, 2.5); g.add(noseWheel);
  add(box(0.08, 0.5, 0.08), dark, 0, -0.15, 0, noseWheel);
  add(wheelGeo, dark, 0, -gh + 0.28 + 0.45, 0, noseWheel);
  Object.assign(g.userData, { prop, elevator, rudder, aileronL, aileronR, flapL, flapR, noseWheel });
  return g;
}
