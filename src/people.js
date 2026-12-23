// Townspeople and the player: Quaternius "Ultimate Modular Men/Women" (CC0) from public/people.
// The parts are mixed into outfits and drawn as one skinned mesh per person; see src/characters/.
import { loadRigs, RIGS, outfitGeometry, SLOT } from './characters/rig.js';
import { fitHair, cap, beanie, glasses, toolBelt } from './characters/accessories.js';
import { randomLook, PLAYER_LOOK } from './characters/looks.js';
import { Character } from './characters/character.js';
import { backPrint } from './characters/backprint.js';

export async function loadPeople() {
  await loadRigs();
}

export const peopleReady = () => !!(RIGS.m && RIGS.w);

function outfitFor(rig, spec) {
  return outfitGeometry(rig, spec, (info) => {
    const list = [];
    if (spec.hat === 'cap') list.push(...cap(rig, info, spec.key === 'agent'));
    if (spec.hat === 'beanie') list.push(...beanie(rig, info));
    if (spec.glasses) list.push(...glasses(rig, info, spec.glasses === 'dark'));
    if (spec.key === 'agent') list.push(...toolBelt(rig));
    return { list, hairFit: spec.hat ? (part) => fitHair(part, info) : null };
  });
}

const hash = (text) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

// Returns a character controller: { mesh, mixer: { update(dt) }, play(name, opts) }.
// Pass `gender` ('m' | 'f') and `id` (e.g. a debtor's name) to get the same person every time.
export function makeCharacter(rng, { gender, id } = {}) {
  const roll = rng();                      // exactly one draw, so the game's own dice don't shift
  const seed = id ? hash(id) : Math.floor(roll * 4294967296);
  const look = randomLook(seed, { gender });
  const rig = RIGS[look.rig];
  return new Character(rig, outfitFor(rig, look.outfit), look, { seed });
}

let jacketPrint = null;
export function makePlayerCharacter() {
  const look = PLAYER_LOOK;
  const rig = RIGS[look.rig];
  const outfit = outfitFor(rig, look.outfit);
  jacketPrint ||= backPrint(rig, outfit.pieces[1], (slot) => look.puff[slot] || look.puff[SLOT.TOP]);
  return new Character(rig, outfit, look, { seed: 7, extra: jacketPrint });
}
