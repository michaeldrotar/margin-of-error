// What the game sounds like: the effects, the background music and the instruments that make them, all in code.

const noises = new WeakMap();
function noiseBuffer(context) {
  if (!noises.has(context)) {
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate), samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    noises.set(context, buffer);
  }
  return noises.get(context);
}

// Times are in seconds and pitches in hertz. `glide` is how long a note takes to slide from one pitch to the other.
function instruments(context, out, start, pitch = 1, loudness = 1) {
  function envelope(at, time, level, attack) {
    const node = new GainNode(context, { gain: 0 }), begin = start + at;
    node.gain.setValueAtTime(0, begin);
    node.gain.linearRampToValueAtTime(level * loudness, begin + attack);
    node.gain.exponentialRampToValueAtTime(.0008, begin + time);
    return node;
  }
  function slide(param, at, from, to, glide) {
    param.setValueAtTime(from * pitch, start + at);
    if (to !== from) param.exponentialRampToValueAtTime(to * pitch, start + at + glide);
  }
  function run(source, at, time, offset) { source.start(start + at, offset); source.stop(start + at + time); return source; }

  function tone({ wave = 'sine', from, to = from, at = 0, time, glide = time, level, attack = .003, wobble, depth = .06, through = out }) {
    const source = new OscillatorNode(context, { type: wave });
    slide(source.frequency, at, from, to, glide);
    if (wobble) {
      const amount = new GainNode(context, { gain: from * depth * pitch });
      run(new OscillatorNode(context, { frequency: wobble }), at, time).connect(amount).connect(source.frequency);
    }
    run(source, at, time).connect(envelope(at, time, level, attack)).connect(through);
  }
  function noise({ filter = 'bandpass', from, to = from, at = 0, time, level, attack = .002, q = 1, through = out }) {
    const shape = new BiquadFilterNode(context, { type: filter, Q: q });
    slide(shape.frequency, at, from, to, time);
    run(new AudioBufferSourceNode(context, { buffer: noiseBuffer(context), loop: true }), at, time, Math.random()).connect(shape)
      .connect(envelope(at, time, level, attack)).connect(through);
  }
  // Something struck. Each part is a multiple of the pitch, its loudness and how long it rings.
  function strike({ at = 0, from, level, parts = [[1, 1, .09], [2.42, .35, .05], [4.6, .12, .03]] }) {
    for (const [multiple, share, time] of parts) tone({ at, from: from * multiple, time, level: level * share, attack: .0015 });
  }
  return { tone, noise, strike };
}

// Each sound takes an audio context, where to send the sound, when to start and a pitch close to 1. `loudness` evens out
// the set.
const sound = (loudness, write) => (context, out, start, pitch) => write(instruments(context, out, start, pitch, loudness), context, out);

export const SOUNDS = {
  // A round plop.
  jump: sound(.6, ({ tone }) => {
    tone({ from: 340, to: 170, time: .045, level: .5 });
    tone({ at: .016, from: 215, to: 610, glide: .1, time: .15, level: .62 });
    tone({ at: .016, wave: 'triangle', from: 430, to: 1220, glide: .1, time: .07, level: .08 });
  }),
  bounce: sound(.42, ({ tone }) => {
    tone({ from: 190, to: 560, glide: .22, time: .38, level: .55, wobble: 15, depth: .16 });
    for (const [i, from] of [420, 540, 700, 900].entries()) tone({ at: .05 + i * .055, from, to: from * 1.5, time: .075, level: .2 });
  }),
  // “Tiing”: a small bell that rings on.
  coin: sound(.27, ({ strike }) => strike({ from: 620, level: .42, parts: [[1, 1, .75], [1.007, .5, .7], [2.01, .3, .5], [2.76, .2, .32], [5.4, .04, .06]] })),
  // “Ksh”: a soft catch, then a quick swish that swells and settles.
  trigger: sound(.4, ({ noise }) => {
    noise({ from: 1900, time: .015, level: .3, q: 1.2 });
    noise({ at: .008, from: 4200, to: 2300, time: .31, level: .55, attack: .045, q: .7 });
    noise({ at: .05, from: 3200, to: 2000, time: .3, level: .3, attack: .06, q: .7 });
  }),
  // A bubble stretches and bursts.
  spike: sound(.59, ({ tone, noise }) => {
    tone({ from: 420, to: 1500, glide: .045, time: .07, level: .75 });
    noise({ at: .034, from: 1700, time: .022, level: .6, q: .8 });
    tone({ at: .036, from: 330, to: 150, time: .07, level: .4 });
  }),
  // “Bzz”: a short, muffled buzz that fades as it goes.
  buzzsaw: sound(.2, ({ tone }, context, out) => {
    const muffle = new BiquadFilterNode(context, { type: 'lowpass', frequency: 750, Q: .3 });
    muffle.connect(out);
    for (const from of [150, 153]) tone({ wave: 'sawtooth', from, time: .3, level: .5, attack: .025, through: muffle });
  }),
  // A hand clap: the fingers land just before the palm.
  crush: sound(.91, ({ tone, noise }) => {
    noise({ from: 1500, time: .014, level: .7, q: 1 });
    noise({ at: .011, from: 1150, to: 900, time: .13, level: 1, attack: .001, q: 1.3 });
    tone({ at: .011, from: 210, to: 130, time: .06, level: .3 });
  }),
  fall: sound(.55, ({ tone, noise }) => {
    tone({ from: 640, to: 200, time: .3, level: .36, attack: .015, wobble: 9, depth: .03 });
    tone({ at: .27, from: 170, to: 460, glide: .1, time: .16, level: .6 });
    noise({ at: .27, filter: 'lowpass', from: 1500, to: 500, time: .12, level: .22 });
  }),
  // A sheet of paper swept away: a soft whoosh.
  tear: sound(.65, ({ noise }) => noise({ filter: 'lowpass', from: 420, to: 1500, time: .5, level: .55, attack: .12, q: .1 })),
  stamp: sound(.46, ({ tone, noise }) => {
    tone({ from: 230, to: 90, time: .19, level: .75 });
    noise({ filter: 'lowpass', from: 1100, to: 350, time: .07, level: .5 });
    tone({ at: .15, from: 340, to: 620, time: .1, level: .22 });
  }),
};

const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function hertz(note) {
  const [, letter, accidental, octave] = note.match(/^([A-G])([#b]?)(\d)$/);
  return 440 * 2 ** ((STEPS[letter] + (accidental === '#') - (accidental === 'b') - 9) / 12 + Number(octave) - 4);
}
// The same small timing and loudness differences on every pass, so the loop joins up.
function hand(seed) { return () => (seed = seed * 16807 % 2147483647) / 2147483647; }

// The players in the band. Each gets a note's pitch, start, length and loudness.
const PLAYERS = {
  // The filter closes as a plucked note fades, as it does on a string.
  pluck: ({ filtered }, from, at, _, level) => filtered({ wave: 'sawtooth', from, at, time: .34, level, bright: 2600, dark: 300 }),
  bass: ({ filtered }, from, at, long, level) => filtered({ wave: 'triangle', from, at, time: Math.min(1.1, .25 + long), level, bright: 900, dark: 180 }),
  clarinet: ({ held }, from, at, long, level) => held({ wave: 'square', from, at, time: long * .88, level, attack: .035, release: .06, cutoff: 1150, vibrato: 7 }),
  reed: ({ held }, from, at, long, level) => held({ wave: 'sawtooth', from, at, time: long * .8, level, attack: .05, release: .08, cutoff: 1000, detune: [-7, 7] }),
  box: ({ strike }, from, at, _, level) => strike({ at, from, level, parts: [[1, 1, 1.1], [2, .22, .6], [5.4, .1, .09]] }),
  keys: ({ bell }, from, at, long, level) => bell({ from, at, time: Math.min(3, .7 + long), level }),
  block: ({ strike }, from, at, _, level) => strike({ at, from, level, parts: [[1, 1, .06], [2.4, .3, .025]] }),
  brush: ({ noise }, _, at, long, level) => noise({ at, from: 3200, to: 2200, time: long, level, attack: .012, q: .5 }),
  kick: ({ tone }, _, at, long, level) => tone({ at, from: 125, to: 52, glide: .07, time: .22, level }),
};

function bandInstruments(context, out) {
  const basics = instruments(context, out, 0);
  function filtered({ bright, dark, ...note }) {
    const shape = new BiquadFilterNode(context, { type: 'lowpass', Q: .6 });
    shape.frequency.setValueAtTime(bright, note.at); shape.frequency.exponentialRampToValueAtTime(dark, note.at + note.time);
    shape.connect(out);
    basics.tone({ ...note, attack: .004, through: shape });
  }
  // A note that keeps its loudness until it ends.
  function held({ wave, from, at, time, level, attack, release, cutoff, detune = [0], vibrato = 0 }) {
    const shape = new BiquadFilterNode(context, { type: 'lowpass', frequency: cutoff, Q: .4 }), volume = new GainNode(context, { gain: 0 }), end = at + time;
    volume.gain.setValueAtTime(0, at); volume.gain.linearRampToValueAtTime(level / detune.length, at + attack);
    volume.gain.setValueAtTime(level / detune.length, Math.max(at + attack, end - release)); volume.gain.linearRampToValueAtTime(0, end + .02);
    shape.connect(volume).connect(out);
    for (const cents of detune) {
      const source = new OscillatorNode(context, { type: wave, frequency: from, detune: cents });
      if (vibrato) {
        const sway = new OscillatorNode(context, { frequency: 5.1 });
        sway.connect(new GainNode(context, { gain: vibrato })).connect(source.detune); sway.start(at + .12); sway.stop(end + .03);
      }
      source.connect(shape); source.start(at); source.stop(end + .03);
    }
  }
  // An electric piano: one tone bends another, more at first and then less.
  function bell({ from, at, time, level }) {
    const source = new OscillatorNode(context, { frequency: from }), tine = new OscillatorNode(context, { frequency: from });
    const bite = new GainNode(context), volume = new GainNode(context, { gain: 0 });
    bite.gain.setValueAtTime(from * 1.3, at); bite.gain.exponentialRampToValueAtTime(from * .12, at + .5);
    volume.gain.setValueAtTime(0, at); volume.gain.linearRampToValueAtTime(level, at + .008); volume.gain.exponentialRampToValueAtTime(.0008, at + time);
    tine.connect(bite).connect(source.frequency); source.connect(volume).connect(out);
    for (const part of [source, tine]) { part.start(at); part.stop(at + time); }
  }
  return { ...basics, filtered, held, bell };
}

const SLICE = 3, TAIL = 3.2, ROOM = 1.3, MUSIC_LEVEL = .8;

// Background music. `score` writes the loop for the band, counting in beats, and `swing` is where the second half of a
// beat falls. `render` returns the loop as an audio buffer.
function track({ name, bpm, beats, swing = .5, room = .2, score }) {
  const beat = 60 / bpm, seconds = beats * beat;

  function writeNotes() {
    const notes = [], random = hand(4711);
    const swung = at => { const whole = Math.floor(at), part = at - whole; return whole + (part < .5 ? part * 2 * swing : swing + (part - .5) * 2 * (1 - swing)); };
    const play = (player, pitch, at, long, level) => notes.push({ player, from: typeof pitch === 'string' ? hertz(pitch) : pitch,
      at: Math.max(0, swung(at) * beat + (random() - .5) * .014), long: long * beat, level: level * (.86 + random() * .28) });
    // Plays a tune written as note:beats, with - for a rest.
    function tune(player, at, melody, level) {
      for (const item of melody.trim().split(/[\s|]+/)) {
        const [pitch, long] = item.split(':');
        if (pitch !== '-') play(player, pitch, at, Number(long), level);
        at += Number(long);
      }
    }
    score({ play, tune });
    return notes;
  }

  async function render(rate) {
    const notes = writeNotes(), loop = new AudioBuffer({ length: Math.round(seconds * rate), sampleRate: rate }), dry = loop.getChannelData(0);
    // Short slices render far faster than one long pass. Notes that ring past the end carry on at the start.
    for (let from = 0; from < seconds; from += SLICE) {
      const context = new OfflineAudioContext(1, Math.round((SLICE + TAIL) * rate), rate), band = bandInstruments(context, context.destination);
      for (const { player, from: pitch, at, long, level } of notes) if (at >= from && at < from + SLICE) PLAYERS[player](band, pitch, at - from, long, level);
      const slice = (await context.startRendering()).getChannelData(0), first = Math.round(from * rate);
      for (let i = 0; i < slice.length; i++) dry[(first + i) % dry.length] += slice[i];
    }
    // A small room. The loop runs through it early enough for the echo to have settled.
    const lead = Math.round(ROOM * rate), context = new OfflineAudioContext(1, lead + dry.length, rate);
    const walls = context.createBuffer(1, lead, rate), samples = walls.getChannelData(0), wall = hand(99);
    let dull = 0;
    for (let i = 0; i < lead; i++) samples[i] = (dull += .25 * ((wall() * 2 - 1) - dull)) * (1 - i / lead) ** 4;
    const source = new AudioBufferSourceNode(context, { buffer: loop, loop: true });
    const out = new GainNode(context, { gain: MUSIC_LEVEL });
    out.connect(context.destination); source.connect(out);
    source.connect(new ConvolverNode(context, { buffer: walls })).connect(new GainNode(context, { gain: room })).connect(out);
    source.start(0, seconds - ROOM);
    const wet = (await context.startRendering()).getChannelData(0), music = new AudioBuffer({ length: dry.length, sampleRate: rate });
    music.copyToChannel(wet.subarray(lead), 0);
    return music;
  }
  return { name, seconds, render };
}

const tiptoe = track({
  name: 'Tiptoe',
  bpm: 108, beats: 96, swing: .62,
  score({ play, tune }) {
    const Dm = ['D2', 'A2', 'F3', 'A3', 'D4'], Gm = ['G2', 'D2', 'G3', 'Bb3', 'D4'], A7 = ['A2', 'E2', 'G3', 'A3', 'C#4'], Bb = ['Bb2', 'F2', 'F3', 'Bb3', 'D4'];
    const F = ['F2', 'C2', 'F3', 'A3', 'C4'], C7 = ['C2', 'G2', 'E3', 'Bb3', 'C4'], D7 = ['D2', 'A2', 'F#3', 'C4', 'D4'], Em = ['E2', 'Bb2', 'G3', 'Bb3', 'D4'], Bb7 = ['Bb2', 'F2', 'Ab3', 'Bb3', 'D4'];
    const verse = [Dm, Dm, Gm, A7, Dm, Bb, [Em, A7], Dm], bridge = [F, C7, F, D7, Gm, Dm, Bb7, A7];
    for (const [bar, entry] of [...verse, ...bridge, ...verse].entries()) {
      const at = bar * 4, [first, second] = Array.isArray(entry[0]) ? entry : [entry, entry], last = bar % 8 === 7;
      play('bass', first[0], at, .5, .5); play('bass', second === first ? first[1] : second[0], at + 2, .5, .42);
      if (bar % 4 === 3) play('bass', second[0], at + 3.5, .3, .28);
      for (const [chord, beat] of [[first, 1], [second, 3]]) if (!last || beat === 1) for (const note of chord.slice(2)) play('pluck', note, at + beat, .5, .13);
      if (bar >= 8) for (const beat of [1, 3]) play('brush', 0, at + beat, .2, .055);
      if (bar % 2) play('block', 820, at + 3.5, .1, .1);
      if (last) { play('block', 660, at + 2, .1, .12); play('block', 820, at + 2.5, .1, .1); }
    }
    const theme = `D4:.5 F4:.5 A4:1 -:1 G#4:.5 A4:.5 | -:1 F4:1 D4:1 -:1 | G4:.5 Bb4:.5 D5:1 -:1 C#5:.5 D5:.5 | -:1 C#5:1 A4:1 -:1
      F5:1 E5:.5 D5:.5 -:1 A4:1 | Bb4:1 D5:.5 Bb4:.5 F4:1 -:1 | G4:1 E4:.5 G4:.5 A4:1 C#4:1 | D4:1 -:3`;
    tune('pluck', 0, theme, .34);
    tune('clarinet', 32, `A4:1.5 C5:.5 F5:2 | E5:1 D5:.5 C5:.5 Bb4:1 -:1 | A4:1.5 C5:.5 A5:2 | F#5:1 -:.5 Eb5:.5 D5:1 -:1
      G5:1 F5:.5 D5:.5 Bb4:2 | F5:1 E5:.5 D5:.5 A4:2 | Ab4:.5 Bb4:.5 D5:1 -:1 F5:1 | E5:.5 C#5:.5 A4:1 -:2`, .13);
    tune('pluck', 64, theme, .3);
    tune('clarinet', 64, `-:8 | -:2 D5:1 Bb4:1 | A4:1 -:3 | A4:3 -:1 | D5:2 Bb4:1 -:1 | -:2 E5:1 C#5:1 | D5:2 -:2`, .09);
  },
});

const rainyDesk = track({
  name: 'Rainy desk',
  bpm: 76, beats: 64, swing: .6, room: .3,
  score({ play, tune }) {
    const chords = [['F2', 'A3 C4 E4 G4'], ['D2', 'F3 A3 C4 E4'], ['G2', 'F3 Bb3 D4 A4'], ['C2', 'E3 Bb3 D4 A4'], ['A2', 'G3 C4 E4'], ['D2', 'F#3 C4 Eb4 A4'], ['G2', 'F3 Bb3 D4'], ['C2', 'F3 Bb3 D4 G4'],
      ['Bb2', 'D3 A3 C4 F4'], ['Bb2', 'Db4 F4 G4'], ['A2', 'G3 C4 E4'], ['Ab2', 'F3 B3 D4'], ['G2', 'F3 Bb3 D4 A4'], ['C2', 'E3 Bb3 D4 A4'], ['F2', 'E3 A3 C4 G4'], ['C2', 'F3 Bb3 D4 G4']];
    for (const [bar, [root, notes]] of chords.entries()) {
      const at = bar * 4, voicing = notes.split(' ');
      for (const [i, note] of voicing.entries()) { play('keys', note, at + i * .02, 2.2, .12); if (bar % 2) play('keys', note, at + 2.5, 1, .07); }
      play('bass', root, at, 1.4, .42); play('bass', root, at + 2.5, .8, .28);
      play('kick', 0, at, .2, .3); play('kick', 0, at + 2.5, .2, .2);
      for (const beat of [1, 3]) play('brush', 0, at + beat, .25, .09);
      for (const beat of [.5, 1.5, 2, 2.5, 3.5]) play('brush', 0, at + beat, .07, .028);
    }
    tune('keys', 0, `-:4 | -:1 E5:.5 G5:.5 A5:1 -:1 | -:4 | G5:.5 E5:.5 D5:2 -:1 | -:1 C5:.5 D5:.5 E5:1.5 -:.5 | Eb5:1 D5:1 C5:1 -:1 | Bb4:1.5 D5:.5 F5:2 | -:4
      -:1 A5:.5 F5:.5 D5:2 | -:1 G5:.5 F5:.5 Db5:2 | C5:1.5 E5:.5 G5:1 -:1 | F5:1 D5:1 B4:1 -:1 | -:1 Bb4:.5 D5:.5 F5:1 A5:1 | G5:1 E5:2 -:1 | C5:3 -:1 | -:4`, .13);
  },
});

const windUpWaltz = track({
  name: 'Wind-up waltz',
  bpm: 126, beats: 96, room: .28,
  score({ play, tune }) {
    const G = ['G2', 'B3', 'D4'], Em = ['E2', 'B3', 'G3'], C = ['C2', 'C4', 'E4'], D7 = ['D2', 'C4', 'F#3'], B7 = ['B2', 'A3', 'D#4'], G7 = ['G2', 'B3', 'F4'], Cm = ['C2', 'C4', 'Eb4'], A7 = ['A2', 'G3', 'C#4'], D = ['D2', 'A3', 'F#4'];
    const answer = [G, B7, Em, G7, C, Cm, D7, G];
    for (const [bar, [root, ...chord]] of [G, G, Em, Em, C, D7, G, D7, ...answer, Em, B7, Em, A7, D, A7, D7, D7, ...answer].entries()) {
      play('bass', root, bar * 3, 1, .45);
      if (bar % 8 !== 7) for (const beat of [1, 2]) for (const note of chord) play('reed', note, bar * 3 + beat, .6, .05);
    }
    const reply = `D5:1 B4:1 G4:1 | A4:.5 B4:.5 D#5:2 | E5:1 G5:1 B5:1 | A5:.5 G5:.5 F5:2 | E5:1 C5:1 E5:1 | Eb5:1.5 D5:.5 C5:1 | B4:1 A4:1 F#4:1 | G4:2 -:1`;
    tune('box', 0, `D5:1 B4:1 G4:1 | A4:.5 B4:.5 D5:2 | E5:1 B4:1 G4:1 | F#4:.5 G4:.5 B4:2 | C5:1 E5:1 G5:1 | F#5:1.5 E5:.5 D5:1 | B4:2 -:1 | A4:1 -:2 ${reply}`, .26);
    tune('reed', 48, 'G4:1 B4:1 E5:1 | D#5:2 B4:1 | E5:1 F#5:1 G5:1 | C#5:3 | F#5:1 A5:1 F#5:1 | G5:1 E5:1 C#5:1 | D5:1 C5:1 A4:1 | F#4:1 -:2', .1);
    tune('box', 48, '-:3 | -:1 F#5:.5 A5:.5 B5:1 | -:3 | -:1 E5:.5 G5:.5 A5:1 | -:3 | -:3 | -:2 D5:.5 F#5:.5 | A5:1 -:2', .12);
    tune('box', 72, reply, .26); tune('reed', 72, 'B4:3 | A4:3 | G4:3 | B4:3 | G4:3 | G4:3 | F#4:3 | -:3', .05);
  },
});

// Every song in `SONGS`, by its ID.
export const MUSIC = { tiptoe, 'rainy-desk': rainyDesk, 'wind-up-waltz': windUpWaltz };
