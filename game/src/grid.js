// Walkable grid (1 world unit per cell) and A* route finding.
// Two layers: soldiers fit through gaps a tank cannot, so every obstacle is stamped bigger for vehicles.
import {MAP, HALF, WATER, heightAt, slopeAt} from './terrain.js';

const SQRT2 = Math.SQRT2;

export class Grid {
    constructor() {
        this.n = MAP;
        this.foot = new Uint8Array(this.n * this.n);   // 1 = soldiers cannot stand here
        this.veh = new Uint8Array(this.n * this.n);    // 1 = vehicles cannot stand here
        for (let cz = 0; cz < this.n; cz++) {
            for (let cx = 0; cx < this.n; cx++) {
                const [x, z] = this.center(cx, cz);
                const h = heightAt(x, z), s = slopeAt(x, z);
                const i = cz * this.n + cx;
                if (h < WATER + 0.12 || s > 0.55) this.foot[i] = 1;
                if (h < WATER + 0.12 || s > 0.32) this.veh[i] = 1;
                // the outermost ring is never walkable
                if (cx < 2 || cz < 2 || cx > this.n - 3 || cz > this.n - 3) this.foot[i] = this.veh[i] = 1;
            }
        }
    }
    cell(x, z) { return [Math.floor(x + HALF), Math.floor(z + HALF)]; }
    center(cx, cz) { return [cx - HALF + 0.5, cz - HALF + 0.5]; }
    inside(cx, cz) { return cx >= 0 && cz >= 0 && cx < this.n && cz < this.n; }
    layer(vehicle) { return vehicle ? this.veh : this.foot; }
    blocked(cx, cz, vehicle) { return !this.inside(cx, cz) || this.layer(vehicle)[cz * this.n + cx] === 1; }
    blockedAt(x, z, vehicle) { const [cx, cz] = this.cell(x, z); return this.blocked(cx, cz, vehicle); }

    /** an obstacle of radius r at (x, z); vehicles keep an extra margin */
    stamp(x, z, r) {
        const R = r + 1.0;
        for (let cz = Math.floor(z - R + HALF); cz <= Math.floor(z + R + HALF); cz++) {
            for (let cx = Math.floor(x - R + HALF); cx <= Math.floor(x + R + HALF); cx++) {
                if (!this.inside(cx, cz)) continue;
                const [px, pz] = this.center(cx, cz);
                const d = Math.hypot(px - x, pz - z);
                if (d < r + 0.3) this.foot[cz * this.n + cx] = 1;
                if (d < R) this.veh[cz * this.n + cx] = 1;
            }
        }
    }

    /** the free cell nearest to (cx, cz), searching outwards */
    nearestFree(cx, cz, vehicle) {
        if (!this.blocked(cx, cz, vehicle)) return [cx, cz];
        for (let r = 1; r < 30; r++) {
            let best = null, bd = Infinity;
            for (let dz = -r; dz <= r; dz++) {
                for (let dx = -r; dx <= r; dx++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
                    if (this.blocked(cx + dx, cz + dz, vehicle)) continue;
                    const d = dx * dx + dz * dz;
                    if (d < bd) { bd = d; best = [cx + dx, cz + dz]; }
                }
            }
            if (best) return best;
        }
        return null;
    }

    /** true when a straight line between two points crosses no blocked cell */
    lineFree(x0, z0, x1, z1, vehicle) {
        const len = Math.hypot(x1 - x0, z1 - z0), steps = Math.ceil(len / 0.25);
        for (let i = 1; i <= steps; i++) {
            const t = i / steps;
            if (this.blockedAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, vehicle)) return false;
        }
        return true;
    }

    /** cells reachable from (cx, cz), nearest first: where a group can spread out around a target */
    freeAround(cx, cz, vehicle, max = 400) {
        const out = [], seen = new Set([cz * this.n + cx]), q = [[cx, cz]];
        while (q.length && out.length < max) {
            const [x, z] = q.shift();
            out.push([x, z]);
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
                const nx = x + dx, nz = z + dz, k = nz * this.n + nx;
                if (seen.has(k) || this.blocked(nx, nz, vehicle)) continue;
                seen.add(k);
                q.push([nx, nz]);
            }
        }
        return out;
    }

    /** A* from world point to world point; returns smoothed world waypoints [[x, z], ...] or null */
    findPath(sx, sz, tx, tz, vehicle) {
        const n = this.n;
        let [scx, scz] = this.cell(sx, sz);
        const goal = this.nearestFree(...this.cell(tx, tz), vehicle);
        if (!goal) return null;
        const [gcx, gcz] = goal;
        if (this.blocked(scx, scz, vehicle)) {   // standing just inside an obstacle's margin: leave from the nearest free cell
            const f = this.nearestFree(scx, scz, vehicle);
            if (!f) return null;
            [scx, scz] = f;
        }
        const start = scz * n + scx, end = gcz * n + gcx;
        const g = new Float32Array(n * n).fill(Infinity);
        const from = new Int32Array(n * n).fill(-1);
        const closed = new Uint8Array(n * n);
        const heap = new Heap();
        const hfn = (i) => {
            const dx = Math.abs((i % n) - gcx), dz = Math.abs(Math.floor(i / n) - gcz);
            return (dx + dz) + (SQRT2 - 2) * Math.min(dx, dz);
        };
        g[start] = 0;
        heap.push(start, hfn(start));
        let found = false, iter = 0;
        while (heap.size && iter++ < 20000) {
            const cur = heap.pop();
            if (cur === end) { found = true; break; }
            if (closed[cur]) continue;
            closed[cur] = 1;
            const cx = cur % n, cz = Math.floor(cur / n);
            for (let dz = -1; dz <= 1; dz++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (!dx && !dz) continue;
                    const nx = cx + dx, nz = cz + dz;
                    if (this.blocked(nx, nz, vehicle)) continue;
                    if (dx && dz && (this.blocked(cx + dx, cz, vehicle) || this.blocked(cx, cz + dz, vehicle))) continue; // no corner cutting
                    const ni = nz * n + nx;
                    if (closed[ni]) continue;
                    const ng = g[cur] + (dx && dz ? SQRT2 : 1);
                    if (ng < g[ni]) {
                        g[ni] = ng;
                        from[ni] = cur;
                        heap.push(ni, ng + hfn(ni) * 1.001);
                    }
                }
            }
        }
        if (!found) return null;
        const cells = [];
        for (let i = end; i !== -1; i = from[i]) cells.push(this.center(i % n, Math.floor(i / n)));
        cells.reverse();
        // the exact point asked for when it is free, else the centre of the nearest free cell
        if (!this.blockedAt(tx, tz, vehicle)) cells[cells.length - 1] = [tx, tz];
        cells[0] = [sx, sz];
        // string pulling: skip every waypoint that can be seen past
        const out = [];
        let a = 0;
        while (a < cells.length - 1) {
            let b = cells.length - 1;
            while (b > a + 1 && !this.lineFree(cells[a][0], cells[a][1], cells[b][0], cells[b][1], vehicle)) b--;
            out.push(cells[b]);
            a = b;
        }
        return out;
    }
}

class Heap {
    constructor() { this.items = []; this.keys = []; }
    get size() { return this.items.length; }
    push(item, key) {
        const it = this.items, k = this.keys;
        let i = it.length;
        it.push(item); k.push(key);
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (k[p] <= key) break;
            it[i] = it[p]; k[i] = k[p];
            i = p;
        }
        it[i] = item; k[i] = key;
    }
    pop() {
        const it = this.items, k = this.keys;
        const top = it[0], lastI = it.pop(), lastK = k.pop();
        if (it.length) {
            let i = 0;
            const len = it.length;
            for (;;) {
                let c = 2 * i + 1;
                if (c >= len) break;
                if (c + 1 < len && k[c + 1] < k[c]) c++;
                if (k[c] >= lastK) break;
                it[i] = it[c]; k[i] = k[c];
                i = c;
            }
            it[i] = lastI; k[i] = lastK;
        }
        return top;
    }
}
