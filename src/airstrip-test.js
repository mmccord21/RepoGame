// Stand-alone viewer for the airstrip props and the plane (airstrip-test.html).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { makeAirstrip, setAirfieldLights } from './airstripmodels.js';
import { loadPlane } from './planemodel.js';
import { PLANE_TYPES, PLANE_COLORS } from './jobs.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 3000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x40382c, 1);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 });
scene.add(hemi, sun, sun.target);

const field = makeAirstrip({ ground: true });
scene.add(field);
const A = field.userData.anchors;

// Plane parked on a tie-down, nose toward the runway (-X). ?type= picks it and the one on the runway.
const TYPE = new URLSearchParams(location.search).get('type') || 'highWing';
const plane = await loadPlane(undefined, { type: TYPE, tailNumber: 'N4127K' });
// line the main wheels up with the tie-down spot
plane.root.rotation.y = A.tieDownYaw;
plane.root.position.copy(A.tieDowns[1]).add(new THREE.Vector3(0, 0, -plane.mainGearZ).applyAxisAngle(new THREE.Vector3(0, 1, 0), A.tieDownYaw));
scene.add(plane.root);
// A second copy on the runway, ready to roll.
const plane2 = await loadPlane(undefined, { type: TYPE, tailNumber: 'N58JX' });
plane2.root.position.copy(A.runwayEndA).add(new THREE.Vector3(0, 0, 30));
scene.add(plane2.root);
// The other types on the other tie-downs, as they are parked in the game.
const others = Object.keys(PLANE_TYPES).filter((t) => t !== TYPE);
const fleet = await Promise.all(others.map((type, i) => loadPlane(undefined, { type, paint: PLANE_COLORS[i], tailNumber: `N${100 + i}FL`, still: true })));
fleet.forEach((p, i) => {
  p.root.rotation.y = A.tieDownYaw;
  p.root.position.copy(A.tieDowns[[0, 2, 3, 4, 5][i] % A.tieDowns.length]).add(new THREE.Vector3(0, 0, -p.mainGearZ).applyAxisAngle(new THREE.Vector3(0, 1, 0), A.tieDownYaw));
  scene.add(p.root);
});
document.getElementById('info').textContent =
  `${plane.source} · span ${plane.dims.x.toFixed(1)} m · length ${plane.dims.z.toFixed(1)} m · height ${plane.dims.y.toFixed(1)} m · prop: ${plane.parts.prop ? 'yes' : 'no'}`;

// Light pools from the bigger fixtures (real lights; the rest only glow).
const pools = [];
for (const p of [...field.userData.tHangars.userData.lightSpots.filter((_, i) => i % 2 === 0)]) pools.push(p.clone().applyMatrix4(field.userData.tHangars.matrix));
for (const p of field.userData.fuel.userData.lightSpots) pools.push(p.clone().applyMatrix4(field.userData.fuel.matrix));
for (const p of field.userData.fbo.userData.lightSpots) pools.push(p.clone().applyMatrix4(field.userData.fbo.matrix));
const poolLights = pools.map((p) => {
  const l = new THREE.PointLight(0xffc27a, 30, 22, 1.6);
  l.position.copy(p);
  scene.add(l);
  return l;
});

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.9, 0.5, 0.8);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const $ = (id) => document.getElementById(id);
const dayCol = new THREE.Color(0x9cc0e4), nightCol = new THREE.Color(0x05070d);
function applyTime() {
  const n = +$('night').value;
  const bg = dayCol.clone().lerp(nightCol, n);
  scene.background = bg;
  scene.fog = new THREE.Fog(bg, 300, 1600);
  sun.intensity = 2.8 * (1 - n) + 0.12 * n;
  sun.color.set(n > 0.5 ? 0x9fb4ff : 0xfff1dc);
  hemi.intensity = 1.1 * (1 - n) + 0.12 * n;
  scene.environmentIntensity = 0.8 * (1 - n) + 0.04 * n;
  bloom.strength = 0.05 + 0.85 * n;
  bloom.threshold = n > 0.5 ? 0.8 : 1.0;
  for (const l of poolLights) l.visible = n > 0.4 && $('lights').checked;
  field.userData.hangar.userData.interiorLight.intensity = 60 * +$('hdoor').value;
}
function applyDoors() {
  field.userData.hangar.userData.setDoors(+$('hdoor').value);
  const th = field.userData.tHangars.userData;
  th.doors.forEach((_, i) => th.setDoor(i, i % 3 === 0 ? +$('tdoor').value : 0));
  applyTime();
}
function applyWind() { field.userData.setWind(THREE.MathUtils.degToRad(+$('wdir').value), +$('wspd').value); }
$('night').oninput = applyTime;
$('hdoor').oninput = $('tdoor').oninput = applyDoors;
$('wdir').oninput = $('wspd').oninput = applyWind;
$('lights').onchange = () => { setAirfieldLights($('lights').checked); plane.setLights($('lights').checked); plane2.setLights($('lights').checked); applyTime(); };
applyDoors(); applyWind();

const views = {
  plane: () => [plane.root.position.clone().add(new THREE.Vector3(9, 4, -9)), plane.root.position.clone().add(new THREE.Vector3(0, 1.2, 0))],
  apron: () => [A.apronCenter.clone().add(new THREE.Vector3(-70, 32, 55)), A.apronCenter.clone()],
  hangars: () => [A.hangarDoor.clone().add(new THREE.Vector3(-28, 12, 30)), A.hangarDoor.clone().add(new THREE.Vector3(-4, 3, -22))],
  runway: () => [A.runwayEndA.clone().add(new THREE.Vector3(0, 25, -90)), A.runwayEndA.clone().add(new THREE.Vector3(0, 0, 200))],
  plane2: () => [plane2.root.position.clone().add(new THREE.Vector3(-8, 3.5, -9)), plane2.root.position.clone().add(new THREE.Vector3(0, 1.3, 0))],
  sock: () => [A.windsock.clone().add(new THREE.Vector3(10, 6, 10)), A.windsock.clone().add(new THREE.Vector3(0, 5, 0))],
};
function setView(k) { const [p, t] = views[k](); camera.position.copy(p); controls.target.copy(t); controls.update(); }
document.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => setView(b.dataset.view)));
setView(new URLSearchParams(location.search).get('view') || 'apron');
const q = new URLSearchParams(location.search);
if (q.has('night')) { $('night').value = q.get('night'); applyTime(); }

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime();
  field.userData.update(t);
  if ($('prop').checked) for (const p of [plane, plane2]) p.spinProp(t * 140);
  // wiggle the controls on the runway plane so the hinges can be checked
  plane2.setControls({ aileron: Math.sin(t * 1.3), elevator: Math.sin(t * 0.9), rudder: Math.sin(t * 0.7), flaps: (Math.sin(t * 0.5) + 1) / 2 });
  plane2.setGear(Math.sin(t * 0.6) * 1.5 + 0.5);                        // retractables cycle
  plane.update(t); plane2.update(t);
  sun.position.copy(controls.target).add(new THREE.Vector3(60, 120, 40));
  sun.target.position.copy(controls.target);
  controls.update();
  composer.render();
});
window.__airstrip = { field, renderer, fleet, plane, plane2, scene, camera, controls, setView };
