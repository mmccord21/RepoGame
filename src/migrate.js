// Saves from before the map was split into towns. Their open case and voicemails point at places on
// the old map: each one moves into a town (cars and boats to Port Hollis, planes to Cedar Valley),
// its places swapped for new ones of the same sort. Pure logic, no DOM.
import { TOWNS, HOME_TOWN, townView } from './towns.js';
import { mulberry32 } from './game.js';

const OLD_ID = /^p\d+$/;      // the old town numbered its places p0, p1...; the towns use hp0, cp0, wp0
const KINDS = {
  listedHome: ['home'], residence: ['apartment', 'motel', 'home'], work: ['work', 'store', 'diner', 'gym'], hangout: ['bar'],
};

export function moveJob(job) {
  if (!job || job.town) return job;
  const town = job.kind === 'plane' ? 'cedar' : HOME_TOWN;
  const view = townView(town);
  const rng = mulberry32(((job.seed || 1) ^ 0x70771) >>> 0);
  const moved = new Map(), used = new Set();
  const swap = (id, kinds = ['home']) => {
    if (!OLD_ID.test(id || '')) return id;            // marina, airfield... keep their ids
    if (!moved.has(id)) {
      const all = view.places.filter((p) => kinds.includes(p.kind));
      const free = all.filter((p) => !used.has(p.id));
      const pool = free.length ? free : all;
      const p = pool[Math.floor(rng() * pool.length)];
      used.add(p.id);
      moved.set(id, p.id);
    }
    return moved.get(id);
  };

  const places = job.places || {};
  for (const role of Object.keys(KINDS)) if (places[role]) places[role] = swap(places[role], KINDS[role]);
  for (const s of job.schedule || []) s.place = swap(s.place);
  const byId = (obj, value = (v) => v) => Object.fromEntries(Object.entries(obj || {}).map(([id, v]) => [swap(id), value(v, swap(id))]));
  job.spots = byId(job.spots, (i, id) => i % (view.places.find((p) => p.id === id)?.parking.length || 1));
  job.visited = byId(job.visited);
  job.roles = byId(job.roles);
  job.leads = [...new Set((job.leads || []).map((id) => swap(id)))];
  for (const w of job.windows || []) w.place = swap(w.place);
  for (const s of job.sightings || []) if (s.place) s.place = swap(s.place);
  if (job.clue?.lead) job.clue.lead = swap(job.clue.lead);
  job.town = town;

  // The notes still say the old addresses, so the file says what they are now.
  const known = job.leads.map((id) => view.places.find((p) => p.id === id)).filter(Boolean);
  if (moved.size && known.length) {
    job.notes ||= [];
    job.notes.push(`The county redrew its streets. Updated addresses, now in ${TOWNS[town].name}: ${known.map((p) => (p.kind === 'home' || p.name === p.address ? p.name : `${p.name}, ${p.address}`)).join('; ')}.`);
  }
  return job;
}

export function migrateSave(save) {
  moveJob(save.job);
  for (const offer of save.offers || []) moveJob(offer);
  save.town = HOME_TOWN;
  save.trip = null;
  save.mapVersion = 2;
  return save;
}
