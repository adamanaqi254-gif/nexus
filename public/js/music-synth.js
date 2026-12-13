/* =====================================================================
   NEXUS – music-synth.js
   Generates ORIGINAL, royalty-free music right in the browser.

   WHY GENERATE MUSIC?
   The brief says: no copyrighted music. Instead of hot-linking audio
   files from somewhere on the internet (which may disappear or have
   unclear licences), we compose short tracks with code.

   HOW IT WORKS
   1. An OfflineAudioContext renders audio as fast as the CPU allows
      (much faster than real time) instead of playing it to speakers.
   2. We schedule oscillators (tones), filtered noise (drums, rain) and
      echo effects on a timeline – like a tiny music sequencer.
   3. The result is encoded as a WAV file (a Blob) that a normal
      <audio> element can play, seek and show progress for.
   A seeded random generator makes every track sound the same each time.
   ===================================================================== */

const MusicSynth = (() => {
  const SAMPLE_RATE = 32000; // plenty for synth music, ~30% smaller than 44.1kHz

  /* ----------------------------- Utilities ----------------------------- */

  /** Seeded pseudo-random numbers (mulberry32): same seed → same "random" melody. */
  function seededRandom(seed) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** MIDI note number → frequency in Hz (69 = A4 = 440Hz). */
  const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);
  const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

  /**
   * JUST-IN-TIME SCHEDULING (performance)
   * If we created all ~600 notes up front, every one of them would sit in
   * the audio graph from second 0 and be processed on every audio block –
   * rendering took ~15 seconds. Instead, while a track is being built we
   * only RECORD each note as a "job" with its start time. generate() then
   * pauses rendering every few seconds (OfflineAudioContext.suspend) and
   * creates just the notes for the next chunk. Result: ~5–10× faster.
   */
  let jobQueue = null;
  function at(time, job) {
    if (jobQueue) jobQueue.push({ time, job });
    else job();
  }

  /**
   * Play one tone with a simple envelope:
   * silence → (attack) → peak → hold for `dur` → (release) → silence
   */
  function tone(ctx, dest, options) {
    at(options.start, () => toneNow(ctx, dest, options));
  }

  function toneNow(ctx, dest, { midi, start, dur = 0, type = 'sine', gain = 0.2, attack = 0.01, release = 0.4, detune = 0 }) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq(midi);
    osc.detune.value = detune;

    const peak = start + attack;
    const hold = start + Math.max(dur, attack);
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(gain, peak);
    if (hold > peak) env.gain.setValueAtTime(gain, hold);
    env.gain.exponentialRampToValueAtTime(0.0001, hold + release);

    osc.connect(env).connect(dest);
    osc.start(start);
    osc.stop(hold + release + 0.05);
  }

  /** A buffer of white noise – the raw material for drums, hi-hats and rain. */
  function makeNoise(ctx, rng, seconds = 2) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = rng() * 2 - 1;
    return buffer;
  }

  /**
   * PERFORMANCE: hits of the same kind share ONE filter ("bus"), like a
   * mixing desk channel. Creating a new filter for each of the hundreds of
   * hi-hats made rendering ~6× slower, because every filter kept running
   * until the end of the track.
   */
  const filterBuses = new WeakMap(); // destination node → Map("type:cutoff:q" → filter)
  function sharedFilter(ctx, dest, type, cutoff, q) {
    if (!filterBuses.has(dest)) filterBuses.set(dest, new Map());
    const buses = filterBuses.get(dest);
    const key = `${type}:${cutoff}:${q}`;
    if (!buses.has(key)) {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = cutoff;
      f.Q.value = q;
      f.connect(dest);
      buses.set(key, f);
    }
    return buses.get(key);
  }

  /** A short burst of filtered noise (snare, hi-hat, raindrop, vinyl crackle). */
  function noiseHit(ctx, dest, noise, options) {
    at(options.start, () => noiseHitNow(ctx, dest, noise, options));
  }

  function noiseHitNow(ctx, dest, noise, { start, gain = 0.1, release = 0.1, filter = 'highpass', cutoff = 6000, q = 0.7 }) {
    const src = ctx.createBufferSource();
    const env = ctx.createGain();
    src.buffer = noise;
    env.gain.setValueAtTime(gain, start);
    env.gain.exponentialRampToValueAtTime(0.0001, start + release);
    src.connect(env).connect(sharedFilter(ctx, dest, filter, cutoff, q));
    const offset = (start * 7.31) % (noise.duration - release - 0.1); // vary the noise slice
    src.start(start, Math.max(0, offset));
    src.stop(start + release + 0.05);
  }

  /** Kick drum: a sine wave whose pitch drops quickly from 140Hz to 45Hz. */
  function kick(ctx, dest, start, gain = 0.8) {
    at(start, () => kickNow(ctx, dest, start, gain));
  }

  function kickNow(ctx, dest, start, gain) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.frequency.setValueAtTime(140, start);
    osc.frequency.exponentialRampToValueAtTime(45, start + 0.12);
    env.gain.setValueAtTime(gain, start);
    env.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
    osc.connect(env).connect(dest);
    osc.start(start);
    osc.stop(start + 0.45);
  }

  /** Echo effect: a delay line that feeds back into itself through a filter. */
  function createEcho(ctx, dest, { time = 0.35, feedback = 0.35, wet = 0.3, tone: cutoff = 2500 } = {}) {
    const input = ctx.createGain();
    const delay = ctx.createDelay(2);
    const fb = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const wetGain = ctx.createGain();
    delay.delayTime.value = time;
    fb.gain.value = feedback;
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    wetGain.gain.value = wet;

    input.connect(dest);                                   // dry signal
    input.connect(delay).connect(filter).connect(fb).connect(delay); // feedback loop
    filter.connect(wetGain).connect(dest);                 // echoes
    return input;
  }

  function lowpass(ctx, dest, cutoff, q = 0.5) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    f.Q.value = q;
    f.connect(dest);
    return f;
  }

  /** Master bus: fade in/out + compressor so nothing ever clips. */
  function createMaster(ctx, duration) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.25;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0, 0);
    master.gain.linearRampToValueAtTime(0.9, 1.5);
    master.gain.setValueAtTime(0.9, duration - 3.5);
    master.gain.linearRampToValueAtTime(0, duration - 0.1);
    master.connect(comp).connect(ctx.destination);
    return master;
  }

  /* ------------------------------ The tracks --------------------------- */

  /** Lo-fi hip hop: jazzy 7th chords, soft drums, sparse melody, vinyl crackle. */
  function buildLofi(ctx, out, rng, {
    bpm,
    bars,
    chords = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]], // Fmaj7 Em7 Dm7 Cmaj7
    scale = [72, 74, 76, 79, 81, 84],
  }) {
    const beat = 60 / bpm;
    const bar = beat * 4;
    const noise = makeNoise(ctx, rng);
    const warm = lowpass(ctx, out, 4200);
    const padBus = createEcho(ctx, lowpass(ctx, warm, 1500), { time: beat * 0.75, feedback: 0.3, wet: 0.25 });
    const leadBus = createEcho(ctx, warm, { time: beat * 0.75, feedback: 0.4, wet: 0.35, tone: 3000 });

    for (let b = 0; b < bars; b++) {
      const t0 = b * bar + 0.05;
      const chord = chords[b % chords.length];

      chord.forEach((n) => [-7, 7].forEach((detune) =>
        tone(ctx, padBus, { midi: n, start: t0, dur: bar - 0.35, type: 'triangle', gain: 0.032, attack: 0.25, release: 0.9, detune })));

      tone(ctx, warm, { midi: chord[0] - 12, start: t0, dur: beat * 1.4, gain: 0.22, release: 0.25 });
      tone(ctx, warm, { midi: chord[0] - 12, start: t0 + beat * 2.5, dur: beat * 0.9, gain: 0.16, release: 0.25 });

      const drums = b >= 2 && b < bars - 1;
      for (let i = 0; i < 4 && drums; i++) {
        const t = t0 + i * beat;
        if (i === 0 || i === 2) kick(ctx, warm, t, 0.75);
        if (i === 2 && b % 2) kick(ctx, warm, t + beat * 0.5, 0.45);
        if (i === 1 || i === 3) noiseHit(ctx, warm, noise, { start: t, gain: 0.16, release: 0.18, filter: 'bandpass', cutoff: 1800, q: 0.8 });
        noiseHit(ctx, warm, noise, { start: t, gain: 0.03, release: 0.05, cutoff: 7000 });
        noiseHit(ctx, warm, noise, { start: t + beat * 0.58, gain: 0.022, release: 0.04, cutoff: 7000 }); // swung off-beat
      }

      if (b >= 4 && b < bars - 2) {
        for (let e = 0; e < 8; e++) {
          if (rng() < 0.28) {
            const midi = pick(rng, scale);
            const t = t0 + e * beat * 0.5;
            tone(ctx, leadBus, { midi, start: t, gain: 0.07, attack: 0.005, release: 0.9 });
            tone(ctx, leadBus, { midi: midi + 12, start: t, type: 'triangle', gain: 0.012, attack: 0.005, release: 0.4 });
          }
        }
      }
    }

    // Vinyl crackle
    const total = bars * bar;
    for (let t = 0.2; t < total; t += 0.1 + rng() * 0.5) {
      noiseHit(ctx, out, noise, { start: t, gain: 0.01 + rng() * 0.025, release: 0.008, cutoff: 2500 });
    }
  }

  /** Ambient: a slow drone, evolving filtered pads and echoing bell tones. */
  function buildAmbient(ctx, out, rng, { seconds }) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 750;
    filter.Q.value = 2;
    filter.connect(out);

    // An LFO (low-frequency oscillator) slowly sweeps the filter → "breathing" pads
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    lfo.frequency.value = 0.06;
    lfoDepth.gain.value = 350;
    lfo.connect(lfoDepth).connect(filter.frequency);
    lfo.start(0);
    lfo.stop(seconds);

    tone(ctx, out, { midi: 38, start: 0, dur: seconds - 6, gain: 0.1, attack: 4, release: 4 });
    tone(ctx, out, { midi: 45, start: 2, dur: seconds - 9, gain: 0.05, attack: 4, release: 4 });

    const chords = [[50, 57, 60, 64, 69], [46, 53, 58, 62, 65], [41, 48, 53, 57, 64], [48, 55, 60, 64, 67]];
    const chordLen = 8;
    for (let i = 0; i * chordLen < seconds - 4; i++) {
      chords[i % chords.length].forEach((n) => [-8, 8].forEach((detune) =>
        tone(ctx, filter, { midi: n, start: i * chordLen, dur: chordLen - 1, type: 'sawtooth', gain: 0.018, attack: 3, release: 3, detune })));
    }

    const bells = createEcho(ctx, out, { time: 0.42, feedback: 0.45, wet: 0.45, tone: 3500 });
    const scale = [74, 76, 77, 81, 84, 86];
    for (let t = 4; t < seconds - 7; t += 0.8 + rng() * 1.6) {
      const midi = pick(rng, scale);
      tone(ctx, bells, { midi, start: t, gain: 0.045, attack: 0.005, release: 3.5 });
      // A quieter partial at 2.76× the frequency gives a metallic, bell-like colour
      at(t, () => {
        const partial = ctx.createOscillator();
        const g = ctx.createGain();
        partial.frequency.value = freq(midi) * 2.76;
        g.gain.setValueAtTime(0.012, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
        partial.connect(g).connect(bells);
        partial.start(t);
        partial.stop(t + 1.3);
      });
    }
  }

  /** Rain & keys: filtered-noise rain, droplets and a gentle piano-like arpeggio. */
  function buildRain(ctx, out, rng, { seconds }) {
    const noise = makeNoise(ctx, rng, 4);

    // Continuous rain = looping noise through two filter "layers"
    [[400, 3500, 0.075], [80, 700, 0.06]].forEach(([low, high, gain]) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = low;
      const lp = lowpass(ctx, out, high);
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(hp).connect(g).connect(lp);
      src.start(0, rng() * 2);
      src.stop(seconds);
    });

    for (let t = 0.3; t < seconds - 1; t += 0.15 + rng() * 0.6) {
      noiseHit(ctx, out, noise, { start: t, gain: 0.01 + rng() * 0.03, release: 0.03, cutoff: 3200 });
    }

    const keys = createEcho(ctx, lowpass(ctx, out, 3800), { time: 0.55, feedback: 0.35, wet: 0.3 });
    const beat = 60 / 66;
    const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 62, 64], [55, 59, 62, 64]]; // Am7 Fmaj7 Cadd9 G6
    const pattern = [0, 1, 2, 3, 2, 1, 2, 3];
    const chordLen = beat * 8;

    for (let c = 0; 3 + (c + 1) * chordLen < seconds - 2; c++) {
      const t0 = 3 + c * chordLen;
      const chord = chords[c % chords.length];
      tone(ctx, keys, { midi: chord[0] - 12, start: t0, dur: chordLen * 0.8, gain: 0.08, attack: 0.02, release: 1.2 });
      for (let i = 0; i < 16; i++) {
        if (rng() < 0.15) continue; // leave gaps for a human, relaxed feel
        const midi = chord[pattern[i % pattern.length]] + 12;
        const t = t0 + i * beat * 0.5;
        const vel = 0.035 + rng() * 0.02;
        tone(ctx, keys, { midi, start: t, type: 'triangle', gain: vel, attack: 0.005, release: 1.6 });
        tone(ctx, keys, { midi, start: t, gain: vel * 0.8, attack: 0.005, release: 1.2 });
      }
    }
  }

  /** Synthwave: driving bass, four-on-the-floor drums, lush pads and a lead. */
  function buildSynthwave(ctx, out, rng, { bpm, bars }) {
    const beat = 60 / bpm;
    const bar = beat * 4;
    const noise = makeNoise(ctx, rng);
    const bassBus = lowpass(ctx, out, 650, 2);
    const padBus = createEcho(ctx, lowpass(ctx, out, 1800), { time: beat * 0.75, feedback: 0.35, wet: 0.3 });
    const leadBus = createEcho(ctx, lowpass(ctx, out, 3200), { time: beat * 0.75, feedback: 0.4, wet: 0.4 });
    const snareBus = createEcho(ctx, out, { time: beat * 0.5, feedback: 0.2, wet: 0.2 });
    const roots = [45, 41, 48, 43];                                      // A F C G
    const chords = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]];

    for (let b = 0; b < bars; b++) {
      const t0 = b * bar + 0.05;
      const root = roots[b % 4];
      const chord = chords[b % 4];

      for (let e = 0; e < 8; e++) {
        tone(ctx, bassBus, { midi: root - 12, start: t0 + e * beat * 0.5, dur: beat * 0.3, type: 'sawtooth', gain: 0.1, attack: 0.005, release: 0.06 });
      }
      chord.forEach((n) => [-10, 10].forEach((detune) =>
        tone(ctx, padBus, { midi: n, start: t0, dur: bar - 0.3, type: 'sawtooth', gain: 0.022, attack: 0.3, release: 0.6, detune })));

      if (b >= 2 && b < bars - 1) {
        for (let i = 0; i < 4; i++) {
          const t = t0 + i * beat;
          kick(ctx, out, t, 0.7);
          if (i === 1 || i === 3) noiseHit(ctx, snareBus, noise, { start: t, gain: 0.2, release: 0.25, filter: 'bandpass', cutoff: 1500, q: 0.6 });
          noiseHit(ctx, out, noise, { start: t + beat * 0.5, gain: 0.04, release: 0.09, cutoff: 8000 });
        }
      }

      if (b >= 8 && b < bars - 2) {
        const leadNotes = [...chord.map((n) => n + 12), chord[0] + 24];
        for (let e = 0; e < 8; e++) {
          if (rng() < (e % 2 ? 0.25 : 0.55)) {
            tone(ctx, leadBus, { midi: pick(rng, leadNotes), start: t0 + e * beat * 0.5, dur: beat * 0.35, type: 'square', gain: 0.028, attack: 0.01, release: 0.25 });
          }
        }
      }
    }
  }

  /* ------------------------- More sound helpers ------------------------- */

  /** Route a sound to the left (-1) … right (+1) speaker. */
  function panned(ctx, dest, pan) {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(dest);
    return p;
  }

  /**
   * A tone whose pitch slides from one frequency to another.
   * Fast upward slides sound like bird chirps; tiny low ones like water drops.
   */
  function glide(ctx, dest, { start, from, to, dur, gain, type = 'sine', pan = 0 }) {
    at(start, () => {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(from, start);
      osc.frequency.exponentialRampToValueAtTime(to, start + dur);
      env.gain.setValueAtTime(0, start);
      env.gain.linearRampToValueAtTime(gain, start + Math.min(0.01, dur / 3));
      env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(env).connect(pan ? panned(ctx, dest, pan) : dest);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    });
  }

  /**
   * A plucked "ping" at an exact frequency (not a MIDI note), used for the
   * kalimba's metallic overtone, which is NOT a whole number of the note.
   */
  function ping(ctx, dest, { start, hz, gain, release }) {
    at(start, () => {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.frequency.value = hz;
      env.gain.setValueAtTime(0, start);
      env.gain.linearRampToValueAtTime(gain, start + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, start + release);
      osc.connect(env).connect(dest);
      osc.start(start);
      osc.stop(start + release + 0.05);
    });
  }

  /** A soft, piano-like note: a quick attack and a long natural decay (no hold). */
  function pianoNote(ctx, dest, midi, start, vel, decay = 2.4) {
    tone(ctx, dest, { midi, start, type: 'triangle', gain: vel, attack: 0.004, release: decay });
    tone(ctx, dest, { midi: midi + 12, start, gain: vel * 0.25, attack: 0.004, release: decay * 0.45 }); // brightness
    tone(ctx, dest, { midi, start, gain: vel * 0.5, attack: 0.004, release: decay * 1.2, detune: 4 }); // slight chorus = warmth
  }

  /**
   * A melody that moves mostly by small steps (like a singer would) instead of
   * jumping randomly: each new note is a few scale steps from the previous one.
   */
  function melodyWalker(rng, scale, startIndex) {
    let i = startIndex;
    return () => {
      i += pick(rng, [-2, -1, -1, 0, 1, 1, 2]);
      i = Math.max(0, Math.min(scale.length - 1, i));
      return scale[i];
    };
  }

  /* ----------------------------- New tracks ----------------------------- */

  /** Solo piano: a broken-chord left hand and a calm, stepwise right-hand melody. */
  function buildPiano(ctx, out, rng, { bpm, bars }) {
    const beat = 60 / bpm;
    const bar = beat * 4;
    const room = createEcho(ctx, lowpass(ctx, out, 5200), { time: beat * 1.5, feedback: 0.28, wet: 0.22, tone: 2200 });
    // C – Am – F – G, with added colour notes (Cmaj9, Am7, Fmaj7, Gsus/add9)
    const chords = [[36, 43, 52, 55, 59], [33, 40, 48, 52, 55], [29, 36, 45, 48, 52], [31, 38, 47, 50, 57]];
    const scale = [64, 65, 67, 69, 71, 72, 74, 76, 77, 79]; // C major, E4–G5
    const nextNote = melodyWalker(rng, scale, 4);
    const rhythms = [[0, 1, 2, 3], [0, 1.5, 2, 3], [0, 2, 3], [0, 1, 2], [0, 2], [0, 0.5, 1, 2, 3]];

    for (let b = 0; b < bars; b++) {
      const t0 = b * bar + 0.1;
      const c = chords[b % 4];
      // Left hand: root, fifth, then the colour notes, rising and falling
      [0, 1, 2, 3, 4, 3, 2, 1].forEach((k, i) =>
        pianoNote(ctx, room, c[k] + 12, t0 + i * beat * 0.5, i === 0 ? 0.075 : 0.045, 2.6));

      // Right hand enters after 2 bars and rests every 4th bar ("breathing" phrases)
      if (b >= 2 && b < bars - 1 && b % 4 !== 3) {
        for (const pos of pick(rng, rhythms)) {
          pianoNote(ctx, room, nextNote(), t0 + pos * beat, 0.06 + rng() * 0.025, 2.8);
        }
      }
    }
    pianoNote(ctx, room, 48, bars * bar + 0.1, 0.07, 3.5); // final low C
    pianoNote(ctx, room, 64, bars * bar + 0.1, 0.05, 3.5);
  }

  /** Café jazz: walking bass, ride cymbal with swing, brushes, electric-piano chords and vibes. */
  function buildJazz(ctx, out, rng, { bpm, bars }) {
    const beat = 60 / bpm;
    const bar = beat * 4;
    const swing = beat * 0.66;              // the "late" off-beat that makes jazz swing
    const noise = makeNoise(ctx, rng);
    const bass = lowpass(ctx, out, 900);
    const keys = lowpass(ctx, out, 2600);
    const vibes = createEcho(ctx, out, { time: beat * 0.75, feedback: 0.3, wet: 0.3, tone: 3000 });
    // ii – V – I – vi in F major (Gm9, C13, Fmaj9, Dm7), voiced without the root (the bass plays it)
    const progression = [
      { root: 43, third: 3, voicing: [58, 62, 65, 69] },
      { root: 48, third: 4, voicing: [58, 62, 64, 69] },
      { root: 41, third: 4, voicing: [57, 60, 64, 67] },
      { root: 50, third: 3, voicing: [57, 60, 62, 65] },
    ];
    const comping = [[0, 2 + 0.66], [1 + 0.66, 3], [0.66, 2], [0, 1 + 0.66, 3 + 0.66]];
    const vibeNotes = melodyWalker(rng, [65, 67, 69, 72, 74, 77, 79, 81], 3); // F major pentatonic

    for (let b = 0; b < bars; b++) {
      const t0 = b * bar + 0.05;
      const chord = progression[b % 4];
      const next = progression[(b + 1) % 4];

      // Walking bass: root → chord tone → fifth → a note one semitone from the NEXT root
      const walk = [chord.root, chord.root + chord.third, chord.root + 7, next.root + (rng() < 0.5 ? 1 : -1)];
      walk.forEach((midi, i) => {
        tone(ctx, bass, { midi, start: t0 + i * beat, dur: beat * 0.6, type: 'triangle', gain: 0.2, attack: 0.01, release: 0.18 });
        tone(ctx, bass, { midi: midi + 12, start: t0 + i * beat, dur: beat * 0.3, gain: 0.04, attack: 0.01, release: 0.1 });
      });

      const drums = b >= 1 && b < bars - 1;
      for (let i = 0; i < 4 && drums; i++) {
        const t = t0 + i * beat;
        noiseHit(ctx, out, noise, { start: t, gain: 0.035, release: 0.4, cutoff: 7500 });                        // ride
        if (i === 1 || i === 3) {
          noiseHit(ctx, out, noise, { start: t + swing, gain: 0.025, release: 0.25, cutoff: 7500 });             // ride "skip"
          noiseHit(ctx, out, noise, { start: t, gain: 0.045, release: 0.3, filter: 'bandpass', cutoff: 2400, q: 0.5 }); // brush
          noiseHit(ctx, out, noise, { start: t, gain: 0.03, release: 0.04, cutoff: 5000 });                       // hi-hat foot
        }
        if (i === 0) kick(ctx, out, t, 0.22);                                                                     // feathered kick
      }

      // Electric-piano comping
      for (const pos of pick(rng, comping)) {
        chord.voicing.forEach((n) =>
          tone(ctx, keys, { midi: n, start: t0 + pos * beat, dur: beat * 0.55, type: 'triangle', gain: 0.03, attack: 0.008, release: 0.5 }));
      }

      // Vibraphone melody in the middle of the track, in swung eighths with rests
      if (b >= 4 && b < bars - 3) {
        for (let e = 0; e < 8; e++) {
          if (rng() < 0.45) continue;
          const t = t0 + Math.floor(e / 2) * beat + (e % 2 ? swing : 0);
          const midi = vibeNotes();
          tone(ctx, vibes, { midi, start: t, gain: 0.05, attack: 0.004, release: 1.3 });
          tone(ctx, vibes, { midi: midi + 24, start: t, gain: 0.008, attack: 0.004, release: 0.3 }); // metal bar shimmer
        }
      }
    }
  }

  /** Ocean: rolling waves (filtered noise swelling in and out, moving across the stereo field) over a warm pad. */
  function buildOcean(ctx, out, rng, { seconds }) {
    const noise = makeNoise(ctx, rng, 4);

    // Constant deep rumble of the sea
    const rumble = ctx.createBufferSource();
    const rumbleGain = ctx.createGain();
    rumble.buffer = noise;
    rumble.loop = true;
    rumbleGain.gain.value = 0.05;
    rumble.connect(rumbleGain).connect(lowpass(ctx, out, 280));
    rumble.start(0);
    rumble.stop(seconds);

    // Each wave: noise whose volume AND brightness rise then fall over ~9 seconds
    for (let t = 0; t < seconds - 6; t += 4.5 + rng() * 3.5) {
      const peak = 0.12 + rng() * 0.08;
      const bright = 1100 + rng() * 1000;
      const pan = rng() * 1.4 - 0.7;
      const offset = rng() * 3;
      const length = 8 + rng() * 2;
      at(t, () => {
        const src = ctx.createBufferSource();
        const filter = ctx.createBiquadFilter();
        const env = ctx.createGain();
        src.buffer = noise;
        src.loop = true;
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(300, t);
        filter.frequency.linearRampToValueAtTime(bright, t + length * 0.35);  // wave breaks: brighter
        filter.frequency.exponentialRampToValueAtTime(350, t + length);       // foam fades: darker
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(peak, t + length * 0.35);
        env.gain.exponentialRampToValueAtTime(0.0001, t + length);
        src.connect(filter).connect(env).connect(panned(ctx, out, pan));
        src.start(t, offset);
        src.stop(t + length + 0.1);
      });
    }

    // Warm, slow pad underneath (A – F – G – Em, very soft)
    const pad = lowpass(ctx, out, 900);
    const chords = [[45, 52, 57, 64], [41, 48, 57, 60], [43, 50, 55, 62], [40, 47, 55, 59]];
    for (let i = 0; i * 10 < seconds - 6; i++) {
      chords[i % 4].forEach((n) => [-6, 6].forEach((detune) =>
        tone(ctx, pad, { midi: n, start: 2 + i * 10, dur: 8, type: 'triangle', gain: 0.016, attack: 3.5, release: 3.5, detune })));
    }
  }

  /** Forest: a babbling stream, water drops, distant birds and a gentle kalimba. */
  function buildForest(ctx, out, rng, { seconds }) {
    const noise = makeNoise(ctx, rng, 4);

    // Stream: two looping noise layers (a bright "splash" band and a low "flow")
    [['bandpass', 2200, 0.5, 0.045, -0.3], ['lowpass', 600, 0.7, 0.06, 0.3]].forEach(([type, cutoff, q, gain, pan]) => {
      const src = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      src.buffer = noise;
      src.loop = true;
      filter.type = type;
      filter.frequency.value = cutoff;
      filter.Q.value = q;
      g.gain.value = gain;
      src.connect(filter).connect(g).connect(panned(ctx, out, pan));
      src.start(0, rng() * 2);
      src.stop(seconds);
    });

    // Water drops: tiny, fast upward pitch slides
    for (let t = 0.5; t < seconds - 1; t += 0.12 + rng() * 0.5) {
      const from = 450 + rng() * 500;
      glide(ctx, out, { start: t, from, to: from * 1.9, dur: 0.035, gain: 0.012 + rng() * 0.012, pan: rng() * 1.6 - 0.8 });
    }

    // Birds: little groups of 2–4 chirps, somewhere left or right, every few seconds
    for (let t = 2; t < seconds - 4; t += 2.5 + rng() * 5) {
      const base = 2600 + rng() * 1500;
      const up = rng() < 0.6;
      const pan = rng() * 1.6 - 0.8;
      const count = 2 + Math.floor(rng() * 3);
      for (let k = 0; k < count; k++) {
        const s = t + k * (0.12 + rng() * 0.08);
        const from = base * (1 + k * 0.04);
        glide(ctx, out, { start: s, from, to: up ? from * 1.45 : from * 0.7, dur: 0.07 + rng() * 0.05, gain: 0.018, pan });
      }
    }

    // Kalimba: short phrases from the G major pentatonic scale, with an echo
    const kalimba = createEcho(ctx, lowpass(ctx, out, 5000), { time: 0.38, feedback: 0.3, wet: 0.3 });
    const nextNote = melodyWalker(rng, [67, 69, 71, 74, 76, 79, 81, 83, 86], 4);
    for (let t = 3; t < seconds - 5;) {
      const notes = 3 + Math.floor(rng() * 4);
      for (let k = 0; k < notes; k++, t += 0.3 + (rng() < 0.3 ? 0.3 : 0)) {
        const midi = nextNote();
        tone(ctx, kalimba, { midi, start: t, gain: 0.07, attack: 0.002, release: 1.5 });
        ping(ctx, kalimba, { start: t, hz: freq(midi) * 5.4, gain: 0.012, release: 0.12 }); // metallic tine overtone
      }
      t += 1.4 + rng() * 2; // pause between phrases
    }
  }

  /* --------------------------- Track catalogue ------------------------- */
  const barsToSeconds = (bpm, bars) => (bars * 4 * 60) / bpm + 2.5;

  const TRACKS = [
    { id: 'midnight-drift', title: 'Midnight Drift', artist: 'NEXUS Studio · Lo-fi', colors: ['#6366F1', '#1E1B4B'], seed: 11, options: { bpm: 76, bars: 20 }, build: buildLofi },
    { id: 'deep-focus', title: 'Deep Focus', artist: 'NEXUS Studio · Ambient', colors: ['#0EA5E9', '#1E3A8A'], seed: 23, options: { seconds: 64 }, build: buildAmbient },
    { id: 'soft-rain', title: 'Soft Rain', artist: 'NEXUS Studio · Rain & Keys', colors: ['#14B8A6', '#134E4A'], seed: 37, options: { seconds: 62 }, build: buildRain },
    { id: 'night-drive', title: 'Night Drive', artist: 'NEXUS Studio · Synthwave', colors: ['#EC4899', '#4C1D95'], seed: 51, options: { bpm: 96, bars: 24 }, build: buildSynthwave },
    // Study collection
    { id: 'morning-library', title: 'Morning Library', artist: 'NEXUS Studio · Piano', colors: ['#F5F5F4', '#57534E'], seed: 61, options: { bpm: 66, bars: 22 }, build: buildPiano },
    { id: 'cafe-corner', title: 'Café Corner', artist: 'NEXUS Studio · Café Jazz', colors: ['#D97706', '#451A03'], seed: 73, options: { bpm: 100, bars: 32 }, build: buildJazz },
    { id: 'ocean-waves', title: 'Ocean Waves', artist: 'NEXUS Studio · Waves & Pad', colors: ['#38BDF8', '#0C4A6E'], seed: 89, options: { seconds: 84 }, build: buildOcean },
    { id: 'forest-stream', title: 'Forest Stream', artist: 'NEXUS Studio · Nature & Kalimba', colors: ['#84CC16', '#14532D'], seed: 97, options: { seconds: 78 }, build: buildForest },
    {
      id: 'sunset-study', title: 'Sunset Study', artist: 'NEXUS Studio · Lo-fi', colors: ['#FB923C', '#7C2D12'], seed: 103,
      // Dm7 – G7 – Cmaj7 – Am7 with a D-centred melody: same lo-fi engine, different song
      options: { bpm: 72, bars: 24, chords: [[50, 53, 57, 60], [55, 59, 62, 65], [48, 52, 55, 59], [57, 60, 64, 67]], scale: [74, 76, 79, 81, 83, 86] },
      build: buildLofi,
    },
  ].map((t) => ({ ...t, duration: t.options.seconds ?? barsToSeconds(t.options.bpm, t.options.bars) }));

  /* ----------------------------- WAV encoder --------------------------- */
  /**
   * Convert rendered audio into a WAV file: a 44-byte header followed by
   * 16-bit samples, alternating left/right ("interleaved").
   */
  function toWav(buffer) {
    const channels = buffer.numberOfChannels;
    const length = buffer.length;
    const bytes = length * channels * 2;
    const view = new DataView(new ArrayBuffer(44 + bytes));
    const writeString = (offset, s) => [...s].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + bytes, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);                          // fmt chunk size
    view.setUint16(20, 1, true);                           // PCM format
    view.setUint16(22, channels, true);
    view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * channels * 2, true); // byte rate
    view.setUint16(32, channels * 2, true);                // block align
    view.setUint16(34, 16, true);                          // bits per sample
    writeString(36, 'data');
    view.setUint32(40, bytes, true);

    const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
    let offset = 44;
    for (let i = 0; i < length; i++) {
      for (let c = 0; c < channels; c++) {
        const s = Math.max(-1, Math.min(1, data[c][i]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        offset += 2;
      }
    }
    return new Blob([view], { type: 'audio/wav' });
  }

  /**
   * Loudness normalisation: scale every track to the same average level
   * (RMS), so switching from lo-fi to ambient doesn't suddenly get quiet.
   * The gain is capped so the loudest sample never exceeds 0.95 (no clipping).
   */
  function normalize(buffer, targetRms = 0.12) {
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
    let sum = 0;
    let peak = 0;
    for (const data of channels) {
      for (let i = 0; i < data.length; i++) {
        sum += data[i] * data[i];
        peak = Math.max(peak, Math.abs(data[i]));
      }
    }
    const rms = Math.sqrt(sum / (buffer.length * channels.length));
    if (!rms || !peak) return;
    const gain = Math.min(targetRms / rms, 0.95 / peak);
    for (const data of channels) for (let i = 0; i < data.length; i++) data[i] *= gain;
  }

  /**
   * Render a track by id and return it as a WAV Blob.
   * @returns {Promise<Blob>}
   */
  async function generate(id) {
    const track = TRACKS.find((t) => t.id === id);
    if (!track) throw new Error(`Unknown track "${id}"`);
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) throw new Error('Web Audio is not supported in this browser');

    const ctx = new OfflineCtx(2, Math.ceil(SAMPLE_RATE * track.duration), SAMPLE_RATE);
    const master = createMaster(ctx, track.duration);

    // 1. Build the track, but only RECORD the notes (see "just-in-time scheduling")
    jobQueue = [];
    let jobs;
    try {
      track.build(ctx, master, seededRandom(track.seed), track.options);
    } finally {
      jobs = jobQueue;
      jobQueue = null;
    }

    // 2. Group notes into 2-second chunks
    const CHUNK = 2;
    const chunks = new Map();
    for (const { time, job } of jobs) {
      const c = Math.max(0, Math.floor(time / CHUNK));
      if (!chunks.has(c)) chunks.set(c, []);
      chunks.get(c).push(job);
    }

    // 3. Create the first chunk now; pause rendering just before each later chunk to create it
    (chunks.get(0) || []).forEach((job) => job());
    for (const [c, chunkJobs] of chunks) {
      const suspendAt = c * CHUNK - 0.25;
      if (c === 0 || suspendAt >= track.duration) continue;
      ctx.suspend(suspendAt).then(() => {
        chunkJobs.forEach((job) => job());
        ctx.resume();
      });
    }

    const rendered = await ctx.startRendering();
    normalize(rendered);
    return toWav(rendered);
  }

  return { TRACKS, generate };
})();
