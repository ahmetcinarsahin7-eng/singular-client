import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthEndpoints, MicrosoftAuth } from '../src/core/auth/microsoft';
import { NovaService } from '../src/core/service';
import type { NovaEvent } from '../src/shared/types';
import { json, startServer, tempDir } from './helpers';

function endpoints(base: string): AuthEndpoints {
  return {
    deviceCode: base + '/devicecode', token: base + '/token', xblAuth: base + '/xbl', xstsAuth: base + '/xsts',
    mcLogin: base + '/mclogin', mcEntitlements: base + '/ent', mcProfile: base + '/profile',
  };
}

function mockMicrosoft(over: { xsts?: (res: any) => void; mcLogin?: (res: any) => void; profile?: (res: any) => void } = {}) {
  let polls = 0;
  const seen: Record<string, any> = {};
  return {
    seen,
    routes: {
      '/devicecode': (_q: any, res: any, body: string) => {
        seen.devicecode = Object.fromEntries(new URLSearchParams(body));
        json(res, 200, { device_code: 'DC', user_code: 'ABCD-1234', verification_uri: 'https://microsoft.com/link', expires_in: 60, interval: 1, message: 'm' });
      },
      '/token': (_q: any, res: any, body: string) => {
        const f = Object.fromEntries(new URLSearchParams(body));
        if (f.grant_type === 'refresh_token') return json(res, 200, { access_token: 'MS2', refresh_token: 'R2', expires_in: 3600 });
        polls++;
        if (polls === 1) return json(res, 400, { error: 'authorization_pending' });
        seen.token = f;
        json(res, 200, { access_token: 'MS', refresh_token: 'R', expires_in: 3600 });
      },
      '/xbl': (_q: any, res: any, body: string) => {
        seen.xbl = JSON.parse(body);
        json(res, 200, { Token: 'XBL', DisplayClaims: { xui: [{ uhs: 'UHS' }] } });
      },
      '/xsts': (_q: any, res: any, body: string) => {
        seen.xsts = JSON.parse(body);
        if (over.xsts) return over.xsts(res);
        json(res, 200, { Token: 'XSTS', DisplayClaims: { xui: [{ uhs: 'UHS' }] } });
      },
      '/mclogin': (_q: any, res: any, body: string) => {
        seen.mclogin = JSON.parse(body);
        if (over.mcLogin) return over.mcLogin(res);
        json(res, 200, { access_token: 'MCTOKEN', expires_in: 86400 });
      },
      '/ent': (_q: any, res: any) => json(res, 200, { items: [{ name: 'product_minecraft' }, { name: 'game_minecraft' }] }),
      '/profile': (q: any, res: any) => {
        seen.profileAuth = q.headers.authorization;
        if (over.profile) return over.profile(res);
        json(res, 200, { id: '069a79f444e94726a5befca90e38aaf5', name: 'Notch', skins: [{ state: 'ACTIVE', url: 'http://textures.minecraft.net/texture/abc' }] });
      },
    },
  };
}

test('device code → XBL → XSTS → Minecraft chain sends the right payloads', async () => {
  const mock = mockMicrosoft();
  const srv = await startServer(mock.routes);
  try {
    const auth = new MicrosoftAuth('client-123', endpoints(srv.url));
    const dc = await auth.startDeviceCode();
    assert.equal(dc.user_code, 'ABCD-1234');
    assert.equal(mock.seen.devicecode.scope, 'XboxLive.signin offline_access');
    const tokens = await auth.pollDeviceCode({ ...dc, interval: 0.05 as any });
    assert.equal(mock.seen.token.device_code, 'DC');
    const login = await auth.loginMinecraft(tokens);
    assert.equal(mock.seen.xbl.Properties.RpsTicket, 'd=MS');
    assert.equal(mock.seen.xsts.RelyingParty, 'rp://api.minecraftservices.com/');
    assert.deepEqual(mock.seen.xsts.Properties.UserTokens, ['XBL']);
    assert.equal(mock.seen.mclogin.identityToken, 'XBL3.0 x=UHS;XSTS');
    assert.equal(mock.seen.profileAuth, 'Bearer MCTOKEN');
    assert.equal(login.username, 'Notch');
    assert.equal(login.msRefreshToken, 'R');
    assert.ok(login.mcAccessTokenExpiresAt > Date.now());
  } finally { await srv.close(); }
});

test('clear Turkish errors for missing client id, no Xbox profile, unapproved app and no game', async () => {
  assert.throws(() => new MicrosoftAuth(''), /henüz etkin değil/);
  const cases: [any, RegExp][] = [
    [{ xsts: (res: any) => json(res, 401, { XErr: 2148916233 }) }, /Xbox profili yok/],
    [{ mcLogin: (res: any) => json(res, 403, {}) }, /Mojang onayı/],
    [{ profile: (res: any) => json(res, 404, {}) }, /Java Edition bulunmuyor/],
  ];
  for (const [over, re] of cases) {
    const srv = await startServer(mockMicrosoft(over).routes);
    try {
      const auth = new MicrosoftAuth('c', endpoints(srv.url));
      await assert.rejects(auth.loginMinecraft({ access_token: 'MS', refresh_token: 'R', expires_in: 1 }), re);
    } finally { await srv.close(); }
  }
});

test('service login stores tokens encrypted and only exposes public account data', async () => {
  const mock = mockMicrosoft();
  const srv = await startServer(mock.routes);
  const dataDir = await tempDir();
  const cipher = { secure: true, encrypt: (s: string) => Buffer.from(s).reverse().toString('base64'), decrypt: (b: string) => Buffer.from(b, 'base64').reverse().toString() };
  try {
    const svc = new NovaService({ dataDir, cipher, host: { appVersion: 't', openPath: async () => {}, openExternal: async () => {} }, authEndpoints: endpoints(srv.url) });
    await svc.init();
    await svc.updateSettings({ msClientId: 'client-123' });
    const done = new Promise<NovaEvent>((r) => svc.events.on((e) => { if (e.type === 'auth' && e.state !== 'waiting') r(e); }));
    const info = await svc.startMicrosoftLogin();
    assert.equal(info.userCode, 'ABCD-1234');
    const ev: any = await done;
    assert.equal(ev.state, 'success', ev.message);
    const accounts = await svc.listAccounts();
    assert.equal(accounts.length, 1);
    assert.equal(accounts[0].username, 'Notch');
    assert.equal(accounts[0].active, true);
    assert.equal((accounts[0] as any).secrets, undefined);
    const raw = await (await import('node:fs/promises')).readFile(svc.store.file, 'utf8');
    assert.doesNotMatch(raw, /MCTOKEN|"R"/, 'tokens must not be stored in plain text');
    await svc.removeAccount(accounts[0].id);
    assert.equal((await svc.listAccounts()).length, 0);
  } finally { await srv.close(); }
});
