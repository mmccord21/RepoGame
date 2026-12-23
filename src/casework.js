// The case file, shared by every site: opening and closing jobs, the inspection card, specialists,
// yard surprises at settlement, knocking on doors, deadlines and the end-of-day books.
// Site-specific bits go through site hooks (onJobEnd, dropCase, beforeKnock; see src/sites/index.js).
import { CAR_MODELS } from './models.js';
import { meet, answer, inHours, payoutFor, CLIENTS, learn } from './jobs.js';
import * as Calls from './calls.js';
import * as Prep from './prep.js';
import { saveState } from './state.js';
import * as UI from './ui.js';
import * as Biz from './company.js';
import { jobWorld, findPlace } from './towns.js';
import { G, rng, fmt, chasing, populateSites } from './game.js';
import { backToTruck } from './player.js';
import { openCall } from './callflow.js';
import { openDoor, atDoor } from './doorstep.js';

export const carDesc = (job) => `${job.vehicle.colorName.toLowerCase()} ${CAR_MODELS[job.vehicle.model]?.label || job.vehicle.desc}`;

// ---------------- Job lifecycle ----------------
// s.offers now holds files from missed calls (voicemail). Lenders deliver work by phone.
export function ensureOffers() {
  G.state.offers ||= [];
}

export function startJob(job) {
  const s = G.state;
  Calls.ensureTerms(job, rng);
  Prep.rollCase(job, rng);
  job.odo ||= 0;
  s.job = job;
  if (job.clue && !job.clueApplied) {
    job.clueApplied = true;
    const who = job.client === 'rick' ? 'Rick' : CLIENTS[job.client].contact;
    job.notes.push(`On the call, ${who}: ${job.clue.note}`);
    if (job.clue.lead && !job.leads.includes(job.clue.lead)) {
      job.leads.push(job.clue.lead);
      learn(job, job.clue.lead, job.kind === 'boat' ? 'Maybe keeps the boat here' : 'Card swipe here (work?)');
    }
  }
  if (s.upgrades.skipTrace && !job.leads.includes(job.places.residence)) {
    job.leads.push(job.places.residence);
    job.notes.push(`Skip-trace hit: utility hookup for ${job.debtor.name} at ${findPlace(G.world, job.places.residence, job.town).label}.`);
  }
  s.offers = (s.offers || []).filter((o) => o !== job && o.id !== job.id);
  // A lender who agreed to advance travel money pays it when you take the file (prep.settleExpenses squares it up).
  if (job.expenses?.advance && !job.advancePaid) {
    job.advancePaid = true;
    s.money += job.expenses.advance;
    UI.toast(`Travel advance from ${CLIENTS[job.client].name}: +$${job.expenses.advance}`, 'money');
  }
  job.deadline = s.day + (job.deadlineDays || 3);
  G.waypointId = job.leads[job.leads.length - 1];
  populateSites(job.seed);
  resetHook();
  saveState(s);
  UI.toast(`New case: ${job.vehicle.desc} (${job.debtor.name})`);
}

export function endJob(success, { locateFee = false } = {}) {
  const s = G.state, job = s.job;
  if (!job) return;
  if (G.mode !== 'truck') backToTruck();
  Biz.ensureCompany(s);
  if (success) {
    const pay = payoutFor(job, s);
    s.money += pay; s.earned += pay; s.rep += job.tier; s.jobsDone++;
    s.company.today.income += pay;
    Biz.changeTrust(s, job.client, job.rush ? 2 : 1);
    // Travel the lender agreed to cover comes back now (minus any advance you already had).
    const ex = Prep.settleExpenses(job);
    if (ex.due) { s.money += ex.due; s.company.today.income += ex.due; }
    const costs = Prep.costTotal(job), fuel = Prep.caseFuel(job, s), profit = pay - costs - fuel + ex.covered;
    Biz.logBook(s, `Recovered the ${job.vehicle.desc}${job.rush ? ' (RUSH)' : ''}: +$${pay}${costs + fuel ? `, case costs $${costs + fuel}, profit $${profit}` : ''}.`);
    UI.toast(`Repo complete! +$${pay}  +${job.tier} rep`, 'money');
    const boss = job.client === 'rick' ? 'Big Rick' : CLIENTS[job.client].name;
    const line = job.client === 'rick'
      ? `"Nice work. That's $${pay} for you. ${s.rep >= 3 && !s.upgrades.ownTruck ? "You know, you'd make a lot more with your own truck. Check the shop on your phone." : 'Got more when you want it. Check your phone.'}"`
      : `Payment of $${pay} received for the ${job.vehicle.desc}. Thank you for your service.`;
    UI.showCard({ title: `Case #${String(job.id).replace(/\D/g, '').slice(-4).padStart(4, '0')}: recovered`, html: endCardHtml(job, pay, fuel, profit, boss, line, ex), options: [{ label: 'Close the file' }] });
  } else if (locateFee && job.confirmed) {
    // You found it but didn't get it in time: the client still pays a locate fee.
    const fee = Math.round(payoutFor(job, s) * 0.2);
    s.money += fee; s.earned += fee; s.company.today.income += fee;
    s.jobsFailed++;
    Biz.logBook(s, `Locate fee on the ${job.vehicle.desc}: +$${fee}.`);
    UI.toast(`Locate fee: +$${fee} (you found it, at least).`, 'money');
  } else {
    s.jobsFailed++;
    s.rep = Math.max(0, s.rep - 1);
    Biz.changeTrust(s, job.client, -1);
    Biz.logBook(s, `Lost the ${job.vehicle.desc} file.`);
    if (job.pushed && job.client !== 'rick') {
      Biz.changeTrust(s, job.client, -1);
      UI.toast(`${CLIENTS[job.client].name} remembers you pushed for a bigger fee. Trust −1 more.`, 'bad');
    }
  }
  if (!success && job.advancePaid) {   // lose the file and the lender takes the travel advance back
    s.money -= job.expenses.advance;
    UI.toast(`${CLIENTS[job.client].name} takes back the travel advance: −$${job.expenses.advance}`, 'bad');
  }
  for (const site of G.sites) site.onJobEnd?.(success);   // e.g. the recovered car goes into the impound lot
  s.job = null;
  G.waypointId = null;
  resetHook();
  ensureOffers();
  saveState(s);
}

// The case was pulled (deadline, bust, abandoned): sites drop the asset, the file closes as a failure,
// and the props are re-rolled.
export function pullCase(opts) {
  for (const site of G.sites) site.dropCase?.();
  endJob(false, opts);
  populateSites(Math.floor(rng() * 1e9));
}

// The end card: what you were paid, what the case cost you, what you kept.
function endCardHtml(job, pay, fuel, profit, boss, line, ex = {}) {
  const m = Calls.money;
  const rows = [`<tr><td>Fee to you</td><td>${m(pay)}</td></tr>`];
  if (ex.covered) rows.push(`<tr><td>Travel the lender covers${ex.advance ? ` (incl. ${m(ex.advance)} advance)` : ''}</td><td>${m(ex.covered)}</td></tr>`);
  for (const c of job.costs || []) rows.push(`<tr><td>${c.label}</td><td class="neg">−${m(c.amt)}</td></tr>`);
  if (fuel) rows.push(`<tr><td>Truck fuel (billed tonight)</td><td class="neg">−${m(fuel)}</td></tr>`);
  rows.push(`<tr class="total"><td>Profit</td><td class="${profit >= 0 ? 'pos' : 'neg'}">${profit < 0 ? '−' : ''}${m(Math.abs(profit))}</td></tr>`);
  const extra = job.twists?.property && job.twistDone?.property === 0
    ? `<div class="meta">${job.debtor.first} has 10 days to reclaim personal property.</div>` : '';
  return `<div class="meta">${job.vehicle.desc} · ${job.debtor.name}</div>
    <table class="pl">${rows.join('')}</table>${extra}
    <div class="quote"><b>${boss}:</b> ${line}</div>`;
}

// ---------------- Prep: inspect, specialists, yard surprises ----------------
// Sites call this the first time you get a close look at the confirmed asset.
export function inspectAsset() {
  const job = G.state.job;
  if (!job || job.inspected) return;
  job.inspected = true;
  const probs = Prep.openProblems(job);
  const what = job.kind === 'boat' ? `"${job.vehicle.name}"` : `the ${carDesc(job)}`;
  if (!probs.length) {
    job.notes.push(`Looked over ${what}: no problems (${fmt()}).`);
    UI.toast(`You look over ${what}. Clean. Nothing in your way.`, 'money');
    saveState(G.state);
    return;
  }
  const plan = Prep.prepPlan(job, G.state);
  const lines = probs.map((k) => {
    const p = Prep.PROBLEMS[k];
    const tool = p.kit.find((id) => Prep.carrying(G.state, id));
    const fix = tool ? `✔ ${Prep.KIT[tool].name} in the truck.`
      : p.blocks ? `✖ Nothing in the truck for this. It won't start.`
      : p.slow ? `✖ No fuel can. You'd have to run it slow.`
      : `✖ No ${p.kit.map((id) => Prep.KIT[id].name.toLowerCase()).join(' or ')}. You'd have to ${p.bruteVerb} (slower, louder).`;
    return `<li><b>${p.label}.</b> ${p.see}<br><span class="${tool ? 'pos' : 'neg'}">${fix}</span></li>`;
  });
  job.notes.push(`Looked over ${what} (${fmt()}): ${probs.map((k) => Prep.PROBLEMS[k].label.toLowerCase()).join(', ')}.`);
  saveState(G.state);
  UI.showCard({ title: 'Will it even move?', html: `<div class="meta">You take a slow walk past ${what}.</div><ul class="probs">${lines.join('')}</ul>
    <div class="meta">${plan.blocked || plan.steps.length || plan.slow ? 'Options: do it the hard way, call a specialist from your phone (Case tab), or go back to the yard for the right kit.' : 'Your kit covers it.'}</div>`,
    options: [{ label: 'Got it' }, { label: 'Open the Case tab', act: () => UI.openPhone('case') }] });
}

export function callSpecialist(k) {
  const s = G.state, job = s.job, p = Prep.PROBLEMS[k];
  if (!job || !p || job.fixed?.[k] || !job.cond?.[k]) return;
  if (chasing() || G.hook.blown) { UI.toast("Nobody's coming out with the cops on the way.", 'bad'); return; }
  s.money -= p.pro.cost;
  Prep.addCost(job, p.pro.who, p.pro.cost);
  job.fixed[k] = true;
  passTime(p.pro.hours);
  job.notes.push(`${p.pro.who} ($${p.pro.cost}): ${p.pro.done} (${fmt()})`);
  UI.toast(`${p.pro.who}: ${p.pro.done} −$${p.pro.cost}`, 'money');
  if (job.kind !== 'boat' && G.target && !job.hooked) UI.toast(`That took ${p.pro.hours < 1 ? `${Math.round(p.pro.hours * 60)} minutes` : 'an hour'}. Check it's still there.`);
  saveState(s);
}

export function passTime(h) {
  const s = G.state;
  s.hours += h;
  while (s.hours >= 24) { s.hours -= 24; s.day++; checkDeadline(); closeBooks(); }   // a long wait can cross several days
}

// Delivered: work through the surprises one decision at a time, then settle.
export function startSettlement() {
  const job = G.state.job;
  if (!job || job.settling) return;
  job.settling = true;
  job.twistDone ||= {};
  const queue = Prep.twistChoices(job).filter((t) => job.twistDone[t.id] == null);
  const next = () => {
    const tw = queue.shift();
    if (!tw) { endJob(true); return; }
    UI.showCard({ title: tw.title, html: `<div>${tw.text}</div>`, options: tw.options.map((o, i) => ({ label: o.label, act: () => { applyTwist(job, tw, o, i); next(); } })) });
  };
  next();
}
function applyTwist(job, tw, o, i) {
  const s = G.state;
  job.twistDone[tw.id] = i;
  if (o.hours) passTime(o.hours);
  if (o.cost) { s.money -= o.cost; Prep.addCost(job, o.costLabel, o.cost); }
  if (o.rep) s.rep += o.rep;
  if (o.trust) Biz.changeTrust(s, job.client, o.trust);
  if (o.risk === 'complaint' && rng() < 0.5) {
    s.money -= 100; Prep.addCost(job, 'Property complaint', 100);
    Biz.changeTrust(s, job.client, -1);
    UI.toast(`${job.debtor.first} filed a complaint about missing property. −$100, trust −1.`, 'bad');
  }
  if (o.risk === 'visitors') s.visitors = { day: s.day + 1, debtor: job.debtor.name };
  job.notes.push(o.note);
}

// The noise meter (shared by every site) and the angry owner it can bring out.
export function resetHook() {
  G.hook = { active: false, progress: 0, alert: 0, blown: false };
  if (G.owner) { G.scene.remove(G.owner.mesh); G.owner = null; }
}

// ---------------- Knocking on doors ----------------
// Somebody comes to the door (doorstep.js stages it) and you pick an approach (jobs.js plays it out).
const STANCE = { gossip: 'hips', protective: 'crossed', hustler: 'phone', cautious: null };

export function talkAt(place) {
  const s = G.state, job = s.job;
  if (atDoor()) return;
  if (chasing() || G.hook.active || G.hook.blown) { UI.toast('Not now.'); return; }
  if (place.kind === 'impound') return talkToRick(place);
  if (!job) return passerby(place);

  const after = G.sites.map((site) => site.beforeKnock?.(job)).filter(Boolean);
  const world = jobWorld(job, G.world);
  const desk = G.sites.some((site) => site.guards?.(job, place));
  const enc = meet(job, world, place, s.hours, rng, { day: s.day, desk });
  if (enc.nobody) {                       // a sign or a locked door: nothing to stage
    UI.showDialog(enc.speaker, enc.text);
    for (const f of after) f();
    saveState(s);
    return;
  }

  let visit = null;
  const choose = (choice) => {
    if (s.job !== job) return;
    if (choice.cost > s.money) { UI.toast(`You don't have $${choice.cost}.`, 'bad'); ask(); return; }
    const before = job.leads.length;
    const r = answer(job, world, place, enc, choice.id, rng);
    if (r.tip) {
      const tag = r.tag || 'Tips';
      s.money -= r.tip;
      Prep.addCost(job, tag, r.tip);
      UI.toast(`−$${r.tip} (${tag.toLowerCase()})`);
    }
    if (r.spooked) {
      job.notes.push(`${r.warned} (${fmt()}).`);
      UI.toast(`${r.warned}.`, 'bad');
    }
    visit.react(r.mood);
    if (r.text) UI.showDialog(r.speaker, r.text);
    if (!r.blocked) for (const f of after) f(r.told);
    if (job.leads.length > before) {
      const newest = job.leads[job.leads.length - 1];
      UI.toast(`New lead: ${findPlace(G.world, newest, job.town).label}`);
      G.waypointId = newest;
    }
    saveState(s);
  };
  const ask = () => UI.showCard({
    title: enc.title,
    html: `<div class="meta">${enc.cue}</div><div class="quote">${enc.greeting}</div>`,
    options: enc.choices.map((c) => ({ label: c.label, act: () => choose(c) })),
  });
  const who = enc.who === 'debtor' ? job.debtor.name : `${job.seed}:${place.id}`;
  visit = openDoor(place, { id: who, gender: enc.gender, pose: STANCE[enc.temper] }, ask);
}

// No case file: they still come to the door, they just don't know why you're there.
function passerby(place) {
  if (place.open && !inHours(G.state.hours, place.open)) { UI.showDialog('Sign on the door', 'Closed. Nobody around.'); return; }
  openDoor(place, { id: place.id }, () => UI.showDialog('Resident', '"Can I help you?" (You don\'t have an active case.)'));
}

// Rick steps out of his office. He has advice on an open case, and work when you have none.
function talkToRick(place) {
  const s = G.state, job = s.job;
  if (job?.hooked) return;
  openDoor(place, { rick: true, pose: 'hips' }, () => {
    if (!job) openCall(Calls.makeCallJob(G.world, rng, s, { client: 'rick' }), 'inPerson');
    else UI.showDialog('Big Rick', `"Still looking for ${job.debtor.first}'s ${job.vehicle.model}? Check your leads. Late nights are your friend — people sleep, streets are empty. Can't find where they sleep? Sit on their work at quitting time and follow 'em home. And if they get spooked, check under tarps."`);
  });
}

// The "[E] Knock / Ask around / Talk to Rick" prompt at a door. range: how close you must be.
// keepBest(d, best): whether a door at distance d should replace the current best prompt.
export function doorPrompt(x, z, range, best, keepBest, onFoot = false) {
  for (const p of G.world.places) {
    const d = Math.hypot(p.door.x - x, p.door.z - z);
    if (d < range && (!best || keepBest(d, best))) {
      const verb = p.kind === 'impound' && !onFoot ? 'Talk to Rick' : p.kind === 'home' ? 'Knock' : 'Ask around';
      best = { d, text: `[E] ${verb} — ${p.name}`, action: () => talkAt(p) };
    }
  }
  return best;
}

// ---------------- Company: drivers & books ----------------
export function updateCompany() {
  const s = G.state, c = Biz.ensureCompany(s);
  if (!c.candidates) c.candidates = Biz.makeCandidates(s, rng);
  const absNow = (s.day - 1) * 24 + s.hours;
  for (const r of Biz.tickDrivers(s, absNow, rng, payoutFor)) {
    if (r.ok) UI.toast(`📞 ${r.driver.name}: "Got the ${r.job.vehicle.desc}." +$${r.net}`, 'money');
    else UI.toast(`📞 ${r.driver.name}: "Owner came out swinging, cops showed. Sorry boss." −$${r.fine}`, 'bad');
    saveState(s);
  }
}
export function closeBooks() {
  const s = G.state;
  if (s.offers?.length) Biz.logBook(s, `${s.offers.length} unreturned call${s.offers.length === 1 ? '' : 's'} went to other agents.`);
  s.offers = [];                                 // voicemails expire at midnight
  // Said nothing about the contraband? Somebody comes looking for it.
  if (s.visitors && s.day >= s.visitors.day) {
    const v = s.visitors; s.visitors = null;
    if (rng() < 0.6) {
      const dmg = 250;
      s.money -= dmg;
      Biz.logBook(s, `Break-in at the yard: −$${dmg} in damages.`);
      if (!s.upgrades.ownTruck) Biz.changeTrust(s, 'rick', -1);
      UI.queueDialog('Big Rick', `"Somebody cut the fence last night and tore apart the car from the ${v.debtor} file. Didn't take a thing that was ours. Whatever they were after, I don't want to know. That's $${dmg} for the fence${s.upgrades.ownTruck ? '' : ", and it's coming out of your pay"}."`);
    }
  }
  const e = Biz.closeDay(s, !!s.upgrades.ownTruck);
  if (e.income || e.fuel || e.insurance || e.wages) {
    const lines = [`Income: $${e.income}`];
    if (e.fuel) lines.push(`Fuel: −$${e.fuel}`);
    if (e.insurance) lines.push(`Insurance: −$${e.insurance}`);
    if (e.wages) lines.push(`Driver wages: −$${e.wages}`);
    UI.queueDialog(`Day ${e.day} books`, `${lines.join(' · ')}  →  Net ${e.net >= 0 ? '+' : '−'}$${Math.abs(e.net)}. ${s.money < 0 ? "You're in the red — get some repos done!" : ''}`);
  }
  saveState(s);
}

// ---------------- Case deadlines ----------------
export function checkDeadline() {
  const s = G.state, job = s.job;
  if (!job || job.hooked || job.delivered || !job.deadline || s.day <= job.deadline) return;
  if (G.planeRepo?.inFlight()) return;           // they'll take it if it's already in the air: decided on landing
  const client = job.client === 'rick' ? 'Big Rick' : CLIENTS[job.client].name;
  UI.queueDialog(client, job.confirmed
    ? `"We're pulling the ${job.vehicle.desc} file — you had until Day ${job.deadline}. You did locate it, so we'll cut you a locate fee."`
    : `"We're pulling the ${job.vehicle.desc} file. You had until Day ${job.deadline}. We'll give it to someone else."`);
  pullCase({ locateFee: true });
}
