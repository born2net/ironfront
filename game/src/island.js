// island.js - the fictional river island (late 1880s central Vietnam): coast, rivers, walls, gates, buildings,
// forests, roads, stations, NPC spots and guard posts. Pure data + small functions, shared by sim and view.
// x grows to the east, z to the south: north (-z) is the top of the screen.

export const EXTENT = {x: 260, z: 210};          // world spans [-260, 260] x [-210, 210]

let seed = 1234567;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---------- water ----------
export function coastValue(x, z) {               // < 1 on land
    const a = Math.atan2(z, x);
    return (x / 230) ** 2 + (z / 185) ** 2 + 0.05 * Math.sin(3 * a + 0.5) + 0.035 * Math.sin(7 * a + 2);
}
export const riverX = (z) => 25 + 12 * Math.sin(z / 35);
export const RIVER_HALF = 7;
export const PONDS = [
    {x: -172, z: -60, r: 9},          // the mill pond
    {x: 180, z: 131, r: 13},          // the escape cove's bay
];
export const BRIDGES = [              // walkable rectangles over water
    {id: 'central', x1: riverX(10) - 10, x2: riverX(10) + 10, z1: 7, z2: 13, name: 'Central Bridge'},
    {id: 'north', x1: riverX(-95) - 10, x2: riverX(-95) + 10, z1: -96.5, z2: -93.5, name: 'North Footbridge'},
    {id: 'dock', x1: 200, x2: 232, z1: 10, z2: 14, name: 'Market Dock'},
    {id: 'landing', x1: 166, x2: 176, z1: 120, z2: 123, name: 'Cove Landing'},
];
export function isWater(x, z) {
    for (const b of BRIDGES) if (x >= b.x1 && x <= b.x2 && z >= b.z1 && z <= b.z2) return false;
    if (coastValue(x, z) >= 1) return true;
    if (Math.abs(x - riverX(z)) < RIVER_HALF) return true;
    for (const p of PONDS) if ((x - p.x) ** 2 + (z - p.z) ** 2 < p.r * p.r) return true;
    return false;
}

// ---------- places ----------
export const HOME = {x1: -90, x2: -40, z1: 30, z2: 74, square: {x: -65, z: 51}};
export const PALACE = {x1: 80, x2: 145, z1: -132, z2: -72, throne: {x: 112, z: -103}};
export const PLACES = {
    home: {name: 'Home Village', x: -65, z: 52},
    mill: {name: 'Mill Town', x: -150, z: -48},
    market: {name: 'River Market', x: 110, z: 15},
    palace: {name: 'Imperial Palace', x: 112, z: -100},
    cove: {name: 'Hidden Cove', x: 164, z: 114, secret: true},
};
export const inTown = (x, z) => x > HOME.x1 && x < HOME.x2 && z > HOME.z1 && z < HOME.z2;
export const inPalace = (x, z) => x > PALACE.x1 && x < PALACE.x2 && z > PALACE.z1 && z < PALACE.z2;

// walls: axis-aligned segments (thickness 1). gates: gaps that can be locked (solid when locked).
export const WALLS = [];
export const GATES = [];
const wallH = (z, x1, x2, h = 2.6) => WALLS.push({x1, z1: z, x2, z2: z, h});
const wallV = (x, z1, z2, h = 2.6) => WALLS.push({x1: x, z1, x2: x, z2, h});
// Home Village: main gate north (toward Mill Town), east gate (toward the market and the bridge)
wallH(30, -90, -68); wallH(30, -62, -40);
GATES.push({id: 'mainGate', name: 'Main Gate', x1: -68, z1: 30, x2: -62, z2: 30, village: true});
wallV(-40, 30, 56); wallV(-40, 61, 74);
GATES.push({id: 'eastGate', name: 'East Gate', x1: -40, z1: 56, x2: -40, z2: 61, village: true});
wallH(74, -90, -40); wallV(-90, 30, 74);
// the granary yard (inside the village): entrance on its north side
wallH(60, -60, -53, 1.8); wallH(60, -49, -44, 1.8); wallV(-60, 60, 73.5, 1.8); wallV(-44, 60, 73.5, 1.8);
// Imperial Palace: main gate south, side gate west (second approach)
wallH(-72, 80, 108, 3.4); wallH(-72, 116, 145, 3.4);
GATES.push({id: 'palaceGate', name: 'Palace Gate', x1: 108, z1: -72, x2: 116, z2: -72});
wallV(80, -132, -103, 3.4); wallV(80, -97, -72, 3.4);
GATES.push({id: 'westGate', name: 'West Gate', x1: 80, z1: -103, x2: 80, z2: -97});
wallH(-132, 80, 145, 3.4); wallV(145, -132, -72, 3.4);

// buildings: solid boxes (x, z centre, w along x, d along z, h wall height), roof style
export const BUILDINGS = [
    // Home Village
    {id: 'forge', x: -83, z: 37.5, w: 9, d: 5, h: 3, roof: 'tile', kind: 'forge', name: 'Forge'},
    {id: 'granary', x: -52, z: 69.5, w: 12, d: 6, h: 3.4, roof: 'tile', kind: 'granary', name: 'Granary'},
    {id: 'shrine', x: -66, z: 67, w: 5, d: 4, h: 2.6, roof: 'tile', kind: 'shrine', name: 'Village Shrine'},
    {id: 'h1', x: -84, z: 52, w: 7, d: 5, h: 2.6, roof: 'thatch', kind: 'house'},
    {id: 'h2', x: -84, z: 64, w: 7, d: 5, h: 2.6, roof: 'thatch', kind: 'house'},
    {id: 'h3', x: -75, z: 70.5, w: 7, d: 4, h: 2.6, roof: 'thatch', kind: 'house'},
    {id: 'h4', x: -46, z: 38, w: 7, d: 5, h: 2.6, roof: 'thatch', kind: 'house'},
    {id: 'h5', x: -46, z: 49, w: 7, d: 5, h: 2.6, roof: 'thatch', kind: 'house'},
    // Mill Town
    {id: 'mill', x: -158, z: -58, w: 10, d: 8, h: 4.5, roof: 'tile', kind: 'mill', name: 'Rice Mill'},
    {id: 'm1', x: -136, z: -62, w: 7, d: 5, h: 2.6, roof: 'thatch', kind: 'house'},
    {id: 'm2', x: -132, z: -42, w: 6, d: 5, h: 2.6, roof: 'thatch', kind: 'house'},
    {id: 'm3', x: -146, z: -30, w: 6, d: 5, h: 2.6, roof: 'thatch', kind: 'house'},
    // River Market
    {id: 'k1', x: 96, z: 28, w: 8, d: 5, h: 2.8, roof: 'tile', kind: 'house'},
    {id: 'k2', x: 124, z: 28, w: 8, d: 5, h: 2.8, roof: 'tile', kind: 'house'},
    {id: 'k3', x: 140, z: 4, w: 7, d: 6, h: 2.8, roof: 'tile', kind: 'house'},
    // Imperial Palace
    {id: 'throneHall', x: 112, z: -116, w: 26, d: 12, h: 5, roof: 'palace', kind: 'palace', name: 'Throne Hall'},
    {id: 'p1', x: 92, z: -86, w: 8, d: 6, h: 3.2, roof: 'palace', kind: 'house'},
    {id: 'p2', x: 134, z: -86, w: 8, d: 6, h: 3.2, roof: 'palace', kind: 'house'},
    // Escape cove
    {id: 'hut', x: 156, z: 108, w: 5, d: 4, h: 2.4, roof: 'thatch', kind: 'house'},
];
// open stalls and platforms: decoration only (walkable)
export const STALLS = [
    {x: -57, z: 52, rot: Math.PI / 2, name: 'Village Stall'},
    {x: 100, z: 10, rot: 0}, {x: 110, z: 8, rot: 0}, {x: 120, z: 10, rot: 0}, {x: 104, z: 20, rot: Math.PI}, {x: 116, z: 20, rot: Math.PI},
];
export const PLATFORM = {x: -148, z: -47, w: 8, d: 6};           // mill loading platform

// dense forest: walkable, but more than GUARD.foliage units of it hides a person from a guard
export const FORESTS = [
    {x: -95, z: 31, r: 8}, {x: -110, z: 25, r: 10}, {x: -126, z: 15, r: 10}, {x: -140, z: 1, r: 10},
    {x: -152, z: -13, r: 9}, {x: -160, z: -30, r: 7},
    {x: 40, z: -70, r: 12}, {x: 62, z: -92, r: 9}, {x: 72, z: -112, r: 8},
    {x: 120, z: 75, r: 12}, {x: 140, z: 92, r: 10}, {x: 98, z: 62, r: 9},
    {x: -20, z: 95, r: 14}, {x: -130, z: 80, r: 16}, {x: 160, z: -40, r: 14},
];

// roads (polylines, visual + route references). trails are not drawn on the public map.
export const ROADS = [
    {id: 'millRoad', name: 'Mill Road', w: 4, pts: [[-65, 28], [-82, 12], [-105, -10], [-128, -28], [-147, -44]]},
    {id: 'forestPath', name: 'Forest Path', w: 2.2, trail: true, pts: [[-66, 27], [-90, 31], [-110, 27], [-127, 15], [-141, 1], [-153, -14], [-159, -30], [-151, -43]]},
    {id: 'eastRoad', name: 'East Road', w: 4, pts: [[-38, 58], [-20, 46], [2, 26], [15, 11], [riverX(10) + 10, 10], [60, 11], [95, 14], [150, 12], [204, 12]]},
    {id: 'linkRoad', name: 'Link Road', w: 3, pts: [[-65, 28], [-40, 26], [-12, 18], [15, 11]]},
    {id: 'palaceRoad', name: 'Palace Road', w: 4, pts: [[100, 12], [106, -20], [110, -45], [112, -71]]},
    {id: 'northPath', name: 'North Path', w: 2.4, pts: [[-105, -10], [-75, -45], [-30, -78], [riverX(-95) - 10, -95], [riverX(-95) + 10, -95], [55, -100], [79, -100]]},
    {id: 'coveTrail', name: 'Cove Trail', w: 1.8, trail: true, secret: true, pts: [[60, 11], [85, 45], [110, 70], [140, 98], [163, 115]]},
];

// interactive stations (fixed) and NPC spots
export const STATIONS = {
    granary: {x: -52, z: 65.2, r: 1.4, name: 'Granary receiving floor'},
    rack: {x: -87, z: 42, r: 0.8, name: 'Workpiece rack'},
    forgeFire: {x: -83, z: 42, r: 1.0, name: 'Forge fire'},
    anvil: {x: -79, z: 42.5, r: 0.8, name: 'Anvil'},
    crate: {x: -62, z: 57, r: 0.9, name: 'Supply crate'},
    lanternCart: {x: -70, z: 47, r: 1.0, name: 'Parade lantern cart'},
    shrine: {x: -66, z: 63.8, r: 1.2, name: 'Village Shrine'},
    boat: {x: 172, z: 125, r: 1.6, name: 'Rowboat'},
};
export const NPCS = {
    npc_smith:      {x: -75, z: 41, name: 'Master Smith Tuấn', role: 'smith', color: 0x7a4a2a},
    npc_dispatcher: {x: -66, z: 39, name: 'Dispatcher Lan', role: 'dispatcher', color: 0x3a6a8a},
    npc_stall:      {x: -58.5, z: 52, name: 'Stall keeper Bích', role: 'stall', color: 0xa0603a},
    npc_elder:      {x: -50, z: 44, name: 'Village Elder', role: 'recipient', color: 0x8a8a8a},
    npc_miller:     {x: -152, z: -52, name: 'Miller Hoa', role: 'recipient', color: 0xc0b080},
    npc_trader:     {x: 108, z: 17, name: 'Trader Minh', role: 'recipient', color: 0x4a8a5a},
};
export const VISITORS = {               // appear only when their event is on
    npc_merchant: {x: -72, z: 52, name: 'Traveling merchant', role: 'merchant', color: 0x6a3a8a},
    npc_parade:   {x: -70, z: 45, name: 'Parade master', role: 'parade', color: 0xd04040},
    npc_boatman:  {x: 166, z: 118, name: 'Boatman', role: 'boatman', color: 0x2a3036},
};
export const SPAWN = {
    villagers: (i) => ({x: HOME.square.x + Math.cos(i * 2.4) * (2.5 + i * 0.45), z: HOME.square.z + Math.sin(i * 2.4) * (2.5 + i * 0.45)}),
    emperor: PALACE.throne,
    mill: (i) => ({x: PLATFORM.x - 3 + (i % 4) * 2, z: PLATFORM.z - 1.5 + Math.floor(i / 4) * 1.6}),
    rally: {x: -65, z: 44},                // rebels gather in the village square, out of the gate guards' sight
    thiefIn: {x: -24, z: 54}, thiefOut: {x: -26, z: 62},           // thieves use the east gate
};

// guard posts: patrol waypoints (walkable), the post's view label
// where the boatman may tie up for a visit: walkable shore spots off the main roads (snapped to free ground)
export const BOAT_SPOTS = [
    {x: -158, z: -68, name: 'the mill pond'},
    {x: 26, z: 42, name: 'the river bank'},
    {x: 6, z: -80, name: 'the north river bend'},
    {x: 196, z: 18, name: 'the old dock'},
    {x: 162, z: 112, name: 'the cove'},
];
// the hidden cove where the buyer's boat leaves from (private cinematic)
export const COVE = {land: {x: 164, z: 117}, boat: {x: 172, z: 125}, sea: {x: 215, z: 175}};
export const POSTS = [
    {id: 'gate', name: 'Village Gate', pts: [[-73, 24], [-56, 23]]},
    {id: 'mill', name: 'Mill Road', pts: [[-92, 2], [-120, -21]]},
    {id: 'bridge', name: 'River Bridge', pts: [[44, 6], [48, 17]]},
    {id: 'palace', name: 'Palace Approach', pts: [[108, -48], [113, -66]]},
];
// palace defender stations (inside the compound), used by uprisings
export const DEFENCE = [[112, -96], [104, -92], [120, -92], [96, -100], [128, -100], [112, -86], [100, -80], [124, -80],
    [90, -110], [134, -110], [112, -78], [86, -94], [138, -94], [106, -100], [118, -100], [94, -122], [130, -122],
    [100, -88], [124, -88], [112, -90]];
export const TAX_POSTS = [[-65, 32.5], [-42.5, 58.5]];         // tax guards at the gates (inside)
export const TAX_ROUTE = [[-70, 45], [-58, 45], [-55, 56], [-70, 58]];

// ---------- scenery placement (seeded, identical everywhere) ----------
export const TREES = [];
for (const f of FORESTS) {
    const n = Math.round(f.r * f.r * 0.22);
    for (let i = 0; i < n; i++) {
        const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * f.r;
        TREES.push({x: f.x + Math.cos(a) * r, z: f.z + Math.sin(a) * r, s: 0.8 + rnd() * 0.6, type: rnd() < 0.35 ? 'bamboo' : rnd() < 0.5 ? 'palm' : 'tree'});
    }
}
for (let i = 0; i < 260; i++) {
    const x = (rnd() * 2 - 1) * 220, z = (rnd() * 2 - 1) * 180;
    TREES.push({x, z, s: 0.7 + rnd() * 0.6, type: rnd() < 0.5 ? 'palm' : rnd() < 0.5 ? 'tree' : 'bush', sparse: true});
}
export const PADDIES = [{x: -110, z: 60, w: 30, d: 22}, {x: -125, z: -75, w: 20, d: 18}, {x: -10, z: 60, w: 26, d: 20}, {x: 60, z: 45, w: 22, d: 18}];

export function nearRoad(x, z, extra = 0) {
    for (const r of ROADS) for (let i = 1; i < r.pts.length; i++) {
        const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i];
        const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
        if (Math.hypot(ax + dx * t - x, az + dz * t - z) < r.w / 2 + extra) return r;
    }
    return null;
}
export function inBox(x, z, b, pad = 0) {
    return Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad;
}
