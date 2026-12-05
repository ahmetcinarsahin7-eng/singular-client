import { NovaError } from '../util';

export interface AuthEndpoints {
  deviceCode: string;
  token: string;
  xblAuth: string;
  xstsAuth: string;
  mcLogin: string;
  mcEntitlements: string;
  mcProfile: string;
}

export const MICROSOFT_ENDPOINTS: AuthEndpoints = {
  deviceCode: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode',
  token: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token',
  xblAuth: 'https://user.auth.xboxlive.com/user/authenticate',
  xstsAuth: 'https://xsts.auth.xboxlive.com/xsts/authorize',
  mcLogin: 'https://api.minecraftservices.com/authentication/login_with_xbox',
  mcEntitlements: 'https://api.minecraftservices.com/entitlements/mcstore',
  mcProfile: 'https://api.minecraftservices.com/minecraft/profile',
};

export const MS_SCOPE = 'XboxLive.signin offline_access';

export interface DeviceCode {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
  message: string;
}

export interface MsTokens { access_token: string; refresh_token: string; expires_in: number }

export interface MinecraftLogin {
  msRefreshToken: string;
  mcAccessToken: string;
  mcAccessTokenExpiresAt: number;
  uuid: string;
  username: string;
  skinUrl?: string;
}

const XSTS_ERRORS: Record<string, string> = {
  '2148916227': 'Bu Microsoft hesabı Xbox tarafından engellenmiş.',
  '2148916233': 'Bu Microsoft hesabının bir Xbox profili yok. minecraft.net üzerinden bir kez giriş yapıp profil oluşturun.',
  '2148916235': 'Xbox Live bu ülkede kullanılamıyor.',
  '2148916236': 'Hesap, Güney Kore yetişkin doğrulaması gerektiriyor.',
  '2148916237': 'Hesap, Güney Kore yetişkin doğrulaması gerektiriyor.',
  '2148916238': 'Bu bir çocuk hesabı; bir aile grubuna eklenmesi gerekiyor.',
};

async function postForm(url: string, form: Record<string, string>): Promise<{ status: number; json: any }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(form).toString(),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new NovaError('AUTH_CANCELLED', 'Giriş iptal edildi.')); }, { once: true });
});

/**
 * Microsoft → Xbox Live → XSTS → Minecraft Services login chain using the
 * OAuth 2.0 device code flow (no embedded browser, no password handling).
 */
export class MicrosoftAuth {
  constructor(private clientId: string, private ep: AuthEndpoints = MICROSOFT_ENDPOINTS) {
    if (!clientId) throw new NovaError('NO_CLIENT_ID', 'Microsoft girişi bu sürümde henüz etkin değil.');
  }

  async startDeviceCode(): Promise<DeviceCode> {
    const { status, json } = await postForm(this.ep.deviceCode, { client_id: this.clientId, scope: MS_SCOPE });
    if (status !== 200) throw new NovaError('MS_DEVICE_CODE', `Microsoft giriş kodu alınamadı: ${json.error_description ?? json.error ?? status}`);
    return json as DeviceCode;
  }

  async pollDeviceCode(dc: DeviceCode, signal?: AbortSignal): Promise<MsTokens> {
    let interval = Math.max(1, dc.interval) * 1000;
    const deadline = Date.now() + dc.expires_in * 1000;
    while (Date.now() < deadline) {
      await sleep(interval, signal);
      const { status, json } = await postForm(this.ep.token, {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        client_id: this.clientId,
        device_code: dc.device_code,
      });
      if (status === 200) return json as MsTokens;
      switch (json.error) {
        case 'authorization_pending': continue;
        case 'slow_down': interval += 5000; continue;
        case 'authorization_declined': throw new NovaError('AUTH_DECLINED', 'Giriş isteği reddedildi.');
        case 'expired_token': throw new NovaError('AUTH_EXPIRED', 'Giriş kodunun süresi doldu. Tekrar deneyin.');
        default: throw new NovaError('MS_TOKEN', `Microsoft girişi başarısız: ${json.error_description ?? json.error ?? status}`);
      }
    }
    throw new NovaError('AUTH_EXPIRED', 'Giriş kodunun süresi doldu. Tekrar deneyin.');
  }

  async refresh(refreshToken: string): Promise<MsTokens> {
    const { status, json } = await postForm(this.ep.token, {
      grant_type: 'refresh_token', client_id: this.clientId, refresh_token: refreshToken, scope: MS_SCOPE,
    });
    if (status !== 200) throw new NovaError('MS_REFRESH', 'Oturum süresi doldu. Hesabı yeniden ekleyin.');
    return json as MsTokens;
  }

  async loginMinecraft(ms: MsTokens): Promise<MinecraftLogin> {
    const xbl = await postJson(this.ep.xblAuth, {
      Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${ms.access_token}` },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT',
    });
    if (xbl.status !== 200) throw new NovaError('XBL', `Xbox Live girişi başarısız (${xbl.status}).`);
    const uhs: string = xbl.json.DisplayClaims?.xui?.[0]?.uhs;

    const xsts = await postJson(this.ep.xstsAuth, {
      Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.json.Token] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    });
    if (xsts.status !== 200) {
      const msg = XSTS_ERRORS[String(xsts.json.XErr)] ?? `XSTS doğrulaması başarısız (${xsts.status}).`;
      throw new NovaError('XSTS', msg);
    }

    const mc = await postJson(this.ep.mcLogin, { identityToken: `XBL3.0 x=${uhs};${xsts.json.Token}` });
    if (mc.status === 403) {
      throw new NovaError('MC_FORBIDDEN', 'Minecraft girişi şu anda kullanılamıyor (uygulama henüz Mojang onayı bekliyor).');
    }
    if (mc.status !== 200) throw new NovaError('MC_LOGIN', `Minecraft girişi başarısız (${mc.status}).`);
    const mcToken: string = mc.json.access_token;
    const auth = { Authorization: `Bearer ${mcToken}` };

    const ent = await fetch(this.ep.mcEntitlements, { headers: auth });
    const entJson: any = await ent.json().catch(() => ({}));
    const items: any[] = entJson.items ?? [];
    const prof = await fetch(this.ep.mcProfile, { headers: auth });
    if (prof.status === 404 || (items.length === 0 && prof.status !== 200)) {
      throw new NovaError('NO_GAME', 'Bu hesapta Minecraft: Java Edition bulunmuyor.');
    }
    if (!prof.ok) throw new NovaError('MC_PROFILE', `Minecraft profili alınamadı (${prof.status}).`);
    const p: any = await prof.json();
    const skin = (p.skins as any[] | undefined)?.find((s) => s.state === 'ACTIVE') ?? p.skins?.[0];
    return {
      msRefreshToken: ms.refresh_token,
      mcAccessToken: mcToken,
      mcAccessTokenExpiresAt: Date.now() + (Number(mc.json.expires_in) || 86400) * 1000,
      uuid: p.id,
      username: p.name,
      skinUrl: skin?.url,
    };
  }
}
