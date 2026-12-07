// people.js - simple, readable low-poly people: villagers in conical nón lá hats and coloured tunics, the
// Emperor in yellow, guards in red with spears, NPCs, thieves; plus pets, the horse, carried rice and
// parcels, name tags and the markers above heads (alert "!", commander, selection).
import * as THREE from 'three';

const mats = new Map();
const m = (c, o = {}) => {
    const k = c + JSON.stringify(o);
    if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({color: c, roughness: 0.8, ...o}));
    return mats.get(k);
};
const SKIN = 0xd9a77a;
function part(geo, mat, x, y, z, parent) {
    const p = new THREE.Mesh(geo, mat);
    p.position.set(x, y, z); p.castShadow = true;
    parent.add(p);
    return p;
}
function tag(text, color = '#fff') {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.font = 'bold 30px Segoe UI, sans-serif';
    g.textAlign = 'center';
    g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.75)';
    g.strokeText(text, 128, 42);
    g.fillStyle = color; g.fillText(text, 128, 42);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({map: new THREE.CanvasTexture(c), depthTest: false, transparent: true}));
    s.scale.set(3.2, 0.8, 1);
    s.renderOrder = 10;
    return s;
}
export function textSprite(text, color) { return tag(text, color); }

// kind: villager | emperor | guard | npc | thief | defender | boatman
export function makePerson(kind, color = 0x3f7fbf, name = '') {
    const g = new THREE.Group();
    const body = new THREE.Group();
    g.add(body);
    const tunicC = kind === 'boatman' ? 0x262b30 : kind === 'emperor' ? 0xe8b020 : kind === 'guard' || kind === 'defender' ? 0xa82a20 : kind === 'thief' ? 0x2a2a30 : color;
    const pantsC = kind === 'emperor' ? 0xb88a10 : kind === 'thief' ? 0x1a1a1a : kind === 'guard' || kind === 'defender' ? 0x2a2a2a : 0x2c2620;
    const legs = [], arms = [];
    for (const s of [-1, 1]) {
        const leg = new THREE.Group(); leg.position.set(s * 0.17, 0.85, 0);
        part(new THREE.BoxGeometry(0.2, 0.85, 0.22), m(pantsC), 0, -0.42, 0, leg);
        body.add(leg); legs.push(leg);
        const arm = new THREE.Group(); arm.position.set(s * 0.38, 1.5, 0);
        part(new THREE.BoxGeometry(0.16, 0.7, 0.18), m(tunicC), 0, -0.32, 0, arm);
        part(new THREE.SphereGeometry(0.09, 6, 4), m(SKIN), 0, -0.7, 0, arm);
        body.add(arm); arms.push(arm);
    }
    const robe = kind === 'emperor' || kind === 'boatman';
    part(robe ? new THREE.CylinderGeometry(0.32, 0.55, 1.15, 8) : new THREE.CylinderGeometry(0.3, 0.34, 0.8, 8), m(tunicC), 0, robe ? 1.05 : 1.25, 0, body);
    part(new THREE.SphereGeometry(0.23, 10, 8), m(SKIN), 0, 1.85, 0, body);
    // hats
    if (kind === 'villager' || kind === 'npc') part(new THREE.ConeGeometry(0.62, 0.42, 16), m(0xe6d29a), 0, 2.12, 0, body);
    else if (kind === 'guard' || kind === 'defender') {
        part(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 12), m(0x1a1a1a), 0, 2.05, 0, body);
        part(new THREE.ConeGeometry(0.16, 0.3, 8), m(0xc43020), 0, 2.25, 0, body);
        const spear = part(new THREE.CylinderGeometry(0.03, 0.03, 2.6, 5), m(0x6a4a2a), 0, 0, 0, arms[1]);
        spear.position.set(0.05, -0.3, 0.1);
        part(new THREE.ConeGeometry(0.07, 0.35, 5), m(0xbbbbbb, {metalness: 0.7}), 0, 1.45, 0, spear);
    } else if (kind === 'emperor') {
        part(new THREE.CylinderGeometry(0.25, 0.28, 0.32, 10), m(0xf0c030, {metalness: 0.5, roughness: 0.35}), 0, 2.12, 0, body);
        part(new THREE.BoxGeometry(0.9, 0.06, 0.12), m(0xf0c030, {metalness: 0.5}), 0, 2.2, -0.05, body);
    } else if (kind === 'boatman') {
        // the shady boatman: a wide flat hat, a long dark cloak, a tall oar and a lantern - readable from far away
        part(new THREE.ConeGeometry(0.95, 0.26, 18), m(0x3b3222), 0, 2.08, 0, body);
        part(new THREE.CylinderGeometry(0.42, 0.62, 1.5, 10), m(0x1d2125), 0, 1.0, -0.04, body);
        const oar = part(new THREE.CylinderGeometry(0.035, 0.035, 3.6, 6), m(0x7a5a32), 0, 0, 0, arms[1]);
        oar.position.set(0.05, 0.6, 0.12);
        part(new THREE.BoxGeometry(0.06, 0.7, 0.26), m(0x7a5a32), 0, 1.9, 0, oar);
        const lamp = part(new THREE.SphereGeometry(0.16, 8, 6), m(0xffc860, {emissive: 0xffa020, emissiveIntensity: 1.6}), 0, -0.95, 0.15, arms[0]);
        lamp.castShadow = false;
    } else if (kind === 'thief') part(new THREE.BoxGeometry(0.48, 0.16, 0.48), m(0x111111), 0, 1.86, 0.06, body);
    if (kind === 'npc') part(new THREE.BoxGeometry(0.62, 0.12, 0.05), m(color), 0, 1.4, 0.32, body);
    // carried things
    const sack = part(new THREE.BoxGeometry(0.6, 0.45, 0.85), m(0xd9c59a), 0.05, 2.0, -0.15, body);
    sack.rotation.z = 0.25; sack.visible = false;
    const parcel = part(new THREE.BoxGeometry(0.45, 0.35, 0.35), m(0x9a6a3a), 0, 1.3, -0.4, body); parcel.visible = false;
    const work = part(new THREE.BoxGeometry(0.12, 0.12, 0.6), m(0x666666, {metalness: 0.6}), 0, -0.75, 0.25, arms[0]); work.visible = false;
    const lantern = part(new THREE.SphereGeometry(0.22, 8, 6), m(0xe04030, {emissive: 0x802010}), 0, -0.85, 0.2, arms[1]); lantern.visible = false;
    const gun = part(new THREE.BoxGeometry(0.08, 0.08, 1.1), m(0x3a2a1a), 0, -0.6, 0.45, arms[1]); gun.visible = false;
    const vest = part(new THREE.CylinderGeometry(0.33, 0.36, 0.6, 8), m(0x5a2a1a, {roughness: 0.4}), 0, 1.35, 0, body); vest.visible = false;
    // horse (shown when mounted)
    const horse = new THREE.Group();
    part(new THREE.BoxGeometry(0.7, 0.8, 2.0), m(0x7a4a2a), 0, 1.25, 0, horse);
    part(new THREE.BoxGeometry(0.4, 0.8, 0.5), m(0x7a4a2a), 0, 1.85, 0.95, horse).rotation.x = -0.5;
    part(new THREE.BoxGeometry(0.32, 0.35, 0.6), m(0x6a3a1a), 0, 2.15, 1.25, horse);
    const hl = [];
    for (const [x, z] of [[-0.25, 0.75], [0.25, 0.75], [-0.25, -0.75], [0.25, -0.75]]) {
        const l = new THREE.Group(); l.position.set(x, 0.9, z); part(new THREE.BoxGeometry(0.16, 0.9, 0.16), m(0x5a3a1a), 0, -0.45, 0, l); horse.add(l); hl.push(l);
    }
    horse.visible = false;
    g.add(horse);
    // markers
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 24), new THREE.MeshBasicMaterial({color: 0x6aff6a, transparent: true, opacity: 0.85, depthWrite: false}));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; ring.visible = false;
    g.add(ring);
    const alert = tag('!', '#ff4030'); alert.scale.set(2.4, 0.6, 1); alert.position.y = 3.4; alert.visible = false; g.add(alert);
    const label = name ? tag(name, kind === 'emperor' ? '#ffd860' : '#ffffff') : null;
    if (label) { label.position.y = 2.95; g.add(label); }
    const hp = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.12), new THREE.MeshBasicMaterial({color: 0x40d040, depthTest: false}));
    hp.position.y = 2.65; hp.visible = false; hp.renderOrder = 11;
    g.add(hp);
    g.userData = {body, legs, arms, sack, parcel, work, lantern, gun, vest, horse, hl, ring, alert, label, hp, phase: Math.random() * 6, kind};
    return g;
}
// walk cycle, carrying pose, mounted pose
export function animatePerson(p, dt, moving, speed = 1) {
    const u = p.userData;
    u.phase += dt * (moving ? 9 * speed : 0);
    const s = moving ? Math.sin(u.phase) : 0;
    const mounted = u.horse.visible;
    u.legs[0].rotation.x = mounted ? -1.2 : s * 0.7;
    u.legs[1].rotation.x = mounted ? -1.2 : -s * 0.7;
    const carrying = u.sack.visible;
    u.arms[0].rotation.x = carrying ? -2.6 : -s * 0.6;
    u.arms[1].rotation.x = u.gun.visible ? -1.3 : u.lantern.visible ? -0.4 : s * 0.6;
    u.body.position.y = mounted ? 1.15 : moving ? Math.abs(Math.cos(u.phase)) * 0.06 : 0;
    if (mounted) for (let i = 0; i < 4; i++) u.hl[i].rotation.x = moving ? Math.sin(u.phase * 1.2 + i * 1.6) * 0.6 : 0;
}
export function setHealth(p, f, show) {
    const hp = p.userData.hp;
    hp.visible = show;
    hp.scale.x = Math.max(0.01, f);
    hp.material.color.setHex(f > 0.6 ? 0x40d040 : f > 0.3 ? 0xe0c030 : 0xe04030);
}
export function makePet(kind) {
    const g = new THREE.Group();
    if (kind === 'dog') {
        part(new THREE.BoxGeometry(0.3, 0.3, 0.7), m(0x8a6a3a), 0, 0.45, 0, g);
        part(new THREE.BoxGeometry(0.26, 0.26, 0.3), m(0x8a6a3a), 0, 0.65, 0.42, g);
        for (const [x, z] of [[-0.1, 0.25], [0.1, 0.25], [-0.1, -0.25], [0.1, -0.25]]) part(new THREE.BoxGeometry(0.08, 0.3, 0.08), m(0x6a4a2a), x, 0.15, z, g);
    } else {
        part(new THREE.BoxGeometry(0.9, 0.9, 1.9), m(0x4a4a50), 0, 1.0, 0, g);
        part(new THREE.BoxGeometry(0.55, 0.55, 0.6), m(0x4a4a50), 0, 1.15, 1.1, g);
        for (const s of [-1, 1]) part(new THREE.ConeGeometry(0.08, 0.6, 5), m(0xdddddd), s * 0.4, 1.45, 1.1, g).rotation.z = s * 1.2;
        for (const [x, z] of [[-0.3, 0.7], [0.3, 0.7], [-0.3, -0.7], [0.3, -0.7]]) part(new THREE.BoxGeometry(0.2, 0.6, 0.2), m(0x3a3a40), x, 0.3, z, g);
        const load = part(new THREE.BoxGeometry(0.85, 0.45, 0.6), m(0xd9c59a), 0, 1.65, -0.2, g);
        load.visible = false; g.userData.load = load;
    }
    return g;
}
export function makeSack() {
    const g = new THREE.Group();
    const s = part(new THREE.CylinderGeometry(0.32, 0.38, 0.75, 8), m(0xd9c59a), 0, 0.42, 0, g);
    part(new THREE.CylinderGeometry(0.12, 0.2, 0.2, 6), m(0xc0aa7a), 0, 0.86, 0, g);
    s.rotation.z = 0.08;
    return g;
}
