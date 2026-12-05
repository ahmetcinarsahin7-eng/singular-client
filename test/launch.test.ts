import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { NovaService } from '../src/core/service';
import type { SecretCipher } from '../src/core/store';
import { buildLaunchArgs, splitArgs } from '../src/core/launch/args';
import { extractNatives, safeJoin } from '../src/core/install/installer';
import { sha1 } from '../src/core/util';
import { ZipFile } from '../src/core/zip';
import type { NovaEvent } from '../src/shared/types';
import { makeZip, startServer, tempDir } from './helpers';

/** Test-only cipher (base64); production uses Electron safeStorage. */
const plainCipher: SecretCipher = {
  secure: false,
  encrypt: (s) => Buffer.from(s).toString('base64'),
  decrypt: (b) => Buffer.from(b, 'base64').toString('utf8'),
};
const host = { appVersion: '0.4.0-test', openPath: async () => {}, openExternal: async () => {} };

test('splitArgs honors quotes', () => {
  assert.deepEqual(splitArgs('-Xss1M  "-Dfoo=a b" -XX:+UseG1GC'), ['-Xss1M', '-Dfoo=a b', '-XX:+UseG1GC']);
});

test('legacy (pre-1.13) argument format', () => {
  const args = buildLaunchArgs({
    install: { version: { id: '1.8.9', mainClass: 'net.minecraft.client.main.Main', libraries: [], minecraftArguments: '--username ${auth_player_name} --version ${version_name} --gameDir ${game_directory} --assetsDir ${assets_root} --assetIndex ${assets_index_name} --uuid ${auth_uuid} --accessToken ${auth_access_token} --userProperties ${user_properties} --userType ${user_type}' },
      classpath: ['/l/a.jar', '/v/1.8.9.jar'], nativesDir: '/n', assetsRoot: '/assets', gameAssets: '/assets', assetIndexId: '1.8' },
    gameDir: '/g', account: { username: 'Steve', uuid: 'u1', accessToken: 'tok', userType: 'msa' },
    memoryMb: 2048, extraJvmArgs: '', resolution: { width: 1280, height: 720, fullscreen: false },
    launcherName: 'SingularClient', launcherVersion: '0.4', clientId: 'c', platform: { name: 'windows', arch: 'x64', version: '10' },
    classpathSeparator: ';', librariesDir: '/l',
  });
  const s = args.join(' ');
  assert.match(s, /^-Xmx2048M -Xms512M/);
  assert.match(s, /-Djava\.library\.path=\/n -cp \/l\/a\.jar;\/v\/1\.8\.9\.jar net\.minecraft\.client\.main\.Main/);
  assert.match(s, /--username Steve .*--accessToken tok .*--userProperties \{\} --userType msa --width 1280 --height 720$/);
  assert.match(s, /HeapDumpPath/);
});

test('zip reader + natives extraction excludes META-INF and blocks zip-slip', async () => {
  const dir = await tempDir();
  const jar = join(dir, 'n.jar');
  makeZip(jar, { 'META-INF/MANIFEST.MF': 'x', 'lwjgl.dll': 'DLL', 'sub/openal.dll': 'AL' });
  const z = await ZipFile.open(jar);
  assert.equal((await z.read(z.find('lwjgl.dll')!)).toString(), 'DLL');
  await z.close();
  await extractNatives(jar, join(dir, 'out'), ['META-INF/']);
  assert.equal(await readFile(join(dir, 'out', 'lwjgl.dll'), 'utf8'), 'DLL');
  assert.equal(await readFile(join(dir, 'out', 'sub', 'openal.dll'), 'utf8'), 'AL');
  await assert.rejects(stat(join(dir, 'out', 'META-INF')));
  assert.throws(() => safeJoin(join(dir, 'out'), '../evil.txt'), /Güvensiz/);
});

test('end to end: install from a Mojang-format server, launch Java, capture logs, track play time', async () => {
  const work = await tempDir();
  // Stub client jar standing in for Minecraft: prints its arguments and checks natives.
  const src = join(work, 'src', 'net', 'minecraft', 'client', 'main');
  await mkdir(src, { recursive: true });
  await writeFile(join(src, 'Main.java'), `package net.minecraft.client.main;
public class Main { public static void main(String[] a) throws Exception {
  String nat = System.getProperty("java.library.path");
  boolean ok = new java.io.File(nat, "lwjgl.so").exists();
  System.out.println("NOVA_STUB natives=" + ok + " args=" + String.join("|", a));
  Thread.sleep(1200);
}}`);
  execFileSync('javac', ['-d', join(work, 'classes'), join(src, 'Main.java')], { stdio: 'ignore' });
  execFileSync('jar', ['cf', join(work, 'client.jar'), '-C', join(work, 'classes'), '.'], { stdio: 'ignore' });
  const client = await readFile(join(work, 'client.jar'));
  makeZip(join(work, 'lib.jar'), { 'a/A.class': 'x' });
  makeZip(join(work, 'nat.jar'), { 'META-INF/MANIFEST.MF': 'x', 'lwjgl.so': 'SO' });
  const lib = await readFile(join(work, 'lib.jar'));
  const nat = await readFile(join(work, 'nat.jar'));
  const assetA = Buffer.from('{"sound":"x"}'), assetB = Buffer.from('lang data');
  const assetIndex = JSON.stringify({ objects: {
    'minecraft/sounds.json': { hash: sha1(assetA), size: assetA.length },
    'minecraft/lang/tr_tr.json': { hash: sha1(assetB), size: assetB.length },
  } });

  let base = '';
  const versionJson = () => JSON.stringify({
    id: '9.9.9', type: 'release', mainClass: 'net.minecraft.client.main.Main',
    arguments: {
      game: ['--username', '${auth_player_name}', '--version', '${version_name}', '--gameDir', '${game_directory}',
        '--assetsDir', '${assets_root}', '--assetIndex', '${assets_index_name}', '--uuid', '${auth_uuid}',
        '--accessToken', '${auth_access_token}', '--userType', '${user_type}',
        { rules: [{ action: 'allow', features: { is_demo_user: true } }], value: '--demo' },
        { rules: [{ action: 'allow', features: { has_custom_resolution: true } }], value: ['--width', '${resolution_width}', '--height', '${resolution_height}'] }],
      jvm: [{ rules: [{ action: 'allow', os: { name: 'osx' } }], value: ['-XstartOnFirstThread'] },
        '-Djava.library.path=${natives_directory}', '-Dminecraft.launcher.brand=${launcher_name}', '-cp', '${classpath}'],
    },
    libraries: [
      { name: 'com.example:lib:1.0', downloads: { artifact: { path: 'com/example/lib/1.0/lib-1.0.jar', url: base + '/lib.jar', sha1: sha1(lib), size: lib.length } } },
      { name: 'org.lwjgl:lwjgl:3.3.3:natives-linux', downloads: { artifact: { path: 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-linux.jar', url: base + '/nat.jar', sha1: sha1(nat), size: nat.length } } },
      { name: 'org.lwjgl:lwjgl-old:2.9', natives: { linux: 'natives-linux', windows: 'natives-windows', osx: 'natives-osx' }, extract: { exclude: ['META-INF/'] },
        downloads: { classifiers: {
          'natives-linux': { path: 'org/lwjgl/old/n-linux.jar', url: base + '/nat.jar', sha1: sha1(nat), size: nat.length },
          'natives-windows': { path: 'org/lwjgl/old/n-windows.jar', url: base + '/nat.jar', sha1: sha1(nat), size: nat.length },
          'natives-osx': { path: 'org/lwjgl/old/n-osx.jar', url: base + '/nat.jar', sha1: sha1(nat), size: nat.length } } } },
      { name: 'com.example:maconly:1.0', rules: [{ action: 'allow', os: { name: 'osx' } }], downloads: { artifact: { path: 'm.jar', url: base + '/missing', sha1: 'x', size: 1 } } },
    ],
    assetIndex: { id: '99', sha1: sha1(assetIndex), size: assetIndex.length, url: base + '/index.json' },
    assets: '99',
    downloads: { client: { url: base + '/client.jar', sha1: sha1(client), size: client.length } },
    javaVersion: { component: 'java-runtime-delta', majorVersion: 21 },
  });
  const srv = await startServer({
    '/manifest.json': (_q, res) => res.end(JSON.stringify({ latest: { release: '9.9.9', snapshot: '9.9.9' },
      versions: [{ id: '9.9.9', type: 'release', url: base + '/9.9.9.json', sha1: sha1(versionJson()), releaseTime: '2026-01-01' }] })),
    '/9.9.9.json': (_q, res) => res.end(versionJson()),
    '/index.json': assetIndex, '/client.jar': client, '/lib.jar': lib, '/nat.jar': nat,
    [`/${sha1(assetA).slice(0, 2)}/${sha1(assetA)}`]: assetA,
    [`/${sha1(assetB).slice(0, 2)}/${sha1(assetB)}`]: assetB,
  });
  base = srv.url;
  const dataDir = join(work, 'data');
  try {
    const events: NovaEvent[] = [];
    const opts = { dataDir, cipher: plainCipher, host, manifestUrl: base + '/manifest.json', resourcesBase: base + '/' };
    const svc = new NovaService(opts);
    await svc.init();
    svc.events.on((e) => events.push(e));

    const javaPath = execFileSync('bash', ['-c', 'readlink -f $(which java)']).toString().trim();
    await svc.updateSettings({ defaultJavaPath: javaPath, defaultMemoryMb: 1024, defaultJvmArgs: '-Xss2M' });
    const profile = await svc.createProfile({ name: 'Test Profili', versionId: '9.9.9' });
    await svc.updateProfile(profile.id, { resolution: { width: 1280, height: 720, fullscreen: false } });
    await svc.store.update((d) => {
      d.accounts.push({ id: 'uuid123', username: 'Steve', addedAt: new Date().toISOString(),
        secrets: plainCipher.encrypt(JSON.stringify({ msRefreshToken: 'r', mcAccessToken: 'SECRET_TOKEN', mcAccessTokenExpiresAt: Date.now() + 3600_000 })) });
      d.activeAccountId = 'uuid123';
    });

    const exited = new Promise<NovaEvent>((resolve) => svc.events.on((e) => { if (e.type === 'game-state' && e.state === 'exited') resolve(e); }));
    const session = await svc.launchProfile(profile.id);
    assert.ok(session.pid > 0);
    await assert.rejects(svc.launchProfile(profile.id), /zaten çalışıyor/);
    const exit = await exited;
    assert.equal((exit as any).code, 0);

    const logs = events.filter((e) => e.type === 'game-log').map((e: any) => e.line).join('\n');
    const stub = logs.split('\n').find((l) => l.startsWith('NOVA_STUB'))!;
    assert.ok(stub, logs);
    assert.match(stub, /natives=true/);
    assert.match(stub, /--username\|Steve\|--version\|9\.9\.9\|--gameDir\|[^|]*test-profili-/);
    assert.match(stub, /--accessToken\|<gizli>/, 'token must be redacted in logs');
    assert.doesNotMatch(logs, /SECRET_TOKEN/);
    assert.match(stub, /--width\|1280\|--height\|720$/);
    assert.doesNotMatch(stub, /--demo/);
    assert.doesNotMatch(logs, /XstartOnFirstThread/);
    assert.match(logs, /-Xmx1024M -Xms512M -Xss2M -Djava\.library\.path=/);

    // Assets, libraries and per-profile folders are where they belong.
    const mc = join(dataDir, 'minecraft');
    await stat(join(mc, 'assets', 'objects', sha1(assetA).slice(0, 2), sha1(assetA)));
    await stat(join(mc, 'libraries', 'com', 'example', 'lib', '1.0', 'lib-1.0.jar'));
    await stat(join(mc, 'versions', '9.9.9', '9.9.9.jar'));
    await stat(join(profile.gameDir, 'mods'));
    assert.match(await readFile(join(profile.gameDir, 'options.txt'), 'utf8'), /fullscreen:false/);
    assert.equal(srv.hits.get('/missing'), undefined, 'mac-only library must not be downloaded on linux');

    // Play time and settings survive a launcher restart.
    await new Promise((r) => setTimeout(r, 100));
    const again = new NovaService(opts);
    await again.init();
    const p2 = (await again.listProfiles())[0];
    assert.ok(p2.totalPlaySeconds >= 1, `play seconds ${p2.totalPlaySeconds}`);
    assert.ok(p2.lastPlayedAt);
    assert.equal((await again.getSettings()).defaultMemoryMb, 1024);
    assert.equal((await again.listAccounts())[0].active, true);
    assert.equal((await again.listVersions()).versions[0].installed, true);

    // Second install is fully verified from disk: no file downloaded twice.
    const before = srv.hits.get('/client.jar');
    await again.installProfile(p2.id);
    assert.equal(srv.hits.get('/client.jar'), before);
  } finally {
    await srv.close();
  }
});

