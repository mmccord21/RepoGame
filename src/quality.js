// Graphics quality presets. Desktop defaults to High, phones/tablets to Low.
// sceneryDist: how near (m, to a block's middle) its railings, pickets, shrubs and the like are drawn.
// nightRich: lamps light the ground and walls, motion floods, contact shadows, headlight beams and the
// colour grade (the shading for these is added at load, so a switch up from Low shows after a reload).
const KEY = 'repogame.gfx.v1';

export const PRESETS = {
  low: {
    label: 'Low', pixelRatio: 0.75, shadows: false, shadowSize: 1024, shadowEvery: 4, bloom: false,
    peopleDist: 50, parked: 40, traffic: 4, viewDist: 300, treeDist: 30, lanterns: false, farTrees: false, sceneryDist: 70, nightRich: false,
  },
  medium: {
    label: 'Medium', pixelRatio: 1, shadows: true, shadowSize: 1024, shadowEvery: 3, bloom: true,
    peopleDist: 70, parked: 60, traffic: 8, viewDist: 420, treeDist: 50, lanterns: true, farTrees: true, sceneryDist: 100, nightRich: true,
  },
  high: {
    label: 'High', pixelRatio: 1.25, shadows: true, shadowSize: 2048, shadowEvery: 2, bloom: true,
    peopleDist: 90, parked: 85, traffic: 12, viewDist: 520, treeDist: 70, lanterns: true, farTrees: true, sceneryDist: 130, nightRich: true,
  },
  ultra: {
    label: 'Ultra', pixelRatio: 2, shadows: true, shadowSize: 4096, shadowEvery: 1, bloom: true,
    peopleDist: 140, parked: 85, traffic: 16, viewDist: 600, treeDist: 120, lanterns: true, farTrees: true, sceneryDist: 230, nightRich: true,
  },
};

export function isMobile() {
  return matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
}

export function loadGfx() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && PRESETS[s.preset]) return s;
  } catch (e) { /* ignore */ }
  return { preset: isMobile() ? 'low' : 'high', showFps: false };
}

export function saveGfx(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
}
