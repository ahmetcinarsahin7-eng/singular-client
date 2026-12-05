import { join } from 'node:path';
import type { Profile, Settings } from '../shared/types';
import { readJsonFile, writeFileAtomic } from './util';
import type { PasswordHash } from './lock';
import { DEFAULT_DISCORD_APP_ID, DEFAULT_MS_CLIENT_ID } from './defaults';

/** Encrypts secrets at rest. Electron provides safeStorage (DPAPI on Windows). */
export interface SecretCipher {
  readonly secure: boolean;
  encrypt(plain: string): string; // returns base64
  decrypt(b64: string): string;
}

export interface StoredAccount {
  id: string;
  username: string;
  skinUrl?: string;
  addedAt: string;
  /** Encrypted JSON of AccountSecrets. */
  secrets: string;
}

export interface AccountSecrets {
  msRefreshToken: string;
  mcAccessToken: string;
  mcAccessTokenExpiresAt: number; // epoch ms
  xuid?: string;
}

export interface StoreData {
  schema: 1;
  settings: Settings;
  profiles: Profile[];
  accounts: StoredAccount[];
  activeAccountId?: string;
  lastProfileId?: string;
  /** Encrypted CurseForge API key. */
  curseforgeKey?: string;
  /** scrypt hash of the optional launcher password. */
  launcherPassword?: PasswordHash;
  passwordPrompted?: boolean;
}

export function defaultSettings(dataDir: string): Settings {
  return {
    language: 'tr',
    theme: 'nova',
    minecraftDir: join(dataDir, 'minecraft'),
    instancesDir: join(dataDir, 'instances'),
    defaultMemoryMb: 4096,
    defaultJvmArgs: '-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions -XX:G1NewSizePercent=20 -XX:MaxGCPauseMillis=50',
    maxConcurrentDownloads: 8,
    discordRichPresence: true,
    discordAppId: DEFAULT_DISCORD_APP_ID,
    closeLauncherOnLaunch: false,
    msClientId: DEFAULT_MS_CLIENT_ID,
    curseforgeApiKeySet: false,
    notifications: true,
    autoUpdate: true,
  };
}

/**
 * JSON store with atomic, serialized writes. All mutation goes through
 * update() so concurrent RPC calls can't interleave partial writes.
 */
export class Store {
  private data!: StoreData;
  private writing: Promise<void> = Promise.resolve();
  readonly file: string;

  constructor(public readonly dataDir: string) {
    this.file = join(dataDir, 'store.json');
  }

  async load(): Promise<void> {
    const raw = await readJsonFile<Partial<StoreData>>(this.file).catch(() => undefined);
    const defaults = defaultSettings(this.dataDir);
    this.data = {
      schema: 1,
      settings: { ...defaults, ...(raw?.settings ?? {}) },
      profiles: raw?.profiles ?? [],
      accounts: raw?.accounts ?? [],
      activeAccountId: raw?.activeAccountId,
      lastProfileId: raw?.lastProfileId,
      curseforgeKey: raw?.curseforgeKey,
      launcherPassword: raw?.launcherPassword,
      passwordPrompted: raw?.passwordPrompted,
    };
    if (!raw) await this.flush();
  }

  get(): Readonly<StoreData> { return this.data; }

  async update(mutator: (d: StoreData) => void): Promise<void> {
    mutator(this.data);
    await this.flush();
  }

  private flush(): Promise<void> {
    const snapshot = JSON.stringify(this.data, null, 2);
    this.writing = this.writing.then(() => writeFileAtomic(this.file, snapshot));
    return this.writing;
  }
}
