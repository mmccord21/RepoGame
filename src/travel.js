// Highway travel between towns. Only the town you're in is built, so leaving saves the game and
// reloads into the next one, with the drive on screen while it loads (index.html puts that screen up
// before the game code arrives). Gas, time and whatever happens on the way are settled on arrival.
import { G, rng, chasing } from './game.js';
import { TOWNS, HOME_TOWN, tripBetween, townOfPlace, knownTown } from './towns.js';
import { saveState } from './state.js';
import * as UI from './ui.js';
import * as Prep from './prep.js';
import * as Biz from './company.js';
import { passTime } from './casework.js';
import { nextStop, learn, pronouns } from './jobs.js';

const EVENT_CHANCE = 0.28;
let armed = true;           // false until you back away from the highway again

// ---------------- Leaving ----------------
// Called every frame: driving far enough down the highway asks where you're headed.
export function updateHighway() {
  const T = G.truck, exit = G.world.exit;
  if (G.mode !== 'truck' || T.z > exit.z || Math.abs(T.x) > 12) { if (T.z > exit.z + 8) armed = true; return; }
  if (!armed || G.cardOpen) return;
  armed = false;
  offerTrip();
}

function offerTrip() {
  const s = G.state, here = s.town, own = s.upgrades.ownTruck;
  G.truck.speed = 0;
  if (chasing() || G.hook.blown || G.hook.active) { UI.toast('Not with this on your tail. Deal with it first.', 'bad'); turnAround(); return; }
  const options = Object.values(TOWNS).filter((t) => t.id !== here).map((t) => {
    const trip = tripBetween(here, t.id);
    const mine = s.job && !s.job.hooked && knownTown(s.job) === t.id ? ' · your case is there' : '';
    return { label: `${t.name}: ${trip.min} min, ${own ? `$${trip.gas} gas` : "Rick's gas"}${mine}`, act: () => depart(t.id) };
  });
  options.push({ label: 'Turn around', act: turnAround });
  UI.showCard({ title: 'Highway 9', html: `<div>Leaving ${TOWNS[here].name}. Where to?</div>`, options });
}

function turnAround() {
  Object.assign(G.truck, { x: -3.5, z: G.world.exit.z + 26, rot: 0, speed: 0 });
  G.truck.sync();
}

export function depart(to) {
  const s = G.state, from = s.town, trip = tripBetween(from, to);
  if (!TOWNS[to] || to === from) return;
  s.trip = { from, to, fromName: TOWNS[from].name, toName: TOWNS[to].name, min: trip.min, gas: s.upgrades.ownTruck ? trip.gas : 0, waypoint: G.waypointId || null };
  s.town = to;
  G.leaving = true;           // the game loop stops: this world is the wrong town now
  saveState(s);
  location.reload();
}

// A repo flight from one town's field to another's: the same save-and-reload, with the airplane
// (saved on the job by sites/planerepo.js) picked up again on approach at the other end.
export function departByAir(to, min) {
  const s = G.state, from = s.town;
  s.trip = { air: true, from, to, fromName: TOWNS[from].name, toName: TOWNS[to].name, min, gas: 0 };
  s.town = to;
  G.leaving = true;
  saveState(s);
  location.reload();
}

// ---------------- Arriving ----------------
// Gas and mishaps go on the case file (where a lender may pay them back) only if the drive was for the case.
const forCase = (job, t) => !!job && (job.hooked ? t.to === HOME_TOWN : [t.from, t.to].includes(knownTown(job)));

// The new town is built. Settle the trip, then let them pull in.
export function arrive() {
  const s = G.state, t = s.trip;
  if (!t) return;
  s.trip = null;
  // The GPS keeps pointing at what you drove here for.
  const here = (id) => townOfPlace(id, s.job?.town || s.town) === s.town;
  const wp = t.waypoint && here(t.waypoint) ? t.waypoint : s.job && !s.job.hooked ? [...s.job.leads].reverse().find(here) : null;
  if (wp) G.waypointId = wp;
  const lines = [t.air ? `${t.min} minutes in the air. The runway is coming up.` : `${t.min} minutes on Highway 9.`];
  if (t.gas) {
    s.money -= t.gas;
    const onCase = forCase(s.job, t);
    if (onCase) Prep.addCost(s.job, `Highway gas to ${t.toName}`, t.gas, 'travel');
    else Biz.logBook(s, `Highway gas to ${t.toName}: −$${t.gas}.`);
    lines.push(`Gas: −$${t.gas}${onCase ? ' (on the case)' : ''}.`);
  }
  G.overlayOpen = true;       // hold the game until they pull in
  passTime(t.min / 60);
  saveState(s);

  const screen = document.getElementById('trip'), text = document.getElementById('tripText'), go = document.getElementById('tripGo');
  text.innerHTML = lines.join('<br>');
  go.textContent = t.air ? 'Take the controls' : `Pull into ${t.toName}`;
  go.classList.remove('hidden');
  const done = () => {
    removeEventListener('keydown', onKey);
    screen.classList.add('hidden');
    document.body.classList.remove('travelling');
    G.overlayOpen = false;
    if (!t.air && rng() < EVENT_CHANCE) roadEvent(t);
  };
  const onKey = (e) => { if (e.code === 'Enter' || e.code === 'KeyE') done(); };
  go.onclick = done;
  addEventListener('keydown', onKey);
}

// Something that happened on the way, told as you pull in. `kind` forces one (playtesting).
export function roadEvent(trip, kind = null) {
  const s = G.state, job = s.job;
  const pool = ['flat'];
  if (job && !job.kind && job.hooked) pool.push('debtor', 'debtor');
  if (job && !job.kind && !job.hooked && job.town === s.town) pool.push('tip', 'tip');
  const pickKind = kind || pool[Math.floor(rng() * pool.length)];
  const after = (msg, type) => { if (msg) UI.toast(msg, type); saveState(s); };
  const pay = (amt, label) => { s.money -= amt; if (trip ? forCase(job, trip) : job) Prep.addCost(job, label, amt, 'travel'); else Biz.logBook(s, `${label}: −$${amt}.`); };

  if (pickKind === 'flat') {
    UI.showCard({ title: 'Flat tire', html: '<div>A rear tire let go somewhere past the county line.</div>', options: [
      { label: 'Change it yourself (40 min)', act: () => { passTime(40 / 60); after('Back on the road, a bit greasy.'); } },
      { label: 'Call roadside help ($90, 10 min)', act: () => { pay(90, 'Roadside help'); passTime(10 / 60); after('−$90. That was quick.'); } },
    ] });
  } else if (pickKind === 'debtor' && job) {
    const d = job.debtor, { He, him, his } = pronouns(d);
    UI.showCard({ title: 'On your bumper', html: `<div>${d.first} has been on your bumper for ten miles, leaning on the horn.</div>`, options: [
      { label: 'Pull over and talk (20 min)', act: () => {
        passTime(20 / 60);
        if (rng() < 0.65) after(`${d.first} cools off and lets you go. ${He} just wanted to be heard.`);
        else { pay(120, 'Scratched paint'); after(`${d.first} keys your truck on the way back to ${his} ride. −$120.`, 'bad'); }
      } },
      { label: 'Floor it', act: () => {
        if (rng() < 0.55) after(`You lose ${him} at the next on-ramp.`);
        else { pay(150, 'Speeding ticket'); after(`A trooper pulls you over instead of ${him}. −$150.`, 'bad'); }
      } },
      { label: 'Call the sheriff and wait (45 min)', act: () => { passTime(45 / 60); after(`A deputy has a word with ${him}. ${He} won't be back today.`); } },
    ] });
  } else if (pickKind === 'tip' && job) {
    const at = nextStop(job, G.world, s.hours)?.place;
    if (!at) return;
    const car = `${job.vehicle.colorName.toLowerCase()} ${job.vehicle.model}`;
    if (!job.leads.includes(at.id)) job.leads.push(at.id);
    learn(job, at.id, 'Gas station clerk sees it here');
    job.notes.push(`Gas station clerk: ${job.debtor.first}'s ${car} is usually at ${at.name} around this time.`);
    G.waypointId = at.id;
    UI.showCard({ title: 'At the pumps', html: `<div>"That ${car}? ${job.debtor.first}'s. This time of day you'll find it at ${at.name}."</div>`, options: [
      { label: 'Thanks', act: () => after(`GPS set: ${at.name}.`) },
    ] });
  }
}

// ---------------- GPS ----------------
// Where the GPS should send you when what you're after is in another town: down the highway.
export function awayWaypoint() {
  const s = G.state, job = s.job;
  let town = null;
  if (G.waypointId) town = townOfPlace(G.waypointId, job?.town || s.town);
  else if (job && !job.kind && job.hooked) town = HOME_TOWN;          // it goes to Rick's
  else if (job && !job.hooked) town = knownTown(job);
  if (!town || town === s.town) return null;
  return { x: G.world.exit.x, z: G.world.exit.z - 4, name: `Highway 9 to ${TOWNS[town].name}` };
}
