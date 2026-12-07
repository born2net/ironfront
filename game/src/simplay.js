// simplay.js - what players do: movement, rice sacks and the granary, the food crisis, jobs and wallets, the
// village stall, the merchant, the rebellion store, gear and combat, the boatman, and uprisings.
// Every function takes the Room (R); the authority is the only one that runs this.
import {SPEED, PHASE, FOOD, INTERACT, VILLAGER, ECON, SHOP, GEAR, UPGRADES, MERCHANT, REBEL} from './rules.js';
import {SPAWN, STATIONS, NPCS, HOME, inTown, inPalace} from './island.js';
import {dist} from './physics.js';
import * as npc from './simnpc.js';

// ---------- actors ----------
export function newActor(p, kind, sp) {
    const emp = kind === 'emperor';
    return {
        id: p.id, name: p.name, color: p.color, kind, x: sp.x, z: sp.z, dir: emp ? Math.PI : 0, mx: 0, mz: 0, inputT: 0,
        hp: emp ? 200 : VILLAGER.hp, maxHp: emp ? 200 : VILLAGER.hp, status: 'alive', offline: false,
        carry: null, petSack: null, ration: false, delivered: 0, wallet: 0, earned: 0, ledger: [],
        inv: {gun: null, armor: null, ability: null, mount: null, pet: null}, upg: {}, strap: false,
        ammo: 0, reloadT: 0, coolT: 0, abilityT: 0, abilityCool: 0, mounted: false, px: sp.x + 1, pz: sp.z + 1,
        job: null, errand: null, busy: null, violation: false, inTown: !emp && inTown(sp.x, sp.z),
        rebel: false, commander: false, bonus: false, watch: null, control: false, focus: null,
    };
}
export function speedOf(a) {
    if (a.status !== 'alive') return 0;
    if (a.kind === 'emperor') return SPEED.emperor;
    let v = SPEED.walk;
    const loaded = a.carry || (a.petSack && !(a.upg && a.upg.training));
    if (loaded) v *= a.strap ? SPEED.strapMul : SPEED.carryMul;
    if (a.mounted) v *= a.upg && a.upg.shoes ? SPEED.horseShoeMul : SPEED.horseMul;
    if (a.abilityT > 0) v *= SPEED.staminaMul;
    return v;
}
export function input(R, pid, m) {
    const M = R.s.match, a = M.actors[pid];
    if (!a || a.status !== 'alive') return;
    let mx = +m.mx || 0, mz = +m.mz || 0;
    const L = Math.hypot(mx, mz);
    if (L > 1) { mx /= L; mz /= L; }
    if (a.kind === 'emperor' && a.control && a.watch && M.guards[a.watch]) {
        const g = M.guards[a.watch];
        g.mx = mx; g.mz = mz; g.inputT = M.t;
        a.mx = a.mz = 0;
        return;
    }
    a.mx = mx; a.mz = mz; a.inputT = M.t;
}
export function moveActors(R, dt) {
    const M = R.s.match, F = R.field;
    for (const a of Object.values(M.actors)) {
        if (a.status !== 'alive') continue;
        if (a.offline || M.t - a.inputT > 1.5) a.mx = a.mz = 0;        // stale input (tab hidden, lost link): stop
        a.coolT = Math.max(0, a.coolT - dt);
        a.abilityCool = Math.max(0, a.abilityCool - dt);
        a.abilityT = Math.max(0, a.abilityT - dt);
        if (a.reloadT > 0 && (a.reloadT -= dt) <= 0) { a.reloadT = 0; const g = GEAR[a.inv.gun]; if (g) { a.ammo = g.ammo; R.dirty(); } }
        if (a.mx || a.mz) {
            const v = speedOf(a) * dt, ox = a.x, oz = a.z;
            F.move(a, a.mx * v, a.mz * v);
            a.dir = Math.atan2(a.mx, a.mz);
            if (a.kind === 'emperor' && !inPalace(a.x, a.z)) { a.x = ox; a.z = oz; }
        }
        // pets follow a step behind
        if (a.inv.pet) {
            const dx = a.x - a.px, dz = a.z - a.pz, d = Math.hypot(dx, dz);
            if (d > 2.2) { const k = Math.min(1, (d - 2.2) / d + dt * 2); a.px += dx * k; a.pz += dz * k; }
        }
        if (a.kind !== 'villager') continue;
        const was = a.inTown;
        a.inTown = inTown(a.x, a.z);
        if (was !== a.inTown) {
            if (!a.inTown) {
                if (M.laws.travelBan && !(M.up && a.rebel)) { a.violation = true; R.toast(a.id, 'You left the village. Under the travel ban, guards will attack you on sight.', 'bad'); }
                npc.leftTown(R, a);
            } else if (a.violation) { a.violation = false; R.toast(a.id, 'Back inside the walls: you are within the law again.', 'good'); }
            R.dirty();
        }
        if (M.laws.travelBan && !a.inTown && !a.violation && !(M.up && a.rebel)) a.violation = true;
    }
}

// ---------- wallets: the one place money moves ----------
export function pay(R, a, n, why) {
    a.wallet += n; a.earned += n;
    a.ledger.push({t: Math.round(R.s.match.t), n, why}); if (a.ledger.length > 12) a.ledger.shift();
    R.send(a.id, {type: 'receipt', n, why, wallet: a.wallet});
    R.dirty();
}
// charge(): later systems (rebellion store, boatman) use this. Returns the amount actually charged.
export function charge(R, a, n, why, cap = false) {
    if (cap) n = Math.min(n, a.wallet);
    if (n > a.wallet) return -1;
    a.wallet -= n;
    a.ledger.push({t: Math.round(R.s.match.t), n: -n, why}); if (a.ledger.length > 12) a.ledger.shift();
    R.send(a.id, {type: 'receipt', n: -n, why, wallet: a.wallet});
    R.dirty();
    return n;
}

// ---------- rice ----------
export function spawnPracticeSacks(R) {
    for (let i = 0; i < FOOD.practiceSacks; i++) addSack(R, SPAWN.mill(i));
}
function addSack(R, p) {
    const M = R.s.match, id = 'sack' + M.nextId++;
    M.sacks[id] = {id, state: 'world', x: p.x, z: p.z, carrier: null, onPet: false, deliveredBy: null};
    return M.sacks[id];
}
function sackFree(R, sack, a) {
    const p = R.field.freeSpot(a.x, a.z, {x: a.x - Math.sin(a.dir) * 1.1, z: a.z - Math.cos(a.dir) * 1.1});
    Object.assign(sack, {state: 'world', x: p.x, z: p.z, carrier: null, onPet: false});
}
export function dropAll(R, a) {
    const M = R.s.match;
    if (a.carry && M.sacks[a.carry]) sackFree(R, M.sacks[a.carry], a);
    if (a.petSack && M.sacks[a.petSack]) sackFree(R, M.sacks[a.petSack], {x: a.px, z: a.pz, dir: a.dir});
    a.carry = a.petSack = null;
    a.busy = null;
    R.dirty();
}
export function startCrisis(R) {
    const M = R.s.match, living = R.villagers();
    const target = Math.ceil(FOOD.share * living.length);
    const ready = Object.values(M.sacks).filter((s) => s.state === 'world').length;
    for (let i = 0; i < Math.max(0, target + FOOD.spare - ready); i++) addSack(R, SPAWN.mill(i % 12));
    M.crisis = {id: 'c' + M.day, day: M.day, target, living: living.length, delivered: 0, ledger: {}, deadline: M.dayStart + M.len - PHASE.dusk, resolved: false};
    R.news(`FOOD CUT OFF: bring ${target} sack${target > 1 ? 's' : ''} from the mill to the granary before dusk. If the village falls short, only those who delivered a sack themselves (or hold a relief ration) survive.`, 'bad');
}
export function resolveCrisis(R) {
    const M = R.s.match, c = M.crisis;
    if (!c || c.resolved) return;
    c.resolved = true;
    const met = c.delivered >= c.target, doomed = [];
    c.results = {};
    for (const a of R.villagers()) {
        let r;
        if (met) r = {safe: true, why: `The village brought ${c.delivered} of ${c.target} sacks: everyone eats tonight.`};
        else if (c.ledger[a.id] > 0) r = {safe: true, why: `The village fell short (${c.delivered}/${c.target}), but you delivered ${c.ledger[a.id]} sack${c.ledger[a.id] > 1 ? 's' : ''} yourself: you survive.`};
        else if (a.ration) r = {safe: true, why: `The village fell short (${c.delivered}/${c.target}); your relief ration kept you alive.`};
        else { r = {safe: false, why: `The village fell short (${c.delivered}/${c.target}) and you delivered no rice: you starve.`}; doomed.push(a.id); }
        c.results[a.id] = r;
        R.toast(a.id, r.why, r.safe ? 'good' : 'bad');
    }
    for (const a of R.villagers()) a.ration = false;            // rations are used up by this crisis
    for (const id of doomed) R.eliminate(id, 'starved in the food crisis');
    R.news(met ? `The village met the rice target (${c.delivered}/${c.target}).` : `The village missed the rice target (${c.delivered}/${c.target}). ${doomed.length} villager${doomed.length === 1 ? '' : 's'} starved.`, met ? 'good' : 'bad');
    R.checkEnd();
}
function deliver(R, a) {
    const M = R.s.match, c = M.crisis;
    let n = 0;
    for (const key of ['carry', 'petSack']) {
        const sack = M.sacks[a[key]];
        if (!sack || sack.state !== 'carried' || sack.carrier !== a.id) continue;
        sack.state = 'delivered';
        sack.deliveredBy = a.id;
        sack.carrier = null;
        a[key] = null;
        a.delivered++;
        M.rice.total++;
        n++;
        if (c && !c.resolved && M.t < c.deadline) { c.delivered++; c.ledger[a.id] = (c.ledger[a.id] || 0) + 1; }
    }
    if (!n) return R.toast(a.id, 'You are not carrying any rice.', 'bad');
    const tail = c && !c.resolved ? ` · Crisis ${c.delivered}/${c.target}` : '';
    R.toast(a.id, `Rice delivered · Village total: ${M.rice.total}${tail}${c && !c.resolved ? ' · you are personally safe' : ''}`, 'good');
    R.news(`${a.name} delivered rice (village total ${M.rice.total}${tail}).`, 'good', 'all');
    R.dirty();
}

// ---------- reach ----------
function spot(R, target) {
    const M = R.s.match;
    if (target.startsWith('sack')) { const s = M.sacks[target]; return s && s.state === 'world' ? {x: s.x, z: s.z, r: 0.5, sack: s} : null; }
    if (target.startsWith('st:')) { const s = STATIONS[target.slice(3)]; return s && {x: s.x, z: s.z, r: s.r, st: target.slice(3)}; }
    if (target.startsWith('npc:')) {
        const k = target.slice(4), n = NPCS[k] || (M.npcs[k] && M.npcs[k]);
        return n && {x: n.x, z: n.z, r: 0.6, npc: k, role: n.role, dyn: M.npcs[k]};
    }
    return null;
}
function reach(R, a, p) {
    return dist(a, p) <= INTERACT + p.r && R.field.lineFree(a.x, a.z, p.x + (a.x - p.x) * 0.3 / Math.max(0.3, dist(a, p)), p.z + (a.z - p.z) * 0.3 / Math.max(0.3, dist(a, p)));
}
const near = (R, a, key) => { const p = spot(R, key); return p && reach(R, a, p); };

// ---------- actions ----------
export function act(R, pid, m) {
    const M = R.s.match, a = M.actors[pid];
    if (!a) return;
    const no = (t) => R.toast(pid, t, 'bad');
    if (m.a === 'spectate') { const t = M.actors[m.target]; a.focus = a.status !== 'alive' && t && t.kind === 'villager' && t.status === 'alive' ? t.id : null; return; }
    if (m.a === 'successor') return succession(R, pid, m.target);
    if (a.kind === 'emperor') return npc.emperorAct(R, a, m);
    if (a.status !== 'alive') return no(a.status === 'escaped' ? 'You have left the island.' : 'You are out of the game: you can only watch.');
    switch (m.a) {
        case 'use': return use(R, a, m.target);
        case 'drop':
            if (!a.carry && !a.petSack) return no('You are not carrying a sack.');
            dropAll(R, a);
            return R.toast(pid, 'You put the rice down.', 'info');
        case 'takeJob': return takeJob(R, a, m.job);
        case 'takeParcel': return takeParcel(R, a, m.route);
        case 'errand': return takeErrand(R, a);
        case 'buy': return buy(R, a, m.item, m.from);
        case 'upgrade': return upgrade(R, a, m.item);
        case 'payTax': return npc.payTax(R, a);
        case 'boat': return boat(R, a, m.visit);
        case 'fire': return fire(R, a, m.target);
        case 'reload': {
            const g = GEAR[a.inv.gun];
            if (!g) return no('You have no gun.');
            if (a.reloadT > 0) return no('Already reloading.');
            if (a.ammo >= g.ammo) return no('Fully loaded.');
            a.reloadT = g.reload; R.dirty(); return;
        }
        case 'ability':
            if (!a.inv.ability) return no('You have no ability.');
            if (a.abilityCool > 0) return no(`Second wind ready in ${Math.ceil(a.abilityCool)} s.`);
            a.abilityT = GEAR.stamina.time; a.abilityCool = GEAR.stamina.cool; R.dirty(); return;
        case 'mount':
            if (!a.inv.mount) return no('You have no horse.');
            a.mounted = !a.mounted; R.dirty();
            return R.toast(pid, a.mounted ? 'You mount your horse.' : 'You dismount.', 'info');
        case 'rebel': return joinUprising(R, a, !!m.on);
        case 'prepDone':
            if (M.up && M.up.stage === 'prep' && a.rebel) {
                M.up.done[a.id] = true;
                if (M.up.rebels.every((id) => M.up.done[id] || M.actors[id].status !== 'alive')) M.up.deadline = M.t;
                R.dirty();
            }
            return;
        case 'cvote': return commanderVote(R, a, m.target);
    }
}
function use(R, a, target) {
    const M = R.s.match, p = spot(R, target);
    const no = (t) => R.toast(a.id, t, 'bad');
    if (!p) return no(target.startsWith('sack') ? 'Someone else got to that sack first.' : 'Nothing to use there.');
    if (!reach(R, a, p)) return no(p.st === 'granary' ? 'Walk in through the granary entrance.' : 'Move closer.');
    if (p.sack) {
        if (a.carry) {
            if (a.inv.pet === 'buffalo' && !a.petSack) { p.sack.state = 'carried'; p.sack.carrier = a.id; p.sack.onPet = true; a.petSack = p.sack.id; R.dirty(); return R.toast(a.id, 'Your buffalo carries a second sack.', 'good'); }
            return no('You can carry one sack at a time.');
        }
        p.sack.state = 'carried'; p.sack.carrier = a.id; p.sack.onPet = false;
        a.carry = p.sack.id;
        R.dirty();
        return R.toast(a.id, 'You heave a sack of rice onto your shoulder. Take it to the granary (G drops it).', 'info');
    }
    if (p.st === 'granary') {
        if (a.carry || a.petSack) return deliver(R, a);
        if (M.today.granary) {
            if (a.ration) return no('You already hold a relief ration.');
            if (M.today.rations[a.id]) return no('You already collected today\'s ration.');
            M.today.rations[a.id] = true; a.ration = true; R.dirty();
            return R.toast(a.id, 'Relief ration collected: it keeps you alive through the next food crisis.', 'good');
        }
        return no('Bring rice here. (Relief rations only when the Emperor opens the granary.)');
    }
    if (p.st === 'crate') return no('The village\'s supply crate.');
    if (p.st === 'rack' || p.st === 'forgeFire' || p.st === 'anvil' || p.npc === 'npc_smith') return smith(R, a, p);
    if (p.st === 'lanternCart' || p.st === 'shrine') return parade(R, a, p);
    if (p.role === 'recipient') return deliverParcel(R, a, p.npc);
    if (p.role === 'thief') return npc.grabThief(R, a, p.npc);
    return no('Use the menu to talk to them.');
}

// ---------- jobs ----------
function takeJob(R, a, job) {
    if (job !== 'smith' && job !== 'courier') return;
    if (!near(R, a, job === 'smith' ? 'npc:npc_smith' : 'npc:npc_dispatcher')) return R.toast(a.id, 'Move closer.', 'bad');
    if (a.job && a.job.type === job) return R.toast(a.id, 'That is already your job.', 'info');
    a.job = {type: job, step: 0, strikes: 0, parcel: null, done: 0};
    R.dirty();
    R.toast(a.id, job === 'smith' ? `You are now a Blacksmith: take a workpiece from the rack, heat it, hammer it on the anvil, hand it to the smith (${ECON.smithPay} coins).` : 'You are now a Courier: take a parcel from the Dispatcher and deliver it.', 'good');
}
function smith(R, a, p) {
    const M = R.s.match, j = a.job;
    if (!j || j.type !== 'smith') return R.toast(a.id, 'Talk to Master Smith Tuấn to work at the forge.', 'bad');
    if (p.st === 'rack') {
        if (j.step > 0) return R.toast(a.id, 'You already have a workpiece.', 'bad');
        j.step = 1; R.dirty(); return R.toast(a.id, 'Workpiece taken. Heat it in the forge fire.', 'info');
    }
    if (p.st === 'forgeFire') {
        if (j.step !== 1) return R.toast(a.id, j.step === 0 ? 'Take a workpiece from the rack first.' : 'The workpiece is already hot.', 'bad');
        if (a.busy) return;
        a.busy = {kind: 'heat', until: M.t + ECON.heatTime, x: a.x, z: a.z, st: 'forgeFire'};
        R.dirty(); return R.toast(a.id, 'Heating... stay by the fire.', 'info');
    }
    if (p.st === 'anvil') {
        if (j.step !== 2) return R.toast(a.id, j.step < 2 ? 'Heat a workpiece first.' : 'The tool is finished: hand it to the smith.', 'bad');
        if (a.coolT > 0) return;
        a.coolT = 0.35;
        j.strikes++;
        R.send('*', {type: 'fx', k: 'anvil', x: STATIONS.anvil.x, z: STATIONS.anvil.z});
        if (j.strikes >= ECON.strikes) { j.step = 3; j.strikes = 0; R.toast(a.id, 'A finished hoe! Hand it to the smith.', 'good'); }
        R.dirty(); return;
    }
    if (p.npc === 'npc_smith') {
        if (j.step !== 3) return R.toast(a.id, ['Take a workpiece from the rack.', 'Heat the workpiece in the forge fire.', `Hammer it on the anvil (${ECON.strikes - j.strikes} more strikes).`][j.step], 'info');
        j.step = 0; j.done++;
        pay(R, a, ECON.smithPay, 'Tool for the smith');
    }
}
function takeParcel(R, a, route) {
    const r = ECON.courier[route];
    if (!r) return;
    if (!a.job || a.job.type !== 'courier') return R.toast(a.id, 'Become a courier first.', 'bad');
    if (!near(R, a, 'npc:npc_dispatcher')) return R.toast(a.id, 'Move closer to the Dispatcher.', 'bad');
    if (a.job.parcel) return R.toast(a.id, 'Deliver the parcel you carry first.', 'bad');
    a.job.parcel = {route, to: r.to, pay: r.pay};
    R.dirty();
    R.toast(a.id, `Parcel for ${r.label}: ${r.pay} coins on delivery.`, 'info');
}
function deliverParcel(R, a, who) {
    const j = a.job;
    if (a.errand && a.errand.to === who) return;
    if (!j || !j.parcel) return R.toast(a.id, 'They have nothing for you.', 'info');
    if (j.parcel.to !== who) return R.toast(a.id, `This parcel is for ${NPCS[j.parcel.to].name}.`, 'bad');
    const payout = j.parcel.pay;
    j.parcel = null; j.done++;
    pay(R, a, payout, `Parcel to ${NPCS[who].name}`);
}
function takeErrand(R, a) {
    const M = R.s.match;
    if (!M.today.parade || !M.npcs.npc_parade) return R.toast(a.id, 'The parade has gone.', 'bad');
    if (!near(R, a, 'npc:npc_parade')) return R.toast(a.id, 'Move closer.', 'bad');
    if (a.errand) return R.toast(a.id, 'Finish your errand first.', 'bad');
    a.errand = {kind: 'lantern', step: 0};
    R.dirty();
    R.toast(a.id, `Parade errand: take a lantern from the cart to the shrine (${ECON.paradePay} coins, until sundown).`, 'good');
}
function parade(R, a, p) {
    const e = a.errand;
    if (!e) return R.toast(a.id, R.s.match.today.parade ? 'Ask the Parade master for an errand.' : 'Nothing to do here today.', 'info');
    if (p.st === 'lanternCart') { if (e.step) return R.toast(a.id, 'You already carry a lantern.', 'bad'); e.step = 1; R.dirty(); return R.toast(a.id, 'Lantern taken: bring it to the shrine.', 'info'); }
    if (p.st === 'shrine') {
        if (!e.step) return R.toast(a.id, 'Take a lantern from the cart first.', 'bad');
        a.errand = null;
        pay(R, a, ECON.paradePay, 'Parade lantern');
    }
}

// ---------- the village stall, the merchant, the rebellion store ----------
export function newDayShop(R) {
    const M = R.s.match;
    M.stock.meal = SHOP.meal.stock;
    M.flags.shortage = M.flags.nextShortage;
    M.flags.nextShortage = [];
    M.stockWhy = {};
    for (const sh of M.flags.shortage) {
        M.stock[sh.item] = Math.max(0, M.stock[sh.item] - sh.n);
        M.stockWhy[sh.item] = `${sh.n} missing: ${sh.why}`;
        R.news(`Stall shortage: ${SHOP[sh.item].name} -${sh.n} (${sh.why}).`, 'warn');
    }
}
export function stallOpen(M) {
    if (M.phase === 'interlude' || M.phase === 'final' || M.phase === 'over') return false;
    const duskAt = M.len - PHASE.dusk;
    if (M.today.closeEarly && M.dayT >= duskAt - 30) return false;
    if (M.phase === 'dusk') return M.today.kind === 'market' || M.today.extend;
    return true;
}
function buy(R, a, item, from) {
    const M = R.s.match, no = (t) => R.toast(a.id, t, 'bad');
    if (from === 'stall') {
        const it = SHOP[item];
        if (!it) return;
        if (!stallOpen(M)) return no('The stall is closed.');
        if (!near(R, a, 'npc:npc_stall')) return no('Move closer to the stall.');
        if (M.stock[item] <= 0) return no(`${it.name} is sold out${M.stockWhy && M.stockWhy[item] ? ` (${M.stockWhy[item]})` : ''}.`);
        if (item === 'meal' && a.hp >= a.maxHp) return no('You are not hungry: your health is full.');
        if (item === 'strap' && a.strap) return no('You already have a carrying strap.');
        if (a.wallet < it.price) return no(`You need ${it.price} coins.`);
        charge(R, a, it.price, it.name);
        M.stock[item]--;
        if (item === 'meal') a.hp = Math.min(a.maxHp, a.hp + it.heal);
        if (item === 'strap') a.strap = true;
        R.dirty();
        return R.toast(a.id, item === 'meal' ? 'A hot bowl of phở: +40 health.' : 'Carrying strap: rice sacks slow you down less.', 'good');
    }
    const g = GEAR[item];
    if (!g) return;
    let price;
    if (from === 'merchant') {
        if (!M.npcs.npc_merchant) return no('The merchant has left.');
        if (!(item in MERCHANT.items)) return no('The merchant does not sell that.');
        if (!near(R, a, 'npc:npc_merchant')) return no('Move closer to the merchant.');
        price = MERCHANT.items[item];
    } else if (from === 'store') {
        if (!M.up || M.up.stage !== 'prep' || !a.rebel) return no('The rebellion store is closed.');
        if (g.merchantOnly) return no('Only the traveling merchant sells that.');
        price = g.price;
    } else return;
    if (a.inv[g.slot] === item) return no(`You already own a ${g.name}.`);
    if (g.slot === 'pet' && a.inv.pet) return no('One pet at a time: you already have one.');
    if (a.wallet < price) return no(`You need ${price} coins.`);
    charge(R, a, price, g.name);
    a.inv[g.slot] = item;
    if (g.slot === 'gun') { a.ammo = g.ammo; a.reloadT = 0; }
    if (g.slot === 'pet') { a.px = a.x + 1; a.pz = a.z + 1; }
    R.dirty();
    R.toast(a.id, `${g.name}: ${g.text}`, 'good');
}
function upgrade(R, a, key) {
    const M = R.s.match, u = UPGRADES[key], no = (t) => R.toast(a.id, t, 'bad');
    if (!u) return;
    if (!M.up || M.up.stage !== 'prep' || !a.rebel) return no('Upgrades are sold in the rebellion store.');
    if (!a.inv[u.for]) return no(`Buy a ${u.for} first.`);
    if (a.upg[key]) return no('You already have that upgrade.');
    if (a.wallet < u.price) return no(`You need ${u.price} coins.`);
    charge(R, a, u.price, u.name);
    a.upg[key] = true;
    R.dirty();
    R.toast(a.id, `${u.name}: ${u.text}`, 'good');
}
// Escape (Prompt 6): ONE authoritative operation. Everything is validated first; then the fare is charged once,
// the visit's single seat is claimed (the boatman leaves for everyone), the buyer leaves active play (movement,
// job, errand, carried rice dropped where they stand), one announcement goes out, and the round-end rules run.
function boat(R, a, visitId) {
    const M = R.s.match, B = M.boat, no = (t) => R.toast(a.id, t, 'bad');
    const v = B && B.visits.find((x) => x.state === 'here');
    if (!v || (visitId && visitId !== v.id) || M.phase !== 'day') return no('The boat has already left.');
    if (!near(R, a, 'npc:npc_boatman')) return no('Move closer to the boatman.');
    if (a.wallet < B.fare) return no(`You need ${B.fare - a.wallet} more coins for passage.`);
    charge(R, a, B.fare, 'Passage off the island');
    npc.closeVisit(R, v, 'sold');
    v.buyer = a.id;
    dropAll(R, a);
    Object.assign(a, {status: 'escaped', mx: 0, mz: 0, busy: null, errand: null, job: null, mounted: false, violation: false});
    M.escaped.push({id: a.id, day: M.day});
    R.send(a.id, {type: 'cutscene', k: 'escape'});
    R.news(`${a.name} has escaped.`, 'big', 'all');
    R.dirty();
    R.checkEnd('The last villagers fled or fell: one remains.');
}

// ---------- combat ----------
export function armourOf(a) {
    if (a.inv && a.inv.armor === 'vest') return a.upg.plates ? 0.45 : GEAR.vest.block;
    return 0;
}
export function hurt(R, a, n, cause) {
    if (a.status !== 'alive') return;
    a.hp -= n * (1 - armourOf(a));
    R.send('*', {type: 'fx', k: 'hit', id: a.id});
    if (a.hp <= 0) {
        a.hp = 0;
        if (a.kind === 'emperor') { a.status = 'dead'; R.dirty(); return; }
        const wasCommander = a.commander;
        R.eliminate(a.id, cause);
        if (wasCommander) startSuccession(R, a.id);
        R.checkEnd();
    }
    R.dirty();
}
function fire(R, a, target) {
    const M = R.s.match, g = GEAR[a.inv.gun], no = (t) => R.toast(a.id, t, 'bad');
    if (!g) return no('You have no gun.');
    if (!(M.up && M.up.stage === 'battle' && a.rebel)) return no('Not now: you can only fight in an uprising.');
    if (a.reloadT > 0) return no('Reloading...');
    if (a.ammo <= 0) { a.reloadT = g.reload; R.dirty(); return no('Out of ammunition: reloading.'); }
    if (a.coolT > 0) return;
    let t = null;
    if (target && target.startsWith('g')) t = M.guards[target];
    else if (target === M.emperorId) t = M.actors[target];
    if (!t || t.hp <= 0 || (t.status && t.status !== 'alive')) return no('No valid target.');
    const range = g.range + (a.upg.rifling ? 3 : 0);
    if (dist(a, t) > range) return no('Out of range.');
    if (!R.field.sight(a.x, a.z, t.x, t.z)) return no('Blocked: no clear shot.');
    a.ammo--; a.coolT = g.cool;
    a.dir = Math.atan2(t.x - a.x, t.z - a.z);
    const dmg = g.dmg * (a.upg.rifling ? 1.25 : 1);
    R.send('*', {type: 'fx', k: 'shot', from: a.id, x1: a.x, z1: a.z, x2: t.x, z2: t.z});
    if (t.kind === 'emperor') hurt(R, t, dmg, 'shot');
    else npc.hurtGuard(R, t, dmg, a);
    if (a.ammo <= 0) a.reloadT = g.reload;
    R.dirty();
}

// ---------- uprisings ----------
export function startUprising(R, kind) {
    const M = R.s.match, day = M.day;
    const up = M.up = {
        kind, stage: 'offer', deadline: M.t + (kind === 'final' ? REBEL.finalOfferTime : REBEL.offerTime),
        volunteers: [], declined: [], rebels: [], done: {}, votes: {}, commander: null, succ: null,
        defenders: REBEL.defenders(M.orig, day), readiness: REBEL.readiness(day), emperorHp: REBEL.emperorHp(M.orig, day),
        defenderHp: REBEL.defenderHp(day), day, orig: M.orig, battleEnd: null, result: null,
    };
    M.phase = kind === 'final' ? 'final' : 'interlude';
    if (kind === 'final') up.endT = M.dayStart + M.len;
    for (const a of R.villagers()) a.mx = a.mz = 0;
    R.news(kind === 'final'
        ? `THE FINAL REBELLION: join within ${REBEL.finalOfferTime} s. The palace holds ${up.defenders} guard${up.defenders === 1 ? '' : 's'} at full readiness. If nobody rises, the Emperor wins.`
        : `UNREST! The village may rise tonight. Two volunteers are enough. The palace has ${up.defenders} guard${up.defenders === 1 ? '' : 's'} at ${Math.round(up.readiness * 100)}% readiness. Rebels who die are out.`, 'big');
    R.dirty();
}
function joinUprising(R, a, on) {
    const up = R.s.match.up;
    if (!up || up.stage !== 'offer') return R.toast(a.id, 'There is no uprising to join right now.', 'bad');
    up.volunteers = up.volunteers.filter((id) => id !== a.id);
    up.declined = up.declined.filter((id) => id !== a.id);
    (on ? up.volunteers : up.declined).push(a.id);
    R.dirty();
    R.toast(a.id, on ? 'You will rise with the village.' : 'You stay out of it.', 'info');
    const living = R.villagers();
    if (living.every((v) => up.volunteers.includes(v.id) || up.declined.includes(v.id))) up.deadline = R.s.match.t;
}
function commanderVote(R, a, target) {
    const up = R.s.match.up;
    if (!up || up.stage !== 'vote' || !a.rebel) return;
    if (!up.rebels.includes(target)) return;
    up.votes[a.id] = target;
    R.dirty();
    if (up.rebels.filter((id) => R.s.match.actors[id].status === 'alive').every((id) => up.votes[id])) up.deadline = R.s.match.t;
}
function giveCommand(R, id) {
    const M = R.s.match, up = M.up, a = M.actors[id];
    for (const r of up.rebels) M.actors[r].commander = false;
    a.commander = true;
    up.commander = id;
    if (!a.bonus) {
        const pct = a.hp / a.maxHp;
        a.maxHp += REBEL.commanderBonus;
        a.hp = Math.round(pct * a.maxHp);
        a.bonus = true;
    }
    R.toast(id, 'You lead the uprising. Follow the arrows to the Emperor; your rebels can see you in green.', 'big');
    R.news(`${a.name} commands the uprising.`, 'info', 'all');
    R.dirty();
}
function startSuccession(R, fromId) {
    const M = R.s.match, up = M.up;
    if (!up || up.stage !== 'battle') return;
    const living = up.rebels.filter((id) => M.actors[id].status === 'alive');
    if (!living.length) return;
    up.commander = null;
    up.succ = {from: fromId, deadline: M.t + REBEL.successionTime};
    if (!R.s.players[fromId]?.connected) autoSuccessor(R);
    else R.toast(fromId, 'You fell. Choose who leads the rebels now.', 'big');
}
function autoSuccessor(R) {
    const M = R.s.match, up = M.up;
    const living = up.rebels.map((id) => M.actors[id]).filter((a) => a.status === 'alive').sort((a, b) => b.hp / b.maxHp - a.hp / a.maxHp || R.s.players[a.id].order - R.s.players[b.id].order);
    up.succ = null;
    if (living.length) giveCommand(R, living[0].id);
}
function succession(R, pid, target) {
    const M = R.s.match, up = M.up;
    if (!up || !up.succ || up.succ.from !== pid) return;
    const t = M.actors[target];
    if (!t || !t.rebel || t.status !== 'alive') return R.toast(pid, 'Choose a living rebel.', 'bad');
    up.succ = null;
    giveCommand(R, target);
}
export function updateUprising(R, dt) {
    const M = R.s.match, up = M.up;
    if (!up) return;
    if (up.succ && M.t >= up.succ.deadline) autoSuccessor(R);
    if (up.stage === 'battle') {
        const emp = M.actors[M.emperorId];
        if (emp.status !== 'alive') return endUprising(R, true);        // the Emperor falling wins, even in the same update
        const living = up.rebels.filter((id) => M.actors[id].status === 'alive');
        if (!living.length) return endUprising(R, false, 'Every rebel has fallen.');
        if (M.t >= up.deadline) return endUprising(R, false, 'The uprising ran out of time.');
        return;
    }
    if (M.t < up.deadline) return;
    if (up.stage === 'offer') {
        const vol = up.volunteers.filter((id) => M.actors[id]?.status === 'alive');
        const min = up.kind === 'final' ? REBEL.minFinal : REBEL.minEarly;
        if (vol.length < min) {
            if (up.kind === 'final') return R.finish({faction: 'emperor', reason: 'Nobody rose against the palace. The Emperor\'s rule holds.'});
            R.news(`Too few rose (${vol.length}). The night passes quietly.`, 'info');
            M.up = null;
            return R.startDay(M.dayIdx + 1);
        }
        up.rebels = vol;
        for (const id of vol) { const a = M.actors[id]; a.rebel = true; a.violation = false; }
        up.stage = 'prep';
        up.deadline = M.t + REBEL.prepTime;
        R.news(`${vol.length} villagers rise! The rebels arm themselves at the rebellion store.`, 'big');
        for (const id of vol) R.send(id, {type: 'store'});
        return R.dirty();
    }
    if (up.stage === 'prep') {
        const live = up.rebels.filter((id) => M.actors[id].status === 'alive');
        if (live.length === 1) { giveCommand(R, live[0]); return startBattle(R); }
        up.stage = 'vote';
        up.deadline = M.t + REBEL.voteTime;
        R.news('The rebels choose their commander.', 'info');
        return R.dirty();
    }
    if (up.stage === 'vote') {
        const live = up.rebels.filter((id) => M.actors[id].status === 'alive');
        const count = Object.fromEntries(live.map((id) => [id, 0]));
        for (const [v, c] of Object.entries(up.votes)) if (c in count && live.includes(v)) count[c]++;
        const best = Math.max(...Object.values(count));
        // fallback: tie or no votes -> the tied candidate who joined the room first
        const top = live.filter((id) => count[id] === best).sort((a, b) => R.s.players[a].order - R.s.players[b].order);
        up.voteResult = count;
        giveCommand(R, top[0]);
        return startBattle(R);
    }
}
function startBattle(R) {
    const M = R.s.match, up = M.up;
    up.stage = 'battle';
    const len = up.kind === 'final' ? Math.max(30, up.endT - M.t) : REBEL.battleTime;
    up.deadline = M.t + len;
    R.unlockGates();                       // the march needs the roads: a dusk lock does not hold rebels in
    up.rebels.forEach((id, i) => {
        const a = M.actors[id];
        const p = R.field.freeSpot(SPAWN.rally.x + (i % 4) * 1.6 - 2.4, SPAWN.rally.z - Math.floor(i / 4) * 1.6);
        Object.assign(a, {x: p.x, z: p.z, mx: 0, mz: 0, carry: a.carry});
        dropAll(R, a);
    });
    const emp = M.actors[M.emperorId];
    emp.maxHp = up.emperorHp; emp.hp = up.emperorHp;
    npc.spawnDefenders(R, up);
    R.news(`THE UPRISING MARCHES ON THE PALACE (${Math.round(len)} s). Defeat the Emperor!`, 'big');
    R.dirty();
}
function endUprising(R, won, why) {
    const M = R.s.match, up = M.up;
    if (won) return R.finish({faction: 'village', reason: 'The rebels defeated the Emperor.', rebels: up.rebels});
    if (up.kind === 'final') return R.finish({faction: 'emperor', reason: why + ' The palace holds.'});
    // early defeat: survivors slip home, attempt-only markers and bonuses go away, the round goes on
    for (const id of up.rebels) {
        const a = M.actors[id];
        a.rebel = false;
        a.commander = false;
        if (a.bonus) { a.maxHp -= REBEL.commanderBonus; a.hp = Math.min(a.hp, a.maxHp); a.bonus = false; }
        if (a.status === 'alive') { const p = R.field.freeSpot(HOME.square.x, HOME.square.z); Object.assign(a, {x: p.x, z: p.z, mx: 0, mz: 0}); }
    }
    npc.removeDefenders(R);
    const emp = M.actors[M.emperorId];
    emp.maxHp = 200; emp.hp = 200;
    R.news(`The uprising failed: ${why} The survivors slip back to the village.`, 'bad');
    M.up = null;
    R.checkEnd('The uprising failed and one villager remains.');
    if (M.phase !== 'over') R.startDay(M.dayIdx + 1);
}
export function upView(R, pid) {
    const up = R.s.match.up;
    return {...up, votes: up.stage === 'vote' ? Object.fromEntries(Object.entries(up.votes).map(([k, v]) => [k, k === pid ? v : true])) : up.votes};
}

// ---------- per-tick upkeep ----------
export function update(R, dt) {
    const M = R.s.match;
    for (const a of Object.values(M.actors)) {
        if (!a.busy) continue;
        if (a.status !== 'alive') { a.busy = null; continue; }
        if (Math.hypot(a.x - a.busy.x, a.z - a.busy.z) > 1.2) { a.busy = null; R.toast(a.id, 'Heating interrupted: you walked away from the fire.', 'bad'); R.dirty(); continue; }
        if (M.t >= a.busy.until) { a.busy = null; if (a.job) a.job.step = 2; R.toast(a.id, 'The workpiece glows hot. Hammer it on the anvil!', 'good'); R.dirty(); }
    }
}
export function disconnect(R, pid) {
    const M = R.s.match, a = M.actors[pid];
    if (!a) return;
    a.offline = true;
    a.mx = a.mz = 0;
    if (a.status === 'alive' && (a.carry || a.petSack)) { dropAll(R, a); R.news(`${a.name} lost their connection; their rice lies on the ground.`, 'warn', 'all'); }
    if (a.kind === 'emperor') npc.releaseGuard(R, a);
    if (M.up && a.commander && a.status === 'alive') {
        a.commander = false;
        if (a.bonus) { a.maxHp -= REBEL.commanderBonus; a.hp = Math.min(a.hp, a.maxHp); a.bonus = false; }
        startSuccession(R, pid);
        autoSuccessor(R);
    }
    R.dirty();
}
export function reconnect(R, pid) {
    const a = R.s.match.actors[pid];
    a.offline = false;
    a.mx = a.mz = 0;
    R.dirty();
}
