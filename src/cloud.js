import { ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';
import { unpackLevel } from './format.js';

const { VITE_CONVEX_URL, VITE_CLERK_PUBLISHABLE_KEY } = import.meta.env;
export const databaseUrl = VITE_CONVEX_URL, signInKey = VITE_CLERK_PUBLISHABLE_KEY;
// Accounts, publishing and the gallery appear once both services are set up. Without them the game works for guests alone.
export const cloudReady = !!(databaseUrl && signInKey);

const read = cloudReady ? new ConvexHttpClient(databaseUrl) : null;
const openMap = ({ data, ...map }) => ({ ...map, level: unpackLevel(new Uint8Array(data)) });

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
  const maps = result.page.flatMap(map => {
    try { return [openMap(map)]; }
    catch { return []; /* A map from a newer version of the game doesn't hide the others. */ }
  });
  return { name: result.name, address: result.address, maps, next: result.isDone ? null : result.continueCursor };
}

// `token` is the signed-in player's pass from Clerk.
export async function loadMyAddress(token) {
  const client = new ConvexHttpClient(databaseUrl);
  client.setAuth(token);
  return client.query(api.maps.myAddress, {});
}

export const mapLink = address => new URL(`/maps/${address}`, location.href).href;
export const viewLink = address => new URL(`/editor/${address}`, location.href).href;
export const playerLink = address => new URL(`/players/${address}`, location.href).href;
// Puts the current link in the address bar when the page was opened by an older one.
export const showLink = link => history.replaceState(null, '', link + location.search + location.hash);
