// Signing in, and the signed-in player's pages. The editor loads this only when accounts are set up.
import { ConvexClient, ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';
import { databaseUrl, signInKey } from './cloud.js';
import { packLevel, parseLevel, stringifyLevel, unpackLevel } from './format.js';

const pack = text => packLevel(parseLevel(text)).buffer;
const unpack = data => stringifyLevel(unpackLevel(new Uint8Array(data)));

// Browsers let a small `keepalive` request finish after the page closes, unlike the live connection.
const MAX_KEEPALIVE = 60_000;
const lastingFetch = (url, options) => fetch(url, { ...options, keepalive: options.body.length < MAX_KEEPALIVE });

function script(src, attributes = {}) {
  return new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    Object.assign(tag, { src, async: true, crossOrigin: 'anonymous', onload: resolve, onerror: () => reject(new Error('Sign-in could not load.')) });
    for (const [name, value] of Object.entries(attributes)) tag.setAttribute(name, value);
    document.head.append(tag);
  });
}

async function loadClerk() {
  // The key names the address that serves Clerk for this site.
  const site = `https://${atob(signInKey.split('_')[2]).slice(0, -1)}/npm/@clerk`;
  await Promise.all([
    script(`${site}/ui@1/dist/ui.browser.js`),
    script(`${site}/clerk-js@6/dist/clerk.browser.js`, { 'data-clerk-publishable-key': signInKey }),
  ]);
  await window.Clerk.load({ ui: { ClerkUI: window.__internal_ClerkUICtor }, afterSignOutUrl: '/editor' });
  return window.Clerk;
}

export async function openAccount() {
  const clerk = await loadClerk();
  const client = new ConvexClient(databaseUrl, { unsavedChangesWarning: false });
  const leaving = new ConvexHttpClient(databaseUrl, { fetch: lastingFetch });
  const { maps } = api;
  return {
    // `onUser` gets the ID of whoever is signed in, or null. `onPages` gets their player name and list of pages, now and on every change.
    follow({ onUser, onPages }) {
      let user, unsubscribe;
      const update = () => {
        const next = clerk.user?.id ?? null;
        if (next === user) return;
        user = next;
        unsubscribe?.(); unsubscribe = null;
        onUser(user);
        client.setAuth(
          async ({ forceRefreshToken }) => {
            const token = await clerk.session?.getToken({ skipCache: forceRefreshToken }) ?? null;
            if (token) leaving.setAuth(token); else leaving.clearAuth();
            return token;
          },
          ready => {
            if (ready && user) unsubscribe ??= client.onUpdate(maps.mine, {}, account => { if (account) onPages(account); });
          },
        );
      };
      clerk.addListener(update);
      update();
    },
    signIn: () => clerk.openSignIn({ withSignUp: true, fallbackRedirectUrl: location.href, signUpFallbackRedirectUrl: location.href }),
    mountButton: place => clerk.mountUserButton(place),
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
