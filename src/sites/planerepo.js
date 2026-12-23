// The plane repo (DESIGN §11 Phase C, Wave 3): a single-engine case end to end.
//   call → flight tracker → travel → Cedar Valley Airfield → prep / pre-flight → takeoff → flight →
//   delivery at Westfield → settlement.
// Not a place of its own: it rides on the airstrip in Cedar Valley (src/sites/airstrip.js, where the
// case plane parks) and the flight school field in Westfield (src/sites/flightschool.js, the lender's
// delivery ramp), and plugs into the shared systems through the site hooks (src/sites/index.js).
// Exposed as G.planeRepo.
//
//   Tracker   Every plane case gets a hidden routine (tracker.js generatePlane, seeded by the case):
//             the owner keeps the plane at another field and only brings it to Cedar Valley (QCVA) on
//             two weekdays, for a few hours or overnight. It's on the field only then. The Case tab opens
//             the SKYTRAIL terminal (trackerui.js); a committed prediction is a stakeout: at Cedar Valley
//             it costs the hours you sit there (and sitting there for nothing gets noticed); anywhere
//             else you charter out (charter, rental car, hotel on the case P&L) and, if you called it
//             right, the line guy tells you when it's next due in. Abroad you have no authority (no trip).
//   Heat      Spooked owners change plans (tracker.js disturbVisit): after knocks, blown pretexts, being
//             spotted, loitering at the field or an empty stakeout, the next visit moves to the middle of
//             the night, then gets cancelled. While you work on the plane, the owner is still due to
//             collect it at the end of the visit.
//   Which bay In a closed T-hangar you have to learn the bay: watch it taxi in, work the FBO desk, or
//             pull the lease records (Case tab).
//   Prep      On foot at the plane: look it over (the condition sheet), then deal with each problem
//             with kit, talk, brute force (time + noise) or a specialist; the mechanic's lien and the
//             paperwork are decisions (prep.js planeChoices). Noise and witnesses fill the shared meter;
//             full, and somebody calls the owner, who shows up with a deputy if you're still there.
//   Pre-flight  preflight.js walk-around; Enter climbs in. Skipped items bite in the flight model.
//   Flight    The shared 'plane' ride mode (planeride.js). Taxi, take off on runway 9 at Cedar Valley and
//             turn west. The cruise is a card (fuel, weather, an oil warning): the airplane is saved on the
//             job, the game reloads into Westfield, and you fly the approach to runway 27 there and stop.
//             Self-serve fuel at the Cedar Valley pump (G) if you're low.
//   Delivery  The lender's broker signs for it; a driver brings your truck over (charged to the case);
//             casework.startSettlement() runs the surprises and the P&L. A wreck loses the file;
//             an off-airport landing in one piece means the lender trucks it out at your expense.
import * as THREE from 'three';
import { Plane, makeRunway, approachInfo, specFor, SINGLE_PROP, FT, KT } from '../flight.js';
import { startPreflight } from '../preflight.js';
import { generatePlane, disturbVisit, visitHint, whereIs, scorePrediction, fieldById, dayLabel, fmtClock, fmtDuration } from '../tracker.js';
import { openTracker } from '../trackerui.js';
import * as Prep from '../prep.js';
import { CLIENTS, PLANE_TYPES, pronouns, sighting, forcePlaneType } from '../jobs.js';
import { saveState } from '../state.js';
import * as UI from '../ui.js';
import * as Biz from '../company.js';
import { G, keys, rng, mulberry32, fmt, fmtHour, absHours } from '../game.js';
import { putOnFoot } from '../player.js';
import { loadPlane } from '../planemodel.js';
import { tripBetween } from '../towns.js';
import { departByAir } from '../travel.js';
import { pullCase, startSettlement, passTime, callSpecialist } from '../casework.js';
import { CEDAR, caseSpot, homeSpot, airstrip } from './airstrip.js';
import { WESTFIELD } from './flightschool.js';
import { enterRide, exitRide, readInput, applyFlightFog, renderHud, kb, flying, CAM } from '../planeride.js';

const LOCAL = 'QCVA';                         // Cedar Valley on the tracker map
const LOITER_WARN = 2.5, LOITER_MAX = 4;      // game hours at the field with no plane and no committed window
const RECORDS_FEE = 600, RECORDS_HOURS = 3;   // county hangar lease records
const DEG = Math.PI / 180;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const money = (n) => `$${Math.round(n).toLocaleString()}`;
const TRUCK_SHUTTLE = 85 + tripBetween('cedar', 'westfield').gas;   // a driver and gas to get your truck to the delivery field
const RAMP_FINE = 1500;
const PROP_OVERHAUL = 3500;
const LOW_FUEL_GAL = 0.8;                     // taxi + a direct hop to Westfield burns about 1.1 (fuelScale 6)
// the same shortfall in any type: thirstier and slower planes are left a bit more
const lowFuelFor = (spec) => LOW_FUEL_GAL * (spec.burnFull / SINGLE_PROP.burnFull) * (SINGLE_PROP.vApproach / spec.vApproach);
const AVGAS = 6.3;                            // $/gal at the Cedar Valley self-serve pump
const LAND_HDG = WESTFIELD.RWY_HDG;            // land toward -X on Westfield's runway 27
const WEST_NUMBERS = { x: WESTFIELD.RWY.x + WESTFIELD.RWY.length / 2, z: WESTFIELD.RWY.z };

// ---------------- Runways / ground the repo plane knows ----------------
const CRUISE_MIN = 25;                         // game minutes from Cedar Valley to the Westfield approach
const CRUISE_GAL = 0.8;                        // what the cruise burns (the high-wing; other types scale)
const CRUISE_SHOWERS = 0.25;                   // chance of weather on the way
const APPROACH_DIST = 850;                     // m out from the aim point where you get the airplane back
// Only the town you're in is built: the airfield is in Cedar Valley, the school field in Westfield.
const inCedar = () => G.world.town === 'cedar';
const inWestfield = () => !!G.world.def.school;
const cedarRw = makeRunway({ x: CEDAR.RWY.x, z: CEDAR.RWY.z, heading: Math.PI / 2, length: CEDAR.RWY.length, width: CEDAR.RWY.width, name: 'RWY 9' });
const westRw = WESTFIELD.runway;
const inRect = (r, x, z) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
const atCedar = (x, z) => inCedar() && (cedarRw.contains(x, z) || CEDAR.paved.some((r) => inRect(r, x, z)));
const atWestfield = (x, z) => inWestfield() && (westRw.contains(x, z) || WESTFIELD.paved.some((r) => inRect(r, x, z)));
const groundAt = (x, z) => ({ height: 0, surface: atCedar(x, z) || atWestfield(x, z) ? 'runway' : 'grass' });

// ---------------- Module state ----------------
let trk = null, trkFor = null;                // the case plane's tracker data (hidden routine)
let held = null;      // { jobId, p3d, where, due, plane?, holder?, pf?, pfCols?, flight? } once you start working on it
let lastCheck = null;                         // absHours of the last look at the clock (presence, stakeout, loitering)

export const planerepo = {
  id: 'planerepo',
  name: 'Plane repo',
  modes: { plane: { cam: CAM } },   // Cedar Valley has no flight school to declare it

  init() {
    G.planeRepo = { isHome, holds, awayLine, inFlight, track: () => track(G.state.job) };
    addEventListener('keydown', onKey);
    if (G.debug) Object.assign(G.debug, {
      // Grant the pilot certificate (what the flight school's checkride does).
      pilot() { const s = G.state; s.licenses = { ...(s.licenses || {}), pilot: true, pilotDay: s.day, pilotNo: s.licenses?.pilotNo || 'PC-DEBUG' }; saveState(s); return s.licenses; },
      // Make the next incoming call a plane file and ring now (no case open).
      // Pass a type (trainer, taildragger, highWing, lowWing, bush, biplane) to choose the airplane.
      planeCall(type) { if (type) forcePlaneType(type); G.forceCallKind = 'plane'; G.state.nextCallAt = absHours(); return 'ringing soon'; },
      // Plane case internals: the hidden routine (answer key), the held plane, the field checks.
      plane: { get held() { return held; }, track: () => track(G.state.job), routine: () => routineText(), isHome: () => isHome(G.state.job),
        here() { const j = G.state.job; if (j?.kind !== 'plane') return null; forceHome(j); return caseSpot(); } },
    });
  },

  populate() {
    // The plane in hand survives a re-roll (graphics change); a fresh case (or a reload) starts at the spot.
    if (held && held.jobId !== G.state?.job?.id) dropHeld();
    lastCheck = null;
  },

  onClock() {
    const job = G.state.job;
    if (!isPlaneJob(job)) return;
    if (job.delivered && !held && !job.settling && !G.cardOpen) return startSettlement();   // reloaded between the handover and the settlement
    if (job.plane.cruise && !job.delivered) {                          // in the air between the two towns
      if (inWestfield() && !held && !G.overlayOpen) resumeApproach(job);
      return;
    }
    const now = absHours();
    if (lastCheck === null || now < lastCheck || now - lastCheck >= 0.1) {
      const since = lastCheck === null || now < lastCheck ? 0 : now - lastCheck;   // game hours gone by (waits jump)
      lastCheck = now;
      checkStakeout(job, since);
      checkLoiter(job, since);
      if (G.state.job !== job) return;
      checkWarned(job);
      checkPresence(job);
    }
    checkOwner(job);
    checkDue(job);
  },

  updateRide(dt) { if (held?.flight && flying(held.plane)) updateFlight(dt); },

  update(dt, t) {
    if (!held) return;
    if (held.pf) updatePreflight(dt);
    if (held.plane) {
      const p = held.plane, m = held.p3d;
      m.setControls?.({ aileron: p.input.roll, elevator: p.input.pitch, rudder: p.input.rudder, flaps: p.flapPos / 3 });
      m.spinProp?.(p.propSpin);
      m.setGear?.(p.gearPos);
      m.update?.(t);
    }
    if (held.flight && flying(held.plane)) { applyFlightFog(t); updateHud(); }
  },

  footPrompts,
  obstacles() {
    const p = held?.plane;
    if (!p || G.mode === 'plane') return [];
    return [{ x: p.position.x, z: p.position.z, r: 3 }];
  },
  waypoint,
  objective,
  caseHtml,
  phoneAction(act) { if (act === 'planeTracker') openTrackerPanel(); else if (act === 'planeRecords') pullRecords(); },
  onJobEnd() { dropHeld(); },
  dropCase() { dropHeld(); },
};

const isPlaneJob = (job) => job?.kind === 'plane' && (!job.plane?.homeField || job.plane.homeField === 'airstrip');
function holds(job) { return !!held && !!job && held.jobId === job.id; }
function inFlight() { return !!held?.flight && !held.flight.over; }

// ============================================================================================
// Tracker: the hidden routine, presence at Cedar Valley, predictions
// ============================================================================================
function track(job) {
  if (!isPlaneJob(job)) return null;
  if (trk && trkFor === job.id) return trk;
  const P = job.plane;
  if (P.day0 == null) { P.day0 = G.state.day; P.hour0 = G.state.hours; }
  const r = mulberry32((job.seed ^ 0x51c0ffee) >>> 0);
  const t = generatePlane(r, {
    visit: LOCAL, alternate: (job.tier || 1) >= 2, tail: job.vehicle.tail, nowHour: P.hour0,
    todayDate: new Date(2026, 11, 16 + P.day0), tracking: (job.tier || 1) >= 2 ? 'partial' : undefined, abroad: !!job.crossBorder,
  });
  // A plane held in the shop on a lien hasn't flown in days: its routine stops at its last landing here.
  if (P.parked === 'shop') {
    const back = t.legs.filter((l) => l.to === LOCAL && l.arr < P.hour0 - 40).pop();
    if (back) t.legs = t.legs.filter((l) => l.dep <= back.dep);
    t.legs.forEach((l, i) => { l.id = i; });
  }
  (P.moves || []).forEach((at, i) => disturbVisit(t, LOCAL, at, moveRng(job, i)));   // replay the owner's changes of plan
  P.hint = visitHint(t);                      // what a neighbor has noticed (jobs.js planeKnock)
  trk = t; trkFor = job.id;
  return t;
}
const moveRng = (job, i) => mulberry32((job.seed ^ (0x9e3779b1 * (i + 1))) >>> 0);
const caseHour = (job) => (G.state.day - job.plane.day0) * 24 + G.state.hours;   // tracker time now

function isHome(job) {
  const t = track(job);
  if (!t) return true;
  const w = whereIs(t, 0, caseHour(job));
  return w.state === 'ground' && w.field === LOCAL;
}

// The FBO's answer when it's out: when it left, and nothing about where.
function awayLine(job) {
  const t = track(job), now = caseHour(job);
  const last = t?.legs.filter((l) => l.from === LOCAL && l.dep <= now).pop();
  if (!last) return 'It\'s not on the field right now.';
  const d = Math.floor(last.dep / 24) + job.plane.day0, h = last.dep - Math.floor(last.dep / 24) * 24;
  const when = d === G.state.day ? `today around ${fmtHour(h)}` : d === G.state.day - 1 ? `yesterday around ${fmtHour(h)}` : `Day ${d}, around ${fmtHour(h)}`;
  return `It went out ${when}. Didn't file anything with us, couldn't tell you where.`;
}

// The plane comes and goes on its routine: re-park it when that changes (never while you have it).
// If you're at the field to see it land, you know where it parked.
function checkPresence(job) {
  if (holds(job)) return;
  const spot = homeSpot();
  if (!spot) return;
  const home = isHome(job);
  if (home === !spot.plane.away) return;
  airstrip.populate(job.seed);
  const F = G.focus;
  if (F && F.x > 280) {
    const at = homeSpot();
    if (home) {
      job.plane.spotKnown = true;
      if (at.bay) job.plane.hangar = at.bay;
      job.notes.push(`Watched ${job.vehicle.tail} land and park at ${at.label} (${fmt()}).`);
      sighting(job, G.state.day, G.state.hours, 'airstrip-fbo', `Landed, parked at ${at.label}`);
      UI.toast(`A ${job.vehicle.colorName.toLowerCase()} plane lands, taxis to ${at.label} and shuts down.`, 'money');
      saveState(G.state);
    } else UI.toast('Somebody fires up a plane over by the hangars. It taxis out and takes off.');
  }
  if (!home && job.confirmed) job.notes.push(`${job.vehicle.tail} left Cedar Valley (${fmt()}).`);
}

// Every time the owner hears something (job.spooked goes up), they change plans.
function checkWarned(job) {
  const P = job.plane;
  if ((job.spooked || 0) <= (P.heard || 0)) return;
  P.heard = job.spooked;
  if (holds(job) || P.parked === 'shop') return;
  const t = track(job), at = caseHour(job), i = (P.moves ||= []).length;
  const did = disturbVisit(t, LOCAL, at, moveRng(job, i));
  if (!did) return;
  P.moves.push(at);
  const d = job.debtor, { he, He } = pronouns(d);
  if (did !== 'leaving') { P.relocated = (P.relocated || 0) + 1; P.spotKnown = false; P.hangar = null; airstrip.populate(job.seed); }   // another spot, too
  const text = {
    leaving: `Somebody tipped ${d.first} off. ${He} is on the way out to fly it away: you have a few minutes, if that.`,
    moved: `${d.first} has heard somebody is asking. Forget the usual hours: word is ${he} will only bring it in late at night now, and be gone before light. ${He} won't park it in the same spot either.`,
    cancelled: `${d.first} has called the next visit off. You'll have to wait for the one after, if the file lasts that long.`,
  }[did];
  job.notes.push(`${text} (${fmt()})`);
  UI.queueDialog('Word travels', text);
  saveState(G.state);
}

// Hanging around the field with no plane to see and no window committed gets noticed.
function checkLoiter(job, since) {
  const P = job.plane, F = G.focus, so = P.stakeout;
  if (!since || holds(job) || P.parked === 'shop' || !F || F.x <= 280 || isHome(job)) return;
  if (so && !so.checked && absHours() >= so.start - 0.5 && absHours() - since <= so.end) return;   // you have a reason to be there
  const before = P.loiter || 0;
  P.loiter = before + Math.min(since, 24);
  if (P.loiter >= LOITER_MAX) {
    P.loiter = 0;
    job.spooked = (job.spooked || 0) + 1;
    job.notes.push(`Hung around Cedar Valley long enough to be noticed (${fmt()}).`);
    UI.queueDialog('Line guy', '"You\'ve been parked out here half the day. Waiting on somebody?" That is going to get back to the owner.');
  } else if (before < LOITER_WARN && P.loiter >= LOITER_WARN) {
    UI.toast('The line guy keeps glancing at your truck. Commit a window on the tracker instead of camping here.', 'bad');
  }
}

// The county's hangar lease records: slow and not cheap, but certain.
function pullRecords() {
  const job = G.state.job, s = G.state;
  if (!isPlaneJob(job) || job.plane.spotKnown) return;
  if (s.money < RECORDS_FEE) { UI.toast(`The records search is ${money(RECORDS_FEE)}.`, 'bad'); return; }
  s.money -= RECORDS_FEE;
  Prep.addCost(job, 'Hangar lease records', RECORDS_FEE);
  passTime(RECORDS_HOURS);
  if (s.job !== job) return;                   // the file ran out while you waited
  const at = homeSpot();
  if (!at) return;
  job.plane.spotKnown = true;
  if (at.bay) job.plane.hangar = at.bay;
  const text = at.kind === 'bay' ? `Cedar Valley leases ${at.label} to a company that traces back to ${job.debtor.name}.`
    : at.kind === 'tie' ? `No hangar lease in ${job.debtor.first}'s name, but there's a ramp agreement: ${at.label}.`
      : `No hangar lease. There is an open work order at Cedar Valley Aero, Hangar 1.`;
  job.notes.push(`Lease records: ${text} (${fmt()})`);
  UI.queueDialog('County records', text);
  saveState(s);
}

// For testing: make the routine put it on the field now (G.debug.plane.here()).
function forceHome(job) {
  const t = track(job), now = caseHour(job);
  t.legs = t.legs.filter((l) => l.arr < now || l.dep > now + 12);
  const w = whereIs(t, 0, now);
  if (w.state !== 'ground' || w.field !== LOCAL) {
    const at = Math.max(0, ...t.legs.filter((l) => l.arr < now).map((l) => l.arr)) + 0.1;
    t.legs.push({ id: t.legs.length, from: w.field || LOCAL, to: LOCAL, dep: at - 1, arr: at, pattern: 'oneoff', blocked: true });
    t.legs.sort((a, b) => a.dep - b.dep).forEach((l, i) => { l.id = i; });
  }
  airstrip.populate(job.seed);
}

function routineText() {
  const t = track(G.state.job);
  if (!t) return null;
  return { home: isHome(G.state.job), now: caseHour(G.state.job), legs: t.legs.filter((l) => l.arr > caseHour(G.state.job) - 24).slice(0, 8).map((l) => `${l.from}→${l.to} ${l.dep.toFixed(1)}–${l.arr.toFixed(1)}`) };
}

// The tracker, seen from today: shift the hidden legs so day 0 is the current game day.
function trackerView(job) {
  const t = track(job), cd = G.state.day - job.plane.day0, off = cd * 24;
  return {
    ...t,
    legs: t.legs.map((l) => ({ ...l, dep: l.dep - off, arr: l.arr - off })),
    nowHour: G.state.hours, todayDow: (t.todayDow + cd) % 7,
    todayDate: new Date(t.todayDate.getFullYear(), t.todayDate.getMonth(), t.todayDate.getDate() + cd),
    horizonDays: Math.max(1, Math.min(t.horizonDays, (job.deadline || G.state.day) - G.state.day + 1)),
  };
}

function openTrackerPanel() {
  const job = G.state.job;
  if (!isPlaneJob(job)) return;
  UI.closePhone();
  G.overlayOpen = true;
  const view = trackerView(job);
  openTracker(view, { onCommit: (pred) => commit(job, view, pred), onClose: () => { G.overlayOpen = false; } });
}

function commit(job, view, pred) {
  const f = fieldById(pred.field), s = G.state, P = job.plane;
  const cd = G.state.day - P.day0;
  const casePred = { field: pred.field, day: pred.day + cd, from: pred.from, to: pred.to };
  const when = `${dayLabel(view, pred.day)} ${fmtClock(pred.from)}–${fmtClock(pred.to)}`;
  if (f.abroad) {
    const r = scorePrediction(track(job), casePred);
    UI.queueDialog('Flight tracker', `${r.note} (Nothing committed.)`);
    return;
  }
  const fare = (job.trip?.airfare || 0) + (job.trip?.rentalPerDay || 0) + (job.trip?.hotelPerNight || 0);
  if (f.id !== LOCAL && s.money < fare) {
    UI.queueDialog('Flight tracker', `Chartering out to ${f.name} runs about ${money(fare)}, and you don't have it. (Nothing committed.)`);
    return;
  }
  const old = P.stakeout;
  if (old && !old.checked && old.attended && absHours() > old.start) settleStakeout(job);   // no swapping windows to dodge an empty one
  const absStart = (s.day + pred.day - 1) * 24 + pred.from, absEnd = (s.day + pred.day - 1) * 24 + pred.to;
  P.prediction = { ...casePred, label: `${f.name}, ${when}`, local: f.id === LOCAL };
  job.notes.push(`Committed a prediction: ${f.id} ${f.name}, ${when} (${fmt()}).`);
  if (f.id === LOCAL) {
    P.stakeout = { start: absStart, end: absEnd, pred: casePred, label: P.prediction.label, checked: false, attended: false };
    G.waypointId = 'airstrip-fbo';
    UI.queueDialog('Stakeout', `Cedar Valley Airfield, ${when}. That's local: drive out on 4th Ave (Airport Rd) and be there for the window. Don't camp out there beforehand, and know that if you sit out the whole window for nothing, somebody will notice your truck. (Hold T to wait.)`);
    saveState(s);
    return;
  }
  // Somewhere else: charter out, sit on the ramp for the window, fly home.
  const r = scorePrediction(track(job), casePred);
  let spent = 0;
  spent += Prep.chargeTravel(job, 'airfare');
  spent += Prep.chargeTravel(job, 'rental', 1);
  spent += Prep.chargeTravel(job, 'hotel', 1);
  s.money -= spent;
  const hours = Math.max(0, absEnd - absHours()) + 3;   // there, the window, the flight back
  passTime(hours);
  lastCheck = null;                             // time away isn't time spent loitering
  if (G.state.job !== job) return;              // the file was pulled while you were away
  let text = `You charter out to ${f.name} (${money(spent)} for the flight, a rental and a motel, on the case) and sit on the ramp ${when}. ${r.note}`;
  if (r.caught) {
    const next = track(job).legs.find((l) => l.to === LOCAL && l.dep >= casePred.day * 24 + casePred.to - 0.5);
    text += ` There it is: ${job.vehicle.tail}, with ${job.debtor.first} and friends in the pilot lounge. No way to take it from here quietly.`;
    if (next) {
      const d = Math.floor(next.arr / 24) + P.day0, h = next.arr - Math.floor(next.arr / 24) * 24;
      text += ` But the line guy says it's filed to Cedar Valley next: wheels down about ${fmtHour(h)} on Day ${d}.`;
      job.notes.push(`At ${f.name}: ${job.vehicle.tail} is filed to Cedar Valley, landing about ${fmtHour(h)} Day ${d}.`);
      G.waypointId = 'airstrip-fbo';
    }
  } else job.notes.push(`Stakeout at ${f.name} (${when}): ${r.note}`);
  UI.queueDialog(r.caught ? 'Called it' : 'Wrong field', text);
  saveState(s);
}

function checkStakeout(job, since = 0) {
  const so = job.plane.stakeout;
  if (!so || so.checked) return;
  const now = absHours();
  if (G.focus && G.focus.x > 280 && now >= so.start && now - since <= so.end) so.attended = true;
  if (now >= so.end) settleStakeout(job);
}
// The window is over (or you gave up on it). Sitting one out for nothing tips the owner off.
function settleStakeout(job) {
  const so = job.plane.stakeout;
  so.checked = true;
  const r = scorePrediction(track(job), so.pred || job.plane.prediction);
  if (r.caught) job.notes.push(`Stakeout at Cedar Valley paid off: ${r.note}`);
  else {
    job.notes.push(`Stakeout at Cedar Valley, ${so.label || job.plane.prediction.label}: ${r.note}`);
    if (so.attended) {
      job.spooked = (job.spooked || 0) + 1;
      UI.queueDialog('Stakeout', `Your window's up. ${r.note} And somebody noticed your truck sitting there all that time.`);
    }
  }
  saveState(G.state);
}

// ============================================================================================
// On foot at the plane: look it over, prep, pre-flight
// ============================================================================================
const SHOP_HOURS = [7, 17];
const shopOpen = () => G.state.hours >= SHOP_HOURS[0] && G.state.hours < SHOP_HOURS[1];

function footPrompts() {
  const W = G.walker, job = G.state.job;
  if (!W || !isPlaneJob(job) || !inCedar() || W.x < 300) return [];
  if (held) {
    if (held.pf && !held.plane) return [{ d: -10, hold: true, kind: 'preflight', text: 'Pre-flight: hold E at each marker · Enter to climb in and go', getProgress: () => held.pf.progress }];
    const p = held.plane ? held.plane.position : held.p3d.root.position;
    let d = Math.hypot(W.x - p.x, W.z - p.z);
    if (!isOut() && held.spot.door) d = Math.min(d, Math.hypot(W.x - held.spot.door.x, W.z - held.spot.door.z));
    if (d > 7) return [];
    return [{ d: d - 2, text: `[E] Work on ${job.vehicle.tail}`, action: openPrep }];
  }
  const s = caseSpot();
  if (!s || !job.confirmed || !s.plane.mesh || (s.kind === 'bay' && !job.plane.spotKnown)) return [];
  if (s.kind === 'tie') {
    const d = Math.hypot(W.x - s.x, W.z - s.z);
    return d < 5.5 ? [{ d: d - 1, text: `[E] Look over ${job.vehicle.tail}`, action: () => claim(s) }] : [];
  }
  if (s.kind === 'bay') {
    const d = Math.hypot(W.x - s.door.x, W.z - s.door.z);
    return d < 4 ? [{ d: d - 1, text: `[E] ${job.vehicle.tail}, nose-in behind the ${s.label} doors — work on it`, action: () => claim(s) }] : [];
  }
  // Hangar 1: through the open doors in shop hours, the office door otherwise.
  const d = Math.min(Math.hypot(W.x - s.x, W.z - s.z), Math.hypot(W.x - s.door.x, W.z - s.door.z));
  if (d > 6) return [];
  if (!shopOpen()) return [{ d: d - 1, text: `[E] Hangar 1 is locked — ${job.vehicle.tail} is inside`, action: () => UI.showDialog('Hangar 1', `Locked up for the night. ${job.vehicle.tail} is inside, nose-in. The shop opens at 7 AM.`) }];
  return [{ d: d - 1, text: `[E] ${job.vehicle.tail} in the shop — talk to the mechanic`, action: () => claim(s) }];
}

// Start working on it: the plane mesh is ours now (out of the airstrip's parked set).
function claim(s) {
  const job = G.state.job, p3d = s.plane.mesh;
  G.scene.add(p3d.root);              // the parked-planes group has no transform: local = world
  held = { jobId: job.id, p3d, where: s.kind, spot: s, due: departureAt(job) };
  if (s.kind === 'bay' && job.fixed?.hangared) moveOut();
  if (s.kind === 'shop' && lienSettled(job)) moveOut();
  if (!job.inspected) inspect(); else openPrep();
}

function lienSettled(job) { return !job.twists?.lien || job.twistDone?.lien != null; }

// When this visit ends (absHours), or null if it isn't going anywhere (a lien).
function departureAt(job) {
  const now = caseHour(job), out = track(job).legs.find((l) => l.from === LOCAL && l.dep > now);
  return out ? absHours() + (out.dep - now) : null;
}
const dueText = () => {
  const day = Math.floor(held.due / 24) + 1;
  return `${fmtHour(held.due % 24)}${day === G.state.day ? '' : ` on Day ${day}`}`;
};

// The visit is over and it's still here: the owner comes and flies it away. The file stays open.
function checkDue(job, away = false) {
  if (!held || held.due == null || absHours() < held.due || held.flight?.airborne || held.flight?.over) return false;
  const here = !away && G.focus && G.focus.x > 280, d = job.debtor, { He, him } = pronouns(d);
  const riding = held.plane && flying(held.plane) ? held.plane.position.clone() : null;
  dropHeld();
  if (riding) putOnFoot(riding.x + 2.5, riding.z, 0);
  job.plane.towed = false;
  job.plane.ownerEta = null;
  job.fixed.hangared = false;                  // back behind the doors next time
  if (here) job.spooked = (job.spooked || 0) + 1;   // they saw you: next visit will be different
  const text = here
    ? `${d.first} walks up with a flight bag over one shoulder. You drift off toward the FBO like you were never there. ${He} does a quick walk-around, climbs in and takes off. You'll have to catch ${him} on another visit.`
    : `While you were gone, ${d.first} came out and flew ${job.vehicle.tail} away. Catch ${him} on another visit.`;
  job.notes.push(`${d.first} flew ${job.vehicle.tail} out before you could (${fmt()}).`);
  airstrip.populate(job.seed);
  UI.queueDialog('Too slow', text);
  saveState(G.state);
  return true;
}

// Out of the hangar onto the ramp, nose toward the apron.
function moveOut() {
  if (!held || held.out) return;
  const s = held.spot, r = held.p3d.root;
  held.out = true;
  // Well clear of the doors, so the chase camera behind the tail isn't inside the hangar.
  if (s.kind === 'bay') { r.position.set(s.door.x, 0, s.door.z - 22); r.rotation.set(0, Math.PI, 0); }
  else if (s.kind === 'shop') { r.position.set(CEDAR.SHOP_AT.x - 36, 0, CEDAR.SHOP_AT.z); r.rotation.set(0, -Math.PI / 2, 0); }
}

const isOut = () => held.where === 'tie' || held.out;

// The condition sheet, the first time you get a close look (casework.inspectAsset is car/boat only).
function inspect() {
  const job = G.state.job, s = G.state;
  job.inspected = true;
  const probs = Prep.openProblems(job);
  const lines = probs.map((k) => {
    const p = Prep.PROBLEMS[k];
    const tool = p.kit.find((id) => Prep.carrying(s, id));
    const fix = tool ? `✔ ${Prep.kitInfo(tool).name} in the truck.`
      : p.legal ? '✖ Paperwork. Decide how it leaves: ferry permit, truck it, or fly it anyway.'
        : p.fuelStop ? '✖ Get fuel before you go: the FBO truck, or taxi to the self-serve pump.'
          : p.talk ? `✖ No key ring. You could ${p.talk.verb}, or call a specialist.`
            : p.blocks ? `✖ Nothing in the truck for this. Call a specialist from here.`
              : `✖ No ${p.kit.map((id) => Prep.kitInfo(id).name.toLowerCase()).join(' or ')}. You'd have to ${p.bruteVerb} (slower, louder).`;
    return `<li><b>${p.label}.</b> ${p.see}<br><span class="${tool ? 'pos' : 'neg'}">${fix}</span></li>`;
  });
  if (job.twists?.lien && held.where === 'shop') lines.unshift(`<li><b>Mechanic's lien.</b> ${job.twists.lien.shop} has the plane and won't release it until the bill is settled.</li>`);
  job.notes.push(`Looked over ${job.vehicle.tail} (${fmt()}): ${probs.map((k) => Prep.PROBLEMS[k].label.toLowerCase()).join(', ') || 'no problems'}.`);
  saveState(s);
  UI.showCard({
    title: 'Will it even fly?',
    html: `<div class="meta">${job.vehicle.desc}, ${job.vehicle.tail}. You take a slow walk around it.</div>
      ${lines.length ? `<ul class="probs">${lines.join('')}</ul>` : '<p>Nothing in your way. Keys in it, tires up, tanks look fine.</p>'}
      <div class="meta">Then the pre-flight walk-around: anything you skip comes back on the runway.</div>`,
    options: [{ label: 'Get to work', act: openPrep }, { label: 'Not yet' }],
  });
}

// What's left before you can climb in, and what you can do about each.
function blockers(job) {
  const out = [];
  if (held.where === 'shop' && !lienSettled(job)) out.push('lien');
  for (const k of Prep.openProblems(job)) {
    const p = Prep.PROBLEMS[k];
    if (p.legal) { if (job.twistDone?.paperwork == null) out.push(k); continue; }
    if (k === 'planeFuel') continue;                 // you can go low; the gauge and the pump are your problem
    if (k === 'propChain' && Prep.carrying(G.state, 'boltCutters')) continue;       // cut it on the walk-around
    out.push(k);
  }
  return out;
}

function openPrep() {
  const job = G.state.job, s = G.state;
  if (!holds(job)) return;
  if ((held.where === 'bay' && job.fixed.hangared) || (held.where === 'shop' && lienSettled(job))) moveOut();   // however it got fixed (phone too)
  const opts = [];
  if (held.where === 'shop' && !lienSettled(job)) opts.push({ label: `Mechanic's lien: ${job.twists.lien.shop} wants ${money(job.twists.lien.amt)}`, act: lienCard });
  if (Prep.openProblems(job).some((k) => Prep.PROBLEMS[k].legal) && job.twistDone?.paperwork == null) opts.push({ label: 'Paperwork: not legal to fly — decide how it leaves', act: paperworkCard });
  const problems = Prep.openProblems(job).filter((k) => !Prep.PROBLEMS[k].legal);
  for (const k of problems) {
    const p = Prep.PROBLEMS[k];
    if (k === 'hangared' && held.where !== 'bay') continue;
    const tool = p.kit.find((id) => Prep.carrying(s, id));
    if (tool) opts.push({ label: `${p.label}: ${p.kitVerb} (${Prep.kitInfo(tool).name}, ~${Math.round(p.kitTime * 8)} min)`, act: () => fixWith(k, 'kit', tool) });
    else if (p.talk) opts.push({ label: `${p.label}: ${p.talk.verb} (${Math.round(p.talk.chance * 100)}% chance)`, act: () => fixWith(k, 'talk') });
    else if (!p.blocks && !p.legal && !p.fuelStop && p.bruteVerb && p.bruteTime) opts.push({ label: `${p.label}: ${p.bruteVerb} (~${Math.round(p.bruteTime * 10)} min, loud)`, act: () => fixWith(k, 'brute') });
    if (p.pro) opts.push({ label: `${p.label}: call the ${p.pro.who} (${money(p.pro.cost)}, ${p.pro.hours < 1 ? `${Math.round(p.pro.hours * 60)} min` : `${p.pro.hours} h`})`, act: () => fixWith(k, 'pro') });
  }
  const block = blockers(job);
  if (job.plane.extract === 'truck') opts.unshift({ label: 'Load it on the trucking crew\'s flatbed (deliver by road)', act: () => truckIt() });
  else if (held.plane) opts.unshift({ label: `Climb back into ${job.vehicle.tail}`, act: reboard });
  else if (!block.length && isOut()) opts.unshift({ label: 'Start the pre-flight walk-around', act: beginPreflight });
  const shown = [...opts.slice(0, 8), { label: 'Leave it for now' }];
  const left = block.map((k) => (k === 'lien' ? "the mechanic's lien" : Prep.PROBLEMS[k].label.toLowerCase()));
  UI.showCard({
    title: `${job.vehicle.tail}: prep`,
    html: `<div class="meta">${left.length ? `Before it can go: ${left.join(', ')}.` : isOut() ? 'Nothing stopping you. Walk around it before you climb in.' : 'It has to come out of the hangar first.'}</div>
      ${exposureLine()}`,
    options: shown,
  });
}

function exposureLine() {
  const e = exposure();
  const w = e > 1.4 ? 'People are around: anything loud gets noticed.' : e > 0.7 ? 'A few people around the field.' : 'Quiet out here.';
  const due = held?.due != null ? ` ${G.state.job.debtor.first} collects it at about <b>${dueText()}</b>.` : '';
  return `<div class="meta">${w}${due}${G.state.job.plane.ownerEta ? ' <span class="neg">Somebody called the owner.</span>' : ''}</div>`;
}

function fixWith(k, how, tool) {
  const job = G.state.job, s = G.state, p = Prep.PROBLEMS[k];
  if (how === 'pro') {
    if (s.money < p.pro.cost) { UI.toast(`You don't have ${money(p.pro.cost)} for the ${p.pro.who}.`, 'bad'); return; }
    callSpecialist(k);
    if (!holds(job) || checkDue(job)) return;   // anything that passes time can run out the deadline or the visit
    if (p.pro.exposes) noise(25, `${p.pro.who}: now the FBO has seen you at the plane.`);
  } else if (how === 'kit') {
    job.fixed[k] = true;
    if (tool === 'towBar') job.plane.towed = true;
    passTime(p.kitTime * 8 / 60);
    if (!holds(job) || checkDue(job)) return;
    job.notes.push(`${p.label}: ${p.kitVerb} with the ${Prep.kitInfo(tool).name.toLowerCase()} (${fmt()}).`);
    UI.toast(`${p.label}: done.`, 'money');
    noise(10 * p.kitNoise);
  } else if (how === 'brute') {
    job.fixed[k] = true;
    passTime(p.bruteTime * 10 / 60);
    if (!holds(job) || checkDue(job)) return;
    job.notes.push(`${p.label}: had to ${p.bruteVerb} (${fmt()}).`);
    UI.toast(`${p.label}: done, the hard way.`);
    noise(30 * p.bruteNoise, 'That was loud.');
  } else if (how === 'talk') {
    if (s.hours < 7 || s.hours >= 19) { UI.showDialog('FBO door', 'Locked until 7 AM. Nobody to talk to.'); return; }
    passTime(0.25);
    if (!holds(job) || checkDue(job)) return;
    if (rng() < p.talk.chance) {
      job.fixed[k] = true;
      job.notes.push(`Talked the FBO desk out of the keys as the owner's mechanic (${fmt()}).`);
      UI.showDialog('FBO desk', `"${job.debtor.first} sent you? Sure, here." A tagged key ring slides across the counter.`);
    } else {
      job.spooked = (job.spooked || 0) + 1;
      UI.showDialog('FBO desk', `"Hang on, let me just call ${job.debtor.first} and check." ${p.talk.fail}`);
      ownerCalled(job, 'The FBO desk called the owner about the keys.');
    }
  }
  if (k === 'hangared' && job.fixed[k]) { moveOut(); UI.toast(`${job.vehicle.tail} is out on the ramp.`); }
  saveState(s);
  if (!G.dialogOpen) openPrep();
}

function lienCard() {
  const job = G.state.job;
  if (!shopOpen()) { UI.showDialog('Hangar 1', 'The shop is closed. The lien waits for the mechanic: 7 AM.'); return; }
  const tw = Prep.twistChoices(job, { trust: Biz.trustOf(G.state, job.client) }).find((t) => t.id === 'lien');
  if (!tw) return;
  UI.showCard({ title: tw.title, html: `<div>${tw.text}</div>`, options: [...tw.options.map((o, i) => ({ label: o.label, act: () => {
    applyOption(job, tw, o, i);
    if (!holds(job)) return;
    if (lienSettled(job)) { moveOut(); UI.toast(`The shop rolls ${job.vehicle.tail} out onto the ramp.`); }
    openPrep();
  } })), { label: 'Not yet' }] });
}

function paperworkCard() {
  const job = G.state.job;
  const tw = Prep.twistChoices(job).find((t) => t.id === 'paperwork');
  if (!tw) return;
  const warn = held?.due != null ? `<div class="meta">${job.debtor.first} collects the plane at about ${dueText()}. A ferry permit takes a day, so it would be the next visit.</div>` : '';
  UI.showCard({ title: tw.title, html: `<div>${tw.text}</div>${warn}`, options: [...tw.options.map((o, i) => ({ label: o.label, act: () => {
    if (o.extract !== 'truck') { applyOption(job, tw, o, i); openPrep(); return; }
    job.delivered = true;                     // the crew takes it now: neither the deadline nor the owner can
    held.due = null;
    applyOption(job, tw, o, i);
    truckIt();
  } })), { label: 'Not yet' }] });
}

// Apply a plane decision (prep.js resolveOption) to the career: money, time, trust, notes.
function applyOption(job, tw, o, i) {
  const s = G.state;
  const r = Prep.resolveOption(job, o, rng);
  job.twistDone ||= {};
  job.twistDone[tw.id] = i;
  s.money += r.money;
  if (r.trust) Biz.changeTrust(s, job.client, r.trust);
  if (r.rep) s.rep += r.rep;
  if (r.risk) job.plane.risk = r.risk;
  job.notes.push(r.note);
  UI.toast(r.note, r.money < 0 ? 'money' : '');
  const hours = r.hours + r.days * 24;
  if (hours) { passTime(hours); if (holds(job)) checkDue(job, hours >= 12); }   // a day's wait isn't spent on the field
  saveState(s);
}

// ---- Noise, witnesses, the owner ----
function exposure() {
  const at = held?.plane?.position || held?.p3d.root.position || G.focus;
  let e = 0.35;
  for (const p of G.people) {
    if (!p.place || !String(p.place.id).startsWith('airstrip')) continue;
    const d = Math.hypot(p.x - at.x, p.z - at.z);
    if (d < 60) e += 1 - d / 60;
  }
  return e;
}
function noise(amount, why) {
  const job = G.state.job;
  G.hook.alert = Math.min(100, G.hook.alert + amount * exposure());
  if (why) UI.toast(why, 'bad');
  if (G.hook.alert >= 90 && !job.plane.ownerEta) ownerCalled(job, 'Somebody on the field noticed you working on the plane and called the owner.');
}
function ownerCalled(job, why) {
  if (job.plane.ownerEta) return;
  job.plane.ownerEta = absHours() + 0.6;
  job.spooked = (job.spooked || 0) + 1;
  job.notes.push(`${why} (${fmt()})`);
  UI.queueDialog('Trouble', `${why} ${job.debtor.first} lives twenty minutes from the field. Get it in the air, or get out of here.`);
}
function checkOwner(job) {
  const P = job.plane;
  if (!P.ownerEta || absHours() < P.ownerEta) return;
  P.ownerEta = null;
  if (held?.flight?.airborne) return;                 // gone: they watch it climb out
  const here = G.focus && G.focus.x > 280;
  if (here || held) {
    UI.queueDialog(job.debtor.name, `A pickup skids onto the ramp. ${job.debtor.first} gets out with a sheriff's deputy, waving the registration. The deputy tells you to step away from the airplane. The lender pulls the file.`);
    if (held?.plane && flying(held.plane)) exitRide();
    pullCase();
  } else {
    job.cond.propChain = true; job.fixed.propChain = false;
    job.notes.push(`${job.debtor.first} came out to the field and chained the prop (${fmt()}).`);
    UI.toast(`Word is ${job.debtor.first} came out to the field and padlocked a chain through the prop.`, 'bad');
  }
  saveState(G.state);
}

// ---- Pre-flight ----
function beginPreflight() {
  const job = G.state.job;
  if (G.mode !== 'foot') return;
  held.pf = startPreflight(job, held.p3d, { overlay: document.body });
  held.pfNoise = 0;
  held.pfCols = held.pf.colliders();
  G.world.colliders.push(...held.pfCols);
  UI.toast('Pre-flight: walk around it. Hold E at each marker. Enter when you\'re ready to climb in.');
}

function updatePreflight(dt) {
  const pf = held.pf, W = G.walker, at = held.p3d.root.position;
  const near = !!W && G.mode === 'foot' && Math.hypot(W.x - at.x, W.z - at.z) < 40;
  for (const el of document.querySelectorAll('.pf-panel, .pf-prompt, .pf-toast')) el.style.visibility = near ? '' : 'hidden';   // walked (or drove) off
  if (!near) return;
  pf.update(dt, { x: W.x, z: W.z, interact: !!keys.KeyE && !G.dialogOpen });
  if (pf.noise > held.pfNoise) { noise((pf.noise - held.pfNoise) * 60, pf.noise - held.pfNoise > 0.3 ? 'The bolt cutters ring across the ramp.' : null); held.pfNoise = pf.noise; }
}

function onKey(e) {
  if (e.code !== 'Enter' || e.repeat || !held?.pf || held.plane || G.mode !== 'foot') return;
  if (G.phoneOpen || G.mapOpen || G.cardOpen || G.callOpen || G.dialogOpen || G.overlayOpen) return;
  board();
}

// ============================================================================================
// Board, taxi, fly, deliver
// ============================================================================================
function board() {
  const job = G.state.job, s = G.state;
  const r = held.pf.depart();
  for (const c of held.pfCols) G.colliderRemove(c);
  const root = held.p3d.root;
  const x = root.position.x, z = root.position.z, heading = root.rotation.y;
  const holder = new THREE.Group();
  holder.add(root);
  held.p3d.setSit?.(false);                  // from here flight.js pitches it, taildragger attitude included
  const plane = new Plane({ spec: specFor(job.vehicle.model), mesh: holder, groundAt, runways: [cedarRw], x, z, heading, engine: false, fuelScale: 6 });
  root.position.set(0, -plane.spec.gearHeight, 0); root.rotation.set(0, 0, 0);
  plane.object.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  G.scene.add(plane.object);
  // What the case sheet says about it physically, whatever the checklist found.
  if (job.cond.planeFlat && !job.fixed.planeFlat) plane.holds.flatTire = 'left';
  held.lowFuel = !!job.cond.planeFuel && !job.fixed.planeFuel;
  if (held.lowFuel) plane.fuel = lowFuelFor(plane.spec);
  if (job.cond.planeBattery && !job.fixed.planeBattery) plane.holds.deadBattery = true;
  plane.applyPreflight(r.effects, r.detail);
  held.plane = plane; held.holder = holder; held.result = r;
  held.flight = { step: 'start', t: 0, airstrip: true, airborne: false, over: false, warned: {} };
  job.plane.preflight = { done: r.done.length, skipped: r.skipped };
  job.notes.push(`Pre-flight on ${job.vehicle.tail}: ${r.done.length} done${r.skipped.length ? `, skipped ${r.skipped.join(', ')}` : ', nothing skipped'} (${fmt()}).`);
  saveState(s);
  climbIn();
}

function climbIn() {
  const job = G.state.job, plane = held.plane, night = G.state.hours < 6.5 || G.state.hours >= 19;
  // Anything fixed since you last sat in it (kit, specialist, phone, the pump).
  if (job.fixed.planeBattery) plane.holds.deadBattery = false;
  if (job.fixed.planeFlat) plane.holds.flatTire = null;
  if (job.fixed.planeFuel && held.lowFuel) { plane.fuel = plane.spec.fuelMax; held.lowFuel = false; }
  enterRide(plane, { onBackspace: askAbort, onKey: flightKey });
  held.p3d.setLights?.(night);
  const st = plane.startEngine();
  if (!st.ok) {
    held.flight.step = 'start';
    if (plane.propBent) return propDamage(st.reason);
    if (plane.crashed) return;                 // tow bar: the crash event takes it from here
    UI.showDialog(G.state.job.vehicle.tail, `${st.reason} Backspace to climb out.`);
    return;
  }
  UI.toast('Engine running. Taxi down to the runway: a little power (R), steer with A/D, brake with Space.');
  if (held.lowFuel) UI.toast('The tanks are nearly dry: you won\'t make Westfield. Fill up at the self-serve pump (G), or shut down (Backspace) and call the fuel truck.', 'bad');
  held.flight.step = 'taxi';
}

function reboard() {
  if (!held?.plane) return;
  if (held.flight.propBent) { propDamage('The prop is bent.'); return; }
  climbIn();
}

const STEP_TEXT = {
  start: 'Engine won\'t start. Backspace to climb out.',
  taxi: 'Taxi south down the taxiway to the runway. Stop at the hold-short line.',
  lineup: 'Roll onto runway 9 and turn RIGHT (east). Line up on the centerline.',
  takeoff: 'Full power (hold R). At {rotate} kt the ROTATE cue lights: ease back (S).',
  climb: 'Climb straight out to 500 ft.',
  turn: 'Turn around and head WEST (GPS marker) for Westfield. Hold your height.',
  return: 'Turn back and land at Cedar Valley. Take off again when you\'re ready.',
  final: 'Line up with Westfield runway 27 and come down the glide path: ~{approach} kt, flaps (X).',
  rollout: 'On the ground: brake (Space) and stop on the runway.',
  done: '',
};
// What the HUD says for this step in this airplane.
function stepText(step, spec) {
  let t = (STEP_TEXT[step] || '').replace('{rotate}', Math.round(spec.vRotate * KT)).replace('{approach}', Math.round(spec.vApproach * KT));
  if (step === 'takeoff' && spec.tailwheel) t = `Full power (hold R) and keep it straight with A/D: the tail lifts on its own. At ${Math.round(spec.vRotate * KT)} kt ease back (S).`;
  if (step === 'climb' && spec.retract) t += ' Gear up (G).';
  if (step === 'final' && spec.retract) t = t.replace('flaps (X).', 'flaps (X), GEAR DOWN (G).');
  if (step === 'final' && !spec.flapCl.some((c) => c > 0)) t = t.replace(', flaps (X).', '. No flaps: come in a touch high.');
  return t;
}

function updateFlight(dt) {
  const fl = held.flight, plane = held.plane;
  if (fl.over) { plane.drainEvents(); return; }
  if (fl.cruising) return;
  plane.update(dt, readInput(dt));
  fl.t += dt;
  const s = plane.state();
  for (const e of plane.drainEvents()) onEvent(e, s);
  if (fl.over) return;
  // Buildings are solid: hangars, the FBO, the town.
  const p = plane.position;
  if (s.onGround) {
    // Skip the long invisible walls that keep the truck in town.
    const blocked = (x, z) => G.world.colliders.some((b) => !b.vehicleOnly && b.maxX - b.minX <= 100 && b.maxZ - b.minZ <= 100
      && x > b.minX - 2 && x < b.maxX + 2 && z > b.minZ - 2 && z < b.maxZ + 2);
    if (!blocked(p.x, p.z)) fl.safe = { x: p.x, z: p.z };
    else if (s.groundSpeed > 9) plane.crash('taxied into a building');
    else {
      // A slow bump stops you; a plane has no reverse, so someone drags it back by the tail.
      const bx = p.x - Math.sin(s.heading) * 6, bz = p.z - Math.cos(s.heading) * 6;
      const to = blocked(bx, bz) ? fl.safe : { x: bx, z: bz };
      if (to) { p.x = to.x; p.z = to.z; }
      plane.velocity.set(0, 0, 0);
      kb.throttle = 0;
      UI.toast('Bump. You drag it back by the tail. Easy around things.', 'bad');
    }
  } else if (s.agl < 9) {
    // In the air only the airfields' buildings are solid: the Westfield glide path crosses the edge of town.
    const hit = (b) => p.x > b.minX - 2 && p.x < b.maxX + 2 && p.z > b.minZ - 2 && p.z < b.maxZ + 2;
    if (G.world.colliders.some((b) => b.minX > 300 && b.maxX - b.minX <= 100 && !b.vehicleOnly && hit(b))
      || WESTFIELD.buildingBoxes.some((b) => p.y < b.h + 2 && hit(b))) plane.crash('flew into a building');
  }
  if (!fl.warned.far && Math.hypot(p.x, p.z) > 4500) { fl.warned.far = true; UI.toast('You\'re a long way out. Follow the GPS arrow.', 'bad'); }
  checkStep(s);
}

function checkStep(s) {
  const fl = held.flight, plane = held.plane, p = plane.position;
  if (fl.step === 'taxi') {
    if (s.groundSpeed > 13 && !fl.warned.taxi) { fl.warned.taxi = true; UI.toast('Easy: taxi at a walking pace.', 'bad'); }
    if (s.onGround && (Math.hypot(p.x - CEDAR.hold.x, p.z - CEDAR.hold.z) < 10 || cedarRw.contains(p.x, p.z))) next('lineup');
  } else if (fl.step === 'lineup') {
    if (s.onGround && cedarRw.contains(p.x, p.z) && s.groundSpeed < 12) {
      const east = Math.abs(wrapAngle(s.heading - Math.PI / 2)) < 14 * DEG, west = Math.abs(wrapAngle(s.heading + Math.PI / 2)) < 14 * DEG;
      const left = east ? CEDAR.RWY.x + CEDAR.RWY.length / 2 - p.x : west ? p.x - (CEDAR.RWY.x - CEDAR.RWY.length / 2) : 0;
      if ((east || west) && left > 420) next('takeoff', 'Lined up. Runway is clear: go.');
      else if ((east || west) && !fl.warned.short) { fl.warned.short = true; UI.toast('Not enough runway that way. Turn around.', 'bad'); }
    }
  } else if (fl.step === 'climb') {
    const turning = Math.abs(wrapAngle(s.heading - LAND_HDG)) < 80 * DEG;   // already heading back west
    if (s.agl > 450 / FT || (turning && s.agl > 40)) next('turn', 'Good climb. Now bring it around to the west.');
  } else if (fl.step === 'turn') {
    if (!s.onGround && s.agl > 40 && Math.abs(wrapAngle(s.heading - LAND_HDG)) < 40 * DEG) cruise();
  }
}

// ---- The cruise to Westfield ----
// Heading west from Cedar Valley: whatever was skipped in the pre-flight catches up with you here, and
// the airplane is saved on the job for the other end (only one town is built at a time).
function cruise() {
  const fl = held.flight, plane = held.plane, job = G.state.job;
  fl.cruising = true;
  const spec = plane.spec, scale = spec.burnFull / SINGLE_PROP.burnFull, burn = CRUISE_GAL * scale * (plane.pre.fuelSiphon ? 2 : 1);
  const oil = !!plane.pre.oilPressure, showers = !oil && rng() < CRUISE_SHOWERS;
  const lines = [`60 km to Westfield, about ${CRUISE_MIN} minutes.`,
    `The fuel gauge reads ${plane.fuelGauge().toFixed(1)} gal. The hop takes about ${burn.toFixed(1)}.`];
  // extra: minutes added; more: gallons added; wind: on the approach; oilQuits: chance the engine seizes on the way
  const go = ({ extra = 0, more = 0, wind = 0, oilQuits = 0 } = {}) => {
    if (plane.fuel < burn + more) {
      return offField('The engine coughs, coughs again and quits, a long way short of Westfield. You put it down in a bean field.', 'Out of fuel');
    }
    if (rng() < oilQuits) return offField('The oil pressure drops to nothing and the engine seizes. You glide it into a hayfield.', 'Engine seized');
    job.plane.cruise = {
      fuel: plane.fuel - burn - more, wind, gearDown: plane.gearDown, pre: plane.pre, preFired: plane.preFired,
      holds: plane.holds, events: held.result?.events || [],
    };
    job.notes.push(`En route to Westfield in ${job.vehicle.tail} (${fmt()}).`);
    departByAir('westfield', CRUISE_MIN + extra);
  };
  let options = [{ label: 'Fly it over', act: () => go() }];
  if (oil) {
    lines.push('The oil pressure light flickers, then stays on.');
    options = [{ label: 'Press on at cruise power', act: () => go({ oilQuits: 0.5 }) },
      { label: 'Throttle back and nurse it (+15 min)', act: () => go({ extra: 15 }) }];
  } else if (showers) {
    lines.push('A line of showers is sitting across the route.');
    options = [{ label: 'Go around it (+15 min, more fuel)', act: () => go({ extra: 15, more: burn * 0.6 }) },
      { label: 'Duck under it (gusty landing)', act: () => go({ wind: rng() < 0.5 ? -3.5 : 3.5 }) }];
  }
  options.push({ label: 'Turn back to Cedar Valley', act: () => { fl.cruising = false; fl.step = 'return'; } });
  UI.showCard({ title: 'Heading west', html: lines.map((l) => `<p>${l}</p>`).join(''), options });
}

// The other end: the same airplane, on final for runway 27. Also where a reload in mid-approach lands you.
function resumeApproach(job) {
  if (held) return;
  const c = job.plane.cruise;
  const L = WESTFIELD.lot, truck = G.truck;            // your truck is being driven over
  truck.x = L.x; truck.z = L.z; truck.rot = L.rot; truck.speed = 0; truck.sync?.();
  held = { jobId: job.id, where: 'tie', spot: null, due: null, loading: true };
  const paint = { color: job.vehicle.color, trim: job.vehicle.trim };
  loadPlane(undefined, { type: job.vehicle.model, paint, tailNumber: job.vehicle.tail }).then((p3d) => {
    if (G.state.job !== job || !held?.loading) return;
    const holder = new THREE.Group();
    holder.add(p3d.root);
    p3d.setSit?.(false);
    const plane = new Plane({ spec: specFor(job.vehicle.model), mesh: holder, groundAt, runways: [westRw], fuelScale: 6 });
    p3d.root.position.set(0, -plane.spec.gearHeight, 0); p3d.root.rotation.set(0, 0, 0);
    plane.object.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    G.scene.add(plane.object);
    // Only what can still bite in the air or on landing: tie-downs, chocks and locks stayed behind.
    const { noAirspeed, engineStumble, fuelSiphon, fuelSurprise, oilPressure, flatTire } = c.pre;
    plane.applyPreflight({ noAirspeed, engineStumble, fuelSiphon, fuelSurprise, oilPressure, flatTire });
    Object.assign(plane.holds, c.holds);
    plane.preFired = c.preFired;
    plane.fuel = c.fuel;
    plane.wind.set(0, 0, c.wind);
    const aim = { x: WEST_NUMBERS.x - 150, z: WEST_NUMBERS.z };
    plane.reset({ x: aim.x - Math.sin(LAND_HDG) * APPROACH_DIST, z: aim.z, heading: LAND_HDG,
      y: APPROACH_DIST * Math.tan(3 * DEG) + plane.spec.gearHeight, speed: plane.spec.vApproach * 1.08, engine: true, throttle: 0.35 });
    plane.gearDown = c.gearDown; plane.gearPos = c.gearDown ? 1 : 0;
    Object.assign(held, { loading: false, p3d, plane, holder, pf: null, result: { events: c.events },
      flight: { step: 'final', t: 0, airstrip: true, airborne: true, over: false, warned: {} } });
    enterRide(plane, { throttle: 0.35, onBackspace: askAbort });
    p3d.setLights?.(G.state.hours < 6.5 || G.state.hours >= 19);
    UI.toast('Westfield ahead. Runway 27, straight in.', 'money');
    if (c.wind) UI.toast('Gusty crosswind. Keep it lined up.', 'bad');
  }).catch((e) => { console.warn('Plane repo: plane failed to load', e); held = null; });
}

function next(step, note) {
  held.flight.step = step;
  if (note) UI.toast(note, 'money');
}

function onEvent(e, s) {
  const fl = held.flight, job = G.state.job, p = held.plane.position;
  if (e.type === 'crash') return crashed(e.cause);
  if (e.type === 'preflight') {
    const ev = held.result.events.find((x) => x.effect === e.effect);
    if (ev) UI.toast(ev.text, 'bad');
    if (e.effect === 'chocked' || e.noise) noise(45, null);
    if (e.effect === 'propChained') held.flight.propBent = true;
  }
  if (e.type === 'held' && fl.t - (fl.heldT ?? -99) > 6) { fl.heldT = fl.t; UI.toast(e.reasons[0] || 'It won\'t move.', 'bad'); }
  if (e.type === 'stall' && fl.t - (fl.stallT ?? -99) > 5) { fl.stallT = fl.t; UI.toast('STALL! Push forward (W) and add power (R).', 'bad'); }
  if (e.type === 'engine-out') UI.toast(e.cause === 'oil' ? 'The engine seizes. No oil pressure. Glide it down.' : 'The engine quits. Out of fuel. Glide it down.', 'bad');
  if (e.type === 'liftoff') {
    if (!fl.airborne) {
      fl.airborne = true;
      job.plane.ownerEta = null;
      held.pf?.dispose(); held.pf = null;
      job.notes.push(`Wheels up in ${job.vehicle.tail} from Cedar Valley (${fmt()}).`);
      if (job.plane.ferry?.daylightOnly && (G.state.hours < 6.5 || G.state.hours >= 19)) job.plane.risk = 'rampCheck';
    }
    if (fl.step === 'takeoff' || fl.step === 'lineup' || fl.step === 'taxi') next('climb', 'Positive rate. You\'ve got it.');
  }
  if (e.type === 'gear-up') UI.toast('The wheels are still up. It slides in on its belly.', 'bad');
  if (e.type === 'touchdown' && fl.airborne) {
    if (atWestfield(p.x, p.z)) next('rollout', `Down at Westfield. ${Math.round(e.vs * FT * 60)} fpm.`);
    else if (!atCedar(p.x, p.z)) UI.toast('Off-airport landing! Stop it straight.', 'bad');
  }
  if (e.type === 'stopped' && fl.airborne) {
    if (atWestfield(p.x, p.z)) return delivered();
    if (held.plane.bellied) return propDamage('You landed it with the gear up.', 'Gear-up landing');
    if (!atCedar(p.x, p.z)) return offField();
    UI.toast('Back on the ground at Cedar Valley. Take off again when you\'re ready.');
    fl.step = 'lineup';
  }
}

function flightKey(code) {
  const plane = held?.plane;
  if (!plane || code !== 'KeyG') return;
  const s = plane.state();
  if (!s.onGround || s.groundSpeed > 0.5 || Math.hypot(plane.position.x - CEDAR.FUEL_AT.x, plane.position.z - CEDAR.FUEL_AT.z) > 10) return;
  const job = G.state.job, gal = plane.spec.fuelMax - plane.fuel;
  if (gal < 1) { UI.toast('Tanks are full.'); return; }
  const cost = Math.round(gal * AVGAS);
  G.state.money -= cost;
  Prep.addCost(job, 'Avgas (self-serve pump)', cost);
  plane.fuel = plane.spec.fuelMax;
  job.fixed.planeFuel = true;
  passTime(0.2);
  UI.toast(`Filled up: ${gal.toFixed(1)} gal of avgas, ${money(cost)}.`, 'money');
}

function askAbort() {
  const plane = held?.plane;
  if (!plane || held.flight.over || held.flight.cruising) return;
  if (!plane.onGround) { UI.toast('You\'re flying. Land it: Westfield is the lender\'s field.', 'bad'); return; }
  if (inWestfield()) { UI.toast('Brake to a stop and it\'s theirs.'); return; }
  if (plane.crashed) return;
  UI.showCard({ title: 'Shut it down?', html: '<p>Pull the mixture, climb out and leave it where it sits. You can climb back in.</p>',
    options: [{ label: 'Keep going' }, { label: 'Shut down and climb out', act: climbOut }] });
}

function climbOut() {
  const plane = held.plane;
  held.pf?.dispose(); held.pf = null;
  plane.stopEngine(); plane.velocity.set(0, 0, 0);
  exitRide();
  const lx = Math.cos(plane.heading), lz = -Math.sin(plane.heading);
  putOnFoot(plane.position.x + lx * 2.2, plane.position.z + lz * 2.2, plane.heading);
  if (held.flight.step !== 'start') held.flight.step = 'taxi';
}

function updateHud() {
  const fl = held.flight, plane = held.plane, job = G.state.job;
  let extra = '';
  const s = plane.state();
  if (fl.step === 'takeoff' && s.rotateCue) extra = '<span style="color:#37d67a;font-weight:700">ROTATE — ease back (S)</span>';
  if (fl.step === 'final' || fl.step === 'turn') {
    const ap = approachInfo(plane, westRw, { landingHeading: LAND_HDG });
    if (ap.dist > 0 && fl.step === 'final') {
      const gs = ap.gs > 0.7 ? 'HIGH — less power / nose down' : ap.gs < -0.7 ? 'LOW — add power' : 'ON GLIDE PATH';
      const loc = ap.loc > 0.7 ? 'runway is to your RIGHT' : ap.loc < -0.7 ? 'runway is to your LEFT' : 'lined up';
      extra = `<span style="color:${Math.abs(ap.gs) < 0.7 ? '#37d67a' : '#ffcc4d'}">${gs}</span> · ${loc} · ${Math.round(ap.dist)} m to the numbers`;
    } else extra = inWestfield() ? `Westfield RWY 27 · ${Math.round(Math.hypot(plane.position.x - WEST_NUMBERS.x, plane.position.z - WEST_NUMBERS.z))} m` : 'Westfield is 60 km west';
  }
  if (s.onGround && Math.hypot(plane.position.x - CEDAR.FUEL_AT.x, plane.position.z - CEDAR.FUEL_AT.z) < 10 && plane.fuel < plane.spec.fuelMax - 1) {
    extra = s.groundSpeed < 0.5 ? '<b>G</b>: fill up at the self-serve pump' : 'Self-serve fuel pump: stop here and press G';
  }
  if (held.due != null && !fl.airborne && held.due - absHours() < 1) {
    extra = `<span style="color:#ff5a4a;font-weight:700">${job.debtor.first.toUpperCase()} DUE — ~${Math.max(0, Math.round((held.due - absHours()) * 60))} min</span> · ${extra}`;
  }
  if (job.plane.ownerEta && !fl.airborne) extra = `<span style="color:#ff5a4a;font-weight:700">OWNER ON THE WAY — ~${Math.max(0, Math.round((job.plane.ownerEta - absHours()) * 60))} min</span> · ${extra}`;
  renderHud(plane, { title: `Repo flight · ${PLANE_TYPES[job.vehicle.model]?.name || ''} ${job.vehicle.tail}`, right: 'TO: WESTFIELD', text: stepText(fl.step, plane.spec), extra, fuel: true,
    footer: 'R/F throttle · W/S pitch · A/D roll / steer · Q/E rudder · X/Z flaps · Space brakes · C camera · Backspace shut down (on the ground)' });
}

function waypoint() {
  const job = G.state.job;
  if (!held || held.loading || !isPlaneJob(job)) return null;
  const fl = held.flight;
  if (!fl || !flying(held.plane)) {
    if (G.waypointId && G.waypointId !== 'airstrip-fbo') return null;   // don't override a GPS you picked (the yard, for kit)
    const p = held.plane ? held.plane.position : held.p3d.root.position;
    return { x: p.x, z: p.z, name: job.vehicle.tail };
  }
  if (fl.step === 'taxi') return { ...CEDAR.hold, name: 'Hold short, RWY 9' };
  if (fl.step === 'lineup' || fl.step === 'takeoff' || fl.step === 'return') return { x: CEDAR.RWY.x + 200, z: CEDAR.RWY.z, name: 'Cedar Valley RWY 9' };
  return inWestfield() ? { ...WEST_NUMBERS, name: 'Westfield RWY 27' } : { x: -900, z: CEDAR.RWY.z, name: 'Westfield' };
}

// ---- Endings ----
function delivered() {
  const fl = held.flight, job = G.state.job, s = G.state;
  if (fl.over) return;
  fl.over = true;
  job.delivered = true;                      // handed over: the deadline no longer applies
  held.plane.stopEngine();
  const c = CLIENTS[job.client];
  // Your truck is still at Cedar Valley: a driver brings it over.
  s.money -= TRUCK_SHUTTLE;
  Prep.addCost(job, 'Driver: truck from Cedar Valley to Westfield', TRUCK_SHUTTLE);
  job.plane.cruise = null;
  job.notes.push(`Delivered ${job.vehicle.tail} to ${c.name}'s broker at Westfield (${fmt()}).`);
  const lines = [`${c.contact} from ${c.name} walks out to the plane with a clipboard and a ramp agent. "${job.vehicle.tail}. Logbooks? Keys? Good."`];
  // Flew it without paperwork (or a ferry permit at night): sometimes there's a ramp check.
  if (job.plane.risk === 'rampCheck' && rng() < 0.5) {
    s.money -= RAMP_FINE;
    Prep.addCost(job, 'Ramp check fine (no paperwork)', RAMP_FINE);
    Biz.changeTrust(s, job.client, -1);
    lines.push(`An inspector who happened to be on the field asks for the airworthiness paperwork. ${money(RAMP_FINE)} fine, and ${c.name} is not amused.`);
  }
  if (held.plane.bellied) {                   // made it to the lender's field, on its belly
    s.money -= PROP_OVERHAUL;
    Prep.addCost(job, 'Belly skin and prop overhaul', PROP_OVERHAUL);
    Biz.changeTrust(s, job.client, -1);
    lines.push(`"Where are the wheels?" Belly skin and a new prop come out of your end: ${money(PROP_OVERHAUL)}. ${c.name} is not amused.`);
  }
  lines.push(`Your truck is waiting in the school lot: a driver brought it over (${money(TRUCK_SHUTTLE)}).`);
  saveState(s);
  UI.showCard({ title: `${job.vehicle.tail}: on the lender's ramp`, html: lines.map((l) => `<p>${l}</p>`).join(''),
    options: [{ label: 'Sign it over and settle up', act: () => { exitRide(); startSettlement(); } }] });
}

function offField(why = null, title = 'In one piece, in a field') {
  const fl = held.flight, job = G.state.job, s = G.state;
  if (fl.over) return;
  fl.over = true;
  job.delivered = true;
  job.plane.cruise = null;
  const truck = Prep.TRUCK_COST[job.vehicle.model] || 5000;
  s.money -= truck;
  Prep.addCost(job, 'Aircraft trucking (off-airport landing)', truck);
  Biz.changeTrust(s, job.client, -1);
  job.notes.push(`Off-airport landing in ${job.vehicle.tail}; the lender trucked it out (${fmt()}).`);
  saveState(s);
  UI.showCard({ title, html: `${why ? `<p>${why}</p>` : ''}<p>It's sitting in the grass, nothing bent. Nobody's flying it out of here. The lender sends a crew to take the wings off and truck it to their ramp, and the ${money(truck)} comes out of your end.</p>`,
    options: [{ label: 'Settle up', act: () => { exitRide(); startSettlement(); } }] });
}

function crashed(cause) {
  const fl = held.flight, job = G.state.job;
  if (fl.over) return;
  if (!fl.airborne && /prop strike/.test(cause)) { held.plane.crashed = null; return propDamage('The prop hit the tow bar.'); }
  fl.over = true;
  job.notes.push(`Wrecked ${job.vehicle.tail}: ${cause} (${fmt()}).`);
  Biz.changeTrust(G.state, job.client, -1);
  G.state.rep = Math.max(0, G.state.rep - 2);
  UI.showCard({ title: `${job.vehicle.tail}: wrecked`, html: `<p>You ${cause}. You climb out shaking and mostly unhurt. The airplane is not.</p><p>${CLIENTS[job.client].name} pulls the file and the insurance adjusters take it from here. −2 rep, trust −1 (on top of losing the file).</p>`,
    options: [{ label: 'Close the file', act: () => { exitRide(); pullCase(); } }] });
}

// A bent prop on the ground: it isn't flying today. Truck it (a lot of money) or walk away.
function propDamage(why, title = 'Prop strike') {
  const job = G.state.job;
  held.flight.propBent = true;
  if (flying(held.plane)) { exitRide(); const p = held.plane.position; putOnFoot(p.x + 2.5, p.z, held.plane.heading); }
  const truck = (Prep.TRUCK_COST[job.vehicle.model] || 5000) + PROP_OVERHAUL;
  UI.showCard({ title, html: `<p>${why} It isn't flying anywhere today. The lender still wants it: trucking plus a prop overhaul is about ${money(truck)}, on you.</p>`,
    options: [{ label: `Truck it to the lender (${money(truck)})`, act: () => truckIt(PROP_OVERHAUL) }, { label: 'Walk away from the file', act: () => pullCase() }] });
}

// Wings off, onto a flatbed: the paperwork decision ("truck it") or a bent prop.
function truckIt(extra = 0) {
  const job = G.state.job, s = G.state;
  job.delivered = true;                      // it's on the flatbed: the deadline is met
  if (!job.plane.trucked) {
    if (extra) { s.money -= extra; Prep.addCost(job, 'Prop overhaul', extra); }
    if (job.plane.extract !== 'truck') {   // the paperwork option already charged the trucking
      const c = Prep.TRUCK_COST[job.vehicle.model] || 5000;
      s.money -= c; Prep.addCost(job, 'Aircraft trucking', c); passTime(10);
    }
    job.plane.trucked = true;
  }
  if (held?.plane && flying(held.plane)) exitRide();
  job.notes.push(`${job.vehicle.tail} went to the lender on a flatbed (${fmt()}).`);
  saveState(s);
  UI.showCard({ title: 'On the flatbed', html: `<p>The crew pulls the wings, straps ${job.vehicle.tail} down and heads for ${CLIENTS[job.client].name}'s ramp. Slow, legal, expensive.</p>`,
    options: [{ label: 'Settle up', act: () => startSettlement() }] });
}

function dropHeld() {
  if (!held) return;
  if (held.plane && flying(held.plane)) exitRide();
  if (held.pf) held.pf.dispose();
  for (const c of held.pfCols || []) G.colliderRemove(c);
  if (held.plane) G.scene.remove(held.plane.object);
  else held.p3d?.root.removeFromParent();   // (nothing yet if it was still loading)
  held = null;
}

// ============================================================================================
// Phone: objective panel and the Case tab
// ============================================================================================
function objective(job) {
  if (!isPlaneJob(job)) return null;
  const s = G.state, t = job.vehicle.tail;
  let o;
  if (held?.flight && flying(held.plane)) o = `<b>Fly ${t} to Westfield</b>${inCedar() ? ' (head west)' : ''}. Land on runway 27 and stop.`;
  else if (held?.pf) o = `<b>Pre-flight ${t}.</b> Hold E at each marker. Enter to climb in.`;
  else if (held && !held.loading) o = `<b>Working on ${t}</b> at Cedar Valley. E at the plane for the prep list.`;
  else if (!inCedar()) o = `<b>Plane file:</b> ${job.vehicle.desc}<br><span class="plate">${t}</span><br><span class="dim">It's kept at Cedar Valley: take Highway 9 there. Flight tracker: Tab → Case.</span>`;
  else if (job.confirmed && caseSpot()?.kind === 'bay' && !job.plane.spotKnown) o = `<b>${t} is in,</b> behind one of the hangar doors. Find out which bay (FBO desk or lease records).`;
  else if (job.confirmed && caseSpot()) o = `<b>Found:</b> ${t} at Cedar Valley, ${caseSpot().label}. Walk up to it on foot.`;
  else if (job.confirmed) o = `<b>${t} is out flying.</b> Its spot at Cedar Valley is empty. Flight tracker: Tab → Case.`;
  else o = `<b>Find:</b> ${job.vehicle.desc}<br><span class="plate">${t}</span><br><span class="dim">It isn't kept here anymore. When does it come through Cedar Valley? Flight tracker: Tab → Case.</span>`;
  if (held && held.due != null && !held.flight?.airborne) o += `<br><span class="${held.due - absHours() < 1.5 ? 'warn' : 'dim'}">${job.debtor.first} collects it ~${dueText()}</span>`;
  o += `<br><span class="dim">Owner: ${job.debtor.name}</span>`;
  if (job.plane.prediction && !job.plane.stakeout?.checked && job.plane.prediction.local) o += `<br><span class="dim">Stakeout: ${job.plane.prediction.label}</span>`;
  if (job.plane.ownerEta && !held?.flight?.airborne) o += `<br><span class="warn">OWNER ON THE WAY (~${Math.max(0, Math.round((job.plane.ownerEta - absHours()) * 60))} min)</span>`;
  if (job.deadline) {
    const left = job.deadline - s.day;
    o += `<br><span class="${left <= 0 ? 'warn' : 'dim'}">${left <= 0 ? 'DUE TODAY (midnight)' : `Due in ${left} day${left === 1 ? '' : 's'}`}</span>`;
  }
  return o;
}

function caseHtml(job) {
  if (!isPlaneJob(job)) return '';
  const P = job.plane, est = Prep.tripEstimate(job), ex = job.expenses;
  let h = `<div class="card"><h3>Flight tracker</h3><div class="meta">SKYTRAIL: 30 days of public flight history for ${job.vehicle.tail}. It shows where it's been, never where it is. Work out the pattern and commit a field, a day and a window.</div>
    <button data-act="planeTracker">Open the flight tracker</button>`;
  if (P.prediction) h += `<div class="meta" style="margin-top:6px">Committed: ${P.prediction.label}${P.stakeout?.checked ? ' (window over)' : ''}</div>`;
  h += '</div>';
  if (!P.spotKnown) {
    h += `<div class="card"><h3>Which hangar?</h3><div class="meta">If it's behind closed doors you need the bay. Watch it taxi in, work the FBO desk, or pull the county's lease records (${RECORDS_HOURS} hours).</div>
      <button data-act="planeRecords">Pull lease records (${money(RECORDS_FEE)})</button></div>`;
  }
  h += `<div class="card"><h3>Getting it out</h3><div class="meta">Deliver to <b>Westfield</b>: ${CLIENTS[job.client].name}'s broker meets you on the flight school ramp. Take off from Cedar Valley, head west, fly the approach and stop on runway 27. A driver brings your truck over (${money(TRUCK_SHUTTLE)}).</div>`;
  if (est.total) h += `<div class="meta">Chartering out to watch another field: ${est.lines[0].label.toLowerCase()} about ${money(est.lines[0].amt)}, plus a rental and a motel. ${ex?.covered ? `The lender covers travel up to ${money(ex.cap)}${ex.advance ? ` (advanced ${money(ex.advance)})` : ''}.` : 'Travel is on you.'}</div>`;
  return h + '</div>';
}

export { track as trackFor, isHome };
