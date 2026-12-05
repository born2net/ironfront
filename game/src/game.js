// The rules of a mission: money (flux), power, the tech tree, building, the computer opponent, the objectives
// and how the mission ends. Structures are built at the Command Center one at a time, then placed on the map;
// droids come from the Droid Foundry and vehicles from the War Factory. What can be built depends on the
// structures standing (needs) and on the mission (level.tech).

// power: what each structure makes (+) or uses (-). Low power (used > made) slows all production and shuts
// turrets down, for both sides.
export const POWER = {hq: 30, reactor: 60, refinery: -15, barracks: -10, factory: -25, turret: -15, radar: -20, lab: -30};
const LOW_POWER_RATE = 0.35;

export const BUILD = [
    // structures: from the Command Center, then placed
    {key: 'reactor', label: 'Reactor', cost: 500, time: 8, from: 'hq', needs: [], tip: 'Power for the base. Low power slows building and shuts turrets down.'},
    {key: 'refinery', label: 'Refinery', cost: 1400, time: 12, from: 'hq', needs: ['reactor'], tip: 'Turns flux into credits. Comes with a harvester.'},
    {key: 'barracks', label: 'Droid Foundry', cost: 400, time: 7, from: 'hq', needs: ['reactor'], tip: 'Builds droid troopers.'},
    {key: 'factory', label: 'War Factory', cost: 1200, time: 12, from: 'hq', needs: ['refinery'], tip: 'Builds vehicles and walkers.'},
    {key: 'turret', label: 'Pulse Turret', cost: 600, time: 8, from: 'hq', needs: ['barracks'], tip: 'Guards the base. Needs power.'},
    {key: 'radar', label: 'Sensor Array', cost: 800, time: 10, from: 'hq', needs: ['factory'], tip: 'Shows the enemy on the radar and warns of each attack wave.'},
    {key: 'lab', label: 'Research Lab', cost: 1500, time: 14, from: 'hq', needs: ['radar'], tip: 'Unlocks Railgun Tanks, Juggernauts and Titans.'},
    // units
    {key: 'soldier', label: 'Droid Trooper', cost: 100, time: 4, from: 'barracks', needs: ['barracks'], tip: 'Cheap pulse-rifle droid. Weak against armour.'},
    {key: 'buggy', label: 'Scout Rover', cost: 400, time: 6, from: 'factory', needs: ['factory'], tip: 'Fast scout, rapid laser: shreds droids. Weak against tanks.'},
    {key: 'tankLight', label: 'Striker', cost: 600, time: 8, from: 'factory', needs: ['factory'], tip: 'Quick light tank, an all-rounder.'},
    {key: 'tank', label: 'Warhound', cost: 900, time: 11, from: 'factory', needs: ['factory', 'radar'], tip: 'The main battle tank: plasma cannon.'},
    {key: 'tankDestroyer', label: 'Railgun Tank', cost: 1000, time: 11, from: 'factory', needs: ['factory', 'lab'], tip: 'Long-range railgun: kills armour. Weak against droids.'},
    {key: 'tankHeavy', label: 'Juggernaut', cost: 1300, time: 15, from: 'factory', needs: ['factory', 'lab'], tip: 'Thick armour, big gun, slow.'},
    {key: 'mech', label: 'Titan Walker', cost: 1800, time: 18, from: 'factory', needs: ['factory', 'lab'], tip: 'A walking war machine: strong against everything.'},
    {key: 'harvester', label: 'Harvester', cost: 1200, time: 12, from: 'factory', needs: ['factory', 'refinery'], tip: 'Mines flux. More harvesters, more credits.'},
    // the Swarm's own robots (never in the player's tech)
    {key: 'skitter', label: 'Skitter', cost: 150, time: 5, from: 'barracks', needs: ['barracks'], pack: 3, tip: 'A tiny robot that runs at you and blows itself up. Built in packs of three.'},
    {key: 'brute', label: 'Brute', cost: 700, time: 10, from: 'barracks', needs: ['barracks'], tip: 'A big brawler robot. Splits into two Skitters when it falls.'},
    {key: 'colossus', label: 'Colossus', cost: 3000, time: 30, from: 'factory', needs: ['factory'], tip: 'The Swarm war giant.'},
];
export const byKey = Object.fromEntries(BUILD.map((b) => [b.key, b]));
export const isStructure = (key) => byKey[key]?.from === 'hq';
export const NAMES = {hq: 'Command Center', ...Object.fromEntries(BUILD.filter((b) => b.from === 'hq').map((b) => [b.key, b.label]))};
const INTEL_AHEAD = 45;

export class Game {
    /**
     * @param world  the shared world (units, props, note, ...)
     * @param level  the mission (levels.js)
     * @param make   {unit(team, key, building) => Unit, structure(team, key, x, z) => Prop}
     * @param events {credits(n, gained, at), objectives(list), ended(won, stats), ready(key)}
     */
    constructor(world, level, make, events) {
        this.world = world;
        this.level = level;
        this.make = make;
        this.events = events;
        this.credits = {player: level.credits, enemy: level.ai.credits};
        this.queues = {player: {hq: [], factory: [], barracks: []}, enemy: {hq: [], factory: [], barracks: []}};
        this.progress = {player: {hq: 0, factory: 0, barracks: 0}, enemy: {hq: 0, factory: 0, barracks: 0}};
        this.ready = {player: null, enemy: null};   // a finished structure waiting to be placed
        this.time = 0;
        this.over = false;
        this.ai = {...level.ai, guardsMax: level.ai.guards, waveT: level.ai.waveStart, wave: 0, defendT: 0, guards: new Set(), warned: -1, groups: [], beaten: 0};
        this.stats = {built: 0, lost: 0, killed: 0, razed: 0, buildingsLost: 0, earned: 0};
        this.objectives = level.objectives.map((o) => ({...o, done: false, note: ''}));
        this.power = {player: {made: 0, used: 0, low: false}, enemy: {made: 0, used: 0, low: false}};
        this.updatePower();
        world.onDeath = (o) => {
            if (o.team === 'player') { if (o.building) this.stats.buildingsLost++; else this.stats.lost++; }
            if (o.team === 'enemy') { if (o.building) this.stats.razed++; else this.stats.killed++; }
            if (o.building) this.updatePower();
        };
    }

    /** once both bases stand: count what the destroy objectives are about, show the objectives */
    begin() {
        this.updatePower();
        for (const o of this.objectives) {
            if (o.type === 'destroy') o.all = Math.max(1, o.role ? this.count('enemy', o.role) : this.structures('enemy').length);
        }
        this.checkObjectives();
        this.events.objectives(this.shownObjectives(), this.objectives);
    }

    structure(team, role) {
        return this.world.props.find((p) => p.team === team && p.role === role && !p.dead) || null;
    }
    structures(team) { return this.world.props.filter((p) => p.team === team && p.building && !p.dead); }
    count(team, role) { return this.world.props.filter((p) => p.team === team && p.role === role && !p.dead).length; }

    earn(team, n, at) {
        this.credits[team] += n;
        if (team === 'player') {
            this.stats.earned += n;
            this.events.credits(this.credits.player, n, at);
        }
    }

    // ---------------- power ----------------
    updatePower() {
        for (const team of ['player', 'enemy']) {
            let made = 0, used = 0;
            for (const p of this.structures(team)) {
                const w = POWER[p.role] || 0;
                if (w > 0) made += w; else used -= w;
            }
            this.power[team] = {made, used, low: used > made};
        }
    }
    powered(team) { return !this.power[team].low; }
    /** a working sensor array: enemies on the radar, warnings of attack waves */
    sensors(team = 'player') { return !!this.structure(team, 'radar') && this.powered(team); }

    // ---------------- the tech tree ----------------
    /** may this mission build it at all */
    allowed(team, key) { return team === 'player' ? this.level.tech.includes(key) : this.ai.units.includes(key); }
    /** the first structure it still needs, or null */
    missing(team, key) {
        const b = byKey[key];
        if (team === 'player' && b.from === 'hq' && !this.structure(team, 'hq')) return 'hq';
        return b.needs.find((r) => !this.structure(team, r)) || null;
    }

    /** start building (paid at once); returns '' or why not */
    order(team, key) {
        const b = byKey[key];
        if (!b || !this.allowed(team, key)) return 'Not available in this mission';
        const need = this.missing(team, key);
        if (need) return `Needs a ${NAMES[need]}`;
        if (this.credits[team] < b.cost) return 'Insufficient credits';
        const q = this.queues[team][b.from];
        if (b.from === 'hq' && (q.length || this.ready[team])) return this.ready[team] ? `Place the ${byKey[this.ready[team]].label} first` : 'Already building a structure';
        if (q.length >= 5) return 'Queue full';
        this.credits[team] -= b.cost;
        q.push(key);
        if (team === 'player') this.events.credits(this.credits.player, 0);
        return '';
    }
    /** take the last one of a kind off the queue (or a finished structure not placed yet), money back */
    cancel(team, key) {
        const b = byKey[key], q = this.queues[team][b.from];
        if (this.ready[team] === key) { this.ready[team] = null; }
        else {
            const i = q.lastIndexOf(key);
            if (i < 0) return false;
            q.splice(i, 1);
            if (i === 0) this.progress[team][b.from] = 0;
        }
        this.credits[team] += b.cost;
        if (team === 'player') this.events.credits(this.credits.player, 0);
        return true;
    }
    /** put the finished structure on the map (the place was checked by the caller) */
    place(team, x, z) {
        const key = this.ready[team];
        if (!key) return null;
        this.ready[team] = null;
        const p = this.make.structure(team, key, x, z, true);
        if (team === 'player') this.stats.built++;
        this.updatePower();
        if (key === 'refinery') this.world.later(2.4, () => { if (!p.dead) this.make.unit(team, 'harvester', p); });   // a free harvester
        return p;
    }
    /** for the build buttons */
    status(team, key) {
        const b = byKey[key], q = this.queues[team][b.from];
        const count = q.filter((k) => k === key).length;
        const working = q[0] === key ? this.progress[team][b.from] / b.time : 0;
        const need = this.missing(team, key);
        return {count, working, need, ready: this.ready[team] === key, affordable: this.credits[team] >= b.cost,
            busy: b.from === 'hq' && (q.length > 0 || !!this.ready[team]) && !count && this.ready[team] !== key};
    }

    update(dt) {
        if (this.over) return;
        this.time += dt;
        if ((this.powerT = (this.powerT ?? 0) - dt) <= 0) { this.powerT = 0.5; this.updatePower(); }
        for (const team of ['player', 'enemy']) {
            const rate = this.powered(team) ? 1 : LOW_POWER_RATE;
            for (const from of ['hq', 'factory', 'barracks']) {
                const q = this.queues[team][from];
                if (!q.length) continue;
                const building = this.structure(team, from);
                if (!building) { for (const k of q) this.credits[team] += byKey[k].cost; q.length = 0; this.progress[team][from] = 0; continue; }   // lost with the building: refunded
                this.progress[team][from] += dt * rate;
                if (this.progress[team][from] < byKey[q[0]].time) continue;
                const key = q.shift();
                this.progress[team][from] = 0;
                if (from === 'hq') {
                    this.ready[team] = key;
                    if (team === 'player') this.events.ready(key);
                    continue;
                }
                for (let i = 0; i < (byKey[key].pack || 1); i++) {   // a pack of skitters comes out at once
                    const u = this.make.unit(team, key, building);
                    if (team === 'player') { this.stats.built++; this.world.note(`${byKey[key].label} ready`); this.world.sfx.ready(); this.world.sfx.say('Unit ready', 'unit'); }
                    else this.newEnemy(u);
                }
            }
        }
        this.updateAI(dt);
        if ((this.checkT = (this.checkT ?? 0.5) - dt) <= 0) { this.checkT = 0.5; this.checkObjectives(); this.checkEnd(); }
    }

    // ---------------- the computer ----------------
    /** the plan of the next wave: the list in order, then its last two in turn */
    get nextWave() {
        const W = this.ai.waves, n = this.ai.wave;
        return W[n < W.length ? n : Math.max(0, W.length - 2) + ((n - W.length) % Math.min(2, W.length))];
    }
    newEnemy(u) {
        if (u.def.boss && this.time > 5) this.world.sfx.say('Warning. Colossus detected', 'colossus', 60);
        if (this.ai.guards.size < this.ai.guardsMax) this.ai.guards.add(u);   // the first few stay home as guards
    }
    updateAI(dt) {
        const w = this.world, ai = this.ai;
        this.credits.enemy += ai.income * dt;
        // build for the coming wave (what this mission does not allow becomes a light tank or a trooper)
        const plan = this.nextWave;
        const pick = (from) => {
            const keys = plan.mix.filter((k) => byKey[k].from === from);
            if (!keys.length) return from === 'barracks' ? (Math.random() < 0.3 ? 'soldier' : null) : 'tankLight';
            const k = keys[Math.floor(Math.random() * keys.length)];
            return this.allowed('enemy', k) ? k : from === 'factory' ? 'tankLight' : 'soldier';
        };
        if (!this.queues.enemy.factory.length && this.structure('enemy', 'factory')) { const k = pick('factory'); if (k) this.order('enemy', k); }
        if (this.queues.enemy.barracks.length < 2 && this.credits.enemy > 400 && this.structure('enemy', 'barracks')) { const k = pick('barracks'); if (k) this.order('enemy', k); }
        // the intel: what the next wave is, ahead of time (only with a working sensor array)
        if (ai.waveT <= INTEL_AHEAD && ai.warned !== ai.wave) {
            ai.warned = ai.wave;
            if (this.sensors()) { w.note(`INTEL: ${plan.type} attack coming - ${plan.advice}`, 7); w.sfx.alert(); w.sfx.say(`Intel: ${plan.type} attack coming`, 'intel', 10); }
        }
        for (const g of ai.guards) if (g.dead) ai.guards.delete(g);
        // a wave is beaten when every unit of it is dead
        for (const g of ai.groups) {
            if (!g.done && g.units.every((u) => u.dead)) { g.done = true; ai.beaten++; w.note(`${g.type} wave destroyed!`, 3); w.sfx.ready(); w.sfx.say('Attack wave destroyed', 'wavedown', 4); }
        }

        // defend: player units near the base bring every idle unit at home onto them
        if ((ai.defendT -= dt) <= 0) {
            ai.defendT = 2;
            const home = this.structure('enemy', 'hq') || this.structures('enemy')[0];
            if (home) {
                const intruder = w.units.find((u) => u.team === 'player' && Math.hypot(u.pos.x - home.pos.x, u.pos.z - home.pos.z) < 34);
                if (intruder) {
                    for (const u of w.units) {
                        if (u.team !== 'enemy' || u.attack || u.amove || !u.def.range) continue;
                        if (Math.hypot(u.pos.x - home.pos.x, u.pos.z - home.pos.z) < 50) u.attackMove(intruder.pos.x, intruder.pos.z);
                    }
                }
            }
        }
        // attack waves, growing each time
        if ((ai.waveT -= dt) <= 0) {
            const army = w.units.filter((u) => u.team === 'enemy' && u.def.range && !ai.guards.has(u) && !u.amove);
            const size = ai.size + ai.wave;
            if (army.length < size) { ai.waveT = 12; return; }
            const targets = this.structures('player');
            const pool = targets.length ? targets : w.units.filter((u) => u.team === 'player');
            if (!pool.length) return;
            const t = pool.reduce((a, b) => (Math.hypot(a.pos.x - army[0].pos.x, a.pos.z - army[0].pos.z) < Math.hypot(b.pos.x - army[0].pos.x, b.pos.z - army[0].pos.z) ? a : b));
            for (const u of army) u.attackMove(t.pos.x + (Math.random() - 0.5) * 6, t.pos.z + (Math.random() - 0.5) * 6);
            ai.groups.push({units: army, type: plan.type, done: false});
            ai.wave++;
            ai.waveT = Math.max(70, ai.interval - ai.wave * 6);
            w.note(`Swarm ${plan.type} attack incoming!`);
            w.sfx.alert();
            w.sfx.say(army.some((u) => u.def.boss) ? 'Warning. Colossus approaching' : 'Warning. Swarm attack incoming', 'wave', 10);
            w.music.battle(0.5);
        }
    }

    /** for the panel: the next wave and when it comes */
    intel() {
        return {type: this.nextWave.type, in: Math.max(0, this.ai.waveT), known: this.ai.waveT <= INTEL_AHEAD && this.sensors(), sensors: this.sensors()};
    }

    // ---------------- objectives and the end ----------------
    /** how far an objective is: {done, have, need} */
    measure(o) {
        const w = this.world;
        switch (o.type) {
            case 'build': return {have: this.count('player', o.role), need: o.count || 1};
            case 'harvest': return {have: Math.floor(this.stats.earned), need: o.amount};
            case 'army': return {have: w.units.filter((u) => u.team === 'player' && u.def.range).length, need: o.count};
            case 'survive': return {have: this.ai.beaten, need: o.waves};
            case 'destroy': {
                const left = o.role ? this.count('enemy', o.role) : this.structures('enemy').length;
                const all = o.all || 1;
                return {have: left ? Math.min(all - 1, all - left) : all, need: all};
            }
        }
        return {have: 0, need: 1};
    }
    /** the objectives as shown: with sequential missions, only up to the first open one */
    shownObjectives() {
        const out = [];
        for (const o of this.objectives) {
            out.push(o);
            if (this.level.sequential && !o.done) break;
        }
        return out;
    }
    checkObjectives() {
        let changed = false;
        for (const o of this.shownObjectives()) {
            const m = this.measure(o);
            const note = m.need > 1 ? `${Math.min(m.have, m.need).toLocaleString('en-US')} / ${m.need.toLocaleString('en-US')}` : '';
            if (note !== o.note) { o.note = note; changed = true; }
            if (!o.done && m.have >= m.need) {
                o.done = true;
                changed = true;
                this.world.note(`Objective complete: ${o.text}`, 3);
                this.world.sfx.objective();
                this.world.sfx.say('Objective complete', 'objective', 2);
            }
        }
        if (changed) this.events.objectives(this.shownObjectives(), this.objectives);
        if (this.objectives.every((o) => o.done)) this.finish(true);
    }
    checkEnd() {
        if (this.over) return;
        const w = this.world;
        const army = w.units.filter((u) => u.team === 'player' && u.def.range);
        if (!this.structures('player').length && !army.length) this.finish(false);
    }
    finish(won) {
        if (this.over) return;
        this.over = true;
        const fast = this.time <= this.level.par;
        const stars = won ? 1 + (fast ? 1 : 0) + (fast && this.stats.buildingsLost === 0 ? 1 : 0) : 0;
        this.events.ended(won, {...this.stats, time: this.time, stars, par: this.level.par});
    }
}

function clock(t) { return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; }
export {clock};
