import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { NovaService } from '../src/core/service';
import { sha1 } from '../src/core/util';
import { json, startServer, tempDir } from './helpers';

const cipher = { secure: false, encrypt: (s: string) => Buffer.from(s).toString('base64'), decrypt: (b: string) => Buffer.from(b, 'base64').toString() };
const host = { appVersion: '0.4.5', openPath: async () => {}, openExternal: async () => {}, installUpdate: async () => {} };

async function svcWith(routes: Record<string, any>, extra: Record<string, string> = {}) {
  const srv = await startServer(routes);
  const dataDir = await tempDir();
  const svc = new NovaService({ dataDir, cipher, host,
    modrinthBase: srv.url + '/mr', curseforgeBase: srv.url + '/cf', updateApiBase: srv.url, updateRepo: 'x/y', ...extra } as any);
  await svc.init();
  return { svc, srv, dataDir };
}

test('Modrinth: search, then install a shader into shaderpacks with sha1 verify', async () => {
  const shaderBytes = randomBytes(2048);
  const { svc, srv } = await svcWith({
    '/mr/search': (_q: any, res: any) => json(res, 200, { total_hits: 1, hits: [{ project_id: 'comp', slug: 'complementary', title: 'Complementary', author: 'emin', description: 'shaders', downloads: 5000, project_type: 'shader', categories: ['iris'], versions: ['1.21.4'], date_modified: '2026-01-01', icon_url: '' }] }),
    '/mr/project/comp/version': (_q: any, res: any) => json(res, 200, [{ id: 'v1', name: 'r5', version_number: 'r5.0', game_versions: ['1.21.4'], loaders: ['iris'], date_published: '2026-01-01', downloads: 10, files: [{ url: srvUrl() + '/dl/comp.zip', filename: 'complementary-r5.zip', hashes: { sha1: sha1(shaderBytes) }, size: shaderBytes.length, primary: true }], dependencies: [] }]),
    '/dl/comp.zip': shaderBytes,
  });
  const srvUrl = () => srv.url;
  try {
    const found = await svc.searchContent('modrinth', { q: 'complementary', kind: 'shader' });
    assert.equal(found.items[0].title, 'Complementary');
    assert.equal(found.items[0].kind, 'shader');
    const profile = await svc.createProfile({ name: 'Shaders', versionId: '1.21.4' });
    const r = await svc.installContent(profile.id, found.items[0]);
    assert.equal(r.installed, 1);
    const onDisk = await readFile(join(profile.gameDir, 'shaderpacks', 'complementary-r5.zip'));
    assert.deepEqual(onDisk, shaderBytes);
    const list = await svc.listContent(profile.id);
    assert.equal(list.length, 1);
    assert.equal(list[0].kind, 'shader');
  } finally { await srv.close(); }
});

test('Modrinth: installing a mod also installs its required dependency', async () => {
  const modBytes = randomBytes(1000), apiBytes = randomBytes(1200);
  const { svc, srv } = await svcWith({
    '/mr/project/sodium/version': (_q: any, res: any) => json(res, 200, [{ id: 'sv', name: 's', version_number: '0.5', game_versions: ['1.21.4'], loaders: ['fabric'], date_published: '2026-01-01', downloads: 1, files: [{ url: u() + '/dl/sodium.jar', filename: 'sodium.jar', hashes: { sha1: sha1(modBytes) }, size: modBytes.length, primary: true }], dependencies: [{ project_id: 'fapi', dependency_type: 'required' }] }]),
    '/mr/project/fapi/version': (_q: any, res: any) => json(res, 200, [{ id: 'fv', name: 'f', version_number: '0.1', game_versions: ['1.21.4'], loaders: ['fabric'], date_published: '2026-01-01', downloads: 1, files: [{ url: u() + '/dl/fapi.jar', filename: 'fabric-api.jar', hashes: { sha1: sha1(apiBytes) }, size: apiBytes.length, primary: true }], dependencies: [] }]),
    '/dl/sodium.jar': modBytes, '/dl/fapi.jar': apiBytes,
  });
  const u = () => srv.url;
  try {
    const profile = await svc.createProfile({ name: 'Fabric', versionId: '1.21.4' });
    await svc.store.update((d) => { const p = d.profiles.find((x) => x.id === profile.id)!; p.loader = { type: 'fabric' }; });
    const r = await svc.installContent(profile.id, { id: 'sodium', source: 'modrinth', kind: 'mod', slug: 'sodium', title: 'Sodium', author: '', summary: '', downloads: 0, categories: [], gameVersions: [], loaders: [], updated: '', url: '' });
    assert.equal(r.installed, 2, 'mod + dependency');
    await stat(join(profile.gameDir, 'mods', 'sodium.jar'));
    await stat(join(profile.gameDir, 'mods', 'fabric-api.jar'));
  } finally { await srv.close(); }
});

test('installing a mod without a loader is refused', async () => {
  const { svc, srv } = await svcWith({});
  try {
    const profile = await svc.createProfile({ name: 'Vanilla', versionId: '1.21.4' });
    await assert.rejects(svc.installContent(profile.id, { id: 'x', source: 'modrinth', kind: 'mod', slug: 'x', title: 'X', author: '', summary: '', downloads: 0, categories: [], gameVersions: [], loaders: [], updated: '', url: '' }), /yükleyici/);
  } finally { await srv.close(); }
});

test('CurseForge needs a key; with a key it searches', async () => {
  let gotKey: string | undefined;
  const { svc, srv } = await svcWith({
    '/cf/mods/search': (req: any, res: any) => { gotKey = req.headers['x-api-key']; json(res, 200, { pagination: { totalCount: 1 }, data: [{ id: 238222, slug: 'jei', name: 'JEI', authors: [{ name: 'mezz' }], summary: 'items', downloadCount: 1e8, categories: [], latestFilesIndexes: [{ gameVersion: '1.21.1', modLoader: 6 }], dateModified: '2026-01-01', links: { websiteUrl: 'https://cf/jei' } }] }); },
  });
  try {
    assert.equal(await svc.isCurseforgeEnabled(), false);
    await assert.rejects(svc.searchContent('curseforge', { q: 'jei', kind: 'mod' }), /anahtar/);
    await svc.setCurseforgeApiKey('CF-SECRET');
    assert.equal(await svc.isCurseforgeEnabled(), true);
    const r = await svc.searchContent('curseforge', { q: 'jei', kind: 'mod' });
    assert.equal(r.items[0].title, 'JEI');
    assert.equal(gotKey, 'CF-SECRET');
  } finally { await srv.close(); }
});

test('remove deletes the file and listContent reconciles with disk', async () => {
  const { svc, srv } = await svcWith({});
  try {
    const profile = await svc.createProfile({ name: 'P', versionId: '1.21.4' });
    await mkdir(join(profile.gameDir, 'shaderpacks'), { recursive: true });
    await writeFile(join(profile.gameDir, 'shaderpacks', 'a.zip'), 'x');
    await svc.store.update((d) => { const p = d.profiles.find((x) => x.id === profile.id)!; p.content = [
      { projectId: 'a', source: 'modrinth', kind: 'shader', title: 'A', filename: 'a.zip', versionId: 'v', versionNumber: '1', installedAt: '' },
      { projectId: 'b', source: 'modrinth', kind: 'shader', title: 'B', filename: 'gone.zip', versionId: 'v', versionNumber: '1', installedAt: '' },
    ]; });
    const list = await svc.listContent(profile.id); // 'gone.zip' not on disk → dropped
    assert.deepEqual(list.map((c) => c.filename), ['a.zip']);
    await svc.removeContent(profile.id, 'shader', 'a.zip');
    await assert.rejects(stat(join(profile.gameDir, 'shaderpacks', 'a.zip')));
    assert.equal((await svc.listContent(profile.id)).length, 0);
  } finally { await srv.close(); }
});
