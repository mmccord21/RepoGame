// HUD, phone, minimap and full-screen map. All DOM/canvas; reads from the shared game object G.

import { TOWNS, HOME_TOWN, findPlace, knownTown, slipList } from './towns.js';
import { CLIENTS, fmtHour, payoutFor } from './jobs.js';
import { money, pctStr, riskWords, canFlyPlanes } from './calls.js';
import { UPGRADES, FUTURE, rankFor } from './state.js';
import { PRESETS } from './quality.js';
import { KIT, PLANE_KIT, PROBLEMS, kitSlots, kitInfo, prepPlan, costTotal, caseFuel } from './prep.js';
import { TRUCK_TYPES, idleDrivers, idleTrucks, successChance, trustOf, trustMultiplier, ensureCompany } from './company.js';

const $ = (id) => document.getElementById(id);
let G = null;
let phoneTab = 'case';

// ---------- Icons & small helpers ----------
// Line icons on a 24 px grid, so no emoji has to stand in for one.
const ICONS = {
  case: '<path d="M3 6h6l2 2h10v11H3z"/>',
  notes: '<path d="M12 21s-6.5-5.600-6.500-11a6.500 6.500 0 0 1 13 0c0 5.400-6.500 11-6.500 11z"/><circle cx="12" cy="10" r="2.300"/>',
  jobs: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8.500 7V4.500h7V7M3 12.500h18"/>',
  shop: '<path d="M14.500 6.500a4 4 0 0 0-5.300 5L3.500 17.200a1.900 1.900 0 0 0 2.700 2.700l5.700-5.700a4 4 0 0 0 5-5.300l-2.700 2.700-2.600-.7-.7-2.600z"/>',
  biz: '<path d="M4 21V5l9-2v18M13 9h7v12M2 21h20M7.500 8h2M7.500 12h2M7.500 16h2M16 13h1M16 17h1"/>',
  career: '<circle cx="12" cy="9" r="5.500"/><path d="M8.500 13.500 7 21l5-2.500 5 2.500-1.500-7.500"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2.200"/><circle cx="8" cy="17" r="2.200"/>',
  phone: '<path d="M5 3.500h4l1.800 4.600-2.300 1.600a11 11 0 0 0 5.800 5.800l1.600-2.300 4.600 1.800v4a2 2 0 0 1-2 2C10 21 3 14 3 5.500a2 2 0 0 1 2-2z"/>',
  siren: '<path d="M7 17v-5a5 5 0 0 1 10 0v5M5 21h14v-4H5zM12 2v2M4 5.500 5.500 7M20 5.500 18.500 7"/>',
  camera: '<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.500"/>',
  plane: '<path d="M12 2.500c1 0 1.500 1 1.500 2.500v4l8 4.700v2l-8-2.300v4.400l2.500 2v1.700l-4-1.100-4 1.100v-1.700l2.500-2v-4.400l-8 2.300v-2l8-4.700V5c0-1.500.5-2.500 1.500-2.500z"/>',
  warn: '<path d="M12 3.500 22 20H2zM12 10v4.500M12 17.300v.2"/>',
  check: '<path d="M4 12.500l5 5L20 6.500"/>',
  cross: '<path d="M6 6l12 12M18 6 6 18"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  toolbox: '<rect x="3" y="9" width="18" height="11" rx="1.500"/><path d="M8 9V5h8v4M3 14h18M10 14v2h4v-2"/>',
  fast: '<path d="M4 6l7 6-7 6zM13 6l7 6-7 6z"/>',
  arrow: '<path d="M12 2.500 20 21l-8-4.500L4 21z"/>',
  signal: '<path d="M4 20v-3M9 20v-7M14 20v-11M19 20V5"/>',
  battery: '<rect x="2" y="7.500" width="17" height="9" rx="2"/><path d="M5.500 10.500v3M9 10.500v3M12.500 10.500v3M22 11v2"/>',
};
export const icon = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

// Messages written elsewhere (sites, casework) can carry emoji and tick marks: draw them as icons.
const GLYPHS = { '📞': 'phone', '📷': 'camera', '🚨': 'siren', '⚠': 'warn', '🛩': 'plane', '✔': 'check', '✓': 'check', '✖': 'cross', '✗': 'cross', '🔒': 'lock' };
const GLYPH_RE = new RegExp(`(${Object.keys(GLYPHS).join('|')})[\\uFE0E\\uFE0F]?`, 'u');
function decorate(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), hits = [];
  while (walker.nextNode()) if (GLYPH_RE.test(walker.currentNode.nodeValue)) hits.push(walker.currentNode);
  for (const node of hits) {
    const frag = document.createDocumentFragment();
    node.nodeValue.split(new RegExp(GLYPH_RE.source, 'gu')).forEach((part, i) => {
      if (i % 2) { const t = document.createElement('template'); t.innerHTML = icon(GLYPHS[part]); frag.append(t.content); }
      else if (part) frag.append(part);
    });
    node.replaceWith(frag);
  }
}

// The number on the folder: the same one the end card and the title card use.
export const caseNo = (job) => String(job.id).replace(/\D/g, '').slice(-4).padStart(4, '0');
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const initials = (name) => String(name).split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const CLIENT_COLORS = { rick: '#a8862c', firstState: '#2f6db5', apex: '#b5352f', valley: '#4f8a3c', lakeshore: '#1f7f7a' };
const pips = (n, max = 3) => `<span class="pips" title="${n} of ${max}">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;

// Live HUD elements are redrawn every frame: only touch the DOM when the content changes.
const drawn = {};
function paint(id, html) {
  if (drawn[id] === html) return;
  drawn[id] = html;
  $(id).innerHTML = html;
  decorate($(id));
}

export function initUI(game, handlers) {
  G = game;
  document.querySelectorAll('[data-icon]').forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));
  document.querySelectorAll('.phone-tabs button').forEach((b) => {
    b.innerHTML = `${icon(b.dataset.tab)}<span>${b.textContent}</span>`;
    b.addEventListener('click', () => { phoneTab = b.dataset.tab; renderPhone(); $('phoneBody').scrollTop = 0; });
  });
  $('dialog').addEventListener('click', () => closeDialog());
  $('cardChoices').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-i]');
    if (btn) pickCard(Number(btn.dataset.i));
  });
  for (const id of ['ring', 'callChoices']) {
    $(id).addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-call]');
      if (btn && !btn.disabled) handlers.onCallAction(btn.dataset.call);
    });
  }
  $('phoneBody').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    handlers.onPhoneAction(btn.dataset.act, btn.dataset.arg);
    renderPhone();
  });
  $('bigmapCanvas').addEventListener('click', (e) => {
    const c = $('bigmapCanvas');
    const r = c.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width * c.width;
    const py = (e.clientY - r.top) / r.height * c.height;
    const { x, z } = bigmapToWorld(px, py);
    let best = null, bd = 18;
    for (const p of G.world.places) {
      const cx = (p.lot.minX + p.lot.maxX) / 2, cz = (p.lot.minZ + p.lot.maxZ) / 2;
      const d = Math.hypot(cx - x, cz - z);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) { handlers.setWaypoint(best.id); toast(`GPS set: ${best.name}`); }
    else { handlers.setWaypoint(null); }
    drawBigMap();
  });
}

// ---------- Toasts & dialog ----------
export function toast(text, cls = '') {
  const el = document.createElement('div');
  el.className = `toast ${cls}`;
  el.textContent = text;
  decorate(el);
  $('toasts').appendChild(el);
  setTimeout(() => { el.style.transition = 'opacity 0.5s'; el.style.opacity = '0'; }, 4200);
  setTimeout(() => el.remove(), 4800);
  while ($('toasts').children.length > 5) $('toasts').firstChild.remove();
}

export function showDialog(speaker, text) {
  $('dialogSpeaker').textContent = speaker;
  $('dialogText').textContent = text;
  decorate($('dialogText'));
  $('dialog').classList.remove('hidden');
  G.dialogOpen = true;
  G.dialogOpenedAt = performance.now();
}
export function closeDialog() {
  $('dialog').classList.add('hidden');
  G.dialogOpen = false;
  if (G.dialogQueue?.length) {
    const [s, t] = G.dialogQueue.shift();
    showDialog(s, t);
  }
}
// A modal card with buttons: decisions (surprises), the inspection sheet, the end card.
// Cards queue; the game pauses while one is up. Number keys pick options.
let cardQueue = [], cardOpts = null;
export function showCard(card) {
  if (G.cardOpen) { cardQueue.push(card); return; }
  G.cardOpen = true;
  cardOpts = card.options || [{ label: 'OK' }];
  $('cardTitle').textContent = card.title;
  $('cardBody').innerHTML = card.html;
  $('cardChoices').innerHTML = cardOpts.map((o, i) => `<button data-i="${i}" class="${i ? 'ghost' : ''}"><span class="key">${i + 1}</span> <span>${o.label}</span></button>`).join('');
  decorate($('cardBody'));
  decorate($('cardChoices'));
  const stamp = STAMPS.find(([re]) => re.test(card.title));
  $('cardStamp').textContent = stamp?.[1] || '';
  $('cardStamp').className = stamp ? stamp[2] : 'hidden';
  $('card').classList.remove('hidden');
  $('card').querySelector('.card-scroll').scrollTop = 0;
}
// Some outcomes get a rubber stamp across the form.
const STAMPS = [[/: recovered$/i, 'Recovered', ''], [/^checkride: passed/i, 'Passed', ''], [/^checkride: not passed/i, 'Failed', 'bad'], [/: wrecked$/i, 'Wrecked', 'bad']];
export function pickCard(i) {
  const o = cardOpts?.[i];
  if (!o) return;
  $('card').classList.add('hidden');
  G.cardOpen = false; cardOpts = null;
  o.act?.();
  if (!G.cardOpen && cardQueue.length) showCard(cardQueue.shift());
}

export function queueDialog(speaker, text) {
  if (G.dialogOpen) (G.dialogQueue ||= []).push([speaker, text]);
  else showDialog(speaker, text);
}

// ---------- HUD ----------
const CONTROLS = {
  truck: [['WASD', 'drive'], ['Space', 'brake'], ['E', 'interact'], ['F', 'get out'], ['Tab', 'phone'], ['M', 'map'], ['T', 'wait'], ['C', 'camera']],
  foot: [['WASD', 'walk'], ['Shift', 'run'], ['E', 'interact'], ['F', 'get in'], ['Tab', 'phone'], ['M', 'map'], ['C', 'camera']],
  boat: [['W S', 'throttle'], ['A D', 'steer'], ['Tab', 'phone'], ['M', 'map'], ['C', 'camera']],
};   // flying: the instrument panel lists its own
const HELP_MS = 15000;                          // how long the controls stay up after you switch
// L is the night lighting's flashlight: only mentioned when that module (which sets G.night) is there.
const controlsFor = (mode) => (mode === 'foot' && G.night ? [...CONTROLS.foot, ['L', 'flashlight']] : CONTROLS[mode] || []);
const controlsHtml = (mode) => controlsFor(mode).map(([k, v]) => `<span><kbd>${k}</kbd>${v}</span>`).join('');
let helpUntil = 0;

export function updateHUD() {
  const s = G.state, mode = G.mode, now = performance.now();
  if ($('hud').dataset.mode !== mode) {
    $('hud').dataset.mode = mode;
    helpUntil = now + HELP_MS;
    paint('help', controlsHtml(mode));
  }
  if (G.dialogOpen) helpUntil = Math.max(helpUntil, now + HELP_MS / 2);   // still there once you've finished reading
  $('help').classList.toggle('faded', now > helpUntil);

  $('money').textContent = `$${s.money.toLocaleString()}`;
  $('rank').textContent = `${rankFor(s.rep)} · ${Math.floor(s.rep)} rep`;
  $('clock').textContent = fmtHour(s.hours);
  $('ff').classList.toggle('hidden', !G.fastForward);
  $('day').textContent = `Day ${s.day}`;
  $('truckline').textContent = (s.upgrades.ownTruck ? 'Your truck' : "Rick's truck (60% cut to Rick)") + ` · hook ${G.hookTime().toFixed(1)}s`;
  const street = G.world.streetNameAt(G.focus.x, G.focus.z), town = G.world.def.name;
  paint('street', street ? `<b>${street}</b><small>${town}</small>` : `<b>${town}</b>`);

  // Work order: hidden while you're at the controls of something the case isn't about.
  const job = s.job;
  $('objective').classList.toggle('hidden', !(mode === 'truck' || mode === 'foot' || (mode === 'boat' && job?.kind === 'boat')));
  let obj = '';
  if (!job) obj = G.call?.stage === 'ring' ? '<b>Phone\'s ringing.</b><br>Y to answer.' : `<b>No open file.</b><br>${G.state.offers?.length ? 'Voicemail waiting: phone (Tab) → Jobs.' : 'Wait for a call, or phone (Tab) → Jobs to ask for work.'}`;
  else if (G.sites.some((st) => (obj = st.objective?.(job) || ''))) { /* a site owns this case's objective (planes) */ }
  else if (job.hooked && job.kind === 'boat') obj = `<b>You've got the boat!</b> Run "${job.vehicle.name}" to ${TOWNS[job.town || HOME_TOWN].marina.recovery} on the east shore. Lake patrol will chase if anyone saw you.`;
  else if (job.hooked) obj = `<b>Hooked!</b> Tow the ${job.vehicle.desc} to Big Rick's impound lot${s.town === HOME_TOWN ? '' : ' in Port Hollis (Highway 9)'}.`;
  else {
    obj = `<b>Find:</b> ${job.vehicle.desc}<br><span class="plate">${job.vehicle.plate}</span>`;
    if (job.kind === 'boat') obj += job.slipKnown ? `<br><span class="dim">Slip ${slipList(job.town || HOME_TOWN)[job.slipIdx].id} at ${TOWNS[job.town || HOME_TOWN].marina.name}</span>` : `<br><span class="dim">Which marina? Which slip? Ask around.</span>`;
    const town = knownTown(job);
    if (town && town !== s.town) obj += `<br><span class="warn">In ${TOWNS[town].name}: take Highway 9</span>`;
    obj += `<br><span class="dim">Debtor: ${job.debtor.name}</span>`;
    obj += `<br><span class="dim">${job.leads.length} lead${job.leads.length === 1 ? '' : 's'} · Tab for case file</span>`;
    if (job.deadline) {
      const left = job.deadline - s.day;
      obj += `<br><span class="${left <= 0 ? 'warn' : 'dim'}">${left <= 0 ? 'DUE TODAY (midnight)' : `Due in ${left} day${left === 1 ? '' : 's'}`}</span>`;
    }
  }
  paint('objective', `<div class="wo-head"><span>Work order</span><span>${job ? `#${caseNo(job)}` : 'none'}</span></div>${obj}`);

  // GPS
  const wp = G.waypointPos();
  if (wp) {
    const dx = wp.x - G.focus.x, dz = wp.z - G.focus.z;
    const dist = Math.hypot(dx, dz);
    const a = Math.atan2(dx, dz) - G.camYaw;
    $('gps').classList.remove('hidden');
    $('gpsArrow').style.transform = `rotate(${-a}rad)`;
    $('gpsText').textContent = `${wp.name} · ${Math.round(dist)} m`;
  } else $('gps').classList.add('hidden');

  // Alert meter
  const h = G.hook;
  if (h.active || h.alert > 1) {
    $('alert').classList.remove('hidden');
    $('alertFill').style.width = `${Math.min(100, h.alert)}%`;
    $('alertLabel').textContent = h.blown ? 'BLOWN — GET OUT' : h.alert > 60 ? 'SOMEONE NOTICED' : 'NOISE';
  } else $('alert').classList.add('hidden');

  // Police
  if (G.cop || G.copTimer > 0) {
    $('heat').classList.remove('hidden');
    $('heatText').textContent = G.cop ? (G.cop.lostTimer > 0 ? `LOSING THEM… ${Math.ceil(8 - G.cop.lostTimer)}` : 'POLICE ON YOU — lose them or reach the impound') : 'SOMEONE CALLED THE COPS';
  } else $('heat').classList.add('hidden');

  // Prompt
  const p = G.prompt;
  if (p && !G.dialogOpen) {
    $('prompt').classList.remove('hidden');
    paint('promptText', promptHtml(p.text));
    $('promptFill').parentElement.style.display = p.hold ? 'block' : 'none';
    $('promptFill').style.width = `${(p.progress || 0) * 100}%`;
  } else $('prompt').classList.add('hidden');
}

// "[E] Knock — ..." and "Hold E — ..." get a keycap; a second line (the risk) sits under it.
function promptHtml(text) {
  const [first, ...rest] = String(text).split('\n');
  const m = /^(?:\[(\w+)\]\s*|Hold (\w) — )(.*)$/.exec(first);
  const main = m ? `${m[2] ? '<span class="pr-hold">HOLD</span>' : ''}<kbd>${m[1] || m[2]}</kbd>${esc(m[3].charAt(0).toUpperCase() + m[3].slice(1))}` : esc(first);
  return `<div class="pr-main">${main}</div>${rest.length ? `<div class="pr-sub">${esc(rest.join('\n'))}</div>` : ''}`;
}

// ---------- Minimap ----------
export function drawMinimap() {
  const c = $('minimap'), ctx = c.getContext('2d');
  const W = c.width, R = W / 2, scale = 0.62;
  ctx.clearRect(0, 0, W, W);
  ctx.save();
  ctx.beginPath(); ctx.arc(R, R, R, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = '#26301f'; ctx.fillRect(0, 0, W, W);
  ctx.translate(R, R);
  ctx.rotate(G.camYaw - Math.PI);
  ctx.scale(scale, scale);
  ctx.translate(-G.focus.x, -G.focus.z);
  drawWorldShapes(ctx, 1 / scale, false);
  // target car once confirmed
  const job = G.state.job;
  if (job && job.confirmed && G.target?.mesh.visible && !job.hooked) dot(ctx, G.target.x, G.target.z, 5 / scale, '#e0442f');
  // cop
  if (G.cop && (G.state.upgrades.scanner || dist2(G.cop.v, G.focus) < 120)) dot(ctx, G.cop.v.x, G.cop.v.z, 5 / scale, '#4f7dff');
  if (G.owner) dot(ctx, G.owner.x, G.owner.z, 4 / scale, '#ff9b3a');
  ctx.restore();

  // waypoint (clamped to edge)
  const wp = G.waypointPos();
  if (wp) {
    const dx = wp.x - G.focus.x, dz = wp.z - G.focus.z;
    const a = G.camYaw - Math.PI;
    let sx = (dx * Math.cos(a) - dz * Math.sin(a)) * scale;
    let sy = (dx * Math.sin(a) + dz * Math.cos(a)) * scale;
    const d = Math.hypot(sx, sy);
    if (d > R - 10) { sx *= (R - 10) / d; sy *= (R - 10) / d; }
    ctx.fillStyle = '#37d67a'; ctx.strokeStyle = '#0b2b17'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(R + sx, R + sy, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  // player arrow
  ctx.fillStyle = '#f2b134'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(R, R - 9); ctx.lineTo(R + 6, R + 7); ctx.lineTo(R, R + 3); ctx.lineTo(R - 6, R + 7); ctx.closePath();
  ctx.fill(); ctx.stroke();
}

function dist2(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
function dot(ctx, x, z, r, col) {
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, z, r, 0, Math.PI * 2); ctx.fill();
}

const KIND_COLORS = { home: '#4a5a3c', apartment: '#6b5a8a', bar: '#8a4a3c', work: '#5a6a7a', gym: '#7a6a3c',
  diner: '#8a6a4a', store: '#4a6a8a', motel: '#8a5a7a', impound: '#a8862c' };

function drawWorldShapes(ctx, px, labels) {
  const job = G.state.job;
  const leads = new Set(job ? job.leads : []);
  const lake = G.world.lake;
  if (lake) {
    const w = lake.water;
    ctx.fillStyle = '#2b5a73'; ctx.fillRect(w.minX, w.minZ, w.maxX - w.minX, w.maxZ - w.minZ);
    ctx.fillStyle = '#9b7b55';
    for (const r of lake.walkRects) ctx.fillRect(r.minX, r.minZ, r.maxX - r.minX, r.maxZ - r.minZ);
    const y = lake.recovery.yard;
    ctx.fillStyle = '#4d6b30'; ctx.fillRect(y.minX, y.minZ, y.w, y.d);
  }
  for (const p of G.world.places) {
    const l = p.lot;
    ctx.fillStyle = leads.has(p.id) ? '#c9a227' : KIND_COLORS[p.kind] || '#444';
    ctx.fillRect(l.minX + 1, l.minZ + 1, l.maxX - l.minX - 2, l.maxZ - l.minZ - 2);
  }
  ctx.strokeStyle = '#8b8f94';
  for (const r of G.world.roads) {
    ctx.lineWidth = r.width;
    ctx.beginPath();
    if (r.axis === 'x') { ctx.moveTo(r.from, r.coord); ctx.lineTo(r.to, r.coord); }
    else { ctx.moveTo(r.coord, r.from); ctx.lineTo(r.coord, r.to); }
    ctx.stroke();
  }
  if (labels) {
    ctx.fillStyle = '#fff';
    ctx.font = `600 ${11 * px}px Bahnschrift, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    for (const p of G.world.places) {
      if (p.kind === 'home' && !leads.has(p.id)) continue;
      const cx = (p.lot.minX + p.lot.maxX) / 2, cz = (p.lot.minZ + p.lot.maxZ) / 2;
      ctx.fillStyle = leads.has(p.id) ? '#ffe27a' : '#fff';
      const tall = (p.lot.maxZ - p.lot.minZ) > (p.lot.maxX - p.lot.minX) * 1.5;
      ctx.save();
      ctx.translate(cx, cz);
      if (tall) ctx.rotate(-Math.PI / 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 3 * px;
      ctx.strokeText(p.name, 0, 4 * px);
      ctx.fillText(p.name, 0, 4 * px);
      ctx.restore();
    }
    ctx.fillStyle = '#cfd3d8';
    ctx.font = `700 ${10 * px}px Bahnschrift, "Segoe UI", sans-serif`;
    for (const r of G.world.roads) {
      const mid = r.from + (r.to - r.from) * 0.08;
      ctx.save();
      if (r.axis === 'x') { ctx.translate(mid, r.coord + 3.5 * px); }
      else { ctx.translate(r.coord, mid); ctx.rotate(Math.PI / 2); ctx.translate(0, 3.5 * px); }
      ctx.textAlign = 'left';
      ctx.fillStyle = '#20242a'; ctx.fillText(r.name, 0, 0);
      ctx.restore();
    }
  }
}

// ---------- Big map ----------
function bigmapXform() {
  const c = $('bigmapCanvas');
  // frame the town and Highway 9, plus the lake and marina to the north
  const half = G.world.lake ? 432 : G.world.half + 32;
  const cz = G.world.lake ? 116 : -8;
  const s = c.width / (half * 2);
  return { c, half, s, cz };
}
function bigmapToWorld(px, py) {
  const { half, s, cz } = bigmapXform();
  return { x: px / s - half, z: py / s - half + cz };
}
export function drawBigMap() {
  const c = $('bigmapCanvas');
  const size = Math.floor(Math.min(innerWidth, innerHeight) * 0.92 * devicePixelRatio);
  if (c.width !== size) { c.width = size; c.height = size; }
  const ctx = c.getContext('2d');
  const { half, s } = bigmapXform();
  ctx.fillStyle = '#1e2619'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.save();
  ctx.scale(s, s); ctx.translate(half, half - bigmapXform().cz);
  drawWorldShapes(ctx, 1 / s * devicePixelRatio, true);
  const wp = G.waypointPos();
  if (wp) { dot(ctx, wp.x, wp.z, 7 / s * devicePixelRatio, '#37d67a'); }
  const job = G.state.job;
  if (job && job.confirmed && G.target?.mesh.visible && !job.hooked) dot(ctx, G.target.x, G.target.z, 6 / s * devicePixelRatio, '#e0442f');
  const k0 = devicePixelRatio;   // the town's name, in screen space over the map
  // player
  ctx.save();
  ctx.translate(G.focus.x, G.focus.z);
  ctx.rotate(-G.focus.rot);
  const k = 1 / s * devicePixelRatio;
  ctx.fillStyle = '#f2b134'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5 * k;
  ctx.beginPath(); ctx.moveTo(0, 12 * k); ctx.lineTo(8 * k, -9 * k); ctx.lineTo(0, -4 * k); ctx.lineTo(-8 * k, -9 * k); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.font = `700 ${22 * k0}px Bahnschrift, "Segoe UI", sans-serif`; ctx.textAlign = 'left'; ctx.fillStyle = '#f5b42e';
  ctx.fillText(G.world.def.name, 14 * k0, 28 * k0);
}

// ---------- Phone ----------
export function openPhone(tab) {
  if (tab) phoneTab = tab;
  $('phone').classList.remove('hidden');
  G.phoneOpen = true;
  renderPhone();
}
export function closePhone() { $('phone').classList.add('hidden'); G.phoneOpen = false; }

const APPS = { case: 'Case file', notes: 'Case board', jobs: 'Dispatch', shop: 'Supply', biz: 'My company', career: 'Career', settings: 'Settings' };

export function renderPhone() {
  document.querySelectorAll('.phone-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === phoneTab));
  const s = G.state, job = s.job, P = (id) => findPlace(G.world, id, job?.town);
  $('phoneApp').textContent = APPS[phoneTab] || '';
  $('phoneCash').textContent = `$${s.money.toLocaleString()}`;
  $('phoneTime').textContent = fmtHour(s.hours);
  $('phoneBody').classList.toggle('paper', phoneTab === 'case' || phoneTab === 'notes');
  let h = '';
  if (phoneTab === 'case') {
    if (!job) h = `<div class="card file-card" data-tab="NO OPEN FILE"><h3>Nothing on the desk</h3><div class="meta">Work comes by phone. Answer when it rings, or ask for work on the Jobs tab.</div><button data-act="tab" data-arg="jobs">Open Jobs</button></div>` + renderToolbox(s, null);
    else {
      const stamps = (job.confirmed ? '<span class="pill">located</span>' : '') + (job.hooked ? '<span class="pill">hooked</span>' : '') + (job.spooked ? '<span class="pill warn">debtor spooked</span>' : '');
      h += `<div class="card file-card" data-tab="CASE #${caseNo(job)}"><div class="file-name">${job.debtor.name}</div>
        <div>${job.vehicle.desc}</div>
        <div style="margin:4px 0">${job.kind === 'plane' ? 'Tail' : job.kind === 'boat' ? 'Hull' : 'Plate'} <span class="plate">${job.vehicle.plate}</span></div>
        ${stamps ? `<div class="stamps">${stamps}</div>` : ''}
        <div class="meta">Client: ${CLIENTS[job.client].name} · Difficulty ${pips(job.tier)}</div>
        <div class="meta">${job.value ? `Recovery value ${money(job.value)} · ${pctStr(job.pct)} fee = ${money(job.fee)}` : `Fee $${job.fee}`} · <b>Your cut ${money(payoutFor(job, s))}</b>${job.pushed ? ' · <span class="warn">you pushed for this rate, don\'t blow it</span>' : ''}</div>
        ${job.deadline ? `<div class="meta">Deadline: end of Day ${job.deadline}</div>` : ''}</div>`;
      h += G.sites.map((st) => st.caseHtml?.(job) || '').join('');
      h += renderCondition(job, s) + renderToolbox(s, job) + renderPL(job, s);
      h += `<div class="card"><h3>Leads</h3>`;
      for (const id of job.leads) {
        const p = P(id);
        if (!p) continue;
        h += `<div class="lead"><div>${p.label}<div class="meta">${kindLabel(p)}${job.visited[id] ? ' · visited' : ''}</div></div>
          <button data-act="gps" data-arg="${id}">${G.waypointId === id ? 'GPS ✓' : 'GPS'}</button></div>`;
      }
      h += `<div class="meta" style="margin-top:6px">Drive to a lead and press E at the door to ask around. Run plates on matching vehicles with E.</div></div>`;
      h += `<div class="card"><h3>Wait it out</h3><div class="meta">Recon tells you when the coast is clear. Skip ahead to a quieter hour (or hold T while parked).</div>
        <button data-act="wait" data-arg="-1">+1 hour</button> <button data-act="wait" data-arg="-3">+3 hours</button>
        <button data-act="wait" data-arg="23">11 PM</button> <button data-act="wait" data-arg="2">2 AM</button> <button data-act="wait" data-arg="6">6 AM</button></div>`;
      h += `<div class="card"><h3>Tips</h3><div class="meta">Hooking makes noise. Witnesses and an awake owner fill the meter fast. Late night at the debtor's place is usually quietest — but knocking on their own door tips them off.</div>
        <button class="ghost" data-act="abandon">Abandon case (−1 rep)</button></div>`;
    }
  } else if (phoneTab === 'notes') {
    if (!job) h = `<div class="card"><div class="meta">No open case. The board fills in as you ask around.</div></div>`;
    else h += renderBoard(job, s);
  } else if (phoneTab === 'jobs') {
    const own = !!s.upgrades.ownTruck;
    h += `<div class="card"><h3>Work comes by phone</h3><div class="meta">${own
      ? 'Lenders call you with files. They quote what the vehicle is worth and the percentage they pay, and you can push for more once. Miss a call and it lands here as a voicemail until midnight.'
      : "Rick calls when he has a file for you. Want one now? Call him, or stop by his lot."}</div>
      <button data-act="askWork" ${job ? 'disabled' : ''}>${own ? 'Call around for work' : 'Call Rick for work'}</button>
      ${job ? '<span class="small dim"> finish your case first</span>' : ''}</div>`;
    const d0 = idleDrivers(s)[0], t0 = idleTrucks(s)[0];
    if ((s.offers || []).length) h += `<div class="card"><h3>Voicemail</h3><div class="meta">Call back to hear the terms. Unreturned files go to other agents at midnight.</div></div>`;
    for (let i = 0; i < (s.offers || []).length; i++) {
      const o = s.offers[i];
      const days = o.deadlineDays || 3;
      const who = o.client === 'rick' ? 'Big Rick' : `${CLIENTS[o.client].contact || ''}, ${CLIENTS[o.client].name}`;
      const at = o.town && knownTown(o);
      const caller = o.client === 'rick' ? 'Big Rick' : CLIENTS[o.client].contact || CLIENTS[o.client].name;
      h += `<div class="card"><h3><span class="avatar-sm" style="background:${CLIENT_COLORS[o.client] || '#555'}">${initials(caller)}</span>${who}${o.rush ? ' <span class="pill warn">RUSH</span>' : ''}</h3>
        <div>"${o.vehicle.desc}. Call me back."</div>
        <div class="meta">Difficulty ${pips(o.tier)} · ${days} day${days === 1 ? '' : 's'} to recover${at && at !== s.town ? ` · in ${TOWNS[at].name}` : ''}${trustOf(s, o.client) ? ` · trust ${trustOf(s, o.client)}` : ''}</div>
        <button data-act="callback" data-arg="${i}">Call back</button>
        ${d0 && t0 && o.kind !== 'boat' ? `<button class="ghost" data-act="dispatch" data-arg="${i}">Send ${d0.name.split(' ')[0]} (${Math.round(successChance(d0, t0, o) * 100)}% odds, keeps 35%)</button>` : ''}</div>`;
    }
    if (s.upgrades.ownTruck && !(d0 && t0)) h += `<div class="card"><div class="meta">Want these worked while you're busy? Hire a driver and buy a spare truck on the Company tab.</div></div>`;
  } else if (phoneTab === 'shop') {
    h += `<div class="card"><div class="meta">Cash: <b>$${s.money}</b> · Rep: <b>${Math.floor(s.rep)}</b></div></div>`;
    for (const u of UPGRADES) {
      const owned = s.upgrades[u.id];
      const locked = s.rep < u.rep || (u.needs && !s.upgrades[u.needs]);
      h += `<div class="card"><h3>${u.name} ${owned ? '<span class="pill">owned</span>' : ''}</h3>
        <div class="meta">${u.desc}</div>
        ${owned ? '' : `<button data-act="buy" data-arg="${u.id}" ${locked || s.money < u.price ? 'disabled' : ''}>Buy $${u.price}</button>
        ${locked ? `<span class="small dim"> needs ${u.rep} rep${u.needs ? ` + ${UPGRADES.find((x) => x.id === u.needs).name.toLowerCase()}` : ''}</span>` : ''}`}</div>`;
    }
    h += `<div class="card"><h3>Kit</h3><div class="meta">Tools for when the asset doesn't want to move. The truck holds ${kitSlots(s)}; the rest waits at the yard.</div></div>`;
    for (const [id, k] of Object.entries(kitFor(s))) {
      const owned = s.kit?.[id];
      h += `<div class="card"><h3>${k.plane ? icon('plane') : ''}${k.name} ${owned ? '<span class="pill">owned</span>' : ''}</h3><div class="meta">${k.desc}</div>
        ${owned ? '' : `<button data-act="kitBuy" data-arg="${id}" ${s.money < k.price ? 'disabled' : ''}>Buy $${k.price}</button>`}</div>`;
    }
    for (const f of FUTURE) if (!f.done?.(s)) h += `<div class="card" style="opacity:.55"><h3>${icon('lock')}${f.name}</h3><div class="meta">${f.desc} (${f.rep} rep)</div></div>`;
  } else if (phoneTab === 'biz') {
    h += renderBiz(s);
  } else if (phoneTab === 'settings') {
    h += `<div class="card"><h3>Graphics quality</h3><div class="meta">Lower settings run faster on laptops and phones. (Tree detail updates next time you load the game.)</div>`;
    for (const [k, p] of Object.entries(PRESETS)) {
      const on = G.gfx.preset === k;
      h += `<button data-act="gfx" data-arg="${k}" class="${on ? '' : 'ghost'}" style="margin:6px 6px 0 0">${p.label}${on ? ' ✓' : ''}</button>`;
    }
    const q = PRESETS[G.gfx.preset];
    h += `<div class="meta" style="margin-top:8px">Shadows: ${q.shadows ? q.shadowSize + 'px' : 'off'} · Glow: ${q.bloom ? 'on' : 'off'} · Resolution: ${Math.round(Math.min(devicePixelRatio, q.pixelRatio) * 100)}% · View distance: ${q.viewDist} m · People within ${q.peopleDist} m</div></div>`;
    h += `<div class="card"><h3>Performance</h3><button data-act="fps" class="${G.gfx.showFps ? '' : 'ghost'}">${G.gfx.showFps ? 'Hide' : 'Show'} FPS counter</button></div>`;
    for (const site of G.sites) h += site.settingsHtml?.() || '';
    h += `<div class="card"><h3>Controls</h3>${[['In the truck', 'truck'], ['On foot', 'foot'], ['In a boat', 'boat']].map(([name, m]) => `<div class="meta" style="margin:6px 0 4px">${name}</div><div class="controls small" style="justify-content:flex-start">${controlsHtml(m)}</div>`).join('')}</div>`;
  } else if (phoneTab === 'career') {
    h += `<div class="card"><h3>${rankFor(s.rep)}</h3>
      <div>Reputation: ${Math.floor(s.rep)}</div><div>Repos completed: ${s.jobsDone}</div><div>Failed / abandoned: ${s.jobsFailed}</div>
      <div>Total earned: $${s.earned.toLocaleString()}</div><div>Day ${s.day}</div></div>
      <div class="card"><div class="meta">Progress saves automatically.</div><button class="ghost" data-act="reset">Reset career</button></div>`;
  }
  $('phoneBody').innerHTML = h;
  decorate($('phoneBody'));
}

// ---------- Prep: condition sheet, toolbox, case P&L ----------
// The kit you can buy / carry: plane tools once you hold a pilot certificate.
const kitFor = (s) => (canFlyPlanes(s) ? { ...KIT, ...PLANE_KIT } : KIT);

function renderCondition(job, s) {
  const what = job.kind === 'boat' ? 'boat' : job.kind === 'plane' ? 'plane' : 'car';
  const id = job.kind === 'boat' ? 'hull ID' : job.kind === 'plane' ? 'tail number' : 'plate';
  let h = `<div class="card"><h3>Condition</h3>`;
  if (!job.inspected) {
    h += `<div class="meta">Unknown until you see it. Find the ${what}, confirm the ${id}, and get close${job.kind !== 'car' && job.kind ? ' on foot' : ''} to look it over.</div></div>`;
    return h;
  }
  const all = Object.keys(job.cond || {}).filter((k) => job.cond[k]);
  if (!all.length) return h + `<div class="meta">Looked it over. Nothing in your way.</div></div>`;
  const plan = prepPlan(job, s);
  for (const k of all) {
    const p = PROBLEMS[k];
    if (job.fixed?.[k]) { h += `<div class="lead"><div>${icon('check')} ${p.label}<div class="meta">dealt with</div></div></div>`; continue; }
    const tool = p.kit.find((id) => s.loadout?.includes(id));
    const how = tool ? `kit: ${kitInfo(tool).name.toLowerCase()}` : p.legal ? 'not legal to fly: decide at the plane' : p.fuelStop ? 'fuel it before you go'
      : p.blocks ? (job.kind === 'plane' ? 'stops you as is' : "won't start as is") : p.slow ? 'can only run slow'
        : job.kind === 'plane' ? `no kit: ${p.bruteVerb} (slower, louder)` : `no kit: ${p.bruteVerb} (+${p.bruteTime}s, louder)`;
    h += `<div class="lead"><div>${tool ? '•' : icon('cross')} ${p.label}<div class="meta">${how}</div></div>
      <button class="ghost" data-act="pro" data-arg="${k}" ${s.money < p.pro.cost ? 'disabled' : ''}>${p.pro.who} $${p.pro.cost} · ${p.pro.hours < 1 ? `${Math.round(p.pro.hours * 60)}m` : `${p.pro.hours}h`}</button></div>`;
  }
  if (plan.time && job.kind !== 'plane') h += `<div class="meta" style="margin-top:6px">Adds ${plan.time.toFixed(1)}s to the ${job.kind === 'boat' ? 'hot-wire' : 'hook'}${plan.noise > 1.01 ? `, ${Math.round((plan.noise - 1) * 100)}% more noise` : ''}.</div>`;
  if (job.kind === 'plane') h += `<div class="meta">Work through these at the plane (E on foot). Specialists take time and some of them talk.</div>`;
  else if (job.kind !== 'boat') h += `<div class="meta">A specialist takes time. The car may be gone when they finish.</div>`;
  return h + `</div>`;
}

function renderToolbox(s, job) {
  const slots = kitSlots(s), lo = s.loadout || [];
  let h = `<div class="card"><h3>Toolbox <span class="small dim">${lo.length}/${slots} slots</span></h3>
    <div class="meta">${G.atYard ? 'You\'re at the yard. Pick what rides in the truck.' : 'Swap kit at the yard. What you see is what you have.'}</div>`;
  for (const [id, k] of Object.entries(kitFor(s))) {
    const owned = s.kit?.[id], on = lo.includes(id);
    if (!owned) continue;
    h += `<div class="lead"><div>${on ? icon('toolbox') : '·'} ${k.name}<div class="meta">${on ? 'in the truck' : 'at the yard'}</div></div>
      ${G.atYard ? `<button class="${on ? '' : 'ghost'}" data-act="kitToggle" data-arg="${id}">${on ? 'Unload' : 'Load'}</button>` : ''}</div>`;
  }
  if (!job && !Object.keys(kitFor(s)).every((id) => s.kit?.[id])) h += `<div class="meta" style="margin-top:6px">Buy more kit in the Shop tab.</div>`;
  return h + `</div>`;
}

function renderPL(job, s) {
  const costs = job.costs || [], fuel = caseFuel(job, s), cut = payoutFor(job, s);
  const total = costTotal(job) + fuel;
  let h = `<div class="card"><h3>Case P&amp;L</h3><table class="pl"><tr><td>Your cut</td><td>${money(cut)}</td></tr>`;
  for (const c of costs) h += `<tr><td>${c.label}</td><td class="neg">−${money(c.amt)}</td></tr>`;
  if (fuel) h += `<tr><td>Truck fuel so far</td><td class="neg">−${money(fuel)}</td></tr>`;
  h += `<tr class="total"><td>If you deliver now</td><td class="${cut - total >= 0 ? 'pos' : 'neg'}">${cut - total < 0 ? '−' : ''}${money(Math.abs(cut - total))}</td></tr></table>`;
  if (!s.upgrades.ownTruck) h += `<div class="meta">Rick pays the gas on his truck.</div>`;
  return h + `</div>`;
}

function kindLabel(p) {
  return { home: 'residence', apartment: 'apartments', bar: 'bar', work: 'business', gym: 'gym', diner: 'diner',
    store: 'store', motel: 'motel', impound: 'impound' }[p.kind] || p.kind;
}

export function setPhoneTab(t) { phoneTab = t; }

// ---------- Business tab ----------
function renderBiz(s) {
  const c = ensureCompany(s);
  const absNow = (s.day - 1) * 24 + s.hours;
  let h = '';
  const own = !!s.upgrades.ownTruck;
  const fuelSoFar = own ? Math.round(c.today.odometer / 1000 * 1.6) : 0;
  const ins = (own ? TRUCK_TYPES.hook.insurance : 0) + c.trucks.reduce((a, t) => a + TRUCK_TYPES[t.type].insurance, 0);
  const wages = c.drivers.reduce((a, d) => a + d.wage, 0);
  h += `<div class="card"><h3>Today — Day ${s.day}</h3>
    <div>Income so far: <b>$${c.today.income}</b></div>
    <div class="meta">Tonight's bills: fuel ~$${fuelSoFar} (${(c.today.odometer / 1000).toFixed(1)} km) · insurance $${ins} · wages $${wages}</div>
    ${own ? '' : '<div class="meta">Driving Rick\'s truck: he covers gas and insurance.</div>'}</div>`;

  if (!own) {
    h += `<div class="card"><h3>Start your own company</h3><div class="meta">Buy your own wrecker in the Shop tab. Then you can add trucks, hire drivers and send them out on cases while you work yours.</div>
      <button data-act="tab" data-arg="shop">Go to Shop</button></div>`;
  }

  // Fleet
  h += `<div class="card"><h3>Fleet</h3>`;
  h += `<div class="lead"><div>Truck #1 — ${own ? 'your wrecker' : "Rick's truck"}<div class="meta">driven by you</div></div></div>`;
  for (const t of c.trucks) {
    const d = c.drivers.find((x) => x.task?.truckId === t.id);
    h += `<div class="lead"><div>${t.name} — ${TRUCK_TYPES[t.type].name}<div class="meta">${d ? `out with ${d.name}` : 'parked at the yard'} · insurance $${TRUCK_TYPES[t.type].insurance}/day</div></div></div>`;
  }
  if (own) for (const [k, t] of Object.entries(TRUCK_TYPES)) {
    h += `<button class="ghost" data-act="buyTruck" data-arg="${k}" ${s.money < t.price ? 'disabled' : ''} style="margin:6px 6px 0 0">Buy ${t.name} $${t.price}</button>`;
  }
  h += `</div>`;

  // Drivers
  h += `<div class="card"><h3>Drivers</h3>`;
  if (!c.drivers.length) h += `<div class="meta">No one on payroll yet.</div>`;
  for (const d of c.drivers) {
    const status = d.task ? `on the ${d.task.job.vehicle.desc} — ${Math.max(0, d.task.finishAt - absNow).toFixed(1)} hrs left · ${Math.round(d.task.chance * 100)}% odds` : 'at the yard, waiting for work';
    h += `<div class="lead"><div>${d.name} <span class="pill">${pips(d.skill, 5)}</span><div class="meta">${d.trait} · $${d.wage}/day · ${d.done} recovered, ${d.failed} blown<br>${status}</div></div>
      ${d.task ? '' : `<button class="ghost" data-act="fire" data-arg="${d.id}">Let go</button>`}</div>`;
  }
  h += `</div>`;

  // Applicants
  h += `<div class="card"><h3>Applicants</h3><div class="meta">New faces every morning. Drivers need a free truck to work a case.</div>`;
  for (let i = 0; i < (c.candidates || []).length; i++) {
    const a = c.candidates[i];
    h += `<div class="lead"><div>${a.name} <span class="pill">${pips(a.skill, 5)}</span><div class="meta">${a.trait} · wants $${a.wage}/day</div></div>
      <button data-act="hire" data-arg="${i}" ${own ? '' : 'disabled'}>Hire</button></div>`;
  }
  h += `</div>`;

  // Clients
  h += `<div class="card"><h3>Client relationships</h3>`;
  for (const [id, cl] of Object.entries(CLIENTS)) {
    const t = trustOf(s, id);
    h += `<div class="lead"><div>${cl.name}<div class="meta">trust ${t}${t ? ` · pays +${Math.round((trustMultiplier(s, id) - 1) * 100)}%` : ''}${t >= 2 ? ' · sends RUSH jobs' : ''}</div></div></div>`;
  }
  h += `<div class="meta" style="margin-top:6px">Deliver and trust goes up (rush jobs count double). Blow it and it drops.</div></div>`;

  // Ledger
  h += `<div class="card"><h3>Books</h3>`;
  if (!c.ledger.length) h += `<div class="meta">The books close at midnight.</div>`;
  for (const e of c.ledger) {
    h += `<div class="note"><b>Day ${e.day}</b> · net <b style="color:${e.net >= 0 ? '#8fe39a' : '#ff9b8a'}">${e.net >= 0 ? '+' : '−'}$${Math.abs(e.net)}</b>
      <div class="meta">income $${e.income} · fuel $${e.fuel} · insurance $${e.insurance} · wages $${e.wages}</div>
      ${e.notes.length ? `<div class="meta">${e.notes.join('<br>')}</div>` : ''}</div>`;
  }
  h += `</div>`;
  return h;
}

// ---------- Case board ----------
const ROLE_COLORS = [[/lives|staying|residence|seen parked/i, '#4f7dff'], [/work|employer|card swipe/i, '#8a9bb0'],
  [/drink|after work|bar/i, '#e0442f'], [/boat|marina|slip/i, '#37b6d6'], [/moved out|last known/i, '#777']];
const roleColor = (role) => (ROLE_COLORS.find(([re]) => re.test(role)) || [0, '#c9a227'])[1];
const hhmm = (h) => fmtHour(h).replace(':00', '');

function renderBoard(job, s) {
  const P = (id) => findPlace(G.world, id, job.town);
  let h = '';
  h += `<div class="card"><h3>${job.debtor.name}</h3><div>${job.vehicle.desc} <span class="plate">${job.vehicle.plate}</span></div>
    ${job.confirmed ? '<div class="meta">Located.</div>' : '<div class="meta">Not located yet.</div>'}</div>`;

  // Pattern: when the vehicle should be where, from what people told you.
  const wins = job.windows || [];
  h += `<div class="card"><h3>The pattern</h3>`;
  if (!wins.length) h += `<div class="meta">${job.kind === 'boat' ? "Boats don't move much. Find which marina and which slip." : 'No schedule yet. Ask neighbors, coworkers and bartenders when the car is where.'}</div>`;
  else {
    const seg = (from, to, w) => `<div class="tl-seg" style="left:${from / 24 * 100}%;width:${(to - from) / 24 * 100}%;background:${roleColor(w.role)}" title="${P(w.place)?.label}: ${hhmm(w.from)}–${hhmm(w.to)}"></div>`;
    h += `<div class="timeline">`;
    for (const w of wins) {
      if (w.from <= w.to) h += seg(w.from, w.to, w);
      else { h += seg(w.from, 24, w); h += seg(0, w.to, w); }
    }
    for (const sg of job.sightings || []) if (sg.day >= s.day - 3) h += `<div class="tl-dot" style="left:${sg.hours / 24 * 100}%" title="${sg.text}"></div>`;
    h += `<div class="tl-now" style="left:${s.hours / 24 * 100}%"></div></div>`;
    h += `<div class="tl-ticks"><span>12a</span><span>6a</span><span>12p</span><span>6p</span><span>12a</span></div>`;
    for (const w of wins) h += `<div class="tl-key"><i style="background:${roleColor(w.role)}"></i>${hhmm(w.from)}–${hhmm(w.to)} · ${P(w.place)?.label}</div>`;
    h += `<div class="meta" style="margin-top:4px">Gaps are when the ${job.kind === 'boat' ? 'boat' : 'car'} is on the road, or when you don't know yet. The white line is now.</div>`;
  }
  h += `</div>`;

  // Places
  h += `<div class="card"><h3>Places</h3>`;
  for (const id of job.leads) {
    const p = P(id);
    if (!p) continue;
    const role = job.roles?.[id] || 'Lead';
    const w = wins.find((x) => x.place === id);
    h += `<div class="lead"><div><span class="role-dot" style="background:${roleColor(role)}"></span>${p.label}
      <div class="meta">${role}${w ? ` · ${hhmm(w.from)}–${hhmm(w.to)}` : ''}${job.visited?.[id] ? ' · visited' : ''}</div></div>
      <button data-act="gps" data-arg="${id}">${G.waypointId === id ? 'GPS ✓' : 'GPS'}</button></div>`;
  }
  h += `</div>`;

  // Sightings
  const sg = job.sightings || [];
  h += `<div class="card"><h3>Sightings</h3>`;
  if (!sg.length) h += `<div class="meta">Nothing yet. Run plates, stake out a lead, or let the LPR cameras work.</div>`;
  for (const x of [...sg].reverse().slice(0, 8)) h += `<div class="note"><b>Day ${x.day}, ${fmtHour(x.hours)}</b> · ${x.text}</div>`;
  h += `</div>`;

  // Raw log
  h += `<div class="card"><details><summary><b>Case log</b> <span class="small dim">(${job.notes.length})</span></summary>`;
  for (const n of [...job.notes].reverse()) h += `<div class="note">${n}</div>`;
  h += `</details></div>`;
  return h;
}

// ---------- Incoming call & office computer ----------
export function showRing(job) {
  const c = CLIENTS[job.client];
  $('ringWho').textContent = job.client === 'rick' ? 'Big Rick' : c.name;
  $('ringSub').textContent = job.client === 'rick' ? 'mobile' : `${c.contact}, ${c.role}`;
  $('ringAvatar').textContent = initials(job.client === 'rick' ? 'Big Rick' : c.contact);
  $('ringAvatar').style.background = CLIENT_COLORS[job.client] || '';
  $('ring').classList.remove('hidden');
}
export function hideRing() { $('ring').classList.add('hidden'); }

let callClock = null, callStart = 0;
export function openCall(call, choices) {
  const job = call.job, c = CLIENTS[job.client];
  const name = job.client === 'rick' ? 'Big Rick' : c.contact;
  $('callAvatar').textContent = initials(name);
  $('callAvatar').style.background = CLIENT_COLORS[job.client] || '#555';
  $('callName').textContent = name;
  $('callOrg').textContent = job.client === 'rick' ? (call.mode === 'inPerson' ? 'in person, at the lot' : 'Big Rick Towing & Recovery') : `${c.role}, ${c.name}`;
  if ($('call').classList.contains('hidden')) {
    callStart = performance.now(); call.shown = 0;
    clearInterval(callClock);
    callClock = setInterval(() => {
      const t = Math.floor((performance.now() - callStart) / 1000);
      $('callTimer').textContent = call.mode === 'inPerson' ? '' : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    }, 500);
    $('callTimer').textContent = '';
  }
  $('call').classList.remove('hidden');

  // Transcript: new lines type in one after another.
  let h = '', delay = 0;
  call.lines.forEach((l, i) => {
    const fresh = i >= (call.shown || 0);
    if (fresh) delay += i === 0 ? 0.2 : 0.75;
    h += `<div class="line ${l.who}${fresh ? ' fresh' : ''}" style="--d:${fresh ? delay : 0}s">${l.who === 'you' ? '<b>You:</b> ' : ''}${l.text}</div>`;
  });
  call.shown = call.lines.length;
  $('callLog').innerHTML = h;
  $('callLog').scrollTop = 1e6;
  setTimeout(() => { $('callLog').scrollTop = 1e6; }, (delay + 0.4) * 1000);
  $('callChoices').innerHTML = choices.map((o) => `<button data-call="${o.act}" class="${o.cls || ''}" ${o.disabled ? 'disabled' : ''}>${o.label}</button>`).join('');
  $('callChoices').style.setProperty('--d', `${delay + 0.3}s`);
  $('callChoices').classList.remove('fresh'); void $('callChoices').offsetWidth; $('callChoices').classList.add('fresh');

  $('callFile').innerHTML = renderFile(job, call);
  decorate($('callFile'));
  call.changed = false;
}
export function closeCall() {
  $('call').classList.add('hidden');
  clearInterval(callClock); callClock = null;
}

const hexCss = (n) => `#${(n ?? 0x888888).toString(16).padStart(6, '0')}`;
function vehicleSvg(job) {
  const col = hexCss(job.vehicle.color);
  if (job.kind === 'plane') {
    return `<svg viewBox="0 0 200 70" class="asset-svg"><path d="M20 38 L60 34 L150 34 L176 30 L184 30 L178 40 L150 44 L60 44 L28 42 Z" fill="${col}" stroke="#25221b" stroke-width="2"/>
      <path d="M78 34 L92 14 L118 14 L112 34 Z" fill="${col}" stroke="#25221b" stroke-width="2"/><path d="M168 30 L176 12 L184 12 L182 30" fill="${col}" stroke="#25221b" stroke-width="2"/>
      <line x1="16" y1="28" x2="16" y2="50" stroke="#25221b" stroke-width="2"/><circle cx="70" cy="54" r="5" fill="#5a574d" stroke="#25221b" stroke-width="2"/><circle cx="34" cy="52" r="4" fill="#5a574d" stroke="#25221b" stroke-width="2"/>
      <line x1="0" y1="60" x2="200" y2="60" stroke="#8a7f66" stroke-dasharray="6 5"/></svg>`;
  }
  if (job.kind === 'boat') {
    return `<svg viewBox="0 0 200 70" class="asset-svg"><path d="M10 38 L190 38 L170 60 L30 60 Z" fill="${col}" stroke="#25221b" stroke-width="2"/>
      <path d="M60 38 L80 18 L140 18 L150 38" fill="none" stroke="#25221b" stroke-width="2"/><line x1="0" y1="64" x2="200" y2="64" stroke="#8a7f66" stroke-dasharray="6 5"/></svg>`;
  }
  return `<svg viewBox="0 0 200 70" class="asset-svg"><path d="M14 48 L20 32 L58 28 L78 12 L136 12 L158 28 L186 34 L188 48 Z" fill="${col}" stroke="#25221b" stroke-width="2"/>
    <path d="M84 16 L80 28 L150 28 L134 16 Z" fill="#5a574d" stroke="#25221b" stroke-width="1"/>
    <circle cx="52" cy="50" r="11" fill="#5a574d" stroke="#25221b" stroke-width="2"/><circle cx="152" cy="50" r="11" fill="#5a574d" stroke="#25221b" stroke-width="2"/></svg>`;
}
function renderFile(job, call) {
  const s = G.state, c = CLIENTS[job.client], v = job.vehicle;
  const P = (id) => findPlace(G.world, id, job.town);
  const days = job.deadlineDays || 3;
  const flash = call.changed ? ' changed' : '';
  const cut = payoutFor(job, s);
  const split = job.client === 'rick' ? ` <span class="dim">(Rick keeps ${s.upgrades.ownTruck ? 25 : 60}%)</span>` : trustOf(s, job.client) > 0 ? ` <span class="dim">(incl. +${Math.round((trustMultiplier(s, job.client) - 1) * 100)}% trust)</span>` : '';
  const row = (k, val, cls = '') => `<tr class="${cls}"><td>${k}</td><td>${val}</td></tr>`;
  return `<div class="file-head"><span>CASE #${caseNo(job)}</span><span>${c.name.toUpperCase()}</span></div>
    ${vehicleSvg(job)}
    <table class="file">
      ${row('ASSET', v.desc)}
      ${row(job.kind === 'boat' ? 'HULL ID' : job.kind === 'plane' ? 'TAIL NO.' : 'PLATE', `<span class="plate">${v.plate}</span>`)}
      ${row('DEBTOR', job.debtor.name)}
      ${row('LAST ADDRESS', P(job.places.listedHome)?.label || '—')}
      ${row('DELINQUENT', `${job.behind || 4} payments`)}
      ${row('RECOVERY VALUE', money(job.value || 0))}
      ${row('FEE RATE', pctStr(job.pct || 0), 'big' + flash)}
      ${row('FEE', money(job.fee), flash.trim())}
      ${row('YOUR CUT', `<b>${money(cut)}</b>${split}`, 'big' + flash)}
      ${row('DEADLINE', `${days} day${days === 1 ? '' : 's'}${job.rush ? ' <span class="warn">RUSH</span>' : ''}`)}
      ${row('DIFFICULTY', `${pips(job.tier)} ${riskWords(job)}`)}
      ${row('TRUST', job.client === 'rick' ? '—' : String(trustOf(s, job.client)))}
    </table>
    <div class="file-note">${job.clue ? `Note: ${job.clue.note}` : ''}</div>`;
}
