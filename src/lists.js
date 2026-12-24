// Everyone's lists at `/lists`, and the player's own at `/lists?mine=1`, where they start new ones.
import '@fontsource/caveat/latin-700.css';
import './home.css';
import { failed } from './analytics.js';
import { listCard, showListing } from './cards.js';
import { cloudReady, errorText, listLink } from './cloud.js';
import { loadLists, loadYourLists, openMyLists } from './list-data.js';
import { followUser, openSession, showAccount, signIn } from './session.js';

const $ = id => document.getElementById(id);
const status = $('status'), yours = new URLSearchParams(location.search).has('mine');
const listing = { card: listCard, place: $('lists'), more: $('more'), status };

showAccount($('account'));
if (yours) {
  $('heading').textContent = 'Your lists'; document.title = 'Your lists — Margin of Error';
  $('about').textContent = 'Maps that go together, your own and other people’s. Only you can see a list until you publish it.';
  $('other').textContent = 'All lists'; $('other').href = '/lists';
}
$('yours').hidden = yours || !cloudReady;
if (!cloudReady) status.textContent = 'Lists aren’t open yet.';
else if (yours) openYours().catch(() => { status.textContent = 'Sign-in could not load. Reload the page to try again.'; });
else showListing({ ...listing, load: loadLists, empty: 'Nobody has published a list yet. Yours could be the first.' });

async function openYours() {
  const start = $('start'), form = $('new-list');
  let player;
  followUser(await openSession(), async user => {
    if (player !== undefined) { location.reload(); return; }
    player = user;
    start.hidden = false;
    if (!user) {
      status.textContent = '';
      start.textContent = 'Sign in to make a list';
      start.addEventListener('click', () => signIn('lists'));
      return;
    }
    start.addEventListener('click', () => { start.hidden = true; form.hidden = false; $('list-name').focus(); });
    const mine = await openMyLists();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      $('create').disabled = true;
      try { location.assign(`${listLink(await mine.change('create', { name: $('list-name').value }))}?edit=1`); }
      catch (error) { failed('make list'); $('new-status').textContent = errorText(error); }
      $('create').disabled = false;
    });
    showListing({ ...listing, card: list => listCard({ ...list, maker: null }), load: cursor => loadYourLists(mine, cursor), empty: 'No lists yet.' });
  });
}
