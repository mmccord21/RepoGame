// ============================================================================================
// SITES: where repos happen. Each site is one module in this folder (town.js, lake.js, ...).
//
// All sites live in the same scene and share one world (world.js: ground, roads, places,
// colliders, sun and time of day), one player (player.js: truck, on foot, camera), the
// witnesses (crowd.js), the noise meter (G.hook), the case file and P&L (casework.js, prep.js),
// and the phone (callflow.js). A site adds its own props, its own way of taking the asset,
// its own heat (cops, lake patrol...), and optionally a ride mode (the lake adds 'boat').
//
// HOW TO ADD A SITE (e.g. the rural airstrip):
//   1. Create src/sites/airstrip.js exporting an object with any of the hooks below.
//      Keep its state in the module or on G; read shared state from G (../game.js).
//   2. Add it to SITES at the bottom of this file. Order = update order; append new sites.
//   3. Put its geometry somewhere no other site uses (check contains() of the others), and add
//      any Places to G.world.places / roads to G.world.roads in build() so knock, GPS and the
//      map pick them up. Nothing in town.js or lake.js needs to change.
//
// Every hook is optional. Called by main.js / the shared systems:
//   id, name                      identifiers
//   build()                       static geometry, before the scene is baked (don't add moving meshes here)
//   init()                        after baking: markers, road graphs, anything dynamic
//   load()                        async asset loading before the title screen unlocks (returns a Promise)
//   contains(x, z)                is this point on the site? G.site = first site that contains the player
//   enter() / leave()             G.site changed to / away from this site
//   populate(seed)                re-roll parked/moored props and the case asset for a job seed
//   spawnAmbient()                (re)spawn ambient life like traffic, at game start and on quality change
//   applyQuality(q)               graphics preset changed (q = quality.js PRESETS entry)
//   onClock(dt, night)            every frame after the clock advances and witnesses are re-rolled
//   update(dt, t)                 every frame (not paused), after prompts are picked
//   updateRide(dt)                every frame before the clock: drive your ride mode if G.mode is yours
//   modes: { boat: { cam } }      ride modes: chase-camera [dist, height] for each of the 3 camera views.
//                                 Set G.mode = '<mode>' and G.ride = the vehicle (needs x, z, rot);
//                                 player.backToTruck() ends it.
//   truckPrompts(speed)           prompt candidates from the truck: [{ d, text, action }] or hold
//                                 prompts { d, text, hold: true, kind, getProgress }. force: true wins outright.
//   footPrompts()                 same, on foot
//   obstacles()                   extra truck obstacles (parked cars...)
//   waypoint()                    { x, z, name } to override the GPS marker, or null
//   chasing()                     true while police (or similar) are on the way or on you
//   beforeKnock(job)              before a door knock; may return a function to run after it
//   guards(job, place)            true if whoever answers there won't give it up just for the asking
//   onJobEnd(success)             the case file is closing (you're already back in the truck)
//   dropCase()                    the case was pulled: remove the asset from the world
//   objective(job)                HTML for the HUD objective panel while this site owns the case (first non-null wins)
//   caseHtml(job)                 extra cards for the phone's Case tab
//   phoneAction(act, arg)         a phone button (data-act) main.js doesn't handle itself
//   settingsHtml()                extra cards for the phone's ⚙ tab
// Places can shape their own crowds too: see crowd.js (offHoursCrowd, witnessSpot).
// ============================================================================================
import { town } from './town.js';
import { lake } from './lake.js';
import { airstrip } from './airstrip.js';
import { flightschool } from './flightschool.js';
import { planerepo } from './planerepo.js';
import { playtest } from './playtest.js';
import { scenery } from './scenery.js';
import { story } from './story.js';

// planerepo is not a place: it runs a plane case across the airstrip and the flight school field.
// scenery isn't either: it draws the town's buildings and streets.
export const SITES = [lake, town, airstrip, flightschool, planerepo, scenery, story];
import { sound } from './sound.js'; SITES.push(sound);   // nor is sound: it listens to G in every town
if (import.meta.env?.DEV) SITES.push(playtest);   // phone ⚙ shortcuts while developing

// Only the town you're in is built. These are in the towns that have somewhere to put them; the rest
// are in every town.
const ONLY_IN = { lake: (t) => !!t.marina, airstrip: (t) => !!t.airfield, flightschool: (t) => !!t.school };
export const sitesFor = (town) => SITES.filter((s) => !ONLY_IN[s.id] || ONLY_IN[s.id](town));
