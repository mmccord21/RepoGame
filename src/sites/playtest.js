// Playtest shortcuts, dev server only (sites/index.js leaves this out of production builds).
// Not a place: it adds a card to the phone's ⚙ tab so any part of the game can be tried without
// grinding up to it.
import { G, absHours } from '../game.js';
import { saveState } from '../state.js';
import * as UI from '../ui.js';
import { backToTruck, buildTruck } from '../player.js';
import { pullCase } from '../casework.js';
import { WESTFIELD } from './flightschool.js';
import { TOWNS } from '../towns.js';
import { depart } from '../travel.js';

const SPOTS = {
  yard: { town: 'hollis', name: "Big Rick's yard", x: -80.5, z: -112 },
  marina: { town: 'hollis', name: 'Marina', x: 0, z: 300 },
  reservoir: { town: 'cedar', name: 'Reservoir', x: 0, z: 300 },
  airfield: { town: 'cedar', name: 'Cedar Valley Airfield', x: 470, z: -55 },
  school: { town: 'westfield', name: 'Flight school', x: -395, z: 0, rot: WESTFIELD.lot.rot },
};
// The spots in this town, and the drive to the others.
const places = () => Object.entries(SPOTS).filter(([, s]) => s.town === G.state.town).map(([id, s]) => button('ptGo', s.name, id)).join('')
  + Object.values(TOWNS).filter((t) => t.id !== G.state.town).map((t) => button('ptDrive', `Drive to ${t.name}`, t.id)).join('');

const button = (act, label, arg = '') => `<button class="ghost" data-act="${act}" data-arg="${arg}" style="margin:6px 6px 0 0">${label}</button>`;

function grantPilot() {
  const s = G.state;
  s.licenses = { ...(s.licenses || {}), pilot: true, pilotDay: s.licenses?.pilotDay || s.day, pilotNo: s.licenses?.pilotNo || 'PC-DEBUG' };
}

function ring(kind) {
  const s = G.state;
  if (s.job) { UI.toast('Finish or drop your current case first (Case tab).', 'bad'); return; }
  if (kind === 'plane') grantPilot();
  if (kind === 'boat') s.upgrades.ownTruck = true;   // Rick doesn't hand out boat files
  G.forceCallKind = kind;
  s.nextCallAt = absHours();
  UI.closePhone();
}

function goTo(id) {
  const spot = SPOTS[id];
  if (!spot) return;
  if (G.mode !== 'truck' && G.mode !== 'foot') { UI.toast(`Get out of the ${G.mode} first.`, 'bad'); return; }
  if (G.mode === 'foot') backToTruck();
  Object.assign(G.truck, { x: spot.x, z: spot.z, rot: spot.rot ?? G.truck.rot, speed: 0 });
  G.truck.sync?.();
  UI.closePhone();
  UI.toast(`${spot.name}.`);
}

export const playtest = {
  id: 'playtest',
  name: 'Playtest shortcuts',

  settingsHtml() {
    return `<div class="card"><h3>Playtest shortcuts</h3><div class="meta">Dev server only.</div>
      ${button('ptMoney', '+$10,000')}${button('ptUnlock', 'Own truck + 40 rep')}${button('ptPilot', 'Pilot certificate')}
      <div class="meta" style="margin-top:10px">Ring me a file</div>
      ${button('ptRing', 'Car', 'car')}${button('ptRing', 'Boat', 'boat')}${button('ptRing', 'Plane', 'plane')}${G.state.job ? button('ptDrop', 'Drop current case first') : ''}
      <div class="meta" style="margin-top:10px">Put my truck at</div>
      ${places()}</div>`;
  },

  phoneAction(act, arg) {
    const s = G.state;
    if (act === 'ptMoney') { s.money += 10000; UI.toast('+$10,000', 'money'); }
    else if (act === 'ptUnlock') { s.upgrades.ownTruck = true; s.rep = Math.max(s.rep, 40); buildTruck(); UI.toast('Your own truck, 40 rep.', 'money'); }
    else if (act === 'ptPilot') { grantPilot(); UI.toast('Pilot certificate granted.', 'money'); }
    else if (act === 'ptDrop') { if (s.job) pullCase(); }
    else if (act === 'ptRing') ring(arg);
    else if (act === 'ptGo') goTo(arg);
    else if (act === 'ptDrive') { if (G.mode !== 'truck') backToTruck(); UI.closePhone(); depart(arg); return; }
    else return;
    saveState(s);
  },
};
