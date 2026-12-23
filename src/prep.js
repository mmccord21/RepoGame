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

// ---- Planes (Phase C) ----
// Plane-only kit. Kept out of KIT so the car/boat Shop and Toolbox don't change until planes unlock;
// use kitInfo(id) to look up any tool, KIT or PLANE_KIT. Planes also use the jump pack, bolt cutters and lockout kit.
export const PLANE_KIT = {
  towBar: { name: 'Aircraft tow bar', price: 180, plane: true, desc: 'Clips to the nose or tail wheel. Pull a plane out of a hangar by hand, quietly, without starting it inside.' },
  tireInflator: { name: 'Tire inflator', price: 90, plane: true, desc: 'Twelve-volt pump. A soft tire is taxiable after ten minutes. A shredded one is not.' },
  masterKeys: { name: 'Master key ring', price: 350, plane: true, desc: 'The handful of ignition and door keys that fit most older light planes.' },
};
export const kitInfo = (id) => KIT[id] || PLANE_KIT[id];

// Who you call when kit won't do it. Plane PROBLEMS point at these; the numbers are the call-out price.
export const SPECIALISTS = {
  mechanic: { who: 'A&P mechanic', cost: 300, hours: 2, desc: 'Licensed aircraft mechanic. Batteries, tires, re-keying, and the sign-off a ferry permit needs.' },
  locksmith: { who: 'Aircraft locksmith', cost: 350, hours: 2, desc: 'Cuts ignition and door keys from the lock. Also opens offices and key cabinets.' },
  groundPower: { who: 'FBO ground power cart', cost: 85, hours: 0.5, exposes: true, desc: 'The line crew rolls a power cart over. Cheap, but now the FBO has seen you at the plane.' },
  fuelTruck: { who: 'FBO fuel truck', cost: 320, hours: 0.5, exposes: true, desc: 'About forty gallons of avgas, delivered to the plane. The FBO writes the tail number on the ticket.' },
  lineTug: { who: 'FBO line tug', cost: 60, hours: 0.5, exposes: true, desc: 'A tug pulls it out of the hangar for you.' },
  ferryPermit: { who: 'Ferry permit', cost: 450, hours: 24, desc: "A special flight permit: a mechanic inspects it, signs that it's safe for one flight, and the paperwork takes a day. Direct flight, daylight only." },
  truckHaul: { who: 'Aircraft trucking crew', cost: 0, hours: 10, desc: 'Wings off, onto a flatbed, wings back on at the other end. Legal and slow. The price depends on the plane.' },
};
const spec = (id, done, extra = {}) => ({ ...SPECIALISTS[id], id, done, ...extra });
// Trucking a plane, by type (wings off, flatbed, reassembly).
export const TRUCK_COST = { trainer: 3800, taildragger: 4200, highWing: 5200, lowWing: 6500, bush: 5600, biplane: 4600 };

Object.assign(PROBLEMS, {
  keysOffice: { kind: 'plane', label: 'Keys in the hangar office', see: 'No keys in the plane. There is a key cabinet on the hangar office wall, and the office is locked.',
    kit: ['slimJim', 'masterKeys'], kitTime: 2, kitNoise: 1.0, kitVerb: 'get the keys out of the office',
    bruteTime: 3, bruteNoise: 1.5, bruteVerb: 'force the office door',
    pro: spec('locksmith', 'Office open, keys in hand.', { cost: 175, hours: 1 }) },
  keysFbo: { kind: 'plane', label: 'Keys left with the FBO', see: 'The keys are on a tagged hook behind the FBO desk. Someone has to hand them over.',
    kit: ['masterKeys'], kitTime: 2.5, kitNoise: 1.0, kitVerb: 'try the master key ring',
    blocks: true, bruteVerb: 'it will not start without a key',
    talk: { chance: 0.45, verb: "ask the desk for them as the owner's mechanic", fail: 'The desk calls the owner.' },
    pro: spec('mechanic', 'Mechanic re-keyed the ignition and the doors.') },
  keysMissing: { kind: 'plane', label: 'No keys anywhere', see: 'Not in the plane, not in the hangar. The owner has them, or they are gone.',
    kit: ['masterKeys'], kitTime: 3, kitNoise: 1.0, kitVerb: 'work through the master key ring',
    blocks: true, bruteVerb: 'it will not start without a key',
    pro: spec('locksmith', 'Locksmith cut a new ignition key.') },
  planeBattery: { kind: 'plane', label: 'Dead battery', see: 'Master switch on, panel dark. The battery is flat.',
    kit: ['jumpPack'], kitTime: 2, kitNoise: 1.0, kitVerb: 'jump it from the pack',
    blocks: true, bruteVerb: 'it will not turn over',
    pro: spec('groundPower', 'Ground power plugged in. The prop turns.'),
    pros: [spec('groundPower', 'Ground power plugged in. The prop turns.'), spec('mechanic', 'New battery in.', { cost: 420 })] },
  planeFuel: { kind: 'plane', label: 'Low fuel', see: "Tanks show about a quarter. Not enough to reach the bank's field with a reserve.",
    kit: [], fuelStop: true, bruteVerb: 'plan a fuel stop on the way (more exposure)',
    pro: spec('fuelTruck', 'Tanks full.') },
  planeFlat: { kind: 'plane', label: 'Flat main tire', see: 'The left main tire is sitting on the rim. It cannot taxi like this.',
    kit: ['tireInflator'], kitTime: 2, kitNoise: 1.05, kitVerb: 'pump the tire up',
    blocks: true, bruteVerb: 'it cannot taxi on the rim',
    pro: spec('mechanic', 'New tube in. It rolls.', { cost: 260 }) },
  propChain: { kind: 'plane', label: 'Padlocked prop chain', see: 'A chain runs through the propeller and around the gear leg, padlocked.',
    kit: ['boltCutters'], kitTime: 1.5, kitNoise: 1.1, kitVerb: 'cut the prop chain',
    blocks: true, bruteVerb: 'the prop will not turn',
    pro: spec('locksmith', 'Chain is off.', { cost: 140, hours: 1 }) },
  hangared: { kind: 'plane', label: 'Shut in the hangar', see: 'Nose-in behind closed hangar doors. It has to come out before you can start it.',
    kit: ['towBar'], kitTime: 2, kitNoise: 1.0, kitVerb: 'tow it out by hand',
    bruteTime: 4, bruteNoise: 1.3, bruteVerb: 'push it out by the struts',
    pro: spec('lineTug', 'Out on the ramp.') },
  logbooks: { kind: 'plane', label: 'Logbooks missing', see: "No logbooks in the plane or the office. Without them nobody can show it's airworthy.",
    kit: [], legal: true, bruteVerb: 'fly it without paperwork (illegal)',
    pro: spec('ferryPermit', 'Ferry permit issued. One direct flight, daylight only.') },
  inspection: { kind: 'plane', label: 'Annual inspection expired', see: 'The last annual sign-off is over a year old. It is not legal to fly.',
    kit: [], legal: true, bruteVerb: 'fly it out of annual (illegal)',
    pro: spec('ferryPermit', 'Ferry permit issued. One direct flight, daylight only.') },
});

// Travel (DESIGN §8). Planes are rarely where you live: charter out to the field, rent a car, sleep near it.
// Priced so that a wrong call hurts: one trip is a large slice of a single-engine fee.
// Costs are tagged 'travel' so a lender who agreed to cover expenses can pay them back.
export const TRAVEL = {
  airfare: { label: 'Charter flight', by: { regional: [1800, 2600], long: [2800, 4000], border: [3600, 5000] } },
  rental: { label: 'Rental car', perDay: [120, 180] },
  hotel: { label: 'Hotel', perNight: [180, 280] },
  storage: { label: 'Storage at the field', perNight: [40, 120] },
};
const between = (rng, [a, b]) => Math.round((a + rng() * (b - a)) / 5) * 5;

export function rollTrip(job, rng) {
  const far = job.crossBorder ? 'border' : rng() < 0.45 + 0.1 * (job.tier || 1) ? 'long' : 'regional';
  job.trip = {
    distance: far,
    airfare: between(rng, TRAVEL.airfare.by[far]),
    rentalPerDay: between(rng, TRAVEL.rental.perDay),
    hotelPerNight: between(rng, TRAVEL.hotel.perNight),
    storagePerNight: between(rng, TRAVEL.storage.perNight),
    estNights: far === 'regional' ? 1 : 2,
  };
  return job.trip;
}

// The case file's travel estimate (what the call screen can quote, and what an advance is based on).
export function tripEstimate(job) {
  const t = job.trip;
  if (!t) return { lines: [], total: 0 };
  const n = t.estNights;
  const lines = [
    { label: TRAVEL.airfare.label, amt: t.airfare },
    { label: `${TRAVEL.rental.label} (${n + 1} days)`, amt: t.rentalPerDay * (n + 1) },
    { label: `${TRAVEL.hotel.label} (${n} night${n === 1 ? '' : 's'})`, amt: t.hotelPerNight * n },
  ];
  return { lines, total: lines.reduce((a, l) => a + l.amt, 0) };
}

// Charge one travel item to the case. what: airfare | rental | hotel | storage. n = days/nights. Returns the amount.
export function chargeTravel(job, what, n = 1) {
  const t = job.trip || {}, L = TRAVEL[what].label;
  const amt = { airfare: t.airfare, rental: (t.rentalPerDay || 0) * n, hotel: (t.hotelPerNight || 0) * n, storage: (t.storagePerNight || 0) * n }[what] || 0;
  addCost(job, L, amt, 'travel');
  return amt;
}

// Expenses the lender agreed to cover (see calls.js negotiate 'expenses'). advance = cash paid when you took the file.
// due > 0: lender owes you at settlement. due < 0: you hand back the unspent advance.
export function settleExpenses(job) {
  const travel = (job.costs || []).filter((c) => c.tag === 'travel').reduce((a, c) => a + c.amt, 0);
  const e = job.expenses;
  if (!e?.covered) return { travel, covered: 0, advance: 0, due: 0 };
  const covered = Math.min(travel, e.cap ?? Infinity);
  return { travel, covered, advance: e.advance || 0, due: covered - (e.advance || 0) };
}

function rollPlaneCase(job, rng) {
  const t = job.tier || 1, c = {}, P = (job.plane ||= {});
  // Mechanic's lien first: a plane in a repair shop is parked in the shop's hangar. It sits there, so there's
  // no window to work out: kept uncommon.
  const lien = rng() < 0.08 + 0.04 * t;
  P.parked = lien ? 'shop' : rng() < 0.55 ? 'hangar' : 'tiedown';
  const indoors = P.parked !== 'tiedown';
  // Where the keys are.
  const kr = rng();
  P.keys = kr < 0.4 - 0.05 * t ? 'inPlane' : kr < 0.65 - 0.03 * t ? (indoors ? 'office' : 'fbo') : kr < 0.85 ? 'fbo' : 'missing';
  if (P.keys === 'office') c.keysOffice = true;
  if (P.keys === 'fbo') c.keysFbo = true;
  if (P.keys === 'missing') c.keysMissing = true;
  if (rng() < 0.3 + 0.05 * t) c.planeBattery = true;
  if (rng() < 0.4) c.planeFuel = true;
  if (rng() < 0.1 + 0.04 * t) c.planeFlat = true;
  if (rng() < (indoors ? 0.1 : 0.35)) c.propChain = true;
  if (P.parked === 'hangar') c.hangared = true;
  if (rng() < 0.1 + 0.06 * t) c.logbooks = true;
  if (rng() < 0.12 + 0.05 * t) c.inspection = true;
  // Hidden things only the pre-flight walk-around finds (see PREFLIGHT).
  P.hidden = { pitotCover: rng() < 0.75, water: rng() < 0.15, capLoose: rng() < 0.15, oilLow: rng() < 0.15 };
  job.cond = c;
  job.fixed ||= {};
  job.inspected = false;
  const tw = {};
  if (rng() < 0.65) tw.property = pick(rng, ['two headsets and a flight bag', 'a set of golf clubs and a cooler', 'fishing rods, a tackle box and a tent', 'a laptop bag and a box of business files', 'a dog bed, a leash and a bag of kibble']);
  if (rng() < 0.05 + 0.05 * t) tw.contraband = pick(rng, ['two duffel bags of cash in the baggage compartment', 'taped bricks behind the rear seat panel']);
  if (rng() < 0.05) tw.pet = pick(rng, ['a sleepy old Labrador', 'a cat in a carrier', 'a parrot in a travel cage']);
  if (lien) {
    const amt = Math.round(Math.min(22000, Math.max(4000, job.value * (0.04 + rng() * 0.08))) / 100) * 100;
    tw.lien = { shop: pick(rng, ['Hadley Aero Repair', 'Two Rivers Aviation Service', 'Kettle Creek Avionics', 'Southfield Prop & Engine']), amt };
  }
  job.twists = tw;
  job.costs ||= [];
  if (!job.trip) rollTrip(job, rng);
  return job;
}

// ---- Pre-flight checklist (data for the Wave 2 walk-around minigame and the flight model) ----
// zone: where on the plane you stand. when: which planes the item applies to (see WHEN).
// skip: what happens if you don't do it. effect = flag for the flight model, phase = when it bites,
// if = only when this hidden fact is true (otherwise skipping costs nothing, this time).
// severity: noise (people notice) | stop (can't go until you fix it) | hard (flyable, scary) | crash (likely wreck).
export const PREFLIGHT = [
  { id: 'gustLock', zone: 'cockpit', label: 'Control lock out', what: 'Pull the pin that locks the yoke for parking.',
    skip: { effect: 'controlsLocked', phase: 'takeoff', severity: 'crash', text: "At rotation speed the yoke won't come back. Abort now or run off the end." } },
  { id: 'fuelQty', zone: 'cockpit', label: 'Fuel quantity', what: 'Check both tanks by eye, not just the gauges.',
    skip: { effect: 'fuelSurprise', phase: 'cruise', if: 'lowFuel', severity: 'hard', text: 'The low-fuel light comes on halfway there.' } },
  { id: 'propChain', zone: 'nose', label: 'Prop chain off', what: 'Cut or unlock the chain through the propeller.', when: 'propChain',
    skip: { effect: 'propChained', phase: 'start', severity: 'stop', text: 'The starter grinds against the chain and something bends.' } },
  { id: 'towBar', zone: 'nose', label: 'Tow bar removed', what: 'Unclip the tow bar from the nose wheel.', when: 'towed',
    skip: { effect: 'towBarOn', phase: 'start', severity: 'crash', text: 'The prop hits the tow bar the moment it fires.' } },
  { id: 'oil', zone: 'nose', label: 'Oil level', what: 'Pull the dipstick. Six quarts minimum.',
    skip: { effect: 'oilPressure', phase: 'cruise', if: 'oilLow', severity: 'hard', text: 'Oil pressure flickers, then drops. Land soon.' } },
  { id: 'chocks', zone: 'nose', label: 'Chocks pulled', what: 'Pull the wheel chocks.',
    skip: { effect: 'chocked', phase: 'taxi', severity: 'noise', text: 'It takes a roar of power to hop the chocks. Everyone on the field looks up.' } },
  { id: 'tieLeft', zone: 'leftWing', label: 'Left wing tie-down', what: 'Untie the rope under the left wing.', when: 'tiedown',
    skip: { effect: 'anchored', phase: 'taxi', severity: 'stop', text: 'The plane slews toward the tied wing and stops. Shut down and untie it.' } },
  { id: 'pitot', zone: 'leftWing', label: 'Pitot cover off', what: 'Pull the red-flagged cover off the pitot tube.', when: 'pitotCover',
    skip: { effect: 'noAirspeed', phase: 'takeoff', severity: 'hard', text: 'The airspeed needle stays on zero. Fly by pitch and power, or abort.' } },
  { id: 'sumpLeft', zone: 'leftWing', label: 'Sump left tank', what: 'Drain a cup of fuel and look for water.',
    skip: { effect: 'engineStumble', phase: 'takeoff', if: 'water', severity: 'hard', text: 'The engine coughs at full power on the climb-out.' } },
  { id: 'capLeft', zone: 'leftWing', label: 'Fuel cap tight', what: 'Check the fuel cap is on and locked.',
    skip: { effect: 'fuelSiphon', phase: 'cruise', if: 'capLoose', severity: 'hard', text: 'Fuel is streaming off the wing. Burn just doubled.' } },
  { id: 'tieTail', zone: 'tail', label: 'Tail tie-down', what: 'Untie the rope at the tail.', when: 'tiedown',
    skip: { effect: 'anchored', phase: 'taxi', severity: 'stop', text: 'It strains against the tail rope and will not move.' } },
  { id: 'tieRight', zone: 'rightWing', label: 'Right wing tie-down', what: 'Untie the rope under the right wing.', when: 'tiedown',
    skip: { effect: 'anchored', phase: 'taxi', severity: 'stop', text: 'The plane slews toward the tied wing and stops. Shut down and untie it.' } },
  { id: 'tires', zone: 'rightWing', label: 'Tires and brakes', what: 'Look at both mains and the nose tire.',
    skip: { effect: 'flatTire', phase: 'taxi', if: 'flat', severity: 'stop', text: 'It pulls hard to one side and grinds to a halt on the rim.' } },
];
// Flags the flight model reads. Any it doesn't know yet it can ignore.
export const PREFLIGHT_EFFECTS = {
  controlsLocked: 'Pitch control stuck: cannot rotate.',
  noAirspeed: 'Airspeed indicator reads zero (stall warning still works).',
  anchored: 'Plane cannot move; strong yaw toward the tied side under power.',
  chocked: 'Needs a burst of power to roll (noise spike).',
  propChained: 'Engine will not start; prop damaged.',
  towBarOn: 'Prop strike on start.',
  engineStumble: 'Power drops in surges at full throttle for the first minute.',
  fuelSiphon: 'Fuel burn x2.',
  fuelSurprise: 'Fuel is lower than you planned; low-fuel warning mid-flight.',
  oilPressure: 'Oil pressure warning during cruise; engine fails if ignored too long.',
  flatTire: 'Cannot taxi.',
};
const WHEN = {
  tiedown: (job) => job.plane?.parked === 'tiedown',
  propChain: (job) => !!job.cond?.propChain && !job.fixed?.propChain,   // prep may have cut it already
  towed: (job) => !!job.plane?.towed,
  pitotCover: (job) => !!job.plane?.hidden?.pitotCover,
};
const IF = {
  lowFuel: (job) => !!job.cond?.planeFuel && !job.fixed?.planeFuel,
  flat: (job) => !!job.cond?.planeFlat && !job.fixed?.planeFlat,
  water: (job) => !!job.plane?.hidden?.water,
  capLoose: (job) => !!job.plane?.hidden?.capLoose,
  oilLow: (job) => !!job.plane?.hidden?.oilLow,
};
// The walk-around for this plane, in order.
export const preflightFor = (job) => PREFLIGHT.filter((i) => !i.when || WHEN[i.when](job));
// After the walk-around: which skipped items actually bite, and the flags for the flight model.
export function preflightResult(job, doneIds) {
  const done = new Set(doneIds), events = [], effects = {};
  for (const i of preflightFor(job)) {
    if (done.has(i.id)) continue;
    if (i.skip.if && !IF[i.skip.if](job)) continue;
    effects[i.skip.effect] = true;
    events.push({ id: i.id, ...i.skip });
  }
  return { effects, events };
}

// Roll the hidden condition sheet and surprises. Idempotent.
export function rollCase(job, rng) {
  if (job.cond) return job;
  if (job.kind === 'plane') return rollPlaneCase(job, rng);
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
  let blocked = null, slow = false, fuelStop = false;
  const legal = [];
  for (const k of openProblems(job)) {
    const p = PROBLEMS[k];
    const tool = p.kit.find((id) => carrying(s, id));
    if (tool) { time += p.kitTime; noise *= p.kitNoise; steps.push(p.kitVerb); used.push({ problem: k, tool }); }
    else if (p.legal) legal.push(k);
    else if (p.fuelStop) fuelStop = true;
    else if (p.blocks) blocked = p;
    else if (p.slow) slow = true;
    else { time += p.bruteTime; noise *= p.bruteNoise; steps.push(p.bruteVerb); }
  }
  // Planes only: legal = paperwork problems still open (see the 'paperwork' twist), fuelStop = must stop for fuel.
  return { time, noise, steps, used, blocked, slow, fuelStop, legal };
}

// Planes: mark what the kit handled (cars and boats do this inline in main.js). Towing it out puts a tow bar on the checklist.
export function applyPrep(job, plan) {
  for (const u of plan.used) {
    job.fixed[u.problem] = true;
    if (u.tool === 'towBar') (job.plane ||= {}).towed = true;
  }
}

// tag (optional): 'travel' marks costs a lender may reimburse (settleExpenses).
export function addCost(job, label, amt, tag) {
  if (!amt) return;
  job.costs ||= [];
  const row = job.costs.find((c) => c.label === label);
  if (row) row.amt += amt; else job.costs.push(tag ? { label, amt, tag } : { label, amt });
}
export const costTotal = (job) => (job.costs || []).reduce((a, c) => a + c.amt, 0);
// Truck fuel attributed to this case (same $1.60/km as the nightly books; Rick pays when it's his truck).
export const caseFuel = (job, s) => (s.upgrades.ownTruck ? Math.round((job.odo || 0) / 1000 * 1.6) : 0);

// The surprises waiting at the yard, as decisions. Each option has an effect the game applies.
export function twistChoices(job, { trust = 0 } = {}) {   // trust: lender trust, only used by plane checks
  const out = [], tw = job.twists || {}, d = job.debtor, who = job.client === 'rick' ? 'Rick' : 'the lender';
  const what = job.kind === 'boat' ? 'boat' : job.kind === 'plane' ? 'plane' : 'car';
  if (job.kind === 'plane') out.push(...planeChoices(job, trust));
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

// ---- Plane decisions: mechanic's lien and missing paperwork ----
// Same option shape as the yard twists, plus (all optional):
//   days: whole days lost waiting · travel: { hotel, storage, rental } extra nights/days charged as travel
//   fix: problem keys this settles · fixAs: value stored in job.fixed (default true; 'ignored' = you chose to live with it)
//   extract: 'ferry' | 'truck' | 'fly' (how the plane leaves) · spooked: owner awareness added
//   check: { chance, pass: {...}, fail: {...} } a social roll; the chosen branch is merged over the option
// Apply plane options with resolveOption(), which charges the case and returns what the game still has to apply.
function planeChoices(job, trust = 0) {
  const out = [], tw = job.twists || {}, d = job.debtor, s = trust;
  if (tw.lien) {
    const { shop, amt } = tw.lien, $ = (n) => `$${n.toLocaleString()}`, deal = Math.round(amt * 0.55 / 100) * 100;
    const keys = job.cond?.keysOffice ? ['keysOffice'] : [];
    out.push({ id: 'lien', title: "Mechanic's lien",
      text: `The plane is in ${shop}'s hangar, and the shop says ${d.first} owes ${$(amt)} for an engine job. They have a lien. It doesn't leave until somebody pays.`,
      options: [
        { label: `Pay the lien (${$(amt)})`, cost: amt, costLabel: "Mechanic's lien", fix: keys, note: `Paid ${shop}'s ${$(amt)} lien. They handed over the plane${keys.length ? ' and the keys' : ''}.` },
        { label: 'Negotiate (talk them down)', check: { chance: Math.min(0.8, 0.4 + 0.05 * s),
          pass: { cost: deal, costLabel: "Mechanic's lien", fix: keys, note: `Talked ${shop} down to ${$(deal)} on a ${$(amt)} lien. Cash today beats chasing ${d.first}.` },
          fail: { cost: amt, costLabel: "Mechanic's lien", hours: 2, spooked: 1, fix: keys, note: `${shop} wouldn't budge, and called ${d.first} while you argued. Paid the full ${$(amt)}.` } } },
        { label: 'Call the lender to pay it (+1 day, trust −1)', days: 1, trust: -1, travel: { hotel: 1, storage: 1, rental: 1 },
          note: `The lender wired ${shop} the ${$(amt)} after a day of phone calls. They weren't happy about it.` },
      ] });
  }
  const legal = ['logbooks', 'inspection'].filter((k) => job.cond?.[k] && !job.fixed?.[k]);
  if (legal.length) {
    const why = legal.map((k) => PROBLEMS[k].label.toLowerCase()).join(' and ');
    const truck = TRUCK_COST[job.vehicle?.model] || 5000;
    out.push({ id: 'paperwork', title: 'Not legal to fly',
      text: `${why[0].toUpperCase() + why.slice(1)}. Flying it like this is against the rules, and the bank's field has a habit of ramp checks.`,
      options: [
        { label: `Ferry permit ($${SPECIALISTS.ferryPermit.cost}, wait a day)`, cost: SPECIALISTS.ferryPermit.cost, costLabel: 'Ferry permit + sign-off',
          days: 1, travel: { hotel: 1, storage: 1, rental: 1 }, fix: legal, extract: 'ferry',
          note: 'Got a ferry permit. One direct flight, daylight only.' },
        { label: `Truck it ($${truck.toLocaleString()}, wings off)`, cost: truck, costLabel: 'Aircraft trucking', hours: 10,
          fix: [...legal, 'planeFuel', 'planeBattery', 'planeFlat'].filter((k) => job.cond?.[k]), extract: 'truck',
          note: 'Wings off, onto a flatbed. Slow, legal, expensive.' },
        { label: 'Fly it anyway', fix: legal, fixAs: 'ignored', extract: 'fly', risk: 'rampCheck',
          note: `Flew it with ${why}. If anyone checks at the other end, that's a problem.` },
      ] });
  }
  return out;
}

// Apply one option to the case: rolls any check, charges costs (and travel) to the P&L, marks fixes.
// Returns what the game applies to the player: { money (negative = spent), hours, days, rep, trust, risk, note, passed }.
export function resolveOption(job, opt, rng) {
  let o = opt, passed = null;
  if (opt.check) { passed = rng() < opt.check.chance; o = { ...opt, ...(passed ? opt.check.pass : opt.check.fail) }; }
  let spent = 0;
  if (o.cost) { addCost(job, o.costLabel || 'Expenses', o.cost); spent += o.cost; }
  for (const [what, n] of Object.entries(o.travel || {})) spent += chargeTravel(job, what, n);
  job.fixed ||= {};
  for (const k of o.fix || []) job.fixed[k] = o.fixAs || true;
  if (o.extract) (job.plane ||= {}).extract = o.extract;
  if (o.extract === 'ferry') job.plane.ferry = { direct: true, daylightOnly: true };
  if (o.spooked) job.spooked = (job.spooked || 0) + o.spooked;
  return { money: -spent, hours: o.hours || 0, days: o.days || 0, rep: o.rep || 0, trust: o.trust || 0, risk: o.risk || null, note: o.note, passed };
}
