// Draws the town you're in: ground, roads, sidewalks, driveways, the yard fence, the country round
// the edge, its landmark, trees, streetlights and lighting. The layout itself (lots, colliders,
// places) is layoutTown() in towns.js; the buildings are drawn by sites/scenery.js from the
// houseLots, shops and yard records.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { layoutTown, RW } from './towns.js';
import { mulberry32 } from './game.js';
import { addLight, moonDirection, usingLightMap } from './nightlights.js';

// A smooth, irregular ridge: rx long, rz deep, h high. `rim` is its outline on the ground.
function ridge(rx, rz, h, phase) {
  const NR = 8, NS = 56, pos = [], index = [], rim = [];
  for (let i = 0; i <= NR; i++) {
    const u = i / NR;
    for (let j = 0; j < NS; j++) {
      const t = (j / NS) * Math.PI * 2;
      const wob = 1 + 0.14 * Math.sin(3 * t + phase) + 0.08 * Math.sin(5 * t + phase * 2.3);
      const x = Math.cos(t) * u * rx * wob, z = Math.sin(t) * u * rz * wob;
      const summits = 0.8 + 0.2 * Math.sin(x * 0.028 + phase * 3) * Math.cos(z * 0.04 + phase);
      pos.push(x, h * 0.5 * (1 + Math.cos(Math.PI * u)) * summits - 0.6, z);
      if (i === NR) rim.push([x, z]);
    }
  }
  for (let i = 0; i < NR; i++) {
    for (let j = 0; j < NS; j++) {
      const a = i * NS + j, b = i * NS + ((j + 1) % NS);
      index.push(a, b, a + NS, b, b + NS, a + NS);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, rim };
}

function canvasTexture(draw, size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Tree crowns seen from far off, tiling seamlessly.
const canopyTexture = () => canvasTexture((g) => {
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#3b5233';
  g.fillRect(0, 0, 256, 256);
  const shades = ['#2f452a', '#354c2e', '#425a37', '#4b623b', '#3a4f30'];
  for (let i = 0; i < 1100; i++) {
    const x = rnd() * 256, y = rnd() * 256, r = 3 + rnd() * 5;
    g.fillStyle = shades[Math.floor(rnd() * shades.length)];
    for (const dx of [-256, 0, 256]) {
      for (const dy of [-256, 0, 256]) { g.beginPath(); g.arc(x + dx, y + dy, r, 0, Math.PI * 2); g.fill(); }
    }
  }
});

// Plough furrows: pale stripes the field's colour tints.
const furrowTexture = () => canvasTexture((g) => {
  g.fillStyle = '#e6e6e6';
  g.fillRect(0, 0, 256, 256);
  let s = 11;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let x = 0; x < 256; x += 32) { g.fillStyle = '#b4b4b4'; g.fillRect(x, 0, 13, 256); }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(80,80,80,0.22)';
    g.fillRect(rnd() * 256, rnd() * 256, 2 + rnd() * 4, 2 + rnd() * 4);
  }
});

export function buildWorld(scene, townId) {
  const layout = layoutTown(townId);
  const { town, roadC, edge, B2, half, places, colliders, roads, houseLots, shops, yard, wallLamps, trees } = layout;
  const rng = mulberry32(town.seed + 1);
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
  const box = new THREE.BoxGeometry(1, 1, 1);
  const addBox = (w, h, d, x, y, z, mat, cast = true) => {
    const m = new THREE.Mesh(box, mat);
    m.scale.set(w, h, d); m.position.set(x, y, z);
    m.castShadow = cast; m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  const addFlat = (w, d, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true;
    scene.add(m);
    return m;
  };

  // ---------- Ground & roads ----------
  addFlat(half * 2 + 600, half * 2 + 600, 0, 0, 0, pbr('sparse_grass', 4, { color: town.grass }));

  const asphalt = pbr('asphalt_02', 8, { color: 0x8c8c8c });
  for (const r of roads) {
    const len = r.to - r.from, mid = (r.from + r.to) / 2;
    const y = r.spur ? 0.019 : r.axis === 'z' ? 0.02 : 0.021;
    if (r.axis === 'z') addFlat(r.width, len, r.coord, y, mid, asphalt);
    else addFlat(len, r.width, mid, y, r.coord, asphalt);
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
  for (const r of roads) {
    if (!r.spur) continue;
    for (let t = r.from + 2; t < r.to - 2; t += 6) {
      dashes.push(r.axis === 'z' ? [r.coord, t + 1.5, true] : [t + 1.5, r.coord, false]);
    }
  }
  const dashMesh = new THREE.InstancedMesh(box, lam(0xc9a83a), dashes.length);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  dashes.forEach(([x, z, alongZ], k) => {
    sc.set(alongZ ? 0.25 : 3, 0.02, alongZ ? 3 : 0.25);
    mtx.compose(pos.set(x, 0.035, z), q.identity(), sc);
    dashMesh.setMatrixAt(k, mtx);
  });
  scene.add(dashMesh);

  // ---------- Sidewalks, driveways, parking lots, the yard ----------
  const mats = {
    walk: pbr('concrete_pavement', 3, { color: 0xd8d8d2 }),
    drive: pbr('concrete_pavement', 3, { color: 0xbdbdb6 }),
    lot: pbr('asphalt_02', 8, { color: 0x777777 }),
    stall: lam(0xd0d0d0),
    gravel: yard ? pbr('gravel_road', 4) : null,
    fence: new THREE.MeshLambertMaterial({ color: 0xb8bcc0, transparent: true, opacity: 0.55 }),
    post: lam(0x777b80),
    office: lam(0xd9c79a),
    officeRoof: lam(0x3a3a3a),
  };
  for (const p of layout.planes) addFlat(p.w, p.d, p.x, p.y, p.z, mats[p.mat]);
  for (const b of layout.boxes) addBox(b.w, b.h, b.d, b.x, b.y, b.z, mats[b.mat], b.cast);

  // ---------- The country round the edge ----------
  const furrows = furrowTexture(), crop = new Map();
  for (const f of layout.fields) {
    if (!crop.has(f.color)) {
      const m = lam(f.color, { map: furrows });
      m.userData.worldUV = 9;
      crop.set(f.color, m);
    }
    addFlat(f.x1 - f.x0, f.z1 - f.z0, (f.x0 + f.x1) / 2, 0.012, (f.z0 + f.z1) / 2, crop.get(f.color));
  }
  const barnRed = lam(0x9c3b2e), barnRoof = lam(0x5c5f66), barnTrim = lam(0xeeeae0);
  for (const b of layout.barns) {
    addBox(b.w, 6, b.d, b.x, 3, b.z, barnRed);
    for (const s of [-1, 1]) {
      const slope = addBox(b.w / 2 + 0.9, 0.3, b.d + 0.8, b.x + s * b.w / 4, 7.5, b.z, barnRoof);
      slope.rotation.z = -s * 0.46;
    }
    addBox(b.w * 0.55, 2.2, b.d - 0.2, b.x, 6.9, b.z, barnRed);                    // gable fill under the roof
    addBox(4, 4, 0.2, b.x, 2, b.z + b.d / 2 + 0.05, barnTrim, false);              // big doors
  }
  // guard rails where the highway leaves town
  for (const s of [-1, 1]) {
    addBox(0.25, 0.35, 40, s * 8.6, 0.75, -B2 - 18, mats.post, false);
    for (let z = -B2; z >= -B2 - 38; z -= 4) addBox(0.2, 0.9, 0.2, s * 8.6, 0.45, z, mats.post, false);
  }

  if (layout.landmark) landmark(layout.landmark);
  function landmark({ kind, x, z }) {
    const cyl = (rt, rb, h, y, mat, dx = 0, dz = 0, sides = 12) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, sides), mat);
      m.position.set(x + dx, y, z + dz); m.castShadow = true; scene.add(m);
      return m;
    };
    if (kind === 'watertower') {
      for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) addBox(0.5, 22, 0.5, x + dx, 11, z + dz, lam(0x8a8f96));
      cyl(6, 6, 7, 25, lam(0xbfc6cc));
      cyl(0, 6.3, 3, 30, lam(0x9aa3ab));
    } else if (kind === 'silo') {       // grain elevator: three bins and the headhouse
      const bin = lam(0xd6dade), cap = lam(0x9aa3ab);
      for (const dx of [-4.6, 0.2, 5]) {
        cyl(2.4, 2.4, 18, 9, bin, dx);
        cyl(0.3, 2.55, 1.8, 18.9, cap, dx);
      }
      addBox(3.6, 27, 3.6, x + 0.2, 13.5, z + 4.6, lam(0xb0a080));
      addBox(4.4, 3, 4.4, x + 0.2, 28, z + 4.6, barnRoof);
      addBox(11, 0.8, 0.8, x + 0.2, 21, z + 1.6, cap);
    } else if (kind === 'clocktower') {
      const brick = lam(0x9c4f41), stone = lam(0xe6dcc3), dark = lam(0x2f3338);
      addBox(7, 17, 7, x, 8.5, z, brick);
      addBox(7.6, 0.6, 7.6, x, 17.2, z, stone);
      addBox(6, 5, 6, x, 20, z, brick);
      addBox(6.8, 0.5, 6.8, x, 22.7, z, stone);
      cyl(0, 4.7, 5.5, 25.6, lam(0x4a6b5c), 0, 0, 4).rotation.y = Math.PI / 4;
      addBox(2.4, 3.4, 0.2, x, 1.7, z + 3.55, dark, false);
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2, ux = Math.sin(a), uz = Math.cos(a);
        const face = cyl(1.9, 1.9, 0.2, 20, stone, ux * 3.05, uz * 3.05, 20);
        face.rotation.set(Math.PI / 2, 0, -a);
        const hand = (w, h, dy, dx) => {
          const m = addBox(k % 2 ? 0.1 : w, h, k % 2 ? w : 0.1, x + ux * 3.2 + uz * dx, 20 + dy, z + uz * 3.2 - ux * dx, dark, false);
          return m;
        };
        hand(0.18, 1.4, 0.55, 0);
        hand(1.0, 0.18, 0, 0.45);
      }
    }
  }

  // distant hills: long, low wooded ridges with the long side facing town. Scenery only; the
  // airfields move or remove the ones on their ground (userData.hill).
  const hillMat = lam(0xffffff, { map: canopyTexture() });
  hillMat.userData.worldUV = 60;
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2, d = half + R(140, 240);
    const r = R(70, 130), h = R(30, 70);
    const { geometry, rim } = ridge(r * 1.9, r, h * 0.7, k * 1.7);
    const hill = new THREE.Mesh(geometry, hillMat);
    const turn = Math.atan2(-Math.cos(a), -Math.sin(a)), cos = Math.cos(turn), sin = Math.sin(turn);
    hill.rotation.y = turn;
    hill.position.set(Math.cos(a) * d, 0, Math.sin(a) * d);
    // Keep them off the town and out of its water, if it has any.
    const touches = (test) => rim.some(([x, z]) => test(hill.position.x + x * cos + z * sin, hill.position.z - x * sin + z * cos));
    const inTown = (x, z) => Math.abs(x) < half + 12 && Math.abs(z) < half + 12;
    const water = town.marina?.water;
    const inLake = (x, z) => !!water && Math.abs(x) < water.x + 20 && z > 305 && z < water.maxZ + 20;
    if (Math.sin(a) > 0.5 && touches(inLake)) hill.position.z = water.maxZ + 20 + r * 1.9;   // far shore
    for (let n = 0; n < 40 && (touches(inTown) || touches(inLake)); n++) {
      hill.position.x += Math.cos(a) * 20; hill.position.z += Math.sin(a) * 20;
    }
    hill.userData.hill = true;
    scene.add(hill);
  }

  // ---------- Build instanced meshes ----------
  const col = new THREE.Color();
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

  // Cobra-head streetlights: tapered galvanized pole, curved arm reaching over the road, head + lens.
  // Built once in local space (arm toward +Z), then instanced at the layout's lamp spots.
  const lamps = layout.lamps;
  const ARM = 2.6, TOP = 8.2;
  const armCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, TOP - 0.6, 0), new THREE.Vector3(0, TOP + 0.35, 0.3), new THREE.Vector3(0, TOP, ARM));
  const poleParts = [
    new THREE.CylinderGeometry(0.075, 0.12, TOP - 0.5, 10).translate(0, (TOP - 0.5) / 2, 0),
    new THREE.CylinderGeometry(0.2, 0.24, 0.5, 10).translate(0, 0.25, 0),            // base collar
    new THREE.TubeGeometry(armCurve, 16, 0.055, 8),
    new THREE.SphereGeometry(0.08, 8, 6).translate(0, TOP - 0.55, 0),
  ];
  const headGeo = new THREE.SphereGeometry(0.5, 12, 8).scale(0.62, 0.22, 1).translate(0, TOP + 0.02, ARM + 0.25);
  // pole and head shell are one mesh (and one draw), told apart by vertex colour
  const painted = (geo, hex) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
    const c = new THREE.Color(hex), col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) c.toArray(col, i);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  };
  const poleGeo = mergeGeometries([...poleParts.map((g) => painted(g, 0x9aa0a6)), painted(headGeo, 0x6d7378)], false);
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.72, roughness: 0.46 });
  const poleMesh = new THREE.InstancedMesh(poleGeo, metal, lamps.length);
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
    poleMesh.setMatrixAt(k, mtx); headMesh.setMatrixAt(k, mtx);
    const gx = x + Math.sin(dir) * (ARM + 0.25), gz = z + Math.cos(dir) * (ARM + 0.25);
    addLight({ x: gx, y: TOP - 0.3, z: gz, r: 18, i: 2.1, color: 0xffbd70 });
    mtx.compose(pos.set(gx, 0.07, gz), q.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), sc.set(1, 1, 1)); glowMesh.setMatrixAt(k, mtx);
  });
  poleMesh.castShadow = true;
  scene.add(poleMesh, headMesh, glowMesh);
  // the lanterns beside shop and motel doors
  for (const l of wallLamps) {
    const nx = Math.sin(l.rot), nz = Math.cos(l.rot);
    addLight({ x: l.x + nx * 0.35, y: l.y, z: l.z + nz * 0.35, r: 6, i: 0.95, color: 0xffbd6e, nx, nz });
  }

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
  // (the dip in the light at 19.2 hides the change from the sun's direction to the moon's)
  const KEYS = [
    [0, 0x151d36, 0x93abf0, 0.55, 0.42, 1],
    [5, 0x18223f, 0x93abf0, 0.45, 0.42, 1],
    [6.3, 0xd99578, 0xffb070, 0.9, 0.75, 0.4],
    [8, 0xc2d4e2, 0xfff4e0, 2.2, 1.1, 0],
    [16.5, 0xc2d4e2, 0xfff4e0, 2.2, 1.1, 0],
    [18.6, 0xb0705c, 0xff9450, 1.2, 0.7, 0.35],
    [19.2, 0x4d4266, 0xff8a58, 0.12, 0.55, 0.7],
    [19.7, 0x252e52, 0x93abf0, 0.35, 0.5, 0.92],
    [20.5, 0x151d36, 0x93abf0, 0.55, 0.42, 1],
    [24, 0x151d36, 0x93abf0, 0.55, 0.42, 1],
  ];
  const moon = new THREE.Vector3();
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
    if (h >= 5.5 && h <= 19.2) {
      const ang = ((h - 6) / 12) * Math.PI;
      const elev = Math.max(0.25, Math.sin(Math.max(0.05, Math.min(Math.PI - 0.05, ang))));
      sun.position.set(follow.x + Math.cos(ang) * 120, elev * 160, follow.z + 60);
    } else {
      moonDirection(h, moon, 0.45);
      sun.position.set(follow.x + moon.x * 190, moon.y * 190, follow.z + moon.z * 190);
    }
    sun.target.position.set(follow.x, 0, follow.z);
    headMat.emissiveIntensity = night * 2.2;
    // painted pools under the lamps, only where the lamps don't light the ground themselves
    glowMat.opacity = night * 0.35;
    glowMesh.visible = night > 0.01 && !usingLightMap();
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
    for (let i = 0; i < roadC.length; i++) {
      if (Math.abs(x - roadC[i]) < RW / 2 + 1 && Math.abs(z) < edge) ns = town.ns[i];
      if (Math.abs(z - roadC[i]) < RW / 2 + 1 && Math.abs(x) < edge) ew = town.ew[i];
    }
    if (ns && ew) return `${ns} & ${ew}`;
    if (ns || ew) return ns || ew;
    // the roads out of town (sites add theirs to `roads` too)
    for (const r of roads) {
      const along = r.axis === 'z' ? z : x, across = r.axis === 'z' ? x : z;
      if (r.spur && Math.abs(across - r.coord) < r.width / 2 + 1 && along >= r.from && along <= r.to) return r.name;
    }
    const p = placeAt(x, z);
    return p ? p.name : '';
  }

  return {
    town: town.id, def: town, half, places, roads, colliders, spawn: layout.spawn, arrive: layout.arrive, exit: layout.exit,
    edge, B2, roadC, houseLots, shops, yard, landmark: layout.landmark,
    ewNames: layout.ewNames, nsNames: layout.nsNames,
    get night() { return nightAmt; },
    wallLamps, sun,
    treeSpots: trees, treeMeshes: [trunkMesh, leafMesh],
    streetNameAt, placeAt, setTimeOfDay,
    follow(x, z) { follow = { x, z }; },
  };
}
