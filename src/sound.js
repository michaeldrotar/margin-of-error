// Decides when the game's sounds and music play, and how loudly.
import { DEATH_CAUSE, STEP } from './engine.js';
import { SONGS } from './level.js';
import { timeOnReplay } from './replay.js';
import { MUSIC, SOUNDS } from './soundtrack.js';

const DEATH_SOUNDS = {
  [DEATH_CAUSE.FALL]: 'fall',
  [DEATH_CAUSE.EDGE]: 'fall',
  [DEATH_CAUSE.CRUSH]: 'crush',
  [DEATH_CAUSE.SPIKE]: 'spike',
  [DEATH_CAUSE.BUZZSAW]: 'buzzsaw',
};
const EVENT_SOUNDS = { jump: () => 'jump', bounce: () => 'bounce', coin: () => 'coin', trigger: () => 'trigger', dead: game => DEATH_SOUNDS[game.deathCause] };

// The sounds of the engine's latest step.
export const stepSounds = game => game.events.map(({ type }) => EVENT_SOUNDS[type]?.(game)).filter(Boolean);

const REPLAY_GAP = .14;

// What to hear while every attempt replays at once: each trigger the first time an attempt trips it, then each death with
// a handwritten note and the coins that leave the page wherever there is room. Deaths and coins that would crowd another
// are left out.
export function replayCues({ runs, timings, notes, intro }) {
  const tripped = new Map(), at = (index, tick) => intro + timeOnReplay(runs[index], timings[index], tick * STEP);
  for (const [index, { triggerHits = [] }] of runs.entries()) {
    for (const [id, tick] of triggerHits) tripped.set(id, Math.min(at(index, tick), tripped.get(id) ?? Infinity));
  }
  const last = runs.length - 1, cues = [];
  const deaths = notes.filter(note => note.cause).map(note => ({ sound: DEATH_SOUNDS[note.cause], time: intro + note.time }));
  const coins = (runs[last].coinPickups ?? []).map(([, tick]) => ({ sound: 'coin', time: at(last, tick) }));
  for (const cue of [...deaths, ...coins]) {
    if (cues.every(({ time }) => Math.abs(time - cue.time) >= REPLAY_GAP)) cues.push(cue);
  }
  return [...cues, ...Array.from(tripped.values(), time => ({ sound: 'trigger', time }))];
}

// Where sounds go in on an audio context. `volumes` are the player's two volume settings, and `replays` is for the
// attempts that replay together, at half volume.
export function openMixer(context) {
  const channel = (gain, to) => { const node = new GainNode(context, { gain }); node.connect(to); return node; };
  const music = channel(1, context.destination), effects = channel(1, context.destination);
  return { volumes: { music, effects }, music: channel(.35, music), effects, replays: channel(.5, effects) };
}
export const slightPitch = () => 1 + (Math.random() - .5) * .08;

const SETTINGS = 'margin-of-error:sound:v1';
export const DEFAULT_VOLUME = 65;
const MUSIC_RATE = 32000, REPEAT_GAP = .04;
const SPEAKER = '<path d="M3 9.4 7.2 9l5-4.6.5 15.2L7 15.2l-3.8-.4z"/>';
const NOTE = '<path d="M9.2 17.6V6.1L19 4v11.4"/><ellipse cx="6.7" cy="17.7" rx="2.6" ry="2.1"/><ellipse cx="16.5" cy="15.6" rx="2.6" ry="2.1"/>';
const KINDS = {
  music: { label: 'music', on: NOTE, off: `${NOTE}<path d="m3.6 4.2 17 16"/>` },
  effects: { label: 'sound effects', on: `${SPEAKER}<path d="M15.8 9c1.5 1.8 1.6 4.3.1 6.2M18.4 6.4c3 3.1 3 8 .1 11.3"/>`, off: `${SPEAKER}<path d="m16 9.4 5.2 5.3M21 9.2l-4.9 5.6"/>` },
};

function savedSettings() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(SETTINGS)); } catch { /* Storage may be blocked. */ }
  return Object.fromEntries(Object.keys(KINDS).map(kind => {
    const { volume, muted } = saved?.[kind] ?? {};
    return [kind, volume >= 0 && volume <= 100 ? { volume, muted: !!muted } : { volume: DEFAULT_VOLUME, muted: false }];
  }));
}

// The game's sound: `controls` holds a mute button and a volume slider for the music and for the effects, and the browser
// remembers them.
export function openSound() {
  const settings = savedSettings(), played = new Map(), loops = new Map(), controls = document.createElement('div');
  let playing = false, song = SONGS[0], context, mixer, current;
  const volumeOf = kind => settings[kind].muted ? 0 : settings[kind].volume;

  // Keeps a song going from one attempt to the next, and fades to another when the page has its own.
  function playSong() {
    if (current?.song === song) return;
    const mine = { song, fade: new GainNode(context, { gain: 0 }) }, last = current;
    current = mine;
    last?.fade.gain.cancelScheduledValues(context.currentTime);
    last?.fade.gain.setTargetAtTime(0, context.currentTime, .1);
    last?.source?.stop(context.currentTime + 1);
    if (!loops.has(song)) loops.set(song, MUSIC[song].render(MUSIC_RATE));
    loops.get(song).then(buffer => {
      if (current !== mine) return;
      mine.source = new AudioBufferSourceNode(context, { buffer, loop: true });
      mine.fade.gain.setValueAtTime(0, context.currentTime);
      mine.fade.gain.linearRampToValueAtTime(1, context.currentTime + 1.5);
      mine.source.connect(mine.fade).connect(mixer.music); mine.source.start();
    });
  }
  // Sound runs while someone can hear a game, and otherwise pauses where it is.
  function follow() {
    const on = playing && !document.hidden && Object.keys(KINDS).some(volumeOf);
    if (!context) {
      if (!on || !window.AudioContext) return;
      context = new AudioContext(); mixer = openMixer(context);
    }
    for (const kind in KINDS) mixer.volumes[kind].gain.setTargetAtTime(volumeOf(kind) / 100, context.currentTime, .01);
    if (on && volumeOf('music')) playSong();
    (on ? context.resume() : context.suspend()).catch(() => {});
  }
  // Browsers only start audio during a key press, a click or the end of a tap.
  for (const type of ['keydown', 'mousedown', 'pointerup', 'touchend']) {
    window.addEventListener(type, () => { if (context?.state !== 'running') follow(); }, true);
  }
  document.addEventListener('visibilitychange', follow);

  function play(name, { delay = 0, channel = 'effects' } = {}) {
    // Paused audio would save these up and play them all at once.
    if (!volumeOf('effects') || !context || (context.state !== 'running' && context.currentTime > 0)) return;
    if (context.currentTime - played.get(name) < REPEAT_GAP) return;
    played.set(name, context.currentTime);
    SOUNDS[name](context, mixer[channel], context.currentTime + delay, slightPitch());
  }

  function addControl(kind) {
    const { label, on, off } = KINDS[kind], box = document.createElement('div');
    box.innerHTML = `<button type="button"></button><input type="range" min="0" max="100" step="5" aria-label="${label[0].toUpperCase()}${label.slice(1)} volume">`;
    const [button, slider] = box.children;
    function show() {
      const volume = volumeOf(kind);
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${volume ? on : off}</svg>`;
      button.title = volume ? `Mute ${label}` : `Turn ${label} on`;
      button.setAttribute('aria-label', button.title);
      slider.value = volume;
    }
    function change(next) {
      Object.assign(settings[kind], next);
      try { localStorage.setItem(SETTINGS, JSON.stringify(settings)); } catch { /* The choice lasts until the page closes. */ }
      show(); follow();
    }
    button.addEventListener('click', event => {
      change(volumeOf(kind) ? { muted: true } : { muted: false, volume: settings[kind].volume || DEFAULT_VOLUME });
      // Gives the keys back to the game after a click or a tap.
      if (event.detail) button.blur();
    });
    slider.addEventListener('input', () => change({ volume: slider.valueAsNumber, muted: false }));
    slider.addEventListener('pointerup', () => slider.blur());
    show(); controls.append(box);
  }
  controls.className = 'sound-controls';
  Object.keys(KINDS).forEach(addControl);

  return {
    controls, play,
    during(on, { song: next = SONGS[0] }) {
      if (on === playing && next === song) return;
      playing = on; song = next; follow();
    },
    step: game => stepSounds(game).forEach(name => play(name)),
    replay(cues, from, to) {
      for (const { sound, time } of cues) if (time >= from && time < to) play(sound, { channel: 'replays' });
    },
  };
}
