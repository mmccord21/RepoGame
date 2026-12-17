// Simple procedural boats (bow points +Z, waterline at y=0) and a wake decal.
import * as THREE from 'three';

const SPECS = {
  bass:     { length: 5.6, width: 2.2, deck: 0.55, cabin: false, pontoon: false },
  bowrider: { length: 6.4, width: 2.5, deck: 0.7,  cabin: false, pontoon: false },
  pontoon:  { length: 7.2, width: 2.6, deck: 0.75, cabin: false, pontoon: true },
  cruiser:  { length: 9.0, width: 3.0, deck: 0.95, cabin: true,  pontoon: false },
  patrol:   { length: 7.0, width: 2.6, deck: 0.8,  cabin: true,  pontoon: false },
};

const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, ...opts });

// Hull: a box whose front half tapers to a point.
function hullGeometry(L, W, H) {
  const shape = new THREE.Shape();
  const hw = W / 2, bowStart = L * 0.18;
  shape.moveTo(-hw, -L / 2);
  shape.lineTo(hw, -L / 2);
  shape.lineTo(hw, L / 2 - bowStart * 1.6);
  shape.quadraticCurveTo(hw * 0.75, L / 2 - bowStart * 0.3, 0, L / 2);
  shape.quadraticCurveTo(-hw * 0.75, L / 2 - bowStart * 0.3, -hw, L / 2 - bowStart * 1.6);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: H, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2 });
  g.rotateX(-Math.PI / 2);          // shape XY → XZ, extrude upward
  g.rotateY(Math.PI);               // keep the bow at +Z after the rotation
  g.translate(0, -0.35, 0);
  return g;
}

function nameTexture(name) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 48;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(0,0,0,0)'; ctx.fillRect(0, 0, 256, 48);
  ctx.font = 'bold 30px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#10161f'; ctx.fillText(name || '', 128, 26);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeBoat({ model = 'bass', color = 0xf2f2ee, name = '' } = {}) {
  const s = SPECS[model] || SPECS.bass;
  const g = new THREE.Group();
  const L = s.length, W = s.width;
  const white = mat(0xf2f2ee), trim = mat(color), dark = mat(0x1d2127, { roughness: 0.8 });

  if (s.pontoon) {
    for (const x of [-W * 0.32, W * 0.32]) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, L, 12), mat(0xb8bcc2, { metalness: 0.6, roughness: 0.35 }));
      tube.rotation.x = Math.PI / 2; tube.position.set(x, 0.05, 0);
      g.add(tube);
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(W, 0.12, L * 0.92), mat(0x6b5a45));
    deck.position.y = 0.45; g.add(deck);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(W, 0.6, L * 0.8), trim);
    rail.position.y = 0.82; rail.scale.set(1, 1, 1);
    const inner = new THREE.Mesh(new THREE.BoxGeometry(W - 0.12, 0.62, L * 0.8 - 0.12), dark);
    inner.position.y = 0.84;
    g.add(rail, inner);
  } else {
    const hull = new THREE.Mesh(hullGeometry(L, W, s.deck), white);
    g.add(hull);
    const stripe = new THREE.Mesh(hullGeometry(L * 1.005, W * 1.01, 0.16), trim);
    stripe.position.y = s.deck * 0.55;
    g.add(stripe);
    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(W * 0.75, 0.1, L * 0.45), dark);
    cockpit.position.set(0, s.deck - 0.28, -L * 0.12);
    g.add(cockpit);
  }

  if (s.cabin) {
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.9, L * 0.32), model === 'patrol' ? mat(0x1d2c52) : white);
    cabin.position.set(0, s.deck + 0.2, L * 0.08);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.35, L * 0.2), mat(0x223040, { metalness: 0.3, roughness: 0.15 }));
    glass.position.set(0, s.deck + 0.5, L * 0.1);
    g.add(cabin, glass);
  } else if (!s.pontoon) {
    const console_ = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.8, 0.6), trim);
    console_.position.set(0.25, s.deck, -L * 0.05);
    g.add(console_);
  }

  // Outboard motor
  const motor = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.9, 0.5), dark);
  motor.position.set(0, s.deck * 0.6, -L / 2 - 0.25);
  g.add(motor);

  // Name on the transom
  if (name) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.8, W * 0.15), new THREE.MeshBasicMaterial({ map: nameTexture(name), transparent: true }));
    plate.position.set(0, s.deck * 0.75, -L / 2 - 0.02);
    plate.rotation.y = Math.PI;
    g.add(plate);
  }

  g.userData.length = L;
  g.userData.width = W;
  if (model === 'patrol') {
    const red = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.15, 0.2), mat(0xff2a2a, { emissive: 0xff2a2a, emissiveIntensity: 0.1 }));
    const blue = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.15, 0.2), mat(0x2a5bff, { emissive: 0x2a5bff, emissiveIntensity: 0.1 }));
    red.position.set(-0.3, s.deck + 0.75, L * 0.08); blue.position.set(0.3, s.deck + 0.75, L * 0.08);
    g.add(red, blue);
    g.userData.lightsRed = [red];
    g.userData.lightsBlue = [blue];
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// A soft white V behind the boat; main.js scales and fades it with speed.
export function makeWake() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(38, 0); ctx.lineTo(64, 128); ctx.lineTo(0, 128); ctx.closePath(); ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false;                // narrow bright end at the stern
  const m = new THREE.Mesh(new THREE.PlaneGeometry(4, 14), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
  m.geometry.rotateX(-Math.PI / 2);
  m.geometry.translate(0, 0, -7);   // trails behind the stern
  m.visible = false;
  return m;
}
