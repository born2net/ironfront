// Sounds made on the fly with Web Audio: no sound files. The browser allows audio only after the first click.
let ctx = null, master = null, noise = null;

export function unlockAudio() {
    if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        master = ctx.createGain();
        master.gain.value = 0.55;
        const comp = ctx.createDynamicsCompressor();
        master.connect(comp).connect(ctx.destination);
        noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } else if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, type = 'square', vol = 0.1, delay = 0, freqEnd = null) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
}

function burst(dur, vol, filterType, f0, f1, delay = 0) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const f = ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
}

let lastRifle = 0;
export const sfx = {
    select() { tone(660, 0.06, 'square', 0.05); tone(990, 0.08, 'square', 0.045, 0.06); },
    move() { tone(520, 0.05, 'triangle', 0.08); tone(780, 0.07, 'triangle', 0.08, 0.05); tone(1040, 0.09, 'triangle', 0.06, 0.1); },
    attack() { tone(300, 0.08, 'sawtooth', 0.06); tone(220, 0.12, 'sawtooth', 0.06, 0.08); },
    denied() { tone(180, 0.18, 'square', 0.06); },
    cannon(vol = 1) {
        burst(0.45, 0.9 * vol, 'lowpass', 2400, 160);
        tone(90, 0.3, 'sine', 0.5 * vol, 0, 38);
    },
    rifle(vol = 1) {
        if (!ctx || ctx.currentTime - lastRifle < 0.035) return;
        lastRifle = ctx.currentTime;
        burst(0.07, 0.35 * vol, 'bandpass', 2600, 900);
    },
    /** a pulse rifle / rover laser: a short falling zap */
    laser(vol = 1, enemy = false) {
        if (!ctx || ctx.currentTime - lastRifle < 0.035) return;
        lastRifle = ctx.currentTime;
        const f = enemy ? 1300 : 1700;
        tone(f * (0.9 + Math.random() * 0.2), 0.09, 'sawtooth', 0.045 * vol, 0, f * 0.3);
        burst(0.05, 0.12 * vol, 'highpass', 3000, 1500);
    },
    /** a plasma cannon: a thump with an electric crack */
    plasma(vol = 1) {
        burst(0.35, 0.7 * vol, 'lowpass', 2600, 160);
        tone(110, 0.28, 'sine', 0.45 * vol, 0, 40);
        tone(900, 0.12, 'sawtooth', 0.05 * vol, 0, 200);
    },
    /** a railgun: a charge whine, then a sharp crack */
    rail(vol = 1) {
        tone(400, 0.12, 'sine', 0.08 * vol, 0, 2400);
        burst(0.25, 0.9 * vol, 'highpass', 5000, 900, 0.1);
        tone(70, 0.4, 'sine', 0.4 * vol, 0.1, 30);
    },
    ready() { tone(880, 0.07, 'triangle', 0.07); tone(1320, 0.12, 'triangle', 0.07, 0.07); },
    place() { burst(0.4, 0.5, 'lowpass', 900, 120); tone(140, 0.3, 'square', 0.06, 0, 70); tone(660, 0.1, 'triangle', 0.06, 0.25); },
    alert() { for (let i = 0; i < 3; i++) { tone(740, 0.12, 'square', 0.05, i * 0.22); tone(520, 0.1, 'square', 0.05, i * 0.22 + 0.11); } },
    objective() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, 'triangle', 0.08, i * 0.09)); },
    powerDown() { tone(500, 0.6, 'sawtooth', 0.06, 0, 80); },
    victory() { [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.35, 'triangle', 0.09, i * 0.14)); },
    defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, 'sawtooth', 0.06, i * 0.22)); },
    explosion(power = 1, vol = 1) {
        burst(1.6 * power, 1.1 * vol, 'lowpass', 1800, 90);
        burst(0.5, 0.6 * vol, 'highpass', 1500, 400);
        tone(60, 0.9 * power, 'sine', 0.8 * vol, 0, 25);
    },
};
