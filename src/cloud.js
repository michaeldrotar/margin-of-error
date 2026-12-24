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

export async function loadGallery(cursor = null) {
  const { page, continueCursor, isDone } = await read.query(api.maps.gallery, { paginationOpts: { numItems: 12, cursor } });
  const maps = page.flatMap(map => {
    try { return [openMap(map)]; }
    catch { return []; /* A map from a newer version of the game doesn't hide the others. */ }
  });
  return { maps, next: isDone ? null : continueCursor };
}

export const mapLink = page => new URL(`/maps/${page}`, location.href).href;
