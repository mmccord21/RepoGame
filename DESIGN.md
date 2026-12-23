# Hook & Haul — Design Plan: "The Show as a Game"

Inspiration: the airplane-repo reality TV genre, which the designer watched as a kid. The game borrows the *structure and feeling* of those episodes. It uses no show names, people, logos or footage. All characters, lenders, airports and branding are original.

---

## 1. What made those episodes work

Every episode ran on the same beat sheet. The adrenaline came from **uncertainty stacked on uncertainty**: *where is it → can I get to it → will it even run → can I get out → will I make it there*.

| Beat | What happened on TV | The feeling |
|---|---|---|
| **The call** | A bank calls. "We have a King Air, worth $1.2M to us. 10% if you bring it back. We think it's coming up from Mexico." | Stakes + a number + a vague clue |
| **The hunt** | Tail number → registry → flight-tracking history → patterns ("it's in Cabo every other weekend, comes back to Texas to refuel") | Detective work, a prediction you have to commit to |
| **The approach** | Fly or drive in commercially, scope the airport, chat up FBO staff, pose as a buyer or mechanic | Social stealth, blending in |
| **Getting in** | Gates, hangar doors, locks, a nosy line guy, the owner's buddy who works there | Stealth |
| **Make it fly** | Flat tires, dead battery, no keys, low fuel, missing logbooks, expired inspection, gust locks still on | "Will this thing even work?" |
| **The getaway** | Tow it out, start it, taxi, radio the tower (or don't), take off before the owner's truck pulls up | Peak adrenaline |
| **The flight** | Weather, low fuel, a warning light, landing at the bank's chosen field | Tension → relief |
| **The surprise** | Drugs on board, a pet, the owner's stuff, a mechanic's lien, paperwork missing | Twist, moral choice, a business decision |
| **The payday** | Bank pays the percentage, minus everything it cost you | Reward, and the career ticks up |

**Design rule:** every job in the game, from a hatchback to a jet, follows this same pipeline. Bigger assets add more stages and more ways for each stage to go wrong.

```
CONTRACT → TRACE → LOCATE → APPROACH → INFILTRATE → PREP → EXTRACT → DELIVER → SETTLE
```

What's in the game today, mapped to this pipeline:
- CONTRACT: job board (Jobs tab), plus **the call** with offer and one-shot counter (Phase A).
- TRACE / LOCATE: knock-and-ask leads, debtor schedules, LPR, skip-trace upgrade. **Solid, and the base to build on.**
- INFILTRATE / EXTRACT: noise meter, witnesses, owner on foot, cops, boat hot-wire, lake patrol.
- PREP: hidden condition sheet per asset (flat tires, steering club, locked in park, dock chain, dead battery, low fuel), revealed on inspection. Fix it with kit from the toolbox, call a specialist, or brute-force it (slower, louder) (Phase B).
- DELIVER / SETTLE: payout × trust, daily books, and a per-case P&L (specialists, tips, fuel for the asset, truck fuel, complaints) (Phase B). *No travel costs or liens yet: those arrive with planes.*

---

## 2. The "Hitman, but the target is a plane" layer

Hitman's formula fits this genre almost exactly:

| Hitman | Hook & Haul |
|---|---|
| A target person with a routine | A target **asset** with a routine (flight patterns, marina schedule, debtor's commute) |
| Hand-built sandbox levels | Hand-built **sites**: town, lake marina, rural airstrip, regional airport, coastal yacht club, executive jet center |
| Disguises | **Pretexts**: buyer, aircraft mechanic, fuel truck driver, dock hand, delivery driver, insurance appraiser |
| "Opportunities" (scripted story chains) | **Openings**: owner's annual inspection is Tuesday, so the hangar is open; the mechanic owes money; the line guy takes cash for info |
| Suspicion / trespassing | **Heat** per site: who has noticed you, which doors you've been seen near |
| Exits | **Extraction routes**: fly out, tow it, truck it, sail it, ferry pilot |
| Replay for mastery | Sites are reused with **procedurally varied cases**: a new asset, debtor, hangar and twist each time |

**Key structural decision:** build a small number of rich sites by hand, then randomize the case inside them. That's how a solo developer gets Hitman-like depth without hand-making hundreds of levels. The town and lake already work this way.

---

## 3. The Call (cheap to build, sets the tone)

Replace "pick from the job board" (for direct lender contracts) with an **incoming call**:

1. The phone rings. It's a ringtone and a caller ID ("Gulf Coast Aviation Credit"). You can let it ring out; the bank remembers.
2. **Your office computer** opens on the case: asset photo, value, debtor, one or two vague clues ("we think it's been flying out of Mexico"), and the deadline.
3. **The offer:** "It's worth $840,000 to us. We'll pay 8%."
4. **Negotiate:** a one-shot counter. Ask for 10% and your trust with this lender decides whether they agree, meet you in the middle, or give the file to a rival. Ask for expenses up front instead of a higher percentage, which is safer if the plane might be in Mexico.
5. Accept, and the case file opens.

Fee bands (realistic shape):
- Cars: flat fee ($300–$1,200)
- Boats: 5–12% of recovery value
- Planes: 4–10% (lower % for jets, but on millions)
- Rush, cross-border or "owner is dangerous" files pay a premium

---

## 4. Recon and detective work (the core fantasy)

The user cares most about this part. Each tier of asset unlocks **new investigation tools**, so recon gets deeper instead of just longer.

### Tools by tier
| Tool | Unlocks | What it does |
|---|---|---|
| Knock & ask *(have)* | Start | Neighbors, coworkers, bartenders give leads and schedule hints |
| Skip-trace DB *(have)* | Early | Current address |
| LPR cameras *(have)* | Early | Passive plate hits while driving |
| **Social media sleuthing** | Cars/boats | Debtor posts "lake day!" with a photo; you work out which marina from the background |
| **Registry lookup** | Boats/planes | Hull ID or tail number → registered owner, LLC shells, base address |
| **Flight tracker terminal** | Planes | Past 30 days of flights for a tail number: map plus table of departure, arrival and time |
| **FBO fuel records / phone pretext** | Planes | Call an FBO as "the owner's assistant" to see if they're expecting it. Success depends on your pretext skill and how suspicious the FBO already is |
| **Hangar lease records** | Planes | Which hangar row at a field |
| **Marine traffic (AIS)** | Yachts | Like the flight tracker, but for boats over a certain size |

### The pattern-deduction puzzle (the "where could it even be?" rush)
The flight tracker doesn't tell you where the plane is. It shows **history**, and you have to read it:
- "Leaves Houston every other Thursday, lands in Cabo, back Sunday night."
- Some legs are missing, so the owner blocked tracking. Those gaps are clues too.
- Fuel stops reveal a cheap-fuel field it always uses on the way back.

You then **commit a prediction**: pin a field, a day and a time window. You travel there, which costs money and time. If you're wrong, you've lost a day and the deadline is closer. The game never shows a "correct answer" marker. Confidence comes from your own reasoning.

Hidden truth for a plane job (the same idea as today's `job.schedule`):
```js
plane.routine = [
  { days: 'Thu/2w', from: 'KHOU-ish', to: 'MX resort', ... },
  { days: 'Sun',    from: 'MX resort', to: 'fuel stop', ... },
  { days: 'Sun',    from: 'fuel stop', to: 'home base', hangar: 'C-14' },
]
plane.tracking = 'partial'   // some legs blocked
```

### How the hunt works now (single-engine)
- The plane lives at another field and only comes through Cedar Valley on **two weekdays**: a mornings turnaround and an evening overnight (tier 2+ may run one of them every other week). It is never there when the file opens. The history shows both, and a neighbor may name one of the days.
- **In the hangar, you need the bay.** Closed doors show no tail number. Watch it taxi in, work the FBO desk (pretext or a tip), or pull the county lease records from the Case tab ($600, 3 h).
- **The visit is the window.** Once you start working on the plane, the owner is still due to collect it when the visit ends.
- **Don't camp.** A committed Cedar Valley window costs only your time, but sitting one out for nothing, or hanging around the field for hours without one, gets noticed.
- A wrong call elsewhere costs a charter, a car and a motel: typically about a third of the fee, sometimes over half.

### Owner awareness (expands today's `job.spooked`)
A case-wide meter. Calling the FBO clumsily, knocking on the debtor's door, or a failed attempt raises it. At high awareness the owner **hides the asset**: moves it to a friend's hangar, flies it out of the country, or removes the battery. That's the show's "they knew we were coming" moment.

*Built for planes:* each time the owner hears something, the next Cedar Valley visit moves to the middle of the night and a different spot; after that it is called off. If they hear while the plane is on the field, they come for it right away.

### Jurisdiction (the "coming in from Mexico" beat)
Some assets sit out of reach in another country. You **can't** take them there. You track the asset and wait for it to come back across, then catch it at its first US fuel stop. That's a timing puzzle, not a heist.

---

## 5. PREP: "Will it even fly?" (the biggest missing piece)

Every asset gets a hidden **condition sheet**, rolled when the case is created. You only find out on site, by inspecting it.

| Item | Cars | Boats | Planes |
|---|---|---|---|
| Keys | In the house, hidden in the wheel well, or no keys (tow it) | Lockbox, dockmaster, or hot-wire *(have)* | In the plane, in the hangar office, with the FBO, or missing (call a locksmith or mechanic) |
| Battery | — | Dead → jump pack | Dead → ground power or a jump pack |
| Fuel | — | Low → you won't make the ramp | Low → you can't reach the bank's field; plan a fuel stop (exposure) |
| Tires | Flat → dolly | Trailer flat | Flat → can't taxi |
| Locks | Steering club, boot | Prop lock, chain to the dock | Gust lock, tie-downs, prop chain, pitot covers (forget these and the takeoff goes badly) |
| Paperwork | — | Registration | Logbooks, airworthiness. Missing means it's not legal to fly: get a ferry permit (a day of waiting) or truck it (expensive) |
| Inspection | — | — | Expired → same as missing paperwork |

**The decision:** fix it here (time + noise + risk), bring in specialists (cost), or change the extraction plan (truck it, ferry permit, come back tomorrow).

**Kit loadout before each trip:** jump pack, fuel cans, tire inflator, master key set, bolt cutters, tow bar, and a mechanic on speed dial. Limited space makes the bag a planning decision.

**Pre-flight checklist minigame:** walk around the plane and interact with each point. Skipped items have consequences later: a pitot cover left on means no airspeed reading on takeoff, and a forgotten tie-down means the plane won't move. It's tense, physical, and authentic.

---

## 6. Surprises (the twist table)

Rolled per case and weighted by tier. Each surprise asks you for a **decision**.

| Twist | The choice |
|---|---|
| **Contraband on board** | Call it in: a delay and police on site, but a rep bonus and the lender's gratitude. Or leave it: you get paid faster, but someone may come looking for it, which can trigger a pursuit episode later |
| **Personal property** | Legally you must inventory it and return it. Skipping it is faster, but it means a complaint and lost trust |
| **A pet on board** | Deliver it to the owner's emergency contact on the way out. Bonus rep, extra time |
| **Mechanic's lien** | The plane is in a repair shop that's owed $18k. Pay the lien (eats your profit) or negotiate (social check). Business math in the moment |
| **Rival agent** | Another firm has the same file. Now it's a race. Being seen on site may tip them off |
| **Owner shows up** | During prep or taxi. On foot? Talk it down, leave, or go. In a vehicle on the ramp? Your taxi path is blocked |
| **Tail-number swap** | The plane in hangar C-14 has different numbers. Is it repainted? Check the data plate |
| **Weather** | A storm front means wait (deadline) or go (risky flight) |

---

## 7. Career ladder

Every career in this business starts small, and the game should too: the first plane should feel like a milestone you earned over hours of play.

| Chapter | Rank | Assets | Sites | New mechanics | Gate |
|---|---|---|---|---|---|
| 1 | Rookie | Cars for Rick (60/40 split) | Town | Knock & ask, hooking, noise *(have)* | — |
| 2 | Independent | Cars, trucks, motorcycles | Town | Own truck, lenders, LPR, **the call**, **prep sheet** *(have)* | Own truck |
| 3 | Marine | Bass boats → cabin cruisers | Lake *(have)* + trailered boats at houses | Marina, slips, hot-wire *(have)*; trailer towing | Rep 15 *(have)* |
| 4 | Pilot | Single-engine props ($60k–$250k) | **Rural airstrip** | **Flight school** (tutorial = license), flight tracker, pre-flight check | Own truck and rep 25, then the checkride ($3,000; $300 retake) *(have)* |
| 5 | Aviation pro | Twins, turboprops ($300k–$3M) | **Regional airport + FBO + tower** | Pretexts, radio/tower, hangar rows, fuel planning | Multi-engine rating |
| 6 | Big leagues | Jets ($2M–$25M), yachts | **Executive jet center**, **coastal yacht club** | Cross-border timing, crews, rivals, liens | Type rating, captain's license |

Licenses are **purchases and trials**: pay for lessons, then pass a flight test that doubles as the tutorial for the new vehicle. They gate the ladder through skill and money, not just XP.

---

## 8. The business side (the other core fantasy)

Already have: trucks, drivers with skill and wages, dispatch, client trust, daily books.

Add:
- **Job P&L.** Every case keeps a running cost sheet: the charter there ($1.8k–5k), rental car, hotel, fuel bought for the asset, lien payoff, mechanic call-out, ferry permit, storage. Settlement shows *Fee – Costs = Profit*. A jet job can lose money if you guess wrong twice. That's the show's hidden tension.
- **Negotiation memory.** Lenders remember if you over-asked and failed.
- **Specialist crew.** Beyond tow drivers, hire a **mechanic**, a **skip tracer** (speeds up registry and social work), a **ferry pilot** (lets you take two plane jobs at once), and a **second pilot** (needed for jets).
- **Bases.** Rick's lot → your garage → **an office with the computer** (where the call scene happens) → your own **hangar** (cheaper staging, store assets, fewer airline tickets).
- **Rival firms.** They bid on the same files. Your reputation and speed win contracts.
- **Assigning cases.** Late game, you choose which jobs to run yourself (the fun ones) and which to dispatch. The game becomes running the agency *and* doing the heists.

---

## 9. Presentation: make each big job feel like an episode

These are cheap touches with a big effect on the feel:
- **Cold open:** the phone rings at your desk. Title card: *"Case #0417 — Beechcraft, $1.2M"*.
- **Talking-head cutaways:** after key moments, a quick in-engine "interview" caption with your agent's reaction ("I knew right then, this thing wasn't going anywhere on those tires.").
- **Tension music** that ramps through Prep → Taxi → Takeoff.
- **End card:** the recovery, the fee, the costs, the profit, and "the owner has 10 days to reclaim personal property."

---

## 10. Flying (scope it carefully)

Not a full simulator. Use an **arcade-sim hybrid**:
- Taxi on the ground with a nosewheel and brakes, plus throttle, pitch and roll. Light assists by default.
- Takeoff speed, stall warning, and a fuel burn rate.
- **Cross-country flight:** time-compressed. You fly the departure and the arrival. The cruise in between is a short map sequence with events (weather, a warning light, ATC asking who you are).
- **Landing assist:** a glideslope guide. You need to stop on the runway.
- **Radio:** at untowered strips, announce or don't (people notice). At towered fields, request taxi clearance with a believable callsign, or leave without one (heat, and the owner gets a call).

---

## 11. Build roadmap (in this codebase)

Each phase is playable on its own and makes the existing game better.

**Phase A — The Call + case board** *(cars, now)* — ✅ built 2026-12-17 (`src/calls.js`, Board tab)
- Incoming-call UI, office computer screen, offer, counter-offer, and percentages based on value
- Case board that replaces flat notes: leads, people, places, time-stamped sightings

**Phase B — Prep + surprises** *(cars and boats)* — ✅ built 2026-12-17 (`src/prep.js`; inspection card, Toolbox + P&L on the Case tab, Kit in the Shop)
- Condition sheet per asset: flat tires, steering club, locked in park, dock chain, dead battery, low fuel
- Kit loadout: 5 tools, 3 toolbox slots (4 with your own truck), swapped at the yard
- Specialists by phone (locksmith etc.), charged to the case
- Yard surprises as decisions: personal property, contraband, a pet
- Job P&L on the Case tab and at settlement: *Fee − Costs − Fuel = Profit*
- *Deferred to planes:* keys and paperwork as condition items (logbooks, ferry permits), travel costs, mechanic's liens

**Phase C — First plane** *(the milestone)* — ✅ all three waves built

Planned as three waves so several agents can work at once, each on its own git branch (worktree) and its own files. `main.js` is now 1,926 lines and almost every gameplay change touches it, so the refactor goes first and only one agent edits `main.js` at a time.

*Wave 1, in parallel (no shared files):*
- **Site-system refactor** of `main.js`: town and lake become separate site modules sharing the player, people, heat and prep systems. Owns `main.js`, `world.js`, `lake.js`, new `src/sites/`. No gameplay changes; the game must play the same afterwards
- **Flight tracker** (pure logic + UI panel): plane routine generator (`plane.routine`, partial tracking, gaps, fuel stops), 30-day history terminal (map + table), committing a prediction (field, day, time window). New `src/tracker.js`
- **Arcade flight model** in a standalone test page: taxi with nosewheel and brakes, throttle/pitch/roll, takeoff speed, stall warning, fuel burn, glideslope landing assist. New `src/flight.js`, `flight-test.html`
- **Plane case data** ✅ built 2026-12-17 (see `tools/plane-cases.mjs`): plane condition items for `prep.js` (keys location, gust lock, tie-downs, pitot covers, logbooks, expired inspection), fee bands for planes, travel costs and liens in the P&L. Owns `prep.js`, `calls.js`, `jobs.js`
- *(Optional)* **Art**: a single-engine plane hero model and airstrip props (hangars, fuel pump, FBO shack, windsock) in Blender, exported to `public/models/`

*Wave 2, after the refactor lands:*
- **Rural airstrip site** ✅ built 2026-12-17 (`src/sites/airstrip.js`): Cedar Valley Airfield east of town at the end of Airport Rd (4th Ave continued). Runway 9/27, taxiway, apron with tie-downs and fuel, T-hangars, the Hangar 1 maintenance shop, FBO, windsock, beacon, pilot-controlled lights at night, pattern traffic. A plane job parks its plane here (tie-down, T-hangar or shop, from the condition sheet) and sets `job.plane.homeField`; tail checks on foot, the FBO attendant knows where it is (a hangar number takes a pretext or a tip), and someone working late in a hangar can spot you after dark. Taking the plane is Wave 3
- **Flight school** site ✅ built 2026-12-17 (`src/sites/flightschool.js`): Westfield Flight School west of town at the end of Flight School Rd (4th Ave continued west; since §13 it is Westfield's, not the airstrip town's). Three lessons ($90–150, open to anyone) and the checkride ($3,000, $300 retake; needs your own truck and 25 rep) are bought at the front desk and flown in the `plane` ride mode with step-by-step guidance, rings and a glide-path readout; passing the checkride sets `state.licenses.pilot`, so `canFlyPlanes()` turns on
- **Pre-flight checklist** minigame ✅ built 2026-12-17 (`src/preflight.js`, test page `preflight-test.html`): walk around the plane on foot, hold E at each item's marker by zone (cockpit, nose, wings, tail), a clock and noise run while you do it. `startPreflight(job, plane3d)` → `depart()` gives `{ done, skipped, effects, detail, findings, time, noise }`; `plane.applyPreflight(effects, detail)` in `flight.js` makes every skipped item bite (yoke locked at rotation, dead airspeed needle, rope swings and holds it, chocks need a loud burst of power, bent prop, tow-bar prop strike, engine surges, fuel siphoning, lying fuel gauges, oil pressure then engine failure, flat tire)

*Wave 3, one agent:*
- **First single-engine repo, end to end** ✅ built 2026-12-23 (`src/sites/planerepo.js`; shared flying controls in `src/planeride.js`): call → tracker → travel → airstrip → prep/checklist → takeoff → flight → delivery at Westfield → P&L. Endings: delivered, off-airport landing (lender trucks it), wreck (file lost), trucked by road. A driver brings your truck to the delivery field. Dev-server playtest shortcuts (phone ⚙ tab, `src/sites/playtest.js`) jump to any kind of case.
- Then the engine decision (§12).

*Ladder and hunt pass* ✅ built 2026-12-23: planes are earned (the §7 gate), the plane has to be caught on a visit (§4), and wrong guesses cost money and time (charter prices, 4–5 day deadlines, a lender travel budget that covers about one trip, fewer lien cases, which have no timing puzzle). Next: play a career from the start and note where it drags or confuses; that decides between Phase D and Phase E.

*More single-engine aircraft* ✅ built 2026-12-23: six types, each with its own model, paint scheme and handling (`jobs.js` `PLANE_TYPES`, `flight.js` `PLANE_SPECS`, `src/planebuild.js`): Halvard Pipit (trainer), Redfern Yearling (taildragger), Castell Sojourner (high-wing), Vantor Whimbrel (low-wing retractable, G for gear), Tarbox Muskeg (bush), Corvin Gadfly (biplane). They sit on the ramps at both fields and turn up by case tier. No twin: those are chapter 5 (Phase D).

*Next:* mechanics and playability first, then visuals and gameplay polish. Noted for the polish pass: the on-foot camera can clip inside hangar walls.

*Can run alongside Phase C:* Phase E business pieces (negotiation memory, rival firms, specialist crew) in `company.js`/`calls.js`, once the plane case data work is merged, and §9 presentation touches (title card, end card, talking-head captions).

**Towns and travel** ✅ 2026-12-23 — three small towns with highway trips between them, two marinas, and repo flights from Cedar Valley to the flight school field in Westfield (§13).

**Feel pass** *(before Phase D)* — wave 1 ✅ built 2026-12-23
Goal: one night car repo that looks, sounds and plays great. The same work then carries over to boats and planes.

- **Doors:** someone answers, and you choose the truth, a cover story or cash. A bad lie spooks the debtor (`src/doorstep.js`, `casework.js`, `jobs.js`).
- **Night and depth:** street, porch, shop and dock lamps light the ground and walls; motion floodlights, headlight beams, a flashlight (on by default, L), moon and stars, contact shadows and a colour grade by hour (`src/nightlights.js`). Low gets none of the new lamp lighting.
- **Interface:** restyled HUD, phone and case file, a case title card and agent captions (§9, `src/sites/story.js`), and the flight HUD overlap fixed.
- **Sound:** recorded CC0 samples for the truck, footsteps, winch, doors, ambience, sirens, tension music, boat and plane, with volume controls in the phone (`src/sites/sound.js`, `src/sound/`).

*Not checked yet:* nobody has listened to the sound, so volumes and loop joins need ears; driving feel and frame rate, phones, a real boat run and a full plane case.

*Wave 2, after wave 1 is played:* stakeouts with binoculars and a camera, photos pinned to an evidence board; hands-on hooking, talking the owner down, motion lights as a hazard; road events you play instead of picking from a card.

**Phase D — Regional airport**
- Pretexts and disguises, tower radio, hangar rows, FBO staff with routines
- Twins and turboprops, fuel planning, mechanic's liens

**Phase E — The agency**
- Specialist crew, rivals, bases and hangar, negotiation memory

**Phase F — Big leagues**
- Jet center, yacht club, cross-border timing, multi-crew jets

---

## 12. Graphics engine: Three.js vs Unreal 5 vs Godot (and where Blender fits)

### Blender is not an engine
Blender is where models, scenes and baked lighting are made. It is **useful right now**, with the current game. Every site (hangars, airstrip, marina) can be built in Blender and exported as glTF, which the game already loads.

### The honest comparison

| | **Three.js (current)** | **Godot 4** | **Unreal Engine 5** |
|---|---|---|---|
| Visual ceiling | Good, especially with baked lighting + WebGPU | Very good | Best available (Lumen, Nanite, MetaHumans) |
| Performance on modest PCs | Excellent if built well | Excellent | Heavy by default. Fine once Lumen and Nanite are scaled down or baked |
| Runs in a browser | Yes, a link anyone can open | Yes (with limits) | No. Download only |
| Porting cost from today | Zero | Rewrite (~4.7k lines; the systems port cleanly) | Rewrite, in C++/Blueprints |
| How it's built | All text and code | Mostly text (scenes are text files) | Editor-heavy: lots of drag-and-drop in a 50 GB editor |
| How much Claude can help | Fully | Mostly | Less: code yes, but a lot of UE5 work is visual editor work you'd do yourself |
| Cost | Free | Free | Free until $1M revenue, then 5% royalty |

### Is there a balance? Yes, and it's mostly art direction, not engine choice

This game happens **at night, in parking lots, hangars and marinas**. That's a gift:
- Darkness hides low detail. A few strong light sources (sodium lamps, hangar fluorescents, headlights, a flashlight) do the work.
- **Baked lighting** (computed once in Blender, stored as textures) gives soft, realistic shadows and bounce light at almost no runtime cost. It's how many great-looking games run fast, and it's the biggest visual upgrade available to this game.
- Indoor sites like hangars are small, enclosed spaces, which are cheap to make look excellent.

### Concrete Three.js upgrades, best value first
1. **Bake lighting and ambient occlusion in Blender** for each site's static geometry (buildings, hangars, ground)
2. **WebGPU renderer + modern post-processing**: ambient occlusion (GTAO), screen-space reflections on wet tarmac, bloom on lights, a color grade (LUT) per site
3. **Better hero assets**: a few high-quality planes, boats and hangar interiors (Blender or licensed). Players stare at the target asset, so spend the polygon budget there
4. **Compressed textures (KTX2/Basis)** and instancing to keep memory and draw calls low (LODs and quality presets already exist)
5. Fake volumetrics: light shafts in hangars, fog over the lake at dawn

### Recommendation
- **Now:** stay on Three.js and start using Blender for site building and light baking. The risky part of this game is the *design* (is the plane hunt fun?), not the graphics. Prove it in the engine you have, where every change is instant.
- **At the end of Phase C** (first full plane repo is playable and fun): decide on the engine. If the goal becomes a Steam release with higher fidelity, **Godot 4** is the practical port. It's lighter, text-based, free, and keeps us productive together. Choose **UE5** only if you want to personally work in its editor and the top visual tier is worth a heavier game and a slower workflow.
- The game's logic (cases, schedules, leads, P&L, crew) is plain data and rules. It ports to any engine. The hard-won part is the design, and that carries over.

---

## 13. Towns and travel

The one big map is now three small towns you drive between. A fourth, a small city with a regional airport and tower, comes with Phase D.

| Town | What's there |
|---|---|
| **Port Hollis** (home; placeholder name) | Big Rick's yard, most of the shops, Lakeside Marina (36 slips) and the Bayside Recovery dock, a water tower |
| **Cedar Valley** (farm town) | Farm blocks with barns, a grain silo, Cedar Valley Airfield, and Heron Point Bait & Boats on the reservoir (12 slips, Spillway Recovery across the water) |
| **Westfield** (college-side town) | Newer houses, its own shops, a clock tower, the flight school and its runway |

Each town is 4×4 blocks (the old map was 6×6), with its own street names, wall colours, mix of shops and one landmark.

### Stages
1. ✅ Three towns, highway travel with trip events, jobs in other towns with a travel premium, old saves loading.
2. ✅ Cedar Valley's marina: the same kind of boat job, smaller. Nobody hangs around it after it closes.
3. ✅ The flight school moved to Westfield. A repo flight takes off at Cedar Valley and ends at Westfield.

### Flying between towns
Turning west after take-off opens the cruise card: the distance, the fuel gauge (which reads high if the by-eye check was skipped on a low tank) and what the hop needs. Fly it, or turn back and land.

- **Not enough fuel:** the engine quits on the way and the lender trucks the airplane out of a field.
- **Oil check skipped:** the pressure light comes on. Press on (half the time the engine seizes) or nurse it (+15 min).
- **Showers (one flight in four):** go around (+15 min, more fuel) or duck under and land in a gusty crosswind.

Then a trip screen covers loading Westfield and you take the controls on final for runway 27. The airplane is saved on the case (`job.plane.cruise`), so a reload in mid-approach puts you back on final. A driver brings your truck over ($85 plus gas, on the case).

### Highway travel
Drive out down Highway 9 at the edge of town. A card asks where to, with the time and gas; a trip screen covers loading the next town.

| Trip | Time | Gas |
|---|---|---|
| Port Hollis ↔ Cedar Valley | 40 min | $56 |
| Port Hollis ↔ Westfield | 50 min | $72 |
| Cedar Valley ↔ Westfield | 70 min | $96 |

- Gas is $1.60/km on your own truck; Rick pays on his. A drive for the case goes on its P&L as travel, so a lender's expense allowance can cover it; any other drive goes in the day's books.
- About one trip in four has an event: a flat tire, an angry debtor on your bumper while you tow, or a tip from a gas station clerk.
- You can't leave while you're being chased.

### Jobs
- Every file belongs to a town. An out-of-town call says which and how long the drive is, and its fee includes money for the drive.
- Rick's cars stay mostly near home. With your own truck, about half of car files are out of town. Boat files are split between Port Hollis (about two in three) and Cedar Valley. Plane files are in Cedar Valley.
- On harder car files the address on record can be in a town the debtor has left: knocking there sends you on.
- The GPS points to the highway when what you're after is elsewhere. Cars are towed back to Rick's.

### How it is built
- `towns.js` holds each town's description and layout as pure data, so a file can be written for a town that isn't built. `world.js` draws the current one.
- Only the town you're in is built, drawn and updated. Leaving saves the game and reloads the page into the next town.
- Old saves load: `migrate.js` moves the open case and voicemails into the new towns (cars and boats to Port Hollis, planes to Cedar Valley), and the case file notes the new addresses.

### Performance
High preset, 1024×768, 10:00, one machine. Draw calls include the shadow pass; ms is render time per frame. "Before" is the single big map; "after" is all three stages, with the newer boat and plane models. Frame rate wasn't measured: the test browser pane doesn't run at full speed.

| View | Calls before → after | ms before → after |
|---|---|---|
| Rick's yard (not the same angle) | 447 → 296 | 7.4 → 4.3 |
| A side street | 558 → 346 | 8.1 → 4.6 |
| The main street | 687 → 482 | 8.6 → 4.6 |
| Lakeside Marina | 576 → 263 | 6.6 → 3.7 |
| Cedar Valley Airfield | 585 → 281 | 5.8 → 3.4 |
| Flight school | 321 → 281 | 4.7 → 2.5 |

The reservoir marina draws 219 calls in 3.3 ms. Streets in Cedar Valley and Westfield draw 435–480 calls in about 5 ms. Triangles on town streets fell from about 2.7M to 2.5M. Ambient traffic is 0.4× the preset's count, which keeps the old density on a third of the streets.

### What got worse
- Flight school lessons mean a drive to Westfield each visit.
- Less street in each town: fewer places to hunt for a car and shorter police chases.
- Changing towns is a page reload of a few seconds.
