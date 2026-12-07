// simnpc.js - the Emperor's guards (patrol, notice, alert, chase, search, return; or driven by the Emperor),
// thieves on unsecured nights, the tax collector and his cordon, visitors (merchant, parade, boatman), palace
// defenders, and what the Emperor is allowed to see.
import {GUARD, SPEED, THIEF, ECON, PHASE, DAYS} from './rules.js';
import {POSTS, SPAWN, STATIONS, VISITORS, DEFENCE, TAX_POSTS, TAX_ROUTE, PALACE, BOAT_SPOTS, inTown, inPalace} from './island.js';
import {dist} from './physics.js';
import {hurt, charge, pay} from './simplay.js';

// ---------- guards ----------
export function spawnGuards(R) {
    const M = R.s.match;
    for (const p of POSTS) addGuard(R, {post: p.id, name: p.name, x: p.pts[0][0], z: p.pts[0][1], kind: 'post'});
}
function addGuard(R, o) {
    const M = R.s.match, id = 'g' + M.nextId++;
    M.guards[id] = {id, kind: 'post', hp: GUARD.hp, maxHp: GUARD.hp, dir: 0, state: 'patrol', wp: 0, target: null, alertT: 0, coolT: 0,
        path: null, pathT: 0, searchT: 0, last: null, controlled: false, mx: 0, mz: 0, inputT: 0, moving: false, home: {x: o.x, z: o.z}, ...o};
    return M.guards[id];
}
// who may this guard attack? law breakers, thieves, rebels in battle
function eligible(R, t) {
    const M = R.s.match;
    if (!t) return false;
    if (t.kind === 'thief') return t.state !== 'gone' && t.hp > 0;
    if (t.kind !== 'villager' || t.status !== 'alive') return false;
    if (M.up && M.up.stage === 'battle' && t.rebel) return true;
    return M.laws.travelBan && t.violation && !t.inTown;
}
export function sees(R, g, t, fov = true) {
    const d = dist(g, t);
    if (d > GUARD.sight) return false;
    if (fov && d > GUARD.near) {
        let a = Math.atan2(t.x - g.x, t.z - g.z) - g.dir;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        if (Math.abs(a) > GUARD.fov * Math.PI / 360) return false;
    }
    return R.field.sight(g.x, g.z, t.x, t.z);
}
function stepToward(R, g, x, z, speed, dt) {
    const F = R.field;
    let tx = x, tz = z;
    if (!F.lineFree(g.x, g.z, x, z, 0.55)) {
        if (!g.path || g.pathT <= 0 || g.pathGoal && Math.hypot(g.pathGoal.x - x, g.pathGoal.z - z) > 3) {
            g.path = F.path(g.x, g.z, x, z, 6000); g.pathT = 1; g.pathGoal = {x, z};
        }
        g.pathT -= dt;
        if (g.path) {
            while (g.path.length > 1 && Math.hypot(g.path[0].x - g.x, g.path[0].z - g.z) < 0.8) g.path.shift();
            if (g.path.length) { tx = g.path[0].x; tz = g.path[0].z; }
        }
    } else g.path = null;
    const dx = tx - g.x, dz = tz - g.z, d = Math.hypot(dx, dz);
    if (d < 0.05) { g.moving = false; return true; }
    const s = Math.min(d, speed * dt);
    const ox = g.x, oz = g.z;
    F.move(g, dx / d * s, dz / d * s);
    g.dir = Math.atan2(dx, dz);
    g.moving = Math.hypot(g.x - ox, g.z - oz) > 0.001;
    return Math.hypot(x - g.x, z - g.z) < 0.6;
}
function strike(R, g, t) {
    if (g.coolT > 0) return false;
    g.coolT = GUARD.cooldown;
    g.dir = Math.atan2(t.x - g.x, t.z - g.z);
    R.send('*', {type: 'fx', k: 'strike', id: g.id, x: t.x, z: t.z});
    if (t.kind === 'thief') { hurtThief(R, t, GUARD.damage); return true; }
    // palace defenders hit as hard as they are ready (early days: weaker), road guards at full strength
    const up = R.s.match.up, dmg = g.kind === 'defender' && up ? Math.round(GUARD.damage * up.readiness) : GUARD.damage;
    hurt(R, t, dmg, t.rebel ? 'fell in the uprising' : 'struck down by a guard');
    return true;
}
export function hurtGuard(R, g, n, by) {
    g.hp -= n;
    R.send('*', {type: 'fx', k: 'hit', id: g.id});
    if (g.hp <= 0) {
        g.hp = 0;
        g.state = 'down';
        g.moving = false;
        for (const a of Object.values(R.s.match.actors)) if (a.watch === g.id) releaseGuard(R, a, true);
        R.news(`${g.name} has fallen.`, 'info');
    } else if (!g.controlled && by) { g.target = by.id; g.state = 'chase'; }
    R.dirty();
}
function findTarget(R, g) {
    const M = R.s.match;
    let best = null, bd = 1e9;
    for (const a of Object.values(M.actors)) if (eligible(R, a) && sees(R, g, a) && dist(g, a) < bd) { best = a; bd = dist(g, a); }
    for (const n of Object.values(M.npcs)) if (n.kind === 'thief' && eligible(R, n) && sees(R, g, n) && dist(g, n) < bd) { best = n; bd = dist(g, n); }
    return best;
}
const targetOf = (R, id) => R.s.match.actors[id] || R.s.match.npcs[id];
export function update(R, dt) {
    const M = R.s.match;
    for (const g of Object.values(M.guards)) {
        if (g.hp <= 0) continue;
        g.coolT = Math.max(0, g.coolT - dt);
        if (g.kind === 'tax') { g.moving = false; continue; }
        if (g.controlled) {                     // driven by the Emperor: no AI, input goes stale after 1.5 s
            if (M.t - g.inputT > 1.5) g.mx = g.mz = 0;
            if (g.mx || g.mz) {
                const ox = g.x, oz = g.z;
                R.field.move(g, g.mx * SPEED.guardControlled * dt, g.mz * SPEED.guardControlled * dt);
                g.dir = Math.atan2(g.mx, g.mz);
                g.moving = Math.hypot(g.x - ox, g.z - oz) > 0.001;
            } else g.moving = false;
            continue;
        }
        ai(R, g, dt);
    }
    updateThieves(R, dt);
    updateTax(R, dt);
}
function ai(R, g, dt) {
    const M = R.s.match;
    const leash = g.kind === 'defender' ? 34 : GUARD.leash;
    let t = g.target && targetOf(R, g.target);
    if (t && !eligible(R, t)) {                   // back inside the walls, dead, gone: stop
        if (t.kind === 'villager' && t.status === 'alive') R.toast(t.id, 'The guard lets you go.', 'good');
        g.target = null; t = null; g.state = 'return'; g.alertT = 0; R.dirty();
    }
    if (!t && (g.state === 'patrol' || g.state === 'return' || g.state === 'hold' || g.state === 'search')) {
        const n = findTarget(R, g);
        if (n) {
            g.target = n.id; t = n; g.last = {x: n.x, z: n.z};
            const law = n.kind === 'villager' && !(M.up && n.rebel && M.up.stage === 'battle');
            g.state = law ? 'alert' : 'chase';
            g.alertT = law ? GUARD.alert : 0;
            if (n.kind === 'villager') {
                R.toast(n.id, law ? `${g.name} guard has spotted you outside the walls! Get out of sight or back to town.` : 'A guard is coming for you!', 'bad');
                if (n.inv.pet === 'dog') R.send(n.id, {type: 'toast', text: 'Your dog growls: a guard has seen you!', kind: 'warn'});
            }
            R.dirty();
        }
    }
    // dog: warns early when a guard close by is looking your way
    if (!t) for (const a of Object.values(M.actors)) if (a.inv && a.inv.pet === 'dog' && a.status === 'alive' && a.violation && !a.dogT && dist(g, a) < GUARD.sight + (a.upg.training ? 10 : 4) && dist(g, a) > GUARD.sight * 0.8) {
        a.dogT = M.t; R.send(a.id, {type: 'toast', text: 'Your dog growls toward a guard nearby.', kind: 'warn'});
    }
    switch (g.state) {
        case 'alert':
            g.moving = false;
            g.dir = Math.atan2(t.x - g.x, t.z - g.z);
            if ((g.alertT -= dt) <= 0) { g.state = 'chase'; R.dirty(); }
            break;
        case 'chase': {
            if (sees(R, g, t, false)) g.last = {x: t.x, z: t.z};
            else { g.state = 'search'; g.searchT = GUARD.search; R.dirty(); break; }
            if (dist(g, g.home) > leash) { g.state = 'return'; g.target = null; R.dirty(); break; }
            if (dist(g, t) <= GUARD.range) { g.moving = false; strike(R, g, t); }
            else stepToward(R, g, t.x, t.z, SPEED.guardChase, dt);
            break;
        }
        case 'search':
            if (t && sees(R, g, t)) { g.state = 'chase'; break; }
            stepToward(R, g, g.last.x, g.last.z, SPEED.guardChase * 0.8, dt);
            if ((g.searchT -= dt) <= 0) { g.state = 'return'; g.target = null; R.dirty(); }
            break;
        case 'return': {
            const home = g.kind === 'post' ? nearestWaypoint(g) : g.home;
            if (stepToward(R, g, home.x, home.z, SPEED.guardPatrol, dt)) { g.state = g.kind === 'post' ? 'patrol' : 'hold'; g.path = null; }
            break;
        }
        case 'hold':
            g.moving = false;
            break;
        case 'patrol': {
            const p = POSTS.find((q) => q.id === g.post);
            if (!p) { g.state = 'hold'; break; }
            const [x, z] = p.pts[g.wp % p.pts.length];
            if (stepToward(R, g, x, z, SPEED.guardPatrol, dt)) g.wp++;
            break;
        }
    }
}
function nearestWaypoint(g) {
    const p = POSTS.find((q) => q.id === g.post);
    let best = g.home, bd = 1e9;
    p.pts.forEach(([x, z], i) => { const d = Math.hypot(x - g.x, z - g.z); if (d < bd) { bd = d; best = {x, z}; g.wp = i; } });
    return best;
}

// ---------- the Emperor: watch, control, release, attack ----------
export function emperorAct(R, a, m) {
    const M = R.s.match, no = (t) => R.toast(a.id, t, 'bad');
    if (a.status !== 'alive') return;
    if (m.a === 'watch') {
        const g = M.guards[m.guard];
        if (!g || g.hp <= 0 || g.kind === 'tax') return no('That post has no guard.');
        if (a.watch && a.watch !== g.id) releaseGuard(R, a, true);
        a.watch = g.id; a.control = false; a.mx = a.mz = 0;
        R.dirty();
        return;
    }
    if (m.a === 'control') {
        const g = M.guards[a.watch];
        if (!g || g.hp <= 0) return no('Watch a guard first.');
        if (M.up && g.kind === 'defender' && false) return;
        g.controlled = true; g.mx = g.mz = 0; g.target = null; g.state = 'controlled'; g.path = null;
        a.control = true; a.mx = a.mz = 0;
        R.dirty();
        return R.toast(a.id, `You control the ${g.name} guard: WASD moves, click a target, F strikes.`, 'info');
    }
    if (m.a === 'release') { releaseGuard(R, a, false); return; }
    if (m.a === 'throne') { releaseGuard(R, a, true); return; }
    if (m.a === 'attack') {
        const g = M.guards[a.watch];
        if (!g || !a.control || !g.controlled) return no('You are not controlling a guard.');
        const t = targetOf(R, m.target);
        if (!t || !eligible(R, t)) return no('No valid target: guards only strike law breakers, thieves and rebels.');
        if (!sees(R, g, t, false)) return no('Your guard cannot see them.');
        if (dist(g, t) > GUARD.range + 0.4) return no('Out of reach: move closer.');
        if (g.coolT > 0) return no('Recovering...');
        strike(R, g, t);
        return;
    }
}
export function releaseGuard(R, a, clearWatch) {
    const M = R.s.match, g = M.guards[a.watch];
    if (g && g.controlled) { g.controlled = false; g.mx = g.mz = 0; g.state = 'return'; g.path = null; }
    a.control = false;
    if (clearWatch) a.watch = null;
    a.mx = a.mz = 0;
    R.dirty();
}
// villagers the Emperor may NOT see: everyone except those his watched guard sees, or who are in the palace
export function hiddenFromEmperor(R) {
    const M = R.s.match;
    if (M._hideT === M.t && M._hide) return M._hide;
    const emp = M.actors[M.emperorId], g = emp && M.guards[emp.watch];
    const hide = new Set();
    for (const a of Object.values(M.actors)) {
        if (a.kind !== 'villager' || a.status !== 'alive') continue;
        const vis = inPalace(a.x, a.z) || (emp && dist(emp, a) < 20 && R.field.sight(emp.x, emp.z, a.x, a.z)) || (g && g.hp > 0 && sees(R, g, a, false));
        if (!vis) hide.add(a.id);
    }
    Object.defineProperty(M, '_hide', {value: hide, enumerable: false, writable: true, configurable: true});
    Object.defineProperty(M, '_hideT', {value: M.t, enumerable: false, writable: true, configurable: true});
    return hide;
}

// ---------- visitors ----------
function addNpc(R, id, o) { R.s.match.npcs[id] = {id, dir: 0, moving: false, ...o}; R.dirty(); }
export function clearVisitors(R) {
    const M = R.s.match;
    for (const id of ['npc_merchant', 'npc_parade', 'collector']) delete M.npcs[id];
}
export function merchantArrives(R) {
    const v = VISITORS.npc_merchant;
    addNpc(R, 'npc_merchant', {kind: 'visitor', role: 'merchant', name: v.name, x: v.x, z: v.z, color: v.color});
    R.news('A traveling merchant has set up in the square until dusk.', 'good');
}
export function merchantLeaves(R) {
    if (R.s.match.npcs.npc_merchant) { delete R.s.match.npcs.npc_merchant; R.news('The merchant packs up and leaves.', 'info'); R.dirty(); }
}
export function paradeArrives(R) {
    const v = VISITORS.npc_parade;
    addNpc(R, 'npc_parade', {kind: 'visitor', role: 'parade', name: v.name, x: v.x, z: v.z, color: v.color});
    R.news(`The parade is in the square! The Parade master pays ${ECON.paradePay} coins per lantern carried to the shrine, until sundown.`, 'good');
}
export function paradeLeaves(R) {
    const M = R.s.match;
    delete M.npcs.npc_parade;
    for (const a of Object.values(M.actors)) if (a.errand) { a.errand = null; R.toast(a.id, 'Sundown: the parade is over and your errand expired.', 'info'); }
    R.dirty();
}
// ---------- the boatman (Prompt 6) ----------
// At match creation the room plans up to `max` secret visits (2 or 3, a room setting) on days 2-6, each inside
// the working day (never the morning decrees, never the dusk settlement) at a walkable shore spot. A visit
// counts the moment he arrives, bought or not. Each visit has ONE seat. Nobody is told when or where.
export function scheduleBoat(R) {
    const M = R.s.match, b = ECON.boat, fixed = R.s.dev.boat === 'fixed';
    const max = Math.max(0, Math.min(3, R.s.cfg?.boatVisits ?? b.maxVisits));
    const n = fixed ? max : Math.max(Math.min(1, max), max - (R.rng() < 0.35 ? 1 : 0));    // fewer is possible
    const days = b.days.slice(), chosen = [];
    while (chosen.length < n && days.length) chosen.push(fixed ? days.shift() : days.splice(Math.floor(R.rng() * days.length), 1)[0]);
    chosen.sort((x, y) => x - y);
    M.boat = {fare: b.price, max, count: 0, visits: chosen.map((day, i) => {
        const len = DAYS[day - 1].len, room = Math.max(1, len - PHASE.dusk - PHASE.morning - b.stay - 20);
        const at = PHASE.morning + 10 + (fixed ? 10 : Math.floor(R.rng() * room));
        const k = fixed ? i % BOAT_SPOTS.length : Math.floor(R.rng() * BOAT_SPOTS.length);
        const sp = R.field.freeSpot(BOAT_SPOTS[k].x, BOAT_SPOTS[k].z);
        return {id: `b${i + 1}`, day, at, until: Math.min(at + b.stay, len - PHASE.dusk - 2), x: sp.x, z: sp.z, spot: BOAT_SPOTS[k].name, state: 'pending', buyer: null};
    })};
}
// called every step: arrival, departure, and closing the offer cleanly when another phase takes over
export function updateBoat(R) {
    const M = R.s.match, B = M.boat;
    if (!B) return;
    for (const v of B.visits) if (v.state === 'pending' && v.day < M.day) v.state = 'missed';     // skipped over (dev clock)
    const here = B.visits.find((v) => v.state === 'here');
    if (here) {
        if (M.phase !== 'day' || M.day !== here.day || M.dayT >= here.until) closeVisit(R, here, 'gone');
        return;
    }
    if (M.phase !== 'day') return;
    const v = B.visits.find((x) => x.state === 'pending' && x.day === M.day && M.dayT >= x.at);
    if (!v) return;
    if (M.dayT >= v.until) { v.state = 'missed'; return; }
    v.state = 'here';
    B.count++;
    addNpc(R, 'npc_boatman', {kind: 'visitor', role: 'boatman', name: 'Boatman', x: v.x, z: v.z, color: VISITORS.npc_boatman.color, visit: v.id, fare: B.fare});
}
export function closeVisit(R, v, state) {
    v.state = state;
    delete R.s.match.npcs.npc_boatman;
    R.dirty();
}
// developer / test mode: bring the next planned visit forward to now (the cap still holds)
export function summonBoat(R, pid) {
    const M = R.s.match, B = M.boat, no = (t) => R.toast(pid, t, 'bad');
    if (!B) return;
    if (B.visits.some((v) => v.state === 'here')) return no('The boatman is already on the island.');
    const v = B.visits.find((x) => x.state === 'pending');
    if (!v) return no(`No boatman visits left this round (${B.count} of at most ${B.max} came).`);
    if (M.phase !== 'day' || M.len - PHASE.dusk - M.dayT < 20) return no('He only comes during the working day, with time to spare: skip to the next day first.');
    const me = M.actors[pid], focus = me && me.kind === 'villager' && me.status === 'alive' ? me : M.actors[Object.keys(M.actors).find((id) => M.actors[id].kind === 'villager' && M.actors[id].status === 'alive')];
    const sp = focus ? BOAT_SPOTS.reduce((p, q) => dist(q, focus) < dist(p, focus) ? q : p) : BOAT_SPOTS[0];
    const f = R.field.freeSpot(sp.x, sp.z);
    Object.assign(v, {day: M.day, at: M.dayT, until: Math.min(M.dayT + ECON.boat.stay, M.len - PHASE.dusk - 2), x: f.x, z: f.z, spot: sp.name});
    updateBoat(R);
    R.toast(pid, `dev: the boatman is at ${sp.name}.`, 'info');
}

// ---------- thieves ----------
export function startThieves(R) {
    const M = R.s.match;
    M.theft = {resolved: false, stolen: false};
    for (let i = 0; i < THIEF.count; i++) addNpc(R, 'thief' + i, {kind: 'thief', role: 'thief', name: 'Thief', x: SPAWN.thiefIn.x + i * 1.5, z: SPAWN.thiefIn.z + i, hp: THIEF.hp, grip: THIEF.grip, state: 'enter', crate: false, takeT: 0, grabT: {}});
    R.news('Thieves slip in through the unsecured gates! Stop them taking the supply crate (click a thief to grab them).', 'bad');
}
function hurtThief(R, n, dmg) {
    n.hp -= dmg;
    if (n.hp <= 0) thiefFlees(R, n, 'driven off by a guard');
}
function thiefFlees(R, n, why) {
    if (n.crate) { n.crate = false; R.s.match.items.crate = null; }
    n.state = 'flee';
    R.news(`A thief was ${why}.`, 'good');
    R.dirty();
}
export function grabThief(R, a, id) {
    const M = R.s.match, n = M.npcs[id];
    if (!n || n.state === 'flee' || n.state === 'gone') return;
    if ((n.grabT[a.id] || 0) > M.t) return;
    n.grabT[a.id] = M.t + 0.5;
    n.grip--;
    R.send('*', {type: 'fx', k: 'grab', id});
    if (n.grip <= 0) thiefFlees(R, n, `stopped by ${a.name}`);
    else R.toast(a.id, `You grab the thief! (${n.grip} more)`, 'info');
    R.dirty();
}
function updateThieves(R, dt) {
    const M = R.s.match;
    for (const n of Object.values(M.npcs)) {
        if (n.kind !== 'thief') continue;
        const crate = STATIONS.crate;
        if (n.state === 'enter') {
            if (M.items.crate === 'taken') { n.state = 'flee'; continue; }
            if (stepToward(R, n, crate.x + 1, crate.z, SPEED.thief, dt)) { n.state = 'take'; n.takeT = THIEF.take; }
        } else if (n.state === 'take') {
            n.moving = false;
            if (M.items.crate === 'taken') { n.state = 'flee'; continue; }
            if ((n.takeT -= dt) <= 0) { n.crate = true; M.items.crate = 'taken'; n.state = 'carry'; R.news('A thief has the supply crate!', 'bad'); R.dirty(); }
        } else if (n.state === 'carry') {
            if (stepToward(R, n, SPAWN.thiefOut.x, SPAWN.thiefOut.z, SPEED.thief * 0.85, dt)) {
                n.state = 'gone'; n.crate = false; M.items.crate = 'stolen';
                stolen(R);
            }
        } else if (n.state === 'flee') {
            if (stepToward(R, n, SPAWN.thiefOut.x + 6, SPAWN.thiefOut.z + 4, SPEED.thief * 1.2, dt)) n.state = 'gone';
        }
    }
}
function stolen(R) {
    const M = R.s.match;
    if (!M.theft || M.theft.resolved) return;
    M.theft.resolved = true; M.theft.stolen = true;
    M.flags.lostShipments++;
    M.flags.nextShortage.push({item: 'strap', n: 1, why: 'a shipment was stolen by thieves'}, {item: 'meal', n: 2, why: 'a shipment was stolen by thieves'});
    R.news('The thieves got away with the supply crate: one shipment lost. The stall will be short tomorrow.', 'bad');
}
export function endThieves(R) {
    const M = R.s.match;
    if (M.theft && !M.theft.resolved) {
        if (Object.values(M.npcs).some((n) => n.kind === 'thief' && n.crate)) stolen(R);
        else { M.theft.resolved = true; R.news('The night passes: the supply crate is safe.', 'good'); }
    }
    for (const id of Object.keys(M.npcs)) if (M.npcs[id].kind === 'thief') delete M.npcs[id];
    if (M.items.crate !== 'stolen') M.items.crate = null;
    else M.items.crate = null;       // a new crate arrives with the morning
    R.dirty();
}

// ---------- tax collection ----------
export function startTax(R) {
    const M = R.s.match;
    M.today.tax = {start: M.t, end: M.dayStart + M.len - PHASE.dusk, paid: {}, wp: 0};
    addNpc(R, 'collector', {kind: 'collector', role: 'collector', name: 'Tax collector', x: TAX_ROUTE[0][0], z: TAX_ROUTE[0][1], color: 0x2a2a2a});
    TAX_POSTS.forEach(([x, z], i) => addGuard(R, {kind: 'tax', name: i ? 'East Gate tax guard' : 'Main Gate tax guard', x, z, post: null, state: 'hold'}));
    R.news(`TAX COLLECTION until dusk: pay ${taxRate(M)} coins now, or dodge the collector - the rate rises by ${ECON.tax.step} every ${ECON.tax.every} s, and guards fine anyone leaving unpaid.`, 'bad');
}
export const taxRate = (M) => M.today.tax ? ECON.tax.start + ECON.tax.step * Math.floor((M.t - M.today.tax.start) / ECON.tax.every) : 0;
function collect(R, a, n, why) {
    const M = R.s.match, tax = M.today.tax;
    if (!tax || tax.paid[a.id] !== undefined) return;
    tax.paid[a.id] = charge(R, a, n, why, true);
    R.dirty();
}
export function payTax(R, a) {
    const M = R.s.match, tax = M.today.tax;
    if (!tax || M.t >= tax.end) return R.toast(a.id, 'No tax is being collected.', 'bad');
    if (tax.paid[a.id] !== undefined) return R.toast(a.id, 'You have already paid.', 'info');
    collect(R, a, taxRate(M), 'Tax paid');
    R.toast(a.id, 'Tax paid. The collector leaves you alone.', 'info');
}
export function leftTown(R, a) {           // tax guards fine those who slip out unpaid
    const M = R.s.match, tax = M.today.tax;
    if (!tax || tax.paid[a.id] !== undefined || M.t >= tax.end) return;
    const g = Object.values(M.guards).find((q) => q.kind === 'tax' && dist(q, a) < 8);
    if (!g) return;
    collect(R, a, taxRate(M) * ECON.tax.exitMul, 'Fine for leaving unpaid');
    R.toast(a.id, `Caught leaving without paying: fined ${taxRate(M) * ECON.tax.exitMul} coins.`, 'bad');
}
function updateTax(R, dt) {
    const M = R.s.match, tax = M.today.tax, c = M.npcs.collector;
    if (!tax || !c) return;
    const [x, z] = TAX_ROUTE[tax.wp % TAX_ROUTE.length];
    // chase an unpaid villager he can see, otherwise walk his round
    let prey = null;
    for (const a of R.villagers()) if (tax.paid[a.id] === undefined && a.inTown && dist(c, a) < 10 && R.field.sight(c.x, c.z, a.x, a.z)) { prey = a; break; }
    if (prey) {
        stepToward(R, c, prey.x, prey.z, SPEED.npc * 1.25, dt);
        if (dist(c, prey) < 2.2) {
            const n = taxRate(M);
            collect(R, prey, n, 'Tax collected');
            R.toast(prey.id, `The collector caught you: ${n} coins taken.`, 'bad');
        }
    } else if (stepToward(R, c, x, z, SPEED.npc, dt)) tax.wp++;
}
export function endTax(R) {
    const M = R.s.match, tax = M.today.tax;
    if (!tax) return;
    const dodged = R.villagers().filter((a) => tax.paid[a.id] === undefined).length;
    tax.over = true;
    delete M.npcs.collector;
    for (const id of Object.keys(M.guards)) if (M.guards[id].kind === 'tax') delete M.guards[id];
    R.news(`Tax collection is over.${dodged ? ` ${dodged} villager${dodged > 1 ? 's' : ''} kept their coins.` : ''}`, 'info');
    R.dirty();
}

// ---------- palace defenders (uprisings) ----------
export function spawnDefenders(R, up) {
    for (let i = 0; i < up.defenders; i++) {
        const [x, z] = DEFENCE[i % DEFENCE.length];
        const g = addGuard(R, {kind: 'defender', name: 'Palace guard', x: x + Math.floor(i / DEFENCE.length) * 1.2, z, post: null, state: 'hold'});
        g.hp = g.maxHp = up.defenderHp;
    }
}
export function removeDefenders(R) {
    const M = R.s.match;
    for (const id of Object.keys(M.guards)) if (M.guards[id].kind === 'defender') delete M.guards[id];
    for (const g of Object.values(M.guards)) if (g.hp <= 0) { g.hp = g.maxHp; Object.assign(g, {x: g.home.x, z: g.home.z, state: 'patrol', target: null}); }
    R.dirty();
}
export const PALACE_AREA = PALACE, IN_TOWN = inTown;
export {pay};
