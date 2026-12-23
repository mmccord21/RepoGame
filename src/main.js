// Bootstrap, input, the game loop and the glue between the shared systems and the sites.
// Sites (town, lake, ...) live in src/sites/; see src/sites/index.js for how to add one.
import { buildWorld } from './world.js';
import { TOWNS, HOME_TOWN, townView } from './towns.js';
import { arrive, updateHighway, awayWaypoint, roadEvent, depart } from './travel.js';
import { generateJob } from './jobs.js';
import * as Calls from './calls.js';
import * as Prep from './prep.js';
import { loadState, saveState, resetState, newState, UPGRADES } from './state.js';
import * as UI from './ui.js';
import { bakeStatic } from './bake.js';
import { buildTrees } from './trees.js';
import { loadPeople } from './people.js';
import { PRESETS, saveGfx } from './quality.js';
import * as Biz from './company.js';
import { loadVehicles } from './assets.js';
import { G, keys, rng, mulberry32, fmtHour, absHours, piloting, chasing, populateSites } from './game.js';
import { scene, camera, renderer, composer, bloom, gfx, applyQuality, updateLighting, render } from './render.js';
import { buildTruck, initPlayer, updatePlayer, updateTruckLights, toggleOnFoot, truckPrompt as backInTruckPrompt, cycleCamera, updateCamera, updateMarkers } from './player.js';
import { refreshPeople, animatePeople } from './crowd.js';
import { startJob, ensureOffers, callSpecialist, closeBooks, checkDeadline, updateCompany, pullCase, doorPrompt, passTime } from './casework.js';
import { toggleMap, updateCalls, answerCall, declineCall, callAction, openCall, debugRing } from './callflow.js';
import { sitesFor } from './sites/index.js';
import * as Town from './sites/town.js';

// ---------------- World + sites ----------------
G.scene = scene; G.camera = camera;
G.state = loadState();
if (!TOWNS[G.state.town]) G.state.town = HOME_TOWN;
const world = G.world = buildWorld(scene, G.state.town);     // only the town you're in (fixed layouts)
const SITES = G.sites = sitesFor(world.def);
// Jobs are written for any town: this one as built, the others from their layouts.
world.forTown = (id) => (id === world.town ? world : townView(id));
for (const site of SITES) site.build?.();
bakeStatic(scene, (o) => o.userData.keepUnbaked);    // merge static meshes → few draw calls
// Swap the placeholder blob trees for realistic procedural ones (falls back to blobs on error).
try {
  G.trees = buildTrees(scene, world.treeSpots, mulberry32(4242), { allLight: gfx.preset === 'low' }); // tree detail is fixed at load
  for (const m of world.treeMeshes) m.visible = false;
  window.__trees = G.trees;
} catch (e) { console.warn('Procedural trees failed; keeping simple trees.', e); }
// Every town's places by id, for names in the case file; this town's built ones win.
G.placeById = Object.fromEntries([...Object.keys(TOWNS).flatMap((id) => townView(id).places), ...world.places].map((p) => [p.id, p]));
G.awayWaypoint = awayWaypoint;
G.impound = world.places.find((p) => p.kind === 'impound');

window.G = G; // handy for debugging
Prep.ensureKit(G.state);
G.gfx = gfx;
G.applyQuality = applyQuality;
applyQuality();
G.debug = { noiseRate: () => Town.noiseRate(), hookDuration: () => Town.hookDuration(), renderer, get composer() { return composer; }, get bloom() { return bloom; }, get trees() { return G.trees; }, ring: debugRing, travel: depart, road: (kind) => roadEvent(null, kind) };

buildTruck();
initPlayer();
for (const site of SITES) site.init?.();

// ---------------- Input ----------------
addEventListener('keydown', (e) => {
  if (e.code === 'Tab') e.preventDefault();
  if (keys[e.code]) return;
  keys[e.code] = true;
  onKeyPress(e.code);
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

let started = false;

function onKeyPress(code) {
  if (!started || G.overlayOpen) return;   // a full-screen panel (the flight tracker) has the keyboard
  if (G.cardOpen) { const n = Number(code.replace(/^(Digit|Numpad)/, '')); if (n >= 1) UI.pickCard(n - 1); return; }
  if (G.callOpen) { if (code === 'Escape') callAction('later'); return; }
  if (G.call?.stage === 'ring' && !G.phoneOpen && !G.mapOpen) {
    if (code === 'KeyY') { answerCall(); return; }
    if (code === 'KeyN') { declineCall(); return; }
  }
  if (code === 'Tab') {
    if (G.mapOpen) toggleMap();
    G.phoneOpen ? UI.closePhone() : UI.openPhone();
    return;
  }
  if (code === 'KeyM') { if (G.phoneOpen) UI.closePhone(); toggleMap(); return; }
  if (code === 'Escape') { if (G.phoneOpen) UI.closePhone(); if (G.mapOpen) toggleMap(); if (G.dialogOpen) UI.closeDialog(); return; }
  if (G.phoneOpen || G.mapOpen) return;
  if (code === 'KeyE' && G.dialogOpen) {
    if (performance.now() - G.dialogOpenedAt > 250) UI.closeDialog();
    return;
  }
  if (code === 'KeyC') cycleCamera();
  if (code === 'KeyF') toggleOnFoot();
  if (code === 'KeyE' && G.prompt && !G.prompt.hold) G.prompt.action();
}

// ---------------- Interaction prompts ----------------
// From the truck: a site's forced prompt (tailing, hooking) wins; otherwise nothing while moving,
// else the nearest site prompt, then doors (a door must be 1 m closer to take over).
function truckPrompt() {
  const truck = G.truck, spd = Math.abs(truck.speed);
  const cands = [];
  for (const site of SITES) if (site.truckPrompts) cands.push(...site.truckPrompts(spd));
  const forced = cands.find((c) => c.force);
  if (forced) return forced;
  if (spd >= 2.5) return null;
  let best = null;
  for (const c of cands) if (!best || c.d < best.d) best = c;
  return doorPrompt(truck.x, truck.z, 7, best, (d, b) => d < b.d - 1);
}
// On foot: the truck, site prompts and doors, nearest wins.
function footPrompt() {
  const W = G.walker;
  let best = backInTruckPrompt();
  for (const site of SITES) for (const c of site.footPrompts?.() || []) if (!best || c.d < best.d) best = c;
  return doorPrompt(W.x, W.z, 3.5, best, (d, b) => d < b.d, true);
}

// ---------------- Which site you're on ----------------
function updateSite() {
  const F = G.focus;
  const site = SITES.find((s) => s.contains?.(F.x, F.z)) || G.site;
  if (site === G.site) return;
  G.site?.leave?.();
  G.site = site;
  site?.enter?.();
}

// ---------------- Time ----------------
let lastPeopleHour = -1;
function updateTime(dt) {
  const s = G.state, truck = G.truck;
  G.fastForward = keys.KeyT && !G.call && !piloting() && Math.abs(truck.speed) < 0.5 && !G.hook.active && !chasing();
  const rate = G.fastForward ? 60 : 1;          // 1 real second = 1 game minute
  s.hours += (dt / 60) * rate;
  if (s.hours >= 24) { s.hours -= 24; s.day++; checkDeadline(); closeBooks(); }
  updateCompany();
  world.follow(truck.x, truck.z);
  const night = s.hours < 6.5 || s.hours >= 19;
  updateLighting(dt, s.hours, night);
  updateTruckLights(night);
  const hourSlot = Math.floor(s.hours * 2);
  if (hourSlot !== lastPeopleHour) { lastPeopleHour = hourSlot; refreshPeople(); }
  for (const site of SITES) site.onClock?.(dt, night);
}

// ---------------- Phone actions ----------------
UI.initUI(G, {
  setWaypoint(id) { G.waypointId = id; },
  onCallAction(act) { if (act === 'answer') answerCall(); else if (act === 'decline') declineCall(); else callAction(act); },
  onPhoneAction(act, arg) {
    const s = G.state;
    if (act === 'gps') { G.waypointId = G.waypointId === arg ? null : arg; }
    else if (act === 'wait') {
      if (chasing() || G.hook.blown) { UI.toast("Can't sit around now — the cops are coming!", 'bad'); return; }
      const target = Number(arg);
      // negative arg = wait that many hours; otherwise wait until that clock hour (tomorrow if it has passed)
      passTime(target < 0 ? -target : ((target - s.hours + 24) % 24) || 24);
      UI.toast(`Waited until ${fmtHour(s.hours)}.`);
      saveState(s);
    }
    else if (act === 'tab') { UI.setPhoneTab(arg); }
    else if (act === 'gfx') {
      applyQuality(arg);
      for (const site of SITES) site.spawnAmbient?.();
      populateSites(s.job ? s.job.seed : Math.floor(rng() * 1e9));
      UI.toast(`Graphics: ${PRESETS[arg].label}`);
    }
    else if (act === 'fps') { gfx.showFps = !gfx.showFps; saveGfx(gfx); }
    else if (act === 'pro') { callSpecialist(arg); }
    else if (act === 'kitBuy') {
      const k = Prep.kitInfo(arg);
      if (!k || s.kit[arg] || s.money < k.price) return;
      s.money -= k.price; s.kit[arg] = true;
      if (G.atYard && s.loadout.length < Prep.kitSlots(s)) s.loadout.push(arg);
      UI.toast(`Bought: ${k.name}${s.loadout.includes(arg) ? ' (in the toolbox)' : ' (at the yard)'}`, 'money');
      saveState(s);
    }
    else if (act === 'kitToggle') {
      if (!G.atYard) { UI.toast('Swap kit at the yard (Big Rick\'s lot).', 'bad'); return; }
      if (s.loadout.includes(arg)) s.loadout = s.loadout.filter((x) => x !== arg);
      else if (s.kit[arg] && s.loadout.length < Prep.kitSlots(s)) s.loadout.push(arg);
      else if (s.kit[arg]) UI.toast('Toolbox is full. Take something out first.', 'bad');
      saveState(s);
    }
    else if (act === 'buyTruck') { if (Biz.buyTruck(s, arg)) UI.toast('New truck in the fleet!', 'money'); saveState(s); }
    else if (act === 'hire') { const d = Biz.hire(s, Number(arg)); if (d) UI.toast(`Hired ${d.name.replace(/\.$/, '')}.`, 'money'); saveState(s); }
    else if (act === 'fire') { Biz.fire(s, Number(arg)); saveState(s); }
    else if (act === 'dispatch') {
      const idx = Number(arg), job = s.offers?.[idx];
      const d = job && Biz.dispatch(s, job, (s.day - 1) * 24 + s.hours, rng);
      if (d) {
        s.offers.splice(idx, 1);   // new files come in each morning
        UI.toast(`${d.name} is on the ${job.vehicle.desc} (${Math.round(d.task.chance * 100)}% odds).`);
        saveState(s);
      }
    }
    else if (act === 'callback') {
      const job = s.offers?.[Number(arg)];
      if (job) { UI.closePhone(); openCall(job, 'callback'); }
    }
    else if (act === 'askWork') {
      if (G.call) return;
      UI.closePhone();
      openCall(Calls.makeCallJob(world, rng, s), 'outgoing');
    } else if (act === 'abandon') {
      if (!s.job) return;
      UI.toast('Case abandoned. −1 rep', 'bad');
      pullCase();
    } else if (act === 'buy') {
      const u = UPGRADES.find((x) => x.id === arg);
      if (!u || s.upgrades[u.id] || s.money < u.price) return;
      s.money -= u.price;
      s.upgrades[u.id] = true;
      UI.toast(`Purchased: ${u.name}`, 'money');
      if (u.id === 'ownTruck') {
        s.nextCallAt = absHours() + 0.3;
        UI.queueDialog('Big Rick', '"Your own rig, huh? Good for you. Lenders will call you direct now. Answer your phone, and don\'t be shy about asking for a better rate. I\'ll still send work your way, and I only take a quarter."');
      }
      if (['ownTruck', 'wheelLift', 'selfLoader', 'engine'].includes(u.id)) buildTruck();
      saveState(s);
    } else if (act === 'reset') {
      if (!confirm('Reset your whole career?')) return;
      resetState();
      location.reload();
    } else for (const site of SITES) site.phoneAction?.(act, arg);
  },
});

// ---------------- Main loop ----------------
let last = performance.now();
let frameNo = 0;
// FPS counter (toggle in phone → Settings)
const fpsEl = document.createElement('div');
fpsEl.id = 'fps'; document.body.appendChild(fpsEl);
let fpsFrames = 0, fpsT0 = performance.now();
function updateFps(now) {
  fpsFrames++;
  if (now - fpsT0 > 500) { fpsEl.textContent = `${Math.round(fpsFrames * 1000 / (now - fpsT0))} fps`; fpsFrames = 0; fpsT0 = now; }
  fpsEl.style.display = gfx.showFps ? 'block' : 'none';
}
let saveTimer = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  if (G.leaving) return;          // on the way to another town: the page is about to reload
  if (started) {
    const paused = G.phoneOpen || G.mapOpen || G.callOpen || G.cardOpen || G.overlayOpen;
    if (!paused) {
      updatePlayer(dt);
      for (const site of SITES) site.updateRide?.(dt);
      updateSite();
      updateHighway();
      updateTime(dt);
      updateCalls(dt);
      G.prompt = G.dialogOpen ? null : G.mode === 'foot' ? footPrompt() : piloting() ? null : truckPrompt();
      if (G.prompt?.hold) G.prompt.progress = G.prompt.getProgress ? G.prompt.getProgress() : G.hook.progress;
      for (const site of SITES) site.update?.(dt, t);
      updateCamera(dt);
      updateMarkers(t);
      animatePeople(t, dt, frameNo);
      G.trees?.update(t);
      saveTimer += dt;
      if (saveTimer > 10) { saveTimer = 0; saveState(G.state); }
    }
    UI.updateHUD();
    UI.drawMinimap();
    if (G.mapOpen) UI.drawBigMap();
  } else {
    // title screen: slow orbit
    const a = t * 0.05;
    camera.position.set(Math.sin(a) * 160, 70, Math.cos(a) * 160);
    camera.lookAt(0, 0, 0);
  }
  frameNo++;
  render(frameNo);
  updateFps(now);
  requestAnimationFrame(frame);
}

// ---------------- Start ----------------
world.setTimeOfDay(G.state.hours);
function begin(fresh) {
  if (fresh) {
    resetState(); G.state = newState();
    // A new career starts at home: if another town is built, start over there.
    if (world.town !== HOME_TOWN) { saveState(G.state); location.reload(); return; }
  }
  Prep.ensureKit(G.state);
  if (G.state.job) { Prep.rollCase(G.state.job, rng); G.state.job.settling = false; }
  document.getElementById('title').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  started = true;
  buildTruck();
  const truck = G.truck;
  const start = G.state.trip ? world.arrive : fresh || !G.state.introSeen ? world.spawn : null;
  if (start) { truck.x = start.x; truck.z = start.z; truck.rot = start.rot; truck.sync(); }
  ensureOffers();
  if (G.state.job && !G.state.job.deadline) G.state.job.deadline = G.state.day + 3;
  Biz.ensureCompany(G.state);
  populateSites(G.state.job ? G.state.job.seed : Math.floor(rng() * 1e9));
  refreshPeople();
  for (const site of SITES) site.spawnAmbient?.();
  updateCamera(0, true);
  if (!G.state.introSeen) {
    G.state.introSeen = true;
    const first = generateJob(world, rng, { client: 'rick', tier: 1 });
    first.town = world.town;
    Calls.ensureTerms(first, rng);
    startJob(first);
    UI.showDialog('Big Rick (phone)', `"Hey, it's Rick. My night guy quit on me, so you're up. Take my truck — I keep 60%, you keep 40%, that's the deal. First one's easy: ${first.debtor.name}, ${first.vehicle.desc}, plate ${first.vehicle.plate}. Last address I got is ${G.placeById[first.places.listedHome].name}. Find it, run the plate, hook it, bring it back here. Don't get punched."`);
    UI.queueDialog('How to play', 'Follow the green GPS marker to a lead. Press E at the door to ask around — clues get added to your phone (Tab). Run plates on matching cars with E. Once you find the right plate, back your hitch up to it and HOLD E. Noise and witnesses fill the meter — nights are quieter. Hold T while stopped to wait for the right hour. Debtors drive their routine — stake out their job and tail them home (you can run a plate on a moving car). Deadlines are real: each case says how many days you get.');
  }
  saveState(G.state);
}

// Load the vehicle models (and each site's props) before allowing play.
const btns = [document.getElementById('btnStart'), document.getElementById('btnNew')];
btns.forEach((b) => { b.disabled = true; });
const startLabel = btns[0].textContent;
Promise.all([
  loadVehicles((f) => { btns[0].textContent = `Loading cars… ${Math.round(f * 100)}%`; }),
  ...SITES.filter((s) => s.load).map((s) => s.load().catch((e) => console.warn(`${s.name}: props failed to load`, e))),
  loadPeople().catch((e) => console.warn('People failed to load', e)),
]).then(() => {
  btns[0].textContent = startLabel;
  btns.forEach((b) => { b.disabled = false; });
  if (G.state.trip) { begin(false); arrive(); }         // off the highway: straight back into the game
  else populateSites(Math.floor(rng() * 1e9));          // show real cars on the title fly-over
});
document.getElementById('btnStart').addEventListener('click', () => begin(false));
document.getElementById('btnNew').addEventListener('click', () => begin(true));

requestAnimationFrame(frame);
