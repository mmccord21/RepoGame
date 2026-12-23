// Career state: money, reputation, upgrades. Saved to localStorage.

import { migrateSave } from './migrate.js';

const KEY = 'repogame.save.v1';

export const UPGRADES = [
  { id: 'ownTruck', name: 'Used wrecker (your own truck)', price: 1800, rep: 3,
    desc: 'Stop splitting with Rick. Keep 100% of direct contracts and unlock lenders on the job board.' },
  { id: 'skipTrace', name: 'Skip-trace database subscription', price: 600, rep: 2,
    desc: 'Every new case starts with the debtor\'s current address already in your notes.' },
  { id: 'quietRig', name: 'Low-noise rigging', price: 500, rep: 0,
    desc: 'Rubber-coated chains and a quieter winch. Hooking makes 40% less noise.' },
  { id: 'wheelLift', name: 'Hydraulic wheel-lift', price: 1200, rep: 5, needs: 'ownTruck',
    desc: 'Scoop a car in 3.5 seconds instead of 6. Busy lots start to look doable. Requires your own truck.' },
  { id: 'selfLoader', name: 'Self-loader rig (repo special)', price: 3500, rep: 12, needs: 'wheelLift',
    desc: 'Integrated self-loading wheel-lift: grab-and-go in 2 seconds without leaving the cab. Hook in broad daylight.' },
  { id: 'lpr', name: 'License plate reader (LPR) cameras', price: 1500, rep: 3,
    desc: 'Roof cameras scan every plate you drive past (about 20 m) and ping when they hit your target. Real repo agents live by these.' },
  { id: 'marineKit', name: 'Marine ignition kit', price: 1200, rep: 15,
    desc: 'Universal boat keys and a jumper harness. Hot-wire a boat in 3.5 seconds instead of 7.' },
  { id: 'scanner', name: 'Police scanner', price: 450, rep: 0,
    desc: 'Cops take longer to respond, and you can see them on the minimap.' },
  { id: 'engine', name: 'Engine rebuild', price: 900, rep: 4, needs: 'ownTruck',
    desc: 'More power. Outrun trouble while towing.' },
];

// Goals shown locked on the Shop tab until done(state) says otherwise.
export const FUTURE = [
  { name: 'Pilot certificate', desc: 'Unlocks plane files. Take the checkride at Westfield Flight School, outside Cedar Valley ($3,000). Needs your own truck.', rep: 25, done: (s) => !!s.licenses?.pilot },
];

export function newState() {
  return {
    money: 150, rep: 0, day: 1, hours: 9.0,
    upgrades: {}, jobsDone: 0, jobsFailed: 0, earned: 0,
    job: null, offers: null, introSeen: false,
    town: 'hollis', trip: null,        // which town you're in; the highway drive in progress, if any
    mapVersion: 2,                     // 2: the map split into towns (migrate.js brings older saves over)
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const save = JSON.parse(raw);
      return Object.assign(newState(), save.mapVersion ? save : migrateSave(save));
    }
  } catch (e) { /* ignore */ }
  return newState();
}

export function saveState(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
}

export function resetState() {
  localStorage.removeItem(KEY);
}

export function rankFor(rep) {
  if (rep >= 25) return 'Repo Pro';
  if (rep >= 12) return 'Independent Agent';
  if (rep >= 5) return 'Reliable Hand';
  if (rep >= 2) return 'Side Gig';
  return 'Rookie';
}
