// Procedural low-poly grid town: roads, houses, businesses, the impound lot, lighting.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const BLOCKS = 6;          // blocks per side
const BLOCK = 70;          // block size (m)
const RW = 14;             // road width
const PITCH = BLOCK + RW;  // distance between road centers
const NS_NAMES = ['Oak St', 'Maple St', 'Pine St', 'Cedar St', 'Birch St', 'Elm St', 'Walnut St'];
const EW_NAMES = ['1st Ave', '2nd Ave', '3rd Ave', '4th Ave', '5th Ave', '6th Ave', '7th Ave'];

const BUSINESSES = [
  { name: "Dusty's Tavern", kind: 'bar', color: 0x7a3b2e },
  { name: 'The Rusty Anchor', kind: 'bar', color: 0x3b4a6b },
  { name: 'Hendrix Auto Body', kind: 'work', color: 0x8a8f96 },
  { name: 'Tri-County Warehouse', kind: 'work', color: 0x9a8a6a },
  { name: 'Mercy Clinic', kind: 'work', color: 0xdfe6ea },
  { name: 'Valley Feed & Supply', kind: 'work', color: 0xa0522d },
  { name: 'Lakeview Apartments', kind: 'apartment', color: 0xc9b79c },
  { name: 'Pine Ridge Apartments', kind: 'apartment', color: 0x9fb39a },
  { name: 'Starlite Motel', kind: 'motel', color: 0xe8d36a },
  { name: 'Iron Works Gym', kind: 'gym', color: 0x4a4a4a },
  { name: "Rosie's Diner", kind: 'diner', color: 0xd9534f },
  { name: 'Quick Stop', kind: 'store', color: 0x2e8b57 },
  { name: 'Hometown Hardware', kind: 'store', color: 0xc0392b },
  { name: 'Sunrise Plastics', kind: 'work', color: 0x6a8caf },
];
const KIND_INFO = {
  bar: { open: [16, 2], witnesses: 4, height: 6 },
  work: { open: [7, 18], witnesses: 5, height: 8 },
  apartment: { open: [0, 24], witnesses: 2, height: 14 },
  motel: { open: [0, 24], witnesses: 1, height: 6 },
  gym: { open: [5, 22], witnesses: 3, height: 7 },
  diner: { open: [6, 21], witnesses: 3, height: 5 },
  store: { open: [6, 23], witnesses: 4, height: 6 },
};
// Which blocks (i = x index, j = z index) hold businesses (2 per block). Block (0,0) is the impound.
const COMMERCIAL = [[2, 0], [4, 1], [1, 2], [3, 2], [5, 3], [2, 4], [4, 5]];

// Residential blocks drawn with the detailed houses (scenery/, via sites/scenery.js) instead of the
// plain instanced boxes below. The showcase: both sides of 2nd Ave near the yard.
const RESTYLED_BLOCKS = new Set(['1,0', '1,1', '2,1']);
const RESTYLED_SETBACK = 9;   // m from the property line to the front wall (the old houses use 16)

const HOUSE_COLORS = [0xe8dcc0, 0xb7c9d6, 0xd6b7a0, 0xc2d1a8, 0xf0e6d2, 0xa8b5c2, 0xd9c27a, 0xc79a8a, 0x9bb0a0];
const ROOF_COLORS = [0x5a3d32, 0x3e4249, 0x6a3434, 0x55524a, 0x344050, 0x6b6660];

export function buildWorld(scene, rng) {
  const roadC = [];
  for (let i = 0; i <= BLOCKS; i++) roadC.push(-BLOCKS / 2 * PITCH + i * PITCH);
  const edge = roadC[BLOCKS] + RW / 2;   // outer edge of outer roads
  const half = edge + 24;
  const places = [], colliders = [], roads = [];
  const R = (a, b) => a + (b - a) * rng();
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];

  const lam = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });
  // CC0 PBR textures from Poly Haven / ambientCG (public/textures). Materials tagged with
  // userData.worldUV get world-space UVs (meters per tile) when the static scene is baked.
  const texLoader = new THREE.TextureLoader();
  const texCache = {};
  const texSet = (name) => {
    if (!texCache[name]) {
      const load = (f, srgb) => {
        const t = texLoader.load(`/textures/${name}/${f}.jpg`);
        t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        return t;
      };
      texCache[name] = { map: load('diff', true), normalMap: load('nor'), roughnessMap: load('rough') };
    }
    return texCache[name];
  };
  const pbr = (name, tile, opts = {}) => {
    const m = new THREE.MeshStandardMaterial({ ...texSet(name), roughness: 1, metalness: 0, ...opts });
    m.userData.worldUV = tile;
    return m;
  };
  // Same textures with a fixed repeat, for meshes that keep their own UVs (instanced houses/roofs).
  const pbrRepeat = (name, rx, ry, opts = {}) => {
    const src = texSet(name), rep = {};
    for (const [k, t] of Object.entries(src)) { const c = t.clone(); c.repeat.set(rx, ry); rep[k] = c; }
    if (opts.noColorMap) { delete rep.map; delete opts.noColorMap; }
    return new THREE.MeshStandardMaterial({ ...rep, roughness: 1, metalness: 0, ...opts });
  };
  const walkMat = pbr('concrete_pavement', 3, { color: 0xd8d8d2 });
  const driveMat = pbr('concrete_pavement', 3, { color: 0xbdbdb6 });
  const woodMat = pbr('weathered_plank_siding', 2.5, { color: 0xb08860 });
  const brickMat = pbr('red_brick', 3);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const addBox = (w, h, d, x, y, z, mat, opts = {}) => {
    const m = new THREE.Mesh(box, mat);
    m.scale.set(w, h, d); m.position.set(x, y, z);
    m.castShadow = opts.cast ?? true; m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  const collide = (minX, maxX, minZ, maxZ) => colliders.push({ minX, maxX, minZ, maxZ });

  // ---------- Ground & roads ----------
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(half * 2 + 600, half * 2 + 600), pbr('sparse_grass', 4, { color: 0x95c060 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  scene.add(ground);

  const asphalt = pbr('asphalt_02', 8, { color: 0x8c8c8c });
  const roadLen = edge * 2;
  for (let i = 0; i <= BLOCKS; i++) {
    const c = roadC[i];
    const ns = new THREE.Mesh(new THREE.PlaneGeometry(RW, roadLen), asphalt);
    ns.rotation.x = -Math.PI / 2; ns.position.set(c, 0.02, 0); ns.receiveShadow = true; scene.add(ns);
    roads.push({ name: NS_NAMES[i], axis: 'z', coord: c, from: -edge, to: edge, width: RW });
    const ew = new THREE.Mesh(new THREE.PlaneGeometry(roadLen, RW), asphalt);
    ew.rotation.x = -Math.PI / 2; ew.position.set(0, 0.021, c); ew.receiveShadow = true; scene.add(ew);
    roads.push({ name: EW_NAMES[i], axis: 'x', coord: c, from: -edge, to: edge, width: RW });
  }
  // dashed center lines (instanced), skipping intersections
  const dashes = [];
  for (const c of roadC) {
    for (let t = -edge; t < edge; t += 6) {
      const mid = t + 1.5;
      if (roadC.some((rc) => Math.abs(rc - mid) < RW / 2 + 1)) continue;
      dashes.push([c, mid, true], [mid, c, false]);
    }
  }
  const dashMesh = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial({ color: 0xc9a83a }), dashes.length);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  dashes.forEach(([x, z, alongZ], k) => {
    sc.set(alongZ ? 0.25 : 3, 0.02, alongZ ? 3 : 0.25);
    mtx.compose(pos.set(x, 0.035, z), q.identity(), sc);
    dashMesh.setMatrixAt(k, mtx);
  });
  scene.add(dashMesh);

  // sidewalks around each block (visual, drivable)
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const x0 = roadC[i] + RW / 2, z0 = roadC[j] + RW / 2, cx = x0 + BLOCK / 2, cz = z0 + BLOCK / 2;
    addBox(BLOCK, 0.08, 2, cx, 0.04, z0 + 1, walkMat, { cast: false });
    addBox(BLOCK, 0.08, 2, cx, 0.04, z0 + BLOCK - 1, walkMat, { cast: false });
    addBox(2, 0.08, BLOCK - 4, x0 + 1, 0.04, cz, walkMat, { cast: false });
    addBox(2, 0.08, BLOCK - 4, x0 + BLOCK - 1, 0.04, cz, walkMat, { cast: false });
  }

  // ---------- Instanced helpers for houses / trees ----------
  const houseBodies = [], roofs = [], windows = [], trees = [], houseLots = [];
  const wallLamps = [];   // porch/facade lantern mounts: {x, y, z, rot} (lantern faces +Z at rot 0)

  // Unit gable-roof prism: ridge along x, base at y=0, apex y=1, z in [-0.5,0.5]
  const prism = new THREE.BufferGeometry();
  const A = [-.5, 0, -.5], B = [-.5, 0, .5], C = [-.5, 1, 0], D = [.5, 0, -.5], E = [.5, 0, .5], F = [.5, 1, 0];
  prism.setAttribute('position', new THREE.Float32BufferAttribute([
    ...A, ...B, ...C, ...D, ...F, ...E, ...B, ...E, ...F, ...B, ...F, ...C, ...A, ...C, ...F, ...A, ...F, ...D,
  ], 3));
  prism.setAttribute('uv', new THREE.Float32BufferAttribute([
    0, 0, 1, 0, 0.5, 1, 0, 0, 0.5, 1, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0,
  ], 2));
  prism.computeVertexNormals();

  // ---------- Residential blocks ----------
  const comSet = new Set(COMMERCIAL.map(([i, j]) => `${i},${j}`));
  let pid = 0;
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    if ((i === 0 && j === 0) || comSet.has(`${i},${j}`)) continue;
    const bx0 = roadC[i] + RW / 2, bz0 = roadC[j] + RW / 2, zmid = bz0 + BLOCK / 2;
    for (const s of [1, -1]) {            // s=+1: front faces +z road; s=-1: faces -z road
      const frontZ = s > 0 ? bz0 + BLOCK : bz0;
      const roadIdx = s > 0 ? j + 1 : j;
      for (let k = 0; k < 4; k++) {
        const lx0 = bx0 + k * 17.5;
        const lot = { minX: lx0, maxX: lx0 + 17.5, minZ: Math.min(zmid, frontZ), maxZ: Math.max(zmid, frontZ) };
        const hw = R(9, 11), hd = R(9, 10.5), hh = R(3.6, 5.2);
        const restyled = RESTYLED_BLOCKS.has(`${i},${j}`);
        const hx = lx0 + 1.5 + hw / 2, hz = frontZ - s * ((restyled ? RESTYLED_SETBACK : 16) + hd / 2);
        // drawn the same way for both styles, so the random layout of the rest of town doesn't shift
        const body = { x: hx, z: hz, w: hw, d: hd, h: hh, color: pick(HOUSE_COLORS) };
        const roof = { x: hx, z: hz, y: hh, w: hw + 0.6, d: hd + 0.8, h: R(2, 3), color: pick(ROOF_COLORS) };
        if (!restyled) {
          houseBodies.push(body);
          roofs.push(roof);
          // front windows (two) + door
          const fz = hz + s * (hd / 2 + 0.03);
          windows.push({ x: hx - hw * 0.28, z: fz, y: hh * 0.55, w: 1.6, h: 1.1, s });
          windows.push({ x: hx + hw * 0.28, z: fz, y: hh * 0.55, w: 1.6, h: 1.1, s });
        }
        collide(hx - hw / 2, hx + hw / 2, hz - hd / 2, hz + hd / 2);
        if (!restyled) wallLamps.push({ x: hx + 1.1, y: 1.9, z: hz + s * (hd / 2), rot: s > 0 ? 0 : Math.PI });
        // driveway
        const dw = new THREE.Mesh(new THREE.PlaneGeometry(4, 15), driveMat);
        dw.rotation.x = -Math.PI / 2; dw.position.set(lx0 + 14.5, 0.05, frontZ - s * 8); dw.receiveShadow = true;
        scene.add(dw);
        // front walk
        addBox(1.4, 0.06, 15, hx, 0.05, frontZ - s * 8, walkMat, { cast: false });
        // trees
        if (rng() < 0.55) { const back = R(6, 9), tx = lx0 + 2.5, tz = frontZ - s * (restyled ? back / 2 : back); trees.push({ x: tx, z: tz, s: R(0.8, 1.3), small: restyled }); collide(tx - 0.5, tx + 0.5, tz - 0.5, tz + 0.5); }
        if (rng() < 0.6) { const tx = lx0 + R(3, 14), tz = zmid + s * R(2, 6), ts = R(0.9, 1.5); if (k % 2 === 0) trees.push({ x: tx, z: tz, s: ts }); } // same RNG use as before → same town layout
        const num = (i + 1) * 100 + k * 2 + (s > 0 ? 0 : 1);
        const street = EW_NAMES[roadIdx];
        if (restyled) houseLots.push({ placeId: `p${pid}`, block: `${i},${j}`, k, s, lx0, frontZ, hx, hz, w: hw, d: hd, number: String(num) });
        places.push({
          id: `p${pid++}`, name: `${num} ${street}`, kind: 'home', address: `${num} ${street}`, lot,
          door: { x: hx, z: frontZ - s * 1 },
          parking: [{ x: lx0 + 14.5, z: frontZ - s * 4, rot: s > 0 ? Math.PI : 0 }, { x: lx0 + 14.5, z: frontZ - s * 10.2, rot: s > 0 ? Math.PI : 0 }],
          open: [0, 24], witnesses: 0,
        });
      }
    }
    // back fence down the middle of the block
    addBox(BLOCK - 4, 1.4, 0.15, bx0 + BLOCK / 2, 0.7, zmid, woodMat);
    collide(bx0 + 2, bx0 + BLOCK - 2, zmid - 0.1, zmid + 0.1);
  }

  // ---------- Commercial blocks ----------
  const order = [...BUSINESSES];
  for (let k = order.length - 1; k > 0; k--) { const m = Math.floor(rng() * (k + 1)); [order[k], order[m]] = [order[m], order[k]]; }
  const lotMat = pbr('asphalt_02', 8, { color: 0x777777 });
  const stallMat = new THREE.MeshLambertMaterial({ color: 0xd0d0d0 });
  const signs = [];
  let bi = 0;
  for (const [i, j] of COMMERCIAL) {
    const bx0 = roadC[i] + RW / 2, bz0 = roadC[j] + RW / 2;
    for (const side of [-1, 1]) {          // -1: west half faces west road; +1: east half faces east road
      const biz = order[bi++];
      const info = KIND_INFO[biz.kind];
      const lot = side < 0 ? { minX: bx0, maxX: bx0 + 35, minZ: bz0, maxZ: bz0 + BLOCK } : { minX: bx0 + 35, maxX: bx0 + BLOCK, minZ: bz0, maxZ: bz0 + BLOCK };
      const frontX = side < 0 ? lot.minX : lot.maxX;
      const inward = -side;                // direction from road into lot (x)
      const cz = bz0 + BLOCK / 2;
      // parking surface
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(17, BLOCK - 4), lotMat);
      pl.rotation.x = -Math.PI / 2; pl.position.set(frontX + inward * 9.5, 0.04, cz); pl.receiveShadow = true; scene.add(pl);
      // building
      const bw = 15, bd = BLOCK - 14 - (biz.kind === 'bar' || biz.kind === 'diner' ? 18 : 0);
      const bh = info.height * R(0.85, 1.2);
      const bx = frontX + inward * (18.5 + bw / 2);
      const brick = ['bar', 'diner', 'store'].includes(biz.kind);
      const body = addBox(bw, bh, bd, bx, bh / 2, cz, brick ? brickMat : new THREE.MeshStandardMaterial({ color: biz.color, roughness: 0.85 }));
      collide(bx - bw / 2, bx + bw / 2, cz - bd / 2, cz + bd / 2);
      for (const dz of [-2.4, 2.4]) wallLamps.push({ x: bx - inward * (bw / 2), y: 2.4, z: cz + dz, rot: -inward * Math.PI / 2 });
      addBox(bw + 0.6, 0.6, bd + 0.6, bx, bh + 0.3, cz, lam(0x2b2b2b));
      // window strips per floor on the front face
      const floors = Math.max(1, Math.floor(bh / 3.4));
      for (let f = 0; f < floors; f++) {
        windows.push({ x: bx - inward * (bw / 2 + 0.03), z: cz, y: 1.8 + f * 3.4, w: bd * 0.8, h: 1.2, sx: -inward });
      }
      // sign
      const sign = makeSign(biz.name, biz.color);
      sign.position.set(bx - inward * (bw / 2 + 0.06), Math.min(bh - 1.2, 6), cz);
      sign.rotation.y = inward > 0 ? -Math.PI / 2 : Math.PI / 2;
      scene.add(sign);
      // roadside pole sign
      const pole = makeSign(biz.name, biz.color, 0.6);
      pole.position.set(frontX + inward * 2.5, 5, cz - 26);
      pole.rotation.y = inward > 0 ? -Math.PI / 2 : Math.PI / 2;
      scene.add(pole);
      const back = makeSign(biz.name, biz.color, 0.6);
      back.position.copy(pole.position); back.rotation.y = pole.rotation.y + Math.PI; scene.add(back);
      addBox(0.3, 4, 0.3, frontX + inward * 2.5, 2, cz - 26, lam(0x555555));
      collide(frontX + inward * 2.5 - 0.3, frontX + inward * 2.5 + 0.3, cz - 26.3, cz - 25.7);
      // parking stalls along the lot, nose toward building
      const parking = [];
      const sx = frontX + inward * 12;
      for (let z = bz0 + 8; z <= bz0 + BLOCK - 8; z += 3.4) {
        if (Math.abs(z - cz) < 3) continue;   // leave the middle aisle by the door
        parking.push({ x: sx, z, rot: inward > 0 ? Math.PI / 2 : -Math.PI / 2 });
      }
      for (let z = bz0 + 6.3; z <= bz0 + BLOCK - 6; z += 3.4) {
        addBox(5.4, 0.02, 0.12, sx, 0.06, z, stallMat, { cast: false });
      }
      const street = NS_NAMES[side < 0 ? i : i + 1];
      const num = (j + 1) * 100 + 10 + Math.floor(rng() * 40) * 2 + (side < 0 ? 1 : 0);
      places.push({
        id: `p${pid++}`, name: biz.name, kind: biz.kind, address: `${num} ${street}`, lot,
        door: { x: frontX + inward * 1, z: cz },
        parking, open: info.open, witnesses: info.witnesses,
      });
      signs.push(sign);
    }
  }

  // ---------- Impound lot (block 0,0) ----------
  {
    const bx0 = roadC[0] + RW / 2, bz0 = roadC[0] + RW / 2, bx1 = bx0 + BLOCK, bz1 = bz0 + BLOCK;
    const cz = (bz0 + bz1) / 2;
    const gravel = new THREE.Mesh(new THREE.PlaneGeometry(BLOCK - 2, BLOCK - 2), pbr('gravel_road', 4));
    gravel.rotation.x = -Math.PI / 2; gravel.position.set((bx0 + bx1) / 2, 0.04, cz); gravel.receiveShadow = true; scene.add(gravel);
    const fenceMat = new THREE.MeshLambertMaterial({ color: 0xb8bcc0, transparent: true, opacity: 0.55 });
    const postMat = lam(0x777b80);
    const fence = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const m = addBox(x1 === x0 ? 0.1 : len, 2.4, x1 === x0 ? len : 0.1, (x0 + x1) / 2, 1.2, (z0 + z1) / 2, fenceMat, { cast: false });
      collide(Math.min(x0, x1) - 0.15, Math.max(x0, x1) + 0.15, Math.min(z0, z1) - 0.15, Math.max(z0, z1) + 0.15);
      for (let t = 0; t <= len; t += 4) addBox(0.15, 2.6, 0.15, x0 + (x1 - x0) * t / len, 1.3, z0 + (z1 - z0) * t / len, postMat);
      return m;
    };
    const gate = 16;
    fence(bx0 + 1, bz0 + 1, bx1 - 1, bz0 + 1);
    fence(bx0 + 1, bz1 - 1, bx1 - 1, bz1 - 1);
    fence(bx0 + 1, bz0 + 1, bx0 + 1, bz1 - 1);
    fence(bx1 - 1, bz0 + 1, bx1 - 1, cz - gate / 2);
    fence(bx1 - 1, cz + gate / 2, bx1 - 1, bz1 - 1);
    // office
    const ox = bx0 + 12, oz = bz0 + 14;
    addBox(14, 4.5, 10, ox, 2.25, oz, lam(0xd9c79a));
    addBox(14.6, 0.5, 10.6, ox, 4.7, oz, lam(0x3a3a3a));
    collide(ox - 7, ox + 7, oz - 5, oz + 5);
    windows.push({ x: ox + 7.03, z: oz, y: 2, w: 6, h: 1.2, sx: 1 });
    const sign = makeSign("Big Rick's Towing & Impound", 0xf2b134, 1, '#1a1408');
    sign.position.set(bx1 + 0.3, 4.2, cz - gate / 2 - 6); sign.rotation.y = Math.PI / 2; scene.add(sign);
    const sign2 = makeSign("Big Rick's Towing & Impound", 0xf2b134, 1, '#1a1408');
    sign2.position.set(bx1 - 0.1, 4.2, cz - gate / 2 - 6); sign2.rotation.y = -Math.PI / 2; scene.add(sign2);
    addBox(0.3, 3.6, 0.3, bx1 - 0.2, 1.8, cz - gate / 2 - 9, postMat);
    addBox(0.3, 3.6, 0.3, bx1 - 0.2, 1.8, cz - gate / 2 - 3, postMat);
    const parking = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
      parking.push({ x: bx0 + 30 + c * 7, z: bz0 + 8 + r * (r === 2 ? 25 : 12) + (r === 2 ? 30 : 0), rot: 0 });
    }
    // two neat rows: south-west and north-west (away from the gate aisle)
    parking.length = 0;
    for (let c = 0; c < 5; c++) parking.push({ x: bx0 + 26 + c * 6.5, z: bz0 + 6, rot: 0 });
    for (let c = 0; c < 5; c++) parking.push({ x: bx0 + 26 + c * 6.5, z: bz1 - 6, rot: Math.PI });
    for (let r = 0; r < 4; r++) parking.push({ x: bx0 + 6, z: bz0 + 26 + r * 9, rot: Math.PI / 2 });
    places.push({
      id: `p${pid++}`, name: "Big Rick's Towing & Impound", kind: 'impound', address: `100 ${NS_NAMES[1]}`,
      lot: { minX: bx0, maxX: bx1, minZ: bz0, maxZ: bz1 },
      door: { x: bx1 - 4, z: cz }, parking, open: [0, 24], witnesses: 0,
    });
    var spawn = { x: roadC[1] + 3.5, z: cz + 14, rot: 0 };
  }

  // ---------- Outer boundary ----------
  const B2 = edge + 6;
  // north edge has a gap where Cedar St (x = 0) continues out to the lake and marina
  collide(-B2 - 10, -9, B2, B2 + 10); collide(9, B2 + 10, B2, B2 + 10);
  collide(-B2 - 10, B2 + 10, -B2 - 10, -B2);
  collide(B2, B2 + 10, -B2 - 10, B2 + 10);
  collide(-B2 - 10, -B2, -B2 - 10, B2 + 10);
  for (let t = -B2; t <= B2; t += 9) {
    for (const [x, z] of [[t, B2 + 3], [t, -B2 - 3], [B2 + 3, t], [-B2 - 3, t]]) trees.push({ x: x + R(-2, 2), z: z + R(-2, 2), s: R(1.2, 1.9), far: true });
  }
  // distant hills
  const hillMat = lam(0x4f6b34);
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2, d = half + R(140, 240);
    const hill = new THREE.Mesh(new THREE.ConeGeometry(R(70, 130), R(30, 70), 7), hillMat);
    hill.position.set(Math.cos(a) * d, 0, Math.sin(a) * d);
    scene.add(hill);
  }
  // water tower
  {
    const wx = roadC[6] - PITCH / 2, wz = roadC[0] - 18;
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) addBox(0.5, 22, 0.5, wx + dx, 11, wz + dz, lam(0x8a8f96));
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 7, 12), lam(0xbfc6cc));
    tank.position.set(wx, 25, wz); scene.add(tank);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(6.3, 3, 12), lam(0x9aa3ab));
    cap.position.set(wx, 30, wz); scene.add(cap);
  }

  // ---------- Build instanced meshes ----------
  const col = new THREE.Color();
  const bodyMesh = new THREE.InstancedMesh(box, pbrRepeat('weathered_plank_siding', 3, 1.5, { noColorMap: true, normalScale: new THREE.Vector2(1.5, 1.5) }), houseBodies.length);
  houseBodies.forEach((h, k) => {
    mtx.compose(pos.set(h.x, h.h / 2, h.z), q.identity(), sc.set(h.w, h.h, h.d));
    bodyMesh.setMatrixAt(k, mtx); bodyMesh.setColorAt(k, col.setHex(h.color));
  });
  bodyMesh.castShadow = true; bodyMesh.receiveShadow = true; scene.add(bodyMesh);
  const roofMat = pbrRepeat('roof', 4, 3, { side: THREE.DoubleSide, noColorMap: true, normalScale: new THREE.Vector2(1.2, 1.2) });
  const roofMesh = new THREE.InstancedMesh(prism, roofMat, roofs.length);
  roofs.forEach((r, k) => {
    mtx.compose(pos.set(r.x, r.y, r.z), q.identity(), sc.set(r.w, r.h, r.d));
    roofMesh.setMatrixAt(k, mtx); roofMesh.setColorAt(k, col.setHex(r.color));
  });
  roofMesh.castShadow = true; scene.add(roofMesh);

  const windowMat = new THREE.MeshLambertMaterial({ color: 0x2a3a4a, emissive: 0xffd27a, emissiveIntensity: 0 });
  const winMesh = new THREE.InstancedMesh(box, windowMat, windows.length);
  windows.forEach((w, k) => {
    if (w.sx !== undefined) {
      // faces along x: width runs along z
      mtx.compose(pos.set(w.x, w.y, w.z), q.identity(), sc.set(0.08, w.h, w.w));
    } else {
      mtx.compose(pos.set(w.x, w.y, w.z), q.identity(), sc.set(w.w, w.h, 0.08));
    }
    winMesh.setMatrixAt(k, mtx);
  });
  scene.add(winMesh);

  const trunkMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 1, 6), lam(0x5a4030), trees.length);
  const leafMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), trees.length);
  const leafCols = [0x3f6b2a, 0x4d7f33, 0x355e25, 0x5a8a3a];
  trees.forEach((t, k) => {
    mtx.compose(pos.set(t.x, 1.4 * t.s, t.z), q.identity(), sc.set(t.s, 2.8 * t.s, t.s));
    trunkMesh.setMatrixAt(k, mtx);
    mtx.compose(pos.set(t.x, 3.8 * t.s, t.z), q.setFromEuler(new THREE.Euler(0, rng() * 3, 0)), sc.set(2.4 * t.s, 2.6 * t.s, 2.4 * t.s));
    leafMesh.setMatrixAt(k, mtx); leafMesh.setColorAt(k, col.setHex(pick(leafCols)));
  });
  trunkMesh.castShadow = true; leafMesh.castShadow = true;
  scene.add(trunkMesh, leafMesh);

  // Streetlights at intersection corners
  const lampPos = [];
  for (const x of roadC) for (const z of roadC) lampPos.push([x + RW / 2 + 0.8, z + RW / 2 + 0.8]);
  // Cobra-head streetlights: tapered galvanized pole, curved arm reaching over the road, head + lens.
  // Built once in local space (arm toward +Z), then instanced. Corner lamps aim into the intersection;
  // extra mid-block lamps line the N–S streets (those sidewalks have no driveways).
  const lamps = lampPos.map(([x, z]) => ({ x, z, dir: Math.atan2(-1, -1) }));
  for (const c of roadC) for (let j = 0; j < BLOCKS; j++) {
    lamps.push({ x: c + RW / 2 + 0.8, z: roadC[j] + PITCH / 2, dir: -Math.PI / 2 });
  }
  const ARM = 2.6, TOP = 8.2;
  const armCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, TOP - 0.6, 0), new THREE.Vector3(0, TOP + 0.35, 0.3), new THREE.Vector3(0, TOP, ARM));
  const poleParts = [
    new THREE.CylinderGeometry(0.075, 0.12, TOP - 0.5, 10).translate(0, (TOP - 0.5) / 2, 0),
    new THREE.CylinderGeometry(0.2, 0.24, 0.5, 10).translate(0, 0.25, 0),            // base collar
    new THREE.TubeGeometry(armCurve, 16, 0.055, 8),
    new THREE.SphereGeometry(0.08, 8, 6).translate(0, TOP - 0.55, 0),
  ];
  const headGeo = new THREE.SphereGeometry(0.5, 12, 8).scale(0.62, 0.22, 1).translate(0, TOP + 0.02, ARM + 0.25);
  const poleGeo = mergeGeometries(poleParts.map((g) => g.index ? g.toNonIndexed() : g).map((g) => { for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n); return g; }), false);
  const metal = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.75, roughness: 0.45 });
  const poleMesh = new THREE.InstancedMesh(poleGeo, metal, lamps.length);
  const headShell = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ color: 0x6d7378, metalness: 0.6, roughness: 0.5 }), lamps.length);
  const headMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.3 });
  const headMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.04, 0.6).translate(0, TOP - 0.1, ARM + 0.25), headMat, lamps.length);
  const glowCanvas = document.createElement('canvas'); glowCanvas.width = glowCanvas.height = 128;
  { const g = glowCanvas.getContext('2d'), grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.45, 'rgba(255,255,255,0.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128); }
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, map: new THREE.CanvasTexture(glowCanvas), transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending });
  const glowMesh = new THREE.InstancedMesh(new THREE.CircleGeometry(9, 24), glowMat, lamps.length);
  const yAxis = new THREE.Vector3(0, 1, 0);
  lamps.forEach(({ x, z, dir }, k) => {
    mtx.compose(pos.set(x, 0, z), q.setFromAxisAngle(yAxis, dir), sc.set(1, 1, 1));
    poleMesh.setMatrixAt(k, mtx); headShell.setMatrixAt(k, mtx); headMesh.setMatrixAt(k, mtx);
    const gx = x + Math.sin(dir) * (ARM + 0.25), gz = z + Math.cos(dir) * (ARM + 0.25);
    mtx.compose(pos.set(gx, 0.07, gz), q.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), sc.set(1, 1, 1)); glowMesh.setMatrixAt(k, mtx);
    collide(x - 0.2, x + 0.2, z - 0.2, z + 0.2);
  });
  poleMesh.castShadow = true; headShell.castShadow = true;
  scene.add(poleMesh, headShell, headMesh, glowMesh);

  // ---------- Lighting ----------
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc2 = sun.shadow.camera;
  sc2.left = -90; sc2.right = 90; sc2.top = 90; sc2.bottom = -90; sc2.near = 1; sc2.far = 500;
  sun.shadow.bias = -0.0008;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x3a4a2a, 1);
  scene.add(hemi);
  scene.fog = new THREE.Fog(0x9fd0f0, 180, 520);
  scene.background = new THREE.Color(0x9fd0f0);
  let follow = { x: 0, z: 0 };

  // keyframes: [hour, sky, sunColor, sunIntensity, hemiIntensity, night(0..1)]
  const KEYS = [
    [0, 0x0b1222, 0x8fa8ff, 0.35, 0.55, 1],
    [5, 0x101a30, 0x8fa8ff, 0.3, 0.55, 1],
    [6.3, 0xe39a6e, 0xffb070, 0.9, 0.75, 0.4],
    [8, 0xc2d4e2, 0xfff4e0, 2.2, 1.1, 0],
    [16.5, 0xc2d4e2, 0xfff4e0, 2.2, 1.1, 0],
    [18.6, 0xec8a52, 0xff9a50, 1.0, 0.8, 0.35],
    [20, 0x141c34, 0x8fa8ff, 0.35, 0.55, 1],
    [24, 0x0b1222, 0x8fa8ff, 0.35, 0.55, 1],
  ];
  const ca = new THREE.Color(), cb = new THREE.Color();
  const skyColor = new THREE.Color();
  let nightAmt = 0;
  function setTimeOfDay(h) {
    h = ((h % 24) + 24) % 24;
    let k = 0;
    while (k < KEYS.length - 2 && KEYS[k + 1][0] <= h) k++;
    const a = KEYS[k], b = KEYS[k + 1];
    const t = (h - a[0]) / (b[0] - a[0]);
    skyColor.copy(ca.setHex(a[1]).lerp(cb.setHex(b[1]), t));
    if (!scene.background || scene.background.isColor) scene.background = skyColor;
    scene.fog.color.copy(skyColor);
    sun.color.copy(ca.setHex(a[2]).lerp(cb.setHex(b[2]), t));
    sun.intensity = a[3] + (b[3] - a[3]) * t;
    hemi.intensity = a[4] + (b[4] - a[4]) * t;
    const night = a[5] + (b[5] - a[5]) * t;
    nightAmt = night;
    hemi.color.setHex(0xbfd8ff).lerp(ca.setHex(0x5a6a9a), night);
    hemi.groundColor.setHex(0x3a4a2a).lerp(ca.setHex(0x1a2030), night);
    // sun (or moon) direction
    const dayT = (h - 6) / 12;
    const isDay = h >= 5.5 && h <= 18.8;
    const ang = isDay ? dayT * Math.PI : ((h + 6) % 24) / 12 * Math.PI;
    const elev = Math.max(0.25, Math.sin(Math.max(0.05, Math.min(Math.PI - 0.05, ang))));
    sun.position.set(follow.x + Math.cos(ang) * 120, elev * 160, follow.z + 60);
    sun.target.position.set(follow.x, 0, follow.z);
    windowMat.emissiveIntensity = night * 0.55;
    headMat.emissiveIntensity = night * 2;
    glowMat.opacity = night * 0.35;
    scene.fog.near = 140 - night * 40; scene.fog.far = 520 - night * 180;
  }

  // ---------- Queries ----------
  function placeAt(x, z) {
    for (const p of places) {
      const l = p.lot;
      if (x >= l.minX && x <= l.maxX && z >= l.minZ && z <= l.maxZ) return p;
    }
    return null;
  }
  function streetNameAt(x, z) {
    let ns = null, ew = null;
    for (let i = 0; i <= BLOCKS; i++) {
      if (Math.abs(x - roadC[i]) < RW / 2 + 1) ns = NS_NAMES[i];
      if (Math.abs(z - roadC[i]) < RW / 2 + 1) ew = EW_NAMES[i];
    }
    if (ns && ew) return `${ns} & ${ew}`;
    if (ns || ew) return ns || ew;
    const p = placeAt(x, z);
    return p ? p.name : '';
  }

  return {
    half, places, roads, colliders, spawn, edge, B2, roadC, houseLots,
    get night() { return nightAmt; },
    wallLamps, sun,
    treeSpots: trees, treeMeshes: [trunkMesh, leafMesh],
    streetNameAt, placeAt, setTimeOfDay,
    follow(x, z) { follow = { x, z }; },
  };
}

function makeSign(text, color, scale = 1, textColor = '#ffffff') {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#' + new THREE.Color(color).multiplyScalar(0.7).getHexString();
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 6; ctx.strokeRect(6, 6, 500, 116);
  ctx.fillStyle = textColor;
  let size = 64;
  ctx.font = `bold ${size}px Segoe UI, sans-serif`;
  while (ctx.measureText(text).width > 470 && size > 20) { size -= 2; ctx.font = `bold ${size}px Segoe UI, sans-serif`; }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(10 * scale, 2.5 * scale), mat);
  return m;
}
