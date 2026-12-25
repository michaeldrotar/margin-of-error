// Who gets counted, and what an event may hold.
import { PAGES, inEditor, mapAt, pageAt } from './routes.js';

const SITE = /(^|\.)playmarginoferror\.com$/;
// Only the live site counts, and only in a browser that hasn't asked for privacy. The admin page is the owner at work.
export const mayCount = ({ hostname, pathname }, { globalPrivacyControl, doNotTrack }) => SITE.test(hostname) && pathname !== '/admin' && !globalPrivacyControl && doNotTrack !== '1';

// Everything else is dropped before an event leaves the browser, so a new property has to be added here on purpose.
const KEPT = [
  // What PostHog needs to take an event and count people without cookies. It uses the browser's description for that and then drops it.
  'token', 'distinct_id', '$cookieless_mode', '$process_person_profile', '$insert_id', '$time', '$lib', '$lib_version', '$host', '$raw_user_agent',
  '$browser', '$browser_version', '$browser_language', '$os', '$device_type', '$timezone', '$screen_width', '$screen_height', '$viewport_width', '$viewport_height',
  'returning', 'signed_in', 'from', 'what', 'name', 'at',
  'level', 'number', 'beaten_before', 'tries', 'seconds', 'input', 'last_death', 'deaths', 'died_fall', 'died_edge', 'died_crush', 'died_spike', 'died_buzzsaw',
  'tools', 'features', 'strokes', 'play_tests', 'active_minutes',
];
const CAMPAIGN = ['utm_source', 'utm_medium', 'utm_campaign'];

// `/players/Ada` becomes `/players/:id`, because the rest of an address can name a player or a map.
export function cleanPath(pathname) {
  if (Object.hasOwn(PAGES, pathname)) return pathname;
  const [, section, rest] = pathname.split('/');
  return ['maps', 'lists', 'editor', 'players', 'replays'].includes(section) ? `/${section}${rest ? '/:id' : ''}` : '/other';
}
const pageKind = url => inEditor(url) && mapAt(url) ? 'view' : pageAt(url);

function cameFrom(here, referrer) {
  if (!URL.canParse(referrer)) return { came_from: 'direct', $referrer: '$direct', $referring_domain: '$direct' };
  const from = new URL(referrer), inside = from.origin === here.origin;
  // Signing in with Google leaves the site and comes back.
  const signIn = from.hostname === 'accounts.google.com' || from.hostname.startsWith('clerk.');
  return { came_from: inside ? pageKind(from) : signIn ? 'sign in' : 'outside', $referrer: from.origin + (inside ? cleanPath(from.pathname) : '/'), $referring_domain: from.hostname };
}

export function cleanEvent({ uuid, event, timestamp, properties }) {
  const here = new URL(properties.$current_url), path = cleanPath(here.pathname);
  const kept = Object.fromEntries(KEPT.filter(name => properties[name] !== undefined).map(name => [name, properties[name]]));
  // A campaign is a short label. Anything longer, or with an @, may be about a person.
  for (const name of CAMPAIGN) if (/^[\w .-]{1,40}$/.test(properties[name] ?? '')) kept[name] = properties[name];
  return { uuid, event, timestamp, properties: { ...kept, page: pageKind(here), $current_url: here.origin + path, $pathname: path, ...cameFrom(here, properties.$referrer) } };
}
