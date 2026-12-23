// Flight tracker terminal: map + 30-day flight table + "commit prediction" form.
// DOM only; all logic lives in tracker.js. Shows history, never the answer.
//   const panel = openTracker(plane, { onCommit(pred) {...}, onClose() {...} });   panel.close();
// pred = { field, day, from, to } (from/to = hour of day). Pass it to scorePrediction() later.

import './tracker.css';
import { AIRFIELDS, MAP, fieldById, history, dayLabel, fmtClock, fmtDuration, hourOf, dayOf, dowName } from './tracker.js';

const KIND_LABEL = { regional: 'Regional', city: 'City', fuel: 'Cheap fuel', resort: 'Resort', ranch: 'Private strip' };

export function openTracker(plane, { onCommit = null, onClose = null, parent = document.body, maxWindow = 8, horizon = plane.horizonDays } = {}) {
  const rows = history(plane);
  const legs = rows.filter((r) => r.kind === 'leg').map((r) => r.leg);
  let hoverLeg = null, filterField = null;

  const el = document.createElement('div');
  el.className = 'trk-overlay';
  el.innerHTML = `
    <div class="trk-monitor" role="dialog" aria-label="Flight tracker">
      <header class="trk-head">
        <span class="trk-brand">SKYTRAIL // flight history</span>
        <span class="trk-tail">${plane.tail}</span>
        <span class="trk-dim">last 30 days · times local · ${legs.length} flights shown</span>
        <button class="trk-x ghost" data-trk="close" title="Close (Esc)" aria-label="Close"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </header>
      <div class="trk-body">
        <div class="trk-mapwrap"><canvas class="trk-map"></canvas>
          <div class="trk-maphint">Click a field to filter the table · hover a row to trace the leg</div></div>
        <div class="trk-side">
          <div class="trk-filter"></div>
          <div class="trk-tablewrap"><table class="trk-table">
            <thead><tr><th>Date</th><th>From</th><th>Dep</th><th>To</th><th>Arr</th><th>Time</th></tr></thead>
            <tbody></tbody></table></div>
          <div class="trk-foot">Data from a public ground-receiver network. Owners can ask for flights to be hidden.</div>
        </div>
      </div>
      <form class="trk-form">
        <span class="trk-formtitle">Commit prediction</span>
        <label>Field <select name="field"></select></label>
        <label>Day <select name="day"></select></label>
        <label>From <select name="from"></select></label>
        <label>To <select name="to"></select></label>
        <span class="trk-msg"></span>
        <button type="submit">Commit</button>
      </form>
    </div>`;
  parent.appendChild(el);

  const q = (s) => el.querySelector(s);
  const canvas = q('.trk-map'), tbody = q('tbody'), form = q('.trk-form'), msg = q('.trk-msg');

  // ---------- table ----------
  function renderTable() {
    const html = [];
    let lastWeek = null;
    for (const r of rows) {
      if (filterField && !(r.kind === 'leg' ? [r.leg.from, r.leg.to] : [r.lastField, r.nextField]).includes(filterField)) continue;
      const t = r.kind === 'leg' ? r.leg.dep : r.to;
      const week = Math.floor((dayOf(t) + plane.todayDow + 70) / 7);     // weeks start on Sunday
      if (lastWeek !== null && week !== lastWeek) html.push('<tr class="trk-week"><td colspan="6"></td></tr>');
      lastWeek = week;
      if (r.kind === 'gap') {
        const next = r.nextField ? `next seen at <b>${r.nextField}</b>` : 'not seen since';
        html.push(`<tr class="trk-gap"><td colspan="6">· · · no data · · · last seen at <b>${r.lastField}</b> ${stamp(r.from)}, ${next}${r.nextField ? ' ' + stamp(r.to) : ''}</td></tr>`);
        continue;
      }
      const l = r.leg;
      const fa = fieldById(l.from), fb = fieldById(l.to);
      html.push(`<tr class="trk-leg" data-leg="${l.id}">
        <td><span class="trk-dow">${dowName(plane, dayOf(l.dep))}</span> ${dayLabel(plane, dayOf(l.dep)).slice(4)}</td>
        <td title="${fa.name}">${l.from}${fa.abroad ? '<sup>INT</sup>' : ''}</td><td>${fmtClock(hourOf(l.dep))}</td>
        <td title="${fb.name}">${l.to}${fb.abroad ? '<sup>INT</sup>' : ''}</td><td>${fmtClock(hourOf(l.arr))}${dayOf(l.arr) !== dayOf(l.dep) ? '<sup>+1</sup>' : ''}</td>
        <td class="trk-dim">${fmtDuration(l.arr - l.dep)}</td></tr>`);
    }
    tbody.innerHTML = html.join('') || '<tr class="trk-gap"><td colspan="6">No flights touching this field.</td></tr>';
    const f = filterField && fieldById(filterField);
    q('.trk-filter').innerHTML = f
      ? `<b>${f.id}</b> ${f.name} · ${KIND_LABEL[f.kind]}${f.abroad ? ' · ' + MAP.abroadName : ''} · fuel ${f.fuel ? '$' + f.fuel.toFixed(2) : 'none'} <button class="ghost trk-mini" data-trk="clear">show all</button>`
      : 'All flights, newest first';
  }
  const stamp = (t) => `${dayLabel(plane, dayOf(t))} ${fmtClock(hourOf(t))}`;

  // ---------- map ----------
  const visits = {};
  for (const l of legs) { visits[l.from] = (visits[l.from] || 0) + 1; visits[l.to] = (visits[l.to] || 0) + 1; }

  function drawMap() {
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (!cw || !ch) return;
    canvas.width = cw * dpr; canvas.height = ch * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const s = Math.min(cw / MAP.w, ch / MAP.h), ox = (cw - MAP.w * s) / 2, oy = (ch - MAP.h * s) / 2;
    const P = (f) => [ox + f.x * s, oy + f.y * s];

    ctx.fillStyle = '#0b120e'; ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = '#102017'; ctx.fillRect(ox, oy, MAP.w * s, MAP.borderY * s);
    ctx.fillStyle = '#17140c'; ctx.fillRect(ox, oy + MAP.borderY * s, MAP.w * s, (MAP.h - MAP.borderY) * s);
    ctx.strokeStyle = 'rgba(55,214,122,0.07)'; ctx.lineWidth = 1;
    for (let x = 0; x <= MAP.w; x += 100) { ctx.beginPath(); ctx.moveTo(ox + x * s, oy); ctx.lineTo(ox + x * s, oy + MAP.h * s); ctx.stroke(); }
    for (let y = 0; y <= MAP.h; y += 100) { ctx.beginPath(); ctx.moveTo(ox, oy + y * s); ctx.lineTo(ox + MAP.w * s, oy + y * s); ctx.stroke(); }
    ctx.setLineDash([8, 6]); ctx.strokeStyle = '#c9a34a'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(ox, oy + MAP.borderY * s); ctx.lineTo(ox + MAP.w * s, oy + MAP.borderY * s); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '11px Consolas, monospace'; ctx.fillStyle = '#c9a34a';
    ctx.fillText('BORDER', ox + 8, oy + MAP.borderY * s - 6);
    ctx.fillText(MAP.abroadName.toUpperCase(), ox + 8, oy + MAP.borderY * s + 16);

    // legs, oldest first so recent ones sit on top
    const sorted = legs.slice().sort((a, b) => a.dep - b.dep);
    const oldest = -plane.historyDays * 24;
    for (const l of sorted) {
      const hl = hoverLeg === l.id;
      const faded = (filterField && l.from !== filterField && l.to !== filterField) || (hoverLeg !== null && !hl);
      const age = Math.min(1, Math.max(0, (l.dep - oldest) / (plane.nowHour - oldest)));
      ctx.globalAlpha = faded ? 0.08 : hl ? 1 : 0.25 + 0.55 * age;
      ctx.strokeStyle = hl ? '#f2b134' : '#37d67a'; ctx.lineWidth = hl ? 3 : 1.6;
      drawArc(ctx, P(fieldById(l.from)), P(fieldById(l.to)), hl);
    }
    ctx.globalAlpha = 1;

    for (const f of AIRFIELDS) {
      const [x, y] = P(f);
      const n = visits[f.id] || 0, sel = filterField === f.id;
      ctx.fillStyle = n ? (f.abroad ? '#e0a33a' : '#8fe39a') : '#3c4a40';
      const r = n ? 4 + Math.min(4, n * 0.4) : 3;
      ctx.beginPath(); ctx.rect(x - r, y - r, r * 2, r * 2); ctx.fill();
      if (sel) { ctx.strokeStyle = '#f2b134'; ctx.lineWidth = 2; ctx.strokeRect(x - r - 3, y - r - 3, r * 2 + 6, r * 2 + 6); }
      ctx.fillStyle = n ? '#d8f5df' : '#5b6b60';
      ctx.font = `${n ? 'bold ' : ''}11px Consolas, monospace`;
      ctx.fillText(f.id, x + r + 4, y + 4);
    }
    canvas._hit = (mx, my) => {
      let best = null, bd = 14;
      for (const f of AIRFIELDS) { const [x, y] = P(f); const d = Math.hypot(mx - x, my - y); if (d < bd) { bd = d; best = f.id; } }
      return best;
    };
  }

  function drawArc(ctx, [x1, y1], [x2, y2], head) {
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1;
    const cx = mx - dy * 0.12, cy = my + dx * 0.12;                          // bow to one side so A->B and B->A separate
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(cx, cy, x2, y2); ctx.stroke();
    // arrowhead at 75% along the curve
    const t = head ? 0.92 : 0.7, u = 1 - t;
    const px = u * u * x1 + 2 * u * t * cx + t * t * x2, py = u * u * y1 + 2 * u * t * cy + t * t * y2;
    const tx = 2 * u * (cx - x1) + 2 * t * (x2 - cx), ty = 2 * u * (cy - y1) + 2 * t * (y2 - cy);
    const a = Math.atan2(ty, tx), k = head ? 9 : 6;
    ctx.beginPath(); ctx.moveTo(px, py);
    ctx.lineTo(px - k * Math.cos(a - 0.45), py - k * Math.sin(a - 0.45));
    ctx.moveTo(px, py);
    ctx.lineTo(px - k * Math.cos(a + 0.45), py - k * Math.sin(a + 0.45));
    ctx.stroke();
  }

  // ---------- prediction form ----------
  const fieldSel = form.elements.field, daySel = form.elements.day, fromSel = form.elements.from, toSel = form.elements.to;
  const groups = [['Home country', AIRFIELDS.filter((f) => !f.abroad)], [`${MAP.abroadName} (abroad)`, AIRFIELDS.filter((f) => f.abroad)]];
  fieldSel.innerHTML = '<option value="">choose…</option>' + groups.map(([g, fs]) =>
    `<optgroup label="${g}">${fs.map((f) => `<option value="${f.id}">${f.id} · ${f.name}</option>`).join('')}</optgroup>`).join('');
  daySel.innerHTML = Array.from({ length: horizon }, (_, d) => `<option value="${d}">${dayLabel(plane, d)}${d === 0 ? ' (today)' : ''}</option>`).join('');
  const hours = (lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => `<option value="${lo + i}">${fmtClock(lo + i)}</option>`).join('');
  function syncHours() {
    const day = Number(daySel.value);
    const minFrom = day === 0 ? Math.ceil(plane.nowHour + 1) : 0;
    const f = Math.max(minFrom, Number(fromSel.value) || 0);
    fromSel.innerHTML = hours(minFrom, 23); fromSel.value = String(Math.min(23, f));
    const t = Number(toSel.value) || f + 4;
    toSel.innerHTML = hours(Number(fromSel.value) + 1, 24);
    toSel.value = String(Math.min(24, Math.max(Number(fromSel.value) + 1, t)));
    validate();
  }
  function validate() {
    const win = Number(toSel.value) - Number(fromSel.value);
    const f = fieldById(fieldSel.value);
    let text = `Window ${win}h. A wider window is a longer stakeout.`, bad = false;
    if (!f) { text = 'Pick a field.'; bad = true; } else if (win > maxWindow) { text = `Max ${maxWindow}h window. Narrow it down.`; bad = true; } else if (f.abroad) text = `${f.id} is abroad: you have no authority there.`;
    msg.textContent = text; msg.classList.toggle('bad', bad);
    form.querySelector('button[type=submit]').disabled = bad;
  }
  fromSel.innerHTML = hours(0, 23); fromSel.value = '12'; toSel.value = '16';
  syncHours();
  daySel.addEventListener('change', syncHours);
  fromSel.addEventListener('change', syncHours);
  toSel.addEventListener('change', validate);
  fieldSel.addEventListener('change', validate);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const pred = { field: fieldSel.value, day: Number(daySel.value), from: Number(fromSel.value), to: Number(toSel.value) };
    if (onCommit) onCommit(pred);
    close();
  });

  // ---------- events ----------
  tbody.addEventListener('mouseover', (e) => {
    const tr = e.target.closest('tr[data-leg]'); const id = tr ? Number(tr.dataset.leg) : null;
    if (id !== hoverLeg) { hoverLeg = id; drawMap(); }
  });
  tbody.addEventListener('mouseleave', () => { hoverLeg = null; drawMap(); });
  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect();
    const id = canvas._hit?.(e.clientX - r.left, e.clientY - r.top);
    filterField = id && id !== filterField ? id : null;
    if (filterField) { fieldSel.value = filterField; validate(); }
    renderTable(); drawMap();
  });
  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    const id = canvas._hit?.(e.clientX - r.left, e.clientY - r.top);
    canvas.style.cursor = id ? 'pointer' : 'default';
    canvas.title = id ? `${id} · ${fieldById(id).name}` : '';
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-trk]'); if (!b) return;
    if (b.dataset.trk === 'close') close();
    if (b.dataset.trk === 'clear') { filterField = null; renderTable(); drawMap(); }
  });
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  window.addEventListener('keydown', onKey);
  const ro = new ResizeObserver(drawMap); ro.observe(canvas);

  let closed = false;
  function close() {
    if (closed) return; closed = true;
    window.removeEventListener('keydown', onKey); ro.disconnect(); el.remove();
    if (onClose) onClose();
  }

  renderTable(); drawMap();
  return { el, close };
}
