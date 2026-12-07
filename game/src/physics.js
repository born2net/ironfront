// physics.js - the island rasterised into a fine grid: solid (walls, buildings), water, forest (blocks sight
// only), gates (solid while locked). Movement with sliding, line of sight, and A* paths on a coarse grid.
// Identical on the authority and every client.
import {EXTENT, WALLS, GATES, BUILDINGS, FORESTS, isWater} from './island.js';
import {RADIUS, GUARD} from './rules.js';

export const CELL = 0.5;
const W = Math.round(EXTENT.x * 2 / CELL), H = Math.round(EXTENT.z * 2 / CELL);
export const SOLID = 1, WATER = 2, FOREST = 4, GATE = 8;

export class Field {
    constructor() {
        this.f = new Uint8Array(W * H);
        this.gate = new Int8Array(W * H).fill(-1);
        this.locked = new Set();
        for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
            const x = -EXTENT.x + (i + 0.5) * CELL, z = -EXTENT.z + (j + 0.5) * CELL;
            if (isWater(x, z)) this.f[j * W + i] |= WATER;
        }
        for (const w of WALLS) this.box(Math.min(w.x1, w.x2) - 0.5, Math.min(w.z1, w.z2) - 0.5, Math.max(w.x1, w.x2) + 0.5, Math.max(w.z1, w.z2) + 0.5, SOLID);
        for (const b of BUILDINGS) this.box(b.x - b.w / 2, b.z - b.d / 2, b.x + b.w / 2, b.z + b.d / 2, SOLID);
        GATES.forEach((g, k) => {
            const x1 = Math.min(g.x1, g.x2) - 0.5, x2 = Math.max(g.x1, g.x2) + 0.5, z1 = Math.min(g.z1, g.z2) - 0.5, z2 = Math.max(g.z1, g.z2) + 0.5;
            this.each(x1, z1, x2, z2, (n) => { this.f[n] |= GATE; this.gate[n] = k; });
        });
        for (const f of FORESTS) this.each(f.x - f.r, f.z - f.r, f.x + f.r, f.z + f.r, (n, x, z) => {
            if ((x - f.x) ** 2 + (z - f.z) ** 2 < f.r * f.r) this.f[n] |= FOREST;
        });
        this.buildNav();
    }
    each(x1, z1, x2, z2, fn) {
        const i1 = Math.max(0, Math.floor((x1 + EXTENT.x) / CELL)), i2 = Math.min(W - 1, Math.floor((x2 + EXTENT.x) / CELL - 1e-6));
        const j1 = Math.max(0, Math.floor((z1 + EXTENT.z) / CELL)), j2 = Math.min(H - 1, Math.floor((z2 + EXTENT.z) / CELL - 1e-6));
        for (let j = j1; j <= j2; j++) for (let i = i1; i <= i2; i++) fn(j * W + i, -EXTENT.x + (i + 0.5) * CELL, -EXTENT.z + (j + 0.5) * CELL);
    }
    box(x1, z1, x2, z2, flag) { this.each(x1, z1, x2, z2, (n) => { this.f[n] |= flag; }); }
    idx(x, z) {
        const i = Math.floor((x + EXTENT.x) / CELL), j = Math.floor((z + EXTENT.z) / CELL);
        return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i;
    }
    flags(x, z) { const n = this.idx(x, z); return n < 0 ? SOLID | WATER : this.f[n]; }
    gateLocked(n) { return (this.f[n] & GATE) && this.locked.has(GATES[this.gate[n]].id); }
    // can a body stand here? (walls, buildings, water and locked gates block)
    blockedAt(x, z) {
        const n = this.idx(x, z);
        if (n < 0) return true;
        return (this.f[n] & (SOLID | WATER)) !== 0 || (this.f[n] & GATE && this.gateLocked(n));
    }
    free(x, z, r = RADIUS) {
        return !this.blockedAt(x, z) && !this.blockedAt(x + r, z) && !this.blockedAt(x - r, z) && !this.blockedAt(x, z + r) && !this.blockedAt(x, z - r)
            && !this.blockedAt(x + r * 0.7, z + r * 0.7) && !this.blockedAt(x - r * 0.7, z - r * 0.7) && !this.blockedAt(x + r * 0.7, z - r * 0.7) && !this.blockedAt(x - r * 0.7, z + r * 0.7);
    }
    // move a body by (dx, dz) with sliding along walls; sub-steps so fast movers cannot tunnel
    move(p, dx, dz, r = RADIUS) {
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
        dx /= steps; dz /= steps;
        for (let k = 0; k < steps; k++) {
            if (this.free(p.x + dx, p.z + dz, r)) { p.x += dx; p.z += dz; }
            else if (dx && this.free(p.x + dx, p.z, r)) p.x += dx;
            else if (dz && this.free(p.x, p.z + dz, r)) p.z += dz;
        }
    }
    // a reachable free spot near (x, z), never inside walls or water
    freeSpot(x, z, prefer = null) {
        if (prefer && this.free(prefer.x, prefer.z)) return {x: prefer.x, z: prefer.z};
        for (let r = 0; r < 12; r += 0.5) for (let a = 0; a < 16; a++) {
            const px = x + Math.cos(a * Math.PI / 8) * r, pz = z + Math.sin(a * Math.PI / 8) * r;
            if (this.free(px, pz, 0.6) && this.lineFree(x, z, px, pz)) return {x: px, z: pz};
        }
        return {x, z};
    }
    // straight walk possible? (used for path smoothing and "can I reach it through this doorway")
    lineFree(x1, z1, x2, z2, r = 0) {
        const d = Math.hypot(x2 - x1, z2 - z1), n = Math.ceil(d / 0.25);
        const ox = d ? -(z2 - z1) / d * r : 0, oz = d ? (x2 - x1) / d * r : 0;
        for (let k = 1; k <= n; k++) {
            const x = x1 + (x2 - x1) * k / n, z = z1 + (z2 - z1) * k / n;
            if (this.blockedAt(x, z)) return false;
            if (r && (this.blockedAt(x + ox, z + oz) || this.blockedAt(x - ox, z - oz))) return false;
        }
        return true;
    }
    // sight: walls/buildings/locked gates block; dense forest blocks after GUARD.foliage units
    sight(x1, z1, x2, z2) {
        const d = Math.hypot(x2 - x1, z2 - z1), n = Math.ceil(d / 0.5);
        let leaf = 0;
        for (let k = 1; k < n; k++) {
            const x = x1 + (x2 - x1) * k / n, z = z1 + (z2 - z1) * k / n, i = this.idx(x, z);
            if (i < 0) return false;
            const f = this.f[i];
            if (f & SOLID || (f & GATE && this.gateLocked(i))) return false;
            if (f & FOREST && k * 0.5 > 1.5) { leaf += d / n; if (leaf > GUARD.foliage) return false; }
        }
        return true;
    }
    // ---------- coarse navigation grid (2 units) ----------
    buildNav() {
        this.NS = 2; this.NW = Math.round(EXTENT.x * 2 / this.NS); this.NH = Math.round(EXTENT.z * 2 / this.NS);
        this.nav = new Uint8Array(this.NW * this.NH);      // 1 = blocked, 2 = gate
        for (let j = 0; j < this.NH; j++) for (let i = 0; i < this.NW; i++) {
            const cx = -EXTENT.x + (i + 0.5) * this.NS, cz = -EXTENT.z + (j + 0.5) * this.NS;
            let b = 0;
            for (const [ox, oz] of [[0, 0], [-0.6, 0], [0.6, 0], [0, -0.6], [0, 0.6]]) {
                const n = this.idx(cx + ox, cz + oz);
                if (n < 0 || this.f[n] & (SOLID | WATER)) b = 1;
                else if (this.f[n] & GATE && !b) b = 2;
            }
            this.nav[j * this.NW + i] = b;
        }
    }
    navBlocked(i, j) {
        if (i < 0 || j < 0 || i >= this.NW || j >= this.NH) return true;
        const v = this.nav[j * this.NW + i];
        if (v === 1) return true;
        if (v === 2) return this.blockedAt(-EXTENT.x + (i + 0.5) * this.NS, -EXTENT.z + (j + 0.5) * this.NS);
        return false;
    }
    // A* from (x1,z1) to (x2,z2): smoothed list of points, or null
    path(x1, z1, x2, z2, maxNodes = 20000) {
        const NS = this.NS, NW = this.NW;
        const ci = (x) => Math.floor((x + EXTENT.x) / NS), cj = (z) => Math.floor((z + EXTENT.z) / NS);
        let si = ci(x1), sj = cj(z1), ti = ci(x2), tj = cj(z2);
        const near = (i, j) => {
            if (!this.navBlocked(i, j)) return [i, j];
            for (let r = 1; r < 5; r++) for (let a = -r; a <= r; a++) for (const [di, dj] of [[a, -r], [a, r], [-r, a], [r, a]]) if (!this.navBlocked(i + di, j + dj)) return [i + di, j + dj];
            return null;
        };
        const s = near(si, sj), t = near(ti, tj);
        if (!s || !t) return null;
        [si, sj] = s; [ti, tj] = t;
        const start = sj * NW + si, goal = tj * NW + ti;
        const g = new Map([[start, 0]]), from = new Map(), open = [[0, start]], closed = new Set();
        const h = (n) => { const i = n % NW, j = (n / NW) | 0; const dx = Math.abs(i - ti), dz = Math.abs(j - tj); return Math.max(dx, dz) + 0.41 * Math.min(dx, dz); };
        let found = false, count = 0;
        while (open.length && count++ < maxNodes) {
            const [, cur] = heapPop(open);
            if (cur === goal) { found = true; break; }
            if (closed.has(cur)) continue;
            closed.add(cur);
            const i = cur % NW, j = (cur / NW) | 0;
            for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
                if (!di && !dj) continue;
                if (this.navBlocked(i + di, j + dj)) continue;
                if (di && dj && (this.navBlocked(i + di, j) || this.navBlocked(i, j + dj))) continue;
                const n = (j + dj) * NW + i + di, ng = g.get(cur) + (di && dj ? 1.414 : 1);
                if (ng < (g.get(n) ?? Infinity)) { g.set(n, ng); from.set(n, cur); heapPush(open, [ng + h(n), n]); }
            }
        }
        if (!found) return null;
        const pts = [];
        for (let n = goal; n !== undefined; n = from.get(n)) pts.push({x: -EXTENT.x + (n % NW + 0.5) * NS, z: -EXTENT.z + (((n / NW) | 0) + 0.5) * NS});
        pts.reverse();
        pts[pts.length - 1] = this.free(x2, z2) ? {x: x2, z: z2} : pts[pts.length - 1];
        // smoothing: skip points while the straight line stays walkable
        const out = [{x: x1, z: z1}];
        let k = 0;
        while (k < pts.length - 1) {
            let far = k + 1;
            for (let m = Math.min(pts.length - 1, k + 12); m > k + 1; m--) if (this.lineFree(out[out.length - 1].x, out[out.length - 1].z, pts[m].x, pts[m].z, RADIUS + 0.1)) { far = m; break; }
            out.push(pts[far]);
            k = far;
        }
        return out;
    }
}
function heapPush(h, v) {
    h.push(v);
    let i = h.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; }
}
function heapPop(h) {
    const top = h[0], last = h.pop();
    if (h.length) {
        h[0] = last;
        let i = 0;
        for (;;) {
            const l = 2 * i + 1, r = l + 1;
            let m = i;
            if (l < h.length && h[l][0] < h[m][0]) m = l;
            if (r < h.length && h[r][0] < h[m][0]) m = r;
            if (m === i) break;
            [h[m], h[i]] = [h[i], h[m]]; i = m;
        }
    }
    return top;
}

let shared = null;
export const field = () => shared || (shared = new Field());
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
