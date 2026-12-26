// What every page has at the top: the links to the rest of the site, and who is signed in.
import { cloudReady } from './cloud.js';
import { showAccount } from './session.js';

export function showSite() {
  for (const link of document.querySelectorAll('#site-nav a')) {
    link.hidden = !cloudReady && ['/maps', '/lists'].includes(link.pathname);
    if (link.pathname === location.pathname) link.setAttribute('aria-current', 'page');
  }
  showAccount(document.getElementById('account'));
}
