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

function boatKnock(job, world, place, hours, rng) {
  const d = job.debtor, b = job.vehicle;
  const open = inHours(hours, place.open);
  const slip = world.lake?.slips[job.slipIdx];
  const M = TOWNS[job.town || HOME_TOWN].marina;
  if (place.kind === 'marina') {
    // the other town's water: nobody at this marina knows the boat
    if (place.name !== M.name) return { speaker: place.name, text: open ? `"${b.name}? Not in any slip of mine."` : "Closed, and nobody around to ask." };
    const at = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`, piers = M.piers === 3 ? 'A, B and C' : 'A and B';
    if (!open) return { speaker: 'Sign on the door', text: `${M.sign} — open ${at(M.open[0])}–${at(M.open[1])}. Slips are on piers ${piers}. (Nobody's here to ask… but nobody's here to watch, either.)` };
    if (job.slipKnown) return { speaker: M.keeper, text: `"Told you already — slip ${slip.id}. Go on, I'm busy."` };
    job.slipKnown = true;
    learn(job, 'marina', `Boat's here, slip ${slip.id}`);
    job.notes.push(`${M.keeper} (for a $20 tip): "${b.name}" is in slip ${slip.id}.`);
    return { speaker: M.keeper, text: `"Slip numbers are private, friend." You slide over a twenty. "...${b.name}? Slip ${slip.id}. Behind on the slip fees too, for what it's worth. You didn't hear it from me."`, tip: 20 };
  }
  const home = place.id === job.places.residence || place.id === job.places.listedHome;
  if (home && debtorAt(job, world, hours) === place.id) {
    job.spooked++;
    return { speaker: 'Behind the door', text: `"Who's there?" Footsteps, then nothing. ${d.first} isn't answering — and now ${he(d)} knows someone's asking around.`, spooked: true };
  }
  if (home || place.id === job.places.work) {
    if (!job.leads.includes('marina')) job.leads.push('marina');
    if (!job.slipKnown) learn(job, 'marina', 'Keeps the boat here');
    learn(job, place.id, home ? 'Owner lives here' : 'Owner works here');
    const note = `${d.first} keeps the boat "${b.name}" at ${M.name} (${M.where}).`;
    if (!job.notes.includes(note)) job.notes.push(note);
    return { speaker: home ? 'Neighbor' : 'Coworker', text: `"${d.first}? Lives for that ${M.body}. Keeps a ${b.colorName.toLowerCase()} ${BOAT_TYPES[b.model].label} out at ${M.name} — '${b.name}', can't miss it. The ${M.keeper.toLowerCase()} there knows every slip."` };
  }
  return { speaker: place.kind === 'home' ? 'Resident' : 'Someone inside', text: pick(rng, [`"A boat? No idea, pal."`, `"Never heard of ${him(d)}."`, `"Try the marina, maybe?"`]) };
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

function planeKnock(job, world, place, hours, rng) {
  const d = job.debtor;
  job.visited[place.id] = (job.visited[place.id] || 0) + 1;
  if (place.id === job.places.listedHome) {
    if (inHours(hours, [18, 23]) && rng() < 0.5) {
      job.spooked++;
      return { speaker: 'Behind the door', text: `"Who's asking?" The porch light goes off. ${d.first} is home, and now ${he(d)} knows somebody is asking about the plane.`, spooked: true };
    }
    const when = job.plane?.hint;               // one of the two days it comes through (planerepo's tracker)
    const note = `Neighbor: ${d.first} is "always out at the airport"${when ? ` on ${when}` : ''}.`;
    if (!job.notes.includes(note)) job.notes.push(note);
    return { speaker: 'Neighbor', text: `"${d.first}? Doesn't keep that little ${job.vehicle.colorName.toLowerCase()} plane around here since the letters started. ${He(d)}'s still out at the airport ${when ? `some ${when}` : 'now and then'}, though."` };
  }
  return { speaker: place.kind === 'home' ? 'Resident' : 'Someone inside', text: pick(rng, [`"A plane? Do I look like I know anybody with a plane?"`, `"Never heard of ${him(d)}."`, `"Try the airport, pal."`]) };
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

// Talking to someone at a place's door. Returns {speaker, text, spooked?}
export function knock(job, world, place, hours, rng) {
  if (job.kind === 'boat') return boatKnock(job, world, place, hours, rng);
  if (job.kind === 'plane') return planeKnock(job, world, place, hours, rng);
  const d = job.debtor;
  const byId = (id) => world.places.find((p) => p.id === id);
  const work = byId(job.places.work);
  const res = byId(job.places.residence);
  const bar = job.places.hangout ? byId(job.places.hangout) : null;
  const here = debtorAt(job, world, hours) === place.id;
  const open = inHours(hours, place.open);
  job.visited[place.id] = (job.visited[place.id] || 0) + 1;

  // Knocking where the debtor is right now spooks them.
  if (here && (place.id === job.places.residence)) {
    job.spooked++;
    return { speaker: 'Behind the door', text: `"Who is it?" ...the TV goes quiet and nobody comes to the door. That was ${d.first} — and now ${he(d)}'s on edge. (Hooking here just got riskier.)`, spooked: true };
  }

  if (place.id === job.places.listedHome && job.moved) {
    learn(job, place.id, 'Listed address (moved out)');
    if (!job.roles?.[res.id]) learn(job, res.id, 'Car seen parked here');
    const over = job.listedTown ? ` over in ${TOWNS[job.town].name}` : '';
    addLead(job, res.id, `Neighbor at ${place.name}: ${d.first} moved out. Seen ${his(d)} ${job.vehicle.colorName.toLowerCase()} ${job.vehicle.model} at ${res.name}${over}.`);
    if (!job.leads.includes(work.id) && rng() < 0.6) addLead(job, work.id, `Neighbor thinks ${d.first} works at ${work.name}.`);
    return { speaker: 'Neighbor', text: `"${d.first}? Packed up and left a couple months back. Owes me forty bucks, too. I've seen that ${job.vehicle.colorName.toLowerCase()} ${job.vehicle.model} parked over at ${res.name}${over} — try there."` };
  }

  if (place.id === job.places.residence) {
    // debtor not home right now
    learn(job, res.id, 'Lives here', true);
    learn(job, work.id, 'Works here');
    addLead(job, work.id, `${res.name}: ${d.first} leaves around ${hr(job.workStart - 0.5)} for work at ${work.name}.`);
    const tail = job.hasHangout
      ? ` Gets home late, ${hr(job.barEnd)}-ish. Car's always in the lot overnight.`
      : ` Back by ${hr(job.workEnd + 0.5)}. Car sits there all night.`;
    if (!job.hasHangout) addLead(job, null, `${d.first} is home from about ${hr(job.workEnd + 0.5)} until morning.`);
    else addLead(job, null, `${d.first} gets home around ${hr(job.barEnd)} and stays overnight.`);
    return { speaker: place.kind === 'home' ? 'Neighbor' : place.kind === 'motel' ? 'Motel clerk' : 'Building manager',
      text: `"${d.first} ${d.last}? Yeah, ${he(d)} lives here. Leaves early — works over at ${work.name}.${tail}"` };
  }

  if (place.id === job.places.work) {
    if (!open) return { speaker: 'Sign on the door', text: `CLOSED. Hours ${hr(place.open[0])}–${hr(place.open[1])}. Nobody around to ask.` };
    learn(job, work.id, 'Works here', true);
    if (bar && !job.roles?.[bar.id]) learn(job, bar.id, 'Goes here after work');
    const barLine = bar ? ` After shift ${he(d)} usually heads to ${bar.name}.` : ` Goes straight home after.`;
    addLead(job, bar?.id, `${work.name}: ${d.first} works ${hr(job.workStart)}–${hr(job.workEnd)}.${bar ? ` Hangs out at ${bar.name} after.` : ''}`);
    if (job.places.residence !== job.places.listedHome && !job.leads.includes(res.id) && rng() < 0.5) {
      learn(job, res.id, 'Staying here (coworker)');
      addLead(job, res.id, `Coworker mentioned ${d.first} is staying at ${res.name}.`);
    }
    return { speaker: 'Coworker', text: `"${d.first}? ${He(d)}'s on ${hr(job.workStart)} to ${hr(job.workEnd)}.${barLine} You a friend of ${his(d)}s?"` };
  }

  if (bar && place.id === bar.id) {
    if (!open) return { speaker: 'Sign on the door', text: `Opens at ${hr(place.open[0])}.` };
    learn(job, bar.id, 'Drinks here most nights', true);
    if (!job.windows?.some((w) => w.place === res.id)) learn(job, res.id, 'Lives here');
    addLead(job, null, `${bar.name}: ${d.first} drinks here most nights until about ${hr(job.barEnd)}.`);
    if (!job.leads.includes(res.id)) addLead(job, res.id, `Bartender: ${d.first} lives at ${res.name}.`);
    return { speaker: 'Bartender', text: `"${d.first}'s a regular. In here most nights till ${hr(job.barEnd)}, then back to ${res.name}. Tips like garbage. Why?"` };
  }

  // Irrelevant place.
  const lines = [
    `"Never heard of ${him(d)}."`, `"Can't help you, pal."`, `"${d.first} who?"`,
    `"You a cop? ...No? Then no."`, `"Sorry, don't know anybody by that name."`,
  ];
  return { speaker: place.kind === 'home' ? 'Resident' : 'Someone inside', text: pick(rng, lines) };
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
