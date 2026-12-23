# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

**Hook & Haul**: a browser 3D repo-agent career game (Three.js + Vite, plain ES modules, no TypeScript, no framework). It captures the *feel* of airplane-repo reality TV: cars → boats → planes. All names, lenders, places and branding must stay original (no real show names, people or logos).

`DESIGN.md` is the source of truth for game design and the build roadmap (§11 lists phases A–F and which are done). Read the relevant section before gameplay work, and mark phases ✅ there when you finish them. Recon/detective work and the business side are the core fantasies.

## Commands

```
npm install
npm run dev        # vite on :5173 — main game at /
npm run build      # vite build → dist/
```

There is no linter and no test framework. Verification is:
- **Run it in the browser** (`.claude/launch.json` defines preview servers, e.g. `repogame` on 5173). `window.G` is exposed for debugging, and `G.debug` has helpers (e.g. `G.debug.ring()` forces an incoming call).
- **Standalone test pages** served by the same Vite server: `/flight-test.html` (flight model, `src/flighttest.js`), `/airstrip-test.html` (airstrip props + plane viewer), `/tracker-test.html` (flight tracker panel), `/people-test.html` (player look, crowd variety, poses, walking). These are not part of the game.
- **Node sanity script** for case data (pure logic, no DOM): `node tools/plane-cases.mjs [count] [seed]` — rolls plane cases, flies every aircraft type on a scripted circuit, and prints `!! FAIL` lines on broken invariants.

Asset pipeline: `node scripts/build-plane.mjs assets/plane/cessna172.glb public/models/plane.glb` rebuilds the plane GLB from the raw download. `assets/` (raw source packs) is git-ignored; the game only serves from `public/`. Add attributions for any new third-party asset to `CREDITS.md`.

## Architecture

**One scene, one town at a time, many sites.** The map is three small towns (DESIGN.md §13). `towns.js` (pure logic) lays each one out as data, so jobs can be written for a town that isn't built (`G.world.forTown(id)`); place ids carry their town (`hp#`, `cp#`, `wp#`). `travel.js` runs Highway 9: leaving saves and reloads the page into the next town (`departByAir` does the same for a repo flight). `migrate.js` brings pre-town saves over.

`src/main.js` is the bootstrap, input handling, game loop and glue. It builds the current town (`world.js`: ground, roads, places, colliders, time of day), lets each site `build()` static geometry, then calls `bakeStatic()` (`bake.js`) which merges static meshes per material to cut draw calls — anything that moves must be added in a site's `init()` or flagged `userData.keepUnbaked`.

**Shared state lives on `G`** (`src/game.js`): the save (`G.state`), player (`G.truck` / `G.walker` / `G.ride`, `G.mode` = `'truck' | 'foot' | <ride mode>`), the noise meter (`G.hook`), live entities the HUD reads, and UI flags. Every system and site imports `G` from there rather than passing objects around. `game.js` also holds the seeded RNG (`mulberry32`) and clock helpers.

**Sites** (`src/sites/`): `town.js` (car repos, cops) and `lake.js` (boat repos, marina patrol, `'boat'` ride mode). `src/sites/index.js` documents the full optional hook contract (`build`, `init`, `load`, `contains`, `populate`, `update`, `updateRide`, `truckPrompts`, `footPrompts`, `waypoint`, `chasing`, `onJobEnd`, `dropCase`, …) and the steps to add a new site. A new site (e.g. the rural airstrip) should be a new module appended to `SITES` and need no changes to other sites. `sitesFor(town)` leaves out sites a town doesn't have (`ONLY_IN`). `G.site` is the first site whose `contains(x, z)` is true.

**Shared systems sites plug into:**
- `player.js` (truck, on foot, cameras), `crowd.js` (witnesses), `render.js` + `quality.js` (renderer, post-processing, graphics presets)
- `casework.js` — the case file: start/close jobs, inspection, specialists, knocking, deadlines, daily books
- `callflow.js` (phone/call UI flow) over `calls.js` (call offers, negotiation)
- `jobs.js` — job/vehicle generation for cars, boats and planes, debtor schedules, knock leads, payouts
- `prep.js` — hidden condition sheet per asset, kit/toolbox, twists, job P&L
- `company.js` — business layer (trucks, drivers, client trust)
- `ui.js` — DOM HUD, phone, dialogs (markup lives in `index.html`, styles in `public/style.css`)

**Pure-logic modules** (`jobs.js`, `calls.js`, `prep.js`, `tracker.js`) have no DOM or three.js so they run under Node (see `tools/plane-cases.mjs`). Keep them that way.

**Planes (Phase C):** `sites/planerepo.js` runs a whole plane case: the airstrip is in Cedar Valley, the flight school field in Westfield, and the airplane crosses between them saved on the job (`job.plane.cruise`: tracker → prep → pre-flight → take-off → cruise card → reload → approach → settlement). It declares the `'plane'` camera too, since Cedar Valley has no flight school. It builds on `flight.js` (arcade flight model; `flightpilot.js` is a scripted pilot), `planeride.js` (the `'plane'` ride mode shared with the flight school), `tracker.js` / `trackerui.js` (flight history and predictions), `preflight.js`, and `planemodel.js` / `airstripmodels.js` (art). Each entry in `jobs.js` `PLANE_TYPES` has a matching flight spec (`flight.js` `PLANE_SPECS`) and a model: the high-wing is the GLB, the rest are built in `planebuild.js`. `node tools/plane-cases.mjs` flies every type.

**Boats and the water:** `lake.js` builds a town's marina, shores, water and recovery yard from the town's `marina` description in `towns.js` (`slipList` there must match the slip order); `boatmodels.js` builds the hulls (`boatParts` for geometry, `makeBoat` for a moving boat). Both go through `boatkit.js`, the geometry builder and the one vertex-coloured material, so `sites/lake.js` can merge each pier's moored boats into a few draws. `boatfx.js` is the wake.

**People:** `people.js` is the API (`makeCharacter`, `makePlayerCharacter`); `src/characters/` mixes the modular Quaternius parts into one skinned mesh per person (`rig.js`, `mesh.js`), with colours and painted details in one shared shader (`material.js`, `looks.js`), hats and kit (`accessories.js`), and idle poses, gaze and stride matching (`character.js`). Crowd habits live in `crowd.js`.

**The door:** `casework.js` runs a knock (choices and replies, with outcomes in `jobs.js`); `doorstep.js` only stages it and holds the camera through `G.shot`. Door positions are hard-coded per building kind in its `doorOf()`, so moving a door in `scenery/` means updating it there.

**Night:** `nightlights.js` paints fixed lamps (`addLight()`) into a top-down light map that lit materials sample, loops over moving lights in the same shader, and draws headlight beams, contact shadows and the sky. It adds no THREE lights. `isLit(x, z)` is there for gameplay. The `nightRich` quality flag is off on Low, and switching up from Low needs a reload.

**Sound:** `sites/sound.js` watches `G` and plays the CC0 samples in `public/sounds/` listed in `sound/manifest.js` (`sound/engine.js` does the playback; a missing file is silent). Other code plays one with a `gamesound` window event.

**HUD:** the bottom of the screen is one stack, `#dock` in `index.html` (dialog, prompt, caption, instruments); put new bottom items inside it or they will overlap. `#hud` carries `data-mode`. `sites/story.js` shows the case title card and captions.

**Scenery:** `world.js` draws a town's ground, roads and countryside and passes on the `houseLots` / `shops` / `yard` records from `towns.js`; `sites/scenery.js` draws the buildings from `src/scenery/`: `houses.js` and `yard.js`, `shops.js` (one storefront style per business), `impound.js`, `street.js` (curbs, crossings, signs, furniture, power lines), `birds.js`. `kit.js` is the geometry builder and the shared materials: everything opaque is one material over a texture array, so each block is a base mesh plus a near-only detail mesh (`sceneryDist` in the quality preset); `signs.js` paints all lettering into one atlas. `trees.js` draws full trees only within the preset's `treeDist` and photographed cards beyond it.

**Playtesting:** on the dev server the phone's ⚙ tab has shortcuts (`sites/playtest.js`): money, unlocks, ring a car/boat/plane file, move the truck to a site. They are left out of production builds.

**Persistence:** career save in `localStorage` key `repogame.save.v1` (`state.js`; `loadState` merges over `newState()`, so new fields need a default there). Graphics settings saved separately by `quality.js`.

## Working conventions

- Work happens on parallel branches/worktrees per the roadmap waves; `main.js` is the hot file — keep site-specific logic in site modules so parallel work doesn't collide there.
- Determinism: world layout uses fixed seeds (`mulberry32(1337)` etc.); per-case props are re-rolled via `populateSites(seed)`.
