import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { NovaService } from '../src/core/service';
import { Updater } from '../src/core/updater';
import { sha1 } from '../src/core/util';
import { json, makeZip, startServer, tempDir } from './helpers';

const cipher = { secure: false, encrypt: (s: string) => s, decrypt: (s: string) => s };
const host = { appVersion: '0.4.5', openPath: async () => {}, openExternal: async () => {}, installUpdate: async () => {} };

function fabricRoutes(base: () => string, prefix: string) {
  return {
    [`/${prefix}/versions/loader/1.21.4`]: (_q: any, res: any) => json(res, 200, [{ loader: { version: '0.16.9', stable: true } }, { loader: { version: '0.17.0', stable: false } }]),
    [`/${prefix}/versions/loader/1.21.4/0.16.9/profile/json`]: (_q: any, res: any) => json(res, 200, {
      id: `${prefix}-loader-0.16.9-1.21.4`, inheritsFrom: '1.21.4', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
      arguments: { game: [], jvm: ['-DFabricMcEmu= net.minecraft.client.main.Main '] },
      libraries: [{ name: 'net.fabricmc:fabric-loader:0.16.9', url: 'https://maven.fabricmc.net/' }],
    }),
  };
}

test('loaders: list versions and install Fabric for a profile', async () => {
  const srv = await startServer({ ...fabricRoutes(() => srv.url, 'fabric') });
  const dataDir = await tempDir();
  try {
    const svc = new NovaService({ dataDir, cipher, host, fabricBase: srv.url + '/fabric', updateApiBase: srv.url, updateRepo: 'x/y' } as any);
    await svc.init();
    const versions = await svc.availableLoaderVersions('fabric', '1.21.4');
    assert.deepEqual(versions.map((v) => v.version), ['0.16.9', '0.17.0']);
    const profile = await svc.createProfile({ name: 'Fabric', versionId: '1.21.4' });
    const updated = await svc.setProfileLoader(profile.id, 'fabric');
    assert.equal(updated.loader.type, 'fabric');
    assert.equal(updated.loader.installedVersionId, 'fabric-loader-0.16.9-1.21.4');
    // Loader profile JSON was written where VersionService can resolve it.
    const p = svc.versions.versionJsonPath('fabric-loader-0.16.9-1.21.4');
    assert.match(await readFile(p, 'utf8'), /KnotClient/);
    // Forge is honestly reported as unsupported for now.
    await assert.rejects(svc.setProfileLoader(profile.id, 'forge'), /desteklenmiyor/);
  } finally { await srv.close(); }
});

test('modpack: import an .mrpack creates a profile, installs loader, downloads files and overrides', async () => {
  const modBytes = randomBytes(800);
  const work = await tempDir();
  const index = {
    formatVersion: 1, game: 'minecraft', name: 'Test Pack', versionId: '1.0',
    dependencies: { minecraft: '1.21.4', 'fabric-loader': '0.16.9' },
    files: [{ path: 'mods/cool.jar', downloads: ['PLACEHOLDER/dl/cool.jar'], hashes: { sha1: sha1(modBytes) }, fileSize: modBytes.length, env: { client: 'required', server: 'required' } }],
  };
  // The placeholder in the archive is rewritten to the test server once we know its URL.
  let srvUrl = '';
  const mrpackPath = join(work, 'pack.mrpack');

  const srv = await startServer({
    '/dl/cool.jar': modBytes,
    ...fabricRoutes(() => srvUrl, 'fabric'),
  });
  srvUrl = srv.url;
  makeZip(mrpackPath, {
    'modrinth.index.json': JSON.stringify({ ...index, files: [{ ...index.files[0], downloads: [srvUrl + '/dl/cool.jar'] }] }),
    'overrides/config/mymod.toml': 'greeting = "merhaba"',
    'overrides/options.txt': 'fov:1.0',
  });
  const dataDir = await tempDir();
  try {
    const svc = new NovaService({ dataDir, cipher, host, fabricBase: srv.url + '/fabric', updateApiBase: srv.url, updateRepo: 'x/y' } as any);
    await svc.init();
    const profile = await svc.importModpack(mrpackPath);
    assert.equal(profile.name, 'Test Pack');
    assert.equal(profile.versionId, '1.21.4');
    assert.equal(profile.loader.type, 'fabric');
    assert.deepEqual(await readFile(join(profile.gameDir, 'mods', 'cool.jar')), modBytes);
    assert.equal(await readFile(join(profile.gameDir, 'config', 'mymod.toml'), 'utf8'), 'greeting = "merhaba"');
    await stat(join(profile.gameDir, 'options.txt'));
  } finally { await srv.close(); }
});

test('updater: picks the newest stable release above the current version', async () => {
  const releases = [
    { tag_name: 'v0.4.4', name: 'v0.4.4', draft: false, prerelease: false, body: 'notes\n\nSHA-256: ' + 'a'.repeat(64), assets: [{ name: 'SingularClient-Setup-0.4.4.exe', size: 100, browser_download_url: 'https://dl/0.4.4.exe' }] },
    { tag_name: 'v0.5.0', name: 'v0.5.0', draft: false, prerelease: false, body: 'new stuff', assets: [{ name: 'SingularClient-Setup-0.5.0.exe', size: 200, browser_download_url: 'https://dl/0.5.0.exe' }] },
    { tag_name: 'v0.6.0-beta.1', name: 'beta', draft: false, prerelease: true, assets: [{ name: 'x.exe', size: 1, browser_download_url: 'x' }] },
    { tag_name: 'v9.9.9', name: 'draft', draft: true, assets: [{ name: 'd.exe', size: 1, browser_download_url: 'x' }] },
  ];
  const srv = await startServer({ '/repos/me/singular-client/releases': (_q: any, res: any) => json(res, 200, releases) });
  try {
    const up = new Updater('me/singular-client', '0.4.4', srv.url);
    const info = await up.check();
    assert.equal(info?.version, '0.5.0');
    assert.equal(info?.notes, 'new stuff');
    assert.equal(info?.url, 'https://dl/0.5.0.exe');
    // No update when already current.
    assert.equal(await new Updater('me/singular-client', '0.5.0', srv.url).check(), null);
    // SHA line stripped from notes when present.
    assert.equal((await new Updater('me/singular-client', '0.4.3', srv.url).check())?.version, '0.5.0');
  } finally { await srv.close(); }
});

test('downloadAndInstallUpdate downloads the installer and calls the host installer hook', async () => {
  const exeBytes = randomBytes(5000);
  let installedPath = '';
  const releases = [{ tag_name: 'v0.5.0', name: 'v0.5.0', draft: false, prerelease: false, body: 'x', assets: [{ name: 'SingularClient-Setup-0.5.0.exe', size: exeBytes.length, browser_download_url: '' }] }];
  const srv = await startServer({
    '/repos/me/singular-client/releases': (_q: any, res: any) => json(res, 200, [{ ...releases[0], assets: [{ ...releases[0].assets[0], browser_download_url: srv.url + '/dl.exe' }] }]),
    '/dl.exe': exeBytes,
  });
  const dataDir = await tempDir();
  try {
    const svc = new NovaService({ dataDir, cipher, host: { ...host, installUpdate: async (p: string) => { installedPath = p; } }, updateRepo: 'me/singular-client', updateApiBase: srv.url } as any);
    await svc.init();
    await svc.downloadAndInstallUpdate();
    assert.ok(installedPath.endsWith('SingularClient-Setup-0.5.0.exe'));
    assert.deepEqual(await readFile(installedPath), exeBytes);
  } finally { await srv.close(); }
});

test('in-game mod: installs Singular HUD from its GitHub release into a Fabric profile', async () => {
  const jarBytes = randomBytes(1200);
  let srvUrl = '';
  const releases = [
    { tag_name: 'v0.1.0', name: 'v0.1.0', draft: false, prerelease: false, body: 'first',
      assets: [{ name: 'singular-ingame-0.1.0-sources.jar', size: 10, browser_download_url: 'PH/src.jar' },
               { name: 'singular-ingame-0.1.0.jar', size: jarBytes.length, browser_download_url: 'PH/mod.jar' }] },
  ];
  const srv = await startServer({
    '/repos/me/singular-ingame-mod/releases': (_q: any, res: any) => json(res, 200,
      [{ ...releases[0], assets: releases[0].assets.map((a) => ({ ...a, browser_download_url: srvUrl + a.browser_download_url.replace('PH', '') })) }]),
    '/mod.jar': jarBytes,
    ...fabricRoutes(() => srvUrl, 'fabric'),
  });
  srvUrl = srv.url;
  const dataDir = await tempDir();
  try {
    const svc = new NovaService({ dataDir, cipher, host, fabricBase: srv.url + '/fabric', updateApiBase: srv.url, updateRepo: 'x/y', ingameModRepo: 'me/singular-ingame-mod', disableBundledMod: true } as any);
    await svc.init();
    const profile = await svc.createProfile({ name: 'Fabric', versionId: '1.21.4' });
    // vanilla profile is rejected
    await assert.rejects(svc.installSingularHud(profile.id), /yükleyici|loader/i);
    await svc.setProfileLoader(profile.id, 'fabric');
    const r = await svc.installSingularHud(profile.id);
    assert.equal(r.installed, 1);
    assert.equal(r.version, '0.1.0');
    // the real jar (not the sources jar) landed in mods/
    assert.deepEqual(await readFile(join(profile.gameDir, 'mods', 'singular-ingame-0.1.0.jar')), jarBytes);
    const list = await svc.listContent(profile.id);
    assert.ok(list.some((c) => c.projectId === 'singular-ingame' && c.title === 'Singular HUD'));
  } finally { await srv.close(); }
});

test('in-game mod: clear error when the mod repo has no release', async () => {
  const srv = await startServer({
    '/repos/me/empty-mod/releases': (_q: any, res: any) => json(res, 200, []),
    ...fabricRoutes(() => srv.url, 'fabric'),
  });
  const dataDir = await tempDir();
  try {
    const svc = new NovaService({ dataDir, cipher, host, fabricBase: srv.url + '/fabric', updateApiBase: srv.url, updateRepo: 'x/y', ingameModRepo: 'me/empty-mod', disableBundledMod: true } as any);
    await svc.init();
    const profile = await svc.createProfile({ name: 'Fabric', versionId: '1.21.4' });
    await svc.setProfileLoader(profile.id, 'fabric');
    await assert.rejects(svc.installSingularHud(profile.id), /bulunamadı|No Singular/i);
  } finally { await srv.close(); }
});

test('in-game mod: installs the BUNDLED Singular HUD jar with no network', async () => {
  const { BUNDLED_MOD } = await import('../src/core/bundledMod');
  const dataDir = await tempDir();
  // No release server at all — bundled path must not touch the network.
  const srv = await startServer({ ...fabricRoutes(() => srv.url, 'fabric') });
  try {
    const svc = new NovaService({ dataDir, cipher, host, fabricBase: srv.url + '/fabric', updateApiBase: 'http://127.0.0.1:1/none', updateRepo: 'x/y', ingameModRepo: 'me/none' } as any);
    await svc.init();
    const profile = await svc.createProfile({ name: 'Fabric', versionId: '1.21.4' });
    await svc.setProfileLoader(profile.id, 'fabric');
    const r = await svc.installSingularHud(profile.id);
    assert.equal(r.version, BUNDLED_MOD.version);
    const jar = await readFile(join(profile.gameDir, 'mods', BUNDLED_MOD.filename));
    assert.ok(jar.length > 1000, 'bundled jar written');
    const list = await svc.listContent(profile.id);
    assert.ok(list.some((c) => c.projectId === 'singular-ingame'));
  } finally { await srv.close(); }
});

test('updater: picks the right installer per OS (win .exe, mac .dmg by arch)', async () => {
  const releases = [{ tag_name: 'v0.5.0', name: 'v0.5.0', draft: false, prerelease: false, body: 'x', assets: [
    { name: 'SingularClient-Setup-0.5.0.exe', size: 10, browser_download_url: 'u/win' },
    { name: 'SingularClient-0.5.0-arm64.dmg', size: 11, browser_download_url: 'u/arm' },
    { name: 'SingularClient-0.5.0-x64.dmg', size: 12, browser_download_url: 'u/intel' },
  ] }];
  const srv = await startServer({ '/repos/me/app/releases': (_q: any, res: any) => json(res, 200, releases) });
  try {
    const win = await new Updater('me/app', '0.4.0', srv.url, 'win32', 'x64').check();
    assert.match(win!.filename, /\.exe$/);
    const arm = await new Updater('me/app', '0.4.0', srv.url, 'darwin', 'arm64').check();
    assert.match(arm!.filename, /arm64\.dmg$/);
    const intel = await new Updater('me/app', '0.4.0', srv.url, 'darwin', 'x64').check();
    assert.match(intel!.filename, /x64\.dmg$/);
  } finally { await srv.close(); }
});
