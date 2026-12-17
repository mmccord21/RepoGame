// The business side: fleet, hired drivers working cases on their own, client trust, daily books.
// All state lives in state.company so it saves with the career.

const FIRST = ['Hector', 'Jolene', 'Ray', 'Dee', 'Tommy', 'Vonda', 'Luis', 'Carla', 'Ike', 'Starla', 'Boone', 'Nadine', 'Gus', 'Marisol', 'Earl'];
const NICK = ['"Tank"', '"Slim"', '"Hooks"', '"Ghost"', '"Rooster"', '"Sparky"', '"Two-Tone"', '"Lefty"', '"Moose"'];
const TRAITS = ['quiet operator', 'fast but sloppy', 'ex-tow driver', 'former bail bondsman', 'night owl', 'knows every back road', 'talks too much', 'used to work for a rival'];

export const TRUCK_TYPES = {
  hook: { name: 'Used wrecker (hook & chain)', price: 1800, insurance: 30, bonus: 0 },
  wheellift: { name: 'Wheel-lift truck', price: 4200, insurance: 45, bonus: 0.08 },
};

export function ensureCompany(s) {
  s.company ||= {};
  const c = s.company;
  c.trucks ||= [];
  c.drivers ||= [];
  c.ledger ||= [];
  c.trust ||= {};
  c.today ||= { income: 0, fuel: 0, odometer: 0, notes: [] };
  c.nextId ||= 1;
  return c;
}

export const trustOf = (s, client) => s.company?.trust?.[client] || 0;
export function changeTrust(s, client, d) {
  const c = ensureCompany(s);
  c.trust[client] = Math.max(-5, Math.min(10, (c.trust[client] || 0) + d));
}
// Clients pay a little more to agents they trust (3% per trust point).
export const trustMultiplier = (s, client) => 1 + 0.03 * Math.max(0, trustOf(s, client));

export function makeCandidates(s, rng) {
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const out = [];
  for (let i = 0; i < 3; i++) {
    const skill = 1 + Math.floor(rng() * (s.rep >= 10 ? 5 : s.rep >= 5 ? 4 : 3));
    out.push({
      name: `${pick(FIRST)} ${rng() < 0.4 ? pick(NICK) + ' ' : ''}${String.fromCharCode(65 + Math.floor(rng() * 26))}.`,
      skill, wage: 40 + skill * 22 + Math.floor(rng() * 15), trait: pick(TRAITS),
    });
  }
  return out;
}

export function buyTruck(s, type) {
  const c = ensureCompany(s), t = TRUCK_TYPES[type];
  if (!t || s.money < t.price) return null;
  s.money -= t.price;
  const truck = { id: c.nextId++, type, name: `Truck #${c.trucks.length + 2}` };   // #1 is the one you drive
  c.trucks.push(truck);
  logBook(s, `Bought ${t.name} (${truck.name}) for $${t.price}.`);
  return truck;
}

export function hire(s, idx) {
  const c = ensureCompany(s);
  const cand = c.candidates?.[idx];
  if (!cand) return null;
  const d = { ...cand, id: c.nextId++, task: null, done: 0, failed: 0 };
  c.drivers.push(d);
  c.candidates.splice(idx, 1);
  logBook(s, `Hired ${d.name} (skill ${d.skill}, $${d.wage}/day).`);
  return d;
}

export function fire(s, id) {
  const c = ensureCompany(s);
  const i = c.drivers.findIndex((d) => d.id === id);
  if (i < 0 || c.drivers[i].task) return false;
  logBook(s, `Let ${c.drivers[i].name} go.`);
  c.drivers.splice(i, 1);
  return true;
}

// Trucks not out on a job and not driven by you.
export function idleTrucks(s) {
  const c = ensureCompany(s);
  const busy = new Set(c.drivers.filter((d) => d.task).map((d) => d.task.truckId));
  return c.trucks.filter((t) => !busy.has(t.id));
}
export const idleDrivers = (s) => ensureCompany(s).drivers.filter((d) => !d.task);

export function successChance(driver, truck, job) {
  const bonus = TRUCK_TYPES[truck.type]?.bonus || 0;
  return Math.max(0.2, Math.min(0.95, 0.5 + 0.09 * driver.skill - 0.13 * (job.tier - 1) + bonus));
}

export function dispatch(s, job, absNow, rng) {
  const d = idleDrivers(s)[0], t = idleTrucks(s)[0];
  if (!d || !t) return null;
  const hours = 6 + job.tier * 4 + rng() * 6;
  d.task = { job, truckId: t.id, finishAt: absNow + hours, chance: successChance(d, t, job) };
  return d;
}

// Call every frame-ish; returns finished results for the UI to announce.
export function tickDrivers(s, absNow, rng, payoutFor) {
  const c = ensureCompany(s);
  const results = [];
  for (const d of c.drivers) {
    if (!d.task || absNow < d.task.finishAt) continue;
    const { job } = d.task;
    const ok = rng() < d.task.chance;
    if (ok) {
      const gross = payoutFor(job, s);
      const commission = Math.round(gross * 0.35);
      const net = gross - commission;
      s.money += net; s.earned += net; c.today.income += net;
      s.rep += job.tier >= 2 ? 1 : 0.5;
      changeTrust(s, job.client, 1);
      d.done++;
      logBook(s, `${d.name} recovered the ${job.vehicle.desc}: +$${net} (after $${commission} commission).`);
      results.push({ ok, driver: d, job, net });
    } else {
      const fine = 100;
      s.money -= fine; c.today.fuel += 0;
      changeTrust(s, job.client, -1);
      d.failed++;
      logBook(s, `${d.name} blew the ${job.vehicle.desc} job — owner called the cops. $${fine} citation.`);
      results.push({ ok, driver: d, job, fine });
    }
    d.task = null;
  }
  return results;
}

export function logBook(s, line) {
  const c = ensureCompany(s);
  c.today.notes.push(line);
}

// Midnight: pay the bills and close the day's books. Returns the summary.
export function closeDay(s, ownTruck) {
  const c = ensureCompany(s);
  const fuel = Math.round(c.today.odometer / 1000 * 1.6);                         // $1.60 per km you drove
  const insurance = (ownTruck ? TRUCK_TYPES.hook.insurance : 0) + c.trucks.reduce((a, t) => a + TRUCK_TYPES[t.type].insurance, 0);
  const wages = c.drivers.reduce((a, d) => a + d.wage, 0);
  const paidFuel = ownTruck ? fuel : 0;                                            // Rick covers gas in his truck
  const expenses = paidFuel + insurance + wages;
  s.money -= expenses;
  const entry = { day: s.day - 1, income: c.today.income, fuel: paidFuel, insurance, wages, net: c.today.income - expenses, notes: c.today.notes.slice(-8) };
  c.ledger.unshift(entry);
  c.ledger.length = Math.min(c.ledger.length, 14);
  c.today = { income: 0, fuel: 0, odometer: 0, notes: [] };
  c.candidates = null;                                                             // fresh applicants tomorrow
  return entry;
}
