// Sanity check for plane case data (Phase C, Wave 1). Rolls plane files and prints them.
// Run: node tools/plane-cases.mjs [count] [seed]
import { makeCallJob, makePlaneCall, openingLines, negotiate, canFlyPlanes } from '../src/calls.js';
import { generateJob, generateBoatJob, payoutFor, PLANE_TYPES, knock } from '../src/jobs.js';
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
console.log(fails ? `\n${fails} FAILURES` : '\nall checks passed');
process.exit(fails ? 1 : 0);
