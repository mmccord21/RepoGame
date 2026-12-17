// Witnesses: people hanging around each place, re-rolled every half hour of game time.
// They're what fills the noise meter. Shared by every site: a place can shape its own crowd with
//   place.offHoursCrowd(rng) -> people there while it's closed (null/undefined = nobody)
//   place.witnessSpot(i, night, rng) -> { x, z, y } to stand somewhere other than by the door
import { makePerson } from './models.js';
import { inHours } from './jobs.js';
import { bakeStatic } from './bake.js';
import { peopleReady, makeCharacter } from './people.js';
import { G, rng } from './game.js';

const SHIRTS = [0xc0392b, 0x2e86de, 0x27ae60, 0xf39c12, 0x8e44ad, 0xecf0f1, 0x34495e, 0xd35400];
export const SKINS = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
const peoplePool = [];
export function refreshPeople() {
  const scene = G.scene;
  for (const p of G.people) {
    if (p.char) { p.mesh.visible = false; peoplePool.push(p); } else scene.remove(p.mesh);
  }
  G.people = [];
  const h = G.state.hours;
  const night = h < 6 || h >= 21;
  for (const place of G.world.places) {
    const closed = !inHours(h, place.open);
    const offHours = closed ? place.offHoursCrowd?.(rng) : null;
    if (closed && offHours == null) continue;
    let n = closed ? offHours : place.witnesses;
    if (place.kind === 'home') n = !night && rng() < 0.12 ? 1 : 0;
    else if (place.kind === 'bar') n = h >= 19 || h < 1 ? n + 2 : n;
    else if (night) n = Math.floor(n / 2);
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, d = 1.5 + rng() * 5;
      const x = place.door.x + Math.cos(a) * d, z = place.door.z + Math.sin(a) * d;
      let p;
      if (peopleReady()) {
        p = peoplePool.pop();
        if (!p) { const char = makeCharacter(rng); scene.add(char.mesh); p = { char, mesh: char.mesh }; }
        const r = rng();
        p.char.currentName = null;
        p.char.play(r < 0.08 ? 'Wave' : r < 0.55 ? 'Idle' : 'Idle_Neutral', { fade: 0, offset: rng() * 2 });
      } else {
        const mesh = makePerson({ shirt: SHIRTS[Math.floor(rng() * SHIRTS.length)], pants: 0x2c3e50, skin: SKINS[Math.floor(rng() * SKINS.length)] });
        bakeStatic(mesh); mesh.userData.parts = null;
        scene.add(mesh);
        p = { mesh };
      }
      p.x = x; p.z = z; p.place = place; p.phase = rng() * 10;
      p.baseRot = rng() * Math.PI * 2;
      let py = 0;
      const spot = place.witnessSpot?.(i, night, rng);
      if (spot) { p.x = spot.x; p.z = spot.z; py = spot.y; }
      p.mesh.position.set(p.x, py, p.z);
      p.mesh.rotation.y = p.baseRot;
      p.mesh.visible = true;
      G.people.push(p);
    }
  }
}

export function animatePeople(t, dt, frameNo) {
  const truck = G.truck;
  for (const p of G.people) {
    const d = Math.hypot(p.x - truck.x, p.z - truck.z);
    if (!p.char) { p.mesh.rotation.y += Math.sin(t * 0.5 + p.phase) * 0.003; continue; }
    const near = d < G.quality.peopleDist;
    p.mesh.visible = near;
    if (!near) continue;
    // bystanders turn to stare at a noisy tow truck
    let want = p.baseRot + Math.sin(t * 0.3 + p.phase) * 0.4;
    if ((G.hook.active || G.hook.blown) && d < 40) want = Math.atan2(truck.x - p.x, truck.z - p.z);
    let diff = Math.atan2(Math.sin(want - p.mesh.rotation.y), Math.cos(want - p.mesh.rotation.y));
    p.mesh.rotation.y += diff * Math.min(1, dt * 3);
    // full-rate animation up close, every 3rd frame further out
    p.animDt = (p.animDt || 0) + dt;
    if (d < 30 || frameNo % 3 === 0) { p.char.mixer.update(p.animDt); p.animDt = 0; }
  }
}
