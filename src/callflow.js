// Incoming calls: the bank rings with a file. Ringing, answering, negotiating, voicemail.
// The talk itself (lines, offers, counter-offers) lives in calls.js.
import { jobWorld } from './towns.js';
import { payoutFor } from './jobs.js';
import * as Calls from './calls.js';
import { saveState } from './state.js';
import * as UI from './ui.js';
import * as Biz from './company.js';
import { G, rng, absHours, chasing, piloting } from './game.js';
import { startJob } from './casework.js';
import { hasSound, settings as soundSettings } from './sound/engine.js';

export function toggleMap() {
  G.mapOpen = !G.mapOpen;
  document.getElementById('bigmap').classList.toggle('hidden', !G.mapOpen);
  if (G.mapOpen) UI.drawBigMap();
}

G.call = null; G.callOpen = false;
function callDelay() { return G.state.job ? 3 + rng() * 3 : 0.3 + rng() * 0.6; }
function driverFree() { const s = G.state; return !!(s.upgrades.ownTruck && Biz.idleDrivers(s).length && Biz.idleTrucks(s).length); }
function canRing() {
  return !G.dialogOpen && !G.cardOpen && !G.hook.active && !G.hook.blown && !chasing() && !piloting() && !G.state.job?.hooked;
}
export function updateCalls(dt) {
  const s = G.state;
  if (G.call) {
    if (G.call.stage === 'ring' && (G.call.ringT += dt) > 15) missCall();
    return;
  }
  const now = absHours();
  if (s.nextCallAt == null || s.nextCallAt > now + 12) s.nextCallAt = now + callDelay();
  if (now < s.nextCallAt || !canRing()) return;
  // Busy on a case? Lenders only call if you have a free driver to hand it to.
  if (s.job && !driverFree()) { s.nextCallAt = now + callDelay(); return; }
  G.call = { job: Calls.makeCallJob(G.world, rng, s, { kind: G.forceCallKind || null }), stage: 'ring', ringT: 0 };   // G.debug.planeCall()
  G.forceCallKind = null;
  UI.showRing(G.call.job);
  ringtone(true);
}
export function answerCall() {
  if (G.call?.stage !== 'ring') return;
  ringtone(false);
  UI.hideRing();
  openCall(G.call.job, 'ring');
}
export function declineCall() {
  if (!G.call) return;
  ringtone(false); UI.hideRing();
  UI.toast(`Declined a call from ${Calls.callerName(G.call.job)}.`);
  endCall();
}
function missCall() {
  const s = G.state, job = G.call.job;
  ringtone(false); UI.hideRing();
  s.offers ||= [];
  if (!s.offers.includes(job)) s.offers.push(job);
  if (s.offers.length > 4) s.offers.shift();
  UI.toast(`📞 Missed call: ${Calls.callerName(job)}. Voicemail on your Jobs tab.`);
  endCall();
}
export function openCall(job, mode) {
  ringtone(false); UI.hideRing();
  // Files saved before calls existed have no value/percentage/clue yet: fill them in.
  Calls.ensureTerms(job, rng);
  job.behind ||= 3 + Math.floor(rng() * 5);
  job.clue ||= Calls.makeClue(job, jobWorld(job, G.world), rng);
  if (G.phoneOpen) UI.closePhone();
  if (G.mapOpen) toggleMap();
  G.call = { job, mode, stage: 'talk', lines: Calls.openingLines(job, G.state, mode), countered: false };
  G.callOpen = true;
  UI.openCall(G.call, callChoices());
}
function callChoices() {
  const s = G.state, c = G.call, job = c.job, out = [];
  if (c.stage === 'over') return [{ act: 'hangup', label: 'Hang up' }];
  const busy = !!s.job;
  out.push({ act: 'take', label: busy ? `Busy: finish your case first` : `Take it: ${Calls.money(payoutFor(job, s))} to you`, disabled: busy });
  if (!c.countered) {
    if (job.client === 'rick') out.push({ act: 'rickCut', label: 'Ask for a bigger cut', cls: 'ghost' });
    else {
      out.push({ act: 'pct1', label: `Push for ${Calls.pctStr(job.pct + 1)}`, cls: 'ghost' });
      out.push({ act: 'pct2', label: `Push hard: ${Calls.pctStr(job.pct + 2)}`, cls: 'ghost' });
      out.push({ act: 'day', label: 'Ask for an extra day', cls: 'ghost' });
      if (job.kind === 'plane') out.push({ act: 'expenses', label: 'Keep the rate, ask them to cover travel', cls: 'ghost' });
    }
  }
  const d = Biz.idleDrivers(s)[0], t = Biz.idleTrucks(s)[0];
  if (s.upgrades.ownTruck && d && t && job.kind !== 'boat' && job.kind !== 'plane') out.push({ act: 'dispatch', label: `Hand it to ${d.name.split(' ')[0]} (${Math.round(Biz.successChance(d, t, job) * 100)}% odds, keeps 35%)`, cls: 'ghost' });
  out.push({ act: 'later', label: 'Let me call you back', cls: 'ghost' });
  out.push({ act: 'pass', label: 'Pass on it', cls: 'ghost' });
  return out;
}
export function callAction(act) {
  const s = G.state, c = G.call;
  if (!c) return;
  const job = c.job;
  if (act === 'take') {
    if (s.job) return;
    c.lines.push({ who: 'you', text: `I'm on it.` });
    closeCallScreen();
    startJob(job);
    UI.toast(`Case opened: ${job.vehicle.desc}. Tab for the case board.`);
    endCall();
    return;
  }
  if (['pct1', 'pct2', 'day', 'rickCut', 'expenses'].includes(act)) {
    const r = Calls.negotiate(job, s, act, rng);
    c.lines.push({ who: 'you', text: r.you }, { who: 'them', text: r.them });
    c.countered = true;
    c.changed = r.result === 'yes' || r.result === 'middle';
    if (r.result === 'walk') { c.stage = 'over'; c.lines.push({ who: 'sys', text: 'Click. They hung up.' }); s.offers = (s.offers || []).filter((o) => o !== job); if (job.client !== 'rick') Biz.changeTrust(s, job.client, -1); }
    UI.openCall(c, callChoices());
    return;
  }
  if (act === 'dispatch') {
    const d = Biz.dispatch(s, job, absHours(), rng);
    if (d) UI.toast(`${d.name} is on the ${job.vehicle.desc} (${Math.round(d.task.chance * 100)}% odds).`);
    s.offers = (s.offers || []).filter((o) => o !== job);
  } else if (act === 'later') {
    s.offers ||= [];
    if (!s.offers.includes(job)) s.offers.push(job);
    if (s.offers.length > 4) s.offers.shift();
    UI.toast('File saved on your Jobs tab. Call back before midnight.');
  } else if (act === 'pass') {
    s.offers = (s.offers || []).filter((o) => o !== job);
  }
  closeCallScreen();
  endCall();
}
function closeCallScreen() { G.callOpen = false; UI.closeCall(); }
function endCall() {
  G.call = null;
  if (G.callOpen) closeCallScreen();
  G.state.nextCallAt = absHours() + callDelay();
  saveState(G.state);
}
// The phone ring. sites/sound.js loops the recorded one (phoneRing in sound/manifest.js); until that
// file exists this two-tone WebAudio ring stands in, following the same volume and mute.
let actx = null, ringTimer = null;
function ringBurst() {
  if (soundSettings.muted || hasSound('phoneRing')) return;
  const loud = 0.05 * (soundSettings.volume / 0.8) ** 1.5;
  try {
    actx ||= new AudioContext();
    const t0 = actx.currentTime;
    for (const start of [0, 0.5]) {
      const g = actx.createGain();
      g.gain.setValueAtTime(0, t0 + start);
      g.gain.linearRampToValueAtTime(loud, t0 + start + 0.02);
      g.gain.setValueAtTime(loud, t0 + start + 0.36);
      g.gain.linearRampToValueAtTime(0, t0 + start + 0.4);
      g.connect(actx.destination);
      for (const f of [440, 480]) {
        const o = actx.createOscillator();
        o.frequency.value = f; o.connect(g);
        o.start(t0 + start); o.stop(t0 + start + 0.42);
      }
    }
  } catch (e) { /* audio unavailable */ }
}
function ringtone(on) {
  clearInterval(ringTimer); ringTimer = null;
  if (on) { ringBurst(); ringTimer = setInterval(ringBurst, 2400); }
}
export const debugRing = () => { G.state.nextCallAt = absHours(); };
