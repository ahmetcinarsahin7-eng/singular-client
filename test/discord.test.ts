import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server, Socket } from 'node:net';
import { join } from 'node:path';
import { DiscordPresence, encodeFrame } from '../src/core/discord';
import { NovaService } from '../src/core/service';
import { tempDir } from './helpers';

/** Fake Discord client: speaks the IPC framing and records what it receives. */
function fakeDiscord(path: string) {
  const frames: { op: number; data: any }[] = [];
  const sockets: Socket[] = [];
  const server: Server = createServer((s) => {
    sockets.push(s);
    let buf = Buffer.alloc(0);
    s.on('data', (c: Buffer) => {
      buf = Buffer.concat([buf, c]);
      while (buf.length >= 8) {
        const op = buf.readUInt32LE(0), len = buf.readUInt32LE(4);
        if (buf.length < 8 + len) return;
        const data = JSON.parse(buf.subarray(8, 8 + len).toString());
        buf = buf.subarray(8 + len);
        frames.push({ op, data });
        if (op === 0) s.write(encodeFrame(1, { cmd: 'DISPATCH', evt: 'READY', data: { v: 1 } }));
      }
    });
  });
  return {
    frames,
    activities: () => frames.filter((f) => f.op === 1 && f.data.cmd === 'SET_ACTIVITY').map((f) => f.data.args.activity),
    listen: () => new Promise<void>((r) => server.listen(path, r)),
    close: () => new Promise<void>((r) => { sockets.forEach((s) => s.destroy()); server.close(() => r()); }),
  };
}

const until = async (cond: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!cond()) { if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 20)); }
};

test('launcher shows "Singular Client, Uzaya Çıkıyor!" on Discord and follows settings', async () => {
  const dir = await tempDir();
  const sock = join(dir, 'discord-ipc-0');
  const discord = fakeDiscord(sock);
  await discord.listen();
  const svc = new NovaService({
    dataDir: join(dir, 'data'), discordPaths: () => [join(dir, 'missing-ipc'), sock],
    cipher: { secure: false, encrypt: (s) => s, decrypt: (s) => s },
    host: { appVersion: 't', openPath: async () => {}, openExternal: async () => {} },
  });
  try {
    await svc.store.load();
    await svc.store.update((d) => { d.settings.discordAppId = '123456789012345678'; });
    await svc.init();
    await until(() => discord.activities().length > 0);
    assert.deepEqual(discord.frames[0], { op: 0, data: { v: 1, client_id: '123456789012345678' } });
    const a = discord.activities()[0];
    assert.equal(a.details, "Launcher'da");
    assert.equal(a.state, 'Singular Client, Uzaya Çıkıyor!');
    assert.equal(a.assets.large_image, 'logo');
    assert.ok(a.timestamps.start > 1_700_000_000);

    await svc.updateSettings({ language: 'en' });
    await until(() => discord.activities().some((x) => x?.details === 'In the launcher'));

    // Turning it off clears the status.
    const before = discord.activities().length;
    await svc.updateSettings({ discordRichPresence: false });
    await until(() => discord.activities().length > before);
    assert.equal(discord.activities().at(-1), null);
  } finally {
    svc.dispose();
    await discord.close();
  }
});

test('connects later when Discord starts after the launcher', async () => {
  const dir = await tempDir();
  const sock = join(dir, 'discord-ipc-0');
  const presence = new DiscordPresence(() => '42', () => [sock], 100);
  presence.set({ details: 'x', state: 'Singular Client, Uzaya Çıkıyor!' });
  presence.setEnabled(true);
  await new Promise((r) => setTimeout(r, 150)); // Discord not running yet
  const discord = fakeDiscord(sock);
  await discord.listen();
  try {
    await until(() => discord.activities().length > 0, 2000);
    assert.equal(discord.activities()[0].state, 'Singular Client, Uzaya Çıkıyor!');
    assert.equal(presence.connected, true);
  } finally {
    presence.dispose();
    await discord.close();
  }
});

test('no application ID: stays quiet instead of erroring', async () => {
  const presence = new DiscordPresence(() => '', () => ['/nonexistent'], 50);
  presence.setEnabled(true);
  presence.set({ details: 'x' });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(presence.connected, false);
  presence.dispose();
});
