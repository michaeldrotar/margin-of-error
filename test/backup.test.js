import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backUp, readTables } from '../scripts/backup.js';

const data = { tables: { maps: ['{ "revision": 1 }'] }, users: [{ id: 'user_1', first_name: 'Ada', last_sign_in_at: 1, email_addresses: [{ updated_at: 1 }] }] };
const day = number => new Date(Date.UTC(2026, 0, number));
const exportTo = path => writeFile(path, 'zip');

async function tempFolder(t) {
  const folder = await mkdtemp(join(tmpdir(), 'backup-'));
  t.after(() => rm(folder, { recursive: true }));
  return folder;
}

test('a backup is saved only when something other than activity changed', async t => {
  const folder = await tempFolder(t), save = (changes, number) => backUp(folder, { ...data, ...changes }, exportTo, day(number));
  assert.equal(await save({}, 1), 'Saved 2026-01-01T000000Z: 1 maps, 1 accounts');
  assert.deepEqual(JSON.parse(await readFile(join(folder, '2026-01-01T000000Z', 'clerk.json'))), data.users);
  const [user] = data.users;
  assert.equal(await save({ users: [{ ...user, last_sign_in_at: 2, email_addresses: [{ updated_at: 2 }] }] }, 2), 'No changes');
  assert.match(await save({ users: [{ ...user, first_name: 'Grace' }] }, 3), /^Saved/);
  assert.match(await save({ tables: { maps: ['{ "revision": 2 }'] } }, 4), /^Saved/);
  assert.match(await save({ tables: { ...data.tables, notes: [] } }, 5), /^Saved/, 'a new table counts');
});

test('a failed export leaves the backups as they were, and the next run tries again', async t => {
  const folder = await tempFolder(t);
  await assert.rejects(backUp(folder, data, async path => { await exportTo(path); throw new Error('Offline'); }, day(1)), /Offline/);
  assert.deepEqual(await readdir(folder), ['partial']);
  await backUp(folder, data, exportTo, day(2));
  assert.deepEqual(await readdir(folder), ['2026-01-02T000000Z']);
});

test('only the oldest backups beyond 90 are deleted', async t => {
  const folder = await tempFolder(t), others = ['2025-01-01 mine', 'backup.log', 'notes'];
  for (const name of others) await mkdir(join(folder, name));
  for (let number = 1; number <= 92; number++) await backUp(folder, { ...data, tables: { maps: [`${number}`] } }, exportTo, day(number));
  const names = await readdir(folder), backups = names.filter(name => !others.includes(name));
  assert.equal(backups.length, 90);
  assert.equal(backups[0], '2026-01-03T000000Z');
  assert.equal(names.length, 93);
});

test('reading the tables finds new ones, skips level data and refuses a cut-off list', async () => {
  const fake = rows => async (command, table) => table ? '{}\n'.repeat(rows) : 'bodies\nmaps\nnotes\n';
  assert.deepEqual(await readTables(fake(2)), { maps: ['{}', '{}'], notes: ['{}', '{}'] });
  await assert.rejects(readTables(fake(100_000)), /too many rows/);
  await assert.rejects(readTables(async () => ''), /no tables/);
});
