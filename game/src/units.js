// Units (tanks, soldiers, harvesters) and props (barrels, crates, buildings). Every unit and building belongs to a
// team ('player' or 'enemy'; barrels and crates to none). A unit follows a path, turns before it drives (vehicles)
// or on the spot (soldiers), leans with the ground and keeps apart from others. It fights: an order to attack, an
// enemy that comes near while it stands, one met on an attack-move, or one that shoots it; a tank also fires its
// turret on the move. A harvester mines flux and carries it to its team's refinery.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
export const wrap = (a) => {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
};
/** two things on different teams (barrels and crates have none, so nobody fights them unless told to) */
export const hostile = (a, b) => !!(a && b && a.team && b.team && a.team !== b.team);
/** tell the world something of a team was hit by the other side (for alarms) */
const w_hit = (t, from) => { if (from && t.world.onHit && hostile(t, from)) t.world.onHit(t, from); return false; };
const barColor = (f) => (f > 0.5 ? 0x39e639 : f > 0.25 ? 0xffd23a : 0xff3b30);
const HARVEST_LOAD = 500;   // flux a harvester carries per trip
/** the colour of a team's lasers and plasma */
export const FIRE = {player: 0x5fe3ff, enemy: 0xff5a36};
const fireOf = (team) => FIRE[team] ?? 0xffe07a;

/** the corner brackets drawn over a selected unit, in the classic style */
function bracketTexture() {
    const s = 128, c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    g.strokeStyle = '#ffffff';
    g.lineWidth = 5;
    g.shadowColor = 'rgba(0,0,0,0.8)';
    g.shadowBlur = 3;
    const m = 14, L = 26;
    for (const [x, y, dx, dy] of [[m, m, 1, 1], [s - m, m, -1, 1], [m, s - m, 1, -1], [s - m, s - m, -1, -1]]) {
        g.beginPath();
        g.moveTo(x, y + dy * L); g.lineTo(x, y); g.lineTo(x + dx * L, y);
        g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}
let BRACKET = null;
const HEALTH_GEO = new THREE.PlaneGeometry(1, 1);

/** a health bar that always faces the camera: {group, fill, width} */
function makeBar(scene, width, height, order) {
    const group = new THREE.Group();
    const back = new THREE.Mesh(HEALTH_GEO, new THREE.MeshBasicMaterial({color: 0x000000, depthTest: false, transparent: true, opacity: 0.7}));
    back.scale.set(width + 0.12, height * 1.6, 1);
    const fill = new THREE.Mesh(HEALTH_GEO, new THREE.MeshBasicMaterial({color: 0x39e639, depthTest: false, toneMapped: false, transparent: true}));
    fill.scale.set(width, height, 1);
    fill.position.z = 0.001;
    back.renderOrder = order; fill.renderOrder = order + 1;
    group.add(back, fill);
    scene.add(group);
    return {group, fill, width};
}
function setBar(bar, f) {
    f = Math.max(0, Math.min(1, f));
    bar.fill.scale.x = bar.width * Math.max(0.001, f);
    bar.fill.position.x = -bar.width * (1 - f) / 2;
    bar.fill.material.color.setHex(barColor(f));
}
/** burnt look for a wreck or a ruin: darkened copies of its materials */
function burn(obj, shroud) {
    obj.traverse((m) => {
        if (!m.isMesh) return;
        m.material = m.material.clone();
        m.material.color.multiplyScalar(0.28);
    });
    if (shroud) shroud.patchObject(obj);
}

export class Unit {
    /**
     * @param world {scene, camera, grid, heightAt, normalAt, fx, sfx, units, props, ores, shroud, game, later, volumeAt}
     * @param def   {kind, name, hp, radius, speed, turn, range, reload, damage, size, sight, build(team)}
     */
    constructor(world, def, x, z, heading = 0, team = 'player') {
        this.world = world;
        this.def = def;
        this.kind = def.kind;
        this.team = team;
        this.vehicle = def.kind !== 'soldier';
        this.harvester = def.kind === 'harvester';
        this.walker = !!def.anims;   // animated by clips: idle, run, shoot, death (riflemen, the mech)
        this.weapon = def.weapon || (this.vehicle ? 'cannon' : 'rifle');
        const b = def.build(team);
        this.obj = b.object;
        this.mixer = b.mixer;
        this.actions = b.actions;
        this.turret = b.turret;
        this.turretRest = b.turret ? b.turret.quaternion.clone() : null;
        this.turretYaw = 0;
        this.height = b.height;
        this.radius = def.radius;
        this.hp = this.maxHp = def.hp;
        this.dead = false;
        this.pos = new THREE.Vector3(x, world.heightAt(x, z), z);
        this.heading = heading;
        this.speed = 0;
        this.path = [];
        this.attack = null;      // what it is fighting
        this.autoAttack = false; // picked by itself (it gives up a chase that leads too far)
        this.amove = null;       // attack-move: where it is going, fighting what it meets on the way
        this.opp = null;         // a tank on the move: what its turret shoots at
        this.cool = Math.random() * 0.5;
        this.burst = 0;
        this.repath = 0;
        this.scanT = Math.random() * 0.4;
        this.dustT = 0;
        this.recoil = 0;
        this.current = null;
        this.selected = false;
        // harvester
        this.cargo = 0;
        this.hstate = 'seek';
        this.htimer = 0;
        this.oreT = null;
        this.manual = false;
        if (def.jitter && team === 'enemy') {   // Swarm robots come off the line in slightly different sizes
            const k = 1 + (Math.random() * 2 - 1) * def.jitter;
            this.obj.scale.multiplyScalar(k);
            this.height *= k;
        }
        this.stepT = 0;
        this.obj.position.copy(this.pos);
        world.scene.add(this.obj);
        if (world.shroud) world.shroud.patchObject(this.obj);
        // selection brackets + health bar, drawn over everything
        BRACKET = BRACKET || bracketTexture();
        this.bracket = new THREE.Sprite(new THREE.SpriteMaterial({map: BRACKET, depthTest: false, transparent: true}));
        this.bracket.renderOrder = 20;
        const bs = def.size;
        this.bracket.scale.set(bs, bs, 1);
        this.bracket.visible = false;
        world.scene.add(this.bracket);
        this.bar = makeBar(world.scene, bs * 0.6, bs * 0.05, 21);
        this.bar.group.visible = false;
        this.play(this.walker ? def.anims.idle : null);
        this.orient(1);
    }

    get aimY() { return this.height * 0.5; }

    setSelected(on) {
        this.selected = on;
        this.bracket.visible = on;
    }

    /** go to a point; keepAttack leaves an attack order in place (closing in on a target) */
    goTo(x, z, keepAttack = false) {
        if (!keepAttack) { this.attack = null; this.amove = null; }
        const p = this.world.grid.findPath(this.pos.x, this.pos.z, x, z, this.vehicle);
        this.path = p || [];
        return !!p;
    }
    /** a move order from the player: go there, and do not stop to fight */
    command(x, z) {
        this.goTo(x, z);
        this.autoAttack = false;
        if (this.harvester) this.manual = true;   // back to work when it gets there
    }
    /** go there, fighting whatever it meets on the way */
    attackMove(x, z) {
        this.goTo(x, z);
        this.amove = [x, z];
    }
    attackTarget(t, auto = false) {
        if (!this.def.range || t === this) return;
        this.attack = t;
        this.autoAttack = auto;
        this.path = [];
        this.repath = 0;
    }
    attackProp(t) { this.attackTarget(t); }
    stop() { this.path = []; this.attack = null; this.amove = null; if (this.harvester) this.manual = true; }

    damage(n, from = null) {
        if (this.dead) return;
        this.hp -= n * vs(from, this);
        w_hit(this, from);
        if (this.hp <= 0) { this.hp = 0; this.die(); return; }
        // shot at while standing about: shoot back
        if (from && !from.dead && from.pos && hostile(this, from) && this.def.range && !this.attack && !this.path.length) this.attackTarget(from, true);
    }

    die() {
        const w = this.world;
        this.dead = true;
        const i = w.units.indexOf(this);
        if (i >= 0) w.units.splice(i, 1);
        this.selected = false;
        w.scene.remove(this.bracket, this.bar.group);
        const vol = w.volumeAt(this.pos);
        if (this.vehicle) {
            const big = this.def.boss ? 2.6 : this.walker ? 1.3 : 1.0;
            w.fx.explosion(this.pos.clone().setY(this.pos.y + 0.6 * big), big);
            w.sfx.explosion(this.def.boss ? 2.4 : 1, vol);
            w.fx.shake = Math.max(w.fx.shake, (this.def.boss ? 1.6 : 0.35) * vol);
            burn(this.obj, w.shroud);
            this.wreckT = this.def.boss ? 20 : 12;
            if (this.walker) w.sfx.robotDeath(vol, true);
        } else w.sfx.robotDeath(vol, false);
        // a brute breaks open and its skitters keep coming
        if (this.def.split && w.game && !this.blasted) {
            const goal = this.attack && !this.attack.dead ? this.attack.pos : this.amove ? {x: this.amove[0], z: this.amove[1]} : null;
            this.def.split.forEach((key, n) => {
                const a = n * Math.PI + Math.random();
                const x = this.pos.x + Math.cos(a) * 1.2, z = this.pos.z + Math.sin(a) * 1.2;
                w.later(0.25, () => {
                    const u = w.game.make.unit(this.team, key, {exit: {x, z}, rally: {x, z: z + 1}});
                    if (goal) u.attackMove(goal.x, goal.z);
                    w.fx.sparks(u.pos.clone().setY(u.pos.y + 0.5), 0xff7a40);
                });
            });
        }
        if (this.walker) {   // the death clip, held on its last frame
            const a = this.actions[this.def.anims.death];
            if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
            this.play(this.def.anims.death, 0.1);
            if (!this.vehicle) this.wreckT = 5;
        } else if (this.mixer) this.mixer.stopAllAction();
        w.corpses.push(this);
        if (w.onDeath) w.onDeath(this);
    }
    /** a wreck smokes, then sinks away; returns false when it is gone */
    updateCorpse(dt) {
        const w = this.world;
        this.wreckT -= dt;
        if (this.mixer && this.walker) this.mixer.update(dt);
        if (this.vehicle && this.wreckT > 7 && Math.random() < dt * 6) {
            w.fx.spawn({tex: w.fx.tex.smoke, add: false, pos: this.pos.clone().setY(this.pos.y + this.height * 0.8), vel: new THREE.Vector3(0.4, 1.8, 0.1),
                life: 2.2, size: [0.8, 2.6], alpha: [0.6, 0], color: 0x1c1c1c, color2: 0x555555, drag: 0.5});
        }
        if (this.wreckT < 1.5) this.obj.position.y -= dt * (this.vehicle ? 0.9 : 0.5);
        if (this.wreckT <= 0) { w.scene.remove(this.obj); return false; }
        return true;
    }

    play(name, fade = 0.2) {
        if (!this.mixer) return;
        if (this.current === name) return;
        const next = name && this.actions[name];
        const prev = this.current && this.actions[this.current];
        if (prev) prev.fadeOut(fade);
        if (next) next.reset().setEffectiveWeight(1).fadeIn(fade).play();
        this.current = name;
    }

    aimDir() { return this.turret ? this.heading + this.turretYaw : this.heading; }
    distTo(t) { return Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z) - t.radius; }

    /** the best enemy within range + extra: armed units first, then guns, then buildings */
    findTarget(extra) {
        const w = this.world, reach = this.def.range + extra;
        let best = null, bd = Infinity;
        const consider = (t, bias) => {
            if (t.dead || !hostile(this, t)) return;
            const d = this.distTo(t);
            if (d > reach) return;
            if (d + bias < bd) { bd = d + bias; best = t; }
        };
        for (const u of w.units) consider(u, u.harvester ? 5 : 0);
        for (const p of w.props) if (p.team) consider(p, p.turret ? 2 : 9);
        return best;
    }

    update(dt) {
        if (this.dead) return;
        const w = this.world, d = this.def;
        this.cool -= dt;
        this.repath -= dt;
        let firing = false;
        if (this.harvester) this.harvest(dt);

        // ---- choosing what to fight ----
        if (this.attack && this.attack.dead) {
            this.attack = null;
            this.path = [];
            if (this.amove) this.goTo(this.amove[0], this.amove[1], true);
        }
        if (d.range && !this.attack && (this.scanT -= dt) <= 0) {
            this.scanT = 0.35;
            const idle = !this.path.length;
            let t = null;
            if (idle) t = this.findTarget(this.team === 'enemy' ? 12 : 8);   // standing still: spot it and close in
            else if (this.amove) t = this.findTarget(3);
            if (t) this.attackTarget(t, true);
            this.opp = !t && !idle && this.turret ? this.findTarget(0) : null;
        }

        if (this.attack) {
            const t = this.attack;
            const dist = this.distTo(t);
            if (this.autoAttack && dist > d.range + 18) {   // do not chase it across the map
                this.attack = null;
                if (this.amove) this.goTo(this.amove[0], this.amove[1], true); else this.path = [];
            } else if (dist > d.range) {
                if (this.repath <= 0) { this.goTo(t.pos.x, t.pos.z, true); this.repath = 1.2; }
            } else {
                this.path = [];
                firing = this.aim(t, dt, false);
            }
        } else if (this.opp && !this.opp.dead && this.distTo(this.opp) <= d.range) {
            this.aim(this.opp, dt, true);   // the turret fights while the tracks keep going
        } else if (this.turret) {   // no target: the turret swings back to the front
            this.turretYaw += Math.max(-d.turretTurn * dt, Math.min(d.turretTurn * dt, -this.turretYaw));
        }

        // ---- movement along the path ----
        const before = _v2.copy(this.pos);
        let turning = 0;
        if (this.path.length) {
            const [wx, wz] = this.path[0];
            const dx = wx - this.pos.x, dz = wz - this.pos.z, dist = Math.hypot(dx, dz);
            const last = this.path.length === 1;
            if (dist < (last ? 0.12 : 0.7)) {
                this.path.shift();
            } else {
                const want = Math.atan2(dx, dz), diff = wrap(want - this.heading);
                const step = d.turn * dt;
                this.heading = wrap(this.heading + Math.max(-step, Math.min(step, diff)));
                turning = Math.abs(diff) > 0.05 ? Math.sign(diff) : 0;
                // a tracked or wheeled vehicle turns before it drives; a walker slows a little in a sharp turn
                const facing = this.vehicle && !this.walker ? (Math.abs(diff) > 0.6 ? 0 : 1 - Math.abs(diff) / 0.9) : (Math.abs(diff) > 1.4 ? 0.3 : 1);
                const brake = last ? Math.min(1, dist / (this.vehicle ? 2.2 : 0.8)) : 1;
                const target = d.speed * facing * Math.max(0.2, brake);
                this.speed += (target - this.speed) * Math.min(1, dt * (this.vehicle ? 2.2 : 9));
                const move = Math.min(dist, this.speed * dt);
                this.pos.x += Math.sin(this.heading) * move;
                this.pos.z += Math.cos(this.heading) * move;
            }
        } else {
            this.speed *= Math.max(0, 1 - dt * 8);
        }

        // ---- keep apart from other units and from props ----
        for (const o of w.units) {
            if (o === this) continue;
            const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, min = d.radius + o.def.radius;
            const d2 = dx * dx + dz * dz;
            if (d2 < min * min && d2 > 1e-6) {
                const dd = Math.sqrt(d2);
                // a soldier steps aside for a vehicle
                let share = 0.5;
                if (!this.vehicle && o.vehicle) share = 0.9;
                else if (this.vehicle && !o.vehicle) share = 0.1;
                this.pos.x += dx / dd * (min - dd) * share * Math.min(1, dt * 10);
                this.pos.z += dz / dd * (min - dd) * share * Math.min(1, dt * 10);
            }
        }
        for (const p of w.props) {
            if (p.dead && !p.building) continue;   // a ruin still stands in the way
            const dx = this.pos.x - p.pos.x, dz = this.pos.z - p.pos.z, min = d.radius + p.radius;
            const d2 = dx * dx + dz * dz;
            if (d2 < min * min && d2 > 1e-6) {
                const dd = Math.sqrt(d2);
                this.pos.x += dx / dd * (min - dd);
                this.pos.z += dz / dd * (min - dd);
            }
        }
        // never pushed into water, cliffs or trees
        if (w.grid.blockedAt(this.pos.x, this.pos.z, this.vehicle) && !w.grid.blockedAt(before.x, before.z, this.vehicle)) {
            this.pos.x = before.x;
            this.pos.z = before.z;
        }
        this.pos.y = w.heightAt(this.pos.x, this.pos.z);

        this.orient(dt);
        this.animate(dt, turning, firing);
    }

    /** turn gun (or body) toward the target and fire when lined up; turretOnly: the body keeps its course.
     *  Returns true while a soldier is shooting (for the animation). */
    aim(t, dt, turretOnly) {
        const d = this.def;
        const want = Math.atan2(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
        if (this.turret) {
            const diff = wrap(want - this.heading - this.turretYaw);
            this.turretYaw = wrap(this.turretYaw + Math.max(-d.turretTurn * dt, Math.min(d.turretTurn * dt, diff)));
        } else if (!turretOnly) {
            const diff = wrap(want - this.heading);
            this.heading = wrap(this.heading + Math.max(-d.turn * dt, Math.min(d.turn * dt, diff)));
        }
        const err = Math.abs(wrap(want - this.aimDir()));
        if (err > 0.08) return false;
        if (this.cool <= 0) this.fire(t);
        return this.walker;
    }

    fire(target) {
        const w = this.world, d = this.def, color = fireOf(this.team);
        let tx = target.pos.x, tz = target.pos.z;
        if (target.building) {   // a building is hit on the wall that faces the shooter, not in its middle
            const dx = this.pos.x - tx, dz = this.pos.z - tz, l = Math.hypot(dx, dz) || 1, k = target.radius * 0.75;
            tx += dx / l * k; tz += dz / l * k;
        }
        const dir = _v.set(Math.sin(this.aimDir()), 0, Math.cos(this.aimDir()));
        const vol = w.volumeAt(this.pos);
        if (w.music && vol > 0.3) w.music.battle(0.025 * vol);
        if (this.weapon === 'blast') {
            // a skitter: one bright blast where it stands, hurting everything of the other side close by
            const at = this.pos.clone().setY(this.pos.y + 0.4);
            w.fx.explosion(at, 0.9);
            w.sfx.explosion(0.9, vol);
            w.fx.shake = Math.max(w.fx.shake, 0.3 * vol);
            for (const t of [...w.units, ...w.props]) {
                if (t.dead || !hostile(this, t)) continue;
                const dd = Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z) - t.radius;
                if (dd < 2.8) t.damage(d.damage * (1 - Math.max(0, dd) / 4), this);
            }
            this.blasted = true;
            this.die();
            this.obj.visible = false;
            return;
        }
        if (this.weapon === 'punch') {
            // a brute's fist: no shot, just a heavy blow and sparks
            const at = new THREE.Vector3(tx, w.heightAt(tx, tz) + Math.min(1.2, target.aimY), tz);
            w.fx.impact(at);
            w.fx.sparks(at, 0xffb060);
            w.sfx.punch(vol);
            w.fx.shake = Math.max(w.fx.shake, 0.12 * vol);
            if (!target.dead) target.damage(d.damage, this);
            this.cool = d.reload;
            return;
        }
        if (this.weapon === 'ap') {
            // the railgun: an instant beam, armour piercing, no blast
            const muzzle = this.pos.clone().addScaledVector(dir, d.muzzle).add(new THREE.Vector3(0, this.height * (d.muzzleY ?? 0.62), 0));
            const at = new THREE.Vector3(tx, w.heightAt(tx, tz) + target.aimY, tz);
            w.fx.beam(muzzle, at, this.team === 'enemy' ? 0xff7a5a : 0x9ff6ff);
            w.fx.impact(at);
            w.sfx.rail(vol);
            this.recoil = 1;
            if (!target.dead) target.damage(d.damage, this);
            this.cool = d.reload;
        } else if (this.weapon === 'cannon') {
            const muzzle = this.pos.clone().addScaledVector(dir, d.muzzle).add(new THREE.Vector3(0, this.height * (d.muzzleY ?? 0.62), 0));
            const aimAt = new THREE.Vector3(tx + (Math.random() - 0.5) * 0.4, w.heightAt(tx, tz) + target.aimY, tz + (Math.random() - 0.5) * 0.4);
            w.fx.muzzle(muzzle, dir.clone(), true, color);
            w.sfx.plasma(vol);
            this.recoil = 1;
            const big = d.splash || 1;
            w.fx.shell(muzzle, aimAt, 42, (at) => {
                w.fx.explosion(at, 0.45 * big);
                w.sfx.explosion(0.5 * big, w.volumeAt(at) * 0.6);
                if (!target.dead) target.damage(d.damage, this);
                splash(w, at, this, target, d.damage * 0.4, 1.6 * big);
            }, color);
            // a barrage: a few shells in quick succession, then the long reload
            this.burst++;
            if (d.burst && this.burst < d.burst) this.cool = 0.35; else { this.burst = 0; this.cool = d.reload; }
        } else {
            // pulse rifles and rover lasers fire bursts of bolts
            const mg = this.weapon === 'mg';
            const muzzle = this.pos.clone().addScaledVector(dir, d.muzzle ?? 0.45).add(new THREE.Vector3(0, this.height * (d.muzzleY ?? 0.62), 0));
            const hit = new THREE.Vector3(tx + (Math.random() - 0.5) * 0.8, w.heightAt(tx, tz) + target.aimY - 0.2 + Math.random() * 0.6, tz + (Math.random() - 0.5) * 0.8);
            w.fx.muzzle(muzzle, dir.clone(), false, color);
            w.fx.bolt(muzzle, hit, color);
            w.later(hit.distanceTo(muzzle) / 70, () => w.fx.impact(hit));
            w.sfx.laser(vol * (mg ? 1 : 0.8), this.team === 'enemy');
            if (!target.dead) target.damage(d.damage, this);
            this.burst++;
            if (this.burst >= (d.burst ?? 5)) { this.burst = 0; this.cool = d.reload; } else this.cool = mg ? 0.08 : 0.11;
        }
    }

    /** a harvester: find flux, mine a load, carry it to the nearest refinery, repeat */
    harvest(dt) {
        const w = this.world;
        if (this.manual) {   // the player sent it somewhere: it goes, then gets back to work
            if (this.path.length) return;
            this.manual = false;
            this.hstate = this.cargo >= HARVEST_LOAD ? 'return' : 'seek';
            this.oreT = null;
        }
        let refinery = null, rd = Infinity;
        for (const p of w.props) {
            if (p.dead || p.team !== this.team || p.role !== 'refinery') continue;
            const dd = Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z);
            if (dd < rd) { rd = dd; refinery = p; }
        }
        if (this.hstate === 'seek') {
            if (this.cargo >= HARVEST_LOAD) { this.hstate = 'return'; return; }
            if (!this.oreT || this.oreT.amount <= 0) {
                this.oreT = null;
                let bd = Infinity;
                for (const o of w.ores) {
                    if (o.amount <= 0) continue;
                    const dd = Math.hypot(o.pos.x - this.pos.x, o.pos.z - this.pos.z);
                    if (dd < bd) { bd = dd; this.oreT = o; }
                }
                if (!this.oreT) { if (this.cargo > 0) this.hstate = 'return'; return; }
                this.goTo(this.oreT.pos.x, this.oreT.pos.z, true);
                this.repath = 3;
            }
            const dd = Math.hypot(this.oreT.pos.x - this.pos.x, this.oreT.pos.z - this.pos.z);
            if (dd < 2.4) { this.hstate = 'mine'; this.htimer = 0; this.path = []; }
            else if (!this.path.length && this.repath <= 0) { this.goTo(this.oreT.pos.x, this.oreT.pos.z, true); this.repath = 3; }
        } else if (this.hstate === 'mine') {
            const o = this.oreT;
            if (!o || o.amount <= 0) { this.hstate = 'seek'; this.oreT = null; return; }
            this.htimer += dt;
            if (Math.random() < dt * 8) {
                const p = o.pos.clone();
                p.y += 0.3;
                w.fx.dust(p, 0.6);
                w.fx.sparks(p, 0x7ff2ff);
                w.sfx.harvest(w.volumeAt(this.pos) * 0.7);
            }
            if (this.htimer >= 0.8) {
                this.htimer = 0;
                const take = Math.min(50, o.amount, HARVEST_LOAD - this.cargo);
                o.amount -= take;
                this.cargo += take;
                o.obj.scale.setScalar(o.scale * (0.35 + 0.65 * o.amount / o.full));
                if (o.amount <= 0) { w.scene.remove(o.obj); this.oreT = null; }
                if (this.cargo >= HARVEST_LOAD) this.hstate = 'return';
                else if (o.amount <= 0) this.hstate = 'seek';
            }
        } else if (this.hstate === 'return') {
            if (!refinery) { this.path = []; return; }   // nowhere to take it
            const dock = refinery.dock;
            if (Math.hypot(dock.x - this.pos.x, dock.z - this.pos.z) < 2.2) { this.hstate = 'unload'; this.htimer = 0; this.path = []; }
            else if (!this.path.length && this.repath <= 0) { this.goTo(dock.x, dock.z, true); this.repath = 2; }
        } else if (this.hstate === 'unload') {
            this.htimer += dt;
            if (!refinery) { this.hstate = 'return'; return; }
            if (this.htimer >= 1.6) {
                if (w.game) w.game.earn(this.team, this.cargo, refinery);
                this.cargo = 0;
                this.hstate = 'seek';
            }
        }
    }

    orient(dt) {
        const w = this.world;
        // facing; vehicles also lean with the slope under them
        _q.setFromAxisAngle(UP, this.heading);
        if (this.vehicle) {
            const n = w.normalAt(this.pos.x, this.pos.z, _v.set(0, 1, 0));
            _q2.setFromUnitVectors(UP, n).multiply(_q);
            this.obj.quaternion.slerp(_q2, Math.min(1, dt * 8));
        } else {
            this.obj.quaternion.copy(_q);
        }
        this.recoil = Math.max(0, this.recoil - dt * 4);
        const kick = this.recoil * this.recoil * 0.25;
        this.obj.position.set(this.pos.x - Math.sin(this.aimDir()) * kick, this.pos.y, this.pos.z - Math.cos(this.aimDir()) * kick);
        // turret: a turn about the world's up, given in the turret parent's own frame
        if (this.turret) {
            this.obj.updateMatrixWorld(true);
            this.turret.parent.getWorldQuaternion(_q2);
            const axis = _v.copy(UP).applyQuaternion(_q2.invert());
            this.turret.quaternion.setFromAxisAngle(axis, this.turretYaw).multiply(this.turretRest);
        }
        // brackets and bar float above the unit; the bar shows when selected, or when hurt and in sight
        const top = this.pos.y + this.height * 0.55;
        this.bracket.position.set(this.pos.x, top, this.pos.z);
        const f = this.hp / this.maxHp;
        const seen = !w.shroud || w.shroud.seen(this.pos.x, this.pos.z);
        this.bar.group.visible = this.selected || (f < 1 && seen);
        if (this.bar.group.visible) {
            setBar(this.bar, f);
            this.bar.group.position.set(this.pos.x, this.pos.y + this.height + this.def.size * 0.12, this.pos.z);
            this.bar.group.quaternion.copy(w.camera.quaternion);
        }
    }

    animate(dt, turning, firing) {
        const w = this.world;
        if (this.walker) {
            const a = this.def.anims;
            this.play(firing ? a.shoot : this.speed > 0.3 ? a.run : a.idle);
            const run = this.actions[a.run];
            if (this.current === a.run && run) run.timeScale = Math.max(0.5, this.speed / this.def.speed) * (this.def.runScale ?? 1.1);
            // heavy walkers shake the ground with every step
            if (this.def.stomp && this.speed > 0.3 && (this.stepT -= dt * this.speed) <= 0) {
                this.stepT = this.radius * 1.6;
                const vol = w.volumeAt(this.pos);
                w.sfx.stomp(this.def.stomp, vol);
                w.fx.dust(this.pos.clone().setY(this.pos.y + 0.1), 0.5 + this.def.stomp);
                if (this.def.stomp >= 1) w.fx.shake = Math.max(w.fx.shake, 0.25 * vol);
            }
        } else if (this.vehicle) {
            const moving = this.speed > 0.1;
            const name = moving ? 'Forward' : turning > 0 ? 'Left' : turning < 0 ? 'Right' : null;
            this.play(name, 0.15);
            if (this.current && this.actions[this.current]) this.actions[this.current].timeScale = moving ? Math.max(0.4, this.speed / this.def.speed) * 1.3 : 1;
            this.dustT -= dt;
            if ((moving || turning) && this.dustT <= 0) {
                this.dustT = 0.09;
                const back = _v.set(-Math.sin(this.heading), 0, -Math.cos(this.heading));
                const side = new THREE.Vector3(back.z, 0, -back.x).multiplyScalar((Math.random() - 0.5) * this.def.radius * 1.2);
                const p = this.pos.clone().addScaledVector(back, this.def.radius * 0.9).add(side);
                p.y = w.heightAt(p.x, p.z) + 0.2;
                w.fx.dust(p, 0.8);
            }
        }
        if (this.mixer) this.mixer.update(dt);
    }
}

/** what a weapon does against each kind of armour: every unit beats something and loses to something else */
export const VS = {
    cannon: {infantry: 0.6, light: 1, heavy: 1, building: 1},
    ap:     {infantry: 0.25, light: 1.4, heavy: 1.9, building: 0.7},   // tank destroyer
    rifle:  {infantry: 1, light: 0.5, heavy: 0.25, building: 0.35},
    mg:     {infantry: 2.2, light: 0.9, heavy: 0.3, building: 0.4},    // scout rover
    blast:  {infantry: 1, light: 1, heavy: 0.8, building: 0.7},        // skitter
    punch:  {infantry: 0.7, light: 1.2, heavy: 1.1, building: 1.2},    // brute
};
export function armourOf(t) {
    if (t.building || !t.def) return 'building';
    return t.def.armour || (t.vehicle ? 'heavy' : 'infantry');
}
function vs(from, target) {
    const row = from && VS[from.weapon];
    return row ? row[armourOf(target)] ?? 1 : 1;
}

/** a shell's blast also hurts enemies of the shooter standing close to where it lands */
function splash(w, at, shooter, direct, amount, reach = 1.6) {
    for (const u of [...w.units]) {
        if (u === direct || u.dead || !hostile(shooter, u)) continue;
        if (Math.hypot(u.pos.x - at.x, u.pos.z - at.z) < reach + u.radius * 0.5) u.damage(amount, shooter);
    }
}

/** a barrel (blows up, and sets off barrels near it), a crate, or a building of a team (HQ, factory, barracks,
 *  refinery, gun turret). Buildings carry a health bar, smoke and burn as they lose health, and when destroyed go
 *  up in a chain of blasts and sink into a burnt-out ruin. A gun turret watches and shoots enemies near it. */
export class Prop {
    constructor(world, object, x, z, o) {
        const {radius, hp, explosive = false, name, building = false, team = null, turret = false, height = 0.9, role = null} = o;
        this.world = world;
        this.obj = object;
        this.pos = new THREE.Vector3(x, world.heightAt(x, z), z);
        this.radius = radius;
        this.hp = hp;
        this.maxHp = hp;
        this.explosive = explosive;
        this.name = name;
        this.building = building;
        this.team = team;
        this.turret = turret;
        this.role = role;          // 'hq' | 'reactor' | 'factory' | 'barracks' | 'refinery' | 'turret' | 'radar' | 'lab' | null
        this.height = height;
        this.aimY = building ? height * 0.45 : 0.5;   // where shots are aimed, above the ground
        this.dead = false;
        this.hitT = 0;
        this.fxT = 0;
        this.cool = 1 + Math.random();
        this.collapse = -1;   // a destroyed building: 0..1 while it sinks
        object.position.copy(this.pos);
        world.scene.add(object);
        if (turret) {   // the top of the gun turns on its base
            this.gun = null;
            object.traverse((n) => { if (!this.gun && /_Top$/.test(n.name)) this.gun = n; });
            this.gunRest = this.gun ? this.gun.quaternion.clone() : null;
            this.gunYaw = 0;
            this.range = o.range ?? 14;
            this.reload = o.reload ?? 2.4;
            this.dmg = o.damage ?? 55;
        }
        if (building) {
            this.bar = makeBar(world.scene, Math.max(1.6, radius * 1.1), 0.22, 10);
            this.bar.group.visible = false;
        }
        this.rise = o.rise ? 0 : 1;   // a new structure rises out of the ground
        if (o.rise) object.position.y = this.pos.y - height;
    }
    get enemy() { return this.team === 'enemy'; }
    damage(n, from = null) {
        if (this.dead) return;
        this.hp -= n * vs(from, this);
        this.hitT = 0.12;
        w_hit(this, from);
        if (this.hp <= 0) { this.hp = 0; this.destroy(); }
    }
    destroy() {
        const w = this.world;
        this.dead = true;
        if (this.bar) w.scene.remove(this.bar.group);
        if (this.building) { this.blowUp(); if (w.onDeath) w.onDeath(this); return; }
        w.scene.remove(this.obj);
        const power = this.explosive ? 1.25 : 0.6;
        w.fx.explosion(this.pos, power);
        w.sfx.explosion(power, w.volumeAt(this.pos));
        if (this.explosive) this.chain(4.5);
    }
    chain(reach) {   // set off what stands near
        const w = this.world;
        for (const p of w.props) {
            if (p.dead || p === this) continue;
            const d = p.pos.distanceTo(this.pos) - p.radius;
            if (d < reach) w.later(0.15 + Math.max(0, d) * 0.08 + Math.random() * 0.15, () => p.damage(200));
        }
        for (const u of [...w.units]) {
            const d = Math.hypot(u.pos.x - this.pos.x, u.pos.z - this.pos.z) - u.radius;
            if (d < reach * 0.6) w.later(0.1, () => u.damage(this.building ? 90 : 60));
        }
    }
    /** a building goes: blasts around it, one big one, then it sinks into a dark ruin that smokes for a while */
    blowUp() {
        const w = this.world, r = this.radius, big = r > 2.5;
        const n = big ? 7 : 3;
        for (let i = 0; i < n; i++) {
            w.later(i * (big ? 0.22 : 0.15), () => {
                const p = this.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * r * 1.6, this.height * (0.2 + Math.random() * 0.6), (Math.random() - 0.5) * r * 1.6));
                w.fx.explosion(p, big ? 0.9 : 0.6);
                w.sfx.explosion(0.8, w.volumeAt(p) * 0.7);
            });
        }
        w.later(n * (big ? 0.22 : 0.15) + 0.1, () => {
            w.fx.explosion(this.pos.clone().setY(this.pos.y + 0.5), big ? 2.4 : 1.4);
            w.sfx.explosion(big ? 2 : 1.3, w.volumeAt(this.pos));
            w.fx.shake = Math.max(w.fx.shake, (big ? 1.4 : 0.7) * w.volumeAt(this.pos));
            this.collapse = 0;
            burn(this.obj, w.shroud);
            this.chain(r + 3);
            if (w.note && (!w.shroud || w.shroud.seen(this.pos.x, this.pos.z))) w.note(`${this.team === 'player' ? 'Our' : 'Swarm'} ${this.name.toLowerCase()} destroyed`);
            if (this.team === 'player') w.sfx.say('Structure lost', 'lost', 6);
            else if (this.team === 'enemy') w.sfx.say(this.role === 'reactor' ? 'Swarm reactor destroyed' : 'Swarm structure destroyed', 'razed', 5);
        });
    }
    smoke(heavy) {   // a damaged building smokes, and burns when badly hit
        const w = this.world, r = this.radius;
        const p = this.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * r * 1.2, 0, (Math.random() - 0.5) * r * 1.2));
        p.y = this.collapse >= 0 ? this.pos.y + 0.6 : this.pos.y + this.height * (0.55 + Math.random() * 0.4);
        const shade = 0.1 + Math.random() * 0.12;
        w.fx.spawn({tex: w.fx.tex.smoke, add: false, pos: p, vel: new THREE.Vector3(0.6 + Math.random() * 0.4, 2 + Math.random() * 1.5, 0.2), life: 2.6 + Math.random() * 1.5,
            size: [1.2, 3.8 + Math.random() * 2], alpha: [0.65, 0], color: new THREE.Color().setRGB(shade, shade, shade), color2: new THREE.Color().setRGB(shade * 2.4, shade * 2.3, shade * 2.2), drag: 0.5});
        if (heavy) {
            w.fx.spawn({tex: w.fx.tex.fireBlob, add: true, pos: p.clone().add(new THREE.Vector3(0, -0.3, 0)), vel: new THREE.Vector3(0, 1.6 + Math.random(), 0), life: 0.45 + Math.random() * 0.35,
                size: [0.9, 1.9], alpha: [0.9, 0], color: 0xffc070, color2: 0xff3a08});
        }
    }
    /** a gun turret: the nearest enemy unit in range */
    nearestEnemy(reach) {
        let best = null, bd = reach;
        for (const u of this.world.units) {
            if (!hostile(this, u)) continue;
            const d = Math.hypot(u.pos.x - this.pos.x, u.pos.z - this.pos.z) - u.radius;
            if (d < bd) { bd = d; best = u; }
        }
        return best;
    }
    /** a turret without power stands still, its gun lowered */
    get offline() { return !!this.world.game && !this.world.game.powered(this.team); }
    updateGun(dt) {
        const w = this.world;
        this.cool -= dt;
        if (this.offline) {
            if (Math.random() < dt * 1.5) w.fx.sparks(this.pos.clone().setY(this.pos.y + this.height * 0.8), 0xffc060);
            return;
        }
        const t = this.nearestEnemy(this.range);
        if (!t) return;
        const want = Math.atan2(t.pos.x - this.pos.x, t.pos.z - this.pos.z), diff = wrap(want - this.gunYaw);
        this.gunYaw = wrap(this.gunYaw + Math.max(-1.6 * dt, Math.min(1.6 * dt, diff)));
        if (this.gun) this.gun.quaternion.setFromAxisAngle(UP, this.gunYaw).multiply(this.gunRest);
        else this.obj.rotation.y = this.gunYaw;
        if (Math.abs(wrap(want - this.gunYaw)) > 0.1 || this.cool > 0) return;
        this.cool = this.reload;
        const color = fireOf(this.team);
        const dir = new THREE.Vector3(Math.sin(this.gunYaw), 0, Math.cos(this.gunYaw));
        const muzzle = this.pos.clone().addScaledVector(dir, this.radius * 1.1).add(new THREE.Vector3(0, this.height * 0.75, 0));
        const aimAt = new THREE.Vector3(t.pos.x + (Math.random() - 0.5) * 0.5, w.heightAt(t.pos.x, t.pos.z) + t.aimY, t.pos.z + (Math.random() - 0.5) * 0.5);
        w.fx.muzzle(muzzle, dir, true, color);
        w.sfx.plasma(w.volumeAt(this.pos));
        w.fx.shell(muzzle, aimAt, 44, (at) => {
            w.fx.explosion(at, 0.5);
            w.sfx.explosion(0.55, w.volumeAt(at) * 0.6);
            if (!t.dead) t.damage(this.dmg, this);
            splash(w, at, this, t, this.dmg * 0.4);
        }, color);
    }
    update(dt) {
        const w = this.world;
        if (this.collapse >= 0) {   // the ruin sinks, tilts a little, then keeps smoking
            if (this.collapse < 1) {
                this.collapse = Math.min(1, this.collapse + dt / 2.2);
                const e = 1 - Math.pow(1 - this.collapse, 3);
                this.obj.position.set(this.pos.x + (Math.random() - 0.5) * 0.15 * (1 - e), this.pos.y - this.height * 0.62 * e, this.pos.z);
                this.obj.rotation.x = 0.06 * e;
                this.obj.rotation.z = -0.05 * e;
            }
            this.ruinT = (this.ruinT ?? 14) - dt;
            if (this.ruinT > 0 && (this.fxT -= dt) <= 0) { this.fxT = 0.14 + (14 - this.ruinT) * 0.03; this.smoke(this.ruinT > 9); }
            return;
        }
        if (this.dead) return;
        if (this.rise < 1) {   // going up: out of the ground, with welding sparks
            this.rise = Math.min(1, this.rise + dt / 2.2);
            const e = 1 - Math.pow(1 - this.rise, 3);
            this.obj.position.set(this.pos.x, this.pos.y - this.height * (1 - e), this.pos.z);
            if (Math.random() < dt * 30) {
                w.sfx.weld(w.volumeAt(this.pos) * 0.8);
                const a = Math.random() * Math.PI * 2;
                w.fx.sparks(this.pos.clone().add(new THREE.Vector3(Math.cos(a) * this.radius, this.height * e * Math.random(), Math.sin(a) * this.radius)));
            }
            if (Math.random() < dt * 8) w.fx.dust(this.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * this.radius * 2, 0.2, (Math.random() - 0.5) * this.radius * 2)), 1.2);
            return;
        }
        // a little shake when hit (not for buildings: they are too heavy)
        this.hitT = Math.max(0, this.hitT - dt);
        const j = this.building ? 0 : this.hitT * 0.6;
        this.obj.position.set(this.pos.x + (Math.random() - 0.5) * j, this.pos.y, this.pos.z + (Math.random() - 0.5) * j);
        if (this.turret && this.team) this.updateGun(dt);
        if (this.building) {
            const f = this.hp / this.maxHp;
            if (f < 0.7 && (this.fxT -= dt) <= 0) { this.fxT = f < 0.35 ? 0.12 : 0.3; this.smoke(f < 0.35); }
            const seen = !w.shroud || w.shroud.seen(this.pos.x, this.pos.z);
            this.bar.group.visible = seen && f < 1;   // a bar once it has been hit
            if (this.bar.group.visible) {
                setBar(this.bar, f);
                this.bar.group.position.set(this.pos.x, this.pos.y + this.height + 0.9, this.pos.z);
                this.bar.group.quaternion.copy(w.camera.quaternion);
            }
        }
    }
}
