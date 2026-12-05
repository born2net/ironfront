// Effects: explosions (fireball, smoke, sparks, flying debris, shock ring, flash of light, scorch mark),
// shells in flight, muzzle flashes, bullet tracers, dust behind vehicles and the move marker.
// All textures are drawn here on canvases; sprites are pooled so a big fight makes no garbage.
import * as THREE from 'three';

function canvasTex(size, draw) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}
function radial(stops, size = 128) {
    return canvasTex(size, (g, s) => {
        const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        for (const [o, c] of stops) gr.addColorStop(o, c);
        g.fillStyle = gr;
        g.fillRect(0, 0, s, s);
    });
}
function blobs(n, seed, alpha) {
    return canvasTex(128, (g, s) => {
        let r = seed;
        const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
        for (let i = 0; i < n; i++) {
            const x = s / 2 + (rnd() - 0.5) * s * 0.42, y = s / 2 + (rnd() - 0.5) * s * 0.42, rad = s * (0.16 + rnd() * 0.2);
            const gr = g.createRadialGradient(x, y, 0, x, y, rad);
            gr.addColorStop(0, `rgba(255,255,255,${alpha})`);
            gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr;
            g.fillRect(0, 0, s, s);
        }
    });
}

export class FX {
    constructor(scene, heightAt) {
        this.scene = scene;
        this.heightAt = heightAt;
        this.parts = [];      // live sprite particles
        this.pool = new Map();
        this.debris = [];
        this.meshes = [];     // rings, markers, scorch marks, tracers: things with their own update
        this.shells = [];
        this.bolts = [];      // laser bolts in flight
        this.timers = [];
        this.shake = 0;
        this.tex = {
            fire: radial([[0, 'rgba(255,255,235,1)'], [0.2, 'rgba(255,214,110,1)'], [0.5, 'rgba(245,110,25,0.75)'], [1, 'rgba(110,20,0,0)']]),
            fireBlob: blobs(12, 7, 0.55),
            smoke: blobs(16, 11, 0.32),
            spark: radial([[0, 'rgba(255,255,240,1)'], [0.25, 'rgba(255,225,130,0.95)'], [1, 'rgba(255,120,0,0)']], 64),
            dust: blobs(10, 23, 0.28),
            ring: canvasTex(256, (g, s) => {
                const gr = g.createRadialGradient(s / 2, s / 2, s * 0.32, s / 2, s / 2, s / 2);
                gr.addColorStop(0, 'rgba(255,255,255,0)');
                gr.addColorStop(0.8, 'rgba(255,236,200,0.9)');
                gr.addColorStop(1, 'rgba(255,255,255,0)');
                g.fillStyle = gr;
                g.fillRect(0, 0, s, s);
            }),
            scorch: canvasTex(256, (g, s) => {
                const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
                gr.addColorStop(0, 'rgba(12,10,8,0.95)');
                gr.addColorStop(0.45, 'rgba(25,20,15,0.75)');
                gr.addColorStop(1, 'rgba(30,25,20,0)');
                g.fillStyle = gr;
                g.fillRect(0, 0, s, s);
                for (let i = 0; i < 40; i++) {
                    const a = Math.random() * 6.28, d = s * (0.15 + Math.random() * 0.3);
                    g.fillStyle = 'rgba(15,12,10,0.5)';
                    g.beginPath();
                    g.arc(s / 2 + Math.cos(a) * d, s / 2 + Math.sin(a) * d, s * 0.03 * Math.random() + 2, 0, 6.28);
                    g.fill();
                }
            }),
            marker: canvasTex(128, (g, s) => {
                g.strokeStyle = '#fff';
                g.lineWidth = 7;
                g.beginPath();
                g.arc(s / 2, s / 2, s / 2 - 8, 0, Math.PI * 2);
                g.stroke();
                for (let i = 0; i < 4; i++) {   // four arrow heads pointing in
                    g.save();
                    g.translate(s / 2, s / 2);
                    g.rotate(i * Math.PI / 2);
                    g.beginPath();
                    g.moveTo(0, -s / 2 + 10); g.lineTo(-10, -s / 2 + 30); g.lineTo(10, -s / 2 + 30);
                    g.closePath();
                    g.fillStyle = '#fff';
                    g.fill();
                    g.restore();
                }
            }),
        };
        // a few lights made once and reused: adding and removing lights would rebuild every shader
        this.lights = [];
        for (let i = 0; i < 3; i++) {
            const l = new THREE.PointLight(0xffa040, 0, 18, 1.6);
            scene.add(l);
            this.lights.push({light: l, t: 0, dur: 1, peak: 0});
        }
        this.debrisGeo = new THREE.BoxGeometry(0.22, 0.14, 0.18);
        this.debrisMat = new THREE.MeshStandardMaterial({color: 0x3a3530, roughness: 0.9});
    }

    sprite(tex, additive) {
        const key = tex.uuid + additive;
        const free = this.pool.get(key);
        if (free && free.length) return free.pop();
        const mat = new THREE.SpriteMaterial({map: tex, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending});
        const s = new THREE.Sprite(mat);
        s.userData.key = key;
        return s;
    }
    /** one particle: pos, vel, life, size [from, to], color, alpha [from, to], gravity, drag, additive */
    spawn(o) {
        const s = this.sprite(o.tex, o.add);
        s.position.copy(o.pos);
        s.material.color.set(o.color ?? 0xffffff);   // a number or a THREE.Color
        s.material.rotation = o.rot ?? Math.random() * 6.28;
        s.renderOrder = o.add ? 6 : 5;
        this.scene.add(s);
        this.parts.push({s, vel: o.vel ? o.vel.clone() : new THREE.Vector3(), life: 0, max: o.life, size: o.size, alpha: o.alpha ?? [1, 0],
            gravity: o.gravity ?? 0, drag: o.drag ?? 0, spin: o.spin ?? 0, color2: o.color2 ? new THREE.Color(o.color2) : null, color1: o.color2 ? new THREE.Color(o.color ?? 0xffffff) : null});
    }
    flash(pos, peak, dur, color = 0xffa040) {
        const l = this.lights.reduce((a, b) => (a.t / a.dur > b.t / b.dur ? a : b));   // the one nearest its end
        l.light.position.copy(pos).y += 1.5;
        l.light.color.set(color);
        Object.assign(l, {t: 0, dur, peak});
    }

    explosion(pos, power = 1) {
        const p = power;
        this.flash(pos, 32 * p, 0.45 + 0.2 * p);
        this.shake = Math.max(this.shake, 0.35 * p);
        const v = new THREE.Vector3();
        for (let i = 0; i < 6 + 4 * p; i++) {   // fireball
            v.set(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(4 * p);
            this.spawn({tex: i % 2 ? this.tex.fire : this.tex.fireBlob, add: true, pos: pos.clone().add(new THREE.Vector3(0, 0.6 * p, 0)), vel: v, life: 0.7 + Math.random() * 0.55,
                size: [1.0 * p, (2.8 + Math.random() * 1.4) * p], alpha: [0.75, 0], color: 0xffb860, color2: 0xd02a06, drag: 3});
        }
        for (let i = 0; i < 8 + 4 * p; i++) {   // smoke that lingers and rises: dark puffs of different shades
            v.set((Math.random() - 0.5) * 2.2, 1.4 + Math.random() * 2.2, (Math.random() - 0.5) * 2.2).multiplyScalar(p);
            const shade = 0.12 + Math.random() * 0.14;
            const c1 = new THREE.Color().setRGB(shade, shade * 0.92, shade * 0.85), c2 = new THREE.Color().setRGB(shade * 2.6, shade * 2.5, shade * 2.4);
            this.spawn({tex: this.tex.smoke, add: false, pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * p, 0.8 * p, (Math.random() - 0.5) * p)), vel: v,
                life: 2.6 + Math.random() * 2, size: [1.2 * p, (3.4 + Math.random() * 2) * p], alpha: [0.7, 0], color: c1, color2: c2, drag: 0.7, spin: (Math.random() - 0.5) * 0.8});
        }
        for (let i = 0; i < 10 * p; i++) {   // flames that keep burning on the ground a moment
            this.later(Math.random() * 0.9 * p, () => {
                const q = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.6 * p, 0.2, (Math.random() - 0.5) * 1.6 * p));
                this.spawn({tex: this.tex.fireBlob, add: true, pos: q, vel: new THREE.Vector3(0, 1.5 + Math.random(), 0), life: 0.5 + Math.random() * 0.4,
                    size: [0.6 * p, 1.4 * p], alpha: [0.9, 0], color: 0xffc070, color2: 0xff3a08});
            });
        }
        for (let i = 0; i < 26 * p; i++) {   // sparks
            v.set(Math.random() - 0.5, 0.4 + Math.random(), Math.random() - 0.5).normalize().multiplyScalar(7 + Math.random() * 9);
            this.spawn({tex: this.tex.spark, add: true, pos: pos.clone().add(new THREE.Vector3(0, 0.5, 0)), vel: v, life: 0.5 + Math.random() * 0.6,
                size: [0.35, 0.1], alpha: [1, 0.2], gravity: 14, color: 0xffd080});
        }
        for (let i = 0; i < 8 * p; i++) {   // debris chunks
            const m = new THREE.Mesh(this.debrisGeo, this.debrisMat);
            m.castShadow = true;
            m.position.copy(pos).y += 0.5;
            m.scale.setScalar(0.6 + Math.random() * 1.2);
            this.scene.add(m);
            this.debris.push({m, vel: new THREE.Vector3((Math.random() - 0.5) * 9, 5 + Math.random() * 7, (Math.random() - 0.5) * 9),
                spin: new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12), life: 0, max: 2.5 + Math.random()});
        }
        this.groundMesh(pos, this.tex.ring, {additive: true, size: [1, 8 * p], life: 0.5, alpha: [0.55, 0], color: 0xffd090, y: 0.15});
        this.groundMesh(pos, this.tex.scorch, {size: [2.6 * p, 2.6 * p], life: 45, alpha: [0.9, 0], fadeFrom: 0.8, y: 0.04});
    }

    /** a flat textured disc on the ground that grows and fades */
    groundMesh(pos, tex, o) {
        const mat = new THREE.MeshBasicMaterial({map: tex, transparent: true, depthWrite: false, color: o.color ?? 0xffffff,
            blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending, polygonOffset: true, polygonOffsetFactor: -2});
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
        m.rotation.x = -Math.PI / 2;
        m.position.set(pos.x, this.heightAt(pos.x, pos.z) + (o.y ?? 0.05), pos.z);
        m.renderOrder = 3;
        this.scene.add(m);
        this.meshes.push({m, t: 0, ...o});
        return m;
    }

    later(delay, fn) { this.timers.push({t: delay, fn}); }

    marker(pos, color = 0x6dff5a) {
        this.groundMesh(pos, this.tex.marker, {size: [2.6, 0.6], life: 0.6, alpha: [1, 0.2], color, additive: true, y: 0.1, spinRate: 2});
        this.groundMesh(pos, this.tex.ring, {size: [0.4, 2.4], life: 0.45, alpha: [0.8, 0], color, additive: true, y: 0.1});
    }

    muzzle(pos, dir, big, color = 0xfff0b0) {
        this.spawn({tex: this.tex.fire, add: true, pos, life: big ? 0.12 : 0.06, size: big ? [1.4, 2.0] : [0.45, 0.6], alpha: [1, 0], color});
        if (big) {
            this.flash(pos, 14, 0.15, color);
            for (let i = 0; i < 6; i++) {
                const v = dir.clone().multiplyScalar(2 + Math.random() * 2).add(new THREE.Vector3((Math.random() - 0.5), Math.random() * 0.6, (Math.random() - 0.5)));
                this.spawn({tex: this.tex.smoke, pos, vel: v, life: 1 + Math.random() * 0.6, size: [0.5, 2.0], alpha: [0.5, 0], color: 0x8a8580, drag: 2});
            }
        }
    }

    tracer(from, to, color = 0xffe07a) {
        const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
        const line = new THREE.Line(geo, new THREE.LineBasicMaterial({color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false}));
        this.scene.add(line);
        this.meshes.push({m: line, t: 0, life: 0.07, alpha: [1, 0], line: true});
    }

    /** a laser bolt: a short bright streak that flies from the gun to the target */
    bolt(from, to, color) {
        const dir = to.clone().sub(from), len = dir.length();
        const geo = new THREE.CylinderGeometry(0.045, 0.045, Math.min(1.6, len), 4, 1, true);
        geo.rotateX(Math.PI / 2);
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false}));
        m.position.copy(from);
        m.lookAt(to);
        this.scene.add(m);
        this.bolts.push({m, from: from.clone(), to: to.clone(), t: 0, dur: Math.max(0.05, len / 70)});
    }

    /** a railgun shot: an instant beam that fades, with a glow at both ends */
    beam(from, to, color = 0x8ff4ff) {
        const dir = to.clone().sub(from), len = dir.length();
        for (const [r, a] of [[0.07, 1], [0.22, 0.45]]) {
            const geo = new THREE.CylinderGeometry(r, r, len, 6, 1, true);
            geo.rotateX(Math.PI / 2);
            const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({color: a === 1 ? 0xffffff : color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false}));
            m.position.copy(from).addScaledVector(dir, 0.5);
            m.lookAt(to);
            this.scene.add(m);
            this.meshes.push({m, t: 0, life: 0.35, alpha: [a, 0]});
        }
        this.spawn({tex: this.tex.spark, add: true, pos: from, life: 0.2, size: [1.6, 0.4], alpha: [1, 0], color});
        this.spawn({tex: this.tex.spark, add: true, pos: to, life: 0.3, size: [2.2, 0.6], alpha: [1, 0], color});
        this.flash(to, 10, 0.2, color);
    }

    impact(pos) {
        for (let i = 0; i < 4; i++) {
            const v = new THREE.Vector3((Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4);
            this.spawn({tex: this.tex.spark, add: true, pos, vel: v, life: 0.25, size: [0.25, 0.08], gravity: 12, color: 0xffd080});
        }
        this.spawn({tex: this.tex.dust, pos, vel: new THREE.Vector3(0, 0.6, 0), life: 0.6, size: [0.3, 1.1], alpha: [0.6, 0], color: 0xa08a6a});
    }

    /** welding sparks, for a structure going up */
    sparks(pos, color = 0x9ff0ff) {
        for (let i = 0; i < 3; i++) {
            const v = new THREE.Vector3((Math.random() - 0.5) * 5, 2 + Math.random() * 4, (Math.random() - 0.5) * 5);
            this.spawn({tex: this.tex.spark, add: true, pos, vel: v, life: 0.4, size: [0.35, 0.08], gravity: 14, color});
        }
    }

    dust(pos, scale = 1) {
        this.spawn({tex: this.tex.dust, pos, vel: new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.35 + Math.random() * 0.4, (Math.random() - 0.5) * 0.6),
            life: 1.2 + Math.random() * 0.6, size: [0.6 * scale, 2.4 * scale], alpha: [0.45, 0], color: 0xb09a78, drag: 0.8, spin: (Math.random() - 0.5)});
    }

    /** a shell flying from a gun to a point in an arc; onHit when it lands */
    shell(from, to, speed, onHit, color = 0xfff2c0) {
        const s = this.sprite(this.tex.spark, true);
        s.scale.setScalar(0.8);
        s.material.opacity = 1;
        s.material.color.set(color);
        s.renderOrder = 6;
        this.scene.add(s);
        const dist = from.distanceTo(to);
        this.shells.push({s, from: from.clone(), to: to.clone(), t: 0, dur: dist / speed, arc: dist * 0.05, onHit, trail: 0, color});
    }

    update(dt, camera) {
        for (let i = this.timers.length - 1; i >= 0; i--) {
            if ((this.timers[i].t -= dt) <= 0) { const f = this.timers[i].fn; this.timers.splice(i, 1); f(); }
        }
        for (let i = this.parts.length - 1; i >= 0; i--) {
            const p = this.parts[i];
            p.life += dt;
            const k = p.life / p.max;
            if (k >= 1) {
                this.scene.remove(p.s);
                const key = p.s.userData.key;
                if (!this.pool.has(key)) this.pool.set(key, []);
                this.pool.get(key).push(p.s);
                this.parts.splice(i, 1);
                continue;
            }
            p.vel.y -= p.gravity * dt;
            p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt));
            p.s.position.addScaledVector(p.vel, dt);
            const ground = this.heightAt(p.s.position.x, p.s.position.z) + 0.05;
            if (p.s.position.y < ground) { p.s.position.y = ground; p.vel.y *= -0.3; }
            const ease = 1 - (1 - k) * (1 - k);
            p.s.scale.setScalar(p.size[0] + (p.size[1] - p.size[0]) * ease);
            p.s.material.opacity = p.alpha[0] + (p.alpha[1] - p.alpha[0]) * k;
            p.s.material.rotation += p.spin * dt;
            if (p.color2) p.s.material.color.copy(p.color1).lerp(p.color2, Math.min(1, k * 1.6));
        }
        for (let i = this.debris.length - 1; i >= 0; i--) {
            const d = this.debris[i];
            d.life += dt;
            d.vel.y -= 20 * dt;
            d.m.position.addScaledVector(d.vel, dt);
            d.m.rotation.x += d.spin.x * dt; d.m.rotation.y += d.spin.y * dt; d.m.rotation.z += d.spin.z * dt;
            const ground = this.heightAt(d.m.position.x, d.m.position.z) + 0.05;
            if (d.m.position.y < ground) {
                d.m.position.y = ground;
                d.vel.y *= -0.35; d.vel.x *= 0.6; d.vel.z *= 0.6; d.spin.multiplyScalar(0.5);
                if (Math.abs(d.vel.y) > 2 && Math.random() < 0.4) this.dust(d.m.position, 0.35);
            } else if (Math.random() < 0.25) {
                this.spawn({tex: this.tex.smoke, pos: d.m.position, life: 0.6, size: [0.25, 0.8], alpha: [0.5, 0], color: 0x403a35});
            }
            if (d.life > d.max) d.m.scale.multiplyScalar(0.9);
            if (d.life > d.max + 0.6) { this.scene.remove(d.m); this.debris.splice(i, 1); }
        }
        for (let i = this.meshes.length - 1; i >= 0; i--) {
            const o = this.meshes[i];
            o.t += dt;
            const k = Math.min(1, o.t / o.life);
            const fk = o.fadeFrom ? Math.max(0, (k - o.fadeFrom) / (1 - o.fadeFrom)) : k;
            o.m.material.opacity = o.alpha[0] + (o.alpha[1] - o.alpha[0]) * fk;
            if (o.size) { const s = o.size[0] + (o.size[1] - o.size[0]) * (1 - (1 - k) * (1 - k)); o.m.scale.set(s, s, s); }
            if (o.spinRate) o.m.rotation.z += o.spinRate * dt;
            if (k >= 1) {
                this.scene.remove(o.m);
                o.m.geometry.dispose();
                o.m.material.dispose();
                this.meshes.splice(i, 1);
            }
        }
        for (let i = this.shells.length - 1; i >= 0; i--) {
            const sh = this.shells[i];
            sh.t += dt;
            const k = Math.min(1, sh.t / sh.dur);
            sh.s.position.lerpVectors(sh.from, sh.to, k);
            sh.s.position.y += Math.sin(k * Math.PI) * sh.arc;
            sh.trail += dt;
            if (sh.trail > 0.02) {
                sh.trail = 0;
                this.spawn({tex: this.tex.spark, add: true, pos: sh.s.position, life: 0.25, size: [0.5, 0.1], alpha: [0.7, 0], color: sh.color});
            }
            if (k >= 1) {
                this.scene.remove(sh.s);
                const key = sh.s.userData.key;
                if (!this.pool.has(key)) this.pool.set(key, []);
                this.pool.get(key).push(sh.s);
                this.shells.splice(i, 1);
                sh.onHit && sh.onHit(sh.to);
            }
        }
        for (let i = this.bolts.length - 1; i >= 0; i--) {
            const b = this.bolts[i];
            b.t += dt;
            const k = Math.min(1, b.t / b.dur);
            b.m.position.lerpVectors(b.from, b.to, k);
            if (k >= 1) {
                this.scene.remove(b.m);
                b.m.geometry.dispose();
                b.m.material.dispose();
                this.bolts.splice(i, 1);
            }
        }
        for (const l of this.lights) {
            l.t += dt;
            const k = Math.min(1, l.t / l.dur);
            l.light.intensity = l.peak * (1 - k) * (1 - k);
        }
        this.shake = Math.max(0, this.shake - dt * 1.2);
    }
}
