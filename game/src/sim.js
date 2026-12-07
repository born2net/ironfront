// sim.js - the authoritative game: lobby, Emperor selection, the seven-day round, decree cards, the food
// crisis, movement, eliminations and results. Runs in ONE browser (the room's authority); its state is plain
// JSON so another browser can take over the room from the last snapshot. No DOM, no three.js (node tests run it).
import {TICK, SPEED, DAYS, PHASE, HAPPY, FOOD, CARDS, PALETTE, VILLAGER, REBEL, ECON, SHOP} from './rules.js';
import {driveBots} from './bots.js';
import {SPAWN, PALACE, inTown, inPalace, GATES} from './island.js';
import {field, dist} from './physics.js';
import * as npc from './simnpc.js';
import * as play from './simplay.js';

const now = () => Date.now();

export class Room {
    constructor(code, snap = null) {
        this.field = field();
        this.out = [];                 // [{to: pid | '*', m}] messages for the network layer
        this.dirtyT = 0;
        this.botMem = {};              // test mode: what each computer player is doing (not part of the state)
        if (snap) { this.s = snap.s; this.auth = snap.auth || {}; this.restore(); return; }
        this.auth = {};                // pid -> token hash (for reconnects)
        this.s = {
            v: 1, code, phase: 'lobby', hostId: null, nextId: 1, players: {},
            sel: {emperorId: null, vote: null},
            matchSeq: 0, match: null, result: null,
            dev: {speed: 1, hand: null, offer: false, boat: null},
            cfg: {boatVisits: ECON.boat.maxVisits},     // room settings (host)
        };
    }
    snapshot() { return {s: this.s, auth: this.auth}; }
    restore() {
        this.s.cfg = this.s.cfg || {boatVisits: ECON.boat.maxVisits};
        const M = this.s.match;
        this.field.locked = new Set(M ? M.locked || [] : []);
        for (const p of Object.values(this.s.players)) p.connected = false;   // everyone reconnects to the new authority
    }
    // ---------- messages ----------
    send(to, m) { this.out.push({to, m}); }
    toast(to, text, kind = 'info') { this.send(to, {type: 'toast', text, kind}); }
    dirty() { this.isDirty = true; }
    news(text, kind = 'info', to = 'all') {
        const M = this.s.match;
        if (!M) return;
        M.news.push({id: ++M.newsId, t: M.t, day: M.day, text, kind, to});
        if (M.news.length > 30) M.news.shift();
        this.dirty();
    }
    rng() {
        const M = this.s.match;
        M.seed = (M.seed * 16807) % 2147483647;
        return M.seed / 2147483647;
    }

    // ---------- lobby ----------
    join(name, tokenHash) {
        const s = this.s;
        name = String(name || '').trim().slice(0, 18) || 'Villager';
        const known = Object.keys(this.auth).find((pid) => this.auth[pid] === tokenHash && s.players[pid]);
        if (known) {
            const p = s.players[known];
            p.connected = true;
            p.lastSeen = now();
            if (s.match && s.match.actors[known]) play.reconnect(this, known);
            if (!s.hostId || !s.players[s.hostId]?.connected) s.hostId = known;
            this.dirty();
            return {pid: known, rejoined: true};
        }
        if (s.phase === 'match') return {error: 'in-progress', text: 'This room is in the middle of a match. Wait for it to finish, then join.'};   // results: welcome, you play the next round
        if (Object.keys(s.players).length >= 40) return {error: 'full', text: 'This room is full.'};
        const pid = 'p' + s.nextId++;
        const order = s.nextId;
        s.players[pid] = {id: pid, name, order, connected: true, ready: false, willing: false, color: PALETTE[(order - 2) % PALETTE.length]};
        this.auth[pid] = tokenHash;
        if (!s.hostId || !s.players[s.hostId]?.connected) s.hostId = pid;
        this.dirty();
        return {pid};
    }
    leave(pid) {
        const s = this.s, p = s.players[pid];
        if (!p) return;
        p.connected = false;
        if (s.phase === 'lobby') {
            delete s.players[pid];
            delete this.auth[pid];
            const v = s.sel.vote;
            if (v) {
                delete v.ballots[pid];
                if (v.candidates.includes(pid)) {
                    v.candidates = v.candidates.filter((c) => c !== pid);
                    for (const [voter, c] of Object.entries(v.ballots)) if (c === pid) delete v.ballots[voter];
                    if (v.tie) v.tie = v.tie.filter((c) => c !== pid);
                    if (v.tie && v.tie.length === 1) this.pickEmperor(v.tie[0]);
                    if (!v.candidates.length) s.sel.vote = null;
                }
            }
            if (s.sel.emperorId === pid) { s.sel.emperorId = null; this.clearReady(); this.lobbyNote('The chosen Emperor left: choose again.'); }
        } else if (s.match) play.disconnect(this, pid);
        if (s.hostId === pid) {
            const next = Object.values(s.players).filter((q) => q.connected).sort((a, b) => a.order - b.order)[0];
            s.hostId = next ? next.id : null;
            if (next) this.lobbyNote(`${p.name} left. ${next.name} is now the host.`);
        }
        this.dirty();
    }
    lobbyNote(text) { this.s.lobbyNote = {text, t: now()}; }
    clearReady() { for (const p of Object.values(this.s.players)) p.ready = false; }
    connected() { return Object.values(this.s.players).filter((p) => p.connected); }
    pickEmperor(pid) {
        const s = this.s;
        if (s.sel.emperorId !== pid) this.clearReady();
        s.sel.emperorId = pid;
        s.sel.vote = null;
        this.lobbyNote(`${s.players[pid].name} will be the Emperor.`);
    }
    lobbyAct(pid, a) {
        const s = this.s, p = s.players[pid], isHost = s.hostId === pid, v = s.sel.vote;
        const err = (text) => { this.toast(pid, text, 'bad'); return false; };
        switch (a.a) {
            case 'willing':
                p.willing = !!a.on;
                if (!p.willing && s.sel.emperorId === pid) { s.sel.emperorId = null; this.clearReady(); this.lobbyNote(`${p.name} stepped down as Emperor.`); }
                if (!p.willing && v && v.candidates.includes(pid)) this.leaveCandidates(pid);
                break;
            case 'ready':
                if (a.on && !s.sel.emperorId) return err('Choose an Emperor first.');
                p.ready = !!a.on;
                break;
            case 'appoint': {
                if (!isHost) return err('Only the host can appoint the Emperor.');
                const t = s.players[a.target];
                if (!t || !t.connected) return err('That player is not here.');
                if (!t.willing) return err(`${t.name} has not volunteered to be Emperor.`);
                this.pickEmperor(t.id);
                break;
            }
            case 'openVote': {
                if (!isHost) return err('Only the host can open a vote.');
                const c = this.connected().filter((q) => q.willing).map((q) => q.id);
                if (!c.length) return err('Nobody has volunteered to be Emperor yet.');
                s.sel = {emperorId: null, vote: {candidates: c, ballots: {}, tie: null}};
                this.clearReady();
                this.lobbyNote('The vote for Emperor is open.');
                break;
            }
            case 'vote':
                if (!v || v.tie) return err('No vote is open.');
                if (!v.candidates.includes(a.target)) return err('Not a candidate.');
                v.ballots[pid] = a.target;
                if (this.connected().every((q) => v.ballots[q.id])) this.closeVote();
                break;
            case 'closeVote':
                if (!isHost) return err('Only the host can close the vote.');
                if (!v || v.tie) return err('No vote is open.');
                this.closeVote();
                break;
            case 'breakTie':
                if (!isHost) return err('Only the host breaks a tie.');
                if (!v || !v.tie || !v.tie.includes(a.target)) return err('Pick one of the tied candidates.');
                this.pickEmperor(a.target);
                break;
            case 'start':
                return this.startMatch(pid);
            case 'cfg':
                if (!isHost) return err('Only the host changes room settings.');
                if (a.boatVisits) s.cfg.boatVisits = Math.max(2, Math.min(3, +a.boatVisits || 3));
                break;
            case 'dev':
                if (!isHost) return err('Only the host changes developer settings.');
                if (a.speed) s.dev.speed = Math.max(1, Math.min(30, +a.speed));
                if ('hand' in a) s.dev.hand = a.hand;
                if ('offer' in a) s.dev.offer = !!a.offer;
                if ('boat' in a) s.dev.boat = a.boat ? 'fixed' : null;
                break;
            default: return false;
        }
        this.dirty();
        return true;
    }
    leaveCandidates(pid) {
        const v = this.s.sel.vote;
        v.candidates = v.candidates.filter((c) => c !== pid);
        for (const [voter, c] of Object.entries(v.ballots)) if (c === pid) delete v.ballots[voter];
        if (!v.candidates.length) this.s.sel.vote = null;
    }
    closeVote() {
        const v = this.s.sel.vote, live = new Set(this.connected().map((q) => q.id));
        const count = {};
        for (const c of v.candidates) if (live.has(c)) count[c] = 0;
        for (const [voter, c] of Object.entries(v.ballots)) if (live.has(voter) && c in count) count[c]++;
        const ids = Object.keys(count);
        if (!ids.length) { this.s.sel.vote = null; return; }
        const best = Math.max(...ids.map((c) => count[c])), top = ids.filter((c) => count[c] === best);
        v.result = count;
        if (top.length === 1) this.pickEmperor(top[0]);
        else { v.tie = top; this.lobbyNote(`Tie between ${top.map((c) => this.s.players[c].name).join(' and ')}: the host chooses.`); }
    }

    // ---------- the match ----------
    startMatch(pid) {
        const s = this.s;
        const err = (text) => { this.toast(pid, text, 'bad'); return false; };
        if (s.phase !== 'lobby') return false;                       // a double click starts exactly one match
        if (s.sel.emperorId !== pid) return err('Only the chosen Emperor can start the match.');
        const live = this.connected();
        if (live.length < 2) return err('You need at least one villager.');
        const waiting = live.filter((q) => !q.ready);
        if (waiting.length) return err(`Waiting for ${waiting.map((q) => q.name).join(', ')} to be ready.`);
        for (const id of Object.keys(s.players)) if (!s.players[id].connected) { delete s.players[id]; delete this.auth[id]; }
        s.matchSeq++;
        const seed = (Math.floor(Math.random() * 2147483646) + 1);
        const M = s.match = {
            id: `${s.code}-${s.matchSeq}-${seed.toString(36).slice(-4).toUpperCase()}`, seq: s.matchSeq, seed,
            t: 0, day: 1, dayIdx: 0, dayT: 0, len: DAYS[0].len, phase: 'morning', emperorId: pid,
            orig: live.length - 1, happiness: HAPPY.start, laws: {travelBan: false},
            today: {}, flags: {unsecured: false, lostShipments: 0, shortage: [], nextShortage: []},
            hand: null, crisis: null, rice: {total: 0}, actors: {}, guards: {}, npcs: {}, sacks: {}, items: {},
            up: null, news: [], newsId: 0, locked: [], nextId: 1, eliminated: [], escaped: [], boat: null,
            stock: {meal: SHOP.meal.stock, strap: SHOP.strap.stock},
        };
        let i = 0;
        for (const q of live.sort((a, b) => a.order - b.order)) {
            const emp = q.id === pid;
            const sp = emp ? SPAWN.emperor : SPAWN.villagers(i++);
            M.actors[q.id] = play.newActor(q, emp ? 'emperor' : 'villager', sp);
        }
        s.phase = 'match';
        s.result = null;
        npc.spawnGuards(this);
        npc.scheduleBoat(this);
        this.botMem = {};
        play.spawnPracticeSacks(this);
        this.startDay(0);
        this.news(`Match ${M.id} begins. ${s.players[pid].name} rules from the palace.`, 'big');
        this.dirty();
        return true;
    }
    villagers(all = false) {
        const M = this.s.match;
        return Object.values(M.actors).filter((a) => a.kind === 'villager' && (all || a.status === 'alive'));
    }
    startDay(idx) {
        const M = this.s.match, d = DAYS[idx];
        Object.assign(M, {dayIdx: idx, day: d.day, dayT: 0, len: d.len, phase: 'morning', hand: null, crisis: M.crisis && !M.crisis.resolved ? M.crisis : null});
        M.today = {cards: [], kind: d.kind, granary: false, rations: {}, parade: false, merchant: false, tax: null, extend: false, closeEarly: false, lock: false};
        M.dayStart = M.t;
        this.unlockGates();
        play.newDayShop(this);
        npc.clearVisitors(this);
        for (const a of this.villagers()) a.violation = false;
        if (d.kind === 'emperor') this.dealHand();
        else if (d.kind === 'work') this.news('Day 1 - Work Day. Find a job in the square: the Smith at the forge or the Dispatcher by the main gate.', 'big');
        else if (d.kind === 'market') this.news('Day 4 - Market Day. The village stall is open all day: spend what you earned.', 'big');
        else if (d.kind === 'final') { this.news('Day 7 - the last day. The village may rise against the palace.', 'big'); play.startUprising(this, 'final'); }
        this.dirty();
    }
    dealHand() {
        const M = this.s.match, dev = this.s.dev.hand;
        const eligible = (lot) => Object.entries(CARDS).filter(([, c]) => c.lot === lot && (!c.eligible || c.eligible(M))).map(([k]) => k);
        const pick = (pool, n, ok = () => true) => {
            const out = [];
            let guard = 0;
            while (out.length < n && guard++ < 200) {
                const left = pool.filter((k) => !out.includes(k) && ok(out, k));
                if (!left.length) break;
                const total = left.reduce((t, k) => t + CARDS[k].weight, 0);
                let r = this.rng() * total;
                for (const k of left) if ((r -= CARDS[k].weight) <= 0) { out.push(k); break; }
            }
            return out;
        };
        let major = pick(eligible('major'), 2);
        let mini = pick(eligible('mini'), 2, (out, k) => !(CARDS[k].obligation && out.some((o) => CARDS[o].obligation)));
        if (dev) {      // reproducible development draw: use the forced cards that are eligible
            const em = eligible('major'), en = eligible('mini');
            if (dev.major?.length === 2 && dev.major.every((k) => em.includes(k)) && dev.major[0] !== dev.major[1]) major = [...dev.major];
            if (dev.mini?.length === 2 && dev.mini.every((k) => en.includes(k)) && dev.mini[0] !== dev.mini[1]) mini = [...dev.mini];
        }
        M.hand = {major, mini, deadline: M.t + PHASE.morning, done: false};
        this.news('The Emperor is choosing today\'s decrees...', 'info');
        this.toast(M.emperorId, 'Choose one major and one minor decree before the morning ends.', 'big');
    }
    chooseDecrees(pid, major, mini) {
        const M = this.s.match;
        if (pid !== M.emperorId) { this.toast(pid, 'Only the Emperor issues decrees.', 'bad'); return; }
        if (!M.hand || M.hand.done) { this.toast(pid, 'There is no decision waiting.', 'bad'); return; }
        if (!M.hand.major.includes(major) || !M.hand.mini.includes(mini)) { this.toast(pid, 'Choose one card from each lot.', 'bad'); return; }
        this.commitDecrees(major, mini, false);
    }
    commitDecrees(major, mini, auto) {
        const M = this.s.match, h = M.hand;
        h.done = true;
        h.chosen = {major, mini, auto};
        M.today.cards = [major, mini];
        M.today.offered = [...h.major, ...h.mini];
        for (const k of [major, mini]) M.happiness = Math.max(0, Math.min(100, M.happiness + CARDS[k].happy));
        for (const ob of ['lock_gates', 'close_shops']) if (h.mini.includes(ob) && mini !== ob) {
            if (ob === 'lock_gates') M.flags.unsecured = true;
            if (ob === 'close_shops') M.flags.shopsUnprotected = true;
        }
        const pre = auto ? 'The court decreed (the Emperor did not choose in time)' : 'The Emperor decrees';
        this.news(`${pre}: ${CARDS[major].name} · ${CARDS[mini].name}`, 'decree');
        for (const k of [major, mini]) this.applyCard(k);
        if (M.flags.unsecured) this.news('The gates will stand unsecured tonight.', 'warn');
        if (M.flags.shopsUnprotected) this.news('The shops were not closed early: some of tomorrow\'s stock will be missing.', 'warn');
        this.dirty();
    }
    applyCard(k) {
        const M = this.s.match, T = M.today;
        switch (k) {
            case 'food_cutoff': play.startCrisis(this); break;
            case 'open_granary': T.granary = true; this.news('The granary is open: every villager may collect one relief ration there today.', 'good'); break;
            case 'village_parade': T.parade = true; npc.paradeArrives(this); break;
            case 'traveling_merchant': T.merchant = true; npc.merchantArrives(this); break;
            case 'tax_collection': npc.startTax(this); break;
            case 'travel_ban': M.laws.travelBan = true; this.news('LAW: Leaving town is forbidden. Guards will attack villagers they catch outside the walls.', 'bad'); break;
            case 'extend_market': T.extend = true; this.news('The village stall stays open through dusk tonight.', 'good'); break;
            case 'lock_gates': T.lock = true; this.news('The gates will be locked at dusk.', 'info'); break;
            case 'close_shops': T.closeEarly = true; this.news('The stall will close before dusk; its stock is protected.', 'info'); break;
        }
    }
    lockGates(on) {
        const M = this.s.match;
        for (const g of GATES) if (g.village) on ? this.field.locked.add(g.id) : this.field.locked.delete(g.id);
        M.locked = [...this.field.locked];
        if (on) for (const a of Object.values(M.actors)) if (a.status === 'alive' && !this.field.free(a.x, a.z)) Object.assign(a, this.field.freeSpot(a.x, a.z));
    }
    unlockGates() { this.lockGates(false); }
    enterDusk() {
        const M = this.s.match, T = M.today;
        M.phase = 'dusk';
        if (M.crisis && !M.crisis.resolved) play.resolveCrisis(this);
        if (M.phase === 'over') return;
        npc.endTax(this);
        npc.merchantLeaves(this);
        if (T.lock) { this.lockGates(true); this.news('Dusk: the gates are locked for the night.', 'info'); }
        if (M.flags.unsecured) npc.startThieves(this);
        this.dirty();
    }
    endDay() {
        const M = this.s.match;
        npc.endThieves(this);
        if (M.today.parade) { npc.paradeLeaves(this); }
        if (M.flags.shopsUnprotected) M.flags.nextShortage.push({item: 'meal', n: 3, why: 'the shops were left open overnight'});
        M.flags.unsecured = false;
        M.flags.shopsUnprotected = false;
        if (M.phase === 'over') return;
        const able = Object.values(M.actors).filter((a) => a.kind === 'villager' && a.status === 'alive').length;
        if (M.day < 7 && M.dayIdx < 6 && able >= REBEL.minEarly) {
            const chance = REBEL.offerChance(M.happiness);
            const roll = this.rng();
            if (this.s.dev.offer || roll < chance) { this.s.dev.offer = false; play.startUprising(this, 'early'); return; }
        }
        this.startDay(M.dayIdx + 1);
    }
    // ---------- the clock ----------
    tick(dt) {
        const s = this.s, M = s.match;
        if (s.phase !== 'match' || !M) return;
        dt *= s.dev.speed;
        const step = TICK * s.dev.speed;
        while (dt > 1e-6) {
            const d = Math.min(dt, step);
            dt -= d;
            this.step(d);
            if (s.phase !== 'match') break;
        }
    }
    step(dt) {
        const M = this.s.match;
        M.t += dt;
        if (this.s.test) driveBots(this, dt);
        play.moveActors(this, dt);
        npc.update(this, dt);
        play.update(this, dt);
        npc.updateBoat(this);
        if (M.phase === 'over') return;
        if (M.phase === 'interlude' || M.phase === 'final') { play.updateUprising(this, dt); return; }
        M.dayT += dt;
        if (M.phase === 'morning' && M.dayT >= PHASE.morning) {
            if (M.hand && !M.hand.done) {
                const major = M.hand.major[Math.floor(this.rng() * M.hand.major.length)], mini = M.hand.mini[Math.floor(this.rng() * M.hand.mini.length)];
                this.commitDecrees(major, mini, true);
            }
            M.phase = 'day';
            this.dirty();
        }
        if ((M.phase === 'day' || M.phase === 'morning') && M.dayT >= M.len - PHASE.dusk) this.enterDusk();
        if (M.phase === 'dusk' && M.dayT >= M.len) this.endDay();
    }
    // ---------- endings ----------
    eliminate(id, cause) {
        const M = this.s.match, a = M.actors[id];
        if (!a || a.status !== 'alive') return false;
        play.dropAll(this, a);
        a.status = 'dead';
        a.hp = 0;
        a.mx = a.mz = 0;
        a.cause = cause;
        a.job && (a.job.parcel = null);
        a.errand = null;
        M.eliminated.push({id, day: M.day, cause});
        this.toast(id, `You were eliminated: ${cause}. You can watch the living villagers.`, 'bad');
        this.dirty();
        return true;
    }
    checkEnd(reason) {
        const M = this.s.match;
        if (!M || M.phase === 'over') return;
        const active = this.villagers();
        // a lone villager from the start (2-player room) plays on; otherwise the last one standing is the survivor
        if (active.length === 0 || (active.length === 1 && M.orig > 1)) this.finish({faction: 'emperor', survivor: active[0]?.id || null, reason: reason || (active.length ? 'Only one villager is left on the island.' : 'No villagers are left on the island.')});
    }
    finish(r) {
        const s = this.s, M = s.match;
        if (M.phase === 'over') return;
        M.phase = 'over';
        s.phase = 'results';
        if (M.boat) for (const v of M.boat.visits) if (v.state === 'here') npc.closeVisit(this, v, 'gone');
        const up = M.up;
        s.result = {
            matchId: M.id, faction: r.faction, reason: r.reason, survivor: r.survivor || null, day: M.day, duration: Math.round(M.t),
            emperorId: M.emperorId, escaped: M.escaped.map((e) => e.id), eliminated: M.eliminated,
            rebels: up ? up.rebels : [], commander: up ? up.commander : null, lastRebels: r.rebels || (up ? up.rebels : []),
            players: Object.fromEntries(Object.entries(M.actors).map(([id, a]) => [id, {name: s.players[id]?.name || a.name, kind: a.kind, status: a.status, wallet: a.wallet, delivered: a.delivered}])),
        };
        this.news(r.faction === 'village' ? 'THE PALACE HAS FALLEN. The village is free!' : 'The Emperor\'s rule holds.', 'big');
        this.dirty();
    }
    playAgain(pid) {
        const s = this.s;
        if (s.phase !== 'results') return;
        if (s.hostId !== pid) { this.toast(pid, 'The host starts the next match.', 'bad'); return; }
        for (const id of Object.keys(s.players)) if (!s.players[id].connected) { delete s.players[id]; delete this.auth[id]; }
        s.phase = 'lobby';
        s.match = null;
        s.sel = {emperorId: null, vote: null};
        this.clearReady();
        this.field.locked = new Set();
        this.lobbyNote('Back in the lobby: choose the next Emperor.');
        this.dirty();
    }

    // ---------- input from players ----------
    handle(pid, m) {
        const s = this.s, p = s.players[pid];
        if (!p) return;
        p.lastSeen = now();
        if (m.type === 'act' && s.phase === 'lobby') return this.lobbyAct(pid, m);
        if (m.type === 'act' && m.a === 'again') return this.playAgain(pid);
        if (m.type === 'act' && (m.a === 'dev' || m.a === 'cfg')) return this.lobbyAct(pid, m);
        const M = s.match;
        if (!M || s.phase !== 'match' || (m.mid && m.mid !== M.id)) return;    // stale actions from an old match are ignored
        if (m.type === 'input') return play.input(this, pid, m);
        if (m.type === 'act') {
            if (m.a === 'decree') return this.chooseDecrees(pid, m.major, m.mini);
            if (m.a === 'devSkip' && s.hostId === pid) { this.devSkip(); return; }
            if (m.a === 'devBoat' && s.hostId === pid) { npc.summonBoat(this, pid); return; }
            return play.act(this, pid, m);
        }
    }
    devSkip() {       // developer: jump to the next phase boundary (same transitions as normal time)
        const M = this.s.match;
        if (M.phase === 'interlude' || M.phase === 'final') { if (M.up) M.up.deadline = M.t; return; }
        if (M.phase === 'morning') M.dayT = PHASE.morning;
        else if (M.phase === 'day') M.dayT = M.len - PHASE.dusk;
        else if (M.phase === 'dusk') M.dayT = M.len;
        this.step(0.001);
    }

    // ---------- what each player receives ----------
    view(pid) {
        const s = this.s, M = s.match;
        const players = s.players;
        const base = {code: s.code, phase: s.phase, hostId: s.hostId, players, sel: s.sel, dev: s.dev, cfg: s.cfg, result: s.result, lobbyNote: s.lobbyNote, matchSeq: s.matchSeq};
        if (!M) return base;
        const isEmp = pid === M.emperorId;
        const hide = isEmp ? npc.hiddenFromEmperor(this) : null;
        const actors = {};
        for (const [id, a] of Object.entries(M.actors)) {
            let o = hide && hide.has(id) ? {...a, x: null, z: null, hidden: true, carry: null} : a;
            if (id !== pid) o = {...o, wallet: undefined, earned: undefined, ledger: undefined};     // wallets are private
            actors[id] = o;
        }
        let npcs = M.npcs;
        if (npcs.npc_boatman && !this.seesBoat(pid)) { npcs = {...npcs}; delete npcs.npc_boatman; }
        const hand = M.hand ? (isEmp ? M.hand : {done: M.hand.done, deadline: M.hand.deadline, chosen: M.hand.chosen}) : null;
        const up = M.up && play.upView(this, pid);
        const news = M.news.filter((n) => n.to === 'all' || n.to === pid || (n.to === 'villagers' && !isEmp) || (n.to === 'emperor' && isEmp));
        return {...base, match: {...M, actors, hand, up, news, npcs, seed: undefined, boat: undefined}};
    }
    // the boatman is only known to villagers (or spectators through them) who come near him; never the Emperor
    seesBoat(pid) {
        const M = this.s.match, n = M && M.npcs.npc_boatman, a = M && M.actors[pid];
        if (!n || !a || a.kind !== 'villager') return false;
        const f = a.status === 'alive' ? a : M.actors[a.focus];
        return !!f && f.status === 'alive' && f.x !== null && dist(f, n) < ECON.boat.hear;
    }
    // compact positions, culled around what the player is looking at
    positions(pid, focus) {
        const M = this.s.match, out = [];
        const hide = pid === M.emperorId ? npc.hiddenFromEmperor(this) : null;
        const near = (o) => !focus || Math.abs(o.x - focus.x) < 90 && Math.abs(o.z - focus.z) < 90;
        for (const a of Object.values(M.actors)) {
            if (a.status === 'escaped' || (hide && hide.has(a.id))) continue;
            if (a.id === pid || near(a)) out.push([a.id, +a.x.toFixed(2), +a.z.toFixed(2), +a.dir.toFixed(2), a.mx || a.mz ? 1 : 0]);
        }
        for (const g of Object.values(M.guards)) if (g.hp > 0 && near(g)) out.push([g.id, +g.x.toFixed(2), +g.z.toFixed(2), +g.dir.toFixed(2), g.moving ? 1 : 0]);
        const boat = this.seesBoat(pid);
        for (const n of Object.values(M.npcs)) if (near(n) && (n.id !== 'npc_boatman' || boat)) out.push([n.id, +n.x.toFixed(2), +n.z.toFixed(2), +n.dir.toFixed(2), n.moving ? 1 : 0]);
        return out;
    }
}
export {speedOf} from './simplay.js';
export const isInTown = inTown, isInPalace = inPalace, distance = dist, PALACE_AREA = PALACE, VILLAGER_HP = VILLAGER.hp;
