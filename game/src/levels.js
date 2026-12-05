// The campaign: missions played in order on the moon Kessar. Winning a mission unlocks the next one.
// Each mission sets what the player starts with, what may be built (tech), the enemy's base and attack plan,
// and the objectives: complete them all to win. Positions are offsets from the player's base (START) and from
// the enemy's (ENEMY) in terrain.js.
//
// objective types:
//   build   {role, count}  have that many of a structure (reactor, refinery, barracks, factory, radar, turret, lab)
//   harvest {amount}       flux harvested in this mission
//   army    {count}        that many armed units at once
//   survive {waves}        attack waves destroyed (every unit of the wave dead)
//   destroy {role}         every enemy structure of that role destroyed; without role: every enemy structure
// sequential: objectives show one at a time (the first mission teaches the game step by step)
// par: seconds for the second star; the third star also needs no building lost

// the enemy's base pieces, offsets from ENEMY
const E_HQ = ['hq', 0, 0], E_FACTORY = ['factory', -14, 3], E_BARRACKS = ['barracks', 13, 4];
const E_REACTOR = ['reactor', -12, -9], E_REACTOR2 = ['reactor', 12, -9], E_REACTOR3 = ['reactor', -22, -6];
const E_TURRETS = [['turret', -7, 13], ['turret', 7, 13]];
const E_TURRETS_OUT = [['turret', -21, 12], ['turret', 16, 15]];
const E_TURRETS_REAR = [['turret', 20, -6], ['turret', 0, -11]];

// the player's base pieces, offsets from START (with the side new units leave by)
const P_HQ = ['hq', -9, 9], P_REACTOR = ['reactor', -21, 13], P_REFINERY = ['refinery', 17, 15, [0.6, 0.8]];
const P_BARRACKS = ['barracks', -13, -3, [1, 0]], P_FACTORY = ['factory', 6, 11, [0, -1]], P_RADAR = ['radar', -2, 20];

const WAVE = {
    scouts: {type: 'raiders', mix: ['soldier', 'soldier', 'buggy'], advice: 'troopers behind a turret hold them'},
    infantry: {type: 'droid swarm', mix: ['soldier', 'soldier', 'soldier', 'buggy'], advice: 'Scout Rovers cut droids down'},
    armour: {type: 'armour', mix: ['tankLight', 'tank', 'tank'], advice: 'Railgun Tanks and turrets'},
    mixed: {type: 'mixed', mix: ['soldier', 'buggy', 'tank', 'tankLight'], advice: 'tanks with rovers behind them'},
    heavy: {type: 'heavy armour', mix: ['tank', 'tankHeavy', 'tankHeavy', 'tankDestroyer'], advice: 'mass Railgun Tanks'},
    titans: {type: 'titans', mix: ['mech', 'tankHeavy', 'tank'], advice: 'Railgun Tanks and Titans of your own'},
    skitters: {type: 'skitter swarm', mix: ['skitter', 'skitter', 'soldier'], advice: 'kill them at range: rovers and turrets, keep tanks back'},
    brutes: {type: 'brutes', mix: ['brute', 'brute', 'skitter', 'soldier'], advice: 'shoot them from afar - they split into Skitters when they fall'},
    colossus: {type: 'COLOSSUS', mix: ['colossus', 'tank', 'skitter', 'brute'], advice: 'focus every Railgun Tank on the giant'},
};

export const LEVELS = [
    {
        id: 1, name: 'LANDFALL', par: 12 * 60,
        brief: `Our drop ship is down on <b>Kessar</b>, a mining moon rich in <b>flux crystals</b>. A rogue mining AI,
            <b>the Swarm</b>, holds an outpost to the <b>north east</b>.<br>Set up a base, start mining, and wipe the outpost out.`,
        tip: 'Structures are built at the Command Center, then placed on the map near your base.',
        credits: 2600,
        tech: ['reactor', 'refinery', 'barracks', 'turret', 'soldier', 'buggy', 'tankLight', 'harvester', 'factory'],
        player: {buildings: [P_HQ], units: [['soldier', 2, -1], ['soldier', 3.4, -1], ['soldier', 4.8, -1], ['soldier', 2, 0.4], ['soldier', 3.4, 0.4], ['soldier', 4.8, 0.4],
            ['tankLight', 6, -7], ['tankLight', 10, -9]]},
        enemy: {buildings: [E_HQ, E_BARRACKS, E_REACTOR, ...E_TURRETS],
            units: [['soldier', -2, 16], ['soldier', 0, 16], ['soldier', 2, 16], ['skitter', -1, 19], ['skitter', 1, 19], ['brute', 0, 22]]},
        ai: {credits: 600, income: 3, units: ['soldier', 'skitter'], guards: 5, waveStart: 330, interval: 150, size: 2,
            waves: [WAVE.scouts, WAVE.skitters]},
        sequential: true,
        objectives: [
            {type: 'build', role: 'reactor', text: 'Build a Reactor: it powers the base'},
            {type: 'build', role: 'refinery', text: 'Build a Refinery: a harvester comes with it'},
            {type: 'build', role: 'barracks', text: 'Build a Droid Foundry'},
            {type: 'harvest', amount: 1500, text: 'Harvest flux'},
            {type: 'army', count: 12, text: 'Raise an army'},
            {type: 'destroy', text: 'Destroy the Swarm outpost'},
        ],
    },
    {
        id: 2, name: 'HOLD THE LINE', par: 10 * 60,
        brief: `The Swarm has found us. Its main base lies across the river, and it is sending <b>attack waves</b>.<br>
            Build a <b>War Factory</b> and a <b>Sensor Array</b> (it warns of each wave), and <b>break four waves</b>.`,
        tip: 'Pulse Turrets need power. Watch the power bar: low power shuts them down.',
        credits: 3500,
        tech: ['reactor', 'refinery', 'barracks', 'turret', 'factory', 'radar', 'soldier', 'buggy', 'tankLight', 'tank', 'harvester'],
        player: {buildings: [P_HQ, P_REACTOR, P_REFINERY, P_BARRACKS], harvesters: 1,
            units: [['soldier', 2, -1], ['soldier', 3.4, -1], ['soldier', 4.8, -1], ['soldier', 2, 0.4], ['tankLight', 6, -7], ['tankLight', 10, -9]]},
        enemy: {buildings: [E_HQ, E_FACTORY, E_BARRACKS, E_REACTOR, E_REACTOR2, ...E_TURRETS, ...E_TURRETS_OUT],
            units: [['tank', -4, 18], ['tank', 4, 19], ['soldier', -2, 16], ['soldier', 0, 16], ['soldier', 2, 16]]},
        ai: {credits: 2500, income: 9, units: ['soldier', 'buggy', 'tankLight', 'tank', 'skitter', 'brute'], guards: 4, waveStart: 140, interval: 100, size: 3,
            waves: [WAVE.skitters, WAVE.mixed, WAVE.brutes, WAVE.armour]},
        objectives: [
            {type: 'build', role: 'factory', text: 'Build a War Factory'},
            {type: 'build', role: 'radar', text: 'Build a Sensor Array'},
            {type: 'survive', waves: 4, text: 'Break the attack waves'},
        ],
    },
    {
        id: 3, name: 'POWER CUT', par: 14 * 60,
        brief: `The Swarm base is ringed by turrets, and the turrets run on <b>three reactors</b>.<br>
            Build a <b>Research Lab</b> for Railgun Tanks, take the reactors out to <b>shut the turrets down</b>,
            then destroy the <b>War Factory</b>.`,
        tip: 'No power, no turrets: the same rule holds for the Swarm.',
        credits: 4000,
        tech: ['reactor', 'refinery', 'barracks', 'turret', 'factory', 'radar', 'lab', 'soldier', 'buggy', 'tankLight', 'tank', 'tankDestroyer', 'harvester'],
        player: {buildings: [P_HQ, P_REACTOR, P_REFINERY, P_BARRACKS, P_FACTORY, P_RADAR], harvesters: 1,
            units: [['soldier', 2, -1], ['soldier', 3.4, -1], ['soldier', 4.8, -1], ['soldier', 2, 0.4], ['tank', 2, -8], ['tank', 6.5, -6], ['tankLight', 10, -9]]},
        enemy: {buildings: [E_HQ, E_FACTORY, E_BARRACKS, E_REACTOR, E_REACTOR2, E_REACTOR3, ...E_TURRETS, ...E_TURRETS_OUT, ...E_TURRETS_REAR],
            units: [['tank', -4, 18], ['tank', 4, 19], ['brute', 0, 22], ['soldier', -2, 16], ['soldier', 0, 16], ['soldier', 2, 16]]},
        ai: {credits: 3000, income: 11, units: ['soldier', 'buggy', 'tankLight', 'tank', 'tankDestroyer', 'skitter', 'brute'], guards: 4, waveStart: 180, interval: 110, size: 3,
            waves: [WAVE.brutes, WAVE.armour, WAVE.skitters, WAVE.mixed, WAVE.brutes]},
        objectives: [
            {type: 'build', role: 'lab', text: 'Build a Research Lab'},
            {type: 'destroy', role: 'reactor', text: 'Destroy the Swarm reactors'},
            {type: 'destroy', role: 'factory', text: 'Destroy the Swarm War Factory'},
        ],
    },
    {
        id: 4, name: 'IRON TIDE', par: 18 * 60,
        brief: `The Swarm has rebuilt, bigger, with <b>Juggernauts</b>. So have we.<br>
            Hold the base, grow the economy, and <b>destroy every Swarm structure</b>.`,
        tip: 'More harvesters, more flux. A second Refinery shortens their trips.',
        credits: 5000,
        tech: ['reactor', 'refinery', 'barracks', 'turret', 'factory', 'radar', 'lab', 'soldier', 'buggy', 'tankLight', 'tank', 'tankDestroyer', 'tankHeavy', 'harvester'],
        player: {buildings: [P_HQ, P_REACTOR, P_REFINERY, P_BARRACKS, P_FACTORY], harvesters: 1,
            units: [['soldier', 2, -1], ['soldier', 3.4, -1], ['soldier', 4.8, -1], ['tank', 2, -8], ['tank', 6.5, -6], ['tankLight', 10, -9], ['tankHeavy', -3, -9]]},
        enemy: {buildings: [E_HQ, E_FACTORY, E_BARRACKS, E_REACTOR, E_REACTOR2, E_REACTOR3, ...E_TURRETS, ...E_TURRETS_OUT, ...E_TURRETS_REAR],
            units: [['tank', -4, 18], ['tank', 4, 19], ['tankHeavy', 0, 22], ['soldier', -2, 16], ['soldier', 0, 16], ['soldier', 2, 16], ['buggy', 6, 22]]},
        ai: {credits: 3500, income: 14, units: ['soldier', 'buggy', 'tankLight', 'tank', 'tankDestroyer', 'tankHeavy', 'skitter', 'brute', 'colossus'], guards: 5, waveStart: 170, interval: 105, size: 4,
            waves: [WAVE.skitters, WAVE.armour, WAVE.brutes, WAVE.heavy, WAVE.colossus, WAVE.heavy, WAVE.brutes]},
        objectives: [
            {type: 'build', role: 'refinery', count: 2, text: 'Build a second Refinery'},
            {type: 'destroy', text: 'Destroy every Swarm structure'},
        ],
    },
    {
        id: 5, name: 'TITANFALL', par: 22 * 60,
        brief: `The Swarm is walking <b>Titans</b> out of its factory, and a <b>Colossus</b> guards its gate. This is the last battle for Kessar.<br>
            Research our own <b>Titan Walkers</b>, break the waves and <b>raze the Swarm base</b>.`,
        tip: 'Titans beat everything one on one. Massed Railgun Tanks beat Titans.',
        credits: 6000,
        tech: ['reactor', 'refinery', 'barracks', 'turret', 'factory', 'radar', 'lab', 'soldier', 'buggy', 'tankLight', 'tank', 'tankDestroyer', 'tankHeavy', 'mech', 'harvester'],
        player: {buildings: [P_HQ, P_REACTOR, P_REFINERY, P_BARRACKS, P_FACTORY, P_RADAR], harvesters: 2,
            units: [['soldier', 2, -1], ['soldier', 3.4, -1], ['soldier', 4.8, -1], ['tank', 2, -8], ['tank', 6.5, -6], ['tankDestroyer', 10, -9], ['tankHeavy', -3, -9]]},
        enemy: {buildings: [E_HQ, E_FACTORY, E_BARRACKS, E_REACTOR, E_REACTOR2, E_REACTOR3, ...E_TURRETS, ...E_TURRETS_OUT, ...E_TURRETS_REAR],
            units: [['colossus', 0, 21], ['mech', -6, 20], ['tank', -4, 16], ['tank', 4, 17], ['brute', 6, 19], ['soldier', -2, 14], ['soldier', 0, 14], ['soldier', 2, 14], ['buggy', 8, 22]]},
        ai: {credits: 4500, income: 17, units: ['soldier', 'buggy', 'tankLight', 'tank', 'tankDestroyer', 'tankHeavy', 'mech', 'skitter', 'brute', 'colossus'], guards: 6, waveStart: 160, interval: 100, size: 4,
            waves: [WAVE.brutes, WAVE.heavy, WAVE.colossus, WAVE.skitters, WAVE.titans, WAVE.colossus]},
        objectives: [
            {type: 'build', role: 'lab', text: 'Build a Research Lab'},
            {type: 'survive', waves: 3, text: 'Break the attack waves'},
            {type: 'destroy', text: 'Raze the Swarm base'},
        ],
    },
];

// progress: which missions are open and the best stars of each, kept in the browser
const KEY = 'ironfront.progress';
export function loadProgress() {
    try { return {open: 1, stars: {}, ...JSON.parse(localStorage.getItem(KEY) || '{}')}; } catch { return {open: 1, stars: {}}; }
}
export function saveResult(id, stars) {
    const p = loadProgress();
    p.stars[id] = Math.max(p.stars[id] || 0, stars);
    if (stars > 0) p.open = Math.max(p.open, Math.min(LEVELS.length, id + 1));
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode: progress is not kept */ }
    return p;
}
