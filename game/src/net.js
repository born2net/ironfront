// net.js - pure client-side multiplayer. One browser in the room is the AUTHORITY: it runs the Room (sim.js)
// and every player (itself included) talks to it. Transport: WebRTC data channels through PeerJS (public
// signalling server, peer to peer data) or, with ?net=local, BroadcastChannel between tabs of one browser.
// If the authority's browser goes away, the next player in line takes over the room from the latest snapshot
// (sent to that one successor only) and everyone reconnects to it under the same room code.
import {Room} from './sim.js';
import {TICK} from './rules.js';

const PREFIX = 'ifrnt-v1-';
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from({length: 5}, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');
export const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
async function hash(t) {
    if (!crypto.subtle) return 'h' + t;
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
// a metronome in a worker: background tabs throttle timers, workers much less
function metronome(ms, fn) {
    try {
        const w = new Worker(URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms});`], {type: 'text/javascript'})));
        w.onmessage = fn;
        return () => w.terminate();
    } catch { const i = setInterval(fn, ms); return () => clearInterval(i); }
}

// ---------------- transports ----------------
// listen(code, onConn) -> Promise<close()> | throws 'taken';  dial(code) -> Promise<conn>
// conn: {send(obj), close(), onmsg, onclose}
const peerT = {
    listen(code, onConn) {
        return new Promise((ok, no) => {
            const peer = new window.Peer(PREFIX + code, {debug: 0});
            let opened = false;
            peer.on('open', () => { opened = true; ok(() => peer.destroy()); });
            peer.on('error', (e) => { if (!opened) { peer.destroy(); no(e.type === 'unavailable-id' ? 'taken' : e.type); } });
            peer.on('connection', (dc) => {
                const c = {send: (m) => { try { dc.open && dc.send(m); } catch {} }, close: () => dc.close(), onmsg: null, onclose: null};
                dc.on('open', () => onConn(c));
                dc.on('data', (m) => c.onmsg && c.onmsg(m));
                dc.on('close', () => c.onclose && c.onclose());
                dc.on('error', () => c.onclose && c.onclose());
            });
            peer.on('disconnected', () => { try { peer.reconnect(); } catch {} });
        });
    },
    dial(code) {
        return new Promise((ok, no) => {
            const peer = new window.Peer({debug: 0});
            let done = false;
            const fail = (why) => { if (!done) { done = true; peer.destroy(); no(why); } };
            const timer = setTimeout(() => fail('timeout'), 12000);
            peer.on('error', (e) => fail(e.type === 'peer-unavailable' ? 'no-room' : e.type));
            peer.on('open', () => {
                const dc = peer.connect(PREFIX + code, {reliable: true, serialization: 'json'});
                const c = {send: (m) => { try { dc.open && dc.send(m); } catch {} }, close: () => { dc.close(); peer.destroy(); }, onmsg: null, onclose: null};
                dc.on('open', () => { done = true; clearTimeout(timer); ok(c); });
                dc.on('data', (m) => c.onmsg && c.onmsg(m));
                dc.on('close', () => { c.onclose && c.onclose(); peer.destroy(); });
                dc.on('error', () => fail('conn'));
            });
        });
    },
};
const localT = {
    listen(code, onConn) {
        return new Promise((ok, no) => {
            if (!navigator.locks) return no('no-locks');
            navigator.locks.request('ifrnt-room-' + code, {ifAvailable: true}, (lock) => {
                if (!lock) { no('taken'); return; }
                const bc = new BroadcastChannel('ifrnt-' + code), conns = new Map();
                bc.onmessage = (e) => {
                    const {k, from, d} = e.data;
                    if (e.data.to !== 'host') return;
                    if (k === 'open') {
                        const c = {send: (m) => bc.postMessage({to: from, k: 'msg', d: m}), close: () => { bc.postMessage({to: from, k: 'close'}); conns.delete(from); }, onmsg: null, onclose: null};
                        conns.set(from, c);
                        bc.postMessage({to: from, k: 'accept'});
                        onConn(c);
                    } else if (k === 'msg') conns.get(from)?.onmsg?.(d);
                    else if (k === 'close') { const c = conns.get(from); conns.delete(from); c?.onclose?.(); }
                };
                return new Promise((release) => ok(() => { bc.postMessage({to: '*', k: 'close'}); bc.close(); release(); }));
            });
        });
    },
    dial(code) {
        return new Promise((ok, no) => {
            const bc = new BroadcastChannel('ifrnt-' + code), me = Math.random().toString(36).slice(2);
            const c = {send: (m) => bc.postMessage({to: 'host', from: me, k: 'msg', d: m}), close: () => { bc.postMessage({to: 'host', from: me, k: 'close'}); bc.close(); }, onmsg: null, onclose: null};
            const timer = setTimeout(() => { bc.close(); no('no-room'); }, 2500);
            bc.onmessage = (e) => {
                const {to, k, d} = e.data;
                if (to !== me && to !== '*') return;
                if (k === 'accept') { clearTimeout(timer); ok(c); } else if (k === 'msg') c.onmsg && c.onmsg(d);
                else if (k === 'close') { bc.close(); c.onclose && c.onclose(); }
            };
            bc.postMessage({to: 'host', from: me, k: 'open'});
        });
    },
};
// test mode: a room nobody else can reach (no network at all)
const offlineT = {listen: async () => () => {}, dial: async () => { throw 'no-room'; }};
const BOT_NAMES = ['An', 'Bao', 'Cuc', 'Dung', 'Hai', 'Kim', 'Long', 'Nga', 'Phuc', 'Quy', 'Son', 'Thao'];

// ---------------- the session ----------------
export class Net {
    constructor(h) {
        this.h = h;                          // {view(v), pos(list, t), msg(m), status(text, kind)}
        this.T = new URLSearchParams(location.search).get('net') === 'local' ? localT : peerT;
        this.mode = this.T === localT ? 'local' : 'p2p';
        this.token = sessionStorage.getItem('ironfront.token') || Math.random().toString(36).slice(2) + Date.now().toString(36);
        sessionStorage.setItem('ironfront.token', this.token);
        this.pid = null; this.code = null; this.room = null; this.conn = null; this.view = null;
    }
    get isAuthority() { return !!this.room; }
    remember() { sessionStorage.setItem('ironfront.room', JSON.stringify({code: this.code, name: this.name})); }
    forget() { sessionStorage.removeItem('ironfront.room'); }
    async create(name) {
        this.name = name;
        for (let i = 0; i < 6; i++) {
            const code = newCode();
            try { await this.host(code, null); this.code = code; break; } catch (e) { if (e !== 'taken') throw new Error(this.why(e)); }
        }
        if (!this.code) throw new Error('Could not open a room. Try again.');
        const r = this.room.join(name, await hash(this.token));
        this.pid = r.pid;
        this.remember();
        this.pushViews(true);
        return this.code;
    }
    // TEST MODE: a private offline room with computer players; the round starts at once
    async test(name, role = 'villager', bots = 5) {
        this.T = offlineT; this.mode = 'test';
        this.name = name; this.testRole = role;
        await this.host(newCode(), null);
        const R = this.room;
        this.pid = R.join(name, await hash(this.token)).pid;
        for (let i = 0; i < bots; i++) R.s.players[R.join(BOT_NAMES[i % BOT_NAMES.length], 'bot' + i).pid].bot = true;
        this.testStart();
        R.s.test = true;          // only now: the auto-restart in flush() must not fire while the room is being set up
        return this.code;
    }
    testStart() {
        const R = this.room, s = R.s, A = (pid, m) => R.handle(pid, {type: 'act', ...m});
        const bots = Object.values(s.players).filter((p) => p.bot);
        if (s.phase !== 'lobby' || !bots.length) { this.restarting = false; return; }
        const emp = this.testRole === 'emperor' ? this.pid : bots[0].id;
        A(emp, {a: 'willing', on: true});
        A(this.pid, {a: 'appoint', target: emp});
        for (const p of Object.values(s.players)) A(p.id, {a: 'ready', on: true});
        A(emp, {a: 'start'});
        this.pushViews(true);
    }
    async join(code, name) {
        this.name = name;
        code = cleanCode(code);
        if (code.length !== 5) throw new Error('Room codes have 5 letters.');
        this.code = code;
        await this.connect();
        this.remember();
    }
    why(e) {
        return {'no-room': 'No room with that code. Check the code with your host.', timeout: 'Could not reach that room (timeout).', network: 'Network error: check your connection.',
            'browser-incompatible': 'This browser cannot do peer-to-peer connections.', 'server-error': 'The matchmaking server is not answering.'}[e] || `Connection failed (${e}).`;
    }
    // ----- client side -----
    connect() {
        return new Promise(async (ok, no) => {
            let conn;
            try { conn = await this.T.dial(this.code); } catch (e) { no(new Error(this.why(e))); return; }
            this.conn = conn;
            this.lastHeard = Date.now();
            conn.onmsg = (m) => {
                this.lastHeard = Date.now();
                if (m.type === 'welcome') { this.pid = m.pid; ok(); return; }
                if (m.type === 'reject') { conn.close(); this.conn = null; no(new Error(m.text)); return; }
                this.receive(m);
            };
            conn.onclose = () => { if (this.conn === conn) this.lost(); };
            conn.send({type: 'hello', name: this.name, token: this.token});
            this.startBeat();
        });
    }
    startBeat() {
        if (this.beat) return;
        this.beat = metronome(1000, () => {
            if (this.conn) {
                this.conn.send({type: 'ping'});
                if (Date.now() - this.lastHeard > 6000) this.lost();
            }
        });
    }
    receive(m) {
        if (m.type === 'view') { this.view = m.v; this.h.view(m.v); }
        else if (m.type === 'pos') this.h.pos(m.a, m.t);
        else if (m.type === 'snap') this.snap = m.snap;
        else if (m.type !== 'beat') this.h.msg(m);
    }
    async lost() {
        if (this.recovering) return;
        this.recovering = true;
        const c = this.conn;
        this.conn = null;
        try { c && c.close(); } catch {}
        this.h.status('Connection to the room lost. Reconnecting...', 'warn');
        const v = this.view, mine = v && v.players[this.pid];
        // am I next in line to run the room?
        const line = v ? Object.values(v.players).filter((p) => p.connected && p.id !== v.authority).sort((a, b) => a.order - b.order) : [];
        const successor = line[0] && line[0].id === this.pid && this.snap;
        for (let i = 0; i < 20; i++) {
            if (successor && i < 12) {
                try { await this.host(this.code, this.snap); const r = this.room.join(this.name, await hash(this.token)); this.pid = r.pid; this.recovering = false; this.h.status('You are now running this room.', 'good'); this.pushViews(true); return; } catch (e) { if (e !== 'taken') console.warn(e); }
            } else {
                try { await this.connect(); this.recovering = false; this.h.status('Reconnected.', 'good'); return; } catch (e) { if (/No room|timeout/.test(e.message) === false) { this.recovering = false; this.h.status(e.message, 'bad'); this.forget(); return; } }
            }
            await new Promise((r) => setTimeout(r, 1500));
        }
        this.recovering = false;
        mine && this.h.status('The room is gone: its host and every player left.', 'bad');
        this.forget();
        this.h.closed && this.h.closed();
    }
    send(m) {
        if (this.room) {
            this.room.handle(this.pid, m);
            this.flush();
        } else if (this.conn) this.conn.send(m);
    }
    // ----- authority side -----
    async host(code, snap) {
        this.clients = new Map();      // conn -> pid
        this.stopListen = await this.T.listen(code, (c) => this.accept(c));
        this.code = code;
        this.room = new Room(code, snap);
        this.room.s.authority = null;
        this.lastPos = 0; this.lastView = 0; this.lastSnap = 0; this.lastBeat = 0;
        let prev = performance.now();
        this.stopTick && this.stopTick();
        this.stopTick = metronome(TICK * 1000, () => {
            const t = performance.now(), dt = Math.min(0.5, (t - prev) / 1000);
            prev = t;
            this.room.tick(dt);
            this.flush();
        });
        if (this.beat) { this.beat(); this.beat = null; }
    }
    async accept(c) {
        let pid = null;
        c.onmsg = async (m) => {
            if (!pid) {
                if (m.type !== 'hello') return;
                const r = this.room.join(m.name, await hash(String(m.token)));
                if (r.error) { c.send({type: 'reject', error: r.error, text: r.text}); setTimeout(() => c.close(), 500); return; }
                pid = r.pid;
                for (const [oc, op] of this.clients) if (op === pid && oc !== c) { this.clients.delete(oc); try { oc.close(); } catch {} }   // a refreshed tab replaces its old link
                this.clients.set(c, pid);
                c.heard = Date.now();
                c.send({type: 'welcome', pid});
                this.pushViews(true);
                return;
            }
            c.heard = Date.now();
            if (m.type === 'ping') return;
            this.room.handle(pid, m);
        };
        c.onclose = () => {
            if (!this.clients.has(c)) return;
            this.clients.delete(c);
            if (![...this.clients.values()].includes(pid)) this.room.leave(pid);
            this.pushViews(true);
        };
    }
    flush() {
        const R = this.room;
        if (!R) return;
        const now = Date.now();
        // drop silent links (closed laptop, crashed tab)
        for (const [c, pid] of this.clients) if (now - c.heard > 8000) { try { c.close(); } catch {} c.onclose(); }
        for (const {to, m} of R.out) {
            if (to === '*' || to === this.pid) this.h.msg(m);
            for (const [c, pid] of this.clients) if (to === '*' || to === pid) c.send(m);
        }
        R.out.length = 0;
        if (R.s.test && R.s.phase === 'lobby' && !this.restarting) {      // test mode: Play Again starts the next round at once
            this.restarting = true;
            setTimeout(() => { this.restarting = false; this.testStart(); }, 300);
        }
        if (R.isDirty && now - this.lastView > 120 || now - this.lastView > 2000) this.pushViews();
        if (R.s.match && R.s.phase === 'match' && now - this.lastPos > 90) {
            this.lastPos = now;
            const M = R.s.match;
            const send = (pid) => {
                const a = M.actors[pid];
                let focus = a;
                if (a && a.kind === 'emperor' && a.watch && M.guards[a.watch]) focus = M.guards[a.watch];
                if (a && a.status !== 'alive' && a.focus && M.actors[a.focus]) focus = M.actors[a.focus];
                return {type: 'pos', t: M.t, a: R.positions(pid, focus)};
            };
            this.h.pos(send(this.pid).a, M.t);
            for (const [c, pid] of this.clients) c.send(send(pid));
        }
        if (now - this.lastSnap > 1000) {      // the next in line keeps a full snapshot to take over the room
            this.lastSnap = now;
            const line = Object.values(R.s.players).filter((p) => p.connected && p.id !== this.pid).sort((a, b) => a.order - b.order);
            const next = line[0] && [...this.clients].find(([, pid]) => pid === line[0].id);
            if (next) next[0].send({type: 'snap', snap: R.snapshot()});
        }
    }
    pushViews(force) {
        const R = this.room;
        if (!R) return;
        this.lastView = Date.now();
        R.isDirty = false;
        R.s.authority = this.pid;
        const mine = R.view(this.pid);
        mine.authority = this.pid;
        this.view = mine;
        this.h.view(JSON.parse(JSON.stringify(mine)));
        for (const [c, pid] of this.clients) { const v = R.view(pid); v.authority = this.pid; c.send({type: 'view', v}); }
    }
    leave() {
        this.forget();
        try { this.conn && this.conn.close(); } catch {}
        try { this.stopListen && this.stopListen(); } catch {}
        this.stopTick && this.stopTick();
        this.beat && this.beat();
    }
}
