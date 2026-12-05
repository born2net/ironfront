// The map, on the mining moon Kessar: a height field with rolling regolith, two hills, a coolant river with
// shallow fords, paved tracks, flux fields and a raised border. Everything is made from code (no texture files), so the same
// functions give the 3D ground, the water's depth, the minimap picture and the walkable grid.
import * as THREE from 'three';

export const MAP = 160;             // world units across (x and z run from -80 to 80)
export const HALF = MAP / 2;
const S = MAP / 96;                 // the layout was drawn on a 96 map; S stretches it (widths stay the same)
export const WATER = -0.55;         // water surface height
export const ORE = {x: -4 * S, z: -20 * S}; // centre of the big gold field in the middle
export const ORE_HOME = {x: -7 * S, z: 33 * S};   // a smaller field by the player's base
export const ORES = [ORE, ORE_HOME];
export const DEPOT = {x: 31 * S, z: -13 * S};
export const START = {x: -22 * S, z: 18 * S};
export const ENEMY = {x: 29 * S, z: -33 * S};   // the enemy HQ, up the road past the depot
const RES = 2;                      // height samples per world unit
const N = MAP * RES + 1;

// ---------- noise ----------
function hash(x, y, seed) {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed + 1, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed), c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 5, seed = 0) {
    let s = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) {
        s += amp * vnoise(x * f, y * f, seed + i * 17);
        norm += amp; f *= 2; amp *= 0.5;
    }
    return s / norm;
}
export const smooth = (e0, e1, x) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
};
export function rand(seed) {   // small seeded random, so the map is the same every time
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ---------- features ----------
export const riverX = (z) => S * (17 + Math.sin(z / S * 0.055) * 6 + Math.sin(z / S * 0.13 + 1.3) * 2);
export const FORD_Z = 6 * S;                  // the ford where the road crosses
export const FORDS = [FORD_Z, -27 * S];       // and a second, quieter one up north
const sc = (pts) => pts.map(([x, z]) => [x * S, z * S]);
export const ROAD = sc([[-40, 34], [-30, 26], [-20, 16], [-8, 9], [4, 7], [17, 6], [27, 2], [33, -6], [31, -13]]);
const ROAD2 = sc([[-8, 9], [-6, -2], [-4, -12], [-4, -18]]);   // branch to the ore field
const ROAD3 = sc([[-30, 26], [-34, 10], [-38, -6]]);          // a track to the west
const ROAD4 = sc([[31, -13], [32, -20], [29, -27]]);           // on to the enemy HQ

function segDist(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
function polyDist(x, z, pts) {
    let d = Infinity;
    for (let i = 0; i + 1 < pts.length; i++) d = Math.min(d, segDist(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
    return d;
}
export const roadDist = (x, z) => Math.min(polyDist(x, z, ROAD), polyDist(x, z, ROAD2), polyDist(x, z, ROAD3), polyDist(x, z, ROAD4));

function rawHeight(x, z) {
    let h = (fbm(x * 0.035 + 100, z * 0.035, 5, 1) - 0.5) * 3.4;
    h += (fbm(x * 0.13, z * 0.13, 3, 2) - 0.5) * 0.45;
    h += smooth(15 * S, 6 * S, Math.hypot(x + 27 * S, z + 25 * S)) * 4.2;   // hill in the north west
    h += smooth(12 * S, 4 * S, Math.hypot(x - 37 * S, z - 31 * S)) * 3.2;   // hill in the south east
    h += smooth(14, 5, Math.hypot(x + 8 * S, z - 34 * S)) * 2.4;            // a low rise in the south
    h += smooth(HALF - 12, HALF - 1, Math.max(Math.abs(x), Math.abs(z))) * 5.5;   // the border rises
    // the road and the base area are levelled
    const rd = roadDist(x, z);
    h = THREE.MathUtils.lerp(h, h * 0.35, smooth(4, 1.5, rd));
    h = THREE.MathUtils.lerp(h, 0.15, smooth(24, 14, Math.hypot(x - START.x, z - START.z)));   // the player's base
    h = THREE.MathUtils.lerp(h, 0.35, smooth(23, 15, Math.hypot(x - ENEMY.x, z - ENEMY.z)));   // the enemy base   // the enemy base is levelled
    // dry land stays above the water: only the river holds water (no stray ponds)
    h = Math.max(h, WATER + 0.45 + (fbm(x * 0.2, z * 0.2, 2, 12) - 0.5) * 0.3);
    // the river, with a shallow ford where the road crosses
    const d = Math.abs(x - riverX(z));
    const carve = smooth(6, 2, d);
    const river = h - carve * (h - WATER + 1.6);
    const fordBed = Math.max(river, WATER + 0.22);
    const ford = Math.min(...FORDS.map((f) => Math.abs(z - f)));
    return THREE.MathUtils.lerp(river, fordBed, smooth(5.5, 2.5, ford));
}

// ---------- height field ----------
const heights = new Float32Array(N * N);
for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) heights[j * N + i] = rawHeight(i / RES - HALF, j / RES - HALF);
}
export function heightAt(x, z) {
    const fx = Math.min(N - 1.001, Math.max(0, (x + HALF) * RES)), fz = Math.min(N - 1.001, Math.max(0, (z + HALF) * RES));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = heights[j * N + i], b = heights[j * N + i + 1], c = heights[(j + 1) * N + i], d = heights[(j + 1) * N + i + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const _n = new THREE.Vector3();
export function normalAt(x, z, out = _n) {
    const e = 0.5;
    return out.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
}
export const slopeAt = (x, z) => 1 - normalAt(x, z).y;

// ---------- colours (shared by the 3D ground and the radar) ----------
// the moon's ground: grey-violet regolith, rust-red dust, pale paved tracks, dark glassy banks, flux-stained fields
const C = {
    grassA: new THREE.Color(0x77707a), grassB: new THREE.Color(0x5f5966), grassDry: new THREE.Color(0x8d7a6c),
    dirt: new THREE.Color(0x8e5a42), road: new THREE.Color(0xa7a6a0), sand: new THREE.Color(0x4c4a58),
    mud: new THREE.Color(0x2d2b38), rock: new THREE.Color(0x6e6870), ore: new THREE.Color(0x3f7a80),
};
const _c = new THREE.Color();
export function colorAt(x, z, out = new THREE.Color()) {
    const h = heightAt(x, z), slope = slopeAt(x, z);
    out.copy(C.grassA).lerp(C.grassB, fbm(x * 0.09, z * 0.09, 3, 5));
    out.lerp(C.grassDry, smooth(0.6, 0.78, fbm(x * 0.03, z * 0.03, 3, 9)) * 0.55);
    out.lerp(C.dirt, smooth(0.66, 0.76, fbm(x * 0.06 + 40, z * 0.06, 4, 7)) * 0.75);
    out.lerp(C.road, smooth(2.4, 1.1, roadDist(x, z) + (fbm(x * 0.5, z * 0.5, 2, 3) - 0.5) * 0.8));
    for (const o of ORES) out.lerp(C.ore, smooth(10, 5, Math.hypot(x - o.x, z - o.z) + (fbm(x * 0.3, z * 0.3, 2, 4) - 0.5) * 3) * 0.85);
    out.lerp(C.sand, smooth(7.5, 4.6, Math.abs(x - riverX(z)) + (fbm(x * 0.4, z * 0.4, 2, 13) - 0.5) * 1.6));   // the river banks
    out.lerp(C.mud, smooth(WATER, WATER - 0.8, h));
    out.lerp(_c.copy(C.rock).multiplyScalar(0.85 + fbm(x * 0.4, z * 0.4, 2, 6) * 0.3), smooth(0.22, 0.4, slope));
    return out.multiplyScalar(0.9 + hash(Math.floor(x * 3), Math.floor(z * 3), 8) * 0.14);
}

// ---------- meshes ----------
function detailTexture() {
    // fine grain the vertex colours cannot show: speckles and short strokes, tiled over the ground
    const s = 512, c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    g.fillStyle = '#e8e8e8';
    g.fillRect(0, 0, s, s);
    const r = rand(7);
    for (let i = 0; i < 9000; i++) {
        const v = 170 + Math.floor(r() * 85);
        g.fillStyle = `rgba(${v},${v},${v},${0.35 + r() * 0.4})`;
        const x = r() * s, y = r() * s;
        if (r() < 0.55) g.fillRect(x, y, 1 + r() * 2, 1 + r() * 2);
        else { g.save(); g.translate(x, y); g.rotate(r() * 6.3); g.fillRect(0, 0, 1, 3 + r() * 5); g.restore(); }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(MAP / 6, MAP / 6);
    t.anisotropy = 8;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

export function buildTerrain() {
    const seg = MAP * RES;
    const geo = new THREE.PlaneGeometry(MAP, MAP, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        pos.setY(i, heightAt(x, z));
        colorAt(x, z, col);
        colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({vertexColors: true, map: detailTexture(), roughness: 0.96, metalness: 0});
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    return mesh;
}

export function buildWater() {
    // the ground height as a small texture, so the water knows its own depth (shallow edges, foam)
    const data = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) data[i] = Math.max(0, Math.min(255, Math.round((heights[i] - (WATER - 3)) / 6 * 255)));
    const tex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.UnsignedByteType);
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {uTime: {value: 0}, uHeight: {value: tex}, uMap: {value: MAP}, uWater: {value: WATER}},
        vertexShader: /* glsl */`
            varying vec3 vWorld;
            void main() {
                vec4 w = modelMatrix * vec4(position, 1.0);
                vWorld = w.xyz;
                gl_Position = projectionMatrix * viewMatrix * w;
            }`,
        fragmentShader: /* glsl */`
            uniform float uTime, uMap, uWater;
            uniform sampler2D uHeight;
            varying vec3 vWorld;
            float wave(vec2 p) { return sin(p.x) * sin(p.y); }
            void main() {
                vec2 uv = (vWorld.xz + uMap * 0.5) / uMap;
                float ground = texture2D(uHeight, uv).r * 6.0 + (uWater - 3.0);
                float depth = uWater - ground;
                if (depth < -0.02) discard;
                vec2 p = vWorld.xz;
                float w = wave(p * 0.9 + uTime * vec2(0.6, 0.35)) + 0.5 * wave(p * 1.9 - uTime * vec2(0.45, 0.8)) + 0.25 * wave(p * 3.7 + uTime * 1.2);
                vec3 deep = vec3(0.01, 0.05, 0.12), shallow = vec3(0.05, 0.42, 0.52);   // glowing coolant
                vec3 col = mix(shallow, deep, smoothstep(0.0, 1.8, depth));
                // w runs from -1.75 to 1.75: brought into 0..1 before the power, else the peaks burn white
                col += vec3(0.55, 0.65, 0.7) * pow(clamp(w / 1.75 * 0.5 + 0.5, 0.0, 1.0), 10.0) * 0.35;
                float foam = 1.0 - smoothstep(0.0, 0.12, depth + w * 0.03);
                foam *= 0.6 + 0.4 * sin(uTime * 2.0 + p.x * 3.0 + p.y * 2.0);
                col = mix(col, vec3(0.55, 0.95, 1.0), clamp(foam, 0.0, 1.0) * 0.6);
                float a = max(mix(0.65, 0.93, smoothstep(0.0, 1.0, depth)), foam * 0.7);
                gl_FragColor = vec4(col, a);
                #include <colorspace_fragment>
            }`,
    });
    const geo = new THREE.PlaneGeometry(MAP, MAP, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = WATER;
    mesh.renderOrder = 2;
    return mesh;
}
