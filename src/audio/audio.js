// src/audio/audio.js
// Procedural horror audio for MAZE. No audio files needed: everything is
// synthesized with the Web Audio API.
//
// Usage:
//   import { audio } from './audio/audio.js';
//   audio.init();                  // call inside a click handler (Start button)
//   audio.startAmbient('maze');    // or 'forest', 'funhouse' or 'catacombs'
//   audio.weapon('laser');         // 'laser' | 'plasma' | 'cleaver' | 'rpg' | 'net'
//   audio.explosion();             // when a rocket detonates
//   audio.setBloodMoon(true);      // when the Blood Moon starts
//   audio.setHealth(0.2);          // 0..1, heartbeat kicks in when low

let ctx = null;
let master, sfxBus, ambBus, reverbIn;
let noiseBuf = null;

let ambientNodes = [];
let screechTimer = null;
let answerTimer = null;
let pingTimer = null;
let musicBoxTimer = null;
let dripTimer = null;
let scrapeTimer = null;
let heartTimer = null;
let tuneNodes = []; // scheduled carousel / music-box notes, stopped with the ambient
let world = 'maze';
let bloodMoon = false;
let health = 1;
let muted = false;
let volume = 0.8;
let droneOscs = [];

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- helpers ----------

function makeNoiseBuffer() {
  const len = ctx.sampleRate * 2;
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function noiseSource() {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  return s;
}

// Generated impulse response: gives screeches and explosions a big, cold space.
function makeReverb(seconds = 3, decay = 3) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
  }
  const c = ctx.createConvolver();
  c.buffer = b;
  return c;
}

// Percussive envelope: fast attack, exponential release.
function env(g, t, attack, peak, release) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);
}

// Send a node to the output with optional pan / volume / reverb amount.
function out(node, { pan = 0, vol = 1, reverb = 0, bus = null } = {}) {
  const g = ctx.createGain();
  g.gain.value = vol;
  node.connect(g);
  let tail = g;
  if (pan) {
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    g.connect(p);
    tail = p;
  }
  tail.connect(bus || sfxBus);
  if (reverb > 0) {
    const s = ctx.createGain();
    s.gain.value = reverb;
    tail.connect(s);
    s.connect(reverbIn);
  }
}

// Oscillator with a frequency sweep.
function sweep(type, f0, f1, t, dur) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
  o.start(t);
  o.stop(t + dur + 0.1);
  return o;
}

function filter(type, freq, q = 1) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

// Short noise burst through a filter.
function noiseBurst(t, dur, ftype, f0, f1, q = 1) {
  const n = noiseSource();
  const f = filter(ftype, f0, q);
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
  n.connect(f);
  n.start(t);
  n.stop(t + dur + 0.1);
  return f;
}

// ---------- weapon sounds ----------

const weapons = {
  // Sharp sci-fi zap: a bright sawtooth falling fast.
  laser(o) {
    const t = ctx.currentTime;
    const osc = sweep('sawtooth', 2400, 260, t, 0.22);
    const lp = filter('lowpass', 6000, 2);
    lp.frequency.setValueAtTime(6000, t);
    lp.frequency.exponentialRampToValueAtTime(800, t + 0.22);
    const g = ctx.createGain();
    env(g, t, 0.004, 0.35, 0.22);
    osc.connect(lp);
    lp.connect(g);
    out(g, { ...o, reverb: 0.15 });
  },

  // Fast, thumpy "bwap": square wave plus a puff of noise. Short so it can spam.
  plasma(o) {
    const t = ctx.currentTime;
    const a = sweep('square', 780, 110, t, 0.1);
    const b = sweep('triangle', 1500, 300, t, 0.08);
    const g = ctx.createGain();
    env(g, t, 0.003, 0.3, 0.11);
    const lp = filter('lowpass', 2500, 1);
    a.connect(lp);
    b.connect(lp);
    lp.connect(g);
    const nf = noiseBurst(t, 0.06, 'highpass', 3000, 3000);
    const ng = ctx.createGain();
    env(ng, t, 0.002, 0.12, 0.05);
    nf.connect(ng);
    out(g, o);
    out(ng, o);
  },

  // Airy blade swish.
  cleaver(o) {
    const t = ctx.currentTime;
    const f = noiseBurst(t, 0.22, 'bandpass', 500, 3500, 1.4);
    const g = ctx.createGain();
    env(g, t, 0.05, 0.4, 0.17);
    f.connect(g);
    out(g, o);
  },

  // Rocket leaving the tube: rising whoosh plus a rough low growl.
  rpg(o) {
    const t = ctx.currentTime;
    const f = noiseBurst(t, 0.6, 'lowpass', 300, 2800, 0.8);
    const g = ctx.createGain();
    env(g, t, 0.04, 0.6, 0.6);
    f.connect(g);
    const osc = sweep('sawtooth', 70, 200, t, 0.5);
    const lp = filter('lowpass', 400, 1);
    const g2 = ctx.createGain();
    env(g2, t, 0.03, 0.4, 0.5);
    osc.connect(lp);
    lp.connect(g2);
    out(g, { ...o, reverb: 0.25 });
    out(g2, o);
  },

  // Soft "fwump" launch plus a glittery shimmer, like a gold net unfolding.
  net(o) {
    const t = ctx.currentTime;
    const f = noiseBurst(t, 0.28, 'lowpass', 1800, 250, 0.7);
    const g = ctx.createGain();
    env(g, t, 0.02, 0.5, 0.28);
    f.connect(g);
    const body = sweep('triangle', 520, 170, t, 0.22);
    const g2 = ctx.createGain();
    env(g2, t, 0.01, 0.3, 0.22);
    body.connect(g2);
    out(g, o);
    out(g2, o);
    [1320, 1760, 2093, 2637].forEach((fr, i) => {
      const s = ctx.createOscillator();
      s.type = 'sine';
      s.frequency.value = fr;
      const sg = ctx.createGain();
      const st = t + 0.05 + i * 0.05;
      env(sg, st, 0.005, 0.07, 0.35);
      s.connect(sg);
      s.start(st);
      s.stop(st + 0.5);
      out(sg, { ...o, reverb: 0.5 });
    });
  },
};

// ---------- impact / event sounds ----------

const events = {
  // Cleaver connecting with a zombie: wet slap and a heavy thud.
  cleaverHit(o = {}) {
    const t = ctx.currentTime;
    const f = noiseBurst(t, 0.18, 'bandpass', 900, 250, 1.2);
    const g = ctx.createGain();
    env(g, t, 0.003, 0.7, 0.18);
    f.connect(g);
    const thump = sweep('sine', 150, 45, t, 0.2);
    const g2 = ctx.createGain();
    env(g2, t, 0.003, 0.8, 0.2);
    thump.connect(g2);
    out(g, o);
    out(g2, o);
  },

  // Big explosion. `distance` 0..1 muffles and quietens it.
  explosion(o = {}, distance = 0) {
    const t = ctx.currentTime;
    const far = clamp(distance, 0, 1);
    const f = noiseBurst(t, 1.8, 'lowpass', 3500 * (1 - far * 0.6), 70, 0.7);
    const g = ctx.createGain();
    env(g, t, 0.008, 1.0, 1.7);
    f.connect(g);
    const sub = sweep('sine', 75, 24, t, 1.3);
    const g2 = ctx.createGain();
    env(g2, t, 0.01, 1.0, 1.3);
    sub.connect(g2);
    const crack = noiseBurst(t, 0.12, 'highpass', 2000, 2000);
    const g3 = ctx.createGain();
    env(g3, t, 0.001, 0.5, 0.1);
    crack.connect(g3);
    const vol = 1 - far * 0.7;
    out(g, { ...o, vol, reverb: 0.6 });
    out(g2, { ...o, vol });
    out(g3, { ...o, vol });
  },

  // Net hitting a zombie: a glittering "zing" and a rope-snap.
  netHit(o = {}) {
    const t = ctx.currentTime;
    const f = noiseBurst(t, 0.15, 'bandpass', 2500, 900, 2);
    const g = ctx.createGain();
    env(g, t, 0.003, 0.4, 0.15);
    f.connect(g);
    out(g, o);
    [1568, 2349, 3136].forEach((fr, i) => {
      const s = ctx.createOscillator();
      s.type = 'sine';
      s.frequency.value = fr;
      const sg = ctx.createGain();
      const st = t + i * 0.03;
      env(sg, st, 0.004, 0.09, 0.5);
      s.connect(sg);
      s.start(st);
      s.stop(st + 0.6);
      out(sg, { ...o, reverb: 0.4 });
    });
  },

  // Player takes damage.
  hurt(o = {}) {
    const t = ctx.currentTime;
    const thump = sweep('sine', 120, 40, t, 0.3);
    const g = ctx.createGain();
    env(g, t, 0.005, 0.9, 0.3);
    thump.connect(g);
    const f = noiseBurst(t, 0.2, 'lowpass', 1200, 200, 1);
    const g2 = ctx.createGain();
    env(g2, t, 0.005, 0.5, 0.2);
    f.connect(g2);
    out(g, o);
    out(g2, o);
  },

  // Mirror shard picked up: bright, magical chime.
  shard(o = {}) {
    const t = ctx.currentTime;
    [880, 1318, 1760, 2637].forEach((fr, i) => {
      const s = ctx.createOscillator();
      s.type = 'sine';
      s.frequency.value = fr;
      const sg = ctx.createGain();
      const st = t + i * 0.09;
      env(sg, st, 0.01, 0.18, 1.2);
      s.connect(sg);
      s.start(st);
      s.stop(st + 1.4);
      out(sg, { ...o, reverb: 0.7 });
    });
  },

  // Exit unlocked: deep, ominous gong.
  exitUnlocked(o = {}) {
    gong(o, 110, 1.0);
  },

  // Altar offering accepted (health / ammo / freeze).
  altar(o = {}) {
    const t = ctx.currentTime;
    [330, 495, 660].forEach((fr, i) => {
      const s = ctx.createOscillator();
      s.type = 'triangle';
      s.frequency.value = fr;
      const sg = ctx.createGain();
      env(sg, t + i * 0.12, 0.05, 0.15, 1.5);
      s.connect(sg);
      s.start(t + i * 0.12);
      s.stop(t + i * 0.12 + 1.7);
      out(sg, { ...o, reverb: 0.8 });
    });
  },

  // Close-range zombie groan (play when a zombie notices or attacks you).
  groan(o = {}) {
    zombieGroan(o);
  },

  // Funhouse: the music box winding down before the Hall of Mirrors shifts.
  shiftWarning(o = {}) {
    musicBoxWindDown(o);
  },

  // Funhouse: the carousel's out-of-tune waltz. opts.duration in seconds.
  carousel(o = {}) {
    carouselTune(o, o.duration ?? 15);
  },

  // Catacombs: the flashlight switch. opts.on picks the click's pitch.
  flashlight(o = {}) {
    const t = ctx.currentTime;
    const f = noiseBurst(t, 0.02, 'highpass', 2600, 2600);
    const g = ctx.createGain();
    env(g, t, 0.001, 0.5, 0.025);
    f.connect(g);
    const tick = sweep('square', o.on === false ? 1900 : 2600, o.on === false ? 1300 : 1900, t, 0.018);
    const tg = ctx.createGain();
    env(tg, t, 0.001, 0.12, 0.02);
    tick.connect(tg);
    out(g, { ...o, reverb: 0.15 });
    out(tg, { ...o, reverb: 0.15 });
  },

  // Catacombs: three short, cheap-speaker beeps when the battery runs low.
  lowBattery(o = {}) {
    const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const st = t + i * 0.16;
      const s = ctx.createOscillator();
      s.type = 'square';
      s.frequency.value = 1480;
      const lp = filter('lowpass', 2600, 0.7);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.16, st + 0.005);
      g.gain.setValueAtTime(0.16, st + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.075);
      s.connect(lp);
      lp.connect(g);
      s.start(st);
      s.stop(st + 0.1);
      out(g, { ...o, reverb: 0.2 });
    }
  },

  // Catacombs: a candle snuffed out - a soft breathy puff and a tiny hiss.
  candleSnuff(o = {}) {
    const t = ctx.currentTime;
    const puff = noiseBurst(t, 0.3, 'bandpass', 700, 180, 0.9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    puff.connect(g);
    const hiss = noiseBurst(t + 0.02, 0.12, 'highpass', 5000, 3500);
    const hg = ctx.createGain();
    env(hg, t + 0.02, 0.005, 0.05, 0.12);
    hiss.connect(hg);
    out(g, { ...o, reverb: 0.4 });
    out(hg, { ...o, reverb: 0.4 });
  },

  // Crow caw (for the forest crows).
  caw(o = {}) {
    const t = ctx.currentTime;
    const n = Math.random() < 0.5 ? 2 : 3;
    for (let i = 0; i < n; i++) {
      const st = t + i * 0.22;
      const osc = sweep('sawtooth', 900, 450, st, 0.16);
      const f = filter('bandpass', 1200, 3);
      const g = ctx.createGain();
      env(g, st, 0.01, 0.35, 0.16);
      osc.connect(f);
      f.connect(g);
      out(g, { ...o, reverb: 0.3 });
    }
  },
};

function gong(o, base, level) {
  const t = ctx.currentTime;
  [1, 1.5, 2.01, 2.76, 4.1].forEach((m, i) => {
    const s = ctx.createOscillator();
    s.type = 'sine';
    s.frequency.value = base * m;
    const sg = ctx.createGain();
    env(sg, t, 0.01, (0.35 / (i + 1)) * level, 4);
    s.connect(sg);
    s.start(t);
    s.stop(t + 4.2);
    out(sg, { ...o, reverb: 0.7 });
  });
}

// ---------- zombie voices ----------

// Tuning knobs. 1 = default loudness.
let SCREECH_VOLUME = 1;
let GROAN_VOLUME = 1;

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Soft-clip distortion: turns a clean tone into a torn, strained throat.
function rasp(amount = 5) {
  const ws = ctx.createWaveShaper();
  const n = 2048;
  const curve = new Float32Array(n);
  const norm = Math.tanh(amount);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(amount * x) / norm;
  }
  ws.curve = curve;
  ws.oversample = '4x';
  return ws;
}

// Random, irregular shake on an AudioParam (e.g. pitch). `depth` is roughly
// the typical deviation. A smooth sine LFO here sounds cartoonish.
function jitter(param, rate, depth, start, stop) {
  const n = noiseSource();
  const lp = filter('lowpass', rate, 0.7);
  const g = ctx.createGain();
  // low-passed white noise is very quiet; scale it so `depth` is its RMS
  g.gain.value = depth * Math.sqrt(ctx.sampleRate / 2 / rate) * 1.7;
  n.connect(lp);
  lp.connect(g);
  g.connect(param);
  n.start(start, Math.random() * 1.5);
  n.stop(stop);
}

// Fast amplitude flutter (40-130 Hz = the "roughness" range of screams).
function roughen(input, start, stop, rate, depth) {
  const g = ctx.createGain();
  g.gain.value = 1 - depth;
  const m = ctx.createOscillator();
  m.type = 'sine';
  m.frequency.value = rate;
  const mg = ctx.createGain();
  mg.gain.value = depth;
  m.connect(mg);
  mg.connect(g.gain);
  jitter(m.frequency, 8, rate * 0.15, start, stop);
  input.connect(g);
  m.start(start);
  m.stop(stop);
  return g;
}

// Parallel band-pass filters that shape the sound into a vowel.
// bands: [[freq, Q, level], ...]
function formants(input, bands) {
  const sum = ctx.createGain();
  bands.forEach(([f, q, lvl]) => {
    const b = filter('bandpass', f, q);
    const g = ctx.createGain();
    g.gain.value = lvl;
    input.connect(b);
    b.connect(g);
    g.connect(sum);
  });
  return sum;
}

// Pitch shapes over `dur` seconds, starting at time t, around base pitch f.
const contours = {
  // sudden shriek that peaks, holds, then the voice cracks and trails off
  shriek(p, t, f, dur) {
    p.setValueAtTime(f * 0.6, t);
    p.exponentialRampToValueAtTime(f * 1.5, t + 0.12);
    p.exponentialRampToValueAtTime(f * 1.35, t + dur * 0.55);
    p.exponentialRampToValueAtTime(f * 1.0, t + dur * 0.62);
    p.exponentialRampToValueAtTime(f * 0.45, t + dur);
  },
  // long, wavering howl
  wail(p, t, f, dur) {
    p.setValueAtTime(f * 0.75, t);
    p.exponentialRampToValueAtTime(f * 1.25, t + dur * 0.3);
    p.exponentialRampToValueAtTime(f * 0.95, t + dur * 0.5);
    p.exponentialRampToValueAtTime(f * 1.15, t + dur * 0.7);
    p.exponentialRampToValueAtTime(f * 0.5, t + dur);
  },
  // one short rising yelp (several in a row make the "cackle")
  yelp(p, t, f, dur) {
    p.setValueAtTime(f * 0.8, t);
    p.exponentialRampToValueAtTime(f * 1.3, t + dur * 0.4);
    p.exponentialRampToValueAtTime(f * 0.9, t + dur);
  },
};

// One screaming voice: ragged throat -> distortion -> roughness -> mouth shape,
// plus breath. Returns the finished voice (a gain node) for the caller to route.
function screamVoice(t, f0, dur, contour, { grit = 5, rough = 0.5 } = {}) {
  const end = t + dur + 0.2;

  // three detuned saws, each shaking independently = a thick, ragged throat
  const throat = ctx.createGain();
  throat.gain.value = 0.35;
  [0, -19, 24].forEach((cents) => {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.detune.value = cents;
    contour(o.frequency, t, f0, dur);
    jitter(o.frequency, 30, f0 * 0.04, t, end);
    o.connect(throat);
    o.start(t);
    o.stop(end);
  });

  const torn = rasp(grit);
  throat.connect(torn);
  const fluttered = roughen(torn, t, end, rand(55, 110), rough);
  const mouth = formants(fluttered, [
    [950, 4, 1],
    [1550, 5, 0.8],
    [2750, 6, 0.55],
    [3700, 8, 0.3],
  ]);

  // breath hiss under the tone
  const air = noiseSource();
  const airF = filter('bandpass', 2400, 0.8);
  const airG = ctx.createGain();
  airG.gain.value = 0.25;
  air.connect(airF);
  airF.connect(airG);
  air.start(t, Math.random());
  air.stop(end);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(0.4, t + 0.06);
  amp.gain.setValueAtTime(0.4, t + dur * 0.55);
  amp.gain.exponentialRampToValueAtTime(0.16, t + dur * 0.8);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  mouth.connect(amp);
  airG.connect(amp);
  return amp;
}

// Slap-back echo, like a scream bouncing down metal corridors (maze) or
// tight stone tunnels (catacombs: shorter, denser repeats).
function corridorEcho(input, output, len, { delay = rand(0.22, 0.38), feedback = 0.38, tone = 1600 } = {}) {
  const d = ctx.createDelay(1);
  d.delayTime.value = delay;
  const fb = ctx.createGain();
  fb.gain.value = feedback;
  const lp = filter('lowpass', tone, 0.7);
  const wet = ctx.createGain();
  wet.gain.value = 0.55;
  input.connect(d);
  d.connect(lp);
  lp.connect(fb);
  fb.connect(d);
  lp.connect(wet);
  wet.connect(output);
  // break the feedback loop afterwards so the nodes can be freed
  setTimeout(() => [d, fb, lp, wet].forEach((n) => n.disconnect()), (len + 3) * 1000);
}

// A far-away zombie scream. Three kinds, picked at random:
//   'shriek' - sudden, piercing, cracks at the end
//   'wail'   - long, wavering howl
//   'cackle' - a burst of short yelps, like something laughing in the dark
// The optional `kind` argument is only for testing; the game calls it with none.
function distantScreech(kind) {
  if (!ctx || muted || ctx.state !== 'running' || !ambientNodes.length) return;
  const t = ctx.currentTime;
  const hot = bloodMoon;
  kind =
    kind ||
    (hot ? pick(['shriek', 'shriek', 'cackle', 'wail']) : pick(['shriek', 'wail', 'wail', 'cackle']));

  const mix = ctx.createGain();
  let len;
  if (kind === 'cackle') {
    const f0 = rand(700, 1000) * (hot ? 1.15 : 1);
    const n = 4 + Math.floor(Math.random() * 4);
    let st = t;
    for (let i = 0; i < n; i++) {
      const d = rand(0.12, 0.2);
      screamVoice(st, f0 * (1 + i * 0.06), d, contours.yelp, { grit: 7, rough: 0.6 }).connect(mix);
      st += d + rand(0.03, 0.09);
    }
    len = st - t;
  } else {
    const wail = kind === 'wail';
    const f0 = (wail ? rand(380, 560) : rand(600, 900)) * (hot ? 1.2 : 1);
    len = wail ? rand(1.8, 2.8) : rand(0.9, 1.5);
    screamVoice(t, f0, len, contours[wail ? 'wail' : 'shriek'], {
      grit: hot ? 7 : 5,
      rough: hot ? 0.65 : 0.5,
    }).connect(mix);
  }

  // distance: take the edge off, but keep it piercing. In the catacombs the
  // dead are close: brighter, louder, and ringing off the stone.
  const close = world === 'catacombs';
  const far = filter('lowpass', close ? 5200 : hot ? 4200 : 3000, 0.7);
  mix.connect(far);
  const sum = ctx.createGain();
  far.connect(sum);
  if (world === 'maze') corridorEcho(far, sum, len);
  if (close) {
    corridorEcho(far, sum, len, { delay: rand(0.11, 0.17), feedback: 0.52, tone: 2400 });
    corridorEcho(far, sum, len, { delay: rand(0.41, 0.55), feedback: 0.3, tone: 1200 });
  }

  out(sum, {
    pan: rand(-0.9, 0.9),
    vol: rand(0.32, 0.6) * (hot ? 1.4 : 1) * (close ? 1.35 : 1) * SCREECH_VOLUME,
    reverb: close ? 1.6 : 1.0,
    bus: ambBus,
  });

  // sometimes others answer (more often under the Blood Moon)
  if (Math.random() < (hot ? 0.45 : 0.3)) {
    clearTimeout(answerTimer);
    answerTimer = setTimeout(() => distantScreech(), rand(500, 1600));
  }
}

// Close-range zombie snarl: a torn, rattling throat instead of a low buzz.
function zombieGroan(o = {}) {
  if (!ctx) return;
  let t = ctx.currentTime;

  // sometimes a wet, wheezing breath in first
  if (Math.random() < 0.35) {
    const inh = noiseSource();
    const bf = filter('bandpass', 900, 1.5);
    bf.frequency.setValueAtTime(900, t);
    bf.frequency.exponentialRampToValueAtTime(2600, t + 0.4);
    const ig = ctx.createGain();
    ig.gain.setValueAtTime(0.0001, t);
    ig.gain.exponentialRampToValueAtTime(0.25, t + 0.3);
    ig.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    inh.connect(bf);
    bf.connect(ig);
    inh.start(t);
    inh.stop(t + 0.5);
    out(ig, { ...o, vol: (o.vol ?? 1) * GROAN_VOLUME, reverb: 0.2 });
    t += 0.45;
  }

  const dur = rand(0.9, 1.5);
  const end = t + dur + 0.2;
  const f0 = rand(130, 180);

  // throat: a tone plus one an octave down for growl, both shaking randomly
  const throat = ctx.createGain();
  throat.gain.value = 0.4;
  [
    [1, 0.7],
    [0.5, 0.6],
  ].forEach(([m, lvl]) => {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0 * m * 0.8, t);
    osc.frequency.exponentialRampToValueAtTime(f0 * m * 1.2, t + dur * 0.3);
    osc.frequency.exponentialRampToValueAtTime(f0 * m * 0.65, t + dur);
    jitter(osc.frequency, 18, f0 * m * 0.07, t, end);
    const g = ctx.createGain();
    g.gain.value = lvl;
    osc.connect(g);
    g.connect(throat);
    osc.start(t);
    osc.stop(end);
  });

  const torn = rasp(7);
  throat.connect(torn);
  const rattle = roughen(torn, t, end, rand(38, 60), 0.75); // creaky death rattle
  const hp = filter('highpass', 160, 0.7); // no low, buzzy rumble
  rattle.connect(hp);
  const mouth = formants(hp, [
    [520, 3, 1],
    [1150, 4, 0.8],
    [2500, 5, 0.5],
  ]);

  // wet, rough breath
  const air = noiseSource();
  const af = filter('bandpass', 1800, 0.7);
  const ag = ctx.createGain();
  ag.gain.value = 0.35;
  air.connect(af);
  af.connect(ag);
  air.start(t, Math.random());
  air.stop(end);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(0.65, t + 0.1);
  amp.gain.exponentialRampToValueAtTime(0.45, t + dur * 0.6);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  mouth.connect(amp);
  ag.connect(amp);
  out(amp, { ...o, vol: (o.vol ?? 1) * GROAN_VOLUME, reverb: 0.3 });
}

function scheduleScreech() {
  const wait = bloodMoon ? rand(3000, 8000) : rand(8000, 22000);
  screechTimer = setTimeout(() => {
    distantScreech();
    scheduleScreech();
  }, wait);
}

// ---------- ambient bed ----------

function startDrone() {
  const t = ctx.currentTime;
  const catacombs = world === 'catacombs';
  const isMaze = world !== 'forest'; // the funhouse keeps the maze drone
  const root = catacombs ? 34 : isMaze ? 46 : 55;

  // low, slightly detuned saws + a tritone for unease
  const defs = [
    ['sawtooth', root, 0.12],
    ['sawtooth', root * 1.012, 0.12],
    ['sine', root * 1.414, 0.08],
    ['sine', root * 2.0, 0.05],
  ];
  // Catacombs: deeper and closer - a sub an octave down and a tight,
  // resonant filter, like the weight of the earth overhead.
  if (catacombs) defs.push(['triangle', root * 0.5, 0.16], ['sine', root * 3.02, 0.03]);
  const lp = filter('lowpass', catacombs ? 170 : 220, catacombs ? 3.5 : 1.2);
  const bed = ctx.createGain();
  bed.gain.setValueAtTime(0.0001, t);
  bed.gain.exponentialRampToValueAtTime(1, t + 4);
  lp.connect(bed);
  bed.connect(ambBus);

  droneOscs = [];
  defs.forEach(([type, f, level]) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.value = level;
    o.connect(g);
    g.connect(lp);
    o.start(t);
    droneOscs.push(o);
    ambientNodes.push(o);
  });

  // slow breathing of the filter
  const lfo = ctx.createOscillator();
  const lfoG = ctx.createGain();
  lfo.frequency.value = 0.07;
  lfoG.gain.value = 110;
  lfo.connect(lfoG);
  lfoG.connect(lp.frequency);
  lfo.start(t);
  ambientNodes.push(lfo);
}

function startWind() {
  const t = ctx.currentTime;
  const forest = world === 'forest';
  const n = noiseSource();
  const bp = filter('bandpass', forest ? 500 : 300, 0.9);
  const g = ctx.createGain();
  g.gain.value = forest ? 0.22 : 0.09;

  // wind gusts: slow LFOs on pitch and volume
  const l1 = ctx.createOscillator();
  const l1g = ctx.createGain();
  l1.frequency.value = 0.11;
  l1g.gain.value = 180;
  l1.connect(l1g);
  l1g.connect(bp.frequency);
  const l2 = ctx.createOscillator();
  const l2g = ctx.createGain();
  l2.frequency.value = 0.07;
  l2g.gain.value = forest ? 0.12 : 0.05;
  l2.connect(l2g);
  l2g.connect(g.gain);

  n.connect(bp);
  bp.connect(g);
  g.connect(ambBus);
  [n, l1, l2].forEach((x) => {
    x.start(t);
    ambientNodes.push(x);
  });
}

// Maze only: cold metallic pings echoing somewhere in the dark.
function schedulePing() {
  pingTimer = setTimeout(() => {
    if (ctx && !muted && ctx.state === 'running' && world === 'maze') {
      const t = ctx.currentTime;
      const s = ctx.createOscillator();
      s.type = 'sine';
      s.frequency.value = rand(900, 2200);
      const g = ctx.createGain();
      env(g, t, 0.005, 0.1, 2.0);
      s.connect(g);
      s.start(t);
      s.stop(t + 2.2);
      out(g, { pan: rand(-0.8, 0.8), reverb: 1.0, bus: ambBus });
    }
    schedulePing();
  }, rand(6000, 16000));
}

// ---------- catacombs: water and stone ----------

// A water drop landing in a puddle somewhere close: a falling "plink",
// sometimes followed by a smaller second drop.
function drip() {
  const t = ctx.currentTime;
  const drops = Math.random() < 0.3 ? 2 : 1;
  const pan = rand(-0.85, 0.85);
  const vol = rand(0.25, 0.7);
  for (let i = 0; i < drops; i++) {
    const st = t + i * rand(0.09, 0.2);
    const f0 = rand(1300, 2400) * (i ? 1.25 : 1);
    const s = sweep('sine', f0, f0 * 0.42, st, 0.06);
    const g = ctx.createGain();
    env(g, st, 0.002, i ? 0.08 : 0.14, 0.09);
    s.connect(g);
    out(g, { pan, vol, reverb: 1.3, bus: ambBus });
  }
}

function scheduleDrip() {
  dripTimer = setTimeout(() => {
    if (ctx && !muted && ctx.state === 'running' && world === 'catacombs') drip();
    scheduleDrip();
  }, rand(1200, 5200));
}

// A stone slab dragged somewhere far off: grinding noise through a slowly
// wandering band-pass, with an uneven, juddering level.
function stoneScrape() {
  const t = ctx.currentTime;
  const dur = rand(1.4, 3.0);
  const n = noiseSource();
  const bp = filter('bandpass', 240, 2.5);
  bp.frequency.setValueAtTime(rand(160, 240), t);
  bp.frequency.linearRampToValueAtTime(rand(380, 560), t + dur * 0.45);
  bp.frequency.linearRampToValueAtTime(rand(180, 260), t + dur);
  const judder = roughen(bp, t, t + dur + 0.2, rand(9, 16), 0.6);
  const lp = filter('lowpass', 900, 0.7);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5, t + 0.3);
  g.gain.setValueAtTime(0.5, t + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(bp);
  judder.connect(lp);
  lp.connect(g);
  n.start(t, Math.random());
  n.stop(t + dur + 0.2);
  out(g, { pan: rand(-0.9, 0.9), vol: rand(0.14, 0.24), reverb: 1.4, bus: ambBus });
}

function scheduleScrape() {
  scrapeTimer = setTimeout(() => {
    if (ctx && !muted && ctx.state === 'running' && world === 'catacombs') stoneScrape();
    scheduleScrape();
  }, rand(12000, 28000));
}

// ---------- funhouse music box ----------

// An original waltz in A minor: [semitones from A4, beats]. null = rest.
const WALTZ = [
  [0, 1], [3, 1], [7, 1], [12, 2], [10, 1],
  [8, 1], [7, 1], [3, 1], [5, 2], [null, 1],
  [7, 1], [8, 1], [7, 1], [3, 1], [2, 1], [0, 1],
  [-2, 1], [-5, 1], [-1, 1], [0, 2], [null, 1],
];
// Each comb tooth is bent a different amount: the box is out of tune the
// same way every time, which is creepier than random detune.
const COMB_ERROR = { '-5': -38, '-2': 22, '-1': -14, 0: 9, 2: -27, 3: 31, 5: -19, 7: 16, 8: -33, 10: 26, 12: -21 };
const A4 = 440;
const semitone = (n) => A4 * Math.pow(2, n / 12);

// One plucked steel tine: a sine plus a bright inharmonic overtone, ringing out.
// Only the carousel tracks its notes (stopAmbient cuts it off); the short
// phrases end on their own.
function musicBoxNote(t, freq, { vol = 0.2, decay = 1.6, cents = 0, dest, reverb = 0.6, pan = 0, track = false }) {
  const mix = ctx.createGain();
  [
    [1, 1, decay],
    [4.2, 0.22, decay * 0.35],
    [2, 0.12, decay * 0.6],
  ].forEach(([mult, level, d]) => {
    const s = ctx.createOscillator();
    s.type = 'sine';
    s.frequency.value = freq * mult;
    s.detune.value = cents;
    const g = ctx.createGain();
    env(g, t, 0.003, vol * level, d);
    s.connect(g);
    g.connect(mix);
    s.start(t);
    s.stop(t + d + 0.1);
    if (track) tuneNodes.push(s);
  });
  // tiny mechanical tick of the pin
  const tick = noiseBurst(t, 0.012, 'highpass', 5000, 5000);
  const tg = ctx.createGain();
  env(tg, t, 0.001, vol * 0.25, 0.01);
  tick.connect(tg);
  tg.connect(mix);
  if (dest) mix.connect(dest);
  else out(mix, { pan, reverb });
  return mix;
}

// Distant, warped fragment of the waltz drifting across the fairground:
// slow, sagging pitch, notes that drop out.
function distantMusicBox() {
  if (!ctx || muted || ctx.state !== 'running' || world !== 'funhouse') return;
  const t0 = ctx.currentTime + 0.05;
  const far = filter('lowpass', 2200, 0.7);
  const sum = ctx.createGain();
  far.connect(sum);
  out(sum, { pan: rand(-0.9, 0.9), vol: rand(0.35, 0.6), reverb: 1.2, bus: ambBus });
  const start = Math.floor(Math.random() * 8);
  const length = 6 + Math.floor(Math.random() * 8);
  const beat = rand(0.48, 0.7);
  const sag = rand(-60, -20); // the whole phrase droops as the spring runs down
  let t = t0;
  for (let i = 0; i < length; i++) {
    const [n, beats] = WALTZ[(start + i) % WALTZ.length];
    if (n !== null && Math.random() > 0.2) {
      const cents = (COMB_ERROR[n] || 0) + sag * (i / length) + rand(-12, 12);
      musicBoxNote(t, semitone(n + 12), { vol: 0.16, decay: 2.2, cents, dest: far });
    }
    t += beat * beats * (1 + i * 0.03);
  }
}

function scheduleMusicBox() {
  musicBoxTimer = setTimeout(() => {
    distantMusicBox();
    scheduleMusicBox();
  }, rand(14000, 30000));
}

// The music box slowing to a stop over ~2 s, pitch sliding down with it.
function musicBoxWindDown(o) {
  const t0 = ctx.currentTime;
  let t = t0;
  let gap = 0.13;
  for (let i = 0; i < 9 && t - t0 < 1.9; i++) {
    const [n] = WALTZ[i % WALTZ.length];
    const note = n === null ? 7 : n;
    const cents = (COMB_ERROR[note] || 0) - i * i * 9;
    musicBoxNote(t, semitone(note + 12), { vol: 0.24, decay: 1.2 + i * 0.12, cents, pan: o.pan, reverb: 0.5 });
    // spring clicks between notes, slowing down too
    const click = noiseBurst(t + gap * 0.5, 0.02, 'bandpass', 3200, 2400, 3);
    const cg = ctx.createGain();
    env(cg, t + gap * 0.5, 0.001, 0.08, 0.02);
    click.connect(cg);
    out(cg, o);
    t += gap;
    gap *= 1.32;
  }
  // final low, stretched note
  musicBoxNote(t, semitone(-5), { vol: 0.22, decay: 2.4, cents: -70, pan: o.pan, reverb: 0.8 });
}

// The carousel: the waltz with an oom-pah bass, warbling pitch (a stretched
// cylinder) and a fixed out-of-tune comb. It slows down at the end.
function carouselTune(o, duration) {
  stopTunes();
  const t0 = ctx.currentTime + 0.05;
  const bus = ctx.createGain();
  bus.gain.setValueAtTime(1, t0);
  bus.gain.setValueAtTime(1, t0 + duration - 0.8);
  bus.gain.exponentialRampToValueAtTime(0.0001, t0 + duration + 0.6);
  out(bus, { pan: o.pan || 0, vol: o.vol ?? 1, reverb: 0.5 });
  tuneNodes.push({ stop: () => bus.disconnect() });
  let t = t0;
  let beat = 0.3;
  let i = 0;
  while (t < t0 + duration) {
    const [n, beats] = WALTZ[i % WALTZ.length];
    const elapsed = t - t0;
    const wow = Math.sin(elapsed * 2 * Math.PI * 0.35) * 28;
    const windDown = elapsed > duration - 2 ? (elapsed - (duration - 2)) / 2 : 0;
    if (n !== null) {
      musicBoxNote(t, semitone(n + 12), {
        vol: 0.2,
        decay: 1.1,
        cents: (COMB_ERROR[n] || 0) + wow - windDown * 120,
        dest: bus,
        track: true,
      });
    }
    // oom-pah: low note on beat one of each bar, chords after
    if (i % 3 === 0) {
      const bass = ctx.createOscillator();
      bass.type = 'triangle';
      bass.frequency.value = semitone(i % 6 === 0 ? -24 : -17);
      bass.detune.value = wow * 0.5 - windDown * 120;
      const bg = ctx.createGain();
      env(bg, t, 0.01, 0.16, 0.45);
      bass.connect(bg);
      bg.connect(bus);
      bass.start(t);
      bass.stop(t + 0.6);
      tuneNodes.push(bass);
    }
    t += beat * beats;
    beat *= 1 + windDown * 0.08;
    i++;
  }
}

function stopTunes() {
  tuneNodes.forEach((n) => {
    try {
      n.stop();
    } catch (e) {
      /* already stopped */
    }
  });
  tuneNodes = [];
}

// ---------- heartbeat (low health) ----------

function beat() {
  if (!ctx || muted || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  [0, 0.17].forEach((dt, i) => {
    const s = sweep('sine', 70, 38, t + dt, 0.14);
    const g = ctx.createGain();
    env(g, t + dt, 0.005, i ? 0.6 : 0.9, 0.14);
    s.connect(g);
    out(g, { vol: 1 });
  });
}

function scheduleHeart() {
  clearTimeout(heartTimer);
  heartTimer = null;
  if (health > 0.35 || health <= 0) return;
  const interval = 450 + health * 1500; // faster as health drops
  heartTimer = setTimeout(() => {
    beat();
    scheduleHeart();
  }, interval);
}

// ---------- public API ----------

export const audio = {
  // MUST be called from a user gesture (click on Start). Safe to call twice.
  init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    noiseBuf = makeNoiseBuffer();

    const comp = ctx.createDynamicsCompressor(); // keeps loud explosions from clipping
    master = ctx.createGain();
    master.gain.value = muted ? 0 : volume;
    sfxBus = ctx.createGain();
    ambBus = ctx.createGain();
    ambBus.gain.value = 0.9;
    reverbIn = makeReverb(3, 3);
    const revOut = ctx.createGain();
    revOut.gain.value = 0.6;
    reverbIn.connect(revOut);

    sfxBus.connect(comp);
    ambBus.connect(comp);
    revOut.connect(comp);
    comp.connect(master);
    master.connect(ctx.destination);
    if (ctx.state === 'suspended') ctx.resume();
  },

  // Begin the ambient bed. world: 'maze' | 'forest' | 'funhouse' | 'catacombs'
  startAmbient(w = 'maze') {
    if (!ctx) return;
    this.stopAmbient();
    world = w;
    startDrone();
    if (world !== 'catacombs') startWind(); // no wind underground
    scheduleScreech();
    if (world === 'maze') schedulePing();
    if (world === 'funhouse') scheduleMusicBox();
    if (world === 'catacombs') {
      scheduleDrip();
      scheduleScrape();
    }
  },

  stopAmbient() {
    ambientNodes.forEach((n) => {
      try {
        n.stop();
      } catch (e) {
        /* already stopped */
      }
    });
    ambientNodes = [];
    droneOscs = [];
    clearTimeout(screechTimer);
    clearTimeout(answerTimer);
    clearTimeout(pingTimer);
    clearTimeout(musicBoxTimer);
    clearTimeout(dripTimer);
    clearTimeout(scrapeTimer);
    clearTimeout(heartTimer);
    stopTunes();
  },

  // Fire a weapon sound. opts: { pan: -1..1, vol: 0..1 }
  weapon(name, opts = {}) {
    if (!ctx || muted) return;
    const fn = weapons[name];
    if (fn) fn(opts);
  },

  // Any one-shot event: 'cleaverHit', 'netHit', 'hurt', 'shard',
  // 'exitUnlocked', 'altar', 'groan', 'caw', in the funhouse
  // 'shiftWarning' and 'carousel' ({ duration }), and in the catacombs
  // 'flashlight' ({ on }), 'lowBattery' and 'candleSnuff'.
  play(name, opts = {}) {
    if (!ctx || muted) return;
    const fn = events[name];
    if (fn) fn(opts);
  },

  // distance: 0 (right next to you) .. 1 (far away)
  explosion(opts = {}, distance = 0) {
    if (!ctx || muted) return;
    events.explosion(opts, distance);
  },

  // Blood Moon: drone drops in pitch and gets sinister, screeches come faster.
  setBloodMoon(on) {
    bloodMoon = !!on;
    if (!ctx) return;
    const t = ctx.currentTime;
    droneOscs.forEach((o) => {
      o.detune.setValueAtTime(o.detune.value, t);
      o.detune.linearRampToValueAtTime(on ? -300 : 0, t + 3);
    });
    if (on) gong({}, 70, 1.2);
    clearTimeout(screechTimer);
    if (ambientNodes.length) scheduleScreech(); // restart with the new pace
  },

  // 0..1. Heartbeat starts below 35% and speeds up as it falls.
  setHealth(frac) {
    const wasLow = health <= 0.35;
    health = clamp(frac, 0, 1);
    if (!wasLow || !heartTimer) scheduleHeart();
  },

  setVolume(v) {
    volume = clamp(v, 0, 1);
    if (master) master.gain.value = muted ? 0 : volume;
  },

  setMuted(m) {
    muted = !!m;
    if (master) master.gain.value = muted ? 0 : volume;
  },

  toggleMute() {
    this.setMuted(!muted);
    return muted;
  },

  // Pause when the tab is hidden, resume when it returns.
  suspend() {
    if (ctx) ctx.suspend();
  },
  resume() {
    if (ctx) ctx.resume();
  },
};
