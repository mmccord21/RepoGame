// Who people are: outfits built from the modular parts, colour palettes, body shapes, and the
// player's own repo-agent kit.
import * as THREE from 'three';
import { SLOT } from './rig.js';

const SKIN = [0xe2ac88, 0xd69c76, 0xc88c66, 0xb87b54, 0xa26844, 0x8a5636, 0x6e4128, 0x54311f];
// dark shades first: the deeper skin tones only draw from those (and the greys)
const DARK_HAIR = [0x17120f, 0x17120f, 0x2b1d14, 0x2b1d14, 0x4a3020, 0x4a3020];
const HAIR = [...DARK_HAIR, ...DARK_HAIR, 0x6b4428, 0x6b4428, 0x8a5a30, 0x8a5a30, 0xa98350, 0xa98350, 0xc4a472, 0x762d17, 0x8a8682, 0xa8a49d];
const TOPS = [0xd9d6cf, 0x2b2d31, 0x22385a, 0x35503d, 0x70292f, 0xa97c2c, 0x356569, 0x52627f, 0x7f8285, 0x954c28, 0x46384c, 0x66744e, 0xb5a687, 0x2c567d, 0x9e3a35, 0x1d1e20];
const PANTS = [0x2a3a57, 0x41597a, 0x1e2330, 0x64553f, 0x8f7f61, 0x393b3f, 0x4d5039, 0x29231f, 0x6c788c];
const SHOES = [0x1b1a19, 0x1b1a19, 0x3a2a1e, 0x664529, 0xc9c6bf, 0x6b6d72, 0x252f47, 0x80603f];
const SUITS = [0x1b2335, 0x25262a, 0x101113, 0x4f483f, 0x2e3830, 0x464b54];
const SHIRTS = [0xdedcd6, 0xc3d2e0, 0xddcdc3, 0xb9c6b4];
const TIES = [0x74202a, 0x1f3a63, 0x2a4533, 0x363636, 0x9c7a2c];
const HIVIS = [0xd96416, 0xd96416, 0xa9c21c];
const HARDHATS = [0xd9a514, 0xd9d8d2, 0xd96416];
const DRESSES = [0x2c5a49, 0x7a2436, 0x1f2b4d, 0x1a1a1d, 0x8a4f6e, 0xb8894a];
const DYES = [0x17120f, 0x7a1f6e, 0x9c1f24, 0x1f6f78, 0xcfcac0];
const CAPS = [0x1d1e22, 0x22385a, 0x6e2327, 0x3b4a39, 0x8c8a84, 0xb08d52];

// ---------------- outfits ----------------
// style, parts and which heads go with them. `w` is how common the outfit is.
const MEN = [
  { style: 'casual', body: 'm_Casual_2', legs: 'm_Casual_2', feet: 'm_Casual_2', w: 5 },
  { style: 'casual', body: 'm_Casual_Hoodie', legs: 'm_Casual_2', feet: 'm_Casual_2', w: 4 },
  { style: 'casual', body: 'm_Casual_2', legs: 'm_Worker', feet: 'm_Worker', w: 3 },
  { style: 'casual', body: 'm_Casual_Hoodie', legs: 'm_Worker', feet: 'm_Farmer', w: 2 },
  { style: 'casual', body: 'm_Casual_Hoodie', legs: 'm_Casual_Hoodie', feet: 'm_Casual_Hoodie', w: 1 },
  { style: 'casual', body: 'm_Casual_2', legs: 'm_Punk', feet: 'm_Casual_Hoodie', w: 1 },
  { style: 'beach', body: 'm_Beach', legs: 'm_Beach', feet: 'm_Beach', w: 1 },
  { style: 'work', body: 'm_Worker', legs: 'm_Worker', feet: 'm_Worker', w: 3, heads: ['m_Worker', 'm_Worker', 'm_Casual_2'] },
  { style: 'farmer', body: 'm_Farmer', legs: 'm_Farmer', feet: 'm_Farmer', w: 2, heads: ['m_Farmer', 'm_Farmer', 'm_Beach'] },
  { style: 'suit', body: 'm_Suit', legs: 'm_Suit', feet: 'm_Suit', w: 2, heads: ['m_Suit', 'm_Casual_2', 'm_Casual_Hoodie'] },
  { style: 'punk', body: 'm_Punk', legs: 'm_Punk', feet: 'm_Punk', w: 1, heads: ['m_Punk'] },
];
const MEN_HEADS = ['m_Casual_2', 'm_Casual_Hoodie', 'm_Beach', 'm_Suit'];
const WOMEN = [
  { style: 'casual', body: 'w_Casual', legs: 'w_Casual', feet: 'w_Casual', w: 5 },
  { style: 'casual', body: 'w_Casual', legs: 'w_Suit', feet: 'w_Casual', w: 3 },
  { style: 'casual', body: 'w_Casual', legs: 'w_Worker', feet: 'w_Worker', w: 2 },
  { style: 'jacket', body: 'w_Suit', legs: 'w_Casual', feet: 'w_Suit', w: 3 },
  { style: 'suit', body: 'w_Suit', legs: 'w_Suit', feet: 'w_Suit', w: 2 },
  { style: 'dress', body: 'w_Formal', legs: 'w_Formal', feet: 'w_Formal', w: 1 },
  { style: 'work', body: 'w_Worker', legs: 'w_Worker', feet: 'w_Worker', w: 2, heads: ['w_Worker', 'w_Casual'] },
  { style: 'punk', body: 'w_Punk', legs: 'w_Punk', feet: 'w_Punk', w: 1, heads: ['w_Punk'] },
];
const WOMEN_HEADS = ['w_Casual', 'w_Casual', 'w_Formal', 'w_Suit'];
const HATTED = new Set(['m_Worker', 'm_Farmer', 'w_Worker']);

export function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (rng, list) => list[Math.floor(rng() * list.length)];
function weighted(rng, list) {
  let r = rng() * list.reduce((s, o) => s + o.w, 0);
  for (const o of list) if ((r -= o.w) <= 0) return o;
  return list[0];
}

// A fixed wardrobe per rig: people share these meshes and differ in colour and build.
function makeWardrobe(entries, heads, count, seed) {
  const rng = mulberry(seed), out = [];
  for (let i = 0; i < count; i++) {
    // one of everything first, then by how common it is
    const o = i < entries.length ? entries[i] : weighted(rng, entries);
    const head = pick(rng, o.heads || heads);
    const hatted = HATTED.has(head);
    const hatRoll = rng(), specRoll = rng();
    out.push({
      style: o.style, head, body: o.body, legs: o.legs, feet: o.feet,
      hat: hatted || o.style === 'suit' || o.style === 'punk' || o.style === 'dress' ? null : hatRoll < 0.2 ? 'cap' : hatRoll < 0.27 ? 'beanie' : null,
      glasses: specRoll < 0.13 ? 'clear' : specRoll < 0.2 ? 'dark' : null,
    });
  }
  return out;
}
const WARDROBE = { m: makeWardrobe(MEN, MEN_HEADS, 26, 41), w: makeWardrobe(WOMEN, WOMEN_HEADS, 18, 97) };

const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k).getHex();

// Everything about one townsperson, from one seed.
export function randomLook(seed, { gender } = {}) {
  const rng = mulberry(seed);
  const g = gender === 'f' ? 'w' : gender === 'm' ? 'm' : rng() < 0.45 ? 'w' : 'm';
  const outfit = pick(rng, WARDROBE[g]);
  const woman = g === 'w';
  const skin = pick(rng, SKIN);
  const deep = SKIN.indexOf(skin) >= 5;
  const hair = outfit.style === 'punk' ? pick(rng, DYES) : pick(rng, deep ? [...DARK_HAIR, ...DARK_HAIR, 0x8a8682] : HAIR);
  const c = {};
  const top = pick(rng, TOPS), bottom = pick(rng, PANTS), shoes = pick(rng, SHOES);
  Object.assign(c, { [SLOT.TOP]: top, [SLOT.TOP2]: shade(top, 0.72), [SLOT.BOTTOM]: bottom, [SLOT.BOTTOM2]: shade(bottom, 0.75), [SLOT.SHOE]: shoes, [SLOT.SHOE2]: rng() < 0.4 ? 0xb9b6ae : shade(shoes, 0.7) });
  if (outfit.style === 'suit') {
    const suit = pick(rng, SUITS);
    Object.assign(c, { [SLOT.TOP]: suit, [SLOT.TOP2]: pick(rng, SHIRTS), [SLOT.TOP3]: pick(rng, TIES), [SLOT.BOTTOM]: suit, [SLOT.SHOE]: rng() < 0.7 ? 0x141312 : 0x3a2618 });
    if (woman) c[SLOT.TOP3] = c[SLOT.TOP2];
  } else if (outfit.style === 'work') {
    const vest = pick(rng, HIVIS);
    Object.assign(c, { [SLOT.TOP]: pick(rng, [0x7f8285, 0x2b2d31, 0x22385a, 0xb5a687]), [SLOT.TOP2]: vest, [SLOT.TOP3]: 0xc9cf9a, [SLOT.SHOE]: 0x3d2c1e });
    c[SLOT.HAT] = pick(rng, HARDHATS);
  } else if (outfit.style === 'farmer') {
    const denim = pick(rng, [0x2a3a57, 0x41597a, 0x1e2330]);
    Object.assign(c, { [SLOT.TOP]: pick(rng, [0x8a3b2e, 0x66744e, 0x80603f, 0x52627f, 0xb5a687]), [SLOT.TOP2]: denim, [SLOT.TOP3]: shade(denim, 1.3), [SLOT.BOTTOM]: denim, [SLOT.SHOE]: 0x5a4128 });
    c[SLOT.HAT] = pick(rng, [0xb9a36a, 0x9c8450, 0xd4c79e]); c[SLOT.HAT2] = pick(rng, [0x7a2a26, 0x2c2c2e, 0x3f5236]);
  } else if (outfit.style === 'dress') {
    const dress = pick(rng, DRESSES);
    Object.assign(c, { [SLOT.TOP]: dress, [SLOT.BOTTOM]: dress, [SLOT.TOP2]: 0xb59245, [SLOT.SHOE]: pick(rng, [0x1b1a19, shade(dress, 0.6), 0x8a2a2a]) });
  } else if (outfit.style === 'punk') {
    Object.assign(c, { [SLOT.TOP]: pick(rng, [0x1d1e20, 0x46384c, 0x70292f]), [SLOT.TOP2]: 0x151516, [SLOT.TOP3]: 0xc9c6bf, [SLOT.BOTTOM]: pick(rng, [0x141417, 0x1e2330, 0x2a3a57]), [SLOT.SHOE]: 0x141312 });
  }
  // knee patches and seams only contrast on work and ripped trousers; elsewhere they read as stains
  const patched = outfit.style === 'work' || outfit.style === 'farmer' || outfit.style === 'punk';
  c[SLOT.BOTTOM2] = patched ? shade(c[SLOT.BOTTOM], 0.8) : c[SLOT.BOTTOM];
  if (outfit.hat === 'cap') { c[SLOT.HAT] = pick(rng, CAPS); c[SLOT.HAT2] = rng() < 0.6 ? c[SLOT.HAT] : pick(rng, [0xd9d6cf, ...CAPS]); }
  if (outfit.hat === 'beanie') { c[SLOT.HAT] = pick(rng, TOPS); c[SLOT.HAT2] = shade(c[SLOT.HAT], 0.75); }
  c[SLOT.GLASS] = outfit.glasses === 'dark' ? 0x0c0d10 : pick(rng, [0x17171a, 0x3b2a1c, 0x6f6a62]);

  const plain = outfit.style === 'casual' || outfit.style === 'jacket' || outfit.style === 'farmer';
  const r = rng();
  const pattern = !plain ? 0 : outfit.style === 'farmer' ? (r < 0.6 ? 2 : 0) : r < 0.12 ? 1 : r < 0.24 ? 2 : r < 0.3 ? 3 : 0;
  const open = (outfit.style === 'casual' && !pattern && rng() < 0.22) || outfit.style === 'jacket';
  const sleeveRoll = rng();
  const roll = rng() * rng();
  return {
    rig: g, outfit, colors: c, skin, hair,
    // only tops with sleeves of their own; vests, dresses and tank tops stay as modelled
    sleeves: !plain ? 'bare' : sleeveRoll < 0.45 ? 'long' : 'bare',
    pattern, patternColor: rng() < 0.5 ? shade(c[SLOT.TOP], 0.45) : pick(rng, [0xd9d6cf, 0x1d1e20, 0x8a3b2e, 0x22385a]),
    inner: open ? pick(rng, [0xd9d6cf, 0x2b2d31, 0x7f8285, 0x9e3a35, 0x22385a]) : null,
    belt: outfit.style !== 'beach' && outfit.style !== 'dress' && rng() < 0.65 ? pick(rng, [0x1b1512, 0x3d2816, 0x262626]) : null,
    stubble: !woman && rng() < 0.4 ? 0.4 + rng() * 0.6 : 0,
    lips: woman ? 1 : 0.4,
    girth: -0.007 + roll * 0.045,
    height: woman ? 0.89 + rng() * 0.08 : 0.945 + rng() * 0.09,
    width: (woman ? 0.93 : 0.99) + rng() * 0.09 + roll * 0.06,
    headScale: 0.9 + rng() * 0.05,
  };
}

// You: cap, tan duck-canvas work jacket with a reflective band, dark jeans, boots and gloves.
export const PLAYER_LOOK = {
  rig: 'm',
  outfit: { head: 'm_Casual_2', body: 'm_Casual_Hoodie', legs: 'm_Casual_2', feet: 'm_Worker', hat: 'cap', glasses: null, key: 'agent' },
  colors: {
    [SLOT.TOP]: 0x93602d, [SLOT.TOP2]: 0x35281c, [SLOT.TOP3]: 0x35281c,
    [SLOT.BOTTOM]: 0x222b3c, [SLOT.BOTTOM2]: 0x1a2130,
    [SLOT.SHOE]: 0x2e1d10, [SLOT.SHOE2]: 0x0f0c0a,
    [SLOT.HAT]: 0x17181b, [SLOT.HAT2]: 0xe09a1e,
    [SLOT.EXTRA]: 0x141517, [SLOT.JEWEL]: 0x9a958a,
  },
  skin: 0xc98d66, hair: 0x2b1d14,
  sleeves: 'long', gloves: 0x2e241b,
  pattern: 0, inner: null,
  belt: 0x241a12, band: 0xc9c7bb, collar: 1.505, zip: 0.85,
  stubble: 0.75, lips: 0.4,
  puff: { [SLOT.TOP]: 0.014, [SLOT.TOP2]: 0.014, [SLOT.TOP3]: 0.014, [SLOT.UPARM]: 0.012, [SLOT.FOREARM]: 0.01, [SLOT.HAND]: 0.003, [SLOT.SHOE]: 0.003, [SLOT.SHOE2]: 0.003, [SLOT.BOTTOM]: 0.004 },
  girth: 0.004, height: 1.0, width: 1.04, headScale: 0.92,
};

const ROUGH = {
  [SLOT.SKIN]: 0.62, [SLOT.SKIN2]: 0.55, [SLOT.UPARM]: 0.62, [SLOT.FOREARM]: 0.62, [SLOT.HAND]: 0.62, [SLOT.SHIN]: 0.62,
  [SLOT.HAIR]: 0.58, [SLOT.BROW]: 0.7, [SLOT.EYE]: 0.22, [SLOT.SHOE]: 0.72, [SLOT.SHOE2]: 0.8,
  [SLOT.HAT]: 0.78, [SLOT.GLASS]: 0.25, [SLOT.JEWEL]: 0.35, [SLOT.EXTRA]: 0.5,
};

const tmp = new THREE.Color();

// Write a look into a person's material. `outfit` supplies the models' own colours as fallback.
export function dress(material, look, outfit, rig) {
  const u = material.userData.uniforms;
  const set = (slot, color, rough = ROUGH[slot] ?? 0.9) => {
    const v = u.uPal.value[slot];
    tmp.set(color);
    v.set(tmp.r, tmp.g, tmp.b, rough);
  };
  for (let s = 0; s < u.uPal.value.length; s++) set(s, outfit.colors[s] || 0x777777);
  for (const [s, hex] of Object.entries(look.colors)) set(+s, hex);
  for (const s of [SLOT.SKIN, SLOT.UPARM, SLOT.FOREARM, SLOT.HAND, SLOT.SHIN]) set(s, look.skin);
  set(SLOT.SKIN2, shade(look.skin, 0.8));
  set(SLOT.HAIR, look.hair);
  set(SLOT.BROW, shade(look.hair, 0.8));
  set(SLOT.EYE, 0x241710);
  const top = look.colors[SLOT.TOP] ?? 0x777777;
  if (look.sleeves === 'long') { set(SLOT.UPARM, top, 0.92); set(SLOT.FOREARM, top, 0.92); }
  else if (look.sleeves === 'short') set(SLOT.UPARM, top, 0.92);
  if (look.gloves) set(SLOT.HAND, look.gloves, 0.75);
  if (look.shorts) set(SLOT.SHIN, look.skin);

  const info = outfit.info;
  u.uFace.value.set(info.eyeY, info.mouthY, info.mouthZ, look.lips);
  u.uEye.value.set(info.eyeX, info.eyeZ, info.browY, 0);
  u.uGirth.value = look.girth;
  u.uPuff.value.fill(0);
  for (const [s, p] of Object.entries(look.puff || {})) u.uPuff.value[+s] = p;
  const waist = rig.bind.Hips.y + (look.rig === 'w' ? 0.075 : 0.125);
  const rgbh = (target, hex, h) => { tmp.set(hex); target.set(tmp.r, tmp.g, tmp.b, h); };
  if (look.belt != null) rgbh(u.uBelt.value, look.belt, waist); else u.uBelt.value.set(0, 0, 0, 0);
  if (look.inner != null) rgbh(u.uInner.value, look.inner, 0.055); else u.uInner.value.set(0, 0, 0, 0);
  if (look.pattern) rgbh(u.uPattern.value, look.patternColor, look.pattern); else u.uPattern.value.set(0, 0, 0, 0);
  if (look.band != null) rgbh(u.uBand.value, look.band, 1.235); else u.uBand.value.set(0, 0, 0, 0);
  u.uCut.value.set(look.zip || 0, look.collar || 0, look.stubble || 0, waist);
}
