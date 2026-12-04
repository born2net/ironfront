// The shroud: the map is black until the player's units and buildings have seen it (as in the classic games,
// what was once seen stays open). One byte per map unit, kept in a small texture that every material reads, so
// ground, water, trees, buildings and enemy units all go dark together.
import * as THREE from 'three';

export class Shroud {
    constructor(map) {
        this.map = map;
        this.n = map;
        this.data = new Uint8Array(this.n * this.n);
        this.tex = new THREE.DataTexture(this.data, this.n, this.n, THREE.RedFormat, THREE.UnsignedByteType);
        this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
        this.tex.needsUpdate = true;
        this.uniforms = {uShroud: {value: this.tex}, uShroudMap: {value: map}};
        this.patched = new WeakSet();
        this.dirty = true;   // for the radar
        this.enabled = true;
    }

    cellValue(x, z) {
        const i = Math.floor(x + this.map / 2), j = Math.floor(z + this.map / 2);
        if (i < 0 || j < 0 || i >= this.n || j >= this.n) return 0;
        return this.data[j * this.n + i];
    }
    /** has the player seen this place */
    seen(x, z) { return !this.enabled || this.cellValue(x, z) > 120; }

    /** open a circle of radius r around (x, z), with a soft edge */
    reveal(x, z, r) {
        const h = this.map / 2, R = r + 2.5;
        let changed = false;
        for (let j = Math.max(0, Math.floor(z - R + h)); j <= Math.min(this.n - 1, Math.floor(z + R + h)); j++) {
            for (let i = Math.max(0, Math.floor(x - R + h)); i <= Math.min(this.n - 1, Math.floor(x + R + h)); i++) {
                const d = Math.hypot(i + 0.5 - h - x, j + 0.5 - h - z);
                const v = Math.round(Math.max(0, Math.min(1, (R - d) / 2.5)) * 255);
                const k = j * this.n + i;
                if (v > this.data[k]) { this.data[k] = v; changed = true; }
            }
        }
        if (changed) { this.tex.needsUpdate = true; this.dirty = true; }
    }
    revealAll() { this.data.fill(255); this.tex.needsUpdate = true; this.dirty = true; }

    /** make a material darken with the shroud */
    patch(material) {
        // custom shaders (the water) bring their own shroud code
        if (!material || material.isShaderMaterial || this.patched.has(material)) return;
        this.patched.add(material);
        const u = this.uniforms;
        material.onBeforeCompile = (sh) => {
            sh.uniforms.uShroud = u.uShroud;
            sh.uniforms.uShroudMap = u.uShroudMap;
            sh.vertexShader = 'varying vec2 vShroudXZ;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
                vec4 shroudW = vec4(transformed, 1.0);
                #ifdef USE_INSTANCING
                    shroudW = instanceMatrix * shroudW;
                #endif
                vShroudXZ = (modelMatrix * shroudW).xz;`);
            sh.fragmentShader = 'uniform sampler2D uShroud;\nuniform float uShroudMap;\nvarying vec2 vShroudXZ;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
                gl_FragColor.rgb *= texture2D(uShroud, (vShroudXZ + uShroudMap * 0.5) / uShroudMap).r;`);
        };
        material.customProgramCacheKey = () => 'shroud';
        material.needsUpdate = true;
    }
    patchObject(obj) {
        obj.traverse((m) => {
            if (!m.isMesh || m.material?.depthTest === false) return;   // health bars stay as they are
            for (const mat of Array.isArray(m.material) ? m.material : [m.material]) this.patch(mat);
        });
    }
}
