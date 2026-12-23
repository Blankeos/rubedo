// Every sound is made here from oscillators and noise. No files.

const NOTES = ["U", "R", "F", "D", "L", "B"];

// `given` is a context to draw the sound into instead of the speakers, for recordings.
export function createSound(given = null) {
  let ctx = null, master = null, wet = null, noise = null, muted = false, lastDrip = -1, shift = 0;
  const now = () => ctx.currentTime + shift;

  const start = () => {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC && !given) return;
    ctx = given || new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    const squash = ctx.createDynamicsCompressor();
    master.connect(squash).connect(ctx.destination);
    // A little room: two echoes feeding each other.
    wet = ctx.createGain();
    wet.gain.value = 0.22;
    const a = ctx.createDelay(1), b = ctx.createDelay(1), fa = ctx.createGain(), fb = ctx.createGain(), dull = ctx.createBiquadFilter();
    a.delayTime.value = 0.089; b.delayTime.value = 0.137; fa.gain.value = 0.42; fb.gain.value = 0.38;
    dull.type = "lowpass"; dull.frequency.value = 2200;
    wet.connect(dull); dull.connect(a); dull.connect(b);
    a.connect(fa).connect(b); b.connect(fb).connect(a);
    a.connect(master); b.connect(master);
    // One second of noise, reused for every click and splash.
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  };

  const out = (node, room = 0) => { node.connect(master); if (room) { const g = ctx.createGain(); g.gain.value = room; node.connect(g).connect(wet); } };

  const tone = (freq, to, seconds, level, type = "sine", room = 0, at = 0) => {
    const t = now() + at;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + seconds);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g); out(g, room);
    o.start(t); o.stop(t + seconds + 0.02);
  };

  const hiss = (freq, q, seconds, level, room = 0, at = 0, sweepTo = 0) => {
    const t = now() + at;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; s.loop = true;
    f.type = "bandpass"; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + seconds);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    s.connect(f).connect(g); out(g, room);
    s.start(t, Math.random() * 0.5); s.stop(t + seconds + 0.02);
  };

  const ready = () => ctx && (given || ctx.state === "running") && !muted;

  return {
    start,
    // Places the next sounds this many seconds into a recording.
    at(seconds) { shift = seconds; },
    get muted() { return muted; },
    setMuted(m) { muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.03); },
    // A layer starts to move: a wet slide.
    turn(fast) { if (!ready()) return; hiss(900, 0.7, fast ? 0.05 : 0.12, fast ? 0.05 : 0.07, 0.2, 0, 2400); },
    // It stops: a click with weight behind it.
    snap(fast) {
      if (!ready()) return;
      const p = 1 + (Math.random() - 0.5) * 0.12;
      hiss(2600 * p, 1.4, 0.035, fast ? 0.1 : 0.16, 0.3);
      tone(150 * p, 62, 0.09, fast ? 0.14 : 0.24, "sine", 0.25);
      if (!fast) hiss(520, 0.9, 0.09, 0.05, 0.5, 0.012, 260);
    },
    drip() {
      if (!ready() || now() - lastDrip < 0.07) return;
      lastDrip = now();
      const f = 620 + Math.random() * 700;
      tone(f, f * 2.1, 0.07, 0.035, "sine", 0.9);
      tone(f * 0.5, f * 0.32, 0.05, 0.03, "sine", 0.6, 0.012);
    },
    // The heart: two low thumps. `strength` runs from resting to racing.
    lub(strength) { if (ready()) tone(64, 38, 0.16, 0.1 + 0.3 * strength, "sine", 0.1); },
    dub(strength) { if (ready()) tone(52, 34, 0.13, 0.06 + 0.2 * strength, "sine", 0.1); },
    scrambled() { if (ready()) { tone(110, 55, 0.5, 0.2, "sine", 0.5); hiss(300, 0.5, 0.5, 0.05, 0.6, 0, 90); } },
    // It comes right: a swell, a chord opening out, and the splash.
    solved() {
      if (!ready()) return;
      hiss(200, 0.4, 1.6, 0.2, 0.8, 0, 3200);
      tone(55, 41, 2.4, 0.5, "sine", 0.3);
      [146.83, 220, 293.66, 369.99, 440].forEach((f, i) => {
        const t = now() + 0.12 + i * 0.07;
        const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
        o.type = "sawtooth"; o.frequency.value = f; o.detune.value = (i % 2 ? 7 : -7);
        lp.type = "lowpass"; lp.frequency.setValueAtTime(300, t); lp.frequency.exponentialRampToValueAtTime(2600, t + 0.9); lp.frequency.exponentialRampToValueAtTime(400, t + 4.2);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 4.5);
        o.connect(lp).connect(g); out(g, 1.2);
        o.start(t); o.stop(t + 4.6);
      });
      for (let i = 0; i < 9; i++) hiss(1500 + Math.random() * 2500, 2, 0.06, 0.05, 1, 0.25 + Math.random() * 0.9);
    },
    name(mv) { return NOTES[(mv / 3) | 0] + ["", "2", "'"][mv % 3]; },
  };
}
