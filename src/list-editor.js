// What a list's maker can do on its page: publish it, rename it, choose its maps and put them in order.
import { failed } from './analytics.js';
import { addTool, mapCard } from './cards.js';
import { errorText, searchMaps } from './cloud.js';
import { sortByDragging } from './sorting.js';

const $ = id => document.getElementById(id);

// `own` is what the database tells only the maker, and `mine` sends it changes. `card` makes the card of a map in the list.
export function openListEditor({ list, own, mine, cards, card, showAbout, showPlay, editing }) {
  const form = $('details'), publishing = $('publish-dialog'), deleting = $('delete-dialog'), found = $('found');
  const { address } = list;
  let saving = Promise.resolve(), busy = false;

  // Every change is saved right away, one after another. `details` is asked for when its turn comes, and `undo` puts the page back when saving fails.
  function change(name, details, after, { status = $('own-status'), undo } = {}) {
    saving = saving.then(async () => {
      const sent = details();
      if (!sent) return;
      busy = true;
      status.textContent = 'Saving…';
      try { const result = await mine.change(name, { address, ...sent }); status.textContent = 'Saved.'; after(result); }
      catch (error) { failed('change list'); status.textContent = errorText(error); undo?.(); }
      busy = false;
    });
  }

  function showState() {
    const { published, unpublished } = own;
    $('state').textContent = [
      published ? 'Published. Everyone can see this list.' : 'Private. Only you can see this list.',
      unpublished === 1 && 'One of its maps is unpublished, so it’s left out until its maker publishes it again.',
      unpublished > 1 && `${unpublished} of its maps are unpublished, so they’re left out until their makers publish them again.`,
    ].filter(Boolean).join(' ');
    $('publish').textContent = published ? 'Unpublish' : 'Publish';
  }

  const inList = page => [...cards.children].some(item => item.dataset.page === page);
  function refresh() {
    showPlay();
    if (form.hidden) return;
    for (const item of cards.children) {
      if (!item.querySelector('.tools')) addTools(item);
      item.querySelector('[data-to=earlier]').disabled = !item.previousElementSibling;
      item.querySelector('[data-to=later]').disabled = !item.nextElementSibling;
    }
    for (const item of found.children) if (inList(item.dataset.page)) markAdded(item);
    $('status').textContent = cards.childElementCount ? '' : 'No maps yet. Search for some above.';
  }

  function addTools(item) {
    const { page, title } = item.dataset;
    const shift = (text, to, neighbour, place) => {
      const button = addTool(item, text, `Move ${to}: ${title}`, () => {
        let other;
        change('move', () => (other = item[neighbour]) && { page, to: other.dataset.page }, () => { other[place](item); refresh(); (button.disabled ? item.querySelector('.tools button:enabled') : button)?.focus(); });
      });
      button.dataset.to = to;
    };
    shift('← Earlier', 'earlier', 'previousElementSibling', 'before');
    shift('Later →', 'later', 'nextElementSibling', 'after');
    addTool(item, 'Remove', `Remove ${title}`, () => change('removeMap', () => ({ page }), () => {
      const next = item.nextElementSibling ?? item.previousElementSibling;
      item.remove(); refresh();
      (next?.querySelector('.tools button:last-child') ?? $('search')).focus();
    })).classList.add('danger');
    // Dragging does the same as the buttons, so it needs no name of its own.
    const grip = Object.assign(document.createElement('span'), { className: 'grip', textContent: '⠿', title: 'Drag to move', ariaHidden: 'true' });
    item.querySelector('.tools').prepend(grip);
  }
  sortByDragging(cards, {
    ready: () => !form.hidden && !busy,
    moved: (item, to, undo) => change('move', () => ({ page: item.dataset.page, to: to.dataset.page }), refresh, { undo: () => { undo(); refresh(); } }),
  });

  function edit() {
    $('new-name').value = list.name; $('new-note').value = list.note; $('own-status').textContent = '';
    form.hidden = $('adding').hidden = false; $('about').hidden = true;
    cards.classList.add('sorting');
    refresh();
  }
  $('edit').addEventListener('click', () => { edit(); $('new-name').focus(); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const name = $('new-name').value, note = $('new-note').value;
    change('edit', () => ({ name, note }), address => {
      Object.assign(list, { address, name: name.trim(), note: note.trim() });
      form.hidden = $('adding').hidden = true; $('about').hidden = false;
      cards.classList.remove('sorting');
      for (const tools of cards.querySelectorAll('.tools')) tools.remove();
      showAbout(); showPlay();
      $('edit').focus();
    });
  });

  // Maps to add, found by their titles while the player types.
  function markAdded(item) {
    const button = item.querySelector('.tools button');
    button.disabled = true; button.textContent = 'In the list';
  }
  function foundCard(map) {
    const item = mapCard(map);
    item.dataset.page = map.page;
    addTool(item, '+ Add', `Add ${map.title}`, () => change('add', () => ({ page: map.page }), () => {
      markAdded(item);
      // While some of the list has yet to load, the new map shows up at its end later.
      if ($('more').hidden) cards.append(card(map));
      refresh();
      $('search').focus();
    }));
    return item;
  }
  let typed, asked = '';
  async function search() {
    const text = asked = $('search').value.trim();
    try {
      const maps = text ? await searchMaps(text) : [];
      if (text !== asked) return;
      found.replaceChildren(...maps.map(foundCard));
      $('found-status').textContent = text && !maps.length ? 'No published map has a title like that.' : '';
      refresh();
    } catch (error) { failed('search maps'); $('found-status').textContent = errorText(error); }
  }
  $('search').addEventListener('input', () => { clearTimeout(typed); typed = setTimeout(search, 250); });

  $('publish').addEventListener('click', () => {
    if (own.published) { change('unpublish', () => ({}), () => { own.published = false; showState(); }); return; }
    $('publish-status').textContent = '';
    $('maker-field').hidden = own.named;
    publishing.showModal();
  });
  $('not-yet').addEventListener('click', () => publishing.close());
  $('publish-form').addEventListener('submit', event => {
    event.preventDefault();
    change('publish', () => own.named ? {} : { maker: $('maker-name').value }, () => {
      // The page shows whose list it is, and so far the player had no name.
      if (!own.named) { location.reload(); return; }
      own.published = true;
      publishing.close();
      showState();
    }, { status: $('publish-status') });
  });
  $('delete').addEventListener('click', () => { deleting.returnValue = ''; deleting.showModal(); });
  deleting.addEventListener('close', () => {
    if (deleting.returnValue === 'delete') change('remove', () => ({}), () => location.assign('/lists?mine=1'));
  });

  showState();
  $('own').hidden = $('edit').hidden = $('publish').hidden = false;
  if (editing) { edit(); $('search').focus(); }
  return { refresh };
}
