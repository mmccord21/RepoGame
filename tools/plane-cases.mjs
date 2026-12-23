// Sanity check for plane case data (Phase C, Wave 1). Rolls plane files and prints them.
// Run: node tools/plane-cases.mjs [count] [seed]
// Also checks every plane type: its flight spec and a scripted takeoff-to-full-stop circuit.
import { makeCallJob, makePlaneCall, openingLines, negotiate, canFlyPlanes, canTakeCheckride } from '../src/calls.js';
import { generatePlane, whereIs, disturbVisit, scorePrediction, mulberry32 } from '../src/tracker.js';
import { generateJob, generateBoatJob, generatePlaneJob, payoutFor, PLANE_TYPES, knock } from '../src/jobs.js';
import { Plane, makeRunway, specFor, PLANE_SPECS, KT } from '../src/flight.js';
import { FlightPilot } from '../src/flightpilot.js';
import { rollCase, prepPlan, PROBLEMS, kitInfo, twistChoices, resolveOption, preflightFor, preflightResult,
  tripEstimate, chargeTravel, settleExpenses, costTotal, applyPrep, ensureKit } from '../src/prep.js';

const N = +process.argv[2] || 6;
let seed = +process.argv[3] || 1234;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const $ = (n) => `$${Math.round(n).toLocaleString()}`;
let fails = 0;
const check = (ok, msg) => { if (!ok) { fails++; console.log(`  !! FAIL: ${msg}`); } };

// A tiny stand-in for the town: plane jobs only need homes for the owner's address.
const world = { places: [
  { id: 'h1', kind: 'home', name: '12 Oak St', open: [0, 24], parking: [{}] },
  { id: 'h2', kind: 'home', name: '40 Elm Ave', open: [0, 24], parking: [{}] },
  { id: 'w1', kind: 'work', name: 'Mill Works', open: [7, 18], parking: [{}] },
  { id: 'a1', kind: 'apartment', name: 'Pine Apts', open: [0, 24], parking: [{}] },
  { id: 'b1', kind: 'bar', name: 'The Rusty Nail', open: [16, 2], parking: [{}] },
] };
const state = { rep: 30, money: 5000, upgrades: { ownTruck: true }, company: { trust: { gulfAir: 2 } }, licenses: { pilot: true } };
ensureKit(state);
state.kit = { boltCutters: true, jumpPack: true, towBar: true, masterKeys: true };
state.loadout = ['jumpPack', 'towBar', 'masterKeys'];

check(!canFlyPlanes({ upgrades: {} }), 'no license should mean no planes');
check(canFlyPlanes(state), 'licensed state should fly planes');

for (let i = 0; i < N; i++) {
  const job = makePlaneCall(world, rng, state);
  rollCase(job, rng);
  const T = PLANE_TYPES[job.vehicle.model];
  console.log(`\n=== #${i + 1} ${job.vehicle.desc} · tier ${job.tier} · ${job.client}`);
  console.log(`  value ${$(job.value)} (type range ${$(T.value[0])}–${$(T.value[1])}) · ${job.pct}% (base ${job.basePct}%${job.premiums.length ? ` + ${job.premiums.join(', ')}` : ''}) = fee ${$(job.fee)} · payout ${$(payoutFor(job, state))} · ${job.deadlineDays} days`);
  check(job.value >= 60000 && job.value <= 250000, 'value outside $60k–$250k');
  check(job.value >= T.value[0] && job.value <= T.value[1], 'value outside type range');
  check(job.pct >= 4 && job.pct <= 13, 'pct outside band');
  console.log(`  clue: ${job.clue.text}`);
  console.log(`  parked: ${job.plane.parked}, keys: ${job.plane.keys}, trip: ${job.trip.distance} (est ${$(tripEstimate(job).total)})`);
  const cond = Object.keys(job.cond);
  console.log(`  condition: ${cond.map((k) => PROBLEMS[k].label).join(', ') || 'clean'}`);
  for (const k of cond) check(PROBLEMS[k]?.kind === 'plane', `${k} is not a plane problem`);
  const plan = prepPlan(job, state);
  console.log(`  plan with ${state.loadout.map((id) => kitInfo(id).name).join(', ')}: +${plan.time}s, noise x${plan.noise.toFixed(2)}${plan.blocked ? `, BLOCKED by ${plan.blocked.label} → ${plan.blocked.pro.who} $${plan.blocked.pro.cost}` : ''}${plan.fuelStop ? ', fuel stop needed' : ''}${plan.legal.length ? `, not legal: ${plan.legal.join(', ')}` : ''}`);
  applyPrep(job, plan);

  // Expenses counter, then travel.
  const r = negotiate(job, state, 'expenses', rng);
  console.log(`  counter (expenses): ${r.result} — "${r.them}"`);
  chargeTravel(job, 'airfare'); chargeTravel(job, 'rental', 2); chargeTravel(job, 'hotel', 1);

  // Decisions: pay/negotiate liens, ferry permit for paperwork, inventory property.
  for (const t of twistChoices(job, { trust: 2 })) {
    const pickOpt = t.id === 'lien' ? t.options[1] : t.id === 'paperwork' ? t.options[0] : t.options[0];
    const res = resolveOption(job, pickOpt, rng);
    console.log(`  twist ${t.id}: "${pickOpt.label}" → ${res.note}${res.passed != null ? ` (${res.passed ? 'passed' : 'failed'})` : ''}${res.days ? `, +${res.days} day` : ''}`);
  }
  check(prepPlan(job, state).legal.length === 0, 'paperwork should be settled after the ferry permit');

  const pf = preflightFor(job);
  const done = pf.filter((x, j) => j % 3).map((x) => x.id);   // skip every third item
  const res = preflightResult(job, done);
  console.log(`  preflight: ${pf.map((x) => x.id).join(' ')}`);
  console.log(`  skipped → ${res.events.map((e) => `${e.effect}@${e.phase}`).join(', ') || 'nothing bit'}`);
  if (job.plane.parked === 'tiedown') check(pf.some((x) => x.id === 'tieLeft'), 'tied-down plane needs tie-down items');
  else check(!pf.some((x) => x.id === 'tieLeft'), 'hangared plane should not have tie-downs');

  const ex = settleExpenses(job);
  console.log(`  costs: ${job.costs.map((c) => `${c.label} ${$(c.amt)}${c.tag ? '*' : ''}`).join(' · ')}`);
  console.log(`  P&L: fee ${$(payoutFor(job, state))} − costs ${$(costTotal(job))} + expenses back ${$(ex.covered)} (advance ${$(ex.advance)}) = ${$(payoutFor(job, state) - costTotal(job) + ex.covered)}`);
}

// Opening lines read sensibly.
const j = makePlaneCall(world, rng, state);
console.log('\n--- call ---'); for (const l of openingLines(j, state)) console.log(`  ${l.text}`);
console.log(`  knock at owner's address: ${knock(j, world, world.places.find((p) => p.id === j.places.listedHome), 12, rng).text}`);

// Cars and boats unchanged: no plane problems, no trip, and calls never offer planes without a license.
const noLicense = { ...state, licenses: {} };
for (let i = 0; i < 200; i++) {
  const c = makeCallJob({ ...world, lake: { slips: [{ id: 'A1' }] } }, rng, noLicense);
  check(c.kind !== 'plane', 'unlicensed call produced a plane');
  rollCase(c, rng);
  check(Object.keys(c.cond).every((k) => PROBLEMS[k].kind === (c.kind === 'boat' ? 'boat' : 'car')), `${c.kind || 'car'} got a foreign problem`);
  check(!c.trip, 'car/boat got a trip');
}
let planes = 0;
for (let i = 0; i < 200; i++) if (makeCallJob(world, rng, state).kind === 'plane') planes++;
console.log(`\nlicensed: ${planes}/200 calls were planes`);
// The checkride gate: your own truck and enough of a name.
check(!canTakeCheckride({ upgrades: {}, rep: 100 }), 'checkride without your own truck');
check(!canTakeCheckride({ upgrades: { ownTruck: true }, rep: 24 }), 'checkride under the rep gate');
check(canTakeCheckride({ upgrades: { ownTruck: true }, rep: 25 }), 'checkride should be open at 25 rep with a truck');

// What one wrong call away from Cedar Valley costs against the fee.
const shares = [];
for (let i = 0; i < 500; i++) {
  const c = makePlaneCall(world, rng, state);
  shares.push((c.trip.airfare + c.trip.rentalPerDay + c.trip.hotelPerNight) / c.fee);
}
shares.sort((a, b) => a - b);
console.log(`one charter trip vs fee: median ${Math.round(shares[250] * 100)}%, 10th–90th ${Math.round(shares[50] * 100)}–${Math.round(shares[450] * 100)}%`);

// ---- The hunt: the plane lives elsewhere and only comes through Cedar Valley on two days ----
const HOME = 'QCVA', HUNTS = 3000;
const at = (p, t) => { const w = whereIs(p, 0, t); return w.state === 'ground' && w.field === HOME; };
const overlaps = (p) => p.legs.some((l, k) => k && l.dep < p.legs[k - 1].arr - 1e-6);
let onField = 0, hoursSeen = 0;
for (let i = 0; i < HUNTS; i++) {
  const r = mulberry32(i * 7919 + 1), tier = 1 + (i % 3), deadline = tier >= 3 ? 5 : 4, now = 6 + (i % 17);
  const p = generatePlane(r, { visit: HOME, alternate: tier >= 2, tracking: tier >= 2 ? 'partial' : undefined,
    abroad: i % 5 === 0, nowHour: now, todayDate: new Date(2026, 11, 16 + (i % 30)) });
  const arrivalsBefore = (end) => p.legs.filter((l) => l.to === HOME && l.arr > now && l.arr < end);
  check(p.home !== HOME && !at(p, now), `hunt ${i}: on the field when the case opens`);
  check(!overlaps(p), `hunt ${i}: overlapping legs`);
  const arrivals = arrivalsBefore((deadline + 1) * 24);
  check(arrivals.length >= 2, `hunt ${i}: fewer than two visits before the deadline`);
  check(arrivalsBefore(3 * 24).length >= 1, `hunt ${i}: a rush file would have no visit`);
  for (const a of arrivals) {
    const stay = p.legs.find((l) => l.from === HOME && l.dep > a.arr).dep - a.arr;
    check(stay >= 4 && stay <= 16, `hunt ${i}: visit lasts ${stay.toFixed(1)} h`);
    const day = Math.floor(a.arr / 24), from = Math.floor(a.arr - day * 24);
    check(scorePrediction(p, { field: HOME, day, from, to: Math.min(24, from + 4) }).caught, `hunt ${i}: the right window misses`);
  }
  for (const slot of [0, 1]) {
    const seen = p.legs.filter((l) => l.to === HOME && l.slot === slot && !l.blocked && l.arr <= now && l.dep >= -720);
    check(seen.length >= 2, `hunt ${i}: history shows visit ${slot} ${seen.length} time(s)`);
  }
  for (let t = now; t < (deadline + 1) * 24; t++) { hoursSeen++; if (at(p, t)) onField++; }

  // Spooked: tonight's-only, then cancelled; caught on the field: gone within the hour.
  check(disturbVisit(p, HOME, now, r) === 'moved', `hunt ${i}: first scare should move the visit`);
  const inn = p.legs.find((l) => l.to === HOME && l.dep > now), out = p.legs.find((l) => l.from === HOME && l.dep >= inn.arr);
  check(inn.arr % 24 >= 21 && out.dep % 24 < 7, `hunt ${i}: moved visit is not a night one`);
  check(!overlaps(p), `hunt ${i}: overlapping legs after a move`);
  check(disturbVisit(p, HOME, now, r) === 'cancelled', `hunt ${i}: second scare should cancel`);
  const next = p.legs.find((l) => l.to === HOME && l.dep > now);
  if (next) {
    check(disturbVisit(p, HOME, next.arr + 0.2, r) === 'leaving', `hunt ${i}: on the field, they should come for it`);
    check(!at(p, next.arr + 1.2), `hunt ${i}: still there an hour after the tip-off`);
  }
}
console.log(`hunt: ${HUNTS} routines; the plane is on the field ${Math.round((onField / hoursSeen) * 100)}% of a file's hours`);

// ---- Every type: a spec, a job, and a scripted circuit that ends stopped on the runway ----
console.log('\n--- aircraft ---');
const rw = makeRunway({ x: 0, z: 0, heading: 0, length: 900, width: 18, name: 'RWY' });
const ground = (x, z) => ({ height: 0, surface: rw.contains(x, z) ? 'runway' : 'grass' });
for (const [id, T] of Object.entries(PLANE_TYPES)) {
  const spec = specFor(id);
  check(!!PLANE_SPECS[id], `${id}: no flight spec`);
  check(id === 'highWing' || spec.fuelMax === T.fuelGal, `${id}: fuel ${spec.fuelMax} vs ${T.fuelGal} gal`);
  check(Math.round(spec.vRotate * KT) === T.rotateKts, `${id}: rotate speed differs from jobs.js`);
  check(!!spec.tailwheel === T.tailwheel && !!spec.retract === (T.gear === 'retract'), `${id}: gear type differs from jobs.js`);
  const job = generatePlaneJob(world, rng, { tier: 2, type: id });
  rollCase(job, rng);
  check(job.vehicle.model === id && job.vehicle.desc.includes(T.name), `${id}: wrong airplane on the file`);
  check(job.value >= T.value[0] && job.value <= T.value[1], `${id}: value outside its range`);
  check(!!prepPlan(job, state), `${id}: no prep plan`);

  const plane = new Plane({ spec, groundAt: ground, runways: [rw], x: 0, z: -430, heading: 0, engine: true });
  const pilot = new FlightPilot(plane, rw);
  let t = 0, lift = null, top = 0, drift = 0;
  const events = [];
  while (t < 600 && pilot.phase !== 'stopped') {
    plane.update(1 / 60, pilot.update()); t += 1 / 60;
    const st = plane.state();
    top = Math.max(top, st.ias * KT);
    if (lift === null) { drift = Math.max(drift, Math.abs(plane.position.x)); if (!st.onGround) lift = plane.position.z + 430; }
    for (const e of plane.drainEvents()) events.push(e.type);
  }
  const st = plane.state();
  check(!st.crashed && pilot.phase === 'stopped' && rw.contains(plane.position.x, plane.position.z),
    `${id}: circuit did not end stopped on the runway (${pilot.phase}, ${st.crashed || 'no crash'})`);
  check(!events.includes('gear-up'), `${id}: the scripted pilot landed gear up`);
  check(drift < 9, `${id}: swings off the runway on takeoff (${drift.toFixed(1)} m)`);
  console.log(`  ${T.name.padEnd(18)} off after ${Math.round(lift)} m, ${Math.round(top)} kt max, circuit ${Math.round(t)} s`);

  if (spec.retract) {   // the same circuit with the wheels forgotten: a belly landing, not a wreck
    plane.reset({ x: 0, z: -430, heading: 0, engine: true });
    const forgetful = new FlightPilot(plane, rw), seen = [];
    for (let s2 = 0; s2 < 600 && !seen.includes('stopped') && !plane.crashed; s2 += 1 / 60) {
      plane.update(1 / 60, { ...forgetful.update(), gear: plane.onGround && !forgetful.phase.match(/final|flare|rollout/) });
      for (const e of plane.drainEvents()) seen.push(e.type);
    }
    check(seen.includes('gear-up') && plane.state().bellied && !plane.crashed, `${id}: gear-up landing not reported (${plane.crashed || seen.join(' ')})`);
  }
}

console.log(fails ? `\n${fails} FAILURES` : '\nall checks passed');
process.exit(fails ? 1 : 0);
