// Lettering: one texture for every sign, house number and street name in town, so all of it is one
// draw call. Cells are painted the first time they're asked for.
import * as THREE from 'three';

const FONT = 'Segoe UI, Arial, sans-serif';
const SERIF = 'Georgia, Times New Roman, serif';

export class SignAtlas {
  constructor(size = 2048) {
    this.c = document.createElement('canvas');
    this.c.width = this.c.height = size;
    this.g = this.c.getContext('2d');
    this.cells = new Map();
    this.x = 0; this.y = 0; this.row = 0;
    this.texture = new THREE.CanvasTexture(this.c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  cell(key, w, h, draw) {
    if (this.cells.has(key)) return key;
    const pad = 4, size = this.c.width;
    if (this.x + w > size) { this.x = 0; this.y += this.row + pad; this.row = 0; }
    if (this.y + h > size) { console.warn('Sign atlas is full:', key); return key; }
    const g = this.g;
    g.save();
    g.translate(this.x, this.y);
    g.beginPath(); g.rect(0, 0, w, h); g.clip();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    draw(g, w, h);
    g.restore();
    this.cells.set(key, [this.x, this.y, w, h]);
    this.x += w + pad;
    this.row = Math.max(this.row, h);
    this.texture.needsUpdate = true;
    return key;
  }

  // texture coordinates of a cell's corners: bottom-left, bottom-right, top-right, top-left
  uvs(key) {
    const [x, y, w, h] = this.cells.get(key) || [0, 0, 1, 1];
    const s = this.c.width;
    const u0 = x / s, u1 = (x + w) / s, v1 = 1 - y / s, v0 = 1 - (y + h) / s;
    return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  }

  // Text that shrinks to fit the cell.
  fit(g, text, x, y, maxW, size, { font = FONT, weight = 'bold' } = {}) {
    let s = size;
    g.font = `${weight} ${s}px ${font}`;
    while (g.measureText(text).width > maxW && s > 10) { s -= 2; g.font = `${weight} ${s}px ${font}`; }
    g.fillText(text, x, y);
  }

  // A house or room number plate.
  number(text) {
    return this.cell(`n:${text}`, 96, 48, (g, w, h) => {
      g.fillStyle = '#22252a'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; this.fit(g, text, w / 2, h / 2 + 2, w - 10, 34);
    });
  }

  street(text) {
    return this.cell(`s:${text}`, 256, 72, (g, w, h) => {
      g.fillStyle = '#1f6b45'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeRect(5, 5, w - 10, h - 10);
      g.fillStyle = '#fff'; this.fit(g, text, w / 2, h / 2 + 3, w - 30, 40);
    });
  }

  stop() {
    return this.cell('stop', 128, 128, (g) => {
      g.fillStyle = '#b3261e'; g.fillRect(0, 0, 128, 128);
      g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath();
      for (let k = 0; k < 8; k++) { const a = (k + 0.5) * Math.PI / 4; g.lineTo(64 + Math.cos(a) * 57, 64 + Math.sin(a) * 57); }
      g.closePath(); g.stroke();
      g.fillStyle = '#fff'; g.font = `bold 40px ${FONT}`; g.fillText('STOP', 64, 66);
    });
  }

  // A shop's main sign. style: { bg, fg, border, serif, sub }
  board(name, style, w = 512, h = 128) {
    const { bg = '#333', fg = '#fff', border = 'rgba(255,255,255,0.7)', serif = false, sub = '' } = style;
    return this.cell(`b:${name}:${w}x${h}`, w, h, (g) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.strokeStyle = border; g.lineWidth = 5; g.strokeRect(7, 7, w - 14, h - 14);
      g.fillStyle = fg;
      this.fit(g, name, w / 2, sub ? h * 0.41 : h / 2 + 3, w - 40, sub ? h * 0.46 : h * 0.54, { font: serif ? SERIF : FONT });
      if (sub) this.fit(g, sub, w / 2, h * 0.76, w - 60, h * 0.19, { weight: '600' });
    });
  }

  // Small wording with a solid background (OPEN, VACANCY, ...).
  tag(text, { bg = '#111', fg = '#fff' } = {}, w = 160, h = 64) {
    return this.cell(`t:${text}:${bg}:${fg}`, w, h, (g) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = fg; this.fit(g, text, w / 2, h / 2 + 3, w - 14, h * 0.66);
    });
  }
}

// A flat label centred at (x, y, z) in the builder's current frame, facing `rot` (0 = +z).
// glow: how brightly it stays lit after dark (0 = not lit).
export function label(b, atlas, key, x, y, z, rot, w, h, glow = 0) {
  const cx = Math.cos(rot) * w / 2, cz = -Math.sin(rot) * w / 2;
  b.quad('sign', [x - cx, y - h / 2, z - cz], [x + cx, y - h / 2, z + cz], [x + cx, y + h / 2, z + cz], [x - cx, y + h / 2, z - cz],
    0xffffff, { uvs: atlas.uvs(key), glow: [glow, glow, glow, 0] });
}
