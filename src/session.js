// Who is signed in, on every page. Clerk loads in the background, so pages show up without waiting for it.
import { ConvexHttpClient } from 'convex/browser';
import { failed, setSignedIn, track } from './analytics.js';
import { cloudReady, databaseUrl, loadMyAddress, playerLink, signInKey } from './cloud.js';

const ACCOUNT = 'margin-of-error:account';
// The player who was signed in here last, for what shows before Clerk has loaded.
export const lastPlayer = () => cloudReady ? localStorage.getItem(ACCOUNT) : null;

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
  await window.Clerk.load({ ui: { ClerkUI: window.__internal_ClerkUICtor }, afterSignOutUrl: location.pathname });
  return window.Clerk;
}
let session;
export const openSession = () => session ??= loadClerk();

// Asks and changes things as the signed-in player, with one file's worth of the database's `functions`. Gives null when nobody is signed in.
export async function openAs(functions) {
  const { session } = await openSession();
  if (!session) return null;
  // A pass lasts a minute, so each request gets a fresh one.
  const send = async (kind, name, details) => {
    const client = new ConvexHttpClient(databaseUrl);
    client.setAuth(await session.getToken());
    return client[kind](functions[name], details);
  };
  return { ask: (name, details = {}) => send('query', name, details), change: (name, details = {}) => send('mutation', name, details) };
}

// Calls `onUser` with the ID of whoever is signed in, or null, now and on every change.
export function followUser(clerk, onUser) {
  let user;
  const update = () => {
    const next = clerk.user?.id ?? null;
    // Clerk leaves the user undefined while it switches from one to the other.
    if (clerk.user === undefined || next === user) return;
    user = next;
    onUser(user);
  };
  clerk.addListener(update);
  update();
}

// `from` is what the player was doing.
export async function signIn(from) {
  track('sign_in_opened', { from });
  const clerk = await openSession();
  clerk.openSignIn({ withSignUp: true, fallbackRedirectUrl: location.href, signUpFallbackRedirectUrl: location.href });
}

let accountButton;
// Puts the signed-in player's own page in the account menu. They have one once they publish a map and choose a name.
export async function linkOwnPage() {
  const clerk = await openSession(), token = await clerk.session?.getToken(), address = token && await loadMyAddress(token);
  const page = { label: 'Your player page', onClick: () => location.assign(playerLink(address)), mountIcon: icon => { icon.textContent = '✎'; icon.ariaHidden = 'true'; }, unmountIcon() {} };
  clerk.mountUserButton(accountButton, { customMenuItems: address ? [page] : [] });
}

// Fills `place` with a sign-in button, or the account button of whoever is signed in.
export async function showAccount(place) {
  setSignedIn(!!lastPlayer());
  if (!cloudReady) return;
  const button = document.createElement('button'), account = document.createElement('div');
  button.type = 'button'; button.className = 'sign-in'; button.textContent = 'Sign in'; button.disabled = true;
  account.className = 'account-button'; accountButton = account;
  const show = user => { button.hidden = !!user; account.hidden = !user; };
  show(lastPlayer());
  button.addEventListener('click', () => signIn('button'));
  place.append(button, account);
  try {
    const clerk = await openSession();
    clerk.mountUserButton(account);
    button.disabled = false;
    followUser(clerk, user => {
      show(user); setSignedIn(!!user);
      if (user && user !== lastPlayer()) track('signed_in');
      if (user) localStorage.setItem(ACCOUNT, user); else localStorage.removeItem(ACCOUNT);
      // The menu works without the link, so a failure here can wait for the next page.
      linkOwnPage().catch(() => {});
    });
  } catch {
    failed('load sign-in');
    show(null);
    button.title = 'Sign-in could not load. Reload the page to try again.';
  }
}
