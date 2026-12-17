// Lake + Lakeside Marina north of town, and the Bayside Recovery dock across the water.
// Adds: a spur road, marina lot + office (a Place), three piers with 36 slips, animated water,
// walkable dock areas (for on-foot mode), boat colliders and the delivery zone for repo'd boats.
import * as THREE from 'three';

export const SHORE_Z = 340;          // water starts here (north of town)
const WATER_Y = 0.05;
export const DOCK_Y = 0.55;          // dock deck height above the water

export function buildLake(scene, world) {
  const lake = { slips: [], walkRects: [], boatColliders: [], water: { minX: -620, maxX: 620, minZ: SHORE_Z, maxZ: 980 } };
  const texLoader = new THREE.TextureLoader();
  const tex = (name, f, srgb) => {
    const t = texLoader.load(`/textures/${name}/${f}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const pbr = (name, tile, opts = {}) => {
    const m = new THREE.MeshStandardMaterial({ map: tex(name, 'diff', true), normalMap: tex(name, 'nor'), roughnessMap: tex(name, 'rough'), roughness: 1, ...opts });
    m.userData.worldUV = tile;   // baked with world-space UVs
    return m;
  };
  const box = new THREE.BoxGeometry(1, 1, 1);
  const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.scale.set(sx, sy, sz);
    m.castShadow = cast; m.receiveShadow = true;
    scene.add(m); return m;
  };
  const collide = (minX, maxX, minZ, maxZ) => world.colliders.push({ minX, maxX, minZ, maxZ });

  // --- clear trees out of the road gap
  for (let i = world.treeSpots.length - 1; i >= 0; i--) {
    const t = world.treeSpots[i];
    if (Math.abs(t.x) < 14 && t.z > world.B2 - 6) world.treeSpots.splice(i, 1);
  }

  // --- spur road: Cedar St continues north as Marina Rd
  const asphalt = pbr('asphalt_02', 8, { color: 0x8c8c8c });
  const roadFrom = world.edge, roadTo = 302;
  const road = new THREE.Mesh(new THREE.PlaneGeometry(14, roadTo - roadFrom), asphalt);
  road.rotation.x = -Math.PI / 2; road.position.set(0, 0.022, (roadFrom + roadTo) / 2); road.receiveShadow = true;
  scene.add(road);
  world.roads.push({ name: 'Marina Rd', axis: 'z', coord: 0, from: roadFrom, to: roadTo, width: 14, spur: true });

  // --- marina parking lot, office, boat ramp
  const lot = { minX: -70, maxX: 70, minZ: 302, maxZ: SHORE_Z };
  const lotMesh = new THREE.Mesh(new THREE.PlaneGeometry(lot.maxX - lot.minX, lot.maxZ - lot.minZ), pbr('asphalt_02', 8, { color: 0x777777 }));
  lotMesh.rotation.x = -Math.PI / 2; lotMesh.position.set(0, 0.03, (lot.minZ + lot.maxZ) / 2); lotMesh.receiveShadow = true;
  scene.add(lotMesh);
  const ox = 48, oz = 312;
  const office = add(box, new THREE.MeshStandardMaterial({ color: 0xe9e2cf, roughness: 0.85 }), ox, 2.6, oz, 18, 5.2, 12);
  add(box, new THREE.MeshStandardMaterial({ color: 0x2f4f6f, roughness: 0.6 }), ox, 5.5, oz, 19, 0.7, 13);
  collide(ox - 9, ox + 9, oz - 6, oz + 6);
  const sign = makeSign('LAKESIDE MARINA', '#1d4e6e');
  sign.position.set(ox, 4.2, oz - 6.06); sign.rotation.y = Math.PI; scene.add(sign);
  const parking = [];
  for (let k = 0; k < 10; k++) parking.push({ x: -60 + k * 6, z: 310, rot: 0 });
  for (let k = 0; k < 6; k++) parking.push({ x: -60 + k * 6, z: 326, rot: Math.PI });
  world.places.push({
    id: 'marina', name: 'Lakeside Marina', kind: 'marina', address: '1 Marina Rd', lot,
    door: { x: ox - 3, z: oz - 7 }, parking, open: [7, 19], witnesses: 2,
  });
  // ramp
  const ramp = add(box, new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.9 }), -50, -0.2, SHORE_Z + 4, 8, 0.3, 12, false);
  ramp.rotation.x = 0.06;

  // vehicles can't drive into the lake (on-foot ignores vehicleOnly colliders so you can walk onto the piers)
  world.colliders.push({ minX: -640, maxX: 640, minZ: SHORE_Z - 0.6, maxZ: SHORE_Z + 3, vehicleOnly: true });
  // --- shoreline: low stone edge
  add(box, new THREE.MeshStandardMaterial({ color: 0x6d675d, roughness: 0.95 }), 0, 0.15, SHORE_Z - 0.5, 1240, 0.5, 1.5, false);

  // --- water (animated procedural ripples; reflects the HDRI sky)
  const normals = makeWaterNormals();
  normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
  normals.repeat.set(60, 30);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1f4a5a, roughness: 0.06, metalness: 0.0, normalMap: normals, normalScale: new THREE.Vector2(0.35, 0.35),
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const W = lake.water;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(W.maxX - W.minX, W.maxZ - W.minZ), waterMat);
  water.rotation.x = -Math.PI / 2; water.position.set((W.minX + W.maxX) / 2, WATER_Y, (W.minZ + W.maxZ) / 2);
  water.receiveShadow = true;
  water.userData.keepUnbaked = true;
  scene.add(water);
  lake.waterMesh = water;

  // --- piers & slips
  const wood = pbr('weathered_plank_siding', 2, { color: 0xb59a7a });
  const piling = new THREE.MeshStandardMaterial({ color: 0x3e3329, roughness: 0.9 });
  const pileGeo = new THREE.CylinderGeometry(0.16, 0.18, 3.4, 8);
  const pier = (minX, maxX, minZ, maxZ) => {
    add(box, wood, (minX + maxX) / 2, DOCK_Y - 0.1, (minZ + maxZ) / 2, maxX - minX, 0.2, maxZ - minZ);
    lake.walkRects.push({ minX, maxX, minZ, maxZ });
    lake.boatColliders.push({ minX: minX - 0.2, maxX: maxX + 0.2, minZ: minZ - 0.2, maxZ: maxZ + 0.2 });
    // pilings at corners / every 6 m
    const long = maxZ - minZ > maxX - minX;
    const len = long ? maxZ - minZ : maxX - minX;
    for (let t = 0; t <= len; t += 6) {
      for (const side of [0, 1]) {
        const px = long ? (side ? maxX : minX) : minX + t, pz = long ? minZ + t : (side ? maxZ : minZ);
        add(pileGeo, piling, px, -0.3, pz);
      }
    }
  };
  const PIERS = [{ x: -32, letter: 'A' }, { x: 0, letter: 'B' }, { x: 32, letter: 'C' }];
  const PIER_LEN = 62, HALF = 1.3;
  // gangway from the lot to a shore walkway
  pier(-36, 36, SHORE_Z - 1, SHORE_Z + 2.5);
  for (const P of PIERS) {
    pier(P.x - HALF, P.x + HALF, SHORE_Z + 2.5, SHORE_Z + PIER_LEN);
    for (let k = 0; k < 6; k++) {
      const zc = SHORE_Z + 10 + k * 9;
      for (const side of [-1, 1]) {
        // finger pier between slips
        const fx0 = side < 0 ? P.x - 10 : P.x + HALF, fx1 = side < 0 ? P.x - HALF : P.x + 10;
        pier(fx0, fx1, zc + 4.5 - 0.6, zc + 4.5 + 0.6);
        const idx = lake.slips.length;
        lake.slips.push({
          id: `${P.letter}-${k * 2 + (side < 0 ? 1 : 2)}`, idx,
          x: P.x + side * 6.7, z: zc, rot: side < 0 ? Math.PI / 2 : -Math.PI / 2,   // bow toward the pier
          board: { x: P.x + side * (HALF - 0.3), z: zc },                          // where you step aboard from the pier
        });
      }
    }
  }

  // --- Bayside Recovery: a fenced dock on the far east shore where repo'd boats are delivered
  const rx = 260, rz = 520;
  const landMat = new THREE.MeshStandardMaterial({ color: 0x5b7a3a, roughness: 1 });
  const land = add(box, landMat, rx + 60, 0.1, rz, 100, 0.4, 120, false);
  lake.boatColliders.push({ minX: rx + 10, maxX: rx + 110, minZ: rz - 60, maxZ: rz + 60 });
  add(box, new THREE.MeshStandardMaterial({ color: 0x9a8a6a, roughness: 0.9 }), rx + 28, 2.5, rz, 14, 5, 18);
  const rsign = makeSign('BAYSIDE RECOVERY', '#7a2e1e');
  rsign.position.set(rx + 20.9, 4.3, rz); rsign.rotation.y = -Math.PI / 2; scene.add(rsign);
  pier(rx - 14, rx + 10, rz - 1.3, rz + 1.3);
  lake.recovery = { x: rx - 7, z: rz + 7, radius: 9, name: 'Bayside Recovery', dock: { x: rx - 2, z: rz } };
  const buoyMat = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.5, emissive: 0xff5500, emissiveIntensity: 0.15 });
  for (const [dx, dz] of [[-16, -9], [-16, 9], [0, 12], [0, -12]]) add(new THREE.SphereGeometry(0.45, 10, 8), buoyMat, rx + dx, 0.2, rz + dz);

  // lake bounds for boats (the shoreline and far edges)
  lake.inWater = (x, z) => z > SHORE_Z + 1 && z < W.maxZ - 20 && x > W.minX + 20 && x < W.maxX - 20;
  lake.onDock = (x, z) => lake.walkRects.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
  lake.update = (t) => { normals.offset.set(t * 0.012, t * 0.02); };
  lake.dockY = DOCK_Y; lake.waterY = WATER_Y; lake.shoreZ = SHORE_Z;
  return lake;
}

// Tileable ripple normal map from a few summed sine waves (no download needed).
function makeWaterNormals() {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const ctx = c.getContext('2d'), img = ctx.createImageData(N, N);
  const h = (x, y) => {
    const u = (x / N) * Math.PI * 2, v = (y / N) * Math.PI * 2;
    return Math.sin(u * 3 + v * 2) * 0.5 + Math.sin(u * 7 - v * 5) * 0.25 + Math.sin(u * 13 + v * 11) * 0.12 + Math.sin(-u * 5 + v * 17) * 0.1;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1);
    const nx = -dx * 2, ny = -dy * 2, nz = 1, l = Math.hypot(nx, ny, nz);
    const i = (y * N + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

function makeSign(text, bg) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 6; g.strokeRect(6, 6, 500, 116);
  g.fillStyle = '#fff'; g.font = 'bold 56px Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), new THREE.MeshBasicMaterial({ map: t }));
}
