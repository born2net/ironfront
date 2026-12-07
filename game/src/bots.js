// bots.js - computer players for TEST MODE. Bots are ordinary players in the Room: they send the same
// {type:'input'} and {type:'act'} messages a human would (through R.handle), so every rule still applies.
// Villager bots carry rice when food is short, work at the forge, stroll the village, sometimes take the
// boatman's seat, join uprisings, buy a gun and fight. The Emperor bot picks its decrees after a short think. Memory lives in R.botMem (not in the
// snapshot state).
import {STATIONS, NPCS, HOME} from './island.js';
import {INTERACT, GEAR} from './rules.js';

const say = (R, pid, m) => R.handle(pid, {type: 'act', mid: R.s.match.id, ...m});
const d2 = (a, x, z) => Math.hypot(a.x - x, a.z - z);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function driveBots(R, dt) {
    const s = R.s, M = s.match;
    if (!M || s.phase !== 'match') return;
    for (const p of Object.values(s.players)) {
        if (!p.bot) continue;
        const a = M.actors[p.id];
        if (!a) continue;
        const b = R.botMem[p.id] || (R.botMem[p.id] = {think: Math.random(), goal: null, path: null, pathT: 0, stuckT: 0, lx: 0, lz: 0, role: Math.random() < 0.5 ? 'smith' : 'stroll', decT: 2 + Math.random() * 4});
        if (a.kind === 'emperor') { emperor(R, a, b, dt); continue; }
        if (a.status !== 'alive') continue;
        if ((b.think -= dt) <= 0) { b.think = (b.slow || 0.4) + Math.random() * 0.3; villager(R, a, b); }
        steer(R, a, b, dt);
    }
}

// ---------- the Emperor bot: decrees, and nothing reckless ----------
function emperor(R, a, b, dt) {
    const M = R.s.match;
    if (M.hand && !M.hand.done && M.hand.major) {
        if ((b.decT -= dt) <= 0) {
            b.decT = 2 + Math.random() * 4;
            say(R, a.id, {a: 'decree', major: pick(M.hand.major), mini: pick(M.hand.mini)});
        }
    }
}

// ---------- a villager's plan, re-thought a few times a second ----------
function villager(R, a, b) {
    const M = R.s.match, up = M.up, id = a.id;
    b.goal = null; b.use = null;
    if (up) return rebel(R, a, b, up);
    const c = M.crisis && !M.crisis.resolved ? M.crisis : null;
    const safe = c && ((c.ledger[id] || 0) > 0 || a.ration);
    // the boatman: a bot with the fare that comes upon him decides once per visit (about half the time) to go
    const bm = M.npcs.npc_boatman;
    if (bm && a.wallet >= bm.fare && R.seesBoat(id)) {
        b.boat = b.boat || {};
        if (b.boat[bm.visit] === undefined) b.boat[bm.visit] = Math.random() < 0.5;
        if (b.boat[bm.visit]) {
            if (d2(a, bm.x, bm.z) <= INTERACT - 0.2) { b.goal = null; return say(R, id, {a: 'boat', visit: bm.visit}); }
            b.goal = {x: bm.x, z: bm.z};
            return;
        }
    }
    // 1. rice: in a crisis (until personally safe), or whenever already carrying a sack
    if (a.carry || (c && !safe)) {
        if (a.carry) return go(R, a, b, STATIONS.granary, 'st:granary');
        const sacks = Object.values(M.sacks).filter((k) => k.state === 'world');
        if (sacks.length) {
            const k = sacks.reduce((p, q) => d2(a, q.x, q.z) < d2(a, p.x, p.z) ? q : p);
            return go(R, a, b, k, k.id);
        }
    }
    // 2. pay the tax when the collector is around (bots are law-abiding)
    if (M.today.tax && !M.today.tax.over && M.today.tax.paid && M.today.tax.paid[id] === undefined && a.wallet >= 10 && Math.random() < 0.3) say(R, id, {a: 'payTax'});
    // 3. work at the forge, or stroll the village
    if (b.role === 'smith') return smith(R, a, b);
    if (!b.stroll || d2(a, b.stroll.x, b.stroll.z) < 2 || Math.random() < 0.02) {
        b.stroll = {x: HOME.x1 + 6 + Math.random() * (HOME.x2 - HOME.x1 - 12), z: HOME.z1 + 6 + Math.random() * (HOME.z2 - HOME.z1 - 16)};
    }
    b.goal = b.stroll;
}
function smith(R, a, b) {
    const j = a.job;
    if (!j || j.type !== 'smith') return go(R, a, b, NPCS.npc_smith, 'npc:npc_smith', 'job');
    if (a.busy) return;                         // heating: stay by the fire
    const step = ['rack', 'forgeFire', 'anvil'][j.step];
    if (step) return go(R, a, b, STATIONS[step], 'st:' + step);
    return go(R, a, b, NPCS.npc_smith, 'npc:npc_smith');
}
// ---------- uprisings ----------
function rebel(R, a, b, up) {
    const M = R.s.match, id = a.id;
    if (a.carry) say(R, id, {a: 'drop'});
    if (up.stage === 'offer') {
        if (!up.volunteers.includes(id) && !up.declined.includes(id)) {
            const join = up.kind === 'final' || Math.random() < 0.35 + (60 - M.happiness) / 100;
            say(R, id, {a: 'rebel', on: join});
        }
        return;
    }
    if (!a.rebel) return;
    if (up.stage === 'prep') {
        for (const k of ['musket', 'vest', 'stamina']) {
            const g = GEAR[k];
            if (!a.inv[g.slot] && a.wallet >= g.price) say(R, id, {a: 'buy', item: k, from: 'store'});
        }
        if (!up.done[id]) say(R, id, {a: 'prepDone'});
        return;
    }
    if (up.stage === 'vote') {
        const live = up.rebels.filter((r) => M.actors[r].status === 'alive');
        if (!up.votes[id] && live.length) say(R, id, {a: 'cvote', target: live[0]});
        return;
    }
    if (up.succ && up.succ.from === id) {
        const live = up.rebels.filter((r) => r !== id && M.actors[r].status === 'alive');
        if (live.length) say(R, id, {a: 'successor', target: live[0]});
        return;
    }
    if (up.stage !== 'battle') return;
    // battle: march on the Emperor, shoot defenders in the way and the Emperor in range
    const emp = M.actors[M.emperorId];
    if (a.inv.gun && a.ammo > 0 && !(a.reloadT > 0)) {
        const range = GEAR[a.inv.gun].range + (a.upg.rifling ? 3 : 0) - 0.5;
        const targets = [emp, ...Object.values(M.guards).filter((g) => g.kind === 'defender' && g.hp > 0)]
            .filter((t) => t && (t.hp > 0) && d2(a, t.x, t.z) < range);
        if (targets.length) {
            const t = targets.reduce((p, q) => d2(a, q.x, q.z) < d2(a, p.x, p.z) ? q : p);
            say(R, id, {a: 'fire', target: t === emp ? M.emperorId : t.id});
        }
    }
    if (a.inv.gun && a.ammo <= 0 && !(a.reloadT > 0)) say(R, id, {a: 'reload'});
    // keep some distance with a gun; walk right up without one
    const keep = a.inv.gun ? 8 : 1.5;
    b.goal = d2(a, emp.x, emp.z) > keep ? {x: emp.x, z: emp.z} : null;
}

// walk to p; once in reach, use it (or take the job there)
function go(R, a, b, p, target, job) {
    const r = target.startsWith('sack') ? 0.5 : target.startsWith('npc:') ? 0.6 : (p.r || 0.8);
    if (d2(a, p.x, p.z) <= INTERACT + r - 0.6) {
        b.goal = null;
        if (job) say(R, a.id, {a: 'takeJob', job: 'smith'});
        else say(R, a.id, {a: 'use', target});
        return;
    }
    b.goal = {x: p.x, z: p.z};
}

// ---------- movement: A* path, then WASD toward the next waypoint ----------
function steer(R, a, b, dt) {
    const M = R.s.match, g = b.goal;
    let mx = 0, mz = 0;
    if (g && !a.busy) {
        b.pathT -= dt;
        const moved = Math.hypot(a.x - b.lx, a.z - b.lz);
        b.lx = a.x; b.lz = a.z;
        b.stuckT = moved < 0.02 ? b.stuckT + dt : 0;
        if (!b.path || b.pathT <= 0 || !b.pathGoal || Math.hypot(b.pathGoal.x - g.x, b.pathGoal.z - g.z) > 2 || b.stuckT > 1.5) {
            b.path = R.field.path(a.x, a.z, g.x, g.z, 40000);
            b.pathGoal = {x: g.x, z: g.z};
            b.pathT = 4;
            if (b.stuckT > 1.5) { b.stuckT = 0; b.jiggle = 0.6; }
        }
        const pts = b.path;
        while (pts && pts.length > 1 && Math.hypot(pts[1].x - a.x, pts[1].z - a.z) < 0.7) pts.shift();
        const nx = pts && pts.length > 1 ? pts[1] : g;
        const dx = nx.x - a.x, dz = nx.z - a.z, L = Math.hypot(dx, dz);
        if (L > 0.3) { mx = dx / L; mz = dz / L; }
        if (b.jiggle > 0) { b.jiggle -= dt; const t = mx; mx = -mz; mz = t; }      // side-step out of a corner
    }
    if (mx !== a.mx || mz !== a.mz || M.t - (a.inputT || 0) > 1) R.handle(a.id, {type: 'input', mx, mz, mid: M.id});
}
