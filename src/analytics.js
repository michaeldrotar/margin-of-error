// Anonymous counts of how the game gets played, sent to PostHog through /ingest on the site. counting-rules.js decides who is counted and
// what an event may hold. Without VITE_POSTHOG_KEY, nothing is counted. Every page loads this file through session.js, which counts the visit.
import { cleanEvent, mayCount } from './counting-rules.js';
import { readProgress } from './progress.js';
import { PAGES } from './routes.js';

const KEY = import.meta.env.VITE_POSTHOG_KEY;
// `VITE_SHOW_EVENTS=1 npm run dev` lists the events on the page instead of sending them.
const SHOW = import.meta.env.DEV && !!import.meta.env.VITE_SHOW_EVENTS;
const SAVES = 'margin-of-error:', OPT_OUT = `${SAVES}uncounted`, MOST_ERRORS = 5;

// Without storage there is no way to know whether the player opted out, so they aren't counted.
export function isOptedOut() {
  try { return localStorage.getItem(OPT_OUT) !== null; }
  catch { return true; }
}
export function setOptedOut(out) {
  if (out) localStorage.setItem(OPT_OUT, '1'); else localStorage.removeItem(OPT_OUT);
}
export const asksForPrivacy = () => !!navigator.globalPrivacyControl || navigator.doNotTrack === '1';
const counting = () => (SHOW || !!KEY && mayCount(location, navigator)) && !isOptedOut();

async function connect() {
  // The game comes first, so this waits for a quiet moment.
  await new Promise(resolve => { if (window.requestIdleCallback) requestIdleCallback(resolve, { timeout: 2000 }); else setTimeout(resolve, 500); });
  const show = SHOW && (await import('./event-list.js')).showEvent;
  const { posthog } = await import('posthog-js/dist/module.slim.no-external');
  posthog.init(KEY || 'show', {
    api_host: '/ingest',
    ui_host: 'https://us.posthog.com',
    cookieless_mode: 'always',
    person_profiles: 'never',
    before_send: event => { const clean = cleanEvent(event); if (!show) return clean; show(clean); return null; },
    // Only what the game sends itself, and nothing loaded from anywhere else.
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_exceptions: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    capture_performance: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    disable_external_dependency_loading: true,
    advanced_disable_flags: true,
    request_queue_config: { flush_interval_ms: 5000 },
  });
  // vercel.json redirects addresses that end in a slash, and PostHog takes this one without it.
  posthog.analyticsDefaultEndpoint = '/e';
  return posthog;
}

let client = null, starting = null, signedIn = false;
const waiting = [];
// Counting never gets in the way of playing, so if PostHog can't start, nothing is sent. `leaving` sends right away, because a page that is
// closing doesn't run anything that has to wait.
export function track(event, properties, { leaving = false } = {}) {
  if (!KEY && !SHOW || !counting()) return;
  const send = () => {
    try { client.capture(event, { signed_in: signedIn, ...properties }, leaving ? { send_instantly: true, transport: 'sendBeacon' } : undefined); }
    catch { /* The game goes on without this count. */ }
  };
  if (client) { send(); return; }
  waiting.push(send);
  starting ??= connect().then(posthog => { client = posthog; for (const send of waiting.splice(0)) send(); }).catch(() => {});
}
export function setSignedIn(value) { signedIn = value; }

// What the player draws with, and what they play with. A mouse can't play, so clicking a link after a try doesn't count.
let input, playInput;
addEventListener('keydown', () => { input = playInput = 'keyboard'; }, { capture: true, passive: true });
addEventListener('pointerdown', ({ pointerType }) => { input = pointerType; if (pointerType !== 'mouse') playInput = pointerType; }, { capture: true, passive: true });
export function usedController() { input = playInput = 'controller'; }

// One visit to a level, from its start until it's beaten or left. `level` is a starter level's ID, and other maps have none.
let visit = null;
const starterNumber = level => Object.keys(PAGES).filter(path => path.startsWith('/play/')).indexOf(`/play/${level}`) + 1;
export function startLevel(level) {
  const about = level && { level, number: starterNumber(level), beaten_before: readProgress().done.has(level) };
  visit = { level, about, tries: 0, seconds: 0, deaths: {}, over: false };
  track('level_started', about);
}
export function startLevelAgain() { if (visit?.over) startLevel(visit.level); }
// `ending` says what the player died of. A try that was restarted has none.
export function endTry({ outcome, duration, ending }) {
  if (!visit) return;
  startLevelAgain();
  const cause = ending?.cause;
  visit.tries++; visit.seconds += duration; visit.input = playInput;
  if (cause) { visit.deaths[`died_${cause}`] = (visit.deaths[`died_${cause}`] ?? 0) + 1; visit.last_death = cause; }
  if (outcome === 'won') endLevel('level_beaten');
}
// The game passes in how to end the try that's still going when the player leaves.
let endLastTry = () => {};
export function whenLeaving(endTry) { endLastTry = endTry; }
function endLevel(event, options) {
  const { about, tries, seconds, deaths, last_death, input } = visit;
  visit.over = true;
  track(event, { ...about, tries, seconds: Math.round(seconds), deaths: Object.values(deaths).reduce((sum, count) => sum + count, 0), ...deaths, last_death, input }, options);
}

// One visit to the editor. The steps from drawing to publishing each count once, and the rest goes in one summary.
const newEditing = () => ({ tools: new Set(), features: new Set(), minutes: new Set(), strokes: 0, play_tests: 0 });
const steps = new Set();
let editing = newEditing();
export function step(event) { if (!steps.has(event)) { steps.add(event); track(event); } }
export function used(feature) {
  editing.features.add(feature);
  editing.minutes.add(Math.floor(Date.now() / 60_000));
}
export function drew(tool) {
  used('draw'); editing.tools.add(tool); editing.strokes++; editing.input = input;
  step('page_drawn');
}
export function playTested() {
  used('play test'); editing.play_tests++;
  step('page_tested');
}
function endEditing() {
  const { tools, features, minutes, strokes, play_tests, input } = editing;
  if (!features.size) return;
  editing = newEditing();
  track('editor_left', { tools: [...tools], features: [...features], strokes, play_tests, active_minutes: minutes.size, input }, { leaving: true });
}

let problems = 0, errors = 0;
// Something that didn't work, and that the player was told about.
export function failed(what) { if (problems++ < MOST_ERRORS) track('problem', { what }); }
// An error's message can quote a map or an address, so only its kind and its place in the code are sent.
function crashed(error) {
  const line = error?.stack?.split('\n').find(line => line.includes(location.origin)), at = line?.match(/([\w.-]+\.js)[^\s:]*(:\d+:\d+)/);
  if (at && errors++ < MOST_ERRORS) track('error', { name: String(error.name).replace(/\W/g, '').slice(0, 40), at: at[1] + at[2] });
}

if (KEY || SHOW) {
  // Whether the game has already saved something here, such as finished levels.
  const played = () => { try { return Object.keys(localStorage).some(key => key.startsWith(SAVES)); } catch { return false; } };
  track('$pageview', { returning: played() });
  addEventListener('pageshow', event => { if (event.persisted) track('$pageview', { returning: played() }); });
  addEventListener('pagehide', () => { endLastTry(); if (visit && !visit.over) endLevel('level_left', { leaving: true }); endEditing(); });
  addEventListener('error', event => crashed(event.error));
  addEventListener('unhandledrejection', event => crashed(event.reason));
}
