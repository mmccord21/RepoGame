// Phase B: "will it even move?" Every asset gets a hidden condition sheet, rolled when the case
// opens and revealed when you look it over on site. Kit in the truck's toolbox, a specialist on
// the phone, or brute force (time + noise) are the three ways past each problem.
// Also: surprises found at the yard (personal property, contraband, a pet) and the job's P&L.
// Pure logic, no DOM, no three.js.

export const KIT = {
  dollies: { name: 'Wheel dollies', price: 250, desc: 'Slide them under the wheels. Takes care of flat tires and cars locked in park.' },
  slimJim: { name: 'Lockout kit', price: 120, desc: 'Get inside without breaking glass, put it in neutral. Takes care of cars locked in park.' },
  boltCutters: { name: 'Bolt cutters', price: 80, desc: 'Steering-wheel clubs, padlocked chains, dock chains.' },
  jumpPack: { name: 'Jump pack', price: 220, desc: 'A boat with a dead battery will not start without one.' },
  fuelCan: { name: 'Fuel can', price: 40, desc: 'Five gallons for a boat running on fumes. Each use costs about $30 in fuel, charged to the case.' },
};

export const kitSlots = (s) => (s.upgrades.ownTruck ? 4 : 3);

export function ensureKit(s) {
  s.kit ||= { boltCutters: true };
  s.loadout ||= Object.keys(s.kit).filter((k) => s.kit[k]).slice(0, kitSlots(s));
  s.loadout = s.loadout.filter((k) => s.kit[k]);
  return s;
}
export const carrying = (s, id) => !!s.loadout?.includes(id);

// What each problem is, how kit fixes it, and what brute force costs.
// time: seconds added to the hook / hot-wire. noise: multiplier on the noise meter while doing it.
export const PROBLEMS = {
  flat: { kind: 'car', label: 'Flat tire', see: 'Rear tire is flat to the rim.',
    kit: ['dollies'], kitTime: 1.5, kitNoise: 1.0, kitVerb: 'dollies under the flat',
    bruteTime: 3, bruteNoise: 1.3, bruteVerb: 'drag it on the rim',
    pro: { who: 'Mobile tire service', cost: 90, hours: 0.75, done: 'Tire swapped. It rolls now.' } },
  club: { kind: 'car', label: 'Steering-wheel club', see: 'A steering-wheel club is locked on.',
    kit: ['boltCutters'], kitTime: 1.5, kitNoise: 1.1, kitVerb: 'cut the club',
    bruteTime: 4, bruteNoise: 1.25, bruteVerb: 'tow it with the wheel locked',
    pro: { who: 'Locksmith', cost: 140, hours: 1, done: 'Club is off.' } },
  inPark: { kind: 'car', label: 'Locked in park (AWD)', see: 'All-wheel drive, locked and in park. It will fight the lift.',
    kit: ['dollies', 'slimJim'], kitTime: 2, kitNoise: 1.0, kitVerb: 'get it into neutral',
    bruteTime: 5, bruteNoise: 1.4, bruteVerb: 'drag it in park',
    pro: { who: 'Locksmith', cost: 160, hours: 1, done: 'Locksmith cut a key. It is in neutral.' } },
  chain: { kind: 'boat', label: 'Chained to the dock', see: 'Padlocked chain from the bow eye to the cleat.',
    kit: ['boltCutters'], kitTime: 1.5, kitNoise: 1.1, kitVerb: 'cut the chain',
    bruteTime: 5, bruteNoise: 1.3, bruteVerb: 'pry the cleat off the dock',
    pro: { who: 'Locksmith', cost: 140, hours: 1, done: 'Chain is off.' } },
  battery: { kind: 'boat', label: 'Dead battery', see: 'Battery switch is on and the gauges are dark. Dead.',
    kit: ['jumpPack'], kitTime: 2, kitNoise: 1.0, kitVerb: 'jump the battery',
    blocks: true, bruteVerb: 'it will not start',
    pro: { who: 'Marine mechanic', cost: 180, hours: 1, done: 'New battery in. She turns over.' } },
  fuel: { kind: 'boat', label: 'Low fuel', see: 'Fuel gauge is on E. It might not make the recovery ramp at speed.',
    kit: ['fuelCan'], kitTime: 1, kitNoise: 1.0, kitVerb: 'top up the tank', kitCost: 30,
    slow: true, bruteVerb: 'limp it there slowly',
    pro: { who: 'Fuel dock delivery', cost: 70, hours: 0.75, done: 'Tank topped up.' } },
};

// Roll the hidden condition sheet and surprises. Idempotent.
export function rollCase(job, rng) {
  if (job.cond) return job;
  const t = job.tier || 1, boat = job.kind === 'boat';
  const c = {};
  if (boat) {
    if (rng() < 0.3 + 0.05 * t) c.battery = true;
    if (rng() < 0.35) c.fuel = true;
    if (rng() < 0.15 + 0.1 * t) c.chain = true;
  } else {
    if (rng() < 0.12 + 0.05 * t) c.flat = true;
    if (rng() < 0.1 + 0.1 * t) c.club = true;
    if (rng() < 0.1 + 0.07 * t) c.inPark = true;
  }
  job.cond = c;
  job.fixed ||= {};
  job.inspected = false;
  const tw = {};
  if (rng() < (boat ? 0.6 : 0.45)) tw.property = boat
    ? pick(rng, ['fishing rods and a tackle box', 'a cooler, life jackets and a Bluetooth speaker', 'a cooler of beer and a set of golf clubs'])
    : pick(rng, ['a gym bag and a laptop', "a child's car seat and a stroller", 'work boots and a toolbox', 'a guitar case and some mail', 'a garage door opener and sunglasses']);
  if (rng() < 0.04 + 0.04 * t) tw.contraband = boat ? 'a waterproof bag of cash and pills in the bilge' : 'a brick of something wrapped in tape under the spare tire';
  if (!boat && rng() < 0.08) tw.pet = pick(rng, ['a scruffy terrier', 'a very nervous chihuahua', 'a cat in a carrier']);
  job.twists = tw;
  job.costs ||= [];
  return job;
}
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

// Problems still standing between you and the asset.
export const openProblems = (job) => Object.keys(job.cond || {}).filter((k) => job.cond[k] && !job.fixed?.[k]);

// How the hook (car) or hot-wire (boat) goes with what's in the toolbox right now.
export function prepPlan(job, s) {
  let time = 0, noise = 1;
  const steps = [], used = [];
  let blocked = null, slow = false;
  for (const k of openProblems(job)) {
    const p = PROBLEMS[k];
    const tool = p.kit.find((id) => carrying(s, id));
    if (tool) { time += p.kitTime; noise *= p.kitNoise; steps.push(p.kitVerb); used.push({ problem: k, tool }); }
    else if (p.blocks) blocked = p;
    else if (p.slow) slow = true;
    else { time += p.bruteTime; noise *= p.bruteNoise; steps.push(p.bruteVerb); }
  }
  return { time, noise, steps, used, blocked, slow };
}

export function addCost(job, label, amt) {
  if (!amt) return;
  job.costs ||= [];
  const row = job.costs.find((c) => c.label === label);
  if (row) row.amt += amt; else job.costs.push({ label, amt });
}
export const costTotal = (job) => (job.costs || []).reduce((a, c) => a + c.amt, 0);
// Truck fuel attributed to this case (same $1.60/km as the nightly books; Rick pays when it's his truck).
export const caseFuel = (job, s) => (s.upgrades.ownTruck ? Math.round((job.odo || 0) / 1000 * 1.6) : 0);

// The surprises waiting at the yard, as decisions. Each option has an effect the game applies.
export function twistChoices(job) {
  const out = [], tw = job.twists || {}, d = job.debtor, who = job.client === 'rick' ? 'Rick' : 'the lender';
  const what = job.kind === 'boat' ? 'boat' : 'car';
  if (tw.pet) out.push({ id: 'pet', title: 'Somebody in the back seat',
    text: `There's ${tw.pet} in the ${what}. ${d.first}'s file lists an emergency contact across town.`,
    options: [
      { label: 'Drive it to the emergency contact (+1 hr, +1 rep)', hours: 1, rep: 1, note: `Returned ${tw.pet} to ${d.first}'s emergency contact.` },
      { label: 'Call animal control ($60)', cost: 60, costLabel: 'Animal control', note: `Animal control picked up ${tw.pet}.` },
    ] });
  if (tw.property) out.push({ id: 'property', title: 'Personal property',
    text: `Inside: ${tw.property}. By law it isn't part of the repo. ${d.first} gets it back, and ${who} wants an inventory.`,
    options: [
      { label: 'Photograph, bag and inventory it (30 min)', hours: 0.5, note: `Inventoried ${tw.property}.` },
      { label: 'Toss it in a bin and move on', risk: 'complaint', note: `Skipped the inventory on ${tw.property}.` },
    ] });
  if (tw.contraband) out.push({ id: 'contraband', title: 'That is not personal property',
    text: `Doing the inventory you find ${tw.contraband}. Somebody is going to want that back.`,
    options: [
      { label: 'Call the police and wait (+2 hrs, +1 rep, +1 trust)', hours: 2, rep: 1, trust: 1, note: `Turned over contraband to police.` },
      { label: 'Put it back and say nothing', risk: 'visitors', note: `Found contraband and said nothing.` },
    ] });
  return out;
}
