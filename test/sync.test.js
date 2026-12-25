import test from 'node:test';
import assert from 'node:assert/strict';
import { createSync, newPageId, placeholder, unsaved } from '../src/sync.js';

// An account that any number of devices can use.
function account() {
  const maps = new Map(), devices = new Set();
  let failing = null, saves = 0;
  const list = () => [...maps].map(([page, { revision, beaten }]) => ({ page, revision, beaten }));
  const api = {
    async load(id) { return maps.has(id) ? { ...maps.get(id) } : null; },
    async save(id, text, base, beaten) {
      if (failing) throw failing;
      if (text === 'huge') throw Object.assign(new Error(), { data: 'Too large.' });
      saves++;
      const map = maps.get(id);
      if (map?.text === text) { map.beaten ||= beaten; return { revision: map.revision }; }
      if (map && map.revision !== base) return { revision: map.revision, conflict: true };
      const revision = (map?.revision ?? 0) + 1;
      maps.set(id, { revision, text, beaten });
      return { revision };
    },
    async remove(id) { maps.delete(id); },
  };
  return {
    texts: () => [...maps.values()].map(({ text }) => text).sort(),
    saves: () => saves,
    fail(error) { failing = error; },
    device(...pages) {
      const statuses = [];
      const notebook = {
        pages, removed: new Set(), playing: false,
        text: page => page.text, beaten: page => !!page.beaten, busy: () => notebook.playing,
        add(text, cloud) { pages.push({ text, cloud }); },
        replace(page, text) { page.text = text; },
        drop(page) { pages.splice(pages.indexOf(page), 1); },
        store() {},
      };
      const sync = createSync({ api, notebook, pause: 1, retry: 1, delay: 20, onStatus: (...status) => statuses.push(status) });
      const device = { notebook, pages, statuses, edited: sync.edited, receive: () => sync.receive(list()), sync: () => { sync.receive(list()); return sync.flush(); }, texts: () => pages.map(({ text }) => text).sort(), stop: sync.stop };
      devices.add(device);
      return device;
    },
  };
}
const draft = text => ({ text, cloud: unsaved() });

test('a save that is held back for now goes through later, unlike one that is refused', async () => {
  const cloud = account(), laptop = cloud.device(draft('one'));
  cloud.fail(Object.assign(new Error(), { data: { later: 'Paused.' } }));
  await laptop.sync();
  assert.deepEqual([laptop.statuses.at(-1)[0], laptop.statuses.at(-1)[1].data.later], ['failed', 'Paused.']);
  cloud.fail(null);
  while (!cloud.saves()) await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(cloud.texts(), ['one']);
  laptop.stop();
});

test('a page and its edits reach another device', async () => {
  const cloud = account(), laptop = cloud.device(draft('one')), phone = cloud.device({ text: 'blank', cloud: placeholder('blank') });
  await laptop.sync(); await phone.sync();
  assert.deepEqual(phone.texts(), ['one'], 'the placeholder gives way');
  phone.pages[0].text = 'one, edited';
  await phone.sync(); await laptop.sync();
  assert.deepEqual(laptop.texts(), ['one, edited']);
  assert.deepEqual(laptop.statuses.at(-1), ['saved']);
});

test('an untouched placeholder is not saved', async () => {
  const cloud = account(), laptop = cloud.device({ text: 'blank', cloud: placeholder('blank') });
  await laptop.sync();
  assert.deepEqual(cloud.texts(), []);
  laptop.pages[0].text = 'drawn on';
  await laptop.sync();
  assert.deepEqual(cloud.texts(), ['drawn on']);
});

test('edits on two devices at once are both kept', async () => {
  const cloud = account(), laptop = cloud.device(draft('one')), phone = cloud.device();
  await laptop.sync(); await phone.sync();
  laptop.pages[0].text = 'from the laptop'; phone.pages[0].text = 'from the phone';
  await laptop.sync(); await phone.sync(); await laptop.sync();
  const both = ['from the laptop', 'from the phone'];
  for (const texts of [cloud.texts(), phone.texts(), laptop.texts()]) assert.deepEqual(texts, both);
});

test('a win reaches another device without getting in the way of its edits', async () => {
  const cloud = account(), laptop = cloud.device(draft('one')), phone = cloud.device();
  await laptop.sync(); await phone.sync();
  laptop.pages[0].beaten = true;
  await laptop.sync(); await phone.sync();
  assert.equal(phone.pages[0].cloud.beaten, true);
  laptop.pages[0].beaten = false; laptop.pages[0].text = 'two';
  await laptop.sync(); await phone.sync();
  assert.equal(phone.pages[0].cloud.beaten, false);
  laptop.pages[0].beaten = true; phone.pages[0].text = 'three';
  await laptop.sync(); await phone.sync();
  assert.deepEqual(cloud.texts(), ['three']);
});

test('edits wait and go together, unless the player saves', async () => {
  const cloud = account(), laptop = cloud.device(draft('one'));
  await laptop.sync();
  for (const text of ['two', 'three', 'four']) { laptop.pages[0].text = text; laptop.edited(); await laptop.receive(); }
  assert.deepEqual([cloud.texts(), laptop.statuses.at(-1)], [['one'], ['unsaved']]);
  while (cloud.saves() < 2) await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(cloud.texts(), ['four']);
  laptop.pages[0].text = 'five'; laptop.edited();
  await laptop.sync();
  assert.deepEqual([cloud.texts(), cloud.saves(), laptop.statuses.at(-1)], [['five'], 3, ['saved']]);
  laptop.stop();
});

test('a page deleted on one device goes from the other, unless it has unsent edits', async () => {
  const cloud = account(), laptop = cloud.device(draft('kept'), draft('gone')), phone = cloud.device();
  await laptop.sync(); await phone.sync();
  for (const page of [...laptop.pages]) laptop.notebook.removed.add(page.cloud.id);
  laptop.pages.length = 0;
  phone.pages.find(({ text }) => text === 'kept').text = 'kept, edited';
  await laptop.sync(); await phone.sync();
  assert.deepEqual(phone.texts(), ['kept, edited']);
  assert.deepEqual(cloud.texts(), ['kept, edited']);
});

test('a page being played changes once the player is done', async () => {
  const cloud = account(), laptop = cloud.device(draft('one')), phone = cloud.device();
  await laptop.sync(); await phone.sync();
  laptop.pages[0].text = 'two';
  await laptop.sync();
  phone.notebook.playing = true;
  const synced = phone.sync();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(phone.texts(), ['one']);
  phone.notebook.playing = false;
  await synced;
  assert.deepEqual(phone.texts(), ['two']);
});

test('a refused page is reported without holding up the others', async () => {
  const cloud = account(), laptop = cloud.device(draft('huge'), draft('small'));
  await laptop.sync();
  assert.deepEqual(cloud.texts(), ['small']);
  assert.deepEqual(laptop.statuses.at(-1), ['refused', 'Too large.']);
});

test('a failed save is tried again', async () => {
  const cloud = account(), laptop = cloud.device(draft('one'));
  cloud.fail(new Error('offline'));
  await laptop.sync();
  assert.equal(laptop.statuses.at(-1)[0], 'failed');
  cloud.fail(null);
  while (!cloud.texts().length) await new Promise(resolve => setTimeout(resolve, 2));
  assert.deepEqual(cloud.texts(), ['one']);
  laptop.stop();
});

test('page IDs suit the account and its links', () => assert.match(newPageId(), /^[A-Za-z0-9]{10}$/));
