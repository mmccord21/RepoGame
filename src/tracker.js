// Flight tracker: a plane's hidden routine, its public 30-day flight history, and scoring of the
// player's prediction (field + day + time window). Pure logic: no DOM, no three.js. DESIGN.md §4.
//
// HOW TO WIRE IT IN (Phase C, Wave 3)
//   import { generatePlane, scorePrediction } from './tracker.js';
//   import { openTracker } from './trackerui.js';            // DOM panel, brings its own CSS
//   job.plane = generatePlane(rng, { tracking: 'partial', todayDate: <game calendar date> });
//   // Office computer / laptop action "Flight tracker":
//   openTracker(job.plane, { onCommit: (pred) => { job.prediction = pred; /* travel: costs money + days */ } });
//   // On arrival at pred.field during the window (airstrip site), resolve it:
//   const r = scorePrediction(job.plane, job.prediction);    // r.caught, r.waitHours, r.outcome, r.note
//   // r.outcome: 'caught' | 'missed' (right field, wrong time) | 'miss' | 'jurisdiction' (field abroad)
// Days are integers relative to the case start (day 0 = "today"; history is days -30..-1, the
// prediction is for day 0..horizonDays-1). Times are absolute hours: t = day * 24 + hourOfDay.
// Never show describeRoutine() or whereIs() to the player: they are the hidden truth (dev/debug only).
// Owner awareness (§4) can later bend the future legs: mutate plane.legs for days >= 0 and keep history.

export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Map space is 1000 x 700, roughly nautical miles. Everything south of the border is another country.
export const MAP = { w: 1000, h: 700, borderY: 525, abroadName: 'Rep. of Ostera' };
export const CRUISE_KT = 150;

// Fictional airfields. kind: regional (can be a home base), city (business trips), fuel (cheap fuel),
// resort (getaways), ranch (private strips, one-off visits). fuel = $/gal, null = no fuel sold.
export const AIRFIELDS = [
  { id: 'QHRV', name: 'Harrow Valley Regional', kind: 'regional', x: 430, y: 170, fuel: 6.4, base: true },
  { id: 'QBLM', name: 'Bellmont Executive', kind: 'regional', x: 250, y: 120, fuel: 6.9, base: true },
  { id: 'QCDR', name: 'Cedar Ridge Municipal', kind: 'regional', x: 640, y: 150, fuel: 6.1, base: true },
  // The playable field east of town (src/sites/airstrip.js). Not a random home base: a plane case sets it (opts.home).
  { id: 'QCVA', name: 'Cedar Valley Airfield', kind: 'regional', x: 540, y: 225, fuel: 6.3, local: true },
  { id: 'QSTN', name: 'Stanton Field', kind: 'city', x: 130, y: 300, fuel: 6.8 },
  { id: 'QGRF', name: 'Granite Falls Intl', kind: 'city', x: 780, y: 280, fuel: 7.1 },
  { id: 'QOWL', name: 'Owl Creek Ranch', kind: 'ranch', x: 480, y: 285, fuel: null },
  { id: 'QTMB', name: 'Timber Butte', kind: 'ranch', x: 290, y: 255, fuel: 5.9 },
  { id: 'QPKV', name: 'Pike Valley Airpark', kind: 'fuel', x: 560, y: 395, fuel: 4.95 },
  { id: 'QDSA', name: 'Dusty Acres Strip', kind: 'fuel', x: 320, y: 455, fuel: 4.6 },
  { id: 'QMCR', name: 'McCready County', kind: 'fuel', x: 720, y: 470, fuel: 4.8 },
  { id: 'QLKS', name: 'Lakeshore Strip', kind: 'resort', x: 870, y: 110, fuel: 7.4 },
  { id: 'QPNR', name: 'Pinecrest Lodge', kind: 'resort', x: 90, y: 80, fuel: 7.8 },
  { id: 'QSDB', name: 'Sandbar Key', kind: 'resort', x: 940, y: 400, fuel: 7.6 },
  { id: 'XBLR', name: 'Bahía Lirio', kind: 'resort', x: 210, y: 625, fuel: 5.2, abroad: true },
  { id: 'XICV', name: 'Isla Corvina', kind: 'resort', x: 560, y: 665, fuel: 5.5, abroad: true },
  { id: 'XPVL', name: 'Punta Velas', kind: 'resort', x: 850, y: 615, fuel: 5.3, abroad: true },
];
const BY_ID = Object.fromEntries(AIRFIELDS.map((f) => [f.id, f]));
export const fieldById = (id) => BY_ID[id];

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const round5 = (h) => Math.round(h * 12) / 12;                       // to 5 minutes
const dist = (a, b) => Math.hypot(BY_ID[a].x - BY_ID[b].x, BY_ID[a].y - BY_ID[b].y);
export const flightHours = (a, b) => round5(dist(a, b) / CRUISE_KT + 0.25);

// The cheap-fuel field it "always" uses on the way home: low price, small detour.
function bestFuelStop(from, home, rng) {
  let best = null, bestCost = Infinity;
  for (const f of AIRFIELDS) {
    if (f.kind !== 'fuel' || f.abroad) continue;
    const cost = dist(from, f.id) + dist(f.id, home) - dist(from, home) + f.fuel * 25 + rng() * 70;
    if (cost < bestCost) { bestCost = cost; best = f.id; }
  }
  return best;
}

function makeTail(rng) {
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  return 'N' + (100 + Math.floor(rng() * 900)) + L[Math.floor(rng() * L.length)] + L[Math.floor(rng() * L.length)];
}

// ---------------- The visit routine (the playable case, opts.visit) ----------------
// The owner keeps the plane at another field and only brings it to `visit` for a short stay on two
// weekdays. Both come round within the next four days, so the file can always be won; which days and
// hours is what the history has to tell you. The rest of the week is noise to see past.
export const VISIT_KINDS = {
  turnaround: { label: 'mornings', arrive: 9, leave: 15, nights: 0 },    // in mid-morning, gone mid-afternoon
  overnight: { label: 'evenings', arrive: 17.5, leave: 7, nights: 1 },   // in for the evening, out after breakfast
};

function planVisits(rng, { home, visit, dest, dowOf, alternate, abroad, hangar }) {
  const a = 1 + Math.floor(rng() * 2);
  const b = a === 1 ? 3 + Math.floor(rng() * 2) : 4;
  const kinds = rng() < 0.5 ? ['overnight', 'turnaround'] : ['turnaround', 'overnight'];
  const rare = alternate ? Math.floor(rng() * 2) : -1;               // which one is only every other week
  const halves = (n) => Math.floor(rng() * n) * 0.5;
  const visits = [a, b].map((day, slot) => {
    const kind = kinds[slot], K = VISIT_KINDS[kind];
    return { pattern: 'visit', slot, kind, day, dow: dowOf(day), every: rare === slot ? 'biweekly' : 'weekly',
      from: home, to: visit, arrive: K.arrive + halves(kind === 'overnight' ? 6 : 4), leave: K.leave + halves(4), nights: K.nights };
  });
  // Everything else the plane does has to fit in the weekdays the visits leave free.
  const used = new Set(visits.flatMap((v) => Array.from({ length: v.nights + 1 }, (_, i) => dowOf(v.day + i))));
  const free = [0, 1, 2, 3, 4, 5, 6].filter((d) => !used.has(d));
  let run = [];
  for (const start of free) {
    if (free.includes((start + 6) % 7)) continue;
    const r = [start];
    while (r.length < 4 && free.includes((r[r.length - 1] + 1) % 7)) r.push((r[r.length - 1] + 1) % 7);
    if (r.length > run.length) run = r;
  }
  const getaway = run.length < 2 ? null : {
    pattern: 'getaway', every: rng() < 0.55 ? 'biweekly' : 'weekly', phase: rng() < 0.5 ? 0 : 1,
    dow: run[0], depart: 14 + halves(8), from: home, to: dest, nights: run.length - 1,
    returnDow: run[run.length - 1], returnAt: 11 + Math.floor(rng() * 5),
    via: abroad || rng() < 0.55 ? bestFuelStop(dest, home, rng) : null, hangar,
  };
  const spare = free.filter((d) => !getaway || !run.includes(d));
  const biz = !spare.length || rng() >= 0.65 ? null : {
    pattern: 'business', every: 'weekly', dow: pick(rng, spare), depart: 6.5 + halves(4),
    from: home, to: nearestCity(home), returnAt: 16 + halves(6),
  };
  return { visits, getaway, biz };
}

const nearestCity = (home) => AIRFIELDS.filter((f) => f.kind === 'city').sort((a, b) => dist(home, a.id) - dist(home, b.id))[0].id;

// "Tuesday evenings": what a neighbor might have noticed.
export function visitHint(plane) {
  const visits = plane.routine.filter((r) => r.pattern === 'visit');
  const v = visits.find((r) => r.every === 'weekly') ?? visits[0];
  return v ? `${DOW_LONG[v.dow]} ${VISIT_KINDS[v.kind].label}` : null;
}

/**
 * The owner gets wind that someone is looking. `at` = absolute case hour. On the ground at `field`:
 * they come and take it within the hour. Otherwise the next visit moves to late that night (in after
 * dark, out before dawn), which the history can't tell you; spooked again, they cancel it.
 * Mutates plane.legs. Returns 'leaving' | 'moved' | 'cancelled' | null (no visit ahead).
 */
export function disturbVisit(plane, field, at, rng) {
  const L = plane.legs;
  const now = whereIs(plane, 0, at);
  if (now.state === 'ground' && now.field === field) {
    const out = L.find((l) => l.from === field && l.dep > at);
    if (!out) return null;
    if (out.dep > at + 0.75) { const len = out.arr - out.dep; out.dep = round5(at + 0.75); out.arr = out.dep + len; }
    return 'leaving';
  }
  const inn = L.find((l) => l.to === field && l.dep > at);
  if (!inn) return null;
  const out = L.find((l) => l.from === field && l.dep >= inn.arr);
  const pair = [inn, out].filter(Boolean);
  const renumber = (legs) => { plane.legs = legs.sort((a, b) => a.dep - b.dep); plane.legs.forEach((l, i) => { l.id = i; }); };
  if (inn.moved) { renumber(L.filter((l) => !pair.includes(l))); return 'cancelled'; }
  const air = inn.arr - inn.dep;
  inn.arr = round5(Math.floor(inn.arr / 24) * 24 + 21.5 + rng() * 2); inn.dep = inn.arr - air; inn.moved = true;
  if (out) { const len = out.arr - out.dep; out.dep = round5(inn.arr + 5 + rng()); out.arr = out.dep + len; }
  // Whatever else it would have been doing then doesn't happen.
  const from = inn.dep - 0.5, to = (out ?? inn).arr + 0.5;
  renumber(L.filter((l) => pair.includes(l) || l.pattern === 'visit' || l.arr < from || l.dep > to));
  return 'moved';
}

// ---------------- Generation ----------------

/**
 * Make a plane with a hidden routine and its legs from day -historyDays to day +horizonDays.
 * opts: tracking ('full'|'partial'), abroad (bool: getaway is out of the country), home (field id),
 *       todayDate (Date for labels; its weekday is day 0's weekday), nowHour (hour of day 0 "now"),
 *       historyDays (30), horizonDays (14), tail,
 *       visit (field id: the plane lives elsewhere and only visits it, see above), alternate (one of the
 *       two visits is every other week).
 */
export function generatePlane(rng, opts = {}) {
  const historyDays = opts.historyDays ?? 30;
  const horizonDays = opts.horizonDays ?? 14;
  const todayDate = opts.todayDate ?? new Date(2026, 11, 17);
  const todayDow = todayDate.getDay();
  const nowHour = opts.nowHour ?? 9;
  const tracking = opts.tracking ?? (rng() < 0.5 ? 'full' : 'partial');
  const home = opts.home ?? pick(rng, AIRFIELDS.filter((f) => f.base)).id;
  const abroad = opts.abroad ?? rng() < 0.45;
  const dest = pick(rng, AIRFIELDS.filter((f) => f.kind === 'resort' && !!f.abroad === abroad)).id;
  const hangar = pick(rng, ['A', 'B', 'C', 'D']) + '-' + (1 + Math.floor(rng() * 24));

  const dowOf = (d) => (((todayDow + d) % 7) + 7) % 7;
  const visit = opts.visit ?? null;
  let visits = [], getaway = null, biz = null;
  if (visit) ({ visits, getaway, biz } = planVisits(rng, { home, visit, dest, dowOf, alternate: opts.alternate, abroad, hangar }));
  else {
    // Getaway: Thu/Fri out, home Sun/Mon, weekly or every other week, maybe via a cheap-fuel field.
    const departDow = pick(rng, [4, 5, 5]);
    const nights = departDow === 4 ? pick(rng, [3, 3, 4]) : pick(rng, [2, 3]);
    getaway = {
      pattern: 'getaway',
      every: rng() < 0.55 ? 'biweekly' : 'weekly',
      phase: rng() < 0.5 ? 0 : 1,
      dow: departDow,
      depart: 14 + Math.floor(rng() * 4) + (rng() < 0.5 ? 0.5 : 0),
      from: home, to: dest, nights,
      returnDow: (departDow + nights) % 7,
      returnAt: 11 + Math.floor(rng() * 5),
      via: abroad || rng() < 0.55 ? bestFuelStop(dest, home, rng) : null,
      hangar,
    };
    // Business hop: one weekday, out early, back the same evening. Never inside the getaway span.
    if (rng() < 0.65) {
      const span = new Set(Array.from({ length: nights + 1 }, (_, i) => (departDow + i) % 7));
      const days = [1, 2, 3].filter((d) => !span.has(d));
      biz = {
        pattern: 'business', every: 'weekly', dow: pick(rng, days),
        depart: 6.5 + Math.floor(rng() * 4) * 0.5,
        from: home, to: nearestCity(home),
        returnAt: 16 + Math.floor(rng() * 6) * 0.5,
      };
    }
  }
  const routine = [...visits, getaway, biz].filter(Boolean);

  const legs = [];
  const busy = new Set();
  const jitter = () => (rng() - 0.5) * 0.6;                            // +-18 min
  const addLeg = (from, to, dep, pattern) => {
    dep = round5(dep);
    const leg = { from, to, dep, arr: round5(dep + flightHours(from, to)), pattern, blocked: false };
    legs.push(leg);
    return leg;
  };

  const first = -historyDays - 7, last = horizonDays + 7;
  for (const v of visits) {
    for (let d = first; d <= last; d++) {
      if (dowOf(d) !== v.dow || (v.every === 'biweekly' && Math.abs(d - v.day) % 14 !== 0)) continue;
      addLeg(v.from, v.to, d * 24 + v.arrive - flightHours(v.from, v.to) + jitter(), 'visit').slot = v.slot;
      addLeg(v.to, v.from, (d + v.nights) * 24 + v.leave + jitter(), 'visit').slot = v.slot;
      for (let i = 0; i <= v.nights; i++) busy.add(d + i);
    }
  }
  let firstMatch = null;
  for (let d = first; getaway && d <= last; d++) {
    if (dowOf(d) === getaway.dow) {
      if (firstMatch === null) firstMatch = d;
      const week = Math.round((d - firstMatch) / 7);
      if (getaway.every === 'weekly' || week % 2 === getaway.phase) {
        addLeg(home, dest, d * 24 + getaway.depart + jitter(), 'getaway');
        const back = (d + getaway.nights) * 24 + getaway.returnAt + jitter();
        if (getaway.via) {
          const l1 = addLeg(dest, getaway.via, back, 'getaway');
          addLeg(getaway.via, home, l1.arr + 0.6 + rng() * 0.4, 'getaway');
        } else addLeg(dest, home, back, 'getaway');
        for (let i = 0; i <= getaway.nights; i++) busy.add(d + i);
      }
    }
  }
  if (biz) {
    for (let d = first; d <= last; d++) {
      if (dowOf(d) !== biz.dow || busy.has(d)) continue;
      addLeg(home, biz.to, d * 24 + biz.depart + jitter(), 'business');
      addLeg(biz.to, home, d * 24 + biz.returnAt + jitter(), 'business');
      busy.add(d);
    }
  }

  // One-off trips: noise the player has to see past. 1-2 in the history, maybe one ahead.
  const oneOffDests = AIRFIELDS.filter((f) => !f.abroad && f.id !== home && !f.local && (f.kind === 'ranch' || f.kind === 'city' || f.kind === 'regional'));
  const oneOffs = (rng() < 0.5 ? 1 : 2) + (rng() < 0.6 ? 1 : 0);
  for (let n = 0, tries = 0; n < oneOffs && tries < 60; tries++) {
    const future = n >= oneOffs - 1 && oneOffs > 1 && rng() < 0.5;
    const d = future ? 1 + Math.floor(rng() * (horizonDays - 2)) : -historyDays + 1 + Math.floor(rng() * (historyDays - 2));
    if (busy.has(d) || busy.has(d - 1) || busy.has(d + 1)) continue;
    const to = pick(rng, oneOffDests).id;
    const out = addLeg(home, to, d * 24 + 8.5 + rng() * 4, 'oneoff');
    addLeg(to, home, out.arr + 2 + rng() * 4, 'oneoff');
    busy.add(d); n++;
  }

  legs.sort((a, b) => a.dep - b.dep);
  legs.forEach((l, i) => { l.id = i; });

  const plane = {
    tail: opts.tail ?? makeTail(rng),
    home, hangar, tracking, routine, legs,
    today: 0, nowHour, todayDow, todayDate, historyDays, horizonDays,
  };
  if (tracking === 'partial') blockLegs(plane, rng);
  return plane;
}

// Partial tracking: the owner blocked some legs. Keep it fair: every routine leg (from -> to) still
// shows up at least once in the 30 days, and at least one leg in the history really is missing.
function blockLegs(plane, rng) {
  const hist = plane.legs.filter((l) => inHistory(plane, l));
  const key = (l) => `${l.slot ?? ''}:${l.from}>${l.to}`;
  const need = {};                                   // visits must show twice, so there's a pattern to read
  for (const l of hist) if (l.pattern !== 'oneoff') need[key(l)] = Math.min(l.pattern === 'visit' ? 2 : 1, (need[key(l)] || 0) + 1);
  for (let tries = 0; tries < 40; tries++) {
    for (const l of plane.legs) {
      const abroad = BY_ID[l.from].abroad || BY_ID[l.to].abroad;
      l.blocked = rng() < (abroad ? 0.35 : 0.2);
    }
    const seen = {};
    for (const l of hist) if (!l.blocked) seen[key(l)] = (seen[key(l)] || 0) + 1;
    if (Object.entries(need).every(([k, n]) => (seen[k] || 0) >= n) && hist.some((l) => l.blocked)) return;
  }
  for (const l of plane.legs) l.blocked = false;                  // fallback: hide only a one-off
  const noise = hist.find((l) => l.pattern === 'oneoff') ?? hist[0];
  if (noise) noise.blocked = true;
}

const inHistory = (plane, l) => l.dep >= -plane.historyDays * 24 && l.arr <= plane.nowHour;

// ---------------- What the player sees ----------------

/**
 * Public history, newest first. Rows: { kind: 'leg', leg } or
 * { kind: 'gap', lastField, nextField, from, to } where from/to are absolute hours of the silence
 * (nextField null = not seen since). Blocked legs never appear; the gaps they leave are the clue.
 */
export function history(plane) {
  const visible = plane.legs.filter((l) => inHistory(plane, l) && !l.blocked);
  const hiddenAfter = plane.legs.some((l) => inHistory(plane, l) && l.blocked && (!visible.length || l.dep > visible[visible.length - 1].dep));
  const rows = [];
  for (let i = 0; i < visible.length; i++) {
    const l = visible[i], prev = visible[i - 1];
    if (prev && prev.to !== l.from) rows.push({ kind: 'gap', lastField: prev.to, nextField: l.from, from: prev.arr, to: l.dep });
    rows.push({ kind: 'leg', leg: l });
  }
  const tail = visible[visible.length - 1];
  if (tail && hiddenAfter) rows.push({ kind: 'gap', lastField: tail.to, nextField: null, from: tail.arr, to: plane.nowHour });
  return rows.reverse();
}

/** Hidden truth: where the plane is at (day, hour). { state: 'ground', field } or { state: 'air', from, to, leg }. */
export function whereIs(plane, day, hour) {
  const t = day * 24 + hour;
  let field = plane.legs[0]?.from ?? plane.home;
  for (const l of plane.legs) {
    if (t < l.dep) break;
    if (t < l.arr) return { state: 'air', from: l.from, to: l.to, leg: l };
    field = l.to;
  }
  return { state: 'ground', field };
}

/** Hidden truth: intervals [from, to) the plane sits on the ground at a field (absolute hours). */
export function groundTimes(plane, field) {
  const out = [];
  const L = plane.legs;
  if (L.length && L[0].from === field) out.push({ from: -Infinity, to: L[0].dep });
  for (let i = 0; i < L.length; i++) {
    if (L[i].to === field) out.push({ from: L[i].arr, to: L[i + 1] ? L[i + 1].dep : Infinity });
  }
  return out;
}

/**
 * Score a prediction { field, day, from, to } (from/to = hour of day, to > from).
 * Caught = the plane is on the ground there for at least 30 min of the window.
 * Returns { outcome, caught, waitHours, groundHours, deltaHours, atHome, windowHours, note }.
 */
export function scorePrediction(plane, pred) {
  const f = BY_ID[pred.field];
  const ws = pred.day * 24 + pred.from, we = pred.day * 24 + pred.to;
  const base = { field: pred.field, windowHours: pred.to - pred.from, atHome: pred.field === plane.home, caught: false, waitHours: null, groundHours: 0, deltaHours: null };
  if (!f) return { ...base, outcome: 'miss', note: 'Unknown field.' };
  if (f.abroad) return { ...base, outcome: 'jurisdiction', note: `${f.name} is in ${MAP.abroadName}. No authority there: catch it at its first fuel stop back across the border.` };

  const ground = groundTimes(plane, pred.field);
  for (const g of ground) {
    const overlap = Math.min(we, g.to) - Math.max(ws, g.from);
    if (overlap >= 0.5) {
      const wait = Math.max(0, g.from - ws);
      const note = base.atHome
        ? `It's home (${plane.hangar}): the owner's turf, so expect locks and eyes on it.`
        : wait > 0 ? `You waited ${fmtDuration(wait)} before it taxied in.` : 'It was already sitting on the ramp when you got there.';
      return { ...base, outcome: 'caught', caught: true, waitHours: wait, groundHours: overlap, note };
    }
  }
  // Right field, wrong time? Report how far off (positive = it came after your window).
  let delta = null;
  for (const g of ground) {
    const d = g.from >= we ? g.from - we : g.to <= ws ? g.to - ws : 0;
    if (Math.abs(d) <= 36 && (delta === null || Math.abs(d) < Math.abs(delta))) delta = d;
  }
  if (delta !== null) {
    return { ...base, outcome: 'missed', deltaHours: delta,
      note: delta > 0 ? `Nothing during your window. It showed up ${fmtDuration(delta)} after you left.` : `The line guy says it left ${fmtDuration(-delta)} before you got there.` };
  }
  return { ...base, outcome: 'miss', note: 'No sign of it. The line guy hasn\'t seen that tail number all week.' };
}

// ---------------- Labels ----------------

export const dayOf = (t) => Math.floor(t / 24);
export const hourOf = (t) => t - Math.floor(t / 24) * 24;
export const dowName = (plane, day) => DOW[(((plane.todayDow + day) % 7) + 7) % 7];
export function fmtClock(h) {
  const m = Math.round(h * 60);
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}
export function fmtDuration(h) {
  const m = Math.round(h * 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ' ' + String(m % 60).padStart(2, '0') + 'm' : ''}`;
}
/** 'Thu 10 Dec' for a case day. */
export function dayLabel(plane, day) {
  const d = new Date(plane.todayDate.getFullYear(), plane.todayDate.getMonth(), plane.todayDate.getDate() + day);
  return `${DOW[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
/** 'Thu 10 Dec 16:35' for an absolute hour. */
export const fmtStamp = (plane, t) => `${dayLabel(plane, dayOf(t))} ${fmtClock(hourOf(t))}`;

/** Dev/debug only: the routine in plain words (this is the answer key). */
export function describeRoutine(plane) {
  const lines = [`${plane.tail}, based at ${plane.home} hangar ${plane.hangar}, tracking ${plane.tracking}.`];
  for (const r of plane.routine) {
    const every = r.every === 'weekly' ? 'Every' : 'Every other';
    if (r.pattern === 'visit') {
      lines.push(`${every} ${DOW_LONG[r.dow]}: in at ${r.to} ~${fmtClock(r.arrive)}, out ~${fmtClock(r.leave)}${r.nights ? ' next morning' : ''}.`);
    } else if (r.pattern === 'getaway') {
      lines.push(`${every} ${DOW_LONG[r.dow]} ~${fmtClock(r.depart)}: ${r.from} -> ${r.to}${BY_ID[r.to].abroad ? ' (abroad)' : ''}; back ${DOW_LONG[r.returnDow]} ~${fmtClock(r.returnAt)}` +
        (r.via ? ` via ${r.via} (fuel $${BY_ID[r.via].fuel.toFixed(2)})` : ' direct') + `.`);
    } else {
      lines.push(`${every} ${DOW_LONG[r.dow]} ~${fmtClock(r.depart)}: ${r.from} -> ${r.to}, back ~${fmtClock(r.returnAt)}.`);
    }
  }
  const blocked = plane.legs.filter((l) => l.blocked && inHistory(plane, l)).length;
  const oneoffs = plane.legs.filter((l) => l.pattern === 'oneoff').length / 2;
  lines.push(`${oneoffs} one-off trip(s); ${blocked} leg(s) blocked in the 30-day history.`);
  return lines;
}
