// main.js - IRON FRONT client: renderer and the locked third-person camera, the island, everyone's avatars
// (interpolated from the authority, your own one predicted), WASD input, click-to-select interactions,
// roof fading, commander arrows, effects, and the glue between the network (net.js) and the screens (ui.js).
import * as THREE from 'three';
import {buildWorld, heightAt} from './scene.js';
import {makePerson, animatePerson, setHealth, makePet, makeSack} from './people.js';
import {Net, cleanCode} from './net.js';
import {ui, bindUI, renderLobby, renderHUD, renderResults, toast, statusBar, lobbyMsg, openDialog, closeDialog, openDecrees, openStore, show, $} from './ui.js';
import {INTERACT, GEAR, fmtTime} from './rules.js';
import {NPCS, STATIONS, COVE, inBox} from './island.js';
import {field} from './physics.js';
import {speedOf} from './simplay.js';
import {taxRate} from './simnpc.js';
import {stallOpen} from './simplay.js';
import {sfx, music, unlockAudio, setMuted, isMuted} from './sound.js';
import {VERSION, BUILT} from './version.js';

console.log(`IRON FRONT v${VERSION} (built ${BUILT})`);
$('ver').textContent = `v${VERSION}`;
const F = field();
const params = new URLSearchParams(location.search);
const DEV = params.has('dev');

// ---------------- renderer, scene, light, camera ----------------
const renderer = new THREE.WebGLRenderer({antialias: true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
$('view').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const sky = new THREE.Color(0x9cc6d8);
scene.background = sky;
scene.fog = new THREE.Fog(sky, 60, 140);
const hemi = new THREE.HemisphereLight(0xfff2d8, 0x4a5a3a, 1.2);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe2b0, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, {left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 160});
scene.add(sun, sun.target);
const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 400);
const CAM = new THREE.Vector3(0, 25, 18.5);       // fixed angle and distance: never rotated or zoomed by the mouse
const camFocus = new THREE.Vector3(-65, 0, 50);
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; if (camera.view && camera.view.enabled) camera.clearViewOffset(); camera.updateProjectionMatrix(); }
addEventListener('resize', resize);
resize();
const world = buildWorld(scene);

// ---------------- state from the network ----------------
let V = null;                    // latest view from the authority
let vT = 0, vAt = 0;             // match time in that view, and when it arrived
let speedMul = 1;
const ents = new Map();          // id -> {obj, kind, x, z, dir, tx, tz, tdir, moving, seen}
const sacks = new Map();         // sack id -> mesh
const pets = new Map();          // actor id -> pet mesh
let me = null, spectating = null, selected = null, hovered = null, hintText = '', hintT = 0, danger = 0;
const local = {x: 0, z: 0, ok: false, dir: 0};

const net = new Net({
    view(v) {
        const prevPhase = V && V.phase, prevMatch = V && V.match && V.match.id;
        V = v;
        me = net.pid;
        if (v.match) { vT = v.match.t; vAt = performance.now(); speedMul = v.dev.speed || 1; }
        if (v.phase === 'match' && (prevPhase !== 'match' || prevMatch !== v.match.id)) enterMatch();
        if (v.phase !== 'match' && prevPhase === 'match') leaveMatch();
        if (v.match && v.match.news.length) for (const n of v.match.news) if (n.id > (lastNews[v.match.id] || 0)) { lastNews[v.match.id] = n.id; if (n.kind === 'big' || n.kind === 'decree' || n.kind === 'bad') { toast(n.text, n.kind === 'decree' ? 'big' : n.kind); if (n.kind === 'bad') sfx.alert(); } }
        refresh();
    },
    pos(list, t) {
        vT = t; vAt = performance.now();
        const now = performance.now();
        for (const [id, x, z, dir, mv] of list) {
            const e = ents.get(id);
            if (!e) continue;
            e.tx = x; e.tz = z; e.tdir = dir; e.moving = !!mv; e.seen = now;
            if (!e.placed) { e.x = x; e.z = z; e.dir = dir; e.placed = true; }
        }
    },
    msg(m) {
        if (m.type === 'toast') { toast(m.text, m.kind); if (m.kind === 'bad') sfx.denied(); else if (m.kind === 'good') sfx.ready(); }
        else if (m.type === 'receipt') { toast(`${m.n > 0 ? '+' : ''}${m.n} coins · ${m.why} · balance ${m.wallet}`, 'coin'); sfx.credits(); }
        else if (m.type === 'fx') fxEvent(m);
        else if (m.type === 'cutscene') escapeScene(() => { if (V && V.phase === 'results') renderResults(V, me); });
        else if (m.type === 'store') { openStore(); sfx.objective(); }
    },
    status(text, kind) { statusBar(text, kind); },
    closed() { V = null; leaveMatch(); renderLobby(null); },
});
const lastNews = {};

// ---------------- the lobby ----------------
bindUI(async (what, d) => {
    unlockAudio();
    sfx.click();
    const name = () => { const n = $('name').value.trim() || 'Villager'; localStorage.setItem('ironfront.name', n); return n; };
    try {
        if (what === 'create') { lobbyMsg('Opening a room...'); await net.create(name()); lobbyMsg(''); }
        else if (what === 'test') { lobbyMsg('Starting a test round...'); await net.test(name(), d.role, +$('botcount').value || 5); lobbyMsg(''); }
        else if (what === 'speed') net.send({type: 'act', a: 'dev', speed: +d.speed});
        else if (what === 'cfg') net.send({type: 'act', a: 'cfg', boatVisits: +d.boatVisits});
        else if (what === 'join') { lobbyMsg('Joining...'); await net.join(cleanCode($('joincode').value), name()); lobbyMsg(''); }
        else if (what === 'leave') { net.leave(); location.href = location.pathname + (net.mode === 'local' ? '?net=local' : ''); }
        else if (what === 'lobby') {
            const m = {type: 'act', a: d.a};
            if (d.target) m.target = d.target;
            if (d.a === 'ready') m.on = !!d.on;
            if (d.a === 'dev') { m.speed = +d.speed; m.offer = d.offer === true || d.offer === 'true'; m.boat = d.boat === true; m.hand = d.hand ? JSON.parse(d.hand) : null; }
            net.send(m);
        } else if (what === 'willing') net.send({type: 'act', a: 'willing', on: !(V && V.players[me] && V.players[me].willing)});
        else if (what === 'act') act(d.a, d);
        else if (what === 'decrees') openDecrees(V, nowT());
        else if (what === 'pick') { ui.decreePick[d.lot] = d.k; refresh(); }
        else if (what === 'decree') { act('decree', {major: ui.decreePick.major, mini: ui.decreePick.mini}); show('decree', false); }
        else if (what === 'close') { show(d.id, false); if (d.id === 'dialog') closeDialog(); }
        else if (what === 'store') openStore();
        else if (what === 'fire') fire();
        else if (what === 'spec') spectate(+d.d);
        else if (what === 'again') net.send({type: 'act', a: 'again'});
        else if (what === 'endCut') ui.endCut && ui.endCut();
        else if (what === 'devSkip') act('devSkip', {});
        else if (what === 'devBoat') act('devBoat', {});
    } catch (e) { lobbyMsg(e.message); statusBar('', ''); }
});
function act(a, d = {}) {
    const m = {type: 'act', a, mid: V && V.match && V.match.id};
    for (const k of ['target', 'job', 'route', 'item', 'from', 'guard', 'major', 'mini', 'visit']) if (d[k]) m[k] = d[k];
    if ('on' in d) m.on = !!d.on;
    net.send(m);
}
// recover after a refresh: rejoin the room this tab was in
const saved = JSON.parse(sessionStorage.getItem('ironfront.room') || 'null');
if (saved && saved.code) {
    lobbyMsg('Reconnecting to room ' + saved.code + '...');
    net.join(saved.code, saved.name).then(() => lobbyMsg('')).catch((e) => { lobbyMsg(e.message); net.forget(); });
}
if (params.get('room')) $('joincode').value = cleanCode(params.get('room'));
if (params.has('test') && !(saved && saved.code)) {
    const role = params.get('test') === 'emperor' ? 'emperor' : 'villager';
    net.test(localStorage.getItem('ironfront.name') || 'Tester', role, +params.get('bots') || 5).catch((e) => lobbyMsg(e.message));
}
$('loading').remove();

// ---------------- entering / leaving a match ----------------
function clearEnts() {
    for (const e of ents.values()) scene.remove(e.obj);
    ents.clear();
    for (const s of sacks.values()) scene.remove(s);
    sacks.clear();
    for (const p of pets.values()) scene.remove(p);
    pets.clear();
    local.ok = false;
    selected = hovered = null;
}
function enterMatch() {
    clearEnts();
    for (const [k, n] of Object.entries(NPCS)) addEnt('npc:' + k, 'npc', makePerson('npc', n.color, n.name.split(' ').slice(-1)[0]), n.x, n.z, {role: n.role, key: k});
    sfx.missionStart();
    music.start && music.start();
    show('results', false);
}
function leaveMatch() {
    clearEnts();
    for (const id of ['decree', 'dialog', 'store', 'uprising', 'emperor']) show(id, false);
    ui.dialog = null;
}
function addEnt(id, kind, obj, x, z, extra = {}) {
    obj.position.set(x, heightAt(x, z), z);
    scene.add(obj);
    const e = {id, kind, obj, x, z, dir: 0, tx: x, tz: z, tdir: 0, moving: false, seen: performance.now(), placed: true, ...extra};
    obj.traverse((o) => { o.userData.ent = id; });
    ents.set(id, e);
    return e;
}
// make the scene match the latest view: who exists, carried items, markers
function sync() {
    const M = V.match;
    const keep = new Set();
    for (const k of Object.keys(NPCS)) keep.add('npc:' + k);
    for (const a of Object.values(M.actors)) {
        let e = ents.get(a.id);
        if (!e) {
            e = addEnt(a.id, 'actor', makePerson(a.kind, a.color, a.name), a.x ?? 0, a.z ?? 0);
            e.placed = a.x !== null;
        }
        keep.add(a.id);
        const u = e.obj.userData;
        const visible = a.status === 'alive' && !a.hidden;
        e.obj.visible = visible;
        e.actor = a;
        if (a.x !== null && (!e.placed || a.status !== 'alive')) { e.x = e.tx = a.x; e.z = e.tz = a.z; e.placed = true; }
        u.sack.visible = !!a.carry;
        u.parcel.visible = !!(a.job && a.job.parcel);
        u.work.visible = !!(a.job && a.job.type === 'smith' && a.job.step > 0);
        if (u.work.visible) u.work.material = new THREE.MeshStandardMaterial({color: a.job.step === 2 ? 0xff6a1a : a.job.step === 3 ? 0x9aa0a8 : 0x555555, emissive: a.job.step === 2 ? 0xaa3300 : 0});
        u.lantern.visible = !!(a.errand && a.errand.step);
        u.gun.visible = !!a.inv.gun;
        u.vest.visible = a.inv.armor === 'vest';
        u.horse.visible = !!a.mounted;
        u.ring.visible = a.id === me || a.commander && iAmRebel();
        u.ring.material.color.setHex(a.commander ? 0x30ff50 : 0x6aff6a);
        if (a.commander && iAmRebel()) u.label && u.label.material.color.setHex(0x40ff60);
        setHealth(e.obj, a.hp / a.maxHp, a.status === 'alive' && (a.hp < a.maxHp || a.rebel || a.kind === 'emperor' && M.up && M.up.stage === 'battle'));
        // pets
        if (a.inv.pet && a.status === 'alive' && !a.hidden) {
            let p = pets.get(a.id);
            if (!p || p.userData.kind !== a.inv.pet) { if (p) scene.remove(p); p = makePet(a.inv.pet); p.userData.kind = a.inv.pet; p.position.set(a.px, 0, a.pz); scene.add(p); pets.set(a.id, p); }
            if (p.userData.load) p.userData.load.visible = !!a.petSack;
        } else if (pets.has(a.id)) { scene.remove(pets.get(a.id)); pets.delete(a.id); }
    }
    for (const g of Object.values(M.guards)) {
        let e = ents.get(g.id);
        if (!e) e = addEnt(g.id, 'guard', makePerson(g.kind === 'defender' ? 'defender' : 'guard', 0, g.kind === 'post' ? g.name : g.kind === 'tax' ? 'Tax guard' : ''), g.x, g.z);
        keep.add(g.id);
        e.guard = g;
        e.obj.visible = g.hp > 0;
        e.obj.userData.alert.visible = g.state === 'alert' || g.state === 'chase' && !g.controlled;
        e.obj.userData.ring.visible = V.match.actors[me]?.watch === g.id;
        e.obj.userData.ring.material.color.setHex(0xffc040);
        setHealth(e.obj, g.hp / g.maxHp, g.hp < g.maxHp && g.hp > 0);
    }
    for (const n of Object.values(M.npcs)) {
        let e = ents.get(n.id);
        if (!e) e = addEnt(n.id, 'npc', makePerson(n.kind === 'thief' ? 'thief' : n.role === 'boatman' ? 'boatman' : 'npc', n.color || 0x666666, n.name.split(' ').slice(-1)[0]), n.x, n.z, {role: n.role, key: n.id});
        keep.add(n.id);
        e.npc = n;
        e.obj.visible = n.state !== 'gone';
        e.obj.userData.sack.visible = !!n.crate;
    }
    for (const [id, e] of ents) if (!keep.has(id)) { scene.remove(e.obj); ents.delete(id); if (selected === id) selected = null; }
    // sacks lying in the world
    const seen = new Set();
    for (const s of Object.values(M.sacks)) {
        if (s.state !== 'world') continue;
        seen.add(s.id);
        let m = sacks.get(s.id);
        if (!m) { m = makeSack(); m.traverse((o) => { o.userData.ent = s.id; }); scene.add(m); sacks.set(s.id, m); }
        m.position.set(s.x, heightAt(s.x, s.z), s.z);
    }
    for (const [id, m] of sacks) if (!seen.has(id)) { scene.remove(m); sacks.delete(id); if (selected === id) selected = null; }
    crate.visible = !M.items.crate;
    world.setGates(M.locked || []);
}
const crate = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1, 1.4), new THREE.MeshStandardMaterial({color: 0x8a5a2a}));
crate.position.set(STATIONS.crate.x, 0.8, STATIONS.crate.z);
crate.castShadow = true;
const crateMark = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.25, 1.45), new THREE.MeshBasicMaterial({color: 0xe04030}));
crateMark.position.y = 0.2;
crate.add(crateMark);
scene.add(crate);
const iAmRebel = () => V && V.match && V.match.actors[me] && V.match.actors[me].rebel;
const myActor = () => V && V.match && V.match.actors[me];
const nowT = () => vT + (performance.now() - vAt) / 1000 * speedMul;

// ---------------- the HUD ----------------
function refresh() {
    if (!V) return;
    if (V.phase !== 'match') show('tip', false);
    if (V.phase === 'lobby') { tinyIsland(); renderLobby(V, me, net.mode); return; }
    if (V.phase === 'results') { renderResults(V, me); tinyIsland(); return; }
    tinyIsland();
    if (V.phase !== 'match' || !V.match) return;
    sync();
    const a = myActor();
    let outOfReach = false;
    if (ui.dialog && a) { const p = targetPos('npc:' + ui.dialog.key) || targetPos(ui.dialog.key); outOfReach = p ? Math.hypot(p.x - pos().x, p.z - pos().z) > INTERACT + 2.5 : ui.dialog.role !== 'boatman'; }
    renderHUD(V, me, {t: nowT(), taxRate: taxRate(V.match), spectating, danger: danger > 0, outOfReach, stallOpen: stallOpen(V.match), devSkip: (DEV || net.mode === 'test') && V.hostId === me, test: net.mode === 'test', speed: V.dev.speed});
    $('hint').textContent = hintText;
    show('hint', !!hintText);
    if (hovered && !ents.has(hovered)) { hovered = null; show('tip', false); }
    if (cine) { show('hud', false); show('dialog', false); }
}
setInterval(() => { if (V && V.phase === 'match') refresh(); }, 200);

// ---------------- input: WASD relative to the screen ----------------
const keys = new Set();
let sentIn = {mx: 0, mz: 0}, sentAt = 0;
function inputVec() {
    let mx = 0, mz = 0;
    if (keys.has('w') || keys.has('arrowup')) mz -= 1;
    if (keys.has('s') || keys.has('arrowdown')) mz += 1;
    if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
    if (keys.has('d') || keys.has('arrowright')) mx += 1;
    const L = Math.hypot(mx, mz) || 1;
    return {mx: mx / L, mz: mz / L};
}
function sendInput(force) {
    if (!V || V.phase !== 'match') return;
    const v = inputVec();
    const changed = v.mx !== sentIn.mx || v.mz !== sentIn.mz;
    if (changed || force || ((v.mx || v.mz) && performance.now() - sentAt > 300)) {
        net.send({type: 'input', mx: v.mx, mz: v.mz, mid: V.match.id});
        sentIn = v; sentAt = performance.now();
    }
}
const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT');
addEventListener('keydown', (e) => {
    if (typing(e)) return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { keys.add(k); sendInput(); e.preventDefault(); return; }
    if (k === ' ') e.preventDefault();
    if (e.repeat || !V || V.phase !== 'match') return;
    const a = myActor();
    if (k === 'm') { setMuted(!isMuted()); toast(isMuted() ? 'Sound off (M)' : 'Sound on (M)'); }
    if (k === 'escape') { selected = null; closeDialog(); show('store', false); show('decree', false); }
    if (!a) return;
    if (k === 'q' || k === 'e') { if (a.status !== 'alive') spectate(k === 'q' ? -1 : 1); else if (k === 'e' && selected) interact(selected); }
    if (a.status !== 'alive') return;
    if (k === 'g') act('drop');
    if (k === 'f') fire();
    if (k === 'r') act('reload');
    if (k === ' ') act('ability');
    if (k === 'h') act('mount');
});
addEventListener('keyup', (e) => { keys.delete(e.key.toLowerCase()); sendInput(); });
function releaseAll() { keys.clear(); sendInput(true); }
addEventListener('blur', releaseAll);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });

// ---------------- the mouse: select and use, never moves the camera or the character ----------------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pickAt(cx, cy) {
    ndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const objs = [];
    for (const e of ents.values()) if (e.obj.visible) objs.push(e.obj);
    for (const s of sacks.values()) objs.push(s);
    objs.push(...stationPicks);
    const hit = ray.intersectObjects(objs, true).find((h) => h.object.visible && h.object.userData.ent && !h.object.isSprite);
    return hit ? hit.object.userData.ent : null;
}
// invisible pick boxes over the stations
const stationPicks = Object.entries(STATIONS).map(([k, s]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(s.r * 2 + 0.4, 1.8, s.r * 2 + 0.4), new THREE.MeshBasicMaterial({visible: false}));
    m.position.set(s.x, 0.9, s.z);
    m.userData.ent = 'st:' + k;
    scene.add(m);
    return m;
});
function targetPos(id) {
    if (!id || !V || !V.match) return null;
    if (id.startsWith('st:')) { const s = STATIONS[id.slice(3)]; return s && {x: s.x, z: s.z, r: s.r}; }
    const s = V.match.sacks[id];
    if (s) return s.state === 'world' ? {x: s.x, z: s.z, r: 0.5} : null;
    const e = ents.get(id) || ents.get('npc:' + id);
    return e && {x: e.x, z: e.z, r: 0.6};
}
function label(id) {
    if (id.startsWith('st:')) return STATIONS[id.slice(3)].name;
    if (id.startsWith('sack')) return 'rice sack';
    const e = ents.get(id);
    if (!e) return '';
    if (e.actor) return e.actor.name;
    if (e.guard) return e.guard.name + ' guard';
    if (e.npc) return e.npc.name;
    if (e.key && NPCS[e.key]) return NPCS[e.key].name;
    return '';
}
const pos = () => {
    const a = myActor();
    if (a && a.kind === 'emperor' && a.control && a.watch) { const g = ents.get(a.watch); if (g) return {x: g.x, z: g.z}; }
    if (local.ok) return local;
    const e = ents.get(me);
    return e ? {x: e.x, z: e.z} : {x: 0, z: 0};
};
function inReach(id) {
    const p = targetPos(id);
    if (!p) return false;
    const o = pos();
    const d = Math.hypot(p.x - o.x, p.z - o.z);
    return d <= INTERACT + p.r && F.lineFree(o.x, o.z, p.x + (o.x - p.x) * 0.3 / Math.max(0.3, d), p.z + (o.z - p.z) * 0.3 / Math.max(0.3, d));
}
function hint(t) { hintText = t; hintT = 3; refresh(); }
renderer.domElement.addEventListener('mousemove', (e) => {
    if (!V || V.phase !== 'match') { show('tip', false); return; }
    hovered = pickAt(e.clientX, e.clientY);
    renderer.domElement.classList.toggle('pick', !!hovered);
    const tip = $('tip'), name = hovered && !cine ? label(hovered) : '';
    const en = hovered && ents.get(hovered), role = en && (en.role || (en.npc && en.npc.role));
    tip.textContent = name ? name + (role === 'boatman' ? ' · talk' : role ? ' · talk' : hovered.startsWith('sack') ? ' · pick up' : hovered.startsWith('st:') ? ' · use' : '') : '';
    tip.style.left = e.clientX + 14 + 'px'; tip.style.top = e.clientY + 12 + 'px';
    show('tip', !!name);
});
renderer.domElement.addEventListener('mousedown', (e) => {
    if (!V || V.phase !== 'match' || e.button !== 0) return;
    unlockAudio();
    const id = pickAt(e.clientX, e.clientY);
    if (!id) { selected = null; hintText = ''; refresh(); return; }       // clicking the ground only clears the selection
    selected = id;
    sfx.select();
    interact(id);
});
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
renderer.domElement.addEventListener('wheel', (e) => e.preventDefault(), {passive: false});
function interact(id) {
    const a = myActor();
    if (!a || a.status !== 'alive') return;
    const e = ents.get(id);
    // combat targets: selecting is enough, F fires / strikes
    if (a.kind === 'emperor') {
        if (a.control) { if (e && (e.actor || e.npc)) hint(`Target: ${label(id)} - press F to strike (your guard must be close).`); }
        else if (e && e.guard && e.guard.kind !== 'tax') act('watch', {guard: id});
        return;
    }
    if (e && (e.guard || (e.actor && e.actor.kind === 'emperor'))) { if (a.inv.gun) hint(`Target: ${label(id)} - press F to fire.`); else hint(label(id)); return; }
    if (e && e.actor) { hint(e.actor.name); return; }
    if (!inReach(id)) { hint(`Move closer to ${id.startsWith('sack') ? 'pick up the rice' : 'use the ' + label(id)}.`); return; }
    hintText = '';
    const role = e && (e.role || (e.npc && e.npc.role));
    if (role === 'smith') { if (a.job && a.job.type === 'smith' && a.job.step === 3) act('use', {target: id}); else openDialog('smith', e.key); }
    else if (['dispatcher', 'stall', 'merchant', 'parade', 'boatman'].includes(role)) openDialog(role, e.key);
    else if (role === 'collector') hint('The tax collector. Pay with the button below, or keep out of his way.');
    else act('use', {target: id.startsWith('npc:') ? id : e && e.npc ? 'npc:' + e.npc.id : id});
    refresh();
}
function fire() {
    const a = myActor();
    if (!a || a.status !== 'alive') return;
    if (a.kind === 'emperor') { if (!selected) return hint('Click a target first.'); act('attack', {target: selected}); return; }
    if (!a.inv.gun) return hint('You have no gun.');
    if (!selected) return hint('No valid target: click a guard or the Emperor first.');
    act('fire', {target: selected});
}
function spectate(d) {
    const M = V && V.match;
    if (!M) return;
    const alive = Object.values(M.actors).filter((x) => x.kind === 'villager' && x.status === 'alive').map((x) => x.id);
    if (!alive.length) { spectating = null; return; }
    const i = alive.indexOf(spectating);
    spectating = alive[((i < 0 ? 0 : i + d) % alive.length + alive.length) % alive.length];
    act('spectate', {target: spectating});
    refresh();
}

// ---------------- markers, arrows, effects ----------------
const selRing = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.05, 28), new THREE.MeshBasicMaterial({color: 0xffd040, transparent: true, opacity: 0.9, depthWrite: false}));
selRing.rotation.x = -Math.PI / 2;
scene.add(selRing);
const hovRing = selRing.clone();
hovRing.material = new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false});
scene.add(hovRing);
const arrows = [];
const arrowGeo = new THREE.ConeGeometry(0.45, 1.1, 3);
arrowGeo.rotateX(Math.PI / 2);
for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({color: 0xffc030})); m.visible = false; scene.add(m); arrows.push(m); }
let routeT = 0, route = null;
const flashes = [];
function flash(x, z, color, size = 0.5, y = 1.4, life = 0.25) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(size, 8, 6), new THREE.MeshBasicMaterial({color, transparent: true}));
    m.position.set(x, heightAt(x, z) + y, z);
    scene.add(m);
    flashes.push({m, life, max: life});
}
function fxEvent(m) {
    const near = (x, z) => Math.hypot(x - camFocus.x, z - camFocus.z) < 60;
    if (m.k === 'anvil' && near(m.x, m.z)) { sfx.weld(1); for (let i = 0; i < 4; i++) flash(m.x + (Math.random() - 0.5), m.z + (Math.random() - 0.5), 0xffb040, 0.12, 1.1, 0.3); }
    if (m.k === 'shot') {
        const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(m.x1, heightAt(m.x1, m.z1) + 1.5, m.z1), new THREE.Vector3(m.x2, heightAt(m.x2, m.z2) + 1.4, m.z2)]);
        const l = new THREE.Line(g, new THREE.LineBasicMaterial({color: 0xfff0b0, transparent: true}));
        scene.add(l);
        flashes.push({m: l, life: 0.15, max: 0.15});
        flash(m.x1, m.z1, 0xffe080, 0.3, 1.5, 0.12);
        if (near(m.x1, m.z1)) sfx.cannon(0.6);
    }
    if (m.k === 'hit') { const e = ents.get(m.id); if (e) { flash(e.x, e.z, 0xff3020, 0.4, 1.3, 0.2); if (m.id === me) { danger = 0.6; sfx.punch(0.8); } } }
    if (m.k === 'strike') { const e = ents.get(m.id); if (e && near(e.x, e.z)) sfx.punch(0.7); }
    if (m.k === 'grab') { const e = ents.get(m.id); if (e) flash(e.x, e.z, 0xffffff, 0.3, 1.6, 0.2); }
}

// ---------------- the escape: a private departure scene, then the tiny island at the results ----------------
// Purely local: the purchase was already committed by the authority, so skipping, losing focus or closing the
// tab changes nothing. Only the buyer ever sees it; everyone else keeps their own camera and clock.
let cine = null;
function escapeScene(done) {
    const a = myActor();
    if (!a) { done(); return; }
    ui.cutsceneOpen = true;
    closeDialog(); show('store', false); show('decree', false); show('hud', false);
    hovered = null; show('tip', false);
    const who = makePerson('villager', a.color, a.name);
    const boat = world.boat.clone();
    const ferry = makePerson('boatman', 0x262b30, '');
    world.boat.visible = false;
    boat.position.set(COVE.boat.x, 0, COVE.boat.z);
    boat.add(ferry); ferry.position.set(0, 0.1, -1.4);
    who.position.set(COVE.land.x, heightAt(COVE.land.x, COVE.land.z), COVE.land.z);
    scene.add(who, boat);
    cine = {t: 0, len: 10, who, boat, done};
    const box = $('cutscene');
    box.innerHTML = '<div id="caption"></div><button class="small" data-do="endCut">Skip</button>';
    box.className = 'panel cine';
    ui.endCut = endScene;
    sfx.objective && sfx.objective();
}
function updateScene(dt) {
    const c = cine, t = (c.t += dt), w = c.who, b = c.boat;
    const side = {x: COVE.boat.x - 1.2, z: COVE.boat.z - 1.6};
    const ease = (k) => k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k);
    if (t < 2.6) {                                     // walk down to the boat
        const k = ease(t / 2.6);
        w.position.set(COVE.land.x + (side.x - COVE.land.x) * k, 0, COVE.land.z + (side.z - COVE.land.z) * k);
        w.position.y = heightAt(w.position.x, w.position.z);
        w.rotation.y = Math.atan2(side.x - COVE.land.x, side.z - COVE.land.z);
        animatePerson(w, dt, true);
    } else {
        if (w.parent !== b) { b.add(w); w.position.set(0, 0.15, 0.6); w.rotation.y = 0; }
        const k = ease((t - 3.2) / 6.5);               // the boat pulls away toward the open sea
        b.position.x = COVE.boat.x + (COVE.sea.x - COVE.boat.x) * k;
        b.position.z = COVE.boat.z + (COVE.sea.z - COVE.boat.z) * k;
        b.position.y = -0.12 + Math.sin(t * 1.6) * 0.06;
        b.rotation.y = Math.atan2(COVE.sea.x - COVE.boat.x, COVE.sea.z - COVE.boat.z) * Math.min(1, (t - 2.6) / 1.2);
        b.rotation.z = Math.sin(t * 1.3) * 0.05;
        animatePerson(w, dt, false);
        w.userData.legs.forEach((l) => { l.rotation.x = -1.3; });
        w.userData.body.position.y = -0.55;
        w.userData.arms[1].rotation.x = t > 5 ? -2.6 + Math.sin(t * 7) * 0.35 : 0;      // a last wave
    }
    const f = w.getWorldPosition(new THREE.Vector3());
    // the camera hangs over the water beside the boat's course (never inland, where trees would block it)
    const dx = COVE.sea.x - COVE.boat.x, dz = COVE.sea.z - COVE.boat.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const along = Math.min(18, Math.max(0, t - 3) * 2.4), off = 11 + Math.max(0, t - 3) * 0.9;
    camera.position.set(COVE.boat.x + ux * along - uz * off, 4.5 + Math.max(0, t - 3) * 0.5, COVE.boat.z + uz * along + ux * off);
    camera.lookAt(f.x, f.y + 0.8, f.z);
    $('caption').textContent = t < 2.8 ? 'The hidden cove. The boatman is waiting.' : t < 6.5 ? 'He pushes off without a word. Nobody sees you go.' : 'The island grows small behind you.';
    if (t >= c.len) endScene();
}
function endScene() {
    if (!cine) return;
    const c = cine;
    cine = null;
    scene.remove(c.who, c.boat);
    world.boat.visible = true;
    ui.cutsceneOpen = false;
    show('cutscene', false);
    $('cutscene').className = 'panel hidden';
    if (V && V.phase === 'match') show('hud', true);
    refresh();
    c.done && c.done();
}
// the payoff: the escaped player's own character, triumphant on a patch of sand barely bigger than the boat
const ISLE = {x: 300, z: 245};
let isle = null;
function tinyIsland() {
    const r = V && V.phase === 'results' && V.result;
    const want = !!(r && r.escaped.includes(me) && !cine);
    if (want === !!isle) return;
    if (!want) { scene.remove(isle); isle = null; camera.clearViewOffset(); $('results').classList.remove('side'); return; }
    const p = r.players[me] || {};
    isle = new THREE.Group();
    const sand = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.7, 0.5, 20), new THREE.MeshStandardMaterial({color: 0xe8d6a0, roughness: 1}));
    sand.position.y = 0.05; sand.receiveShadow = true;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 2.6, 6), new THREE.MeshStandardMaterial({color: 0x7a5a38}));
    trunk.position.set(-1.1, 1.5, -0.6); trunk.rotation.z = 0.25;
    const crown = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.5, 7), new THREE.MeshStandardMaterial({color: 0x4f8a3a}));
    crown.position.set(-1.45, 2.8, -0.6); crown.rotation.x = Math.PI;
    const boat = world.boat.clone(); boat.visible = true;
    boat.position.set(2.6, -0.05, 1.2); boat.rotation.y = 0.8; boat.scale.setScalar(0.8);
    const hero = makePerson('villager', (V.players[me] && V.players[me].color) || 0x3f7fbf, p.name || '');
    hero.position.set(0.2, 0.3, 0.3);
    hero.userData.arms.forEach((m, i) => { m.rotation.x = -2.9; m.rotation.z = i ? -0.35 : 0.35; });       // the grand victory pose
    isle.add(sand, trunk, crown, boat, hero);
    isle.userData.hero = hero;
    isle.position.set(ISLE.x, 0, ISLE.z);
    isle.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    scene.add(isle);
    $('results').classList.add('side');
}
function animateIsle(t) {
    const h = isle.userData.hero;
    h.position.y = 0.3 + Math.abs(Math.sin(t * 2.2)) * 0.25;
    h.rotation.y = Math.sin(t * 0.7) * 0.6;
    sun.position.set(ISLE.x + 30, 60, ISLE.z + 20); sun.target.position.set(ISLE.x, 0, ISLE.z);
}

// ---------------- the loop ----------------
const clock = new THREE.Clock();
let last = 0;
function frame() {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, clock.getDelta());
    const t = clock.elapsedTime;
    world.update(t);
    if (V && V.phase === 'match' && V.match && !cine) step(dt);
    for (let i = flashes.length - 1; i >= 0; i--) {
        const f = flashes[i];
        f.life -= dt;
        f.m.material.opacity = Math.max(0, f.life / f.max);
        if (f.life <= 0) { scene.remove(f.m); flashes.splice(i, 1); }
    }
    if (hintT > 0 && (hintT -= dt) <= 0) { hintText = ''; show('hint', false); }
    danger = Math.max(0, danger - dt);
    if (cine) updateScene(dt);
    else if (isle && V && V.phase === 'results') {
        const k = 0.6 + Math.sin(t * 0.12) * 0.5;      // a slow sweep around the island, which sits right of the panel
        camera.position.set(ISLE.x + Math.sin(k) * 12, 5.5, ISLE.z + Math.cos(k) * 12);
        camera.lookAt(ISLE.x, 1.4, ISLE.z);
        if (!camera.view || !camera.view.enabled) camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.22, 0, innerWidth, innerHeight);
        animateIsle(t);
    }
    else {
        camera.position.copy(camFocus).add(CAM);
        camera.lookAt(camFocus.x, camFocus.y + 0.8, camFocus.z);
    }
    if (!(isle && V && V.phase === 'results')) {
        const f = cine ? cine.boat.position : camFocus;
        sun.position.set(f.x + 30, 60, f.z + 20);
        sun.target.position.copy(f);
    }
    renderer.render(scene, camera);
}
function step(dt) {
    const M = V.match, a = myActor();
    sendInput();
    // own avatar: predicted with the same speed and collision rules as the authority
    const e = me && ents.get(me);
    if (a && e && a.status === 'alive' && !(a.kind === 'emperor' && a.control)) {
        if (!local.ok) { local.x = e.tx; local.z = e.tz; local.ok = true; }
        const v = inputVec();
        if (v.mx || v.mz) {
            const ox = local.x, oz = local.z;
            const sp = speedOf(a) * dt * speedMul;
            F.move(local, v.mx * sp, v.mz * sp);
            if (a.kind === 'emperor' && !(local.x > 80 && local.x < 145 && local.z > -132 && local.z < -72)) { local.x = ox; local.z = oz; }
            local.dir = Math.atan2(v.mx, v.mz);
        }
        const err = Math.hypot(e.tx - local.x, e.tz - local.z);
        if (err > 4) { local.x = e.tx; local.z = e.tz; }
        else if (!(v.mx || v.mz) && !e.moving) { local.x += (e.tx - local.x) * Math.min(1, dt * 4); local.z += (e.tz - local.z) * Math.min(1, dt * 4); }
        e.x = local.x; e.z = local.z; e.dir = (v.mx || v.mz) ? local.dir : e.dir;
        e.movingLocal = !!(v.mx || v.mz);
    } else local.ok = false;
    // everyone else: smooth toward the last authoritative position
    for (const x of ents.values()) {
        if (x.id === me && local.ok) { place(x, dt, x.movingLocal); continue; }
        const k = Math.min(1, dt * 12);
        x.x += (x.tx - x.x) * k; x.z += (x.tz - x.z) * k;
        let dd = x.tdir - x.dir; dd = Math.atan2(Math.sin(dd), Math.cos(dd));
        x.dir += dd * Math.min(1, dt * 10);
        place(x, dt, x.moving);
    }
    for (const [id, p] of pets) {
        const o = ents.get(id);
        if (!o) continue;
        const dx = o.x - p.position.x, dz = o.z - p.position.z, d = Math.hypot(dx, dz);
        if (d > 2) { p.position.x += dx * (1 - 2 / d); p.position.z += dz * (1 - 2 / d); p.rotation.y = Math.atan2(dx, dz); }
        p.position.y = heightAt(p.position.x, p.position.z);
    }
    // camera follows: own villager, the watched guard, the Emperor, or the spectated villager
    let f = null;
    if (a && a.kind === 'emperor' && a.watch && ents.get(a.watch)) f = ents.get(a.watch);
    else if (a && a.status === 'alive') f = ents.get(me);
    else {
        if (!spectating || !M.actors[spectating] || M.actors[spectating].status !== 'alive') spectate(1);
        f = spectating && ents.get(spectating);
    }
    if (f) {
        const k = Math.min(1, dt * 6);
        camFocus.x += (f.x - camFocus.x) * k; camFocus.z += (f.z - camFocus.z) * k;
        camFocus.y += (heightAt(f.x, f.z) - camFocus.y) * k;
    }
    fadeRoofs(f);
    // selection rings
    const sp = targetPos(selected), hp = hovered && hovered !== selected ? targetPos(hovered) : null;
    selRing.visible = !!sp; if (sp) selRing.position.set(sp.x, heightAt(sp.x, sp.z) + 0.08, sp.z);
    hovRing.visible = !!hp; if (hp) hovRing.position.set(hp.x, heightAt(hp.x, hp.z) + 0.08, hp.z);
    // commander arrows along a walkable route to the Emperor (only the commander sees them)
    const emp = M.actors[M.emperorId];
    const showRoute = a && a.commander && M.up && M.up.stage === 'battle' && emp && emp.x !== null;
    if (showRoute && (routeT -= dt) <= 0) { routeT = 1; route = F.path(pos().x, pos().z, emp.x, emp.z, 30000); }
    let k = 0;
    if (showRoute && route) {
        let acc = 0;
        for (let i = 1; i < route.length && k < arrows.length; i++) {
            const p0 = route[i - 1], p1 = route[i], L = Math.hypot(p1.x - p0.x, p1.z - p0.z);
            for (let s = (3 - acc % 3); s < L && k < arrows.length; s += 3) {
                const x = p0.x + (p1.x - p0.x) * s / L, z = p0.z + (p1.z - p0.z) * s / L;
                const m = arrows[k++];
                m.visible = true; m.position.set(x, heightAt(x, z) + 0.5 + Math.sin(performance.now() / 200 + k) * 0.1, z);
                m.rotation.y = Math.atan2(p1.x - p0.x, p1.z - p0.z);
            }
            acc += L;
        }
    }
    for (; k < arrows.length; k++) arrows[k].visible = false;
    // danger: a guard is coming for me
    if (a && a.status === 'alive' && Object.values(M.guards).some((g) => g.target === me && (g.state === 'alert' || g.state === 'chase'))) danger = Math.max(danger, 0.3);
    music.battle && danger > 0 && music.battle(0.01);
}
function place(x, dt, moving) {
    x.obj.position.set(x.x, heightAt(x.x, x.z), x.z);
    x.obj.rotation.y = x.dir;
    if (x.obj.userData.body) animatePerson(x.obj, dt, moving, x.actor && x.actor.mounted ? 1.3 : 1);
}
// roofs and walls between the camera and your character fade (locally; they never catch clicks)
function fadeRoofs(f) {
    if (!f) return;
    for (const r of world.roofs) {
        let hide = false;
        for (let k = -0.5; k <= 7; k += 1.5) if (inBox(f.x, f.z + k, r.box, 0.8)) { hide = true; break; }
        const o = hide ? 0.18 : 1;
        if (r.mesh.material.opacity !== o) { r.mesh.material = r.mesh.material.clone(); r.mesh.material.transparent = true; r.mesh.material.opacity = o; r.mesh.material.depthWrite = !hide; }
    }
}
// minimap: public places only (the cove stays unmarked)
const mm = $('minimap').getContext('2d');
function drawMinimap() {
    if (!V || V.phase !== 'match') return;
    const W = 200, H = 168, sx = W / 520, sz = H / 420;
    mm.clearRect(0, 0, W, H);
    mm.fillStyle = '#25606a'; mm.fillRect(0, 0, W, H);
    mm.fillStyle = '#5f8a48';
    mm.beginPath();
    for (let a = 0; a <= 64; a++) { const t = a / 64 * Math.PI * 2; const r = (x, z) => (x / 230) ** 2 + (z / 185) ** 2; let k = 1; for (let i = 0; i < 20; i++) { const x = Math.cos(t) * 230 * k, z = Math.sin(t) * 185 * k; const c = r(x, z) + 0.05 * Math.sin(3 * t + 0.5) + 0.035 * Math.sin(7 * t + 2); k *= Math.pow(1 / c, 0.5); } mm.lineTo((Math.cos(t) * 230 * k + 260) * sx, (Math.sin(t) * 185 * k + 210) * sz); }
    mm.fill();
    mm.strokeStyle = '#2c7f8a'; mm.lineWidth = 3; mm.beginPath();
    for (let z = -185; z <= 185; z += 5) { const x = 25 + 12 * Math.sin(z / 35); mm.lineTo((x + 260) * sx, (z + 210) * sz); }
    mm.stroke();
    mm.font = '9px Segoe UI'; mm.fillStyle = '#fff3cc';
    for (const [n, x, z] of [['Home', -65, 52], ['Mill', -150, -48], ['Market', 110, 15], ['Palace', 112, -100]]) { mm.fillRect((x + 260) * sx - 2, (z + 210) * sz - 2, 4, 4); mm.fillText(n, (x + 260) * sx + 4, (z + 210) * sz + 3); }
    const o = pos();
    mm.fillStyle = '#6aff6a'; mm.beginPath(); mm.arc((o.x + 260) * sx, (o.z + 210) * sz, 3, 0, 7); mm.fill();
    const M = V.match, a = myActor();
    if (a && a.kind === 'villager') for (const x of Object.values(M.actors)) if (x.id !== me && x.kind === 'villager' && x.status === 'alive' && x.x !== null) { mm.fillStyle = x.commander && a.rebel ? '#30ff50' : '#ffffff'; mm.fillRect((x.x + 260) * sx - 1, (x.z + 210) * sz - 1, 2, 2); }
}
setInterval(drawMinimap, 250);
frame();
window.ironfront = {get view() { return V; }, net, scene, camera, ents, get me() { return me; }, version: VERSION, act, fx: fxEvent};
