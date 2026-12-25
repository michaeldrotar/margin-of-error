import { ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';
import { unpackLevel } from './format.js';

// What to tell the player when a request fails. The database's own refusals say why.
export const errorText = ({ data }) => data?.later ?? (typeof data === 'string' ? data : 'That didn’t work. Check your connection and try again.');

const { VITE_CONVEX_URL, VITE_CLERK_PUBLISHABLE_KEY } = import.meta.env;
export const databaseUrl = VITE_CONVEX_URL, signInKey = VITE_CLERK_PUBLISHABLE_KEY;
// Accounts, publishing and the gallery appear once both services are set up. Without them the game works for guests alone.
export const cloudReady = !!(databaseUrl && signInKey);

export const read = cloudReady ? new ConvexHttpClient(databaseUrl) : null;
export const openMap = ({ data, ...map }) => ({ ...map, level: unpackLevel(new Uint8Array(data)) });

// `address` is the last part of the map's address, and `player` below is the last part of a player's.
export async function loadMap(address) {
  const map = await read.query(api.maps.shared, { page: address });
  return map && openMap(map);
}

// Lists everyone's published maps, or only those of one player. Gives null when there is no such player.
export async function loadGallery(cursor = null, player) {
  const paginationOpts = { numItems: 12, cursor };
  const result = await (player ? read.query(api.maps.player, { name: player, paginationOpts }) : read.query(api.maps.gallery, { paginationOpts }));
  if (!result) return null;
  return { name: result.name, address: result.address, ...openPage(result) };
}

export const searchMaps = async text => openPage({ page: await read.query(api.maps.search, { text }), isDone: true }).items;

// One screenful of a listing, and the cursor of the next one.
export function openPage({ page, isDone, continueCursor }, open = openMap) {
  const items = page.flatMap(item => {
    try { return [open(item)]; }
    catch { return []; /* A map from a newer version of the game doesn't hide the others. */ }
  });
  return { items, next: isDone ? null : continueCursor };
}

// `token` is the signed-in player's pass from Clerk.
export async function loadMyAddress(token) {
  const client = new ConvexHttpClient(databaseUrl);
  client.setAuth(token);
  return client.query(api.maps.myAddress, {});
}

// `list` is the address of the list that the map is played in, if any.
export const mapLink = (address, list) => new URL(`/maps/${address}${list ? `?list=${list}` : ''}`, location.href).href;
export const listLink = address => new URL(`/lists/${address}`, location.href).href;
export const viewLink = address => new URL(`/editor/${address}`, location.href).href;
export const playerLink = address => new URL(`/players/${address}`, location.href).href;
// Puts the current link in the address bar when the page was opened by an older one.
export const showLink = link => history.replaceState(null, '', link + location.search + location.hash);
