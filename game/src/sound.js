// Sound, all made on the fly with Web Audio: no sound files. The browser allows audio only after the first click.
//  - effects: weapons, explosions, footsteps, robots, the base (sfx.*)
//  - music: a slow generative score in D minor that picks up drums and bass while there is fighting (music.*)
//  - the announcer: short spoken lines in a robotic voice (sfx.say), from the browser's own speech synthesis
// M mutes everything; the setting is kept in the browser.
let ctx = null, master = null, fxBus = null, musicBus = null, noise = null, verb = null;
const MUTE_KEY = 'ironfront.muted';
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } })();

/** a short dark room, for the big sounds */
function reverb() {
    const len = ctx.sampleRate * 2.2, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
        const d = buf.getChannelData(c);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    const conv = ctx.createConvolver();
    conv.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = 0.22;
    conv.connect(g).connect(master);
    return conv;
}

export function unlockAudio() {
    if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : 0.6;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.ratio.value = 4;
        master.connect(comp).connect(ctx.destination);
        fxBus = ctx.createGain();
        fxBus.connect(master);
        musicBus = ctx.createGain();
        musicBus.gain.value = 0.5;
        musicBus.connect(master);
        noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        verb = reverb();
        music.start();
    } else if (ctx.state === 'suspended') ctx.resume();
}
export function setMuted(on) {
    muted = on;
    try { localStorage.setItem(MUTE_KEY, on ? '1' : '0'); } catch { /* not kept */ }
    if (master) master.gain.setTargetAtTime(on ? 0 : 0.6, ctx.currentTime, 0.05);
    if (on && window.speechSynthesis) speechSynthesis.cancel();
}
export const isMuted = () => muted;

// ---------------- building blocks ----------------
function tone(freq, dur, type = 'square', vol = 0.1, delay = 0, freqEnd = null, bus = fxBus, wet = 0) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus);
    if (wet) { const s = ctx.createGain(); s.gain.value = wet; g.connect(s).connect(verb); }
    o.start(t);
    o.stop(t + dur + 0.05);
}
function burst(dur, vol, filterType, f0, f1, delay = 0, bus = fxBus, wet = 0, q = 1) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const f = ctx.createBiquadFilter();
    f.type = filterType;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(bus);
    if (wet) { const s = ctx.createGain(); s.gain.value = wet; g.connect(s).connect(verb); }
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
}
/** a robot "voice": a few quick formant-like bleeps, pitched by size */
function chirp(notes, base, type = 'square', vol = 0.05, step = 0.055) {
    notes.forEach((n, i) => tone(base * Math.pow(2, n / 12), step * 1.1, type, vol, i * step, base * Math.pow(2, (n + (i % 2 ? -3 : 4)) / 12)));
}
// limit how often a sound can play (many units fire at once)
const last = new Map();
const often = (key, gap) => {
    if (!ctx) return false;
    const now = ctx.currentTime;
    if (now - (last.get(key) ?? -1) < gap) return false;
    last.set(key, now);
    return true;
};

// ---------------- the announcer ----------------
let voice = null;
const said = new Map();
function pickVoice() {
    if (voice || !window.speechSynthesis) return voice;
    const vs = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
    voice = vs.find((v) => /Google UK English Male|Daniel|David|Mark|Alex/i.test(v.name)) || vs[0] || null;
    return voice;
}
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => { voice = null; pickVoice(); };

export const sfx = {
    // ---- the interface ----
    select() { tone(660, 0.06, 'square', 0.04); tone(990, 0.08, 'square', 0.035, 0.06); },
    move() { tone(520, 0.05, 'triangle', 0.07); tone(780, 0.07, 'triangle', 0.07, 0.05); tone(1040, 0.09, 'triangle', 0.05, 0.1); },
    attack() { tone(300, 0.08, 'sawtooth', 0.05); tone(220, 0.12, 'sawtooth', 0.05, 0.08); },
    denied() { tone(180, 0.18, 'square', 0.06); tone(140, 0.2, 'square', 0.05, 0.12); },
    hover() { if (often('hover', 0.05)) tone(2200, 0.025, 'sine', 0.015); },
    click() { tone(1400, 0.03, 'square', 0.03); burst(0.03, 0.05, 'highpass', 4000, 3000); },
    tab() { tone(880, 0.04, 'triangle', 0.04); tone(1320, 0.05, 'triangle', 0.03, 0.04); },
    ready() { tone(880, 0.07, 'triangle', 0.07); tone(1320, 0.12, 'triangle', 0.07, 0.07); },
    place() { burst(0.5, 0.6, 'lowpass', 900, 100, 0, fxBus, 0.4); tone(110, 0.4, 'sine', 0.3, 0, 45); tone(660, 0.1, 'triangle', 0.06, 0.3); tone(990, 0.14, 'triangle', 0.05, 0.38); },
    alert() { for (let i = 0; i < 3; i++) { tone(740, 0.12, 'square', 0.05, i * 0.22); tone(520, 0.1, 'square', 0.05, i * 0.22 + 0.11); } },
    siren() {   // the base is under attack: a rising and falling klaxon
        if (!ctx) return;
        for (let i = 0; i < 3; i++) { tone(420, 0.45, 'sawtooth', 0.045, i * 0.5, 820); tone(424, 0.45, 'square', 0.025, i * 0.5, 830); }
    },
    objective() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'triangle', 0.08, i * 0.09, null, fxBus, 0.3)); },
    powerDown() { tone(500, 0.9, 'sawtooth', 0.07, 0, 60); burst(0.6, 0.15, 'lowpass', 1200, 80); },
    powerUp() { tone(80, 0.6, 'sawtooth', 0.05, 0, 400); tone(400, 0.15, 'triangle', 0.05, 0.55); },
    credits() { if (often('credits', 0.5)) [1318, 1568, 2093].forEach((f, i) => tone(f, 0.12, 'triangle', 0.045, i * 0.06)); },
    victory() { [392, 523, 659, 784, 1047, 1318].forEach((f, i) => { tone(f, 0.5, 'triangle', 0.08, i * 0.14, null, fxBus, 0.5); tone(f / 2, 0.5, 'sine', 0.05, i * 0.14); }); },
    defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.6, 'sawtooth', 0.05, i * 0.3, f * 0.97, fxBus, 0.5)); },
    missionStart() { tone(55, 1.6, 'sawtooth', 0.12, 0, 110, fxBus, 0.5); [440, 554, 659].forEach((f, i) => tone(f, 0.5, 'triangle', 0.05, 0.6 + i * 0.12, null, fxBus, 0.5)); },

    /** a unit answers when selected or ordered: chirps for droids, a growl for tanks, a deep horn for titans */
    ack(kind, order = false) {
        if (!often('ack', 0.12)) return;
        const r = () => Math.floor(Math.random() * 5);
        if (kind === 'soldier') chirp(order ? [0, 7, 12] : [r(), 4 + r(), 9], 880, 'square', 0.035);
        else if (kind === 'mech' || kind === 'colossus') { tone(70, 0.4, 'sawtooth', 0.12, 0, 55); chirp([0, -5, 3], 220, 'sawtooth', 0.04, 0.09); }
        else if (kind === 'harvester') { chirp([0, 4, 7], 520, 'triangle', 0.05, 0.07); }
        else { burst(0.25, 0.12, 'lowpass', 300, 120); chirp(order ? [0, 5] : [0, 3, 7], 330, 'square', 0.03, 0.07); }
    },

    // ---- weapons ----
    laser(vol = 1, enemy = false) {
        if (!often('laser', 0.035)) return;
        const f = enemy ? 1300 : 1750;
        tone(f * (0.9 + Math.random() * 0.2), 0.1, 'sawtooth', 0.045 * vol, 0, f * 0.28);
        tone(f * 2, 0.05, 'sine', 0.02 * vol, 0, f * 0.5);
        burst(0.05, 0.12 * vol, 'highpass', 3000, 1500);
    },
    plasma(vol = 1) {
        if (!often('plasma', 0.04)) return;
        burst(0.35, 0.7 * vol, 'lowpass', 2600, 160);
        tone(110, 0.28, 'sine', 0.45 * vol, 0, 40);
        tone(1200, 0.16, 'sawtooth', 0.05 * vol, 0, 180);
    },
    rail(vol = 1) {
        tone(300, 0.14, 'sine', 0.09 * vol, 0, 2600);
        tone(2600, 0.3, 'sine', 0.03 * vol, 0.12, 400);
        burst(0.3, 1.0 * vol, 'highpass', 6000, 800, 0.11, fxBus, 0.35);
        tone(70, 0.45, 'sine', 0.45 * vol, 0.11, 28);
    },
    cannon(vol = 1) {
        burst(0.45, 0.9 * vol, 'lowpass', 2400, 160);
        tone(90, 0.3, 'sine', 0.5 * vol, 0, 38);
    },
    rifle(vol = 1) { sfx.laser(vol); },
    punch(vol = 1) {
        burst(0.2, 0.9 * vol, 'lowpass', 1500, 90);
        tone(80, 0.18, 'sine', 0.5 * vol, 0, 40);
        tone(1800, 0.06, 'square', 0.04 * vol, 0.02, 600);   // metal on metal
    },
    stomp(weight = 1, vol = 1) {
        if (vol < 0.15 || !often('stomp' + weight, 0.12)) return;
        tone(55 + 30 / weight, 0.3 * weight + 0.1, 'sine', 0.35 * weight * vol, 0, 28);
        burst(0.18, 0.25 * weight * vol, 'lowpass', 500, 80);
        if (weight >= 1) tone(400, 0.08, 'square', 0.03 * vol, 0.05, 200);   // servo clank
    },
    robotDeath(vol = 1, big = false) {
        if (!often('rdeath', 0.06)) return;
        const f = big ? 300 : 900;
        tone(f, big ? 0.9 : 0.45, 'square', 0.05 * vol, 0, f * 0.12);   // power dying
        for (let i = 0; i < 4; i++) burst(0.04, 0.2 * vol, 'bandpass', 3000 + Math.random() * 3000, 2000, i * 0.06 + Math.random() * 0.03, fxBus, 0, 6);   // sparks crackle
    },
    explosion(power = 1, vol = 1) {
        if (!often('boom', 0.03)) return;
        burst(1.6 * power, 1.1 * vol, 'lowpass', 1800, 90, 0, fxBus, 0.3);
        burst(0.5, 0.6 * vol, 'highpass', 1500, 400);
        tone(60, 0.9 * power, 'sine', 0.8 * vol, 0, 25);
        if (power > 0.8) for (let i = 0; i < 5; i++) burst(0.08, 0.15 * vol, 'bandpass', 2500, 1200, 0.15 + i * 0.09 + Math.random() * 0.1, fxBus, 0, 3);   // debris rattle
    },
    weld(vol = 1) {
        if (!often('weld', 0.07)) return;
        burst(0.06, 0.18 * vol, 'bandpass', 4000 + Math.random() * 3000, 3000, 0, fxBus, 0, 4);
        tone(5000 + Math.random() * 2000, 0.04, 'square', 0.01 * vol);
    },
    harvest(vol = 1) { if (often('harvest', 0.3)) burst(0.25, 0.2 * vol, 'bandpass', 1800, 900, 0, fxBus, 0, 2); tone(2400 + Math.random() * 800, 0.05, 'sine', 0.012 * vol); },

    /** the announcer; tag lines repeat only after a pause (so "unit ready" does not chatter) */
    say(text, tag = text, gap = 6) {
        if (muted || !window.speechSynthesis || !ctx) return;
        const now = performance.now() / 1000;
        if (now - (said.get(tag) ?? -99) < gap) return;
        said.set(tag, now);
        if (speechSynthesis.pending) speechSynthesis.cancel();   // only the newest line waits
        const u = new SpeechSynthesisUtterance(text);
        const v = pickVoice();
        if (v) u.voice = v;
        u.pitch = 0.55;
        u.rate = 1.08;
        u.volume = 0.9;
        tone(1760, 0.05, 'sine', 0.03);   // a radio click before it
        speechSynthesis.speak(u);
    },
};

// ---------------- the music ----------------
// Four chords in D minor, one every two bars. Always a pad; with fighting going on, a pulsing bass and drums come in.
const CHORDS = [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]];   // Dm  Bb  F  C (midi)
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
export const music = {
    heat: 0,          // 0 calm .. 1 full battle, raised by fighting, falls off by itself
    step: 0, next: 0, timer: null,
    start() {
        if (this.timer) return;
        this.next = ctx.currentTime + 0.2;
        this.timer = setInterval(() => this.schedule(), 100);
    },
    /** fighting near the view raises the heat */
    battle(amount = 0.08) { this.heat = Math.min(1, this.heat + amount); },
    schedule() {
        const beat = 60 / 92 / 2;   // eighth notes at 92 bpm
        while (this.next < ctx.currentTime + 0.3) {
            this.play(this.step, this.next, beat);
            this.next += beat;
            this.step++;
        }
        this.heat = Math.max(0, this.heat - 0.004);
    },
    play(step, t, beat) {
        const bar = Math.floor(step / 8), chord = CHORDS[Math.floor(bar / 2) % 4], d = t - ctx.currentTime;
        if (step % 16 === 0) for (const n of chord) pad(midi(n), beat * 16, d);   // the pad, every two bars
        const h = this.heat;
        if (h > 0.15 && step % 2 === 0) tone(midi(chord[0] - 24), beat * 1.6, 'sawtooth', 0.05 * h, d, null, musicBus);   // bass pulse
        if (h > 0.35 && step % 8 === 0) kick(d, h);
        if (h > 0.35 && step % 8 === 4) burst(0.18, 0.16 * h, 'bandpass', 1800, 900, d, musicBus, 0.2, 1.5);   // snare
        if (h > 0.6 && step % 2 === 1) burst(0.04, 0.06 * h, 'highpass', 8000, 6000, d, musicBus);   // hats
        if (h < 0.3 && step % 16 === 6 && Math.random() < 0.5) {   // calm: a lone high note now and then
            const n = chord[Math.floor(Math.random() * 3)] + 24;
            tone(midi(n), 1.6, 'sine', 0.025, d, null, musicBus, 0.8);
        }
    },
};
function pad(freq, dur, delay) {
    const t = ctx.currentTime + delay;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(400, t);
    f.frequency.linearRampToValueAtTime(900, t + dur * 0.5);
    f.frequency.linearRampToValueAtTime(400, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.03, t + dur * 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    f.connect(g).connect(musicBus);
    const s = ctx.createGain(); s.gain.value = 0.6; g.connect(s).connect(verb);
    for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = freq;
        o.detune.value = det;
        o.connect(f);
        o.start(t);
        o.stop(t + dur + 0.1);
    }
}
function kick(delay, h) {
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.18);
    g.gain.setValueAtTime(0.35 * h, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(musicBus);
    o.start(t);
    o.stop(t + 0.3);
}
