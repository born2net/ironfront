// IRONFRONT: a real-time-strategy game in the browser, player against the computer, on the mining moon Kessar.
// Build a base from the Command Center, mine flux, raise an army of droids and tanks, and complete each mission's
// objectives against the Swarm, a rogue mining AI. Missions unlock one after the other (levels.js).
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {MAP, HALF, WATER, ORE, ORE_HOME, ORES, DEPOT, START, ENEMY, riverX, roadDist, heightAt, normalAt, slopeAt, colorAt, fbm, rand, buildTerrain, buildWater} from './terrain.js';
import {Grid} from './grid.js';
import {FX} from './fx.js';
import {sfx, music, unlockAudio, setMuted, isMuted} from './sound.js';
import {Unit, Prop} from './units.js';
import {Shroud} from './shroud.js';
import {Game, BUILD, POWER, byKey, isStructure, NAMES, clock} from './game.js';
import {LEVELS, loadProgress, saveResult} from './levels.js';
import {VERSION, BUILT} from './version.js';
for (const el of document.querySelectorAll('.ver')) { el.textContent = `v${VERSION}`; el.title = `built ${BUILT}`; }
console.log(`IRONFRONT v${VERSION} (built ${BUILT})`);

const $ = (id) => document.getElementById(id);
const view3d = $('view');

// ---------------- renderer, scene, light ----------------
const renderer = new THREE.WebGLRenderer({antialias: true, powerPreference: 'high-performance'});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
view3d.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const SKY = 0x1c2233;   // a thin, dark sky; the haze on the horizon is the same colour
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 95, 190);

const camera = new THREE.PerspectiveCamera(30, 1, 1, 400);
const hemi = new THREE.HemisphereLight(0xc4d2ff, 0x40344a, 1.2);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1e2, 3.3);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, {left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 220});
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const SUN_DIR = new THREE.Vector3(-0.55, 1, -0.4).normalize();   // light from the top left, shadows to the lower right

// ---------------- camera control ----------------
const PITCH0 = THREE.MathUtils.degToRad(57);
const PITCH_MIN = THREE.MathUtils.degToRad(32), PITCH_MAX = THREE.MathUtils.degToRad(86);
// x/z: the ground point in the middle of the view; yaw: turn around it (middle mouse); pitch: tilt
const cam = {x: START.x + 4, z: START.z - 2, dist: 52, minDist: 22, maxDist: 100, pitch: PITCH0, yaw: 0};
let shadowHalf = 0;
function placeCamera(shake = 0) {
    // the view stops before the edge of the map (tilted low, the far side would show past it)
    cam.x = THREE.MathUtils.clamp(cam.x, -HALF + 18, HALF - 18);
    cam.z = THREE.MathUtils.clamp(cam.z, -HALF + 18, HALF - 18);
    const sx = (Math.random() - 0.5) * shake, sz = (Math.random() - 0.5) * shake;
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
    camera.position.set(cam.x + sx + sy * cp * cam.dist, sp * cam.dist, cam.z + sz + cy * cp * cam.dist);
    camera.lookAt(cam.x + sx, 0, cam.z + sz);
    // fog and the shadow box grow with the view: zoomed out or tilted low, more ground is on screen
    scene.fog.near = cam.dist + 40;
    scene.fog.far = cam.dist + 140 + (1 - sp) * 80;
    const half = Math.round(THREE.MathUtils.clamp(cam.dist * 0.7 + (1 - sp) * cam.dist * 0.9, 36, 110));
    if (half !== shadowHalf) {
        shadowHalf = half;
        Object.assign(sun.shadow.camera, {left: -half, right: half, top: half, bottom: -half});
        sun.shadow.camera.updateProjectionMatrix();
    }
    // centred a little ahead of the view point (the far half of the screen covers more ground),
    // snapped to its texels so shadows do not shimmer while scrolling
    const ahead = cam.dist * cp * 0.3;
    const texel = half * 2 / 4096;
    const tx = Math.round((cam.x - sy * ahead) / texel) * texel, tz = Math.round((cam.z - cy * ahead) / texel) * texel;
    sun.target.position.set(tx, 0, tz);
    sun.position.set(tx + SUN_DIR.x * 100, SUN_DIR.y * 100, tz + SUN_DIR.z * 100);
}
function resize() {
    const w = view3d.clientWidth, h = view3d.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------------- world ----------------
const grid = new Grid();
const fx = new FX(scene, heightAt);
const shroud = new Shroud(MAP);
if (new URLSearchParams(location.search).has('reveal')) shroud.revealAll();   // ?reveal: the whole map open (testing)
const timers = [];
const world = {
    scene, camera, grid, heightAt, normalAt, fx, sfx, music, units: [], props: [], corpses: [], ores: [], shroud, game: null, note: () => {},
    later(delay, fn) { timers.push({t: delay, fn}); },
    volumeAt(p) { return Math.max(0.12, 1 - Math.hypot(p.x - cam.x, p.z - cam.z) / 70); },
};
const terrain = buildTerrain();
scene.add(terrain);
const water = buildWater();
// the coolant darkens under the shroud too (it has its own shader)
water.material.uniforms.uShroud = shroud.uniforms.uShroud;
water.material.fragmentShader = water.material.fragmentShader
    .replace('uniform sampler2D uHeight;', 'uniform sampler2D uHeight, uShroud;')
    .replace('gl_FragColor = vec4(col, a);', 'gl_FragColor = vec4(col * texture2D(uShroud, uv).r, a);');
scene.add(water);

// ---------------- models ----------------
const MODELS = {
    tank: 'Tank3.glb', tankLight: 'Tank.glb', tankHeavy: 'Tank2.glb', droid: 'Droid.glb', droidSwarm: 'Droid_Swarm.glb',
    pine1: 'PineTree_1.glb', pine3: 'PineTree_3.glb', tree1: 'CommonTree_1.glb', tree2: 'CommonTree_2.glb', bush: 'Bush_1.glb',
    rock1: 'Rock_1.glb', rock3: 'Rock_3.glb', rockMoss: 'Rock_Moss_2.glb', mountains: 'Mountain_Group_1.glb', mountain: 'Mountain_Single.glb',
    ore1: 'Resource_Gold_1.glb', ore2: 'Resource_Gold_2.glb', barrel: 'Barrel.glb', crates: 'Crate_Stack1.glb',
    tower: 'Enemy_HQ.glb', gunTurret: 'Turret_Cannon.glb', pulseTurret: 'Turret_Pulse.glb',
    harvester: 'Harvester.glb', command: 'Command_Center.glb', factory: 'Factory.glb', barracks: 'Barracks.glb', refinery: 'Refinery.glb',
    dome: 'Power_Dome.glb', radarDish: 'Radar.glb',
    tankDestroyer: 'Tank_Assault.glb', buggy: 'Recon_Buggy.glb', mech: 'Mech.glb', brute: 'Swarm_Brute.glb',
};

/** scale a model to a size, stand it on y = 0, centre it on x/z; returns a group holding it */
function normalize(object, size, by = 'height') {
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object, true);
    const s = box.getSize(new THREE.Vector3());
    object.scale.multiplyScalar(size / (by === 'height' ? s.y : Math.max(s.x, s.z)));
    object.updateMatrixWorld(true);
    box.setFromObject(object, true);
    const c = box.getCenter(new THREE.Vector3());
    object.position.x -= c.x;
    object.position.z -= c.z;
    object.position.y -= box.min.y;
    const g = new THREE.Group();
    g.add(object);
    g.updateMatrixWorld(true);
    return g;
}
function shadows(o, cast = true) {
    o.traverse((m) => {
        if (m.isMesh) {
            m.castShadow = cast;
            m.receiveShadow = true;
            if (m.isSkinnedMesh) m.frustumCulled = false;
        }
    });
    return o;
}

async function loadModels() {
    const manager = new THREE.LoadingManager();
    manager.onProgress = (_, done, total) => {
        $('loadbar').style.width = `${Math.round(done / total * 100)}%`;
    };
    const loader = new GLTFLoader(manager);
    const draco = new DRACOLoader();   // some of the building models are Draco-compressed
    draco.setDecoderPath('vendor/addons/libs/draco/gltf/');
    loader.setDRACOLoader(draco);
    const out = {};
    await Promise.all(Object.entries(MODELS).map(async ([k, f]) => { out[k] = await loader.loadAsync(`assets/models/${f}`); }));
    return out;
}

/** which way a tank model's gun points, as a turn to apply so that it faces +z */
function tankYaw(tpl) {
    const gun = tpl.getObjectByName('Tank_Gun');
    if (!gun) return null;
    const all = new THREE.Box3().setFromObject(tpl, true).getCenter(new THREE.Vector3());
    const g = new THREE.Box3().setFromObject(gun, true).getCenter(new THREE.Vector3());
    const dx = g.x - all.x, dz = g.z - all.z;
    if (Math.hypot(dx, dz) < 1e-3) return null;
    return -Math.atan2(dx, dz);
}

/** team colours: the Swarm's machines get a red-brown cast, ours a cool steel blue (one tinted copy per material, shared) */
const TINT = {player: new THREE.Color(0x8fb4dc), enemy: new THREE.Color(0x8a2a1e)};
const tinted = new Map();
function teamColours(obj, team, amount = 0.5) {
    const tint = TINT[team];
    if (!tint) return obj;
    if (team === 'player') amount *= 0.55;
    obj.traverse((m) => {
        if (!m.isMesh) return;
        const key = m.material.uuid + team + amount;
        if (!tinted.has(key)) {
            const t = m.material.clone();
            t.color.lerp(tint, amount);
            tinted.set(key, t);
        }
        m.material = tinted.get(key);
    });
    return obj;
}

let defs = null;
function unitDefs(gl) {
    const defs = {};
    const L = (key) => byKey[key].label;
    let sharedYaw = 0;
    const tankTpl = (key, length) => {
        const tpl = normalize(gl[key].scene, length, 'length');
        const yaw = tankYaw(tpl);
        if (yaw !== null) sharedYaw = yaw;
        return {tpl, yaw};
    };
    const made = {tank: tankTpl('tank', 3.4), tankLight: tankTpl('tankLight', 3.0), tankHeavy: tankTpl('tankHeavy', 3.8), tankDestroyer: tankTpl('tankDestroyer', 3.7)};
    const CLIP = {Forward: /Tank_Forward/, Left: /TurningLeft/, Right: /TurningRight/};
    const tankBuild = (key) => (team) => {
        const {tpl, yaw} = made[key];
        const pivot = new THREE.Group();
        const model = teamColours(SkeletonUtils.clone(tpl), team);
        model.rotation.y = yaw ?? sharedYaw;
        pivot.add(model);
        shadows(pivot);
        pivot.updateMatrixWorld(true);
        const mixer = new THREE.AnimationMixer(model);
        const actions = {};
        for (const [name, re] of Object.entries(CLIP)) {
            const clip = gl[key].animations.find((a) => re.test(a.name));
            if (clip) actions[name] = mixer.clipAction(clip);
        }
        const turret = model.getObjectByName('Tank_Turret') || model.getObjectByName('Tank_Gun');
        const gun = model.getObjectByName('Tank_Gun');
        if (turret && gun && gun !== turret) {
            let inside = false;
            gun.traverseAncestors((a) => { if (a === turret) inside = true; });
            if (!inside) turret.attach(gun);   // the gun turns with the turret
        }
        const h = new THREE.Box3().setFromObject(tpl, true).getSize(new THREE.Vector3()).y;
        return {object: pivot, mixer, actions, turret, height: h};
    };
    defs.tank = {kind: 'tank', name: L('tank'), hp: 420, sight: 13, radius: 1.75, speed: 4.2, turn: 2.0, turretTurn: 2.6, range: 11, reload: 2.0, damage: 60, muzzle: 2.1, size: 4.2, build: tankBuild('tank')};
    defs.tankLight = {kind: 'tank', armour: 'light', name: L('tankLight'), hp: 280, sight: 14, radius: 1.6, speed: 5.4, turn: 2.6, turretTurn: 3.2, range: 10, reload: 1.5, damage: 40, muzzle: 1.8, size: 3.8, build: tankBuild('tankLight')};
    defs.tankHeavy = {kind: 'tank', name: L('tankHeavy'), hp: 650, sight: 12, radius: 1.95, speed: 3.2, turn: 1.5, turretTurn: 2.0, range: 12, reload: 2.6, damage: 90, muzzle: 2.3, size: 4.6, build: tankBuild('tankHeavy')};
    // the railgun tank: an instant armour-piercing beam, poor against droids
    defs.tankDestroyer = {kind: 'tank', weapon: 'ap', name: L('tankDestroyer'), hp: 380, sight: 13, radius: 1.8, speed: 3.8, turn: 1.8, turretTurn: 2.2, range: 14, reload: 2.4, damage: 80, muzzle: 2.4, size: 4.4, build: tankBuild('tankDestroyer')};

    // the droid trooper: a small combat robot with a pulse rifle; each side has its own robot
    const animated = (src, tpl, team, tint, names) => {
        const model = teamColours(SkeletonUtils.clone(tpl), team, tint);
        const pivot = new THREE.Group();
        pivot.add(model);
        shadows(pivot);
        const mixer = new THREE.AnimationMixer(model);
        const actions = {};
        for (const name of names) {
            const clip = src.animations.find((a) => a.name === name);
            if (clip) actions[name] = mixer.clipAction(clip);
        }
        return {pivot, mixer, actions};
    };
    const dTpl = {player: normalize(gl.droid.scene, 1.5, 'height'), enemy: normalize(gl.droidSwarm.scene, 1.5, 'height')};
    defs.soldier = {kind: 'soldier', name: L('soldier'), hp: 70, sight: 10, radius: 0.45, speed: 2.8, turn: 10, range: 8, reload: 0.9, damage: 4, size: 1.7, muzzle: 0.5, muzzleY: 0.6,
        anims: {idle: 'Idle', run: 'Run', shoot: 'Shoot', death: 'Death'}, runScale: 1.0, jitter: 0.12,
        build: (team) => {
            const enemy = team === 'enemy';
            const {pivot, mixer, actions} = animated(enemy ? gl.droidSwarm : gl.droid, dTpl[enemy ? 'enemy' : 'player'], team, enemy ? 0.6 : 0.3, ['Idle', 'Run', 'Shoot', 'Death']);
            return {object: pivot, mixer, actions, turret: null, height: 1.5};
        }};

    // the scout rover: fast, sees far, a rapid laser that cuts through droids
    const bTpl = normalize(gl.buggy.scene, 2.6, 'length');
    const bSize = new THREE.Box3().setFromObject(bTpl, true).getSize(new THREE.Vector3());
    defs.buggy = {kind: 'buggy', armour: 'light', weapon: 'mg', name: L('buggy'), hp: 170, sight: 18, radius: 1.2, speed: 7.5, turn: 3.4, range: 9, reload: 0.7, damage: 5, burst: 6, muzzle: 1.0, muzzleY: 0.8, size: 3.0,
        build: (team) => {
            const model = teamColours(bTpl.clone(), team, 0.4);
            if (bSize.x > bSize.z * 1.1) model.rotation.y = Math.PI / 2;
            const pivot = new THREE.Group();
            pivot.add(model);
            shadows(pivot);
            return {object: pivot, mixer: null, actions: {}, turret: null, height: bSize.y};
        }};

    // the titan: a walking war machine, slow and expensive, strong against everything
    const mTpl = normalize(gl.mech.scene, 3.6, 'height');
    defs.mech = {kind: 'mech', name: L('mech'), hp: 950, sight: 15, radius: 1.5, speed: 2.8, turn: 2.2, range: 12, reload: 1.1, damage: 55, muzzle: 1.4, muzzleY: 0.72, size: 4.2,
        anims: {idle: 'Idle', run: 'Run', shoot: 'Shoot', death: 'Death'}, runScale: 0.8,
        build: (team) => {
            const {pivot, mixer, actions} = animated(gl.mech, mTpl, team, 0.5, ['Idle', 'Run', 'Shoot', 'Death']);
            return {object: pivot, mixer, actions, turret: null, height: 3.6};
        }};

    // ---- the Swarm's own robots, small to huge ----
    const robot = (src, height, tint, names, anims) => {
        const tpl = normalize(SkeletonUtils.clone(src.scene), height, 'height');
        return (team) => {
            const {pivot, mixer, actions} = animated(src, tpl, team, tint, names);
            return {object: pivot, mixer, actions, turret: null, height};
        };
    };
    // the skitter: knee-high, very fast, runs at you and blows itself up (built in packs of three)
    defs.skitter = {kind: 'soldier', weapon: 'blast', name: L('skitter'), hp: 35, sight: 10, radius: 0.32, speed: 5.6, turn: 14, range: 0.6, reload: 0.3, damage: 75, size: 1.0,
        anims: {idle: 'Idle', run: 'Run', shoot: 'Run', death: 'Death'}, runScale: 1.9, jitter: 0.15,
        build: robot(gl.droidSwarm, 0.8, 0.75, ['Idle', 'Run', 'Death'])};
    // the brute: a hulking brawler that punches tanks apart; it splits into two skitters when it falls
    defs.brute = {kind: 'brute', armour: 'light', weapon: 'punch', name: L('brute'), hp: 520, sight: 11, radius: 1.0, speed: 3.3, turn: 4, range: 1.6, reload: 1.15, damage: 62, size: 3.2,
        anims: {idle: 'Idle', run: 'Run', shoot: 'Punch', death: 'Death'}, runScale: 0.9, jitter: 0.1, split: ['skitter', 'skitter'], stomp: 0.35,
        build: robot(gl.brute, 2.7, 0.85, ['Idle', 'Run', 'Punch', 'Death'])};
    // the colossus: the Swarm's war giant, twice a Titan's height, with a plasma barrage that shakes the ground
    defs.colossus = {kind: 'colossus', name: L('colossus'), hp: 2600, sight: 17, radius: 2.4, speed: 1.9, turn: 1.1, range: 13, reload: 2.4, damage: 105, burst: 2, muzzle: 2.6, muzzleY: 0.78, size: 8,
        anims: {idle: 'Idle', run: 'Walk', shoot: 'Shoot', death: 'Death'}, runScale: 0.75, splash: 2.2, stomp: 1, boss: true,
        build: robot(gl.mech, 7.4, 0.8, ['Idle', 'Walk', 'Shoot', 'Death'])};
    defs.mech.stomp = 0.5;

    // the harvester: a big-wheeled rover that mines flux (no gun); turned so its long side runs along z
    const hTpl = normalize(gl.harvester.scene, 3.8, 'length');
    const hSize = new THREE.Box3().setFromObject(hTpl, true).getSize(new THREE.Vector3());
    defs.harvester = {kind: 'harvester', name: L('harvester'), hp: 600, sight: 9, radius: 1.8, speed: 3.6, turn: 1.8, range: 0, reload: 0, damage: 0, size: 4.2,
        build: (team) => {
            const model = teamColours(hTpl.clone(), team, 0.35);
            if (hSize.x > hSize.z * 1.1) model.rotation.y = Math.PI / 2;
            const pivot = new THREE.Group();
            pivot.add(model);
            shadows(pivot);
            return {object: pivot, mixer: null, actions: {}, turret: null, height: hSize.y};
        }};
    return defs;
}

// ---------------- structures ----------------
// model: a key of T (or one per team), size: longest side, hp
const STRUCT = {
    hq: {model: 'command', size: 10, hp: 1600},
    reactor: {model: 'dome', size: 7.5, hp: 900},
    refinery: {model: 'refinery', size: 6.5, hp: 1000},
    barracks: {model: 'barracks', size: 7.5, hp: 800},
    factory: {model: 'factory', size: 9.5, hp: 1200},
    turret: {model: {player: 'pulseTurret', enemy: 'gunTurret'}, size: 2.8, hp: 600, turret: true},
    radar: {model: 'radarDish', size: 3.6, hp: 500},
    lab: {model: 'tower', size: 8.5, hp: 1100},
};
let T = null;   // model templates, scaled and standing on y = 0
const sizes = new Map();
const sizeOf = (t) => {
    if (!sizes.has(t)) sizes.set(t, new THREE.Box3().setFromObject(t, true).getSize(new THREE.Vector3()));
    return sizes.get(t);
};
const modelOf = (key, team) => { const m = STRUCT[key].model; return T[typeof m === 'string' ? m : m[team] || m.player]; };
const footprint = (key, team = 'player') => { const s = sizeOf(modelOf(key, team)); return Math.max(s.x, s.z) * 0.5 * 0.85; };

/** a structure of a team at (x, z); exitDir: where its units come out (and the refinery's dock) */
function makeStructure(team, key, x, z, rise = false, exitDir = null) {
    const st = STRUCT[key], tpl = modelOf(key, team);
    const obj = teamColours(tpl.clone(), team, team === 'enemy' ? (st.turret ? 0.3 : 0.45) : 0.35);
    const s = sizeOf(tpl), radius = footprint(key, team);
    const p = new Prop(world, obj, x, z, {radius, hp: st.hp, name: NAMES[key], building: true, team, role: key, turret: !!st.turret, height: s.y,
        range: 15, reload: 2.0, damage: 50, rise});
    if (!exitDir) {   // units leave toward the other base
        const o = team === 'player' ? ENEMY : START, dx = o.x - x, dz = o.z - z, l = Math.hypot(dx, dz) || 1;
        exitDir = [dx / l, dz / l];
    }
    grid.stamp(x, z, radius * 0.8);
    const out = radius + 3.2;
    let ex = x + exitDir[0] * out, ez = z + exitDir[1] * out;
    if (grid.blockedAt(ex, ez, true)) {
        const c = grid.nearestFree(...grid.cell(ex, ez), true);
        if (c) [ex, ez] = grid.center(c[0], c[1]);
    }
    p.exit = {x: ex, z: ez};
    p.rally = {x: ex + exitDir[0] * 5, z: ez + exitDir[1] * 5};
    p.dock = p.exit;
    world.props.push(p);
    shadows(p.obj);
    shroud.patchObject(p.obj);
    return p;
}

// ---------------- map dressing ----------------
function dressMap(gl) {
    const r = rand(42);
    const tpl = (key, size, by = 'height') => shadows(normalize(gl[key].scene, size, by));
    const recolour = (t, fn) => {
        t.traverse((m) => {
            if (!m.isMesh) return;
            m.material = m.material.clone();
            const hsl = {};
            m.material.color.getHSL(hsl);
            fn(m.material, hsl);
        });
        return t;
    };
    // the pack's stone is blue-grey; this moon's stone is a cold violet grey
    const stone = (t) => recolour(t, (mat, hsl) => { if (hsl.h > 0.5 && hsl.h < 0.8) mat.color.setHSL(0.74, 0.07, Math.min(0.55, hsl.l * 1.25 + 0.08)); });
    // alien plants: the green leaves turn teal, violet or magenta
    const alien = (hue) => (t) => recolour(t, (mat, hsl) => { if (hsl.h > 0.14 && hsl.h < 0.45 && hsl.s > 0.12) mat.color.setHSL(hue, Math.min(0.75, hsl.s * 1.1), hsl.l * 0.95); });
    // flux crystals: cold, glowing cyan
    const flux = (t) => recolour(t, (mat) => {
        mat.color.setHex(0x7ff2ff);
        if (mat.emissive) { mat.emissive.setHex(0x1aa6c8); mat.emissiveIntensity = 0.9; }
    });
    T = {
        pine1: alien(0.5)(tpl('pine1', 5.5)), pine3: alien(0.52)(tpl('pine3', 6.2)), tree1: alien(0.79)(tpl('tree1', 4.6)), tree2: alien(0.83)(tpl('tree2', 5)),
        bush: alien(0.88)(tpl('bush', 0.9)), rock1: stone(tpl('rock1', 1.6, 'length')), rock3: stone(tpl('rock3', 2.2, 'length')), rockMoss: stone(tpl('rockMoss', 2, 'length')),
        mountains: stone(tpl('mountains', 22, 'length')), mountain: stone(tpl('mountain', 12, 'length')),
        ore1: flux(tpl('ore1', 1.1, 'length')), ore2: flux(tpl('ore2', 1.4, 'length')), barrel: tpl('barrel', 1.0), crates: tpl('crates', 2.2, 'length'),
        tower: tpl('tower', 8.5, 'length'), gunTurret: tpl('gunTurret', 2.8, 'length'), pulseTurret: tpl('pulseTurret', 2.8, 'length'),
        command: tpl('command', 10, 'length'), factory: tpl('factory', 9.5, 'length'), barracks: tpl('barracks', 7.5, 'length'),
        refinery: tpl('refinery', 6.5, 'length'), dome: tpl('dome', 7.5, 'length'), radarDish: tpl('radarDish', 3.6, 'length'),
    };
    const place = (t, x, z, scale = 1, sink = 0) => {
        const o = t.clone();
        o.position.set(x, heightAt(x, z) - sink, z);
        o.rotation.y = r() * Math.PI * 2;
        o.scale.setScalar(scale);
        scene.add(o);
        return o;
    };
    // plants and rocks are drawn instanced: one draw per mesh of each model, however many stand on the map
    const batches = new Map();
    const _m = new THREE.Matrix4(), _q3 = new THREE.Quaternion(), _p3 = new THREE.Vector3(), _s3 = new THREE.Vector3();
    const scatter = (t, x, z, scale = 1, sink = 0) => {
        if (!batches.has(t)) batches.set(t, []);
        _q3.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI * 2);
        batches.get(t).push(new THREE.Matrix4().compose(_p3.set(x, heightAt(x, z) - sink, z), _q3, _s3.setScalar(scale)));
    };
    const flush = () => {
        for (const [t, mats] of batches) {
            t.updateMatrixWorld(true);
            t.traverse((mesh) => {
                if (!mesh.isMesh) return;
                const im = new THREE.InstancedMesh(mesh.geometry, mesh.material, mats.length);
                mats.forEach((m, i) => im.setMatrixAt(i, _m.multiplyMatrices(m, mesh.matrixWorld)));
                im.castShadow = mesh.castShadow;
                im.receiveShadow = true;
                im.computeBoundingSphere();
                scene.add(im);
            });
        }
    };
    const S = MAP / 96;   // the layout was first drawn on a 96 map
    const minimapDots = [];
    const clear = (x, z, extra = 0) => Math.hypot(x - ENEMY.x, z - ENEMY.z) > 25 + extra && Math.hypot(x - ORE_HOME.x, z - ORE_HOME.z) > 9 + extra && roadDist(x, z) > 3 + extra && Math.abs(x - riverX(z)) > 6 + extra
        && Math.hypot(x - START.x, z - START.z) > 27 + extra && Math.hypot(x - ORE.x, z - ORE.z) > 11 + extra
        && Math.hypot(x - DEPOT.x, z - DEPOT.z) > 8 + extra && heightAt(x, z) > WATER + 0.5;

    // mountains along the border
    for (let a = 0; a < Math.PI * 2; a += 0.21) {
        const rr = HALF - 1 + r() * 4;
        const x = Math.cos(a) * rr * 1.08, z = Math.sin(a) * rr * 1.08;
        const big = r() < 0.6;
        place(big ? T.mountains : T.mountain, THREE.MathUtils.clamp(x, -HALF - 2, HALF + 2), THREE.MathUtils.clamp(z, -HALF - 2, HALF + 2), 0.8 + r() * 0.5, 0.6);
    }
    // a rocky ridge on the north west hill
    for (const [x0, z0, s] of [[-31, -31, 0.75], [-22, -33, 0.55], [-35, -21, 0.6], [-27, -25, 0.5]]) {
        const x = x0 * S, z = z0 * S;
        place(T.mountain, x, z, s, 0.5);
        grid.stamp(x, z, 4.5 * s);
        minimapDots.push({x, z, r: 4.5 * s, c: '#6a6470'});
    }
    // alien groves: clusters from noise, plus single plants
    for (let z = -HALF + 4; z < HALF - 4; z += 2.4) {
        for (let x = -HALF + 4; x < HALF - 4; x += 2.4) {
            const px = x + (r() - 0.5) * 2, pz = z + (r() - 0.5) * 2;
            const forest = fbm(px * 0.05 + 7, pz * 0.05, 3, 11);
            if (!(forest > 0.57 || r() < 0.025) || !clear(px, pz) || slopeAt(px, pz) > 0.3) continue;
            const pick = r();
            const t = pick < 0.35 ? T.pine1 : pick < 0.55 ? T.pine3 : pick < 0.8 ? T.tree1 : T.tree2;
            scatter(t, px, pz, 0.75 + r() * 0.5);
            grid.stamp(px, pz, 0.7);
            minimapDots.push({x: px, z: pz, r: 1.2, c: '#3d2f52'});
        }
    }
    // rocks and shrubs
    for (let i = 0; i < 70 * S * S; i++) {
        const x = (r() - 0.5) * (MAP - 12), z = (r() - 0.5) * (MAP - 12);
        if (!clear(x, z, -1)) continue;
        const t = [T.rock1, T.rock3, T.rockMoss][Math.floor(r() * 3)];
        const s = 0.6 + r() * 0.9;
        scatter(t, x, z, s, 0.1);
        grid.stamp(x, z, 0.8 * s);
        minimapDots.push({x, z, r: 0.8, c: '#7e7884'});
    }
    for (let i = 0; i < 140 * S * S; i++) {
        const x = (r() - 0.5) * (MAP - 10), z = (r() - 0.5) * (MAP - 10);
        if (roadDist(x, z) < 2.5 || heightAt(x, z) < WATER + 0.3 || Math.hypot(x - START.x, z - START.z) < 26 || Math.hypot(x - ENEMY.x, z - ENEMY.z) < 24) continue;
        scatter(T.bush, x, z, 0.7 + r() * 0.9);
    }
    flush();
    // flux fields: crystals the harvesters mine (they shrink, and go when mined out)
    const ores = [];
    for (const [field, count, spread] of [[ORE, 34, 7.5], [ORE_HOME, 22, 6]]) {
        for (let i = 0; i < count; i++) {
            const a = r() * Math.PI * 2, d = Math.sqrt(r()) * spread;
            const x = field.x + Math.cos(a) * d, z = field.z + Math.sin(a) * d;
            if (roadDist(x, z) < 1.5 || grid.blockedAt(x, z, true)) continue;
            const scale = 0.6 + r() * 0.8;
            const o = place(r() < 0.5 ? T.ore1 : T.ore2, x, z, scale, 0.05);
            ores.push(o);
            world.ores.push({pos: o.position.clone(), obj: o, scale, amount: 300, full: 300});
        }
    }
    // the old fuel depot by the river (nobody's), and a few barrels by the flux field
    for (let i = 0; i < 9; i++) {
        const x = DEPOT.x - 2.5 + (i % 3) * 1.25 + (r() - 0.5) * 0.3, z = DEPOT.z - 1.5 + Math.floor(i / 3) * 1.25 + (r() - 0.5) * 0.3;
        world.props.push(new Prop(world, T.barrel.clone(), x, z, {radius: 0.5, hp: 100, explosive: true, name: 'Fuel barrel'}));
    }
    for (const [x, z] of [[DEPOT.x + 2.5, DEPOT.z - 1], [DEPOT.x + 2.8, DEPOT.z + 2.2], [DEPOT.x - 1, DEPOT.z + 3.5]]) {
        world.props.push(new Prop(world, T.crates.clone(), x, z, {radius: 1.1, hp: 160, explosive: false, name: 'Supply crates'}));
    }
    for (const [x, z] of [[ORE.x + 7, ORE.z + 6], [ORE.x + 8, ORE.z + 6.6], [ORE.x + 7.4, ORE.z + 7.4]]) {
        world.props.push(new Prop(world, T.barrel.clone(), x, z, {radius: 0.5, hp: 100, explosive: true, name: 'Fuel barrel'}));
    }
    // the Swarm's fuel dump
    for (let i = 0; i < 5; i++) {
        const x = ENEMY.x + 7 + (i % 3) * 1.25, z = ENEMY.z - 6 + Math.floor(i / 3) * 1.25;
        world.props.push(new Prop(world, T.barrel.clone(), x, z, {radius: 0.5, hp: 100, explosive: true, name: 'Fuel barrel'}));
    }
    for (const p of world.props) shadows(p.obj);
    return {minimapDots, ores};
}

// ---------------- selection and orders ----------------
let selection = [];
const groups = {};
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();

function toNdc(cx, cy) {
    const r = renderer.domElement.getBoundingClientRect();
    return ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
}
/** where a screen point meets the ground: march along the view ray, then refine */
function groundAt(cx, cy, n = null) {
    ray.setFromCamera(n || toNdc(cx, cy), camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    let t = 0, prev = 0;
    for (let i = 0; i < 600; i++) {
        t += 0.5;
        const p = o.clone().addScaledVector(d, t);
        if (p.y <= heightAt(p.x, p.z)) {
            let a = prev, b = t;
            for (let k = 0; k < 12; k++) {
                const m = (a + b) / 2, q = o.clone().addScaledVector(d, m);
                if (q.y <= heightAt(q.x, q.z)) b = m; else a = m;
            }
            return o.clone().addScaledVector(d, b);
        }
        prev = t;
    }
    // past the map: meet the plane y = 0
    const k = -o.y / d.y;
    return k > 0 ? o.clone().addScaledVector(d, k) : null;
}
const _p = new THREE.Vector3();
function screenOf(v) {
    const r = renderer.domElement.getBoundingClientRect();
    _p.copy(v).project(camera);
    return {x: (_p.x + 1) / 2 * r.width + r.left, y: (1 - _p.y) / 2 * r.height + r.top, z: _p.z};
}
function screenRadius(center, radius) {
    const a = screenOf(center);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(radius);
    const b = screenOf(center.clone().add(right));
    return Math.hypot(b.x - a.x, b.y - a.y);
}
function pick(list, cx, cy, heightOf) {
    let best = null, bd = Infinity;
    for (const u of list) {
        if (u.dead) continue;
        const c = u.pos.clone();
        c.y += heightOf(u) * 0.5;
        const s = screenOf(c);
        const rad = Math.max(12, screenRadius(c, (u.def ? u.def.radius : u.radius) * 1.15));
        const d = Math.hypot(s.x - cx, s.y - cy);
        if (d < rad && d < bd) { bd = d; best = u; }
    }
    return best;
}
const seenThing = (t) => shroud.seen(t.pos.x, t.pos.z);
const mine = () => world.units.filter((u) => u.team === 'player');
/** one of the player's units */
const pickUnit = (cx, cy) => pick(mine(), cx, cy, (u) => u.height);
/** something to attack: an enemy unit or structure, or a barrel or crate (never your own) */
const pickTarget = (cx, cy) => pick(world.units.filter((u) => u.team === 'enemy' && seenThing(u)), cx, cy, (u) => u.height)
    || pick(world.props.filter((p) => p.team !== 'player' && seenThing(p)), cx, cy, (p) => p.height);

function setSelection(list, sound = true) {
    for (const u of selection) u.setSelected(false);
    selection = [...new Set(list)];
    for (const u of selection) u.setSelected(true);
    if (sound && selection.length) { sfx.select(); sfx.ack(selection[0].kind); }
    showSelection();
}

/** send the selection to a point: each unit gets its own spot around it, big ones first */
function orderMove(x, z) {
    if (!selection.length) return;
    const anyVehicle = selection.some((u) => u.vehicle);
    const start = grid.nearestFree(...grid.cell(x, z), anyVehicle);
    if (!start) { sfx.denied(); return; }
    const spots = grid.freeAround(start[0], start[1], false, 600).map(([cx, cz]) => grid.center(cx, cz));
    if (!grid.blockedAt(x, z, anyVehicle)) spots.unshift([x, z]);
    const taken = [];
    const units = [...selection].sort((a, b) => b.def.radius - a.def.radius
        || Math.hypot(a.pos.x - x, a.pos.z - z) - Math.hypot(b.pos.x - x, b.pos.z - z));
    for (const u of units) {
        let spot = null;
        for (const s of spots) {
            if (grid.blockedAt(s[0], s[1], u.vehicle)) continue;
            if (taken.every((t) => Math.hypot(t.x - s[0], t.z - s[1]) >= (t.r + u.def.radius) * 1.15)) { spot = s; break; }
        }
        if (!spot) spot = [x, z];
        taken.push({x: spot[0], z: spot[1], r: u.def.radius});
        u.command(spot[0], spot[1]);
    }
    fx.marker(new THREE.Vector3(x, 0, z));
    sfx.move();
    sfx.ack(units[0].kind, true);
}
function orderAttack(prop) {
    const armed = selection.filter((u) => u.def.range);
    if (!armed.length) { sfx.denied(); return; }
    for (const u of armed) u.attackTarget(prop);
    fx.marker(prop.pos, 0xff4a3a);
    sfx.attack();
    sfx.ack(armed[0].kind, true);
}

// ---------------- placing a structure ----------------
// a finished structure follows the mouse as a see-through ghost: green where it may stand, red where not
const BUILD_REACH = 16;   // how far from your own structures a new one may stand
let placing = null;       // {key, ghost, ok, x, z}
const ghostOk = new THREE.MeshBasicMaterial({color: 0x4dff88, transparent: true, opacity: 0.42, depthWrite: false});
const ghostBad = new THREE.MeshBasicMaterial({color: 0xff4040, transparent: true, opacity: 0.42, depthWrite: false});
const reachRing = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({color: 0x7fe0ff, transparent: true, opacity: 0.35, depthWrite: false}));
reachRing.visible = false;
scene.add(reachRing);

/** may a structure of this key stand at (x, z): '' or why not */
function placeError(key, x, z) {
    const r = footprint(key);
    if (Math.abs(x) > HALF - r - 5 || Math.abs(z) > HALF - r - 5) return 'Too close to the edge';
    if (!shroud.seen(x, z)) return 'Unexplored ground';
    const own = world.props.filter((p) => p.team === 'player' && p.building && !p.dead);
    if (!own.some((p) => Math.hypot(p.pos.x - x, p.pos.z - z) <= BUILD_REACH + p.radius + r)) return 'Too far from the base';
    for (let a = 0; a < 12; a++) {   // the ground under it: no water, cliffs, plants or other structures
        for (const k of [0, 0.45, 0.8]) {
            const px = x + Math.cos(a / 12 * Math.PI * 2) * r * k, pz = z + Math.sin(a / 12 * Math.PI * 2) * r * k;
            if (grid.blockedAt(px, pz, false) || slopeAt(px, pz) > 0.22) return 'The ground is blocked';
        }
    }
    for (const p of world.props) if ((!p.dead || p.building) && Math.hypot(p.pos.x - x, p.pos.z - z) < p.radius + r) return 'The ground is blocked';
    for (const u of world.units) if (Math.hypot(u.pos.x - x, u.pos.z - z) < u.radius + r * 0.9) return 'Units are in the way';
    return '';
}
function startPlacing(key) {
    cancelPlacing();
    const ghost = modelOf(key, 'player').clone();
    ghost.traverse((m) => { if (m.isMesh) { m.material = ghostOk; m.castShadow = false; m.receiveShadow = false; } });
    scene.add(ghost);
    placing = {key, ghost, ok: false, x: 0, z: 0, why: ''};
    canvas.dataset.cursor = 'default';
    flashNote(`Place the ${byKey[key].label} · right click cancels`, 3);
}
function cancelPlacing() {
    if (!placing) return;
    scene.remove(placing.ghost);
    placing = null;
    reachRing.visible = false;
}
function updatePlacing() {
    if (!placing) return;
    const g = mouse.inside ? groundAt(mouse.x, mouse.y) : null;
    placing.ghost.visible = !!g;
    if (!g) return;
    const x = Math.round(g.x * 2) / 2, z = Math.round(g.z * 2) / 2;
    placing.x = x; placing.z = z;
    placing.why = placeError(placing.key, x, z);
    placing.ok = !placing.why;
    placing.ghost.position.set(x, heightAt(x, z) + 0.05, z);
    const mat = placing.ok ? ghostOk : ghostBad;
    placing.ghost.traverse((m) => { if (m.isMesh) m.material = mat; });
    // the reach of the nearest own structure, as a ring on the ground
    let near = null, nd = Infinity;
    for (const p of world.props) {
        if (p.team !== 'player' || !p.building || p.dead) continue;
        const d = Math.hypot(p.pos.x - x, p.pos.z - z);
        if (d < nd) { nd = d; near = p; }
    }
    reachRing.visible = !!near;
    if (near) {
        const R = BUILD_REACH + near.radius;
        reachRing.scale.setScalar(R);
        reachRing.position.set(near.pos.x, near.pos.y + 0.25, near.pos.z);
    }
}
function tryPlace() {
    if (!placing || !game) return;
    updatePlacing();
    if (!placing.ok) { flashNote(placing.why || 'Cannot build there'); sfx.denied(); return; }
    const {key, x, z} = placing;
    cancelPlacing();
    game.place('player', x, z);
    sfx.place();
    flashNote(`${byKey[key].label} going up`);
    updatePanel();
}

// ---------------- mouse ----------------
const box = $('selbox');
let down = null, mouse = {x: 0, y: 0, inside: false}, lastClick = {t: 0, def: null};
const canvas = renderer.domElement;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
    unlockAudio();
    if (!running()) return;
    if (placing && e.button !== 1) {
        if (e.button === 0) tryPlace();
        if (e.button === 2) { cancelPlacing(); flashNote('Placing cancelled - the structure waits on its button'); }
        return;
    }
    if (e.button === 0) down = {x: e.clientX, y: e.clientY, drag: false};
    if (e.button === 1) {   // middle button: grab the ground and drag the map
        e.preventDefault();
        const g = groundAt(e.clientX, e.clientY);
        if (g) down = {x: e.clientX, y: e.clientY, pan: g};
    }
    if (e.button === 2) rightClick(e.clientX, e.clientY);
});
window.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouse = {x: e.clientX, y: e.clientY, inside: e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom};
    if (!down) return;
    if (down.pan) {   // the grabbed ground point stays under the mouse
        const g = groundAt(e.clientX, e.clientY);
        if (g) { cam.x += down.pan.x - g.x; cam.z += down.pan.z - g.z; placeCamera(); }
        return;
    }
    if (!down.drag && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) down.drag = true;
    if (down.drag) {
        const x0 = Math.min(down.x, e.clientX), y0 = Math.min(down.y, e.clientY);
        Object.assign(box.style, {display: 'block', left: `${x0}px`, top: `${y0}px`, width: `${Math.abs(e.clientX - down.x)}px`, height: `${Math.abs(e.clientY - down.y)}px`});
    }
});
window.addEventListener('mouseup', (e) => {
    if (!down) return;
    const d = down;
    down = null;
    if (d.pan || e.button !== 0) return;
    box.style.display = 'none';
    if (d.drag) {
        const x0 = Math.min(d.x, e.clientX), x1 = Math.max(d.x, e.clientX), y0 = Math.min(d.y, e.clientY), y1 = Math.max(d.y, e.clientY);
        const inBox = mine().filter((u) => {
            const s = screenOf(u.pos.clone().setY(u.pos.y + u.height * 0.5));
            return s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1;
        });
        if (e.shiftKey) setSelection([...selection, ...inBox], inBox.length > 0);
        else if (inBox.length) setSelection(inBox);
        return;
    }
    leftClick(e.clientX, e.clientY, e.shiftKey);
});
function leftClick(x, y, shift) {
    const u = pickUnit(x, y);
    if (u) {
        const now = performance.now();
        if (now - lastClick.t < 380 && lastClick.def === u.def) {   // double click: all of that kind on screen
            setSelection(mine().filter((o) => o.def === u.def && onScreen(o.pos)));
        } else if (shift) {
            setSelection(selection.includes(u) ? selection.filter((o) => o !== u) : [...selection, u]);
        } else {
            setSelection([u]);
        }
        lastClick = {t: now, def: u.def};
        return;
    }
    if (!selection.length) return;
    // with units selected, a click on the map is an order (as in the classic games)
    command(x, y);
}
function rightClick(x, y) {
    if (selection.length) command(x, y);
}
function command(x, y) {
    const target = pickTarget(x, y);
    if (target) { orderAttack(target); return; }
    const g = groundAt(x, y);
    if (!g) return;
    if (Math.abs(g.x) > HALF - 3 || Math.abs(g.z) > HALF - 3) { sfx.denied(); return; }
    orderMove(g.x, g.z);
}
function onScreen(p) {
    const s = screenOf(p);
    const r = canvas.getBoundingClientRect();
    return s.x >= r.left && s.x <= r.right && s.y >= r.top && s.y <= r.bottom;
}
canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cam.dist = THREE.MathUtils.clamp(cam.dist * (e.deltaY > 0 ? 1.1 : 0.9), cam.minDist, cam.maxDist);
}, {passive: false});

// cursor: arrow, select, move, attack or "cannot go there"
function updateCursor() {
    if (!mouse.inside || down || placing) return;
    let c = 'default';
    if (pickUnit(mouse.x, mouse.y)) c = 'sel';
    else if (selection.length) {
        if (selection.some((u) => u.def.range) && pickTarget(mouse.x, mouse.y)) c = 'attack';
        else {
            const g = groundAt(mouse.x, mouse.y);
            const veh = selection.some((u) => u.vehicle);
            c = g && !grid.blockedAt(g.x, g.z, veh) ? 'move' : 'no';
        }
    }
    canvas.dataset.cursor = c;
}

// ---------------- the view cube ----------------
// a small 3D cube in the corner that turns with the camera: drag it to turn and tilt the view, click a side to look
// from there (N E S W, TOP), double-click or Home for the classic view
const cubeEl = $('cube');
let cubeDrag = null, turn = null;   // turn: an eased move of the view to a yaw/pitch
function turnTo(yaw, pitch) {
    const dy = Math.atan2(Math.sin(yaw - cam.yaw), Math.cos(yaw - cam.yaw));   // the short way round
    turn = {yaw: cam.yaw + dy, pitch: THREE.MathUtils.clamp(pitch, PITCH_MIN, PITCH_MAX)};
}
function updateCube(dt) {
    if (turn) {
        const k = Math.min(1, dt * 7);
        cam.yaw += (turn.yaw - cam.yaw) * k;
        cam.pitch += (turn.pitch - cam.pitch) * k;
        if (Math.abs(turn.yaw - cam.yaw) < 0.002 && Math.abs(turn.pitch - cam.pitch) < 0.002) { cam.yaw = turn.yaw; cam.pitch = turn.pitch; turn = null; }
    }
    cubeEl.style.transform = `rotateX(${(-cam.pitch * 180 / Math.PI).toFixed(2)}deg) rotateY(${(-cam.yaw * 180 / Math.PI).toFixed(2)}deg)`;
}
const FACE_VIEW = {n: [Math.PI, null], s: [0, null], e: [Math.PI / 2, null], w: [-Math.PI / 2, null], top: [null, PITCH_MAX]};
$('viewcube').addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    unlockAudio();
    cubeDrag = {x: e.clientX, y: e.clientY, yaw: cam.yaw, pitch: cam.pitch, moved: false, face: e.target.dataset.face};
    turn = null;
});
window.addEventListener('mousemove', (e) => {
    if (!cubeDrag) return;
    const dx = e.clientX - cubeDrag.x, dy = e.clientY - cubeDrag.y;
    if (Math.hypot(dx, dy) > 3) cubeDrag.moved = true;
    if (!cubeDrag.moved) return;
    cam.yaw = cubeDrag.yaw - dx * 0.012;
    cam.pitch = THREE.MathUtils.clamp(cubeDrag.pitch + dy * 0.008, PITCH_MIN, PITCH_MAX);
});
window.addEventListener('mouseup', () => {
    if (!cubeDrag) return;
    const c = cubeDrag;
    cubeDrag = null;
    if (c.moved || !c.face) return;
    const [yaw, pitch] = FACE_VIEW[c.face];
    turnTo(yaw ?? cam.yaw, pitch ?? (c.face === 'top' ? PITCH_MAX : Math.min(cam.pitch, PITCH0)));
    sfx.tab();
});
$('viewcube').addEventListener('dblclick', () => turnTo(0, PITCH0));
$('cubehome').addEventListener('click', (e) => { e.stopPropagation(); turnTo(0, PITCH0); sfx.tab(); });

// ---------------- keyboard ----------------
const keys = new Set();
let lastGroupKey = {n: null, t: 0};
window.addEventListener('keydown', (e) => {
    keys.add(e.key.toLowerCase());
    if (e.key === 'm' || e.key === 'M') { unlockAudio(); setMuted(!isMuted()); showMute(); flashNote(isMuted() ? 'Sound off (M)' : 'Sound on (M)'); }
    if (!running()) return;
    if (e.key === 'Escape') { if (placing) cancelPlacing(); else setSelection([], false); }
    if (e.key === 'Home') turnTo(0, PITCH0);   // back to the classic view
    if (e.key.toLowerCase() === 'x' && !e.ctrlKey) { for (const u of selection) u.stop(); }
    if (e.key === 'p' || e.key === 'P') { paused = !paused; $('paused').style.display = paused ? 'flex' : 'none'; }
    if (e.key === 'Tab') { e.preventDefault(); showTab(tab === 's' ? 'u' : 's'); sfx.tab(); }
    if (/^[1-9]$/.test(e.key)) {
        if (e.ctrlKey) { e.preventDefault(); groups[e.key] = [...selection]; flashNote(`Team ${e.key} set`); }
        else if (groups[e.key]) {
            const alive = groups[e.key].filter((u) => world.units.includes(u));
            setSelection(alive);
            const now = performance.now();
            if (lastGroupKey.n === e.key && now - lastGroupKey.t < 400 && alive.length) {   // twice: jump to the team
                cam.x = alive.reduce((s, u) => s + u.pos.x, 0) / alive.length;
                cam.z = alive.reduce((s, u) => s + u.pos.z, 0) / alive.length;
            }
            lastGroupKey = {n: e.key, t: now};
        }
    }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

function scroll(dt) {
    let dx = 0, dz = 0;
    if (keys.has('arrowleft') || keys.has('a')) dx -= 1;
    if (keys.has('arrowright') || keys.has('d')) dx += 1;
    if (keys.has('arrowup') || keys.has('w')) dz -= 1;
    if (keys.has('arrowdown') || keys.has('s')) dz += 1;
    if (mouse.inside && !down) {
        const r = canvas.getBoundingClientRect(), m = 14;
        if (mouse.x < r.left + m) dx -= 1;
        if (mouse.x > r.right - m) dx += 1;
        if (mouse.y < r.top + m) dz -= 1;
        if (mouse.y > r.bottom - m) dz += 1;
    }
    if (keys.has('q')) cam.yaw += 1.6 * dt;
    if (keys.has('e')) cam.yaw -= 1.6 * dt;
    // screen right / screen down, on the ground, for the current turn of the view
    const speed = (24 + cam.dist * 0.5) * dt, c = Math.cos(cam.yaw), s = Math.sin(cam.yaw);
    cam.x += (dx * c + dz * s) * speed;
    cam.z += (-dx * s + dz * c) * speed;
}

// ---------------- sidebar: radar and selection ----------------
const radar = $('radar'), rg = radar.getContext('2d');
const RS = radar.width;
const radarBase = document.createElement('canvas');
function drawRadarBase(dots) {
    radarBase.width = radarBase.height = RS;
    const g = radarBase.getContext('2d');
    const img = g.createImageData(RS, RS);
    const col = new THREE.Color(), n = new THREE.Vector3();
    for (let py = 0; py < RS; py++) {
        for (let px = 0; px < RS; px++) {
            const x = (px + 0.5) / RS * MAP - HALF, z = (py + 0.5) / RS * MAP - HALF;
            const h = heightAt(x, z);
            if (h < WATER) col.setRGB(0.06, 0.34, 0.44);
            else {
                colorAt(x, z, col);
                normalAt(x, z, n);
                col.multiplyScalar(0.55 + 0.6 * Math.max(0, n.dot(SUN_DIR)));
            }
            const i = (py * RS + px) * 4;
            img.data[i] = Math.min(255, col.r * 255); img.data[i + 1] = Math.min(255, col.g * 255); img.data[i + 2] = Math.min(255, col.b * 255); img.data[i + 3] = 255;
        }
    }
    g.putImageData(img, 0, 0);
    for (const d of dots) {
        g.fillStyle = d.c;
        g.beginPath();
        g.arc((d.x + HALF) / MAP * RS, (d.z + HALF) / MAP * RS, Math.max(1, d.r / MAP * RS), 0, Math.PI * 2);
        g.fill();
    }
    g.fillStyle = '#4fd8e8';   // the flux fields
    g.globalAlpha = 0.35;
    for (const o of ORES) {
        g.beginPath();
        g.arc((o.x + HALF) / MAP * RS, (o.z + HALF) / MAP * RS, 7 / MAP * RS, 0, Math.PI * 2);
        g.fill();
    }
    g.globalAlpha = 1;
}
// the shroud on the radar: black where nobody has looked yet
const radarShroud = document.createElement('canvas');
radarShroud.width = radarShroud.height = MAP;
function drawRadarShroud() {
    const g = radarShroud.getContext('2d');
    const img = g.createImageData(MAP, MAP);
    for (let i = 0; i < MAP * MAP; i++) { img.data[i * 4 + 3] = 255 - shroud.data[i]; }
    g.putImageData(img, 0, 0);
    shroud.dirty = false;
}
const toRadar = (x, z) => [(x + HALF) / MAP * RS, (z + HALF) / MAP * RS];
function drawRadar() {
    rg.drawImage(radarBase, 0, 0);
    if (shroud.enabled) {
        if (shroud.dirty) drawRadarShroud();
        rg.imageSmoothingEnabled = true;
        rg.drawImage(radarShroud, 0, 0, RS, RS);
    }
    // without a working sensor array the radar shows only our own forces
    const sensors = !game || game.sensors();
    for (const p of world.props) {
        if (p.dead || !seenThing(p)) continue;
        if (p.team === 'enemy' && !sensors) continue;
        const [x, y] = toRadar(p.pos.x, p.pos.z);
        rg.fillStyle = p.team === 'enemy' ? '#ff3b30' : p.team === 'player' ? '#5ce8ff' : p.explosive ? '#e0b040' : '#b08850';
        const s = p.building ? (p.turret ? 4 : 8) : 3;
        rg.fillRect(x - s / 2, y - s / 2, s, s);
    }
    for (const u of world.units) {
        if (u.team === 'enemy' && (!sensors || !seenThing(u))) continue;
        const [x, y] = toRadar(u.pos.x, u.pos.z);
        rg.fillStyle = u.team === 'enemy' ? '#ff5040' : u.selected ? '#ffffff' : '#5ce8ff';
        const s = u.vehicle ? 4 : 2.5;
        rg.fillRect(x - s / 2, y - s / 2, s, s);
    }
    // the part of the map in view
    const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => groundAt(0, 0, new THREE.Vector2(a, b)));
    if (corners.every(Boolean)) {
        rg.strokeStyle = 'rgba(255,255,255,0.9)';
        rg.lineWidth = 1;
        rg.beginPath();
        corners.forEach((c, i) => { const [x, y] = toRadar(c.x, c.z); i ? rg.lineTo(x, y) : rg.moveTo(x, y); });
        rg.closePath();
        rg.stroke();
    }
    if (!sensors) {
        rg.fillStyle = 'rgba(0,0,0,0.6)';
        rg.fillRect(0, RS - 18, RS, 18);
        rg.fillStyle = '#ffb36b';
        rg.font = '10px Consolas, monospace';
        rg.textAlign = 'center';
        rg.fillText(game && game.structure('player', 'radar') ? 'SENSORS OFFLINE: LOW POWER' : 'NO SENSOR ARRAY', RS / 2, RS - 6);
    }
}
let radarDrag = false;
const radarMove = (e) => {
    const r = radar.getBoundingClientRect();
    cam.x = (e.clientX - r.left) / r.width * MAP - HALF;
    cam.z = (e.clientY - r.top) / r.height * MAP - HALF;
};
radar.addEventListener('mousedown', (e) => {
    unlockAudio();
    if (e.button === 0) { radarDrag = true; radarMove(e); }
    if (e.button === 2 && selection.length) {   // right click on the radar sends the selection there
        const r = radar.getBoundingClientRect();
        orderMove((e.clientX - r.left) / r.width * MAP - HALF, (e.clientY - r.top) / r.height * MAP - HALF);
    }
});
radar.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('mousemove', (e) => { if (radarDrag) radarMove(e); });
window.addEventListener('mouseup', () => { radarDrag = false; });

function showSelection() {
    const el = $('selinfo');
    if (!selection.length) { el.innerHTML = '<div class="muted">No units selected</div>'; return; }
    const counts = new Map();
    for (const u of selection) {
        const c = counts.get(u.def.name) || {n: 0, vehicle: u.vehicle};
        c.n++;
        counts.set(u.def.name, c);
    }
    el.innerHTML = [...counts].map(([n, c]) => `<div class="row"><span class="icon ${c.vehicle ? 'veh' : 'inf'}"></span>${n}<b>&times;${c.n}</b></div>`).join('');
}
let noteT = 0;
function flashNote(text, seconds = 1.6) {
    const n = $('note');
    n.textContent = text;
    n.style.opacity = 1;
    noteT = seconds;
}

// ---------------- build panel: structures and forces ----------------
let game = null, level = null, started = false, paused = false, alarmT = 0;
const running = () => started && game && !game.over;
const buttons = {};
let tab = 's';
function showTab(t) {
    tab = t;
    $('build-s').style.display = t === 's' ? '' : 'none';
    $('build-u').style.display = t === 'u' ? '' : 'none';
    for (const b of document.querySelectorAll('.tab')) b.classList.toggle('on', b.dataset.tab === t);
}
for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => { showTab(b.dataset.tab); sfx.tab(); });
const showMute = () => { $('mute').textContent = isMuted() ? '🔇' : '🔊'; $('mute').title = isMuted() ? 'Sound off (M)' : 'Sound on (M)'; };
$('mute').addEventListener('click', () => { unlockAudio(); setMuted(!isMuted()); showMute(); });
showMute();
// every button in the menus answers with a small click
document.addEventListener('mouseover', (e) => { if (e.target.closest?.('button')) sfx.hover(); });
document.addEventListener('click', (e) => { if (e.target.closest?.('.go, .mission, .link')) sfx.click(); });

function buildPanel() {
    for (const b of BUILD) {
        if (!game.allowed('player', b.key)) continue;
        const btn = document.createElement('button');
        btn.className = 'bbtn';
        btn.title = `${b.label}: $${b.cost}. ${b.tip}${isStructure(b.key) ? `\nPower ${POWER_TXT(b.key)}` : ''}\n(left click: build, right click: cancel)`;
        btn.innerHTML = `<span class="bar"></span><span class="nm">${b.label}</span><span class="cost">$${b.cost}</span><span class="cnt"></span>`;
        btn.addEventListener('click', () => {
            unlockAudio();
            if (!running()) return;
            if (game.ready.player === b.key) { startPlacing(b.key); return; }
            const why = game.order('player', b.key);
            if (why) { flashNote(why); sfx.denied(); } else sfx.move();
            updatePanel();
        });
        btn.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            if (!running()) return;
            if (placing && placing.key === b.key) cancelPlacing();
            if (game.cancel('player', b.key)) { flashNote(`${b.label} cancelled`); updatePanel(); }
        });
        $(isStructure(b.key) ? 'build-s' : 'build-u').appendChild(btn);
        buttons[b.key] = btn;
    }
}
const POWER_TXT = (key) => { const v = POWER[key] || 0; return v > 0 ? `+${v}` : `${v}`; };
let wasLow = false;
function updatePanel() {
    if (!game) return;
    for (const b of BUILD) {
        const btn = buttons[b.key];
        if (!btn) continue;
        const st = game.status('player', b.key);
        btn.classList.toggle('off', !!st.need || st.busy);
        btn.classList.toggle('poor', !st.need && !st.affordable && !st.count && !st.ready);
        btn.classList.toggle('ready', st.ready);
        const cost = st.ready ? 'PLACE ▸' : st.need ? `needs ${NAMES[st.need]}` : `$${b.cost}`;
        if (btn._cost !== cost) { btn._cost = cost; btn.querySelector('.cost').textContent = cost; }
        if (btn._need && !st.need) { btn.classList.add('new'); setTimeout(() => btn.classList.remove('new'), 3000); }
        btn._need = st.need;
        btn.querySelector('.bar').style.width = `${Math.round(st.working * 100)}%`;
        btn.querySelector('.cnt').textContent = st.count ? String(st.count) : '';
    }
    $('tab-s').classList.toggle('alert', !!game.ready.player && tab !== 's');
    // power
    const pw = game.power.player;
    const f = pw.made ? Math.min(1, pw.used / pw.made) : 1;
    $('pfill').style.width = `${Math.round(f * 100)}%`;
    $('power').classList.toggle('low', pw.low);
    $('ptext').textContent = `${pw.low ? 'LOW POWER' : 'POWER'} · using ${pw.used} of ${pw.made}`;
    if (pw.low && !wasLow) { flashNote('LOW POWER: build a Reactor', 3); sfx.powerDown(); sfx.say('Low power', 'lowpower', 15); }
    if (!pw.low && wasLow) { sfx.powerUp(); sfx.say('Power restored', 'power', 10); }
    wasLow = pw.low;
    // intel
    const it = game.intel();
    $('intel').innerHTML = !it.sensors ? 'no sensor data · build a Sensor Array'
        : it.known ? `NEXT WAVE <b>${it.type.toUpperCase()}</b> in ${clock(it.in)}` : `next Swarm wave in ${clock(it.in)}`;
    $('intel').classList.toggle('hot', it.known);
}
let objShown = 0;
function showObjectives(shown) {
    $('objectives').style.display = 'block';
    // only a newly shown objective slides in
    $('objlist').innerHTML = shown.map((o, i) => `<li class="${o.done ? 'done' : ''}${i >= objShown ? ' fresh' : ''}"><span class="box">${o.done ? '✔' : ''}</span>${o.text}${o.note && !o.done ? ` <em>${o.note}</em>` : ''}</li>`).join('');
    objShown = shown.length;
}

// ---------------- missions: the menu, the briefing, the start ----------------
function showMenu() {
    const prog = loadProgress();
    $('loadtrack').style.display = 'none';
    $('loadtext').textContent = 'CAMPAIGN · THE MOON KESSAR';
    $('brief').style.display = 'none';
    $('menu').style.display = 'flex';
    $('missions').innerHTML = '';
    for (const L of LEVELS) {
        const open = L.id <= prog.open, stars = prog.stars[L.id] || 0;
        const b = document.createElement('button');
        b.className = `mission${open ? '' : ' locked'}`;
        b.innerHTML = `<span class="num">${String(L.id).padStart(2, '0')}</span><span class="mn">${open ? L.name : 'LOCKED'}</span><span class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>`;
        b.title = open ? `Mission ${L.id}: ${L.name}` : 'Win the mission before it to open this one';
        if (open) b.addEventListener('click', () => { unlockAudio(); sfx.select(); showBrief(L); });
        $('missions').appendChild(b);
    }
}
function showBrief(L) {
    $('menu').style.display = 'none';
    $('brief').style.display = 'block';
    $('loadtext').textContent = `MISSION ${L.id}`;
    $('bname').textContent = L.name;
    $('btext').innerHTML = L.brief;
    $('bobj').innerHTML = L.sequential ? '<li>Follow the objectives as they come in</li>' : L.objectives.map((o) => `<li>${o.text}</li>`).join('');
    $('btip').textContent = `Tip: ${L.tip}`;
    $('go').onclick = () => { unlockAudio(); beginMission(L); };
}
$('back').addEventListener('click', () => showMenu());

function beginMission(L) {
    level = L;
    const P = START, E = ENEMY;
    for (const [key, dx, dz, exit] of L.player.buildings) makeStructure('player', key, P.x + dx, P.z + dz, false, exit);
    for (const [key, dx, dz] of L.enemy.buildings) makeStructure('enemy', key, E.x + dx, E.z + dz, false, [0, 1]);
    const spawnUnit = (team, key, x, z, h = Math.PI * 0.8) => {
        const u = new Unit(world, defs[key], x, z, h, team);
        world.units.push(u);
        return u;
    };
    game = new Game(world, L, {
        unit: (team, key, b) => {
            const u = spawnUnit(team, key, b.exit.x, b.exit.z, Math.atan2(b.rally.x - b.exit.x, b.rally.z - b.exit.z));
            if (key !== 'harvester') {
                if (team === 'player') u.command(b.rally.x + (Math.random() - 0.5) * 4, b.rally.z + (Math.random() - 0.5) * 4);
                else u.goTo(E.x + (Math.random() - 0.5) * 16, E.z + 20 + (Math.random() - 0.5) * 8);
            }
            return u;
        },
        structure: makeStructure,
    }, {
        credits: (n, gained) => {
            $('cr').textContent = `◆ ${Math.floor(n).toLocaleString('en-US')}`;
            if (gained) { $('credits').classList.remove('gain'); void $('credits').offsetWidth; $('credits').classList.add('gain'); sfx.credits(); }
        },
        ready: (key) => {
            flashNote(`${byKey[key].label} ready: click its button to place it`, 3.5);
            sfx.ready();
            sfx.say('Construction complete', 'built', 3);
            if (tab !== 's') $('tab-s').classList.add('alert');
            updatePanel();
        },
        objectives: (shown) => showObjectives(shown),
        ended: (won, st) => endScreen(won, st),
    });
    world.game = game;
    for (const [key, dx, dz] of L.player.units) spawnUnit('player', key, P.x + dx, P.z + dz);
    for (const [key, dx, dz] of L.enemy.units) game.newEnemy(spawnUnit('enemy', key, E.x + dx, E.z + dz, 0));
    const refinery = game.structure('player', 'refinery');
    for (let i = 0; i < (L.player.harvesters || 0) && refinery; i++) spawnUnit('player', 'harvester', refinery.dock.x + i * 4, refinery.dock.z + i * 2, 0);
    game.events.credits(game.credits.player, 0);
    $('mname').textContent = `MISSION ${L.id} · ${L.name}`;
    $('brandsub').textContent = `MISSION ${L.id} · ${L.name}`;
    buildPanel();
    showTab('s');
    game.begin();
    updatePanel();
    showSelection();
    world.note = flashNote;
    reveal();
    started = true;
    $('loading').classList.add('done');
    setTimeout(() => $('loading').remove(), 900);
    flashNote(`Mission ${L.id}: ${L.name}`, 2.5);
    sfx.missionStart();
    setTimeout(() => sfx.say(`Mission ${L.id}. ${L.name.toLowerCase()}.`, 'start'), 900);
    // alarms: the base or units out of sight under attack
    world.onHit = (t, from) => {
        if (t.team !== 'player') return;
        if (t.building) {
            if (!alarmT) { alarmT = 25; sfx.siren(); sfx.say('Our base is under attack', 'base', 25); flashNote(`${t.name} under attack!`, 2.5); }
        } else if (!onScreen(t.pos)) sfx.say('Our units are under attack', 'units', 30);
    };
}
function reveal() {
    for (const u of world.units) if (u.team === 'player') shroud.reveal(u.pos.x, u.pos.z, u.def.sight);
    for (const p of world.props) if (p.team === 'player' && !p.dead) shroud.reveal(p.pos.x, p.pos.z, p.radius + 11);
}

// ---------------- start ----------------
async function start() {
    resize();
    placeCamera();
    const gl = await loadModels();
    defs = unitDefs(gl);
    const {minimapDots, ores} = dressMap(gl);
    drawRadarBase(minimapDots);
    shroud.patchObject(scene);   // everything on the map so far darkens under the shroud
    window.ironfront = {world, cam, THREE, shroud, version: VERSION, get game() { return game; }, levels: LEVELS};   // for testing from the browser console
    // ?m=N goes straight to the briefing of an open mission (next mission / retry)
    const want = Number(new URLSearchParams(location.search).get('m'));
    const L = LEVELS.find((l) => l.id === want);
    if (L && L.id <= loadProgress().open) { showMenu(); showBrief(L); } else showMenu();

    const clk = new THREE.Clock();
    let cursorT = 0, radarT = 0, revealT = 0, panelT = 0, t = 0;
    renderer.setAnimationLoop(() => {
        const dt = Math.min(0.05, clk.getDelta());
        t += dt;
        if (started) scroll(dt);
        if (started && !paused && game) {
            for (let i = timers.length - 1; i >= 0; i--) {
                timers[i].t -= dt;
                if (timers[i].t <= 0) { const f = timers[i].fn; timers.splice(i, 1); f(); }
            }
            game.update(dt);
            for (const u of [...world.units]) u.update(dt);
            for (const p of world.props) p.update(dt);
            world.corpses = world.corpses.filter((c) => c.updateCorpse(dt));
            if (selection.some((u) => u.dead)) setSelection(selection.filter((u) => !u.dead), false);
            if ((revealT -= dt) <= 0) { revealT = 0.2; reveal(); }
            if ((panelT -= dt) <= 0) { panelT = 0.1; updatePanel(); }
            if (alarmT > 0) alarmT = Math.max(0, alarmT - dt);
        }
        fx.update(dt, camera);
        water.material.uniforms.uTime.value = t;
        for (const o of ores) if (o.parent) o.rotation.y += dt * 0.15;   // the crystals turn slowly
        updateCube(dt);
        placeCamera(fx.shake);
        updatePlacing();
        if ((cursorT -= dt) <= 0) { cursorT = 0.08; updateCursor(); }
        if ((radarT -= dt) <= 0) { radarT = 0.1; drawRadar(); }
        if (noteT > 0 && (noteT -= dt) <= 0) $('note').style.opacity = 0;
        renderer.render(scene, camera);
    });
}

// ---------------- the end of a mission ----------------
const go = (m) => { location.search = m ? `?m=${m}` : ''; };
function endScreen(won, st) {
    cancelPlacing();
    const prog = saveResult(level.id, st.stars);
    const next = LEVELS.find((l) => l.id === level.id + 1);
    const last = won && !next;
    $('endtitle').textContent = last ? 'CAMPAIGN COMPLETE' : won ? 'MISSION ACCOMPLISHED' : 'MISSION FAILED';
    $('endtitle').className = won ? 'won' : 'lost';
    $('endtext').textContent = last ? 'The Swarm is broken. Kessar is ours.' : won ? `${level.name}: every objective complete.` : 'Our base has fallen. The Swarm holds the moon.';
    $('endstars').innerHTML = won ? [1, 2, 3].map((i) => `<span class="${i <= st.stars ? 'on' : ''}">★</span>`).join('') : '';
    $('endstarsnote').textContent = won ? `★ win · ★ under ${clock(st.par)} · ★ and no structure lost${prog.stars[level.id] > st.stars ? ` · best: ${prog.stars[level.id]}★` : ''}` : '';
    $('endstats').innerHTML = [['Time', clock(st.time)], ['Units built', st.built], ['Units lost', st.lost], ['Structures lost', st.buildingsLost],
        ['Swarm units destroyed', st.killed], ['Swarm structures razed', st.razed], ['Flux harvested', `◆ ${Math.floor(st.earned).toLocaleString('en-US')}`]]
        .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    $('next').style.display = won && next ? '' : 'none';
    $('next').onclick = () => go(next.id);
    $('retry').onclick = () => go(level.id);
    $('tomenu').onclick = () => go(0);
    setTimeout(() => { $('end').style.display = 'flex'; (won ? sfx.victory : sfx.defeat)(); sfx.say(won ? 'Mission accomplished' : 'Mission failed', 'end'); }, 2500);
}

start().catch((e) => {
    console.error(e);
    $('loadtext').textContent = `Could not start: ${e.message}`;
});
