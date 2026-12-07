// rules.js - every tunable number of IRON FRONT in one place (playtest values, change freely).
// Shared by the authority (sim*.js) and the clients (main.js); no three.js here.

export const TICK = 0.05;                 // authority simulation step (s)

// ---------- movement ----------
export const SPEED = {
    walk: 4.0,          // villager on foot (units/s); home gate -> mill platform is ~113 units
    carryMul: 0.75,     // carrying one rice sack
    strapMul: 0.9,      // carrying with the carrying strap (market item)
    horseMul: 1.6,      // mounted
    horseShoeMul: 1.8,  // mounted, horse upgrade
    staminaMul: 1.55,   // stamina burst ability
    emperor: 3.6,
    guardPatrol: 2.2,
    guardChase: 3.7,    // a little slower than a free villager, faster than a carrier
    guardControlled: 4.0,
    npc: 2.4,
    thief: 3.2,
};
export const RADIUS = 0.45;               // body radius for collision
export const INTERACT = 3.5;              // click-to-use reach

// ---------- the seven days (seconds) ----------
export const DAYS = [
    {day: 1, len: 240, kind: 'work', name: 'Work Day'},
    {day: 2, len: 180, kind: 'emperor', name: 'Day of Decrees'},
    {day: 3, len: 270, kind: 'emperor', name: 'Day of Decrees'},
    {day: 4, len: 210, kind: 'market', name: 'Market Day'},
    {day: 5, len: 240, kind: 'emperor', name: 'Day of Decrees'},
    {day: 6, len: 180, kind: 'emperor', name: 'Day of Decrees'},
    {day: 7, len: 240, kind: 'final', name: 'The Rebellion'},
];
export const PHASE = {morning: 30, dusk: 30};   // decision window at the start, dusk at the end of every day

export const HAPPY = {start: 60};
export const FOOD = {share: 0.6, spare: 2, practiceSacks: 6};

// ---------- guards ----------
export const GUARD = {
    sight: 18, fov: 130, near: 4,       // sight distance, field of view (deg), always-notice radius
    alert: 1.6,                          // seconds of "!" before a guard attacks a law breaker
    range: 2.2, damage: 34, cooldown: 1.2,
    leash: 50, search: 4,                // max chase distance from post, seconds searching the last seen spot
    hp: 120,
    foliage: 3,                          // units of dense forest that hide a person from a guard
};
export const VILLAGER = {hp: 100, regen: 0};

// ---------- thieves (unsecured gates) ----------
export const THIEF = {count: 2, hp: 60, grip: 3, take: 3};    // grabs needed to stop one, seconds to lift the crate

// ---------- economy (coins) ----------
export const ECON = {
    currency: 'coins',
    smithPay: 12,                 // per finished tool (heat 3 s + 3 anvil strikes + hand-in)
    heatTime: 3,
    strikes: 3,
    courier: {
        local:  {pay: 8,  to: 'npc_elder',  label: 'Village Elder (east houses)'},
        mill:   {pay: 26, to: 'npc_miller', label: 'Miller Hoa (Mill Town)'},
        market: {pay: 34, to: 'npc_trader', label: 'Trader Minh (River Market)'},
    },
    paradePay: 20,
    tax: {start: 10, step: 5, every: 40, exitMul: 2},
    // the boatman (Prompt 6): a few secret visits per round, ONE seat each, a fixed fare for the whole match.
    // Measured (bots at human click pace, ~1.5-2.5 s per action, forging nonstop): 84-144 coins after day 1,
    // 168-264 after day 2, 276-444 after day 3. Fare 250 = ~21 forge batches (12 coins each) or ~10 Mill parcels
    // (26 coins, ~60 s round trip): about two full working days, so a saver who also hauls rice and pays tax
    // affords it around day 4-5. See HANDOFF.md.
    boat: {price: 250, maxVisits: 3, stay: 90, days: [2, 3, 4, 5, 6], hear: 45},
};
export const SHOP = {
    meal:  {name: 'Bowl of phở', price: 5, heal: 40, stock: 6, text: 'Restores 40 health'},
    strap: {name: 'Carrying strap', price: 25, stock: 4, text: 'Carry rice faster (x0.9 instead of x0.75)'},
};

// ---------- equipment: rebellion store and merchant ----------
export const GEAR = {
    musket:    {slot: 'gun', name: 'Musket', price: 35, dmg: 40, range: 15, ammo: 1, reload: 2.6, cool: 0.4, text: 'One heavy shot, long range'},
    pepperbox: {slot: 'gun', name: 'Pepperbox pistol', price: 45, dmg: 16, range: 9, ammo: 5, reload: 3.5, cool: 0.35, merchantOnly: true, text: 'Five quick shots, short range (merchant only)'},
    vest:      {slot: 'armor', name: 'Lacquered vest', price: 40, block: 0.3, text: 'Takes 30% less damage'},
    stamina:   {slot: 'ability', name: 'Second wind', price: 20, time: 3, cool: 20, text: 'Run 55% faster for 3 s (Space), 20 s cooldown'},
    horse:     {slot: 'mount', name: 'Horse', price: 50, text: 'Ride 60% faster (H to mount / dismount)'},
    dog:       {slot: 'pet', name: 'Dog', price: 25, warn: 1, text: 'Barks when a guard spots you'},
    buffalo:   {slot: 'pet', name: 'Water buffalo', price: 30, text: 'Carries one extra rice sack'},
};
export const UPGRADES = {
    rifling:   {for: 'gun', name: 'Rifled barrel', price: 20, text: '+25% damage, +3 range'},
    plates:    {for: 'armor', name: 'Bronze plates', price: 20, text: 'Vest blocks 45% instead of 30%'},
    shoes:     {for: 'mount', name: 'Iron horseshoes', price: 15, text: 'Horse 80% faster instead of 60%'},
    training:  {for: 'pet', name: 'Pet training', price: 15, text: 'Dog: warns from further away · Buffalo: no slowdown with its load'},
};
export const MERCHANT = {items: {vest: 30, pepperbox: 45, dog: 20}};    // merchant prices (vest discounted)

// ---------- rebellion ----------
export const REBEL = {
    // chance of an early uprising offer at the end of days 1-6, from village happiness (0-100)
    offerChance: (h) => Math.min(0.85, 0.04 + 0.6 * Math.pow((100 - h) / 100, 2)),
    offerTime: 20, prepTime: 40, voteTime: 20, battleTime: 150, successionTime: 10,
    finalOfferTime: 30,
    minEarly: 2, minFinal: 1,
    // palace defences from the ORIGINAL number of villagers and the day (frozen when the attempt starts)
    defenders: (orig, day) => Math.max(1, Math.round(1 + orig * (0.25 + 0.04 * day))),
    readiness: (day) => Math.min(1, 0.55 + day * 0.065),     // day 3 ~0.75, day 7 1.0
    emperorHp: (orig, day) => Math.round((160 + orig * 12) * REBEL.readiness(day)),
    defenderHp: (day) => Math.round(GUARD.hp * REBEL.readiness(day)),
    commanderBonus: 50,
};

// ---------- the decree deck ----------
// lot: major | mini. tone: good | bad | neutral | law. timing: when it acts (morning = at once, dusk = at dusk,
// law = from now on). happy: happiness change applied once when chosen. obligation: neutral duty that has a
// consequence when it was offered and passed over. weight: draw weight. eligible(match) -> bool.
export const CARDS = {
    food_cutoff: {lot: 'major', tone: 'bad', happy: -15, timing: 'morning', weight: 3, name: 'Cut Off the Food Supply',
        text: 'Rice stops reaching the village. Bring sacks from the mill to the granary before dusk. If the village misses the target, only those who delivered a sack themselves (or hold a relief ration) survive.'},
    open_granary: {lot: 'major', tone: 'good', happy: 10, timing: 'morning', weight: 2, name: 'Open the Granary',
        text: 'Each villager may collect one relief ration at the granary today. A ration keeps its owner alive through the next food crisis.'},
    village_parade: {lot: 'major', tone: 'good', happy: 8, timing: 'morning', weight: 1.5, name: 'Village Parade',
        text: 'Visiting folk in the square offer well-paid errands until sundown. Regular jobs stay as they are.'},
    traveling_merchant: {lot: 'major', tone: 'good', happy: 5, timing: 'morning', weight: 1.5, name: 'Traveling Merchant',
        text: 'A merchant sets up in the square until dusk: a discounted vest, a dog, and a pistol sold nowhere else.'},
    lock_gates: {lot: 'mini', tone: 'neutral', happy: 0, timing: 'dusk', obligation: true, weight: 1, name: 'Lock the Gates at Dusk',
        text: 'The village gates close briefly at dusk. If offered and passed over, the gates stay unsecured tonight and thieves may come.'},
    close_shops: {lot: 'mini', tone: 'neutral', happy: 0, timing: 'dusk', obligation: true, weight: 1, name: 'Close the Shops Early',
        text: 'The stall closes before dusk and its stock is protected. If offered and passed over, part of tomorrow\'s stock goes missing.'},
    travel_ban: {lot: 'mini', tone: 'law', happy: 0, timing: 'law', weight: 0.6, rare: true, name: 'Leaving Town Is Forbidden',
        text: 'A lasting law: guards attack villagers they catch outside the village walls.',
        eligible: (m) => !m.laws.travelBan},
    extend_market: {lot: 'mini', tone: 'good', happy: 4, timing: 'dusk', weight: 1, always: true, name: 'Extend Market Hours',
        text: 'The village stall stays open through dusk tonight.'},
    tax_collection: {lot: 'mini', tone: 'bad', happy: -8, timing: 'morning', weight: 1, name: 'Tax Collection',
        text: 'A collector roams the village until dusk. Pay now, or dodge him - but the rate rises, and guards fine anyone leaving unpaid.'},
};

export const PALETTE = [0x3f7fbf, 0x2e9e6a, 0xc8792c, 0x8a5bb8, 0xc04a6a, 0x3aa6a6, 0x9a9a2a, 0x6a6ae0,
    0xd0604a, 0x4ab04a, 0xb0805a, 0x5a8ad0];

export const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
