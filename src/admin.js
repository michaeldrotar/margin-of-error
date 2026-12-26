// The owner's page at `/admin`, and one player at `/admin?player=<name or key>`. The server answers nobody else, so this file holds nothing private.
import '@fontsource/caveat/latin-700.css';
import './home.css';
import './admin.css';
import { api } from '../convex/_generated/api.js';
import { cloudReady, errorText, listLink, mapLink } from './cloud.js';
import { followUser, openAs, openSession, signIn } from './session.js';
import { showSite } from './site.js';

const $ = id => document.getElementById(id);
const status = $('status');
// Convex's free plan holds this much in all.
const DATABASE = 500 * 1024 * 1024;
const COUNTED = { maps: 'Maps', lists: 'Lists', replays: 'Replays', bytes: 'Storage' };

const make = (tag, properties, ...children) => { const node = Object.assign(document.createElement(tag), properties); node.append(...children); return node; };
const size = bytes => bytes < 1000 ? `${bytes} B` : bytes < 1e6 ? `${Math.round(bytes / 1024)} KB` : `${Number((bytes / 1024 / 1024).toFixed(1))} MB`;
const some = (count, one, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
const day = time => new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' });
const nameOf = ({ name, address }) => name ?? `Player ${address}`;

function fact(label, value, note, full) {
  const detail = make('dd', { className: full ? 'full' : '' }, value);
  if (note) detail.append(make('small', {}, note));
  return make('div', {}, make('dt', {}, label), detail);
}
// How much is used out of a limit, with a bar.
function used(label, count, limit, show = String) {
  const item = fact(label, show(count), `of ${show(limit)}`, count >= limit * .8);
  item.querySelector('dd').append(make('meter', { max: limit, value: count, ariaLabel: `${label} used` }));
  return item;
}

// Asks first, and gives what was chosen or null.
async function confirm({ heading, text, yes, hide = false }) {
  const dialog = $('confirm');
  $('confirm-heading').textContent = heading; $('confirm-text').textContent = text; $('confirm-yes').textContent = yes;
  $('hide-choice').hidden = !hide; $('hide-too').checked = false;
  dialog.returnValue = '';
  dialog.showModal();
  await new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
  return dialog.returnValue ? { hide: $('hide-too').checked } : null;
}
// Runs a change and shows the page as it is afterwards.
async function change(act, done, reload) {
  status.textContent = 'One moment…';
  try { await act(); await reload(); status.textContent = done; }
  catch (error) { status.textContent = errorText(error); }
}

async function openSite(owner) {
  async function show() {
    const { totals, paused } = await owner.ask('overview');
    const { players, near, blocked, maps, published, lists, publishedLists, replays, bytes } = totals;
    $('totals').replaceChildren(
      fact('Players', players.toLocaleString(), `${near} near a limit · ${blocked} blocked`, near > 0),
      fact('Maps', maps.toLocaleString(), `${published.toLocaleString()} published`),
      fact('Lists', lists.toLocaleString(), `${publishedLists.toLocaleString()} published`),
      fact('Replays', replays.toLocaleString()),
      used('Storage', bytes, DATABASE, size),
    );
    $('saving').textContent = paused ? 'Saving is paused. Nobody can save, publish or upload. Everyone can still play and draw on their own device.' : 'Players can save, publish and upload.';
    $('pause').textContent = paused ? 'Resume saving' : 'Pause all saving';
    $('pause').onclick = async () => {
      if (!paused && !await confirm({ heading: 'Pause all saving?', text: 'Nobody can save, publish or upload until you resume. Work stays on each player’s device, and is sent once you resume.', yes: 'Pause saving' })) return;
      change(() => owner.change('pause', { paused: !paused }), paused ? 'Saving is on again.' : 'Saving is paused.', show);
    };
  }
  await show();
  $('site').hidden = false;
  status.textContent = '';

  let sort = 'fullest', cursor = null, turn = 0;
  async function list() {
    const mine = ++turn;
    $('more').disabled = true;
    try {
      const { page, isDone, continueCursor } = await owner.ask('players', { sort, paginationOpts: { numItems: 50, cursor } });
      if (mine !== turn) return;
      if (!cursor) $('players').replaceChildren();
      cursor = continueCursor;
      $('players').append(...page.map(player => {
        const { maps, published, lists, replays, bytes, near, blockedAt, joinedAt, address } = player;
        const facts = [`${some(maps, 'map')}, ${published} public`, some(lists, 'list'), some(replays, 'replay'), size(bytes), `joined ${day(joinedAt)}`].join(' · ');
        const item = make('li', {}, make('a', { href: `/admin?player=${address}` }, nameOf(player)), make('span', {}, facts));
        if (near.length) item.append(make('span', { className: 'full' }, `Near a limit: ${near.map(name => COUNTED[name].toLowerCase()).join(', ')}`));
        if (blockedAt) item.append(make('span', { className: 'full' }, 'Blocked'));
        return item;
      }));
      $('players-status').textContent = $('players').childElementCount ? '' : sort === 'blocked' ? 'Nobody is blocked.' : 'Nobody has saved anything yet.';
      $('more').hidden = isDone;
    } catch (error) { if (mine === turn) $('players-status').textContent = errorText(error); }
    $('more').disabled = false;
  }
  $('more').addEventListener('click', list);
  $('sorts').addEventListener('click', ({ target }) => {
    if (!target.value) return;
    for (const button of $('sorts').children) button.ariaPressed = String(button === target);
    sort = target.value; cursor = null;
    list();
  });
  await list();
}

async function openPlayer(owner, address) {
  $('back').hidden = false;
  async function show() {
    const player = await owner.ask('player', { address });
    $('player').hidden = !player;
    if (!player) { status.textContent = `Nobody goes by “${address}”.`; return; }
    const { id, limits, account, joinedAt, blockedAt, published, publishedLists, publicMaps, privateMaps, publicLists, privateLists, onlineReplays } = player, name = nameOf(player);
    // A new name changes the address, and the key in it stays.
    address = player.address;
    $('heading').textContent = name; document.title = `${name} — Admin`;
    $('about').textContent = [player.name ? null : 'Hasn’t chosen a name', `Joined ${day(joinedAt)}`, blockedAt && `Blocked ${day(blockedAt)}`, `Clerk ID ${account}`].filter(Boolean).join(' · ');
    $('usage').replaceChildren(...Object.entries(COUNTED).map(([kind, label]) => used(label, player[kind], limits[kind], kind === 'bytes' ? size : undefined)));
    $('block').hidden = !!blockedAt; $('unblock').hidden = !blockedAt;
    $('hide').hidden = !blockedAt || !published && !publishedLists;
    const block = hide => change(() => owner.change('block', { player: id, hide }), hide ? 'Blocked, and their maps and lists are being unpublished.' : 'Blocked.', show);
    $('block').onclick = async () => {
      const chosen = await confirm({ heading: `Block ${name}?`, text: 'They can’t save, publish or upload. They can still play, and open or delete what they have.', yes: 'Block', hide: true });
      if (chosen) block(chosen.hide);
    };
    $('hide').onclick = async () => { if (await confirm({ heading: 'Unpublish everything?', text: 'Their maps and lists go back to being private. If you unblock them, they have to publish each one again.', yes: 'Unpublish' })) block(true); };
    $('unblock').onclick = () => change(() => owner.change('unblock', { player: id }), 'Unblocked.', show);

    $('private-maps').textContent = `${some(privateMaps.count, 'private page')}${privateMaps.count ? `, ${size(privateMaps.bytes)}` : ''}`;
    $('private-lists').textContent = some(privateLists, 'private list');
    $('no-replays').textContent = onlineReplays.length ? '' : 'No replays online';
    const rows = (place, kind, items, link, facts, text, yes) => $(place).replaceChildren(...items.map(item => {
      const title = item.title ?? item.address, button = make('button', { type: 'button', ariaLabel: `${yes} ${title}` }, yes);
      button.onclick = async () => {
        if (await confirm({ heading: `${yes} ${title}?`, text, yes })) change(() => owner.change('takeDown', { kind, address: item.address }), `${title} is gone from the site.`, show);
      };
      return make('li', {}, make('a', { href: link(item.address) }, title), make('span', {}, facts(item)), button);
    }));
    rows('maps', 'map', publicMaps, address => mapLink(address), ({ bytes, publishedAt }) => `${size(bytes)} · published ${day(publishedAt)}`, 'It goes back to being a private page. Unless you block them, its maker can publish it again.', 'Unpublish');
    rows('lists', 'list', publicLists, listLink, ({ count, publishedAt }) => `${some(count, 'map')} · published ${day(publishedAt)}`, 'It goes back to being private. Unless you block them, its maker can publish it again.', 'Unpublish');
    rows('replays', 'replay', onlineReplays, address => `/replays/${address}`, ({ bytes, publishedAt }) => `${size(bytes)} · shared ${day(publishedAt)}`, 'Its link stops working. This can’t be undone.', 'Delete');
    status.textContent = '';
  }
  await show();
}

// What someone pasted or typed: a name, a key, or a link that ends in one.
function askedFor() {
  const text = new URLSearchParams(location.search).get('player')?.trim();
  return text && decodeURIComponent(text.replace(/[?#].*$/, '').match(/\/players\/([^/]+)/)?.[1] ?? encodeURIComponent(text));
}

showSite();
if (!cloudReady) status.textContent = 'Accounts aren’t set up here.';
else openSession().then(clerk => {
  let player;
  followUser(clerk, async user => {
    if (player !== undefined) { location.reload(); return; }
    player = user;
    if (!user) {
      status.textContent = 'Sign in with the owner’s account. ';
      status.append(make('button', { type: 'button', className: 'make', onclick: () => signIn('admin') }, 'Sign in'));
      return;
    }
    try {
      const owner = await openAs(api.admin), address = askedFor();
      await (address ? openPlayer(owner, address) : openSite(owner));
    } catch (error) { status.textContent = errorText(error); }
  });
}).catch(() => { status.textContent = 'Sign-in could not load. Reload the page to try again.'; });
