// The rules of the mission: money, building units, the computer opponent and how the mission ends.
// Each side builds infantry at its barracks and vehicles at its factory, one at a time per building.
// The player earns money with harvesters; the computer gets a steady income instead.

// unlock: mission time (seconds) before it can be built, for both sides. Each unit beats something and loses to
// something else (units.js VS), so the right unit at the right time - before the wave the intel warns of - wins.
export const BUILD = [
    {key: 'soldier', label: 'Rifleman', cost: 100, time: 4, from: 'barracks', unlock: 0, tip: 'Cheap, takes ground. Weak against armour.'},
    {key: 'buggy', label: 'Recon Buggy', cost: 400, time: 6, from: 'factory', unlock: 60, tip: 'Fast scout, machine gun: shreds infantry. Weak against tanks.'},
    {key: 'tankLight', label: 'Light Tank', cost: 600, time: 8, from: 'factory', unlock: 0, tip: 'Quick all-rounder.'},
    {key: 'tank', label: 'Battle Tank', cost: 900, time: 11, from: 'factory', unlock: 0, tip: 'The main battle tank.'},
    {key: 'tankDestroyer', label: 'Tank Destroyer', cost: 1000, time: 11, from: 'factory', unlock: 150, tip: 'Long armour-piercing gun: kills tanks. Weak against infantry.'},
    {key: 'tankHeavy', label: 'Heavy Tank', cost: 1300, time: 15, from: 'factory', unlock: 240, tip: 'Thick armour, big gun, slow.'},
    {key: 'mech', label: 'Titan Walker', cost: 1800, time: 18, from: 'factory', unlock: 360, tip: 'A walking war machine: strong against everything.'},
    {key: 'harvester', label: 'Harvester', cost: 1200, time: 12, from: 'factory', unlock: 0, tip: 'Mines gold. More harvesters, more money.'},
];
// the enemy's attack waves, in order (then the last ones repeat); the intel warns of each one in advance
const WAVES = [
    {type: 'infantry', mix: ['soldier', 'soldier', 'soldier', 'buggy'], advice: 'Recon Buggies cut infantry down'},
    {type: 'armour', mix: ['tankLight', 'tank', 'tank'], advice: 'Tank Destroyers unlock at 2:30 - get them ready'},
    {type: 'mixed', mix: ['soldier', 'buggy', 'tank', 'tankLight'], advice: 'mix tanks with buggies'},
    {type: 'heavy armour', mix: ['tank', 'tankHeavy', 'tankHeavy', 'tankDestroyer'], advice: 'mass Tank Destroyers'},
    {type: 'infantry', mix: ['soldier', 'soldier', 'buggy', 'buggy', 'soldier'], advice: 'buggies and Titans'},
    {type: 'titans', mix: ['mech', 'tankHeavy', 'tank'], advice: 'Tank Destroyers and Titans of your own'},
];
const INTEL_AHEAD = 45;
const byKey = Object.fromEntries(BUILD.map((b) => [b.key, b]));

export class Game {
    /**
     * @param world  the shared world (units, props, note, ...)
     * @param spawn  (team, key, building) => Unit: makes a finished unit at a building
     * @param events {credits(n), ended(won, stats)}
     */
    constructor(world, spawn, events) {
        this.world = world;
        this.spawn = spawn;
        this.events = events;
        this.credits = {player: 3000, enemy: 2500};
        this.queues = {player: {factory: [], barracks: []}, enemy: {factory: [], barracks: []}};
        this.progress = {player: {factory: 0, barracks: 0}, enemy: {factory: 0, barracks: 0}};
        this.time = 0;
        this.over = false;
        this.ai = {waveT: 150, wave: 0, defendT: 0, guards: new Set(), warned: -1};
        this.stats = {built: 0, lost: 0, killed: 0, earned: 0};
        world.onDeath = (o) => {
            if (o.team === 'player' && !o.building) this.stats.lost++;
            if (o.team === 'enemy') this.stats.killed++;
        };
    }

    structure(team, role) {
        return this.world.props.find((p) => p.team === team && p.role === role && !p.dead) || null;
    }
    structures(team) { return this.world.props.filter((p) => p.team === team && p.building && !p.dead); }

    earn(team, n, at) {
        this.credits[team] += n;
        if (team === 'player') {
            this.stats.earned += n;
            this.events.credits(this.credits.player, n, at);
        }
    }

    /** start building (paid at once); returns '' or why not */
    unlocked(key) { return this.time >= byKey[key].unlock; }
    /** the plan of the next wave: the list in order, then its last two in turn */
    get nextWave() {
        const n = this.ai.wave;
        return WAVES[n < WAVES.length ? n : WAVES.length - 2 + ((n - WAVES.length) % 2)];
    }

    order(team, key) {
        const b = byKey[key];
        if (!b) return 'unknown';
        if (!this.unlocked(key)) return `${b.label} unlocks at ${clock(b.unlock)}`;
        if (!this.structure(team, b.from)) return b.from === 'factory' ? 'Need a factory' : 'Need barracks';
        if (this.credits[team] < b.cost) return 'Insufficient funds';
        if (this.queues[team][b.from].length >= 5) return 'Queue full';
        this.credits[team] -= b.cost;
        this.queues[team][b.from].push(key);
        if (team === 'player') this.events.credits(this.credits.player, 0);
        return '';
    }
    /** take the last one of a kind off the queue, money back */
    cancel(team, key) {
        const b = byKey[key], q = this.queues[team][b.from];
        const i = q.lastIndexOf(key);
        if (i < 0) return false;
        q.splice(i, 1);
        if (i === 0) this.progress[team][b.from] = 0;
        this.credits[team] += b.cost;
        if (team === 'player') this.events.credits(this.credits.player, 0);
        return true;
    }
    /** for the build buttons: how many of key are queued and how far the one in work is */
    status(team, key) {
        const b = byKey[key], q = this.queues[team][b.from];
        const count = q.filter((k) => k === key).length;
        const working = q[0] === key ? this.progress[team][b.from] / b.time : 0;
        return {count, working, available: !!this.structure(team, b.from), affordable: this.credits[team] >= b.cost,
            locked: !this.unlocked(key), unlockIn: Math.max(0, b.unlock - this.time)};
    }

    update(dt) {
        if (this.over) return;
        this.time += dt;
        for (const team of ['player', 'enemy']) {
            for (const from of ['factory', 'barracks']) {
                const q = this.queues[team][from];
                if (!q.length) continue;
                const building = this.structure(team, from);
                if (!building) { q.length = 0; this.progress[team][from] = 0; continue; }   // lost with the building
                this.progress[team][from] += dt;
                if (this.progress[team][from] >= byKey[q[0]].time) {
                    const key = q.shift();
                    this.progress[team][from] = 0;
                    const u = this.spawn(team, key, building);
                    if (team === 'player') { this.stats.built++; this.world.note(`${byKey[key].label} ready`); this.world.sfx.select(); }
                    else this.newEnemy(u);
                }
            }
        }
        this.updateAI(dt);
        if ((this.checkT = (this.checkT ?? 1) - dt) <= 0) { this.checkT = 1; this.checkEnd(); }
    }

    // ---------------- the computer ----------------
    newEnemy(u) {
        // the first few stay home as guards
        if (this.ai.guards.size < 4) this.ai.guards.add(u);
    }
    updateAI(dt) {
        const w = this.world, ai = this.ai;
        this.credits.enemy += 11 * dt;
        // build for the coming wave (what is not unlocked yet becomes a battle tank or a rifleman)
        const plan = this.nextWave;
        const pick = (from) => {
            const keys = plan.mix.filter((k) => byKey[k].from === from);
            if (!keys.length) return from === 'barracks' ? (Math.random() < 0.3 ? 'soldier' : null) : 'tankLight';
            const k = keys[Math.floor(Math.random() * keys.length)];
            return this.unlocked(k) ? k : from === 'factory' ? 'tank' : 'soldier';
        };
        if (!this.queues.enemy.factory.length) { const k = pick('factory'); if (k) this.order('enemy', k); }
        if (this.queues.enemy.barracks.length < 2 && this.credits.enemy > 500) { const k = pick('barracks'); if (k) this.order('enemy', k); }
        // the intel: what the next wave is, ahead of time
        if (ai.waveT <= INTEL_AHEAD && ai.warned !== ai.wave) {
            ai.warned = ai.wave;
            w.note(`INTEL: ${plan.type} attack coming - ${plan.advice}`, 7);
            w.sfx.select();
        }
        for (const g of ai.guards) if (g.dead) ai.guards.delete(g);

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
            const size = 3 + ai.wave;
            if (army.length < size) { ai.waveT = 12; return; }
            const targets = this.structures('player');
            const pool = targets.length ? targets : w.units.filter((u) => u.team === 'player');
            if (!pool.length) return;
            const t = pool.reduce((a, b) => (Math.hypot(a.pos.x - army[0].pos.x, a.pos.z - army[0].pos.z) < Math.hypot(b.pos.x - army[0].pos.x, b.pos.z - army[0].pos.z) ? a : b));
            for (const u of army) u.attackMove(t.pos.x + (Math.random() - 0.5) * 6, t.pos.z + (Math.random() - 0.5) * 6);
            ai.wave++;
            ai.waveT = Math.max(75, 115 - ai.wave * 7);
            w.note(`Enemy ${plan.type} attack incoming!`);
            w.sfx.attack();
        }
    }

    /** for the panel: the next wave and when it comes */
    intel() { return {type: this.nextWave.type, in: Math.max(0, this.ai.waveT), known: this.ai.waveT <= INTEL_AHEAD}; }

    checkEnd() {
        const w = this.world;
        if (!this.structures('enemy').length) { this.finish(true); return; }
        const army = w.units.filter((u) => u.team === 'player' && u.def.range);
        if (!this.structures('player').length && !army.length) this.finish(false);
    }
    finish(won) {
        if (this.over) return;
        this.over = true;
        this.events.ended(won, {...this.stats, time: this.time});
    }
}

function clock(t) { return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; }
export {clock};
