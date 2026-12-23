// The lettering on the back of your jacket: a thin skinned patch wrapped onto the jacket itself,
// so it bends with you. It's what the chase camera sees most.
import * as THREE from 'three';

const AREA = { x0: -0.128, x1: 0.128, y0: 1.255, y1: 1.43 };

function artwork() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 336;
  const g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineCap = 'round'; g.lineJoin = 'round';
  // a tow hook
  g.strokeStyle = '#f0a61f';
  g.lineWidth = 10; g.beginPath(); g.arc(256, 20, 13, 0, Math.PI * 2); g.stroke();   // eye
  g.lineWidth = 22;
  g.beginPath(); g.moveTo(256, 36); g.lineTo(256, 70); g.arc(228, 70, 28, 0, Math.PI * 1.25); g.stroke();
  // the lines stop short of the canvas edges: the jacket curves away there
  g.fillStyle = '#f4efe2';
  g.font = '900 80px "Arial Narrow", Impact, sans-serif';
  g.fillText('HOOK & HAUL', 256, 178, 420);
  g.fillStyle = '#f0a61f';
  g.fillRect(58, 232, 396, 10);
  g.font = '900 52px "Arial Narrow", Impact, sans-serif';
  g.fillText('RECOVERY AGENT', 256, 292, 400);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Returns (skeleton) => [mesh] for Character's `extra`. `piece` is the jacket, `push` how far
// the shader inflates it.
export function backPrint(rig, piece, push) {
  const COLS = 18, ROWS = 12;
  const hits = [];
  const P = piece.position, I = piece.index;
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) {
    const x = AREA.x1 - (c / COLS) * (AREA.x1 - AREA.x0), y = AREA.y1 - (r / ROWS) * (AREA.y1 - AREA.y0);
    let best = null;
    for (let t = 0; t < I.length; t += 3) {
      const i = I[t] * 3, j = I[t + 1] * 3, k = I[t + 2] * 3;
      const det = (P[j + 1] - P[k + 1]) * (P[i] - P[k]) + (P[k] - P[j]) * (P[i + 1] - P[k + 1]);
      if (Math.abs(det) < 1e-9) continue;
      const u = ((P[j + 1] - P[k + 1]) * (x - P[k]) + (P[k] - P[j]) * (y - P[k + 1])) / det;
      const v = ((P[k + 1] - P[i + 1]) * (x - P[k]) + (P[i] - P[k]) * (y - P[k + 1])) / det;
      const w = 1 - u - v;
      if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
      const z = u * P[i + 2] + v * P[j + 2] + w * P[k + 2];
      if (!best || z < best.z) best = { z, tri: [I[t], I[t + 1], I[t + 2]], bary: [u, v, w] };
    }
    hits.push(best ? { x, y, ...best } : null);
  }
  const position = [], normal = [], uv = [], skinIndex = [], skinWeight = [], index = [];
  const at = new Array(hits.length).fill(-1);
  hits.forEach((h, n) => {
    if (!h) return;
    const c = n % (COLS + 1), r = Math.floor(n / (COLS + 1));
    const blend = (arr, size, k) => h.tri.reduce((s, vi, m) => s + arr[vi * size + k] * h.bary[m], 0);
    const grow = push(piece.slot[h.tri[0]]);
    at[n] = position.length / 3;
    position.push(h.x + blend(piece.puff, 4, 0) * grow, h.y + blend(piece.puff, 4, 1) * grow, h.z + blend(piece.puff, 4, 2) * grow - 0.012);
    normal.push(blend(piece.normal, 3, 0), blend(piece.normal, 3, 1), blend(piece.normal, 3, 2));
    uv.push(c / COLS, 1 - r / ROWS);
    // blend the three corners' weights so the patch bends exactly as the cloth under it does
    const bones = new Map();
    h.tri.forEach((vi, m) => {
      for (let k = 0; k < 4; k++) {
        const weight = piece.skinWeight[vi * 4 + k] * h.bary[m];
        if (weight > 0) bones.set(piece.skinIndex[vi * 4 + k], (bones.get(piece.skinIndex[vi * 4 + k]) || 0) + weight);
      }
    });
    const top = [...bones].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = top.reduce((s, [, weight]) => s + weight, 0) || 1;
    for (let k = 0; k < 4; k++) { skinIndex.push(top[k]?.[0] ?? 0); skinWeight.push((top[k]?.[1] ?? 0) / total); }
  });
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const a = at[r * (COLS + 1) + c], b = at[r * (COLS + 1) + c + 1];
    const d = at[(r + 1) * (COLS + 1) + c], e = at[(r + 1) * (COLS + 1) + c + 1];
    if (a < 0 || b < 0 || d < 0 || e < 0) continue;
    index.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(skinIndex, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.25);
  const material = new THREE.MeshStandardMaterial({ map: artwork(), alphaTest: 0.45, roughness: 0.75, side: THREE.DoubleSide });
  return (skeleton) => {
    const mesh = new THREE.SkinnedMesh(g, material);
    mesh.bind(skeleton, rig.bindMatrix);
    mesh.boundingSphere = g.boundingSphere.clone();
    mesh.receiveShadow = true;
    return [mesh];
  };
}
