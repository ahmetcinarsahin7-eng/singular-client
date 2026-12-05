import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { NovaService } from '../src/core/service';
import { hashPassword, verifyPassword } from '../src/core/lock';
import { tempDir } from './helpers';

const cipher = { secure: false, encrypt: (s: string) => Buffer.from(s).toString('base64'), decrypt: (b: string) => Buffer.from(b, 'base64').toString() };
const host = { appVersion: 't', openPath: async () => {}, openExternal: async () => {} };

async function fresh(dataDir?: string) {
  const svc = new NovaService({ dataDir: dataDir ?? (await tempDir()), cipher, host });
  await svc.init();
  return svc;
}

test('password hashing uses a salt and verifies correctly', async () => {
  const a = await hashPassword('gizli1234'), b = await hashPassword('gizli1234');
  assert.notEqual(a.hash, b.hash);
  assert.equal(await verifyPassword('gizli1234', a), true);
  assert.equal(await verifyPassword('yanlis', a), false);
});

test('no password: nothing is locked; the prompt can be skipped once', async () => {
  const svc = await fresh();
  let s = await svc.getLockState();
  assert.deepEqual([s.enabled, s.locked, s.passwordPrompted], [false, false, false]);
  svc.checkAccess('listProfiles'); // no throw
  await svc.skipPasswordPrompt();
  s = await svc.getLockState();
  assert.equal(s.passwordPrompted, true);
});

test('with a password the launcher is locked after restart and the RPC guard blocks calls', async () => {
  const dir = await tempDir();
  const svc = await fresh(dir);
  await assert.rejects(svc.setLauncherPassword('123'), /en az 4/);
  await svc.setLauncherPassword('elma42');
  svc.checkAccess('listProfiles'); // the user who set it stays unlocked
  const raw = await readFile(svc.store.file, 'utf8');
  assert.doesNotMatch(raw, /elma42/, 'password must never be stored in plain text');

  const again = await fresh(dir); // launcher restarted
  assert.equal((await again.getLockState()).locked, true);
  assert.throws(() => again.checkAccess('listProfiles'), /kilitli/);
  assert.throws(() => again.checkAccess('launchProfile'), /kilitli/);
  again.checkAccess('getLockState'); // allowed while locked
  again.checkAccess('unlock');
  await assert.rejects(again.unlock('armut'), /yanlış/);
  await again.unlock('elma42');
  assert.equal((await again.getLockState()).locked, false);
  again.checkAccess('listProfiles');
});

test('changing or removing the password needs the current one', async () => {
  const svc = await fresh();
  await svc.setLauncherPassword('ilk-sifre');
  await assert.rejects(svc.setLauncherPassword('yeni-sifre', 'yanlis'), /Mevcut şifre yanlış/);
  await svc.setLauncherPassword('yeni-sifre', 'ilk-sifre');
  await svc.setLauncherPassword(null, 'yeni-sifre');
  assert.equal((await svc.getLockState()).enabled, false);
});

test('five wrong attempts pause unlocking', async () => {
  const dir = await tempDir();
  await (await fresh(dir)).setLauncherPassword('dogru-sifre');
  const svc = await fresh(dir);
  for (let i = 0; i < 5; i++) await assert.rejects(svc.unlock('x'), /yanlış/);
  await assert.rejects(svc.unlock('dogru-sifre'), /saniye sonra/);
  assert.ok((await svc.getLockState()).retryAfterSeconds > 0);
});

test('forgot password: reset removes the password and all accounts', async () => {
  const dir = await tempDir();
  const first = await fresh(dir);
  await first.store.update((d) => { d.accounts.push({ id: 'u', username: 'Steve', addedAt: '', secrets: 'x' }); d.activeAccountId = 'u'; });
  await first.setLauncherPassword('unuttum');
  const svc = await fresh(dir);
  svc.checkAccess('resetLockAndAccounts');
  await svc.resetLockAndAccounts();
  const s = await svc.getLockState();
  assert.deepEqual([s.enabled, s.locked, s.passwordPrompted], [false, false, false]);
  assert.equal((await svc.listAccounts()).length, 0);
});
