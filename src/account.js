// The signed-in player's pages. The editor loads this only when accounts are set up.
import { ConvexClient, ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';
import { databaseUrl } from './cloud.js';
import { packLevel, parseLevel, stringifyLevel, unpackLevel } from './format.js';
import { followUser, openSession } from './session.js';

const pack = text => packLevel(parseLevel(text)).buffer;
const unpack = data => stringifyLevel(unpackLevel(new Uint8Array(data)));

// Browsers let a small `keepalive` request finish after the page closes, unlike the live connection.
const MAX_KEEPALIVE = 60_000;
const lastingFetch = (url, options) => fetch(url, { ...options, keepalive: options.body.length < MAX_KEEPALIVE });

export async function openAccount() {
  const clerk = await openSession();
  const client = new ConvexClient(databaseUrl, { unsavedChangesWarning: false });
  const leaving = new ConvexHttpClient(databaseUrl, { fetch: lastingFetch });
  const { maps } = api;
  return {
    // `onUser` gets the ID of whoever is signed in, or null. `onPages` gets their player name and list of pages, now and on every change.
    follow({ onUser, onPages }) {
      let unsubscribe, current;
      followUser(clerk, user => {
        current = user;
        unsubscribe?.(); unsubscribe = null;
        onUser(user);
        client.setAuth(
          async ({ forceRefreshToken }) => {
            const token = await clerk.session?.getToken({ skipCache: forceRefreshToken }) ?? null;
            if (token) leaving.setAuth(token); else leaving.clearAuth();
            return token;
          },
          ready => {
            if (ready && user && user === current) unsubscribe ??= client.onUpdate(maps.mine, {}, account => { if (account) onPages(account); });
          },
        );
      });
    },
    async load(page) {
      const draft = await client.query(maps.draft, { page });
      return draft && { revision: draft.revision, beaten: draft.beaten, text: unpack(draft.data) };
    },
    save: (page, text, base, beaten) => (document.hidden ? leaving : client).mutation(maps.save, { page, data: pack(text), base, beaten }),
    remove: page => client.mutation(maps.remove, { page }),
    publish: details => client.mutation(maps.publish, details),
    unpublish: page => client.mutation(maps.unpublish, { page }),
  };
}
