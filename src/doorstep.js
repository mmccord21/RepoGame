// Somebody answers the door. The screen dips, you knock, the door swings in and a person steps out, and
// the camera holds on the two of you while you talk. casework.js shows the choices and the reply; this
// file is only the staging. It animates itself, because the game loop stops while a card is up, and
// ends on its own once every card, dialog and call is closed.
import * as THREE from 'three';
import { G } from './game.js';
import { makeCharacter, makePlayerCharacter, makeBigRick, peopleReady } from './people.js';
import { updateTruckLights } from './player.js';
import { dark, restageNightLights } from './nightlights.js';

const FOV = 40;
const smooth = (k) => { const x = Math.max(0, Math.min(1, k)); return x * x * (3 - 2 * x); };
const lerp = THREE.MathUtils.lerp;
const sound = (name, gain) => dispatchEvent(new CustomEvent('gamesound', { detail: gain ? { name, gain } : name }));

// ---------------- Where each door is ----------------
// x, z: the middle of the door on the wall. n: straight out from it. w, h, sill: the doorway.
// deck(d): floor height d metres out.
const flat = (y) => () => y;

const SHOP_DOORS = { bar: [1.7, 2.45], diner: [1.9, 2.45], store: [2.2, 2.7], motel: [1.3, 2.4], apartment: [2.2, 2.7], gym: [2.2, 2.8] };
const workDoor = (name) => (/clinic/i.test(name) ? [2.6, 2.8] : /grain|feed/i.test(name) ? [1.6, 2.45] : /plastic/i.test(name) ? [1.5, 2.45] : [1.4, 2.45]);

function doorOf(place) {
  const W = G.world;
  if (place.kind === 'home') {
    const lot = W.houseLots.find((l) => l.placeId === place.id);
    if (lot) {
      const porch = !!place.witnessSpot;
      return { x: lot.hx, z: lot.frontZ - lot.s * 9, nx: 0, nz: lot.s, w: 1.0, h: 2.1, sill: 0.4,
        deck: porch ? flat(0.44) : (d) => (d < 0.62 ? 0.4 : d < 0.95 ? 0.2 : 0.03) };
    }
  }
  const shop = W.shops.find((s) => s.placeId === place.id);
  if (shop) {
    const [w, h] = SHOP_DOORS[shop.kind] || workDoor(shop.name);
    const along = shop.kind === 'motel' ? 1.2 : 0;
    return { x: shop.frontX + shop.inward * 18.5, z: shop.cz + shop.inward * along, nx: -shop.inward, nz: 0, w, h, sill: 0.04, deck: flat(0.035) };
  }
  if (place.kind === 'impound') {
    const o = W.yard.office;
    return { x: o.x + o.w / 2, z: o.z + 2.8, nx: 1, nz: 0, w: 1.3, h: 2.35, sill: 0.05, deck: flat(0.035) };
  }
  if (place.kind === 'marina') return { x: place.door.x, z: place.door.z + 1.4, nx: 0, nz: -1, w: 1.12, h: 2.05, sill: 0.11, deck: flat(0.145) };
  if (place.kind === 'fbo' || place.kind === 'school') {
    return { x: place.door.x, z: place.door.z - (place.kind === 'fbo' ? 3.5 : 1.5), nx: 0, nz: 1, w: 1.0, h: 2.1, sill: 0.25, deck: (d) => (d < 1.6 ? 0.22 : 0.03) };
  }
  // No door we know: they walk up to meet you where you'd stand.
  const F = G.focus, dx = F.x - place.door.x, dz = F.z - place.door.z, len = Math.hypot(dx, dz) || 1;
  const nx = dx / len, nz = dz / len;
  return { x: place.door.x - nx, z: place.door.z - nz, nx, nz, w: 0, h: 0, sill: 0, deck: flat(0.035) };
}

// ---------------- The door itself ----------------
// The buildings are baked into big meshes, so the opening is drawn over the painted door: a dark (or
// lamp-lit) room that widens from the latch side as the leaf swings in, and light spilling on the floor.
function makeDoorway(door, night) {
  const group = new THREE.Group();
  group.position.set(door.x, door.sill, door.z);
  group.rotation.y = Math.atan2(door.nx, door.nz);
  if (!door.w) return { group, set() {} };

  const flatQuad = (w, h, color, opts = {}) => {
    const geometry = new THREE.PlaneGeometry(w, h);
    geometry.translate(w / 2, h / 2, 0);
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, ...opts }));
  };
  // the room behind: warmer and brighter toward the floor at night
  const inside = flatQuad(door.w, door.h, 0xffffff, { vertexColors: true });
  const top = new THREE.Color(night ? 0x2a1608 : 0x0d0d10), bottom = new THREE.Color(night ? 0x9a6428 : 0x24221f);
  const pos = inside.geometry.attributes.position, colors = [];
  for (let i = 0; i < pos.count; i++) { const c = pos.getY(i) > door.h / 2 ? top : bottom; colors.push(c.r, c.g, c.b); }
  inside.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  inside.position.set(-door.w / 2, 0, 0.15);
  // the edge of the open leaf
  const edge = flatQuad(0.07, door.h, night ? 0x6a5030 : 0x55504a);
  edge.position.set(-door.w / 2, 0, 0.155);
  const spill = flatQuad(1, 1, 0xffb35c, { transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  spill.rotation.x = -Math.PI / 2;
  spill.scale.set(door.w * 1.25, 1.1, 1);
  spill.position.set(-door.w * 0.62, 0.02, 1.25);
  group.add(inside, edge, spill);
  group.visible = false;

  return {
    group,
    set(open) {
      const k = smooth(open);
      group.visible = k > 0.001;
      inside.scale.x = Math.max(0.001, k);
      edge.position.x = -door.w / 2 + door.w * k - 0.07;
      spill.material.opacity = night ? 0.16 * k : 0;
    },
  };
}

function dispose(group) {
  group.removeFromParent();
  group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
}

// ---------------- The scene ----------------
let scene = null, curtain = null, you = null;
export const atDoor = () => !!scene;

function ensureCurtain() {
  if (curtain) return curtain;
  // While someone's at the door the card sits to one side, so you can see who you're talking to.
  const css = document.createElement('style');
  css.textContent = `
    #doorCurtain { position: fixed; inset: 0; background: #05070a; opacity: 0; pointer-events: none; z-index: 25; transition: opacity .22s; }
    body.hh-doorstep #card { justify-content: flex-end; background: transparent; }
    body.hh-doorstep #card .card-box { margin-right: 3vw; width: min(400px, 92vw); }
    body.hh-doorstep #minimap, body.hh-doorstep #objective, body.hh-doorstep #topcenter, body.hh-doorstep #help { visibility: hidden; }
    @media (max-width: 760px) { body.hh-doorstep #card { align-items: flex-end; justify-content: center; } body.hh-doorstep #card .card-box { margin: 0 0 3vh; } }`;
  document.head.appendChild(css);
  curtain = document.createElement('div');
  curtain.id = 'doorCurtain';
  document.body.appendChild(curtain);
  return curtain;
}

function resident(cast) {
  if (cast.rick) return makeBigRick();
  return makeCharacter(() => 0.5, { gender: cast.gender, id: cast.id });
}

const hasCards = () => G.cardOpen || G.dialogOpen || G.callOpen;

// Stage a visit. `cast`: { id, gender, pose, rick }. `onReady` runs when they're stood in front of you.
// Returns { react(mood) }: 'talk' | 'shrug' | 'close' | 'slam' (the last two shut the door).
export function openDoor(place, cast, onReady) {
  if (scene || !peopleReady()) { onReady(); return { react() {} }; }
  ensureCurtain();
  const S = scene = { t: 0, phase: 'fade', phaseT: 0, set: null, mood: null, moodT: 0, idle: 0, raf: 0, ready: false };
  G.overlayOpen = true;
  G.prompt = null;
  curtain.style.opacity = '1';

  const go = (phase) => { S.phase = phase; S.phaseT = 0; };

  function build() {
    const camera = G.camera, door = doorOf(place);
    const night = G.world.night > 0.4;
    const nx = door.nx, nz = door.nz, tx = nz, tz = -nx;          // t: to the right as you look out
    const at = (out, side, y) => new THREE.Vector3(door.x + nx * out + tx * side, y ?? door.deck(out), door.z + nz * out + tz * side);

    const person = resident(cast);
    if (!you) you = makePlayerCharacter();
    you.last = null;
    you.currentName = null;
    for (const c of [person, you]) {
      G.scene.add(c.mesh);
      c.material.userData.uniforms.uFill.value = night ? 0.22 : 0.04;
      c.play('Idle_Neutral', { fade: 0 });
    }
    person.mesh.visible = false;

    const walkerWas = G.walker?.mesh.visible;
    if (G.walker) G.walker.mesh.visible = false;
    // anyone loitering on the step goes elsewhere for a minute, and so does a truck or car in the shot
    const near = (o, r) => Math.hypot(o.x - (door.x + nx * 2.5), o.z - (door.z + nz * 2.5)) < r;
    const hidden = G.people.filter((p) => near(p, 5));
    for (const p of hidden) { p.hide = true; p.mesh.visible = false; }
    const parked = [G.truck, G.target, ...(G.parked || [])].filter((v) => v?.mesh?.visible && near(v, 8));
    for (const v of parked) v.mesh.visible = false;

    const doorway = makeDoorway(door, night);
    G.scene.add(doorway.group);

    const fovWas = camera.fov;
    camera.fov = FOV;
    camera.updateProjectionMatrix();

    const eye = new THREE.Vector3(), look = new THREE.Vector3();
    const frame = (cam) => {
      const push = smooth(S.t / 3);
      const wide = innerWidth > 760;
      eye.copy(at(lerp(4.6, 4.1, push), 1.55, door.deck(0) + 1.75));
      look.copy(at(0.75, -0.1, door.deck(0) + 1.3));
      cam.position.copy(eye);
      cam.lookAt(look);
      // slide the picture left, out from under the card
      if (wide) cam.setViewOffset(innerWidth, innerHeight, innerWidth * 0.13, 0, innerWidth, innerHeight);
      else cam.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.14, innerWidth, innerHeight);
    };
    G.shot = frame;
    document.body.classList.add('hh-doorstep');

    S.set = { door, at, person, doorway, hidden, parked, walkerWas, fovWas };
    place3(0.66, -0.35);
  }

  // Stand you `yours` metres out and them `theirs` metres out, facing each other.
  function place3(yours, theirs) {
    const { at, person } = S.set;
    you.mesh.position.copy(at(yours, -0.3));
    person.mesh.position.copy(at(theirs, 0.22));
    const a = person.mesh.position, b = you.mesh.position;
    you.mesh.rotation.y = Math.atan2(a.x - b.x, a.z - b.z);
    person.mesh.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    person.gaze = you.mesh.position.clone().setY(b.y + 1.62);
    you.gaze = person.mesh.position.clone().setY(a.y + 1.62);
  }

  function finishIntro() {
    const { person, doorway } = S.set;
    person.mesh.visible = true;
    doorway.set(1);
    you.pose = null; you.play('Idle');
    person.play('Idle');
    person.pose = cast.pose || null;
    place3(1.75, 0.55);
    you.last = null; person.last = null;
    go('talk');
    G.overlayOpen = false;
    S.ready = true;
    removeEventListener('keydown', skip);
    onReady();
  }

  const skip = (e) => {
    if (!e.repeat && ['KeyE', 'Space', 'Escape', 'Enter'].includes(e.code) && S.set && !S.ready) finishIntro();
  };

  function step(dt) {
    S.t += dt; S.phaseT += dt;
    if (S.phase === 'fade') {
      if (S.phaseT < 0.25) return;
      build();
      addEventListener('keydown', skip);
      curtain.style.opacity = '0';
      go('knock');
    }
    const { at, person, doorway } = S.set;

    if (S.phase === 'knock') {
      you.pose = S.phaseT < 0.95 ? 'knock' : null;
      if (S.phaseT > 0.3 && !S.knocked) { S.knocked = true; sound(cast.rick ? 'tap' : 'knock'); }
      if (S.phaseT > 1.25) { go('open'); you.play('Walk'); person.mesh.visible = true; person.play('Walk'); }
      place3(0.66, -0.35);
    } else if (S.phase === 'open') {
      const k = smooth(S.phaseT / 1.0);
      doorway.set(S.phaseT / 0.5);
      place3(lerp(0.66, 1.75, k), lerp(-0.35, 0.55, smooth((S.phaseT - 0.15) / 0.85)));
      // out of sight until they're through the doorway
      person.mesh.visible = S.phaseT > 0.3;
      if (S.phaseT > 1.05) finishIntro();
    } else if (S.phase === 'talk' && S.mood) {
      S.moodT += dt;
      if (S.mood === 'talk') person.pose = 'talk';
      else if (S.mood === 'shrug') person.pose = cast.pose === 'crossed' ? 'crossed' : 'hips';
      else {
        // back inside, and the door shuts on you
        const back = smooth((S.moodT - 0.25) / 0.55);
        if (S.moodT > 0.25 && !S.slammed) { S.slammed = true; person.pose = null; person.play('Walk'); }
        if (back > 0) person.mesh.position.copy(at(lerp(0.55, -0.4, back), 0.22));
        if (S.moodT > 0.7) person.mesh.visible = false;
        doorway.set(1 - (S.moodT - 0.7) / 0.18);
        if (S.moodT > 0.82 && !S.banged) { S.banged = true; sound('truckDoor', S.mood === 'close' ? 0.35 : 1); }
      }
    }
    you.mixer.update(dt);
    person.mixer.update(dt);
    G.shot(G.camera);
    updateTruckLights(dark());        // headlights and shadows leave with the truck
    restageNightLights();

    // Done talking: nothing left on screen for a moment.
    if (S.ready && !hasCards()) {
      S.idle += dt;
      if (S.idle > (S.mood === 'slam' || S.mood === 'close' ? 1.1 : 0.12)) end();
    } else S.idle = 0;
  }

  let last = performance.now();
  const loop = (now) => {
    if (scene !== S) return;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    try { step(dt); } catch (err) { console.error('doorstep:', err); restore(); if (!S.ready) onReady(); return; }
    if (scene === S) S.raf = requestAnimationFrame(loop);
  };

  function restore() {
    if (scene !== S) return;
    scene = null;
    cancelAnimationFrame(S.raf);
    removeEventListener('keydown', skip);
    G.overlayOpen = false;
    G.shot = null;
    document.body.classList.remove('hh-doorstep');
    G.camera.clearViewOffset();
    if (S.set) {
      const { person, doorway, hidden, parked, walkerWas, fovWas } = S.set;
      for (const v of parked) v.mesh.visible = true;
      G.camera.fov = fovWas;
      person.mesh.removeFromParent();
      person.material.dispose();
      person.skin.skeleton.dispose();
      you.mesh.removeFromParent();
      you.pose = null;
      dispose(doorway.group);
      for (const p of hidden) p.hide = false;
      if (G.walker) G.walker.mesh.visible = walkerWas;
    }
    G.camera.updateProjectionMatrix();
    curtain.style.opacity = '0';
  }

  let ending = false;
  function end() {
    if (ending) return;
    ending = true;
    G.overlayOpen = true;
    curtain.style.opacity = '1';
    setTimeout(restore, 240);
  }

  S.raf = requestAnimationFrame(loop);
  return { react: (mood) => { S.mood = mood; S.moodT = 0; } };
}
