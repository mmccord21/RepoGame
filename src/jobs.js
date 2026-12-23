// Job generation and the recon/clue system.
// A job has a hidden "truth" (where the debtor's vehicle is at each hour of the day)
// and a set of leads the player uncovers by knocking on doors and asking around.

import { CAR_MODELS, CAR_COLORS } from './models.js';
import { trustOf, trustMultiplier } from './company.js';
import { TOWNS, HOME_TOWN } from './towns.js';

const FIRST = ['Darrell', 'Kyle', 'Tanya', 'Brent', 'Marcus', 'Shawna', 'Travis', 'Dale', 'Crystal', 'Wade',
  'Lonnie', 'Brandy', 'Curtis', 'Renee', 'Duane', 'Tiffany', 'Cody', 'Rhonda', 'Jared', 'Misty'];
const LAST = ['Pruitt', 'Haskins', 'Boone', 'McCrae', 'Tolliver', 'Dunbar', 'Sizemore', 'Varner', 'Whitlock',
  'Gentry', 'Kimble', 'Royce', 'Stubbs', 'Lacey', 'Purcell', 'Mabry', 'Coker', 'Fenwick'];

export const CLIENTS = {
  rick: { name: 'Big Rick', blurb: 'Side work from Rick. He keeps 60% — his truck, his contracts.', contact: 'Big Rick', role: 'owner', pct: [4, 6], tough: 0 },
  firstState: { name: 'First State Credit Union', blurb: 'Direct contract.', contact: 'Gloria Pham', role: 'recovery desk', pct: [4, 5], tough: 0 },
  apex: { name: 'Apex Auto Finance', blurb: 'Subprime lender. Pays well, debtors are slippery.', contact: 'Trent Vickers', role: 'collections manager', pct: [5, 7], tough: 0.2 },
  valley: { name: 'Valley Title Loans', blurb: 'Direct contract.', contact: 'Bobby Ray Sutton', role: 'owner', pct: [4.5, 6], tough: 0.1 },
  lakeshore: { name: 'Lakeshore Marine Credit', blurb: 'Boat loans. Big fees — boats live at the marina, behind locked gates and nosy neighbors.', contact: 'Maureen Kessler', role: 'marine recovery', pct: [8, 12], tough: 0.1 },
  // Plane lenders. pct here is the band for single-engine pistons; PLANE_CLASSES lowers it for bigger iron.
  gulfAir: { name: 'Gulf Coast Aviation Credit', blurb: 'Aircraft loans across the South. Fair, slow to pay expenses.', contact: 'Dwight Ambler', role: 'aviation recovery', pct: [7, 10], tough: 0.1, plane: true },
  prairieAir: { name: 'Prairie Sky Finance', blurb: 'Small lender, older planes, owners who know every mechanic in the county.', contact: 'Lorna Quist', role: 'special assets', pct: [7, 10], tough: 0.15, plane: true },
};
export const PLANE_CLIENTS = Object.keys(CLIENTS).filter((k) => CLIENTS[k].plane);

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const he = (d) => (d.gender === 'f' ? 'she' : 'he');
const He = (d) => (d.gender === 'f' ? 'She' : 'He');
const his = (d) => (d.gender === 'f' ? 'her' : 'his');
const him = (d) => (d.gender === 'f' ? 'her' : 'him');
export const pronouns = (d) => ({ he: he(d), He: He(d), his: his(d), him: him(d), His: his(d)[0].toUpperCase() + his(d).slice(1) });

// ---- Case board facts: what you know about each place, and when the vehicle should be there ----
// learn() records a place's role and (optionally) the hours the vehicle sits there, from the hidden schedule.
export function learn(job, placeId, role, withHours = false) {
  if (!placeId) return;
  job.roles ||= {};
  job.windows ||= [];
  job.roles[placeId] = role;
  if (withHours && !job.windows.some((w) => w.place === placeId)) {
    const s = job.schedule?.find((x) => x.place === placeId);
    if (s) job.windows.push({ place: placeId, from: s.from, to: s.to, role });
  }
}
// A time-stamped sighting for the board.
export function sighting(job, day, hours, placeId, text) {
  job.sightings ||= [];
  const last = job.sightings[job.sightings.length - 1];
  if (last && last.place === placeId && last.text === text && Math.abs((day * 24 + hours) - (last.day * 24 + last.hours)) < 1) return;
  job.sightings.push({ day, hours, place: placeId, text });
}

export const BOAT_TYPES = {
  bass: { label: 'bass boat', fee: 1400, maxSpeed: 16 },
  bowrider: { label: 'bowrider', fee: 1800, maxSpeed: 17 },
  pontoon: { label: 'pontoon boat', fee: 1500, maxSpeed: 10 },
  cruiser: { label: 'cabin cruiser', fee: 3400, maxSpeed: 12 },
};
export const BOAT_NAMES = ['KNOT PAID FOR', 'REEL ESTATE', 'SEAS THE DAY', 'LIQUID ASSETS', 'LOAN SHARK', 'SECOND MORTGAGE',
  'FIN-ANCED', 'OVERDUE', 'BANKS CLOSED', 'NO WAKE NO PAY', 'SHORE THING', 'AQUA DEBT', 'KNOTTY BUOY', 'BOW DOWN',
  'NAUTI BUOY', 'SALTY DOG', 'THE OTHER WOMAN', 'HULL OF A TIME', 'MISS BEHAVIN', 'WET DREAMER', 'PIER PRESSURE',
  'ANCHOR MANAGEMENT', 'SEA YOU LATER', 'LATE PAYMENT', 'CREDIT LINE', 'BAIT & SWITCH', 'IOU', 'DOCK HOLIDAY'];

export function makeHullId(rng) {
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ', n = () => Math.floor(rng() * 10);
  return `TN ${n()}${n()}${n()}${n()} ${pick(rng, L)}${pick(rng, L)}`;
}

// Boat repo: the boat sits in a marina slip. Recon finds which marina, then which slip.
export function generateBoatJob(world, rng, { tier = 1 } = {}) {
  const job = generateJob(world, rng, { client: 'lakeshore', tier });
  const types = tier >= 3 ? ['cruiser', 'cruiser', 'bowrider'] : tier === 2 ? ['bowrider', 'pontoon', 'bass', 'cruiser'] : ['bass', 'pontoon', 'bowrider'];
  const model = pick(rng, types);
  const color = pick(rng, [{ name: 'White', hex: 0xf2f2ee }, { name: 'Navy', hex: 0x1d2c52 }, { name: 'Red', hex: 0xb3261e }, { name: 'Silver', hex: 0xb8bcc2 }, { name: 'Black', hex: 0x1a1a1a }, { name: 'Teal', hex: 0x1f7f7a }]);
  const name = pick(rng, BOAT_NAMES);
  const slips = world.lake?.slips || [];
  job.kind = 'boat';
  job.vehicle = { boat: true, model, color: color.hex, colorName: color.name, year: job.vehicle.year, name,
    plate: makeHullId(rng), desc: `${color.name} ${job.vehicle.year} ${BOAT_TYPES[model].label} "${name}"` };
  job.slipIdx = slips.length ? Math.floor(rng() * slips.length) : 0;
  job.slipKnown = false;
  job.fee = Math.round(BOAT_TYPES[model].fee * (1 + (tier - 1) * 0.3) * (0.9 + rng() * 0.3) / 50) * 50;
  job.leads = [job.places.listedHome];
  job.roles = {}; job.windows = [];
  learn(job, job.places.listedHome, 'Owner\'s last known address');
  job.notes = [`Case opened: ${job.vehicle.desc}, hull ID ${job.vehicle.plate}. Owner's last known address ${world.places.find((p) => p.id === job.places.listedHome).name}.`];
  return job;
}

// ---- Planes (Phase C) ----
// Fee bands by class (DESIGN §3): pistons pay the top of the 4–10% band, jets the bottom, but on millions.
export const PLANE_CLASSES = {
  piston: { label: 'single-engine piston', pct: [7, 10] },
  twin: { label: 'piston twin', pct: [6, 8.5] },
  turboprop: { label: 'turboprop', pct: [5, 7.5] },
  jet: { label: 'jet', pct: [4, 6] },
};
// Types, all single-engine pistons (DESIGN §7 chapter 4). Names are invented; numbers are what the
// flight model (flight.js PLANE_SPECS) and fuel planning need. value: [lo, hi] recovery value.
// fuelGal: usable. burnGph at cruise. Speeds in knots.
export const PLANE_TYPES = {
  trainer: { cls: 'piston', name: 'Halvard Pipit', label: 'two-seat trainer', value: [60000, 95000], seats: 2, gear: 'fixed', tailwheel: false,
    fuelGal: 26, burnGph: 6, cruiseKts: 100, stallKts: 50, rotateKts: 53, rangeNm: 380, minRunwayFt: 1600 },
  taildragger: { cls: 'piston', name: 'Redfern Yearling', label: 'two-seat taildragger', value: [60000, 120000], seats: 2, gear: 'fixed', tailwheel: true,
    fuelGal: 36, burnGph: 6, cruiseKts: 75, stallKts: 37, rotateKts: 42, rangeNm: 420, minRunwayFt: 1400 },
  highWing: { cls: 'piston', name: 'Castell Sojourner', label: 'four-seat high-wing', value: [90000, 170000], seats: 4, gear: 'fixed', tailwheel: false,
    fuelGal: 53, burnGph: 9, cruiseKts: 115, stallKts: 50, rotateKts: 55, rangeNm: 600, minRunwayFt: 2000 },
  lowWing: { cls: 'piston', name: 'Vantor Whimbrel', label: 'four-seat low-wing retractable', value: [140000, 250000], seats: 4, gear: 'retract', tailwheel: false,
    fuelGal: 64, burnGph: 11, cruiseKts: 150, stallKts: 57, rotateKts: 65, rangeNm: 750, minRunwayFt: 2400 },
  bush: { cls: 'piston', name: 'Tarbox Muskeg', label: 'bush taildragger', value: [150000, 240000], seats: 4, gear: 'fixed', tailwheel: true,
    fuelGal: 56, burnGph: 12, cruiseKts: 100, stallKts: 45, rotateKts: 47, rangeNm: 500, minRunwayFt: 900 },
  biplane: { cls: 'piston', name: 'Corvin Gadfly', label: 'aerobatic biplane', value: [80000, 180000], seats: 1, gear: 'fixed', tailwheel: true,
    fuelGal: 28, burnGph: 11, cruiseKts: 120, stallKts: 47, rotateKts: 55, rangeNm: 260, minRunwayFt: 1500 },
};
// Which types turn up at each case tier (repeats weigh the draw).
const TIER_TYPES = {
  1: ['trainer', 'highWing', 'taildragger'],
  2: ['highWing', 'lowWing', 'taildragger', 'bush', 'biplane'],
  3: ['lowWing', 'lowWing', 'highWing', 'bush', 'biplane'],
};
// Playtesting: make the next plane file this type (sites/playtest.js, G.debug.planeCall).
let forcedType = null;
export const forcePlaneType = (type) => { forcedType = PLANE_TYPES[type] ? type : null; };
export const PLANE_COLORS = [{ name: 'White/red', hex: 0xf2f2ee, trim: 0xb3261e }, { name: 'White/blue', hex: 0xf2f2ee, trim: 0x1d2c52 },
  { name: 'Cream/brown', hex: 0xe8dcc0, trim: 0x5a3a22 }, { name: 'Yellow', hex: 0xe8b923, trim: 0x1a1a1a }, { name: 'White/green', hex: 0xf2f2ee, trim: 0x1f6b3a }];

// US-style tail number: N + 1–5 characters, starting with a digit 1–9.
export function makeTailNumber(rng) {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ', d = () => Math.floor(rng() * 10);
  const shape = pick(rng, ['dddLL', 'ddddL', 'dddL', 'dddd', 'ddLL']);
  let s = String(1 + Math.floor(rng() * 9));
  for (const ch of shape.slice(1)) s += ch === 'd' ? d() : pick(rng, L);
  return `N${s}`;
}

// Plane repo. The plane lives at an airfield (sites come with Wave 2). The owner still has a town address you can knock on.
// `job.plane` holds the plane-only facts; the flight tracker fills in `job.plane.routine` and `job.plane.tracking`.
export function generatePlaneJob(world, rng, { tier = 1, client = null, type = null } = {}) {
  client ||= pick(rng, PLANE_CLIENTS);
  const debtor = makeDebtor(rng);
  const drawn = pick(rng, TIER_TYPES[Math.min(3, Math.max(1, tier))]);
  const model = type || forcedType || drawn, T = PLANE_TYPES[model];
  forcedType = null;
  const color = pick(rng, PLANE_COLORS);
  const year = 1968 + Math.floor(rng() * 45);
  const tail = makeTailNumber(rng);
  // Older airframes sit at the low end of the range. Rounded to $1,000.
  const age = (year - 1968) / 45;
  const value = Math.round((T.value[0] + (T.value[1] - T.value[0]) * (0.25 * rng() + 0.75 * age * (0.7 + 0.3 * rng()))) / 1000) * 1000;
  const homes = world?.places?.filter((p) => p.kind === 'home') || [];
  const listedHome = homes.length ? pick(rng, homes) : null;
  const job = {
    id: `job${Math.floor(rng() * 1e9)}`,
    seed: Math.floor(rng() * 1e9),
    kind: 'plane', client, tier, debtor,
    vehicle: { plane: true, model, cls: T.cls, color: color.hex, trim: color.trim, colorName: color.name, year,
      plate: tail, tail, desc: `${color.name} ${year} ${T.name} (${T.label})` },
    value, pct: 0, fee: 0,
    plane: {
      homeField: null,            // airfield id, set by the tracker / site (Wave 2)
      hangar: null,               // e.g. 'C-14' once hangar lease records are found
      parked: null,               // 'hangar' | 'tiedown', rolled with the condition sheet
      routine: null, tracking: null,
    },
    places: { listedHome: listedHome?.id || null, residence: listedHome?.id || null, work: null, hangout: null },
    schedule: [], spots: {},      // planes don't follow the town car schedule; vehicleLocation() returns null
    leads: listedHome ? [listedHome.id] : [], visited: {}, notes: [], roles: {}, windows: [],
    plateKnown: true, spooked: 0, status: 'active',
    deadlineDays: tier >= 3 ? 5 : 4,   // long enough to catch both of the plane's visits, not much longer
  };
  if (listedHome) learn(job, listedHome.id, "Owner's last known address");
  job.notes.push(`Case opened: ${job.vehicle.desc}, tail number ${tail}. Registered owner ${debtor.name}${listedHome ? `, last known address ${listedHome.name}` : ''}.`);
  return job;
}

export function makePlate(rng) {
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  const n = () => Math.floor(rng() * 10);
  return `${n()}${pick(rng, L)}${pick(rng, L)}-${n()}${n()}${n()}`;
}

export function inHours(h, [a, b]) {
  h = ((h % 24) + 24) % 24;
  return a <= b ? h >= a && h < b : h >= a || h < b;
}

export function fmtHour(h) {
  h = ((h % 24) + 24) % 24;
  h = Math.round(h * 60) / 60 % 24;
  const hr = Math.floor(h), m = Math.round((h - hr) * 60);
  const ap = hr < 12 ? 'AM' : 'PM';
  const h12 = hr % 12 === 0 ? 12 : hr % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ap}`;
}
const hr = (h) => fmtHour(h).replace(':00', '');

function makeDebtor(rng) {
  const debtor = {
    first: pick(rng, FIRST), last: pick(rng, LAST),
  };
  debtor.gender = ['Tanya', 'Shawna', 'Crystal', 'Brandy', 'Renee', 'Tiffany', 'Rhonda', 'Misty'].includes(debtor.first) ? 'f' : 'm';
  debtor.name = `${debtor.first} ${debtor.last}`;
  return debtor;
}

// Build one job. `tier` 1..3 controls how twisty the recon is.
export function generateJob(world, rng, { client = 'rick', tier = 1, listed = null } = {}) {
  // `listed`: the address on file when it's in a town the debtor has since left.
  const P = world.places;
  const of = (...kinds) => P.filter((p) => kinds.includes(p.kind));
  const debtor = makeDebtor(rng);

  const modelIds = Object.keys(CAR_MODELS);
  const model = tier >= 3 && rng() < 0.5 ? 'coupe' : pick(rng, modelIds);
  const color = pick(rng, CAR_COLORS);
  const year = 2012 + Math.floor(rng() * 12);
  const vehicle = { model, color: color.hex, colorName: color.name, year, plate: makePlate(rng),
    desc: `${color.name} ${year} ${CAR_MODELS[model].label}` };

  const listedHome = listed || pick(rng, of('home'));
  const moved = !!listed || tier >= 2 || rng() < 0.25;
  const residence = moved ? pick(rng, of('apartment', 'motel', 'home').filter((p) => p !== listedHome)) : listedHome;
  const work = pick(rng, of('work', 'store', 'diner', 'gym'));
  const hangout = pick(rng, of('bar'));
  const hasHangout = tier >= 2 || rng() < 0.5;

  const workStart = 7 + Math.floor(rng() * 3);           // 7..9
  const workEnd = workStart + 8 + Math.floor(rng() * 2);  // 15..18
  const barEnd = 21 + Math.floor(rng() * 3);              // 21..23

  // Truth: ordered list of where the car sits. Gaps = vehicle in transit (not parked anywhere).
  const schedule = [
    { from: workStart + 0.25, to: workEnd, place: work.id },
  ];
  if (hasHangout) {
    schedule.push({ from: workEnd + 0.5, to: barEnd, place: hangout.id });
    schedule.push({ from: barEnd + 0.3, to: workStart, place: residence.id });
  } else {
    schedule.push({ from: workEnd + 0.4, to: workStart, place: residence.id });
  }

  const spotFor = (place) => {
    const open = place.parking.map((s, i) => i).filter((i) => !place.parking[i].blocked);
    return open.length ? open[Math.floor(rng() * open.length)] : 0;
  };
  const spots = {};
  for (const s of schedule) spots[s.place] = spotFor(P.find((p) => p.id === s.place));

  const baseFee = { sedan: 450, hatch: 400, van: 450, suv: 600, pickup: 650, coupe: 850 }[model] ?? 500;
  const fee = Math.round((baseFee * (1 + (tier - 1) * 0.35) * (0.9 + rng() * 0.3)) / 25) * 25;

  const job = {
    id: `job${Math.floor(rng() * 1e9)}`,
    seed: Math.floor(rng() * 1e9),
    client, tier, debtor, vehicle, fee,
    places: { listedHome: listedHome.id, residence: residence.id, work: work.id, hangout: hasHangout ? hangout.id : null },
    moved, hasHangout, workStart, workEnd, barEnd,
    schedule, spots,
    leads: [listedHome.id],     // place ids the player knows to check
    visited: {},                // placeId -> count
    notes: [],
    plateKnown: true,
    spooked: 0,
    status: 'active',
    deadlineDays: tier + 2,           // days the client gives you
  };
  // The case file always includes the listed address. Lower tiers also list the employer.
  if (tier === 1) job.leads.push(work.id);
  learn(job, listedHome.id, 'Last known address');
  if (tier === 1) learn(job, work.id, 'Employer (credit app)');
  job.notes.push(`Case opened: ${vehicle.desc}, plate ${vehicle.plate}. Last known address ${listedHome.name}.`);
  if (tier === 1) job.notes.push(`Credit app lists employer: ${work.name}.`);
  return job;
}

// Where is the car right now? Returns {place, spotIndex} or null (driving around).
export function vehicleLocation(job, world, hours) {
  for (const s of job.schedule) {
    if (inHours(hours, [s.from, s.to])) {
      const place = world.places.find((p) => p.id === s.place);
      return { place, spotIndex: job.spots[s.place] };
    }
  }
  return null;
}

// Where the car is headed next (the next schedule stop after `hours`).
export function nextStop(job, world, hours) {
  let best = null, bd = Infinity;
  for (const s of job.schedule) {
    const d = ((s.from - hours) % 24 + 24) % 24;
    if (d < bd) { bd = d; best = s; }
  }
  return best ? { place: world.places.find((p) => p.id === best.place), spotIndex: job.spots[best.place] } : null;
}

export function debtorAt(job, world, hours) {
  const loc = vehicleLocation(job, world, hours);
  return loc ? loc.place.id : null;
}

function addLead(job, placeId, note) {
  if (placeId && !job.leads.includes(placeId)) job.leads.push(placeId);
  if (note && !job.notes.includes(note)) job.notes.push(note);
}

// ---- At the door ----
// Somebody answers, and you pick how to come at them: the truth, a cover story or cash. meet() says who
// is there and what you can try; answer() plays it out. Everyone has a temperament, fixed for the case
// and the door, that shows in how they greet you. knock() does both in one go.

// chance: how readily this one swallows a cover story.
const TEMPERS = {
  gossip: { chance: 0.85, cue: 'Leans in the doorway, in no hurry at all.',
    hello: ['"Well, hi there! What\'s going on?"', '"Oh, good, somebody to talk to. What do you need?"'] },
  protective: { chance: 0.45, cue: 'Arms folded. Looks past you at your truck.',
    hello: ['"We look out for each other around here. What do you want?"', '"Help you? Think hard about what you say next."'] },
  hustler: { chance: 0.6, cue: 'Sizes up your pockets before your face.',
    hello: ['"Yeah? Make it quick. Or make it worth my while."', '"My time isn\'t free. What is it?"'] },
  cautious: { chance: 0.75, cue: 'One hand never leaves the door.',
    hello: ['"...Can I help you with something?"', '"Sorry, who are you with?"'] },
};
const WHO_ANSWERS = { home: 'Resident', apartment: 'Building manager', motel: 'Motel clerk', bar: 'Bartender', work: 'Someone on shift',
  store: 'Store clerk', diner: 'Server', gym: 'Front desk', school: 'Instructor', fbo: 'FBO attendant', hangar: 'Mechanic' };
// What a neighbour, clerk or bartender wants for talking. The FBO desk holds out for much more.
const PRICE = { home: 20, marina: 20, work: 30, store: 30, diner: 30, gym: 30, school: 40, bar: 40, apartment: 40, motel: 40, hangar: 50 };
export const DESK_PRICE = 200;
export const KEYS_PRICE = 100;              // cash for keys, offered to the debtor
const DESK_CASH_CHANCE = 0.75, KEYS_CHANCE = 0.35, WRONG_HOUSE_SPOOK = 0.4;
const FIELD_HOURS = { fbo: [7, 19], hangar: [7, 17] };

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
const isHomeKind = (k) => k === 'home' || k === 'apartment' || k === 'motel';
const nightNow = (h) => inHours(h, [23, 6]);
const marinaOf = (job) => TOWNS[job.town || HOME_TOWN].marina;
// The marina you're standing at. Each town has its own water, so it may not be the one the boat is on.
const marinaAt = (place) => Object.values(TOWNS).find((t) => t.marina?.name === place.name).marina;
const movedOut = (job, place) => job.kind !== 'boat' && job.kind !== 'plane' && job.moved && place.id === job.places.listedHome;

// Is this the debtor's own door, with them behind it?
function debtorHere(job, world, place, hours, rng) {
  if (job.kind === 'plane') return place.id === job.places.listedHome && inHours(hours, [18, 23]) && rng() < 0.5;
  if (job.kind === 'boat') {
    const home = place.id === job.places.residence || place.id === job.places.listedHome;
    return home && debtorAt(job, world, hours) === place.id;
  }
  return place.id === job.places.residence && debtorAt(job, world, hours) === place.id;
}

// Why nobody comes to the door, or null if somebody does.
function nobodyHome(job, place, hours) {
  const open = FIELD_HOURS[place.kind] || place.open;
  if (place.id === 'airstrip-thangars') return { speaker: 'T-hangars', text: 'Six bays, all padlocked. No names on the doors, just the bay numbers.' };
  if (!open || inHours(hours, open)) return null;
  if (place.kind === 'marina') {
    const M = marinaAt(place), at = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`, piers = M.piers === 3 ? 'A, B and C' : 'A and B';
    return { speaker: 'Sign on the door', text: `${M.sign} — open ${at(M.open[0])}–${at(M.open[1])}. Slips are on piers ${piers}. (Nobody's here to ask… but nobody's here to watch, either.)` };
  }
  if (place.kind === 'fbo') return { speaker: 'FBO door', text: 'Locked. A sign in the window: "Back at 7 AM. Self-serve fuel 24 hrs."' };
  if (place.kind === 'hangar') return { speaker: 'Hangar 1', text: 'Shop\'s closed. Through the office window: a desk, a coffee maker, and a wall of keys on tagged hooks.' };
  if (place.kind === 'bar') return { speaker: 'Sign on the door', text: `Opens at ${hr(open[0])}.` };
  return { speaker: 'Sign on the door', text: `CLOSED. Hours ${hr(open[0])}–${hr(open[1])}. Nobody around to ask.` };
}

// The line you'd spin, for the choice button.
function coverStory(job, place, who) {
  const d = job.debtor, n = d.first;
  if (who === 'debtor') {
    if (job.kind === 'boat') return 'Heard you might sell the boat.';
    if (job.kind === 'plane') return 'Heard you might sell the plane.';
    return 'County survey. What hours is somebody usually home?';
  }
  if (who === 'desk') return `I'm ${n}'s new mechanic.`;
  if (who === 'keeper') return `I'm here to detail "${job.vehicle.name}". Which slip?`;
  if (job.kind === 'boat') return `Heard ${n} might sell the boat.`;
  if (job.kind === 'plane') return `I'm in the market for ${n}'s plane.`;
  if (place.kind === 'bar') return `I owe ${n} fifty bucks. When's ${he(d)} usually in?`;
  if (place.kind === 'home') return `Got a package for ${n}. Is this the place?`;
  if (place.kind === 'apartment' || place.kind === 'motel') return `I'm ${n}'s cousin, in town for one night.`;
  return `I'm ${n}'s insurance guy. When can I catch ${him(d)}?`;
}

// Who's at the door and what you can try. {nobody, speaker, text} when it's a sign or a locked door.
export function meet(job, world, place, hours, rng, { day = 0, desk = false } = {}) {
  const shut = nobodyHome(job, place, hours);
  if (shut) return { nobody: true, ...shut };
  const d = job.debtor, h = hashStr(`${job.seed}:${place.id}`);
  const keeper = job.kind === 'boat' && place.kind === 'marina';
  const elsewhere = keeper && marinaAt(place) !== marinaOf(job);
  const debtor = !desk && !keeper && debtorHere(job, world, place, hours, rng);
  let temper = Object.keys(TEMPERS)[(h >>> 8) % 4];
  // Old neighbours don't cover for somebody who skipped out on them.
  if (temper === 'protective' && movedOut(job, place)) temper = 'cautious';
  const who = debtor ? 'debtor' : desk ? 'desk' : keeper ? 'keeper' : 'other';
  const speaker = debtor ? d.name : keeper ? marinaAt(place).keeper : WHO_ANSWERS[place.kind] || 'Someone inside';
  const enc = {
    who, speaker, elsewhere, title: speaker, temper, gender: debtor ? d.gender : (h >>> 4) & 1 ? 'f' : 'm', day, hours,
    cue: TEMPERS[temper].cue, greeting: TEMPERS[temper].hello[(h >>> 12) % 2],
  };
  const price = (base) => Math.round(base * (1 + 0.25 * ((job.tier || 1) - 1)) / 5) * 5;
  const leave = { id: 'leave', label: 'Never mind' };
  const burned = !elsewhere && job.doors?.[place.id]?.day === day;     // both towns' marinas go by 'marina'

  if (debtor) {
    enc.cue = `That's ${d.first}. You know the face from the file.`;
    enc.greeting = nightNow(hours) ? '"...Yeah? You know what time it is?"' : '"Yeah? Who\'s asking?"';
    const wrong = { id: 'leave', label: '"Sorry, wrong house."' };
    if (burned) return { ...enc, cue: 'The door opens as far as the chain.', greeting: '"You again. Get off my doorstep."', choices: [wrong] };
    const thing = job.kind === 'boat' ? 'boat' : job.kind === 'plane' ? 'plane' : job.vehicle.model;
    enc.choices = [
      { id: 'truth', label: `Tell it straight: "I'm here for the ${thing}."` },
      { id: 'cover', label: `Cover story: "${coverStory(job, place, who)}"` },
      { id: 'cash', label: `Offer $${KEYS_PRICE}, cash for keys`, cost: KEYS_PRICE },
      wrong,
    ];
    return enc;
  }
  if (keeper && !elsewhere && job.slipKnown) return { ...enc, choices: [{ id: 'ask', label: 'Ask about the slip again' }, leave] };
  // At the airfield the desk only guards what it hasn't already given up; the rest is small talk.
  if (job.kind === 'plane' && !desk && (place.kind === 'fbo' || place.kind === 'hangar')) {
    return { ...enc, field: true, choices: [{ id: 'ask', label: `Ask about ${job.vehicle.plate}` }, leave] };
  }
  const cost = desk ? DESK_PRICE : price(PRICE[place.kind] || 30);
  const lateAtHome = nightNow(hours) && isHomeKind(place.kind);
  if (burned) {
    enc.cue = 'The door barely opens.';
    enc.greeting = '"You again. We\'re done talking."';
    // the desk always has a price: nothing else on the field knows the bay number
    enc.choices = temper === 'protective' && !desk ? [leave] : [{ id: 'cash', label: `Offer $${cost * 2} to start over`, cost: cost * 2 }, leave];
    return enc;
  }
  if (lateAtHome) enc.cue += ' It\'s late, and strangers get less slack.';
  enc.choices = [
    { id: 'truth', label: `Tell the truth: "I'm a recovery agent, looking for ${d.name}."` },
    { id: 'cover', label: `Cover story: "${coverStory(job, place, who)}"` },
    { id: 'cash', label: `Offer $${cost}`, cost },
    leave,
  ];
  return enc;
}

// How likely a cover story is to hold. Knowing their habits helps; a face they've seen before doesn't.
function coverChance(job, place, enc) {
  let p = enc.who === 'debtor' ? 0.55 - 0.15 * (job.spooked || 0)
    : enc.who === 'desk' ? { gossip: 0.75, protective: 0.35 }[enc.temper] ?? 0.55
      : TEMPERS[enc.temper].chance;
  p += Math.min(0.15, 0.05 * ((job.windows?.length || 0) + (job.sightings?.length || 0)));
  if (job.visited?.[place.id]) p -= 0.25;
  if (nightNow(enc.hours) && isHomeKind(place.kind)) p -= 0.2;
  return Math.max(0.1, Math.min(0.95, p));
}

// ---- What a door gives up. level: 'part' (a lead, no hours), 'full', or 'bonus' (they volunteer more).

function carInfo(job, world, place, level, rng) {
  const d = job.debtor, part = level === 'part', bonus = level === 'bonus';
  const byId = (id) => world.places.find((p) => p.id === id);
  const work = byId(job.places.work), res = byId(job.places.residence);
  const bar = job.places.hangout ? byId(job.places.hangout) : null;
  const ride = `${job.vehicle.colorName.toLowerCase()} ${job.vehicle.model}`;

  if (movedOut(job, place)) {
    learn(job, place.id, 'Listed address (moved out)');
    if (!job.roles?.[res.id]) learn(job, res.id, 'Car seen parked here');
    const over = job.listedTown ? ` over in ${TOWNS[job.town].name}` : '';
    addLead(job, res.id, `At ${place.name}: ${d.first} moved out. Seen ${his(d)} ${ride} at ${res.name}${over}.`);
    if (part) return { speaker: 'Resident', text: `"${d.first}? Moved out a while back. I saw that ${ride} at ${res.name}${over} once. That's all I know."` };
    if (!job.leads.includes(work.id) && (bonus || rng() < 0.6)) addLead(job, work.id, `Word at the old address is ${d.first} works at ${work.name}.`);
    const also = bonus ? ` Last I heard ${he(d)} was working at ${work.name}.` : '';
    return { speaker: 'Resident', text: `"${d.first}? Packed up and left a couple months back. Owes me forty bucks, too. I've seen that ${ride} parked over at ${res.name}${over} — try there.${also}"` };
  }

  if (place.id === job.places.residence) {
    const speaker = place.kind === 'home' ? 'Housemate' : place.kind === 'motel' ? 'Motel clerk' : 'Building manager';
    learn(job, res.id, 'Lives here', !part);
    learn(job, work.id, 'Works here');
    if (part) {
      addLead(job, work.id, `${res.name}: ${d.first} lives here, and works at ${work.name}.`);
      return { speaker, text: `"${d.first} ${d.last}? ${He(d)} lives here. Works over at ${work.name}, I think. I don't keep tabs on anybody's hours."` };
    }
    addLead(job, work.id, `${res.name}: ${d.first} leaves around ${hr(job.workStart - 0.5)} for work at ${work.name}.`);
    addLead(job, null, job.hasHangout ? `${d.first} gets home around ${hr(job.barEnd)} and stays overnight.`
      : `${d.first} is home from about ${hr(job.workEnd + 0.5)} until morning.`);
    const tail = job.hasHangout ? ` Gets home late, ${hr(job.barEnd)}-ish. Car's always in the lot overnight.`
      : ` Back by ${hr(job.workEnd + 0.5)}. Car sits there all night.`;
    let also = '';
    if (bonus && bar) {
      learn(job, bar.id, 'Goes here after work');
      addLead(job, bar.id, `${res.name}: ${d.first} likes ${bar.name} after work.`);
      also = ` Drinks at ${bar.name}, too.`;
    }
    return { speaker, text: `"${d.first} ${d.last}? Yeah, ${he(d)} lives here. Leaves early — works over at ${work.name}.${tail}${also}"` };
  }

  if (place.id === job.places.work) {
    learn(job, work.id, 'Works here', !part);
    if (part) {
      addLead(job, null, `${work.name}: ${d.first} works here.`);
      return { speaker: 'Coworker', text: `"${d.first}? Yeah, ${he(d)} works here. That's all you're getting from me."` };
    }
    if (bar && !job.roles?.[bar.id]) learn(job, bar.id, 'Goes here after work');
    const barLine = bar ? ` After shift ${he(d)} usually heads to ${bar.name}.` : ' Goes straight home after.';
    addLead(job, bar?.id, `${work.name}: ${d.first} works ${hr(job.workStart)}–${hr(job.workEnd)}.${bar ? ` Hangs out at ${bar.name} after.` : ''}`);
    let also = '';
    if (job.places.residence !== job.places.listedHome && !job.leads.includes(res.id) && (bonus || rng() < 0.5)) {
      learn(job, res.id, 'Staying here (coworker)');
      addLead(job, res.id, `Coworker mentioned ${d.first} is staying at ${res.name}.`);
      also = ` Been staying at ${res.name}, I hear.`;
    }
    return { speaker: 'Coworker', text: `"${d.first}? ${He(d)}'s on ${hr(job.workStart)} to ${hr(job.workEnd)}.${barLine}${also} You a friend of ${d.gender === 'f' ? 'hers' : 'his'}?"` };
  }

  if (bar && place.id === bar.id) {
    learn(job, bar.id, 'Drinks here most nights', !part);
    if (part) {
      addLead(job, null, `${bar.name}: ${d.first} drinks here now and then.`);
      return { speaker: 'Bartender', text: `"${d.first}? Sure, ${he(d)} comes in. When? Couldn't tell you."` };
    }
    if (!job.windows?.some((w) => w.place === res.id)) learn(job, res.id, 'Lives here');
    addLead(job, null, `${bar.name}: ${d.first} drinks here most nights until about ${hr(job.barEnd)}.`);
    if (!job.leads.includes(res.id)) addLead(job, res.id, `Bartender: ${d.first} lives at ${res.name}.`);
    let also = '';
    if (bonus) {
      learn(job, work.id, 'Works here');
      addLead(job, work.id, `Bartender: ${d.first} works at ${work.name}.`);
      also = ` Days ${he(d)}'s at ${work.name}.`;
    }
    return { speaker: 'Bartender', text: `"${d.first}'s a regular. In here most nights till ${hr(job.barEnd)}, then back to ${res.name}.${also} Tips like garbage. Why?"` };
  }
  return null;
}

function boatInfo(job, world, place, level) {
  const d = job.debtor, b = job.vehicle, M = marinaOf(job);
  const home = place.id === job.places.residence || place.id === job.places.listedHome;
  if (!home && place.id !== job.places.work) return null;
  if (!job.leads.includes('marina')) job.leads.push('marina');
  if (!job.slipKnown) learn(job, 'marina', 'Keeps the boat here');
  learn(job, place.id, home ? 'Owner lives here' : 'Owner works here');
  const speaker = home ? 'Housemate' : 'Coworker';
  if (level === 'part') {
    const note = `${d.first} has a boat somewhere on the water, probably ${M.name} (${M.where}).`;
    if (!job.notes.includes(note)) job.notes.push(note);
    return { speaker, text: `"${d.first}? Sure, got a boat. Out on the ${M.body} somewhere. That's all I know."` };
  }
  const note = `${d.first} keeps the boat "${b.name}" at ${M.name} (${M.where}).`;
  if (!job.notes.includes(note)) job.notes.push(note);
  return { speaker, text: `"${d.first}? Lives for that ${M.body}. Keeps a ${b.colorName.toLowerCase()} ${BOAT_TYPES[b.model].label} out at ${M.name} — '${b.name}', can't miss it. The ${M.keeper.toLowerCase()} there knows every slip."` };
}

// planerepo's tracker sets job.plane.hint to one of the two days the plane comes through. The airstrip
// adds its FBO lead when a note says the owner is "out at the airport".
function planeInfo(job, world, place, level) {
  if (place.id !== job.places.listedHome) return null;
  const d = job.debtor, when = level === 'part' ? null : job.plane?.hint;
  const note = `Housemate: ${d.first} is "always out at the airport"${when ? ` on ${when}` : ''}.`;
  if (!job.notes.includes(note)) job.notes.push(note);
  return { speaker: 'Housemate', text: `"${d.first}? Doesn't keep that little ${job.vehicle.colorName.toLowerCase()} plane around here since the letters started. ${He(d)}'s still out at the airport ${when ? `some ${when}` : 'now and then'}, though."` };
}

const infoFor = (job, world, place, level, rng) =>
  (job.kind === 'boat' ? boatInfo : job.kind === 'plane' ? planeInfo : carInfo)(job, world, place, level, rng);

// Does this door have anything to do with the debtor?
function relevant(job, place) {
  const P = job.places;
  if (job.kind === 'plane') return place.id === P.listedHome;
  if (job.kind === 'boat') return [P.residence, P.listedHome, P.work].includes(place.id);
  return [P.residence, P.work, P.hangout].includes(place.id) || movedOut(job, place);
}

// They didn't like that. Somebody is going to warn the debtor.
function spook(job, place, enc, result) {
  const d = job.debtor;
  job.spooked = (job.spooked || 0) + 1;
  job.doors ||= {};
  job.doors[place.id] = { day: enc.day };
  const warned = enc.who === 'debtor' ? `${d.first} knows you're after the ${job.kind || 'car'} now`
    : `Somebody at ${place.name} is going to warn ${d.first}`;
  return { ...result, spooked: true, mood: 'slam', warned };
}

function answerDebtor(job, world, place, enc, approach, rng) {
  const d = job.debtor, speaker = d.name;
  const byId = (id) => world.places.find((p) => p.id === id);
  const seen = () => learn(job, place.id, job.kind === 'boat' ? 'Owner lives here' : 'Lives here');

  // Fooled or paid off, they tell you where the thing will be. `paid` throws in the whole week.
  const tells = (paid) => {
    const open = paid ? '"Fine. Never saw you. ' : '"';
    if (job.kind === 'boat') {
      const M = marinaOf(job), slip = world.lake?.slips[job.slipIdx];
      if (!job.leads.includes('marina')) job.leads.push('marina');
      seen();
      if (paid && slip) {
        job.slipKnown = true;
        learn(job, 'marina', `Boat's here, slip ${slip.id}`);
        job.notes.push(`${d.first} gave up the slip: ${slip.id} at ${M.name}.`);
        return { speaker, text: `${open}Slip ${slip.id}, ${M.name}."`, mood: 'talk' };
      }
      learn(job, 'marina', 'Keeps the boat here');
      job.notes.push(`${d.first} says the boat is at ${M.name} (${M.where}).`);
      return { speaker, text: `${open}She's at ${M.name}. You got cash? Go see for yourself."`, mood: 'talk' };
    }
    if (job.kind === 'plane') {
      const when = job.plane?.hint;
      job.notes.push(`${d.first} says the plane's still out at the airport${when ? ` on ${when}` : ''}.`);
      return { speaker, text: `${open}The plane's out at the airport. I'm out there ${when ? `on ${when}` : 'when I can get away'}."`, mood: 'talk' };
    }
    const work = byId(job.places.work), bar = job.places.hangout ? byId(job.places.hangout) : null;
    learn(job, place.id, 'Lives here', true);
    learn(job, work.id, 'Works here', paid);
    addLead(job, work.id, `${d.first} says ${he(d)} leaves around ${hr(job.workStart - 0.5)} for work at ${work.name}.`);
    if (paid && bar) {
      learn(job, bar.id, 'Goes here after work', true);
      addLead(job, bar.id, `${d.first} admits to ${bar.name} after work.`);
    }
    const after = paid && bar ? ` After that it's ${bar.name}.` : '';
    return { speaker, text: `${open}I'm out the door by ${hr(job.workStart - 0.5)}, and ${work.name} has me till ${hr(job.workEnd)}.${after}"`, mood: 'talk' };
  };

  if (approach === 'truth') {
    seen();
    return spook(job, place, enc, { speaker, text: '"Over my dead body." The door slams. You hear the deadbolt. (They\'ll be watching it now.)' });
  }
  if (approach === 'cover') {
    if (rng() < coverChance(job, place, enc)) return tells(false);
    seen();
    return spook(job, place, enc, { speaker, text: '"You\'re no such thing. I know what a repo man looks like." Slam.' });
  }
  if (approach === 'cash') {
    if (rng() < KEYS_CHANCE) return { ...tells(true), tip: KEYS_PRICE, tag: 'Cash for keys' };
    seen();
    return spook(job, place, enc, { speaker, text: '"A hundred bucks? Keep it. And get off my doorstep." Slam.' });
  }
  // Already on the chain: they know who you are, and backing off can't make it worse.
  if (job.doors?.[place.id]?.day === enc.day) return { speaker, text: '"Yeah. Keep walking." The door shuts.', mood: 'close' };
  seen();
  if (rng() < WRONG_HOUSE_SPOOK) return spook(job, place, enc, { speaker, text: '"Wrong house, huh?" They watch you all the way down the walk. They didn\'t buy it.' });
  return { speaker, text: '"Uh huh." The door closes. You don\'t think they made you.', mood: 'close' };
}

function answerKeeper(job, world, place, enc, approach, rng) {
  const M = marinaOf(job), b = job.vehicle, slip = world.lake?.slips[job.slipIdx], speaker = M.keeper;
  if (job.slipKnown) return { speaker, text: `"Told you already — slip ${slip.id}. Go on, I'm busy."`, mood: 'shrug' };
  const gives = (how, extra = {}) => {
    job.slipKnown = true;
    learn(job, 'marina', `Boat's here, slip ${slip.id}`);
    job.notes.push(`${M.keeper} (${how}): "${b.name}" is in slip ${slip.id}.`);
    return { speaker, mood: 'talk', ...extra };
  };
  const t = enc.temper;
  if (approach === 'truth') {
    if (t === 'gossip') return gives('just asking', { text: `"Repo, huh? Figured somebody'd come. ${b.name}, slip ${slip.id}. Behind on the slip fees, too."` });
    if (t === 'protective') return spook(job, place, enc, { speaker, text: '"Not on my docks, you don\'t. My tenants hear about people like you."' });
    if (t === 'cautious') {
      learn(job, 'marina', 'Boat\'s here');
      return { speaker, text: '"She\'s here, I\'ll say that much. Which slip, you can find out yourself."', mood: 'shrug' };
    }
    return { speaker, text: '"Slip numbers are private, friend."', mood: 'shrug' };
  }
  if (approach === 'cover') {
    if (rng() < coverChance(job, place, enc)) return gives('took you for a detailer', { text: `"Detailer? About time, she's filthy. Slip ${slip.id}."` });
    return spook(job, place, enc, { speaker, text: `"Funny, nobody books a detail without telling me." The ${M.keeper.toLowerCase()} is already scrolling for ${job.debtor.first}'s number.` });
  }
  const cost = enc.choices.find((c) => c.id === 'cash').cost;
  if (t === 'protective' && rng() < 0.5) return spook(job, place, enc, { speaker, text: '"Put your money away before I call somebody."' });
  return gives(`for $${cost}`, { tip: cost, text: `The bill disappears. "...${b.name}? Slip ${slip.id}. You didn't hear it from me."` });
}

// The desk knows every tenant's bay and isn't supposed to say. `told` lets the airstrip fill in the rest.
function answerDesk(job, place, enc, approach, rng) {
  const speaker = enc.speaker, t = enc.temper;
  const told = (how, extra = {}) => ({ speaker, text: null, told: how, mood: 'talk', ...extra });
  const not = (text) => ({ speaker, text, blocked: true, mood: 'shrug' });
  const caught = (text) => ({ ...spook(job, place, enc, { speaker, text }), blocked: true });
  if (approach === 'truth') {
    if (t === 'gossip') return told('just asking');
    if (t === 'protective') return caught('"A repo man. On my ramp." The attendant reaches for the phone before you finish.');
    return not(t === 'cautious' ? '"I\'d need to see a court order for that. Sorry."' : '"And I\'d tell you that why, exactly?"');
  }
  if (approach === 'cover') {
    if (rng() < coverChance(job, place, enc)) return told('as the owner\'s mechanic');
    return caught(`"Funny, ${job.debtor.first} never mentioned a new mechanic. Let me just give them a call." You don't wait around.`);
  }
  const cost = enc.choices.find((c) => c.id === 'cash').cost;
  const chance = { hustler: 1, protective: 0.5 }[t] ?? DESK_CASH_CHANCE;
  if (rng() < chance) return told('for a tip', { tip: cost, tag: 'FBO tip' });
  return { ...not('"Appreciate it." The bill disappears. "Still can\'t help you."'), tip: cost, tag: 'FBO tip' };
}

// Plays out your approach. Returns {speaker, text, mood, tip?, tag?, spooked?, warned?, told?, blocked?}.
// text is null when the place's site has its own words for it (the airfield).
export function answer(job, world, place, enc, approach, rng) {
  const d = job.debtor, speaker = enc.speaker, t = enc.temper;
  if (approach === 'leave' && enc.who !== 'debtor') return { speaker, text: null, blocked: true, mood: 'shrug' };
  // the other town's water: nobody at this marina knows the boat, so there's nothing to sell
  if (enc.elsewhere) return { speaker, text: `"${approach === 'cash' ? 'Keep your money. ' : ''}${job.vehicle.name}? Not in any slip of mine."`, mood: 'shrug' };
  job.visited ||= {};
  let r;
  if (enc.who === 'debtor') r = answerDebtor(job, world, place, enc, approach, rng);
  else if (enc.who === 'keeper') r = answerKeeper(job, world, place, enc, approach, rng);
  else if (enc.who === 'desk') r = answerDesk(job, place, enc, approach, rng);
  else if (enc.field) r = { speaker, text: null, mood: 'talk' };
  else if (!relevant(job, place)) {
    const lines = job.kind === 'boat' ? ['"A boat? No idea, pal."', `"Never heard of ${him(d)}."`, '"Try the marina, maybe?"']
      : job.kind === 'plane' ? ['"A plane? Do I look like I know anybody with a plane?"', `"Never heard of ${him(d)}."`, '"Try the airport, pal."']
        : [`"Never heard of ${him(d)}."`, '"Can\'t help you, pal."', `"${d.first} who?"`, '"Sorry, don\'t know anybody by that name."'];
    const wave = approach === 'cash' ? 'They wave the money off. ' : '';
    r = { speaker, text: wave + lines[Math.floor(rng() * lines.length)], mood: 'shrug' };
  } else {
    const cost = enc.choices.find((c) => c.id === approach)?.cost || 0;
    const give = (level, extra = {}) => ({ ...infoFor(job, world, place, level, rng), mood: 'talk', ...extra });
    const nothing = (text) => ({ speaker, text, mood: 'shrug' });
    if (approach === 'truth') {
      if (t === 'gossip') r = give('bonus');
      else if (t === 'cautious') r = give('part');
      else if (t === 'hustler') r = nothing(`"And what's in it for me? Nothing? Then I never heard of ${him(d)}."`);
      else r = spook(job, place, enc, { speaker, text: `"Looking for ${d.first}, huh? Let me make a phone call." The door's already closing.` });
    } else if (approach === 'cover') {
      if (rng() < coverChance(job, place, enc)) r = give('full');
      else r = spook(job, place, enc, { speaker, text: `"Uh huh. ${d.first} never said anything about that." The door shuts. You'd bet they're already dialing.` });
    } else if (t === 'protective') {
      if (rng() < 0.5) r = give('part', { tip: cost });
      else r = spook(job, place, enc, { speaker, text: `"Put your money away. ${d.first} is going to hear about this."` });
    } else r = give(t === 'hustler' ? 'bonus' : 'full', { tip: cost });
  }
  job.visited[place.id] = (job.visited[place.id] || 0) + 1;
  return r;
}

// Knock and speak in one go (tools/plane-cases.mjs, and anything without a choice to offer).
export function knock(job, world, place, hours, rng, { approach = 'truth', day = 0 } = {}) {
  const enc = meet(job, world, place, hours, rng, { day });
  return enc.nobody ? { speaker: enc.speaker, text: enc.text } : answer(job, world, place, enc, approach, rng);
}

// Job offers for the job board.
export function makeOffers(world, rng, state) {
  const offers = [];
  const ownTruck = state.upgrades.ownTruck;
  const count = 3;
  for (let i = 0; i < count; i++) {
    let client = 'rick', tier = 1;
    if (ownTruck) {
      client = pick(rng, ['firstState', 'apex', 'valley', 'rick']);
      tier = state.rep >= 12 ? pick(rng, [2, 3, 3]) : state.rep >= 5 ? pick(rng, [1, 2, 2]) : pick(rng, [1, 1, 2]);
    } else {
      tier = state.rep >= 4 ? pick(rng, [1, 2]) : 1;
    }
    const boat = state.rep >= 15 && world.lake && rng() < 0.4;
    const job = boat ? generateBoatJob(world, rng, { tier: Math.min(3, tier + (rng() < 0.4 ? 1 : 0)) }) : generateJob(world, rng, { client, tier });
    // Rush jobs: trusted clients (or an established agent) get hot files — short deadline, big fee.
    if ((trustOf(state, client) >= 2 || state.rep >= 6) && rng() < 0.3) {
      job.rush = true;
      job.fee = Math.round(job.fee * 1.5 / 25) * 25;
      job.deadlineDays = tier >= 3 ? 2 : 1;
    }
    offers.push(job);
  }
  return offers;
}

export function payoutFor(job, state) {
  const share = job.client === 'rick' && !state.upgrades.ownTruck ? 0.4 : job.client === 'rick' ? 0.75 : 1.0;
  return Math.round(job.fee * share * trustMultiplier(state, job.client));
}
