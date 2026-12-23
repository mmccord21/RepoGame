// Playtest shortcuts, dev server only (sites/index.js leaves this out of production builds).
// Not a place: it adds a card to the phone's ⚙ tab so any part of the game can be tried without
// grinding up to it.
import { G, absHours } from '../game.js';
import { saveState } from '../state.js';
import * as UI from '../ui.js';
import { backToTruck, buildTruck } from '../player.js';
import { pullCase } from '../casework.js';
import { WESTFIELD } from './flightschool.js';

const SPOTS = {
  yard: { name: "Big Rick's yard", x: -205, z: -210 },
  marina: { name: 'Marina', x: 0, z: 300 },
  airfield: { name: 'Cedar Valley Airfield', x: 470, z: -55 },
  school: { name: 'Flight school', x: -395, z: 0, rot: WESTFIELD.lot.rot },
};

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
      ${Object.entries(SPOTS).map(([id, s]) => button('ptGo', s.name, id)).join('')}</div>`;
  },

  phoneAction(act, arg) {
    const s = G.state;
    if (act === 'ptMoney') { s.money += 10000; UI.toast('+$10,000', 'money'); }
    else if (act === 'ptUnlock') { s.upgrades.ownTruck = true; s.rep = Math.max(s.rep, 40); buildTruck(); UI.toast('Your own truck, 40 rep.', 'money'); }
    else if (act === 'ptPilot') { grantPilot(); UI.toast('Pilot certificate granted.', 'money'); }
    else if (act === 'ptDrop') { if (s.job) pullCase(); }
    else if (act === 'ptRing') ring(arg);
    else if (act === 'ptGo') goTo(arg);
    else return;
    saveState(s);
  },
};
