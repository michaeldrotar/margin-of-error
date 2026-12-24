// The dialog that puts a map in the player's lists. The game and the listings of maps both open it.
import './add-to-list.css';
import { failed } from './analytics.js';
import { errorText, listLink } from './cloud.js';
import { openMyLists } from './list-data.js';
import { followUser, openSession, signIn } from './session.js';

const dialog = document.createElement('dialog');
dialog.className = 'list-dialog panel map-code-dialog';
dialog.setAttribute('aria-labelledby', 'list-heading');
dialog.innerHTML = `
  <h2 id="list-heading">Add to list</h2>
  <p id="list-map" class="small"></p>
  <ul id="my-lists" class="my-lists"></ul>
  <form id="new-list" class="new-list details" hidden><label>New list<input id="list-name" maxlength="60" autocomplete="off" placeholder="Give it a name" required></label></form>
  <p id="list-status" class="small" role="status"></p>
  <form method="dialog" class="actions">
    <button class="make">Close</button>
    <button type="button" id="list-sign-in" class="make mode play-cta" hidden>Sign in</button>
    <button form="new-list" id="create-list" class="make mode play-cta" hidden>Make list</button>
  </form>`;
(document.querySelector('.maps') ?? document.body).append(dialog);

const $ = id => document.getElementById(id);
const status = $('list-status'), rows = $('my-lists'), form = $('new-list'), create = $('create-list'), signInButton = $('list-sign-in');
// Signing in can leave this site and come back, and then the dialog opens again for the same map.
const WANTED = 'margin-of-error:add-to-list';
let map, mine = null;

export const addingToList = () => dialog.open;

function row({ address, name, has, published }) {
  const item = document.createElement('li'), label = document.createElement('label'), box = document.createElement('input'), link = document.createElement('a');
  box.type = 'checkbox'; box.checked = has;
  link.href = listLink(address); link.textContent = 'Open'; link.setAttribute('aria-label', `Open ${name}`);
  label.append(box, name); item.append(label, ...published ? [] : [Object.assign(document.createElement('small'), { textContent: 'Private' })], link);
  box.addEventListener('change', async () => {
    box.disabled = true;
    status.textContent = '';
    try {
      await mine.change(box.checked ? 'add' : 'removeMap', { address, page: map.page });
      status.textContent = box.checked ? `Added to “${name}”.` : `Removed from “${name}”.`;
    } catch (error) { failed('add to list'); box.checked = !box.checked; status.textContent = errorText(error); }
    box.disabled = false;
    box.focus();
  });
  return item;
}

// `wanted` is the map's `page` and `title`.
export async function showAddToList(wanted) {
  if (dialog.open) return;
  map = { page: wanted.page, title: wanted.title };
  $('list-map').textContent = `“${map.title}”`;
  form.hidden = create.hidden = signInButton.hidden = true;
  rows.replaceChildren();
  status.textContent = 'Loading…';
  dialog.showModal();
  try {
    mine = await openMyLists();
    signInButton.hidden = !!mine;
    if (!mine) { status.textContent = 'Sign in to make lists of maps, your own and other people’s.'; return; }
    rows.replaceChildren(...(await mine.ask('around', { page: map.page })).map(row));
    form.hidden = create.hidden = false;
    status.textContent = '';
  } catch (error) { status.textContent = errorText(error); }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const name = $('list-name').value.trim();
  create.disabled = true;
  status.textContent = 'Making the list…';
  try {
    const address = await mine.change('create', { name, page: map.page });
    rows.prepend(row({ address, name, has: true, published: false }));
    $('list-name').value = '';
    status.textContent = `Added to “${name}”. Only you can see it until you publish it.`;
  } catch (error) { failed('make list'); status.textContent = errorText(error); }
  create.disabled = false;
});

async function reopenOnceSignedIn() {
  followUser(await openSession(), user => {
    const wanted = user && JSON.parse(sessionStorage.getItem(WANTED));
    if (!wanted) return;
    sessionStorage.removeItem(WANTED);
    showAddToList(wanted);
  });
}
signInButton.addEventListener('click', () => {
  sessionStorage.setItem(WANTED, JSON.stringify({ ...map, from: location.pathname }));
  dialog.close();
  signIn('add to list');
  reopenOnceSignedIn();
});
if (JSON.parse(sessionStorage.getItem(WANTED))?.from === location.pathname) reopenOnceSignedIn().catch(() => {});
