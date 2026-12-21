// Audio sintetizado con WebAudio: motor, neumáticos, viento y sonidos de interfaz.
let ctx = null, master = null, eng = null, enabled = true;

export const Sound = {
  init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = enabled ? 0.5 : 0; master.connect(ctx.destination);
  },
  resume() { if (!ctx) this.init(); if (ctx && ctx.state === 'suspended') ctx.resume(); },
  setEnabled(v) { enabled = v; if (master) master.gain.value = v ? 0.5 : 0; },
  startEngine(kind = 'gt3') {
    if (!ctx || eng) return;
    const mk = (type, gain) => { const o = ctx.createOscillator(); o.type = type; const g = ctx.createGain(); g.gain.value = gain; o.connect(g); o.start(); return { o, g }; };
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 800; lp.Q.value = 2;
    const out = ctx.createGain(); out.gain.value = 0;
    lp.connect(out); out.connect(master);
    const a = mk('sawtooth', 0.5), b = mk('square', 0.25), c = mk('sawtooth', 0.35);
    [a, b, c].forEach((x) => x.g.connect(lp));
    // ruido para neumáticos y viento
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const mkNoise = (f, q) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(bp); bp.connect(g); g.connect(master); s.start(); return { g, bp }; };
    eng = { a, b, c, lp, out, skid: mkNoise(1800, 4), wind: mkNoise(500, 0.6), kind };
  },
  stopEngine() {
    if (!eng) return;
    try { [eng.a, eng.b, eng.c].forEach((x) => x.o.stop()); eng.skid.g.gain.value = 0; eng.wind.g.gain.value = 0; eng.out.gain.value = 0; } catch (e) { /* */ }
    eng = null;
  },
  engine(rpm, thr, speed, skid, limiter) {
    if (!eng) return;
    const t = ctx.currentTime;
    const f = (rpm / 60) * (eng.kind === 'gt3' ? 3 : 2);
    eng.a.o.frequency.setTargetAtTime(f, t, 0.03);
    eng.b.o.frequency.setTargetAtTime(f * 2.01, t, 0.03);
    eng.c.o.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    eng.lp.frequency.setTargetAtTime(400 + rpm * 0.35 + thr * 1400, t, 0.05);
    let g = 0.12 + 0.22 * thr + 0.1 * (rpm / 8000);
    if (limiter && Math.floor(t * 30) % 2) g *= 0.3;
    eng.out.gain.setTargetAtTime(g, t, 0.05);
    eng.skid.g.gain.setTargetAtTime(Math.min(0.25, skid * 0.3), t, 0.05);
    eng.wind.g.gain.setTargetAtTime(Math.min(0.2, speed / 90 * 0.2), t, 0.1);
    eng.wind.bp.frequency.setTargetAtTime(300 + speed * 8, t, 0.1);
  },
  beep(f = 880, d = 0.12, type = 'sine', vol = 0.25) {
    if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = f; g.gain.value = vol;
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + d);
    o.connect(g); g.connect(master); o.start(); o.stop(ctx.currentTime + d);
  },
  click() { this.beep(660, 0.06, 'triangle', 0.15); },
  good() { this.beep(660, 0.1); setTimeout(() => this.beep(990, 0.15), 100); },
  bad() { this.beep(180, 0.25, 'sawtooth', 0.2); },
  coin() { this.beep(1200, 0.08, 'square', 0.12); setTimeout(() => this.beep(1600, 0.12, 'square', 0.12), 70); },
  light() { this.beep(520, 0.25, 'square', 0.18); },
  go() { this.beep(1040, 0.5, 'square', 0.2); },
};
