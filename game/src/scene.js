// scene.js - builds the island in three.js from island.js: terrain, water, roads, paddies, walls and gates,
// buildings with tile / thatch / palace roofs (roofs fade when they hide your character), stalls, the mill
// and its wheel, the forge fire, bridges, the dock, the cove boat and instanced forests.
import * as THREE from 'three';
import {EXTENT, WALLS, GATES, BUILDINGS, STALLS, PLATFORM, ROADS, PADDIES, TREES, BRIDGES, STATIONS, FORESTS,
    isWater, coastValue, nearRoad, inTown, inPalace, inBox, HOME, PALACE, riverX, NPCS, VISITORS} from './island.js';

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({color, roughness: 0.85, metalness: 0, ...o});
const M = {
    wall: mat(0xb59d74), wallPalace: mat(0xc9483a), plaster: mat(0xe8dcc0), plasterYellow: mat(0xe9c46a), wood: mat(0x6b4a2b),
    darkWood: mat(0x4a3020), tile: mat(0xa4482c), thatch: mat(0xc2a160), palaceRoof: mat(0xd9a22a, {roughness: 0.55}),
    red: mat(0xb3302a), cloth: mat(0xd8c9a0), cloth2: mat(0xb8463a), cloth3: mat(0x3f7a6a), stone: mat(0x8d8a80),
    fire: new THREE.MeshBasicMaterial({color: 0xff7a1a}), sack: mat(0xd9c59a), gold: mat(0xe0b040, {metalness: 0.4, roughness: 0.4}),
    leaf: mat(0x3d7a35), leaf2: mat(0x4f8f3a), palmLeaf: mat(0x4a8a3a), bamboo: mat(0x7ba44a), trunk: mat(0x6a5038), water: null,
};

// gentle hills; flat in towns and on roads; dips under the rivers and the sea
export function heightAt(x, z) {
    if (isWater(x, z)) {
        for (const b of BRIDGES) if (x >= b.x1 && x <= b.x2 && z >= b.z1 && z <= b.z2) return 0.55;
        return -1.6;
    }
    let h = 0.9 * Math.sin(x / 23) * Math.cos(z / 31) + 0.5 * Math.sin(x / 11 + z / 17) + 0.6;
    let flat = 0;
    if (inTown(x, z) || inPalace(x, z) || nearRoad(x, z, 1)) flat = 1;
    const c = coastValue(x, z);
    if (c > 0.9) h *= (1 - c) * 10;
    for (const p of PADDIES) if (inBox(x, z, p)) h = 0.15;
    return flat ? h * 0.15 + 0.3 * (1 - 0.15) : h;
}

export function buildWorld(scene) {
    const roofs = [];          // {mesh, box} faded when the local character is under / behind them
    const gateLeaves = {};     // gate id -> mesh shown while locked
    const anim = [];           // per-frame animators

    // ---------- terrain ----------
    const W = EXTENT.x * 2, H = EXTENT.z * 2;
    const geo = new THREE.PlaneGeometry(W, H, 260, 210);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        const y = isWater(x, z) ? -1.6 : heightAt(x, z);
        pos.setY(i, y);
        const r = nearRoad(x, z);
        const cv = coastValue(x, z);
        if (cv > 0.93 && cv < 1.05) c.setHex(0xd8c79a);                       // beach
        else if (r && !r.secret) c.setHex(r.trail ? 0x9a8058 : 0xb0905e);
        else if (r && r.secret) c.setHex(0x6f8a45);                             // the cove trail barely shows
        else if (inTown(x, z)) c.setHex(0xa98d62);
        else if (inPalace(x, z)) c.setHex(0xb8aa8a);
        else if (PADDIES.some((p) => inBox(x, z, p))) c.setHex(0x7fb850);
        else {
            const n = Math.sin(x * 0.13) * Math.cos(z * 0.11) * 0.5 + 0.5;
            c.setRGB(0.32 + n * 0.08, 0.52 + n * 0.1, 0.22 + n * 0.05);
            for (const f of FORESTS) if ((x - f.x) ** 2 + (z - f.z) ** 2 < f.r * f.r) c.multiplyScalar(0.78);
        }
        col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({vertexColors: true, roughness: 0.95}));
    ground.receiveShadow = true;
    ground.name = 'ground';
    scene.add(ground);

    // ---------- water ----------
    const wmat = new THREE.MeshStandardMaterial({color: 0x2c7f8a, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.82});
    const water = new THREE.Mesh(new THREE.PlaneGeometry(W * 3, H * 3), wmat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.35;
    scene.add(water);
    anim.push((t) => { wmat.color.setHSL(0.52, 0.5, 0.33 + Math.sin(t * 0.6) * 0.015); });
    // paddies: shallow water sheen
    for (const p of PADDIES) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.d), new THREE.MeshStandardMaterial({color: 0x9fc870, roughness: 0.3, transparent: true, opacity: 0.55}));
        m.rotation.x = -Math.PI / 2; m.position.set(p.x, 0.2, p.z);
        scene.add(m);
        for (let k = -p.w / 2 + 3; k < p.w / 2; k += 5) {
            const dyke = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, p.d), M.trunk);
            dyke.position.set(p.x + k, 0.25, p.z); scene.add(dyke);
        }
    }

    const box = (w, h, d, m, x, y, z, parent = scene) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
        b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; parent.add(b);
        return b;
    };
    // hip roof with lifted eaves (a 4-sided cone stretched to the footprint)
    const roof = (b, style) => {
        const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, true);
        g.rotateY(Math.PI / 4);
        const m = (style === 'palace' ? M.palaceRoof : style === 'tile' ? M.tile : M.thatch).clone();
        m.transparent = true;
        const r = new THREE.Mesh(g, m);
        const rh = style === 'palace' ? 3.4 : style === 'tile' ? 2.2 : 2.6;
        r.scale.set(b.w + 1.6, rh, b.d + 1.6);
        r.position.set(b.x, b.h + rh / 2, b.z);
        r.castShadow = true;
        scene.add(r);
        if (style !== 'thatch') {      // ridge beam with curled ends
            const ridge = box(Math.max(0.6, b.w * 0.35), 0.35, 0.35, style === 'palace' ? M.gold : M.darkWood, b.x, b.h + rh - 0.15, b.z);
            roofs.push({mesh: ridge, box: b});
        }
        roofs.push({mesh: r, box: b});
        if (style === 'palace') {      // a second, smaller tier
            const r2 = r.clone(); r2.material = m;
            r2.scale.set(b.w * 0.6, rh * 0.7, b.d * 0.6); r2.position.y = b.h + rh + 0.6;
            scene.add(r2); roofs.push({mesh: r2, box: b});
        }
    };

    // ---------- walls and gates ----------
    for (const w of WALLS) {
        const len = Math.hypot(w.x2 - w.x1, w.z2 - w.z1) + 1;
        const palace = inPalace((w.x1 + w.x2) / 2, (w.z1 + w.z2) / 2) || w.h > 3;
        const horiz = w.z1 === w.z2;
        box(horiz ? len : 1, w.h, horiz ? 1 : len, palace ? M.wallPalace : M.wall, (w.x1 + w.x2) / 2, w.h / 2, (w.z1 + w.z2) / 2);
        box(horiz ? len + 0.2 : 1.3, 0.25, horiz ? 1.3 : len + 0.2, palace ? M.palaceRoof : M.tile, (w.x1 + w.x2) / 2, w.h + 0.1, (w.z1 + w.z2) / 2);
    }
    for (const g of GATES) {
        const horiz = g.z1 === g.z2, cx = (g.x1 + g.x2) / 2, cz = (g.z1 + g.z2) / 2, len = Math.hypot(g.x2 - g.x1, g.z2 - g.z1);
        const big = !g.village;
        const ph = big ? 6 : 4.2;
        for (const s of [-1, 1]) box(1.4, ph, 1.4, big ? M.red : M.darkWood, horiz ? cx + s * (len / 2 + 0.2) : cx, ph / 2, horiz ? cz : cz + s * (len / 2 + 0.2));
        const lintel = box(horiz ? len + 3 : 1.6, 0.6, horiz ? 1.6 : len + 3, big ? M.palaceRoof : M.tile, cx, ph, cz);
        const leaf = box(horiz ? len : 0.4, 2.6, horiz ? 0.4 : len, M.darkWood, cx, 1.3, cz);
        leaf.visible = false;
        gateLeaves[g.id] = leaf;
        if (big) roofs.push({mesh: lintel, box: {x: cx, z: cz, w: 4, d: 4}});
    }

    // ---------- buildings ----------
    for (const b of BUILDINGS) {
        const m = b.kind === 'palace' ? M.plasterYellow : b.kind === 'shrine' ? M.red : b.kind === 'mill' || b.kind === 'granary' ? M.wood : M.plaster;
        const body = box(b.w, b.h, b.d, m, b.x, b.h / 2, b.z);
        roofs.push({mesh: body, box: b, wall: true});
        // pillars along the front for the grand ones
        if (b.kind === 'palace') for (let k = -b.w / 2 + 1; k <= b.w / 2 - 1; k += 3) box(0.6, b.h, 0.6, M.red, b.x + k, b.h / 2, b.z + b.d / 2 + 0.6);
        roof(b, b.roof);
        if (b.kind === 'forge') {
            box(1.4, 4, 1.4, M.stone, b.x - 3, b.h + 2, b.z - 1);
            const smoke = new THREE.PointLight(0xff7a2a, 6, 10, 1.6); smoke.position.set(STATIONS.forgeFire.x, 1.4, STATIONS.forgeFire.z); scene.add(smoke);
            anim.push((t) => { smoke.intensity = 5 + Math.sin(t * 11) * 1.2 + Math.sin(t * 7.3); });
        }
        if (b.kind === 'mill') {
            const wheel = new THREE.Group();
            const rim = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.25, 6, 18), M.wood);
            wheel.add(rim);
            for (let k = 0; k < 8; k++) { const sp = box(0.3, 5.2, 0.5, M.wood, 0, 0, 0, wheel); sp.rotation.z = k * Math.PI / 8; }
            wheel.rotation.y = Math.PI / 2;
            wheel.position.set(b.x - b.w / 2 - 0.9, 1.6, b.z - 1);
            scene.add(wheel);
            anim.push((t) => { wheel.rotation.x = t * 0.8; });
        }
    }
    // the forge stations
    box(1.6, 1.0, 1.4, M.stone, STATIONS.forgeFire.x, 0.5, STATIONS.forgeFire.z + 0.3);
    const coals = box(1.1, 0.12, 0.9, M.fire, STATIONS.forgeFire.x, 1.05, STATIONS.forgeFire.z + 0.3);
    anim.push((t) => { coals.material.color.setHSL(0.06, 1, 0.5 + Math.sin(t * 9) * 0.06); });
    box(0.9, 0.7, 0.5, M.stone, STATIONS.anvil.x, 0.35, STATIONS.anvil.z);
    box(1.2, 0.25, 0.5, mat(0x3a3a3a, {metalness: 0.6, roughness: 0.4}), STATIONS.anvil.x, 0.82, STATIONS.anvil.z);
    box(1.6, 1.4, 0.5, M.darkWood, STATIONS.rack.x, 0.7, STATIONS.rack.z);
    for (let k = 0; k < 3; k++) box(0.12, 0.12, 0.9, mat(0x555555, {metalness: 0.6}), STATIONS.rack.x - 0.5 + k * 0.5, 1.3, STATIONS.rack.z);
    // granary receiving floor (marked)
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.6, 24), new THREE.MeshBasicMaterial({color: 0xf0d070, transparent: true, opacity: 0.45}));
    floor.rotation.x = -Math.PI / 2; floor.position.set(STATIONS.granary.x, 0.36, STATIONS.granary.z); scene.add(floor);
    // the supply crate, lantern cart, shrine altar
    box(1.4, 0.4, 2.4, M.wood, STATIONS.lanternCart.x, 0.7, STATIONS.lanternCart.z);
    for (let k = 0; k < 3; k++) { const l = box(0.4, 0.5, 0.4, M.cloth2, STATIONS.lanternCart.x, 1.15, STATIONS.lanternCart.z - 0.8 + k * 0.8); l.material = mat(0xe04030, {emissive: 0x802010}); }
    box(1.4, 0.9, 0.8, M.red, STATIONS.shrine.x, 0.45, STATIONS.shrine.z + 0.6);

    // ---------- stalls, platform, bridges, dock, boat ----------
    STALLS.forEach((s, i) => {
        const g = new THREE.Group();
        for (const [dx, dz] of [[-1.4, -1], [1.4, -1], [-1.4, 1], [1.4, 1]]) box(0.15, 2.4, 0.15, M.darkWood, dx, 1.2, dz, g);
        const cl = box(3.4, 0.12, 2.6, [M.cloth, M.cloth2, M.cloth3][i % 3], 0, 2.45, 0, g);
        cl.rotation.x = 0.12;
        box(2.6, 0.8, 0.9, M.wood, 0, 0.4, 0.6, g);
        for (let k = 0; k < 3; k++) box(0.5, 0.35, 0.5, [M.sack, M.leaf2, M.cloth2][k], -0.8 + k * 0.8, 0.98, 0.6, g);
        g.position.set(s.x, 0.3, s.z); g.rotation.y = s.rot;
        scene.add(g);
    });
    box(PLATFORM.w, 0.5, PLATFORM.d, M.wood, PLATFORM.x, 0.45, PLATFORM.z);
    for (const b of BRIDGES) {
        const w = b.x2 - b.x1, d = b.z2 - b.z1;
        box(w, 0.4, d, M.wood, (b.x1 + b.x2) / 2, 0.35, (b.z1 + b.z2) / 2);
        if (b.id !== 'landing') for (const s of [-1, 1]) box(w, 0.6, 0.2, M.darkWood, (b.x1 + b.x2) / 2, 0.85, (b.z1 + b.z2) / 2 + s * (d / 2 - 0.1));
    }
    const boat = new THREE.Group();
    box(1.8, 0.6, 4.4, M.darkWood, 0, 0, 0, boat);
    box(1.4, 0.15, 3.6, M.wood, 0, 0.3, 0, boat);
    boat.position.set(STATIONS.boat.x, -0.1, STATIONS.boat.z);
    scene.add(boat);
    anim.push((t) => { boat.rotation.z = Math.sin(t * 1.3) * 0.05; boat.position.y = -0.15 + Math.sin(t * 1.1) * 0.06; });
    // ferry space at the dock (reserved)
    const ferry = box(3, 0.5, 6, M.darkWood, 236, -0.1, 12);
    ferry.visible = true;

    // ---------- vegetation (instanced) ----------
    const trees = TREES.filter((t) => !isWater(t.x, t.z) && !nearRoad(t.x, t.z, 1.2) && !inTown(t.x, t.z) && !inPalace(t.x, t.z)
        && !BUILDINGS.some((b) => inBox(t.x, t.z, b, 2)) && !PADDIES.some((p) => inBox(t.x, t.z, p, 1)) && Math.hypot(t.x - PLATFORM.x, t.z - PLATFORM.z) > 7
        && !BRIDGES.some((b) => t.x > b.x1 - 4 && t.x < b.x2 + 4 && t.z > b.z1 - 4 && t.z < b.z2 + 4)      // keep piers and bridges clear
        && ![...Object.values(NPCS), ...Object.values(VISITORS)].some((n) => Math.hypot(t.x - n.x, t.z - n.z) < 6));   // nobody hides behind a crown
    const inst = (geom, material, list, place) => {
        const im = new THREE.InstancedMesh(geom, material, list.length);
        const o = new THREE.Object3D();
        list.forEach((t, i) => { place(o, t); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
        im.castShadow = true; im.receiveShadow = true;
        scene.add(im);
        return im;
    };
    const kinds = {palm: [], bamboo: [], tree: [], bush: []};
    for (const t of trees) kinds[t.type].push(t);
    const y = (t) => heightAt(t.x, t.z);
    inst(new THREE.CylinderGeometry(0.18, 0.28, 6, 6), M.trunk, kinds.palm, (o, t) => { o.position.set(t.x, y(t) + 3 * t.s, t.z); o.scale.setScalar(t.s); o.rotation.set(0.08, t.x, 0.06); });
    const frond = new THREE.ConeGeometry(2.8, 1.2, 7, 1, true);
    inst(frond, M.palmLeaf, kinds.palm, (o, t) => { o.position.set(t.x, y(t) + 6 * t.s, t.z); o.scale.set(t.s, t.s * 0.7, t.s); o.rotation.set(0, t.z, 0); });
    const bamboo = new THREE.CylinderGeometry(0.09, 0.12, 7, 5);
    const stalks = [];
    for (const t of kinds.bamboo) for (let k = 0; k < 6; k++) stalks.push({x: t.x + Math.cos(k * 1.7) * 0.7, z: t.z + Math.sin(k * 1.7) * 0.7, s: t.s * (0.8 + (k % 3) * 0.15)});
    inst(bamboo, M.bamboo, stalks, (o, t) => { o.position.set(t.x, y(t) + 3.5 * t.s, t.z); o.scale.set(1, t.s, 1); o.rotation.set(Math.sin(t.x) * 0.1, 0, Math.cos(t.z) * 0.1); });
    inst(new THREE.ConeGeometry(0.9, 2.6, 5), M.leaf2, kinds.bamboo, (o, t) => { o.position.set(t.x, y(t) + 6.6 * t.s, t.z); o.scale.setScalar(t.s); });
    inst(new THREE.CylinderGeometry(0.22, 0.32, 3, 6), M.trunk, kinds.tree, (o, t) => { o.position.set(t.x, y(t) + 1.5 * t.s, t.z); o.scale.setScalar(t.s); });
    inst(new THREE.IcosahedronGeometry(2.2, 0), M.leaf, kinds.tree, (o, t) => { o.position.set(t.x, y(t) + 4 * t.s, t.z); o.scale.set(t.s, t.s * 0.85, t.s); o.rotation.set(t.x, t.z, 0); });
    inst(new THREE.IcosahedronGeometry(1, 0), M.leaf2, kinds.bush, (o, t) => { o.position.set(t.x, y(t) + 0.6, t.z); o.scale.set(t.s * 1.3, t.s * 0.8, t.s * 1.3); });

    return {
        roofs, gateLeaves, anim, ground, boat,
        setGates(locked) { for (const [id, m] of Object.entries(gateLeaves)) m.visible = locked.includes(id); },
        update(t) { for (const f of anim) f(t); },
    };
}
export {HOME, PALACE, riverX};
