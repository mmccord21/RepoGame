// Story beats (DESIGN.md §9): a title card when a case opens, and a "talking head" caption in the
// repo agent's voice after the moments that matter (found, hooked / wheels up, delivered, lost).
// Not a place, and it never changes how a case plays: it only watches G.state. What has already been
// shown is remembered on the job (job.story), so a reload or a town change doesn't repeat it.
import { G } from '../game.js';
import { CLIENTS } from '../jobs.js';
import { money } from '../calls.js';
import { TOWNS, knownTown } from '../towns.js';
import { caseNo } from '../ui.js';

const TITLE_SECONDS = 5;
const CAPTION_SECONDS = 6.5;

const LINES = {
  found: {
    car: ["That's the plate. Now the only question is who else is looking out the window.",
      'Found it. Same car the bank has in a photo, just with more miles and worse manners.',
      "Right plate. I didn't smile. All right, I smiled a little."],
    boat: ["There she sits, tied up like she's got nowhere to be. She does now.",
      'Right hull number. Boats don\'t run far. People on docks talk, though.'],
    plane: ["That's the tail number. There are a hundred ways this goes wrong and I'm looking at most of them."],
  },
  hooked: {
    car: ['Hook\'s on. This is where you drive like it\'s legal, because it is.',
      "Once those wheels leave the pavement it's the bank's car. Until then it's my problem.",
      "I've had people chase me over less. Not much less."],
    boat: ['That engine turned over and I have never loved a noise more.',
      "Lines are off. Nothing between me and payday now but water."],
    plane: ["Wheels up. Nobody's chaining that prop now.",
      'The second the ground let go, I quit thinking about the owner and started thinking about the runway.'],
  },
  quiet: ['Not one porch light. That\'s the job done right: boring.'],
  blown: ["Yeah, they saw me. Seeing me isn't the same as stopping me."],
  delivered: {
    car: ["Delivered. Somebody's having a bad morning, and for once it isn't me.",
      'They\'ll tell their friends I stole it. The lien says otherwise.'],
    boat: ['Tied off at the ramp. I smell like lake water and I would do it again.'],
    plane: ["Signed over. I'm going to sit in the truck a minute and not fly anything."],
  },
  lost: ["That one got away. Somebody else gets the file and I get to think about it.",
    'No recovery, no check. The truck still wants gas.',
    "I knew the minute it went sideways. Didn't stop me. Should have."],
  seen: ["I had eyes on it. Eyes don't pay."],
  wrecked: ["I walked away from it. The airplane didn't. The lender is going to want to talk about that."],
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const kindOf = (job) => (job.kind === 'boat' || job.kind === 'plane' ? job.kind : 'car');

let state = null, current = null, done = 0, failed = 0;   // what was true last frame
let title = null, titleT = 0;                             // the title card on screen
let queued = null, caption = null, captionT = 0;          // the latest line waiting, and the one on screen

function watch() {
  const s = G.state, job = s.job;
  if (s !== state) {   // first frame, or a new career: start from here
    state = s; current = null; done = s.jobsDone; failed = s.jobsFailed;
    clear();
  }
  if (current && job !== current) {   // that file closed: how did it go?
    if (s.jobsDone > done) queued = pick(LINES.delivered[kindOf(current)]);
    else if (s.jobsFailed > failed) queued = pick(lostLines(current));
  }
  done = s.jobsDone; failed = s.jobsFailed;
  if (job !== current) { current = job; if (job) open(job); }
  if (!job) return;

  const beats = job.story, kind = kindOf(job);
  if (job.confirmed && !beats.found) {
    beats.found = true;
    if (!job.hooked) queued = pick(LINES.found[kind]);
  }
  // Cars and boats are yours when they're hooked; an airplane when it leaves the ground.
  const away = kind === 'plane' ? G.mode === 'plane' && G.planeRepo?.holds(job) && G.ride?.camY > 8 : job.hooked;
  if (away && !beats.hooked) {
    beats.hooked = true;
    const night = s.hours >= 23 || s.hours < 5;
    queued = pick(G.hook.blown ? LINES.blown : night && kind === 'car' && G.hook.alert < 30 ? LINES.quiet : LINES.hooked[kind]);
  }
}

function lostLines(job) {
  if (job.notes?.some((n) => n.startsWith('Wrecked '))) return LINES.wrecked;
  return job.confirmed ? [...LINES.seen, ...LINES.lost] : LINES.lost;
}

// A file is on the desk. A brand-new one gets the title card; one already under way (an old save) doesn't.
function open(job) {
  if (job.story) return;
  const fresh = !job.confirmed && !job.hooked && !Object.keys(job.visited || {}).length;
  job.story = { found: !!job.confirmed, hooked: !!job.hooked };
  if (fresh) showTitle(job);
}

function showTitle(job) {
  title?.remove();
  caption?.remove(); caption = null; queued = null;
  const town = knownTown(job), days = job.deadline ? job.deadline - G.state.day : 0;
  const meta = [
    job.client === 'rick' ? 'Big Rick' : CLIENTS[job.client].name,
    `Debtor: ${job.debtor.name}`,
    town && TOWNS[town].name,
    days > 0 && `${days} day${days === 1 ? '' : 's'} to recover`,
    job.rush && 'RUSH',
  ].filter(Boolean).join('  ·  ');
  title = document.createElement('div');
  title.id = 'titlecard';
  title.innerHTML = `<div class="tc-kicker">New case</div>
    <div class="tc-number">Case #${caseNo(job)}</div>
    <div class="tc-rule"></div>
    <div class="tc-subject">${job.vehicle.desc}${job.value ? `<b>${money(job.value)}</b>` : ''}</div>
    <div class="tc-meta">${meta}</div>`;
  document.getElementById('hud').appendChild(title);
  titleT = TITLE_SECONDS;
}

function showCaption(text) {
  caption?.remove();
  caption = document.createElement('div');
  caption.id = 'caption';
  caption.innerHTML = '<div class="cap-strap"><i></i>You · repo agent</div><div class="cap-quote"></div>';
  caption.lastElementChild.textContent = `“${text}”`;
  document.getElementById('dock').prepend(caption);
  captionT = CAPTION_SECONDS;
}

function clear() {
  title?.remove(); caption?.remove();
  title = caption = queued = null;
}

// Timers only run while the game does (update isn't called when something has it paused), and a
// caption waits its turn behind the title card and anyone who's talking.
function animate(dt) {
  if (title) {
    titleT -= dt;
    title.classList.toggle('out', titleT < 0.6);
    if (titleT <= 0) { title.remove(); title = null; }
  }
  if (queued && !title && !G.dialogOpen) { showCaption(queued); queued = null; }
  if (!caption) return;
  caption.classList.toggle('hidden', G.dialogOpen);
  if (!G.dialogOpen && (captionT -= dt) <= 0) { caption.remove(); caption = null; }
}

export const story = {
  id: 'story',
  name: 'Story beats',
  update(dt) { watch(); animate(dt); },
};
