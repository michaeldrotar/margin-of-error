import { ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';
import { unpackLevel } from './format.js';

const { VITE_CONVEX_URL, VITE_CLERK_PUBLISHABLE_KEY } = import.meta.env;
export const databaseUrl = VITE_CONVEX_URL, signInKey = VITE_CLERK_PUBLISHABLE_KEY;
// Accounts, publishing and the gallery appear once both services are set up. Without them the game works for guests alone.
export const cloudReady = !!(databaseUrl && signInKey);

const read = cloudReady ? new ConvexHttpClient(databaseUrl) : null;
const openMap = ({ data, ...map }) => ({ ...map, level: unpackLevel(new Uint8Array(data)) });

export async function loadMap(page) {
  const map = await read.query(api.maps.shared, { page });
  return map && openMap(map);
}

// Lists everyone's published maps, or only those of the player called `name`. Gives null when there is no such player.
export async function loadGallery(cursor = null, name) {
  const paginationOpts = { numItems: 12, cursor };
  const result = await (name ? read.query(api.maps.player, { name, paginationOpts }) : read.query(api.maps.gallery, { paginationOpts }));
  if (!result) return null;
  const maps = result.page.flatMap(map => {
    try { return [openMap(map)]; }
    catch { return []; /* A map from a newer version of the game doesn't hide the others. */ }
  });
  return { name: result.name, maps, next: result.isDone ? null : result.continueCursor };
}

// `token` is the signed-in player's pass from Clerk.
export async function loadMyName(token) {
  const client = new ConvexHttpClient(databaseUrl);
  client.setAuth(token);
  return client.query(api.maps.myName, {});
}

export const mapLink = page => new URL(`/maps/${page}`, location.href).href;
export const playerLink = name => new URL(`/players/${encodeURIComponent(name)}`, location.href).href;
