// The call: lenders (and Rick) phone you with a file. They quote the recovery value and a fee
// percentage, give you a vague clue, and you can push back once. Pure logic, no DOM.

import { CLIENTS, generateJob, generateBoatJob, generatePlaneJob, PLANE_CLASSES, pronouns } from './jobs.js';
import { trustOf } from './company.js';
import { rollTrip, tripEstimate } from './prep.js';
import { TOWNS, HOME_TOWN, pickTown, travelPay, tripBetween, jobWorld } from './towns.js';

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const half = (x) => Math.round(x * 2) / 2;                 // percentages move in 0.5% steps
export const feeOf = (job) => Math.round((job.value * job.pct) / 100 / 25) * 25 + (job.travelPay || 0);
const money = (n) => `$${Math.round(n).toLocaleString()}`;
const pctStr = (p) => `${p % 1 ? p.toFixed(1) : p}%`;

// Give a job a recovery value and fee rate (kept close to the old flat fees, so balance holds).
export function ensureTerms(job, rng) {
  if (job.value > 0 && job.pct > 0) return job;
  const [lo, hi] = CLIENTS[job.client].pct;
  const pct = half(lo + rng() * (hi - lo));
  const baseFee = job.rush ? job.fee / 1.5 : job.fee;
  job.value = Math.max(2000, Math.round(baseFee / (pct / 100) / 100) * 100);
  job.pct = job.rush ? half(pct * 1.5) : pct;
  job.fee = feeOf(job);
  return job;
}

// A clue the caller drops on the phone. Some point you to a place, some just tell you something.
export function makeClue(job, world, rng) {
  const P = (id) => world.places.find((p) => p.id === id);
  const d = job.debtor, { he, He, him, his, His } = pronouns(d);
  if (job.kind === 'boat') {
    const M = TOWNS[job.town || HOME_TOWN].marina;
    if (rng() < 0.4) return { text: `${He} posts pictures of it out on the ${M.body} every weekend. ${M.name}, I'd bet, but don't quote me.`, lead: 'marina', note: `${d.first} posts weekend pictures on the water. Probably keeps it at ${M.name}.` };
    return { text: `${He} keeps it on the water somewhere. The neighbors will know where. People love talking about other people's boats.`, note: `Boat is somewhere on the lake. Neighbors may know.` };
  }
  const work = P(job.places.work), home = P(job.places.listedHome);
  const options = [];
  options.push({ w: 3, c: { text: `The last payment attempt was a debit card swipe at ${work.name}. Bounced, naturally. Might be where ${he} works.`, lead: work.id, note: `Debit card swipe at ${work.name}. Maybe ${his} job.` } });
  if (job.moved) options.push({ w: 3, c: { text: `Mail to ${home.name} keeps coming back. I think ${he}'s moved and didn't tell anybody.`, note: `Mail to ${home.name} is returned. ${He} may have moved.` } });
  if (job.hasHangout) options.push({ w: 3, c: { text: `Collections can never get ${him} before noon, and the background noise when ${he} does pick up sounds like a bar.`, note: `Hard to reach before noon. Sounds like ${he} spends evenings at a bar.` } });
  options.push({ w: 1, c: { text: `${He} told our collector the car was stolen. It was never reported stolen.`, note: `Claims the car was stolen. No police report.` } });
  options.push({ w: 1, c: { text: `${His} brother says ${he} sold it. Nobody sells a car with our lien on the title.`, note: `Family claims ${he} sold it. Unlikely, with the lien.` } });
  let r = rng() * options.reduce((a, o) => a + o.w, 0);
  for (const o of options) { if ((r -= o.w) < 0) return o.c; }
  return options[0].c;
}

// Planes unlock with the pilot certificate (the flight school's checkride).
export const canFlyPlanes = (state) => !!(state.licenses?.pilot || state.upgrades?.pilotCert);
// The school only signs off working professionals: your own truck, and enough of a name that you've
// been doing boats for a while (boat files start at 15 rep).
export const PILOT_GATE = { rep: 25 };
export const canTakeCheckride = (state) => !!state.upgrades?.ownTruck && state.rep >= PILOT_GATE.rep;

// Plane fee terms (DESIGN §3): 4–10% by class, lower for jets. Premiums for rush, cross-border and a dangerous owner.
export const PLANE_PREMIUM = { rush: 1.5, crossBorder: 1, dangerous: 1 };
export function planeTerms(job, rng) {
  const [lo, hi] = PLANE_CLASSES[job.vehicle.cls || 'piston'].pct;
  let pct = half(lo + rng() * (hi - lo) - (CLIENTS[job.client]?.tough || 0) * 2);
  job.basePct = pct;
  job.premiums = Object.keys(PLANE_PREMIUM).filter((k) => job[k]);
  for (const k of job.premiums) pct += PLANE_PREMIUM[k];
  job.pct = Math.min(13, half(pct));
  job.fee = feeOf(job);
  return job;
}

// One plane file, fully termed: debtor, plane, value, %, trip. Condition sheet is rolled when the case opens (prep.rollCase).
export function makePlaneCall(world, rng, state, { client = null, tier = null } = {}) {
  tier ||= state.rep >= 40 ? pick(rng, [2, 3, 3]) : state.rep >= 25 ? pick(rng, [1, 2, 2]) : pick(rng, [1, 1, 2]);
  const job = generatePlaneJob(world, rng, { tier, client });
  if (tier >= 2 && rng() < 0.2) job.crossBorder = true;
  if (rng() < 0.08 + 0.05 * tier) job.dangerous = true;
  if ((trustOf(state, job.client) >= 2 || state.rep >= 30) && rng() < 0.25) {
    job.rush = true;
    job.deadlineDays = Math.max(2, job.deadlineDays - 3);
  }
  planeTerms(job, rng);
  rollTrip(job, rng);
  job.behind = 3 + Math.floor(rng() * 6);
  job.clue = makePlaneClue(job, rng);
  return job;
}

export function makePlaneClue(job, rng) {
  const d = job.debtor, { he, He, his, His } = pronouns(d);
  const options = [];
  if (job.crossBorder) options.push({ w: 4, c: { text: `We think it's been flying out of Mexico. It comes back across now and then. You can't touch it down there.`, note: `Lender thinks it flies out of Mexico. Catch it on this side of the border.` } });
  if (job.dangerous) options.push({ w: 4, c: { text: `Fair warning: the last agent who went out to ${his} hangar got run off with a shotgun. That's why the rate is what it is.`, note: `Owner ran the last agent off with a shotgun.` } });
  options.push({ w: 3, c: { text: `We've got fuel receipts from a little strip two counties over, every other weekend. Means something, I just don't know what.`, note: `Fuel receipts from an out-of-county strip, every other weekend.` } });
  options.push({ w: 2, c: { text: `${His} hangar rent at the home field is three months unpaid too. The field manager might be friendly.`, note: `Hangar rent unpaid. Field manager may talk.` } });
  options.push({ w: 2, c: { text: `${He} told us it's down for maintenance. Maybe that's even true. Maybe ${he}'s just hiding it in somebody's shop.`, note: `Owner claims the plane is in for maintenance.` } });
  let r = rng() * options.reduce((a, o) => a + o.w, 0);
  for (const o of options) { if ((r -= o.w) < 0) return o.c; }
  return options[0].c;
}

// One incoming file. Before you own a truck, only Rick calls. opts.kind = 'car' | 'boat' | 'plane'
// forces that kind of file (playtesting).
export function makeCallJob(world, rng, state, { client = null, kind = null } = {}) {
  if (kind === 'plane' || (!kind && client === null && canFlyPlanes(state) && rng() < 0.5)) {
    const job = makePlaneCall(world.forTown?.('cedar') || world, rng, state, { client });
    if (world.forTown) job.town = 'cedar';
    return job;
  }
  const own = !!state.upgrades.ownTruck;
  let tier = 1;
  if (own) tier = state.rep >= 12 ? pick(rng, [2, 3, 3]) : state.rep >= 5 ? pick(rng, [1, 2, 2]) : pick(rng, [1, 1, 2]);
  else tier = state.rep >= 4 ? pick(rng, [1, 2]) : 1;
  if (!client) client = own ? pick(rng, ['firstState', 'firstState', 'apex', 'valley', 'valley', 'rick']) : 'rick';
  const boat = kind ? kind === 'boat' : client !== 'rick' && state.rep >= 15 && rng() < 0.4;
  // Which town the file is in (world.forTown is missing under Node, where there's just the one).
  const town = world.forTown ? pickTown(boat ? 'boat' : 'car', rng, state) : null;
  const here = town ? world.forTown(town) : world;
  // Harder car files: the address on record can be in a town the debtor has since left.
  let listed = null, listedTown = null;
  if (town && !boat && tier >= 2 && own && rng() < 0.3) {
    listedTown = pick(rng, Object.keys(TOWNS).filter((id) => id !== town));
    listed = pick(rng, world.forTown(listedTown).places.filter((p) => p.kind === 'home'));
  }
  const job = boat && here.lake
    ? generateBoatJob(here, rng, { tier: Math.min(3, tier + (rng() < 0.4 ? 1 : 0)) })
    : generateJob(here, rng, { client, tier, listed });
  if (town) job.town = town;
  if (listedTown) job.listedTown = listedTown;
  ensureTerms(job, rng);
  // Rush files: short deadline, 1.5x the usual rate.
  if (client !== 'rick' && (trustOf(state, job.client) >= 2 || state.rep >= 6) && rng() < 0.3) {
    job.rush = true;
    job.deadlineDays = job.tier >= 3 ? 2 : 1;
    job.pct = half(job.pct * 1.5);
    job.fee = feeOf(job);
  }
  // The lender only knows the address on file, so that's what the travel money goes by.
  if (town) { job.travelPay = travelPay(listedTown || town); job.fee = feeOf(job); }
  job.behind = 3 + Math.floor(rng() * 5);
  job.clue = makeClue(job, listedTown ? jobWorld(job, world) : here, rng);
  return job;
}

export function callerName(job) {
  const c = CLIENTS[job.client];
  return job.client === 'rick' ? 'Big Rick' : `${c.contact} (${c.name})`;
}

export function riskWords(job) {
  return ['', 'Routine', 'Tricky', 'Slippery'][job.tier] || 'Routine';
}

// What the caller says when you pick up. mode: ring | callback | outgoing | inPerson
export function openingLines(job, state, mode = 'ring') {
  const c = CLIENTS[job.client], v = job.vehicle, d = job.debtor;
  const days = job.deadlineDays || 3, dayWord = `${days} day${days === 1 ? '' : 's'}`;
  const L = [];
  const them = (text) => L.push({ who: 'them', text });
  if (job.client === 'rick') {
    them(mode === 'inPerson' ? `There you are. Got a file sitting on my desk.` : mode === 'outgoing' ? `Yeah, I got work. Hang on.` : `It's Rick. Got one for you.`);
    them(`${d.name}. ${v.desc}, plate ${v.plate}. ${job.behind} payments behind.`);
    const share = state.upgrades.ownTruck ? 75 : 40;
    them(`Bank's paying ${pctStr(job.pct)} on a ${money(job.value)} car. That's ${money(job.fee)}, and you get your ${share}%. Need it on my lot in ${dayWord}.`);
  } else {
    const hello = { ring: `${c.contact}, ${c.role} at ${c.name}. You got a minute? I've got a file for you.`,
      callback: `${c.contact} here. Thanks for getting back to me. That file's still open.`,
      outgoing: `${c.contact}. Funny, I was just about to call you.` }[mode] || `${c.contact} at ${c.name}.`;
    them(hello);
    if (job.kind === 'plane') {
      them(`${v.desc}. Tail number ${v.tail}. Registered owner is ${d.name}, ${job.behind} months behind on the note.`);
      const why = { rush: "it's a rush job", crossBorder: 'it keeps crossing the border', dangerous: 'the owner has a temper and a shotgun' };
      if (job.premiums?.length) them(`The rate's up because ${job.premiums.map((k) => why[k]).join(', and ')}.`);
      them(`It's worth about ${money(job.value)} to us. We pay ${pctStr(job.pct)}. That's ${money(job.fee)} when it's on our ramp, within ${dayWord}. Travel's on you, same as always.`);
    } else if (job.kind === 'boat') them(`${v.desc}. Hull ID ${v.plate}. Owner's ${d.name}, ${job.behind} months behind on the note.`);
    else them(`${d.name}. ${v.desc}, plate ${v.plate}. ${job.behind} payments behind and not picking up.`);
    if (job.kind !== 'plane') them(`${job.rush ? 'This one is hot. The board is asking about it. ' : ''}It's worth about ${money(job.value)} to us. We pay ${pctStr(job.pct)}. That's ${money(job.fee)} if it's on our lot within ${dayWord}.`);
  }
  const away = job.listedTown || job.town;
  if (away && state.town && away !== state.town) {
    const where = job.kind === 'plane' ? "It's based over in" : job.kind === 'boat' ? "It's kept over in" : 'The address is over in';
    them(`${where} ${TOWNS[away].name}, ${tripBetween(state.town, away).min} minutes down Highway 9.${job.travelPay && away !== HOME_TOWN ? ` There's ${money(job.travelPay)} in that fee for the drive.` : ''}`);
  }
  if (job.clue) them(job.clue.text);
  return L;
}

// Push back once. ask: pct1 | pct2 | day | expenses | rickCut. Mutates the job's terms on success.
// 'expenses': instead of a higher %, ask the lender to advance the travel money and cover expenses (sets job.expenses;
// prep.settleExpenses squares it up at the end). Lenders like this better than a higher rate.
export function negotiate(job, state, ask, rng) {
  const c = CLIENTS[job.client];
  if (ask === 'rickCut') {
    return { result: 'firm', you: `Any chance I get a bigger cut on this one?`,
      them: state.upgrades.ownTruck ? `You keep 75 already. That's me being nice.` : `Bigger cut? Buy your own truck. Then we'll talk.` };
  }
  const trust = trustOf(state, job.client);
  const base = 0.38 + 0.07 * trust + Math.min(0.15, state.rep * 0.006) + (job.rush ? 0.15 : 0) - c.tough;
  const r = rng();
  job.negotiated = true;
  if (ask === 'day') {
    const you = `I can do it, but I need one more day.`;
    if (r < base + 0.25 - (job.rush ? 0.4 : 0)) {
      job.deadlineDays = (job.deadlineDays || 3) + 1;
      return { result: 'yes', you, them: pick(rng, [`Fine. ${job.deadlineDays} days. Don't make me regret it.`, `I can live with that. You've got ${job.deadlineDays} days.`]) };
    }
    return { result: 'firm', you, them: job.rush ? `It's a rush file. The deadline is the deadline.` : `Deadline's set by people above me. Take it or leave it.` };
  }
  if (ask === 'expenses') {
    const est = Math.max(300, Math.round(tripEstimate(job).total / 50) * 50);
    const you = `Keep the rate. But I want my travel covered, and ${money(est)} up front for the tickets.`;
    if (r < base + 0.15) {
      job.expenses = { covered: true, cap: est, advance: est };
      return { result: 'yes', you, them: `Fair enough. ${money(est)} goes out today. That's the travel budget: keep your receipts, and not a dollar over.` };
    }
    if (r < base + 0.45) {
      job.expenses = { covered: true, cap: Math.round(est * 0.6 / 50) * 50, advance: 0 };
      return { result: 'middle', you, them: `No advance. But send me receipts and we'll cover up to ${money(job.expenses.cap)} when it's on our ramp.` };
    }
    return { result: 'firm', you, them: `Expenses are the agent's problem. That's what the ${pctStr(job.pct)} is for.` };
  }
  const bump = ask === 'pct2' ? 2 : 1, want = job.pct + bump;
  const you = ask === 'pct2' ? `For this one? I need ${pctStr(want)}. Nobody else is going to touch it for less.` : `Can you do ${pctStr(want)}? It's not going to be an easy one.`;
  const p = ask === 'pct2' ? base - 0.2 : base;
  if (r < p) {
    job.pct = want; job.fee = feeOf(job); job.pushed = true;
    return { result: 'yes', you, them: pick(rng, [`...Fine. ${pctStr(job.pct)}. ${money(job.fee)}. Get it done.`, `You drive a hard bargain. ${pctStr(job.pct)} it is.`, `All right, ${pctStr(job.pct)}. But I want it on time.`]) };
  }
  if (r < p + 0.3) {
    job.pct = half(job.pct + bump / 2); job.fee = feeOf(job); job.pushed = true;
    return { result: 'middle', you, them: `I can't do ${pctStr(want)}. I can do ${pctStr(job.pct)}. That's ${money(job.fee)}, final offer.` };
  }
  if (ask === 'pct2' && trust < 2 && r > 0.82) {
    return { result: 'walk', you, them: `You know what? I've got three other agents who'll take it at ${pctStr(job.pct)}. Forget it.` };
  }
  return { result: 'firm', you, them: pick(rng, [`${pctStr(job.pct)} is what we pay. Take it or leave it.`, `No can do. ${pctStr(job.pct)}, same as everybody.`, `Budget's set. ${pctStr(job.pct)}.`]) };
}

export { money, pctStr };
