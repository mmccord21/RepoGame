// Pre-flight walk-around minigame (DESIGN §11 Phase C, Wave 2).
//
// The player walks around the plane on foot and does checklist items by standing at a spot and
// holding the interact key for a moment. Anything left undone is a consequence later (prep.js
// PREFLIGHT: skip.effect, only when skip.if's hidden fact is true). Time spent matters during a
// repo, so the walk-around keeps a clock; a couple of items also make noise.
//
// HOW TO USE (Wave 3 / any site)
// ------------------------------
//   import { startPreflight } from './preflight.js';
//   const pf = startPreflight(job, plane3d, { overlay: document.body });
//   // plane3d: what loadPlane() returns ({ root, parts, dims, mainGearZ }) or any THREE.Object3D
//   //          whose local frame follows planemodel.js (nose +Z, +X = pilot's left, wheels at y = 0).
//   //          Markers and checklist props (ropes, chocks, chain, tow bar, pitot flag) are added as
//   //          children of it, so it must already be in the scene and parked where it will be walked.
//   // each frame, with the player's feet in world coordinates:
//   pf.update(dt, { x, z, interact: keyHeld });
//   pf.colliders()          // world AABBs of the fuselage, for the on-foot controller (heading must be axis-aligned)
//   const r = pf.depart();  // { done, skipped, effects, events, findings, detail, time, noise }
//   plane.applyPreflight(r.effects, r.detail);   // flight.js: the consequences, each fires a 'preflight' event
//   pf.dispose();           // removes the props, markers and overlay (depart() does not)
//   // pf.result is also a Promise that resolves with the same object when depart() is called.
//
// Physical conditions the case already knows about (a flat tire, low fuel, a dead battery) are the
// host's job to apply from job.cond regardless of the checklist. The checklist decides whether
// they come as a surprise, and adds the things only a walk-around finds (job.plane.hidden).
import * as THREE from 'three';
import { preflightFor, preflightResult } from './prep.js';

export const ZONES = { cockpit: 'Cockpit', nose: 'Nose', leftWing: 'Left wing', tail: 'Tail', rightWing: 'Right wing' };

// How long each item takes (seconds held) and how much noise it makes (0..1, cutting a chain is loud).
// What you find when the hidden fact is there; `fixes: false` means you now know, but it is still a problem.
const ACTIONS = {
  gustLock: { hold: 1.2, verb: 'Pull the control lock pin' },
  fuelQty: { hold: 3, verb: 'Check the tanks by eye',
    find: { lowFuel: { text: 'About a quarter in each tank. The gauges were reading half. Plan a fuel stop.', fixes: false } } },
  propChain: { hold: 4, noise: 0.6, verb: 'Cut the prop chain', ok: 'Chain cut. The bolt cutters were loud.' },
  towBar: { hold: 1.8, verb: 'Unclip the tow bar' },
  oil: { hold: 3, verb: 'Pull the dipstick',
    find: { oilLow: { text: 'Four quarts. You top it up from the case in the baggage compartment.' } } },
  chocks: { hold: 1.5, verb: 'Pull the wheel chocks' },
  tieLeft: { hold: 2.5, noise: 0.05, verb: 'Untie the left wing rope' },
  pitot: { hold: 1, verb: 'Pull the pitot cover', ok: 'Cover off. The red flag goes in your pocket.' },
  sumpLeft: { hold: 3.5, verb: 'Sump the left tank',
    find: { water: { text: 'Water in the sample. You keep draining until it runs clean blue.' } } },
  capLeft: { hold: 1.2, verb: 'Check the fuel cap',
    find: { capLoose: { text: 'The cap was sitting loose. Locked it down.' } } },
  tieTail: { hold: 2.5, noise: 0.05, verb: 'Untie the tail rope' },
  tieRight: { hold: 2.5, noise: 0.05, verb: 'Untie the right wing rope' },
  tires: { hold: 3, verb: 'Look over the tires',
    find: { flat: { text: 'The left main is flat to the rim. It will not taxi on that.', fixes: false } } },
};
const HIDDEN = {   // same facts as prep.js IF (kept local so prep.js stays data)
  lowFuel: (job) => !!job.cond?.planeFuel && !job.fixed?.planeFuel,
  flat: (job) => !!job.cond?.planeFlat && !job.fixed?.planeFlat,
  water: (job) => !!job.plane?.hidden?.water,
  capLoose: (job) => !!job.plane?.hidden?.capLoose,
  oilLow: (job) => !!job.plane?.hidden?.oilLow,
};
// Wording that differs when the little wheel is under the tail (prep.js writes for a nose wheel).
const TAILWHEEL_WHAT = {
  towBar: 'Unclip the tow bar from the tailwheel.',
  tires: 'Look at both mains and the tailwheel.',
};
const REACH = 1.15;   // m from an item's spot to work on it

export function startPreflight(job, plane3d, opts = {}) {
  const root = plane3d.root || plane3d;
  const L = layoutFor(plane3d);
  const items = preflightFor(job).map((i) => ({ ...i, ...ACTIONS[i.id], what: (L.tailwheel && TAILWHEEL_WHAT[i.id]) || i.what,
    spot: L.spots[i.id] || new THREE.Vector3(), done: false }));
  const group = new THREE.Group(); group.name = 'preflight'; root.add(group);
  const props = buildProps(group, L, items);
  const rings = buildRings(group, items);
  const ui = buildOverlay(opts.overlay || document.body, job, items, opts.keys || { interact: 'E', depart: 'Enter' });

  let time = 0, noise = 0, current = null, progress = 0, departed = null, resolve;
  const findings = [];
  const result = new Promise((r) => { resolve = r; });
  const tmp = new THREE.Vector3();

  function worldSpot(it) { return root.localToWorld(tmp.copy(it.spot)); }
  function nearest(x, z) {
    let best = null, bd = REACH;
    for (const it of items) {
      if (it.done) continue;
      const p = worldSpot(it), d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }
  function complete(it) {
    it.done = true; noise += it.noise || 0;
    for (const m of props[it.id] || []) m.removeFromParent();
    rings[it.id].visible = false;
    const fact = it.find && Object.keys(it.find).find((k) => HIDDEN[k](job));
    const f = fact ? it.find[fact] : null;
    if (f) findings.push({ id: it.id, fact, text: f.text, fixed: f.fixes !== false });
    ui.toast(f ? f.text : it.ok || `${it.label}: good.`, f && f.fixes === false ? 'warn' : '');
    ui.mark(it.id, true);
  }

  const pf = {
    job, items, result, props,   // props: { itemId: [meshes] } so a host can leave chocks/ropes behind on the ramp
    get time() { return time; }, get noise() { return noise; }, get current() { return current; }, get progress() { return progress; },
    update(dt, { x, z, interact = false } = {}) {
      if (departed) return pf.state();
      time += dt;
      const near = nearest(x, z);
      if (near !== current) { current = near; progress = 0; }
      if (current && interact) {
        progress += dt / current.hold;
        if (progress >= 1) { complete(current); current = null; progress = 0; }
      } else progress = Math.max(0, progress - dt * 2);
      const pulse = 0.55 + 0.35 * Math.sin(time * 5);
      for (const it of items) if (!it.done) rings[it.id].material.opacity = it === current ? pulse : 0.35;
      ui.update(time, current, progress, items);
      return pf.state();
    },
    state() {
      const done = items.filter((i) => i.done).length;
      return { time, noise, current: current?.id || null, progress, done, total: items.length, departed: !!departed };
    },
    // World AABBs of the fuselage and tail cone, so the walker goes around it (wings and stabilizer are overhead).
    colliders() {
      root.updateMatrixWorld(true);
      return L.body.map((b) => {
        const box = new THREE.Box3();
        for (const x of [b.minX, b.maxX]) for (const z of [b.minZ, b.maxZ]) box.expandByPoint(root.localToWorld(new THREE.Vector3(x, 0, z)));
        return { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z };
      });
    },
    // Done walking: what was done, what was skipped, and the flags the flight model reads.
    depart() {
      if (departed) return departed;
      const doneIds = items.filter((i) => i.done).map((i) => i.id);
      const { effects, events } = preflightResult(job, doneIds);
      if (L.tailwheel && effects.towBarOn) {   // the bar is on the tailwheel, well clear of the prop: it holds you instead
        delete effects.towBarOn; effects.towBarTail = true;
        const i = events.findIndex((e) => e.effect === 'towBarOn');
        const [bar] = events.splice(i, 1);
        events.unshift({ ...bar, effect: 'anchored', severity: 'stuck', text: 'The tow bar is still on the tailwheel. It digs in and holds you.' });
      }
      const skipped = items.filter((i) => !i.done).map((i) => i.id);
      const ties = { tieLeft: 'left', tieRight: 'right', tieTail: 'tail' };
      const loose = skipped.filter((id) => ties[id]).map((id) => ties[id]);
      const detail = {
        anchoredSide: loose.find((s) => s !== 'tail') || loose[0] || null,   // a wing rope swings it; the tail rope just holds
        flatSide: 'left',                                                   // prep.js: "The left main tire"
      };
      departed = { done: doneIds, skipped, effects, events, findings: findings.slice(), detail, time, noise };
      ui.departed(departed);
      resolve(departed);
      return departed;
    },
    dispose() { group.removeFromParent(); ui.remove(); },
  };
  return pf;
}

// ---------- where things are on this plane (plane-local, metres) ----------
// Code-built types carry their own layout (planebuild.js); the GLB high-wing is measured here.
function layoutFor(plane3d) {
  const v3 = (a) => new THREE.Vector3(...a), v = (x, z) => new THREE.Vector3(x, 0, z);
  const given = plane3d.layout;
  if (given) {
    const each = (o, f) => Object.fromEntries(Object.entries(o).map(([k, a]) => [k, f(a)]));
    return {
      tailwheel: given.tailwheel, body: given.body,
      spots: each(given.spots, ([x, z]) => v(x, z)),
      ties: each(given.ties, v3),
      chocks: given.chocks.map(([x, z]) => new THREE.Vector3(x, 0.07, z)),
      pitotFlag: v3(given.pitotFlag), gustFlag: v3(given.gustFlag), propHub: v3(given.propHub), chainLow: v3(given.chainLow),
      tow: { from: v3(given.tow.from), to: v3(given.tow.to) },
    };
  }
  const root = plane3d.root || plane3d, parts = plane3d.parts || {};
  let dims = plane3d.dims;
  if (!dims) {   // measure in the root's own frame
    const saved = root.matrixWorld.clone(); root.matrixWorld.identity();
    root.children.forEach((c) => c.updateMatrixWorld(true));
    dims = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
    root.matrixWorld.copy(saved); root.updateMatrixWorld(true);
  }
  root.updateMatrixWorld(true);
  const local = (o) => (o ? root.worldToLocal(o.getWorldPosition(new THREE.Vector3())) : null);
  const S = dims.x, Lz = dims.z;
  const nose = Lz / 2, tail = -Lz / 2;
  const ail = local(parts.aileronLeft);
  const wingZ = ail ? ail.z + 0.55 : 0.4;            // roughly mid-chord (ailerons hinge at the trailing edge)
  const wingY = ail ? ail.y : dims.y * 0.72;
  const ng = local(parts.noseGear);
  const noseGearZ = ng ? ng.z : nose - 1.3;
  const prop = local(parts.prop) || new THREE.Vector3(0, dims.y * 0.45, nose - 0.1);
  const tipX = S / 2 - 0.8;
  return {
    tailwheel: false,
    spots: {
      gustLock: v(1.3, wingZ + 0.9), fuelQty: v(1.3, wingZ - 0.6),
      propChain: v(0, nose + 0.9), towBar: v(-1.2, nose + 0.3), oil: v(1.0, nose - 0.6), chocks: v(-0.9, noseGearZ - 0.2),
      sumpLeft: v(2.4, wingZ + 0.3), capLeft: v(3.0, wingZ - 0.8), pitot: v(3.4, wingZ + 1.0), tieLeft: v(tipX + 0.2, wingZ + 0.6),
      tieTail: v(0.8, tail + 0.7),
      tieRight: v(-tipX - 0.2, wingZ + 0.6), tires: v(-1.7, (plane3d.mainGearZ ?? wingZ - 0.5) - 0.4),
    },
    // fuselage footprint for the walker: cabin + tail cone
    body: [
      { minX: -0.62, maxX: 0.62, minZ: wingZ - 1.6, maxZ: nose - 0.25 },
      { minX: -0.4, maxX: 0.4, minZ: tail + 0.5, maxZ: wingZ - 1.6 },
    ],
    ties: { tieLeft: v3([tipX, wingY - 0.08, wingZ]), tieRight: v3([-tipX, wingY - 0.08, wingZ]), tieTail: v3([0, 0.95, tail + 0.45]) },
    chocks: [-0.32, 0.32].map((dz) => v3([0, 0.07, noseGearZ + dz])),
    pitotFlag: v3([2.9, wingY - 0.35, wingZ + 0.55]), gustFlag: v3([0.66, wingY - 0.55, wingZ + 0.6]),
    propHub: prop, chainLow: v3([0, 0.35, noseGearZ + 0.1]),
    tow: { from: v3([0, 0.22, noseGearZ]), to: v3([0, 0.08, noseGearZ + 1.9]) },
  };
}

// ---------- visible props for items you can see from outside ----------
function buildProps(group, L, items) {
  const has = new Set(items.map((i) => i.id)), out = {};
  const red = new THREE.MeshStandardMaterial({ color: 0xd2241c, roughness: 0.6 });
  const rope = new THREE.MeshStandardMaterial({ color: 0xd9c58a, roughness: 0.9 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x777d84, roughness: 0.35, metalness: 0.8 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xe8b828, roughness: 0.5, metalness: 0.2 });
  const add = (id, mesh) => { mesh.castShadow = true; group.add(mesh); (out[id] ||= []).push(mesh); return mesh; };
  const bar = (a, b, r, mat) => {   // cylinder from a to b
    const d = b.clone().sub(a), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), mat);
    m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return m;
  };
  for (const [id, top] of Object.entries(L.ties)) {
    if (!has.has(id)) continue;
    const peg = new THREE.Vector3(top.x + 0.05, 0.05, top.z + 0.15);
    add(id, bar(top, peg, 0.018, rope));
    const ring = add(id, new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 6, 12), steel)); ring.position.set(peg.x, 0.03, peg.z); ring.rotation.x = Math.PI / 2;
  }
  if (has.has('chocks')) for (const p of L.chocks) add('chocks', new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.16), yellow)).position.copy(p);
  if (has.has('pitot')) {   // red "remove before flight" streamer under the left wing
    add('pitot', new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.5), new THREE.MeshStandardMaterial({ color: 0xd2241c, side: THREE.DoubleSide }))).position.copy(L.pitotFlag);
  }
  if (has.has('gustLock')) add('gustLock', new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.3), red)).position.copy(L.gustFlag);   // red flag at the left seat
  if (has.has('propChain')) {   // chain from the prop hub down around a gear leg
    const a = L.propHub, b = L.chainLow, n = 9;
    for (let i = 0; i <= n; i++) {
      const link = add('propChain', new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.014, 5, 10), steel));
      link.position.lerpVectors(a, b, i / n); link.rotation.set(i % 2 ? Math.PI / 2 : 0, 0.4, 0);
    }
    const lock = add('propChain', new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.04), yellow)); lock.position.copy(b).add(new THREE.Vector3(0, -0.08, 0));
  }
  if (has.has('towBar')) {   // tow bar on the steering wheel, lying away from the plane
    const { from, to } = L.tow, side = new THREE.Vector3(0.25, 0, 0);
    add('towBar', bar(from, to, 0.025, yellow));
    add('towBar', bar(to.clone().sub(side), to.clone().add(side), 0.02, yellow));
  }
  return out;
}

function buildRings(group, items) {
  const geo = new THREE.RingGeometry(0.28, 0.4, 28).rotateX(-Math.PI / 2), out = {};
  for (const it of items) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xf2b134, transparent: true, opacity: 0.35, depthWrite: false }));
    m.position.copy(it.spot).setY(0.03); m.renderOrder = 2; group.add(m); out[it.id] = m;
  }
  return out;
}

// ---------- overlay ----------
const CSS = `
.pf-panel { position: fixed; top: 12px; right: 12px; width: 250px; background: rgba(14,17,21,.86); color: #e8e6e0; border-radius: 8px;
  padding: 10px 12px; font: 13px/1.5 system-ui, sans-serif; z-index: 20; pointer-events: none; }
.pf-panel h3 { margin: 0; font-size: 12px; letter-spacing: 2px; display: flex; justify-content: space-between; }
.pf-panel .pf-sub { font-size: 11px; opacity: .6; margin-bottom: 4px; }
.pf-panel .pf-zone { font-size: 10px; letter-spacing: 1.5px; opacity: .55; margin-top: 6px; text-transform: uppercase; }
.pf-panel .pf-item { display: flex; gap: 7px; align-items: baseline; }
.pf-panel .pf-item i { font-style: normal; width: 12px; color: #889; }
.pf-panel .pf-item.done { opacity: .5; } .pf-panel .pf-item.done i { color: #37d67a; }
.pf-panel .pf-item.here { color: #f2b134; }
.pf-panel .pf-item.skip i { color: #e0544a; }
.pf-panel .pf-foot { margin-top: 8px; font-size: 11px; opacity: .75; }
.pf-clock.late { color: #e0544a; }
.pf-prompt { position: fixed; left: 50%; bottom: 90px; transform: translateX(-50%); background: rgba(14,17,21,.86); color: #fff;
  border-radius: 8px; padding: 8px 16px; font: 600 15px system-ui, sans-serif; display: none; z-index: 20; min-width: 240px; text-align: center; pointer-events: none; }
.pf-prompt .pf-bar { height: 5px; background: rgba(255,255,255,.15); border-radius: 3px; margin-top: 6px; overflow: hidden; }
.pf-prompt .pf-bar div { height: 100%; background: #f2b134; width: 0; }
.pf-prompt kbd { background: #f2b134; color: #111; border-radius: 3px; padding: 0 6px; margin-right: 6px; }
.pf-toast { position: fixed; left: 50%; bottom: 150px; transform: translateX(-50%); max-width: 460px; text-align: center; background: rgba(14,17,21,.86);
  color: #e8e6e0; border-radius: 8px; padding: 6px 14px; font: 14px system-ui, sans-serif; z-index: 20; opacity: 0; transition: opacity .3s; pointer-events: none; }
.pf-toast.on { opacity: 1; } .pf-toast.warn { color: #f2b134; }
`;
function buildOverlay(parent, job, items, keys) {
  if (!document.getElementById('pf-css')) { const st = document.createElement('style'); st.id = 'pf-css'; st.textContent = CSS; document.head.appendChild(st); }
  const el = (cls, html = '') => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; parent.appendChild(d); return d; };
  const tail = job.vehicle?.tail || '';
  let html = `<h3><span>PRE-FLIGHT</span><span class="pf-clock">0:00</span></h3><div class="pf-sub">${tail} · ${job.vehicle?.desc || 'plane'}</div>`;
  for (const z of Object.keys(ZONES)) {
    const zi = items.filter((i) => i.zone === z);
    if (!zi.length) continue;
    html += `<div class="pf-zone">${ZONES[z]}</div>` + zi.map((i) => `<div class="pf-item" data-id="${i.id}"><i>○</i><span>${i.label}</span></div>`).join('');
  }
  html += `<div class="pf-foot"><span class="pf-count"></span> · hold <b>${keys.interact}</b> at a marker · <b>${keys.depart}</b> to climb in and go</div>`;
  const panel = el('pf-panel', html), prompt = el('pf-prompt'), toast = el('pf-toast');
  const rows = Object.fromEntries([...panel.querySelectorAll('.pf-item')].map((r) => [r.dataset.id, r]));
  let toastT = null;
  return {
    update(time, current, progress, its) {
      const m = Math.floor(time / 60), s = Math.floor(time % 60);
      const clock = panel.querySelector('.pf-clock'); clock.textContent = `${m}:${String(s).padStart(2, '0')}`;
      clock.classList.toggle('late', time > 180);
      panel.querySelector('.pf-count').textContent = `${its.filter((i) => i.done).length}/${its.length} done`;
      for (const it of its) rows[it.id].classList.toggle('here', it === current);
      if (current) {
        prompt.style.display = 'block';
        prompt.innerHTML = `<kbd>${keys.interact}</kbd>${current.verb || current.label}<div class="pf-bar"><div style="width:${Math.min(100, progress * 100)}%"></div></div>`;
      } else prompt.style.display = 'none';
    },
    mark(id, done) { rows[id].classList.toggle('done', done); rows[id].querySelector('i').textContent = done ? '✓' : '○'; },
    toast(text, cls = '') {
      toast.textContent = text; toast.className = `pf-toast on ${cls}`;
      clearTimeout(toastT); toastT = setTimeout(() => toast.classList.remove('on'), 3500);
    },
    departed(r) {
      prompt.style.display = 'none';
      for (const id of r.skipped) { rows[id].classList.add('skip'); rows[id].querySelector('i').textContent = '✗'; }
      // collapse to what was skipped
      for (const row of Object.values(rows)) if (!row.classList.contains('skip')) row.style.display = 'none';
      for (const z of panel.querySelectorAll('.pf-zone')) {
        let n = z.nextElementSibling, any = false;
        while (n && n.classList.contains('pf-item')) { any ||= n.classList.contains('skip'); n = n.nextElementSibling; }
        z.style.display = any ? '' : 'none';
      }
      panel.querySelector('.pf-foot').textContent = r.skipped.length ? `Skipped ${r.skipped.length} of ${items.length}` : `All ${items.length} done`;
    },
    remove() { clearTimeout(toastT); panel.remove(); prompt.remove(); toast.remove(); },
  };
}
