// Backs up the live database and the list of accounts, unless neither has changed since the last backup.
// node --env-file=<file with CONVEX_DEPLOY_KEY and CLERK_SECRET_KEY> scripts/backup.js <private folder>
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const KEEP = 90;
const MAX_ROWS = 100_000;
const NAME = /^\d{4}-\d\d-\d\dT\d{6}Z$/;
// What Clerk changes when someone only signs in or visits.
const ACTIVITY = new Set(['last_sign_in_at', 'last_active_at', 'updated_at', 'attempts', 'expire_at', 'locked', 'lockout_expires_in_seconds', 'verification_attempts_remaining']);

async function convex(...args) {
  const cli = fileURLToPath(new URL('bin/main.js', import.meta.resolve('convex/package.json')));
  const { CLERK_SECRET_KEY, ...env } = process.env;
  const options = { cwd: fileURLToPath(new URL('..', import.meta.url)), env, maxBuffer: 2 ** 30, timeout: 10 * 60 * 1000 };
  return (await run(process.execPath, [cli, ...args], options)).stdout;
}

const lines = text => text.split(/\r?\n/).filter(Boolean);

// Leaves out `bodies`, which is most of the data. Every change to a body also changes a row in another table.
export async function readTables(convex) {
  const names = lines(await convex('data'));
  if (!names.length) throw new Error('The database has no tables.');
  return Object.fromEntries(await Promise.all(names.filter(name => name !== 'bodies').map(async name => {
    const rows = lines(await convex('data', name, '--format', 'jsonl', '--limit', `${MAX_ROWS}`));
    if (rows.length >= MAX_ROWS) throw new Error(`${name} has too many rows to compare. Raise MAX_ROWS.`);
    return [name, rows];
  })));
}

async function readUsers() {
  const users = [], limit = 500;
  for (let page; !page || page.length === limit;) {
    const after = users.length ? `&starting_after=${users.at(-1).id}` : '';
    const response = await fetch(`https://api.clerk.com/v1/users?limit=${limit}&order_by=created_at${after}`, {
      headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` }, signal: AbortSignal.timeout(60 * 1000),
    });
    if (!response.ok) throw new Error(`Clerk answered ${response.status}.`);
    users.push(...page = await response.json());
  }
  return users;
}

async function exportTo(path) {
  await convex('export', '--path', path);
  // A complete ZIP file ends with this 22-byte record.
  if ((await readFile(path)).subarray(-22).readUInt32LE() !== 0x06054b50) throw new Error('The export is incomplete.');
}

export async function backUp(folder, { tables, users }, exportTo, now = new Date()) {
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([tables, users], (key, value) => ACTIVITY.has(key) ? undefined : value)).digest('hex');
  const backups = (await readdir(folder)).filter(name => NAME.test(name)).sort();
  const last = backups.length && await readFile(join(folder, backups.at(-1), 'fingerprint.txt'), 'utf8').catch(() => '');
  if (last === fingerprint) return 'No changes';

  const partial = join(folder, 'partial'), name = now.toISOString().replace(/:|\.\d+/g, '');
  await rm(partial, { recursive: true, force: true });
  await mkdir(partial);
  await exportTo(join(partial, 'convex.zip'));
  await writeFile(join(partial, 'clerk.json'), JSON.stringify(users, null, 2));
  await writeFile(join(partial, 'fingerprint.txt'), fingerprint);
  await rename(partial, join(folder, name));
  for (const old of [...backups, name].slice(0, -KEEP)) await rm(join(folder, old), { recursive: true });
  const counts = Object.entries({ ...tables, accounts: users }).map(([name, rows]) => `${rows.length} ${name}`);
  return `Saved ${name}: ${counts.join(', ')}`;
}

const notify = () => run('powershell.exe', ['-NoProfile', '-Command', `
  $ErrorActionPreference = 'Stop'
  [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
  [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime]
  $toast = [Windows.Data.Xml.Dom.XmlDocument]::new()
  $toast.LoadXml('<toast><visual><binding template="ToastGeneric"><text>Margin of Error backup failed</text><text>The reason is in backup.log, in the backups folder.</text></binding></visual></toast>')
  $app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show($toast)`]);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2], log = line => appendFile(join(folder, 'backup.log'), `${new Date().toISOString()} ${line}\n`);
  try {
    const [tables, users] = await Promise.all([readTables(convex), readUsers()]);
    await log(await backUp(folder, { tables, users }, exportTo));
  } catch (error) {
    process.exitCode = 1;
    await Promise.all([notify(), log(`Failed: ${error.message}`)]);
  }
}
