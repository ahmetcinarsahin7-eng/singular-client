import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mavenPath, mergeVersion, Platform, rulesAllow, VersionJson, VersionService } from '../src/core/versions';
import { sha1 } from '../src/core/util';
import { startServer, tempDir } from './helpers';

const win: Platform = { name: 'windows', arch: 'x64', version: '10.0.22631' };
const mac: Platform = { name: 'osx', arch: 'arm64', version: '23.0' };

test('rules: allow/disallow by os, arch, version and features', () => {
  assert.equal(rulesAllow(undefined, win), true);
  assert.equal(rulesAllow([{ action: 'allow' }, { action: 'disallow', os: { name: 'osx' } }], win), true);
  assert.equal(rulesAllow([{ action: 'allow' }, { action: 'disallow', os: { name: 'osx' } }], mac), false);
  assert.equal(rulesAllow([{ action: 'allow', os: { name: 'windows' } }], mac), false);
  assert.equal(rulesAllow([{ action: 'allow', os: { arch: 'x86' } }], win), false);
  assert.equal(rulesAllow([{ action: 'allow', os: { name: 'windows', version: '^10\\.' } }], win), true);
  assert.equal(rulesAllow([{ action: 'allow', features: { has_custom_resolution: true } }], win, {}), false);
  assert.equal(rulesAllow([{ action: 'allow', features: { has_custom_resolution: true } }], win, { has_custom_resolution: true }), true);
});

test('mavenPath handles classifiers and extensions', () => {
  assert.equal(mavenPath('org.lwjgl:lwjgl:3.3.3'), 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3.jar');
  assert.equal(mavenPath('org.lwjgl:lwjgl:3.3.3:natives-windows'), 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows.jar');
  assert.equal(mavenPath('net.fabricmc:intermediary:1.21.4@zip'), 'net/fabricmc/intermediary/1.21.4/intermediary-1.21.4.zip');
  assert.throws(() => mavenPath('bad'));
});

test('mergeVersion puts loader libraries first and replaces duplicates', () => {
  const parent: VersionJson = {
    id: '1.21.4', mainClass: 'net.minecraft.client.main.Main',
    arguments: { game: ['--username', '${auth_player_name}'], jvm: ['-cp', '${classpath}'] },
    libraries: [{ name: 'org.ow2.asm:asm:9.3' }, { name: 'com.google.guava:guava:32' }],
    assetIndex: { id: '19', sha1: 'x', size: 1, url: 'u' }, downloads: { client: { url: 'c', sha1: 's', size: 1 } },
  };
  const child: VersionJson = {
    id: 'fabric-loader-0.16-1.21.4', inheritsFrom: '1.21.4', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
    arguments: { game: [], jvm: ['-DFabricMcEmu= net.minecraft.client.main.Main '] },
    libraries: [{ name: 'org.ow2.asm:asm:9.7', url: 'https://maven.fabricmc.net/' }, { name: 'net.fabricmc:fabric-loader:0.16.9', url: 'https://maven.fabricmc.net/' }],
  };
  const m = mergeVersion(child, parent);
  assert.equal(m.mainClass, child.mainClass);
  assert.deepEqual(m.libraries.map((l) => l.name), ['org.ow2.asm:asm:9.7', 'net.fabricmc:fabric-loader:0.16.9', 'com.google.guava:guava:32']);
  assert.equal(m.jar, '1.21.4');
  assert.equal(m.assetIndex?.id, '19');
  assert.equal(m.arguments?.jvm?.length, 3);
});

test('VersionService lists versions, verifies version JSON and falls back to cache offline', async () => {
  const vjson = JSON.stringify({ id: '1.21.4', mainClass: 'M', libraries: [] });
  let up = true;
  const srv = await startServer({
    '/manifest.json': (_req, res) => {
      if (!up) { res.statusCode = 503; res.end(); return; }
      res.end(JSON.stringify({
        latest: { release: '1.21.4', snapshot: '25w01a' },
        versions: [
          { id: '25w01a', type: 'snapshot', url: 'x', sha1: 'x', releaseTime: '2025-01-01' },
          { id: '1.21.4', type: 'release', url: srvUrl() + '/1.21.4.json', sha1: sha1(vjson), releaseTime: '2024-12-03' },
          { id: 'b1.7.3', type: 'old_beta', url: 'x', sha1: 'x', releaseTime: '2011-07-08' },
        ],
      }));
    },
    '/1.21.4.json': vjson,
  });
  const srvUrl = () => srv.url;
  const dir = await tempDir();
  try {
    const vs = new VersionService(() => dir, srv.url + '/manifest.json');
    const list = await vs.list();
    assert.equal(list.latest.release, '1.21.4');
    assert.deepEqual(list.versions.map((v) => v.type), ['snapshot', 'release', 'old_beta']);
    assert.equal(list.fromCache, false);

    const v = await vs.getVersionJson('1.21.4');
    assert.equal(v.mainClass, 'M');
    await vs.getVersionJson('1.21.4'); // second call served from verified local file
    assert.equal(srv.hits.get('/1.21.4.json'), 1);

    up = false;
    const offline = await new VersionService(() => dir, srv.url + '/manifest.json').list();
    assert.equal(offline.fromCache, true);
    assert.equal(offline.versions.length, 3);
    void join;
  } finally { await srv.close(); }
});
