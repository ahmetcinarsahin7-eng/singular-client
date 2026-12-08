import { ChildProcess, spawn } from 'node:child_process';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { NovaApi } from '../shared/api';
import type { AccountPublic, ContentItem, ContentKind, ContentSearchResult, ContentSource, ContentVersion, DeviceCodeInfo, GameSession, InstalledContent, JavaInstall, LoaderType, LockStatus, NewsItem, Profile, Settings } from '../shared/types';
import { hashPassword, LOCK_FREE_METHODS, LockState, MIN_PASSWORD, verifyPassword } from './lock';
import { DEFAULT_DISCORD_APP_ID, DEFAULT_INGAME_MOD_REPO, DEFAULT_MS_CLIENT_ID, DEFAULT_UPDATE_REPO, DISCORD_TAGLINE } from './defaults';
import { BUNDLED_MOD } from './bundledMod';
import { DiscordPresence } from './discord';
import { ContentService, CurseForgeClient, ModrinthClient, contentFolder } from './content';
import { LoaderService, loaderName } from './loaders';
import { extractOverrides, parseModpack } from './modpacks';
import { Updater } from './updater';
import { ZipFile } from './zip';
import { MicrosoftAuth, AuthEndpoints, MICROSOFT_ENDPOINTS } from './auth/microsoft';
import { DownloadManager } from './download/manager';
import { Installer, layout } from './install/installer';
import { JavaManager } from './install/java';
import { buildLaunchArgs, redactArgs } from './launch/args';
import { AccountSecrets, SecretCipher, Store, StoredAccount } from './store';
import { EventBus, ensureDir, httpJson, newId, NovaError, writeFileAtomic } from './util';
import { currentPlatform, VersionService } from './versions';

export interface Host {
  appVersion: string;
  openPath(path: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  /** Run the downloaded installer and quit so it can replace the app. Electron-only. */
  installUpdate?(installerPath: string): Promise<void>;
  /** Show an open-file dialog and return the chosen path (Electron-only). */
  pickFile?(filters: { name: string; extensions: string[] }[]): Promise<string | null>;
}

export interface ServiceOptions {
  dataDir: string;
  cipher: SecretCipher;
  host: Host;
  events?: EventBus;
  authEndpoints?: AuthEndpoints;
  manifestUrl?: string;
  resourcesBase?: string;
  /** Override Discord IPC socket paths (tests). */
  discordPaths?: () => string[];
  /** Override content/loader API bases (tests). */
  modrinthBase?: string;
  curseforgeBase?: string;
  fabricBase?: string;
  quiltBase?: string;
  /** Override the update feed repo / API base (tests). */
  updateRepo?: string;
  updateApiBase?: string;
  /** Override the first-party in-game mod repo / GitHub API base (tests). */
  ingameModRepo?: string;
  /** Skip the bundled jar and force the GitHub-release path (tests). */
  disableBundledMod?: boolean;
}

const LAUNCHER_NAME = 'SingularClient';

/** All launcher functionality behind the NovaApi contract. Electron-free so it can be tested with plain Node. */
export class NovaService implements NovaApi {
  readonly events: EventBus;
  readonly store: Store;
  readonly downloads: DownloadManager;
  readonly versions: VersionService;
  readonly java: JavaManager;
  private installer: Installer;
  private games = new Map<string, { proc: ChildProcess; session: GameSession }>();
  private loginAbort?: AbortController;
  private lock = new LockState();
  readonly discord: DiscordPresence;
  readonly content: ContentService;
  readonly loaders: LoaderService;
  readonly updater: Updater;
  private launcherStartedAt = Date.now();

  constructor(private opts: ServiceOptions) {
    this.events = opts.events ?? new EventBus();
    this.store = new Store(opts.dataDir);
    const mcDir = () => this.store.get().settings.minecraftDir;
    this.downloads = new DownloadManager({
      concurrency: () => this.store.get().settings.maxConcurrentDownloads,
      onChange: (jobs) => this.events.emit({ type: 'downloads', jobs }),
      userAgent: `${LAUNCHER_NAME}/${opts.host.appVersion}`,
    });
    this.versions = new VersionService(mcDir, opts.manifestUrl);
    this.java = new JavaManager(mcDir, this.downloads);
    this.installer = new Installer(this.downloads, currentPlatform(), opts.resourcesBase);
    this.discord = new DiscordPresence(() => this.store.get().settings.discordAppId.trim() || DEFAULT_DISCORD_APP_ID, opts.discordPaths);
    this.content = new ContentService(
      this.downloads,
      new ModrinthClient(opts.modrinthBase),
      new CurseForgeClient(() => this.curseforgeKey(), opts.curseforgeBase),
    );
    this.loaders = new LoaderService((id) => this.versions.versionJsonPath(id), { fabricBase: opts.fabricBase, quiltBase: opts.quiltBase });
    this.updater = new Updater(opts.updateRepo ?? DEFAULT_UPDATE_REPO, opts.host.appVersion, opts.updateApiBase);
  }

  /** Decrypt the stored CurseForge key, if any. */
  private curseforgeKey(): string | undefined {
    const enc = this.store.get().curseforgeKey;
    if (!enc) return undefined;
    try { return this.opts.cipher.decrypt(enc); } catch { return undefined; }
  }

  /** Discord status: what is happening right now in the launcher. */
  private updatePresence() {
    const en = this.store.get().settings.language === 'en';
    const playing = [...this.games.values()][0];
    const profile = playing && this.store.get().profiles.find((p) => p.id === playing.session.profileId);
    this.discord.set({
      details: profile
        ? (en ? `Playing Minecraft ${profile.versionId}` : `Minecraft ${profile.versionId} oynuyor`)
        : (en ? 'In the launcher' : "Launcher'da"),
      state: DISCORD_TAGLINE,
      startTimestamp: playing ? Date.parse(playing.session.startedAt) : this.launcherStartedAt,
      largeImageKey: 'logo',
      largeImageText: 'Singular Client',
    });
  }

  dispose() { this.discord.dispose(); }

  async init(): Promise<void> {
    await this.store.load();
    await ensureDir(this.store.get().settings.minecraftDir);
    await ensureDir(this.store.get().settings.instancesDir);
    this.updatePresence();
    this.discord.setEnabled(this.store.get().settings.discordRichPresence);
    // Background update check (non-blocking) when enabled.
    if (this.store.get().settings.autoUpdate && this.opts.host.installUpdate) {
      void this.checkForUpdate().then((info) => {
        this.events.emit({ type: 'update', state: info ? 'available' : 'none', info: info ?? undefined });
      }).catch(() => {});
    }
  }

  // ---------- launcher lock ----------

  /** Called by the RPC dispatchers before every method: refuses calls while the launcher is locked. */
  checkAccess(method: string): void {
    if (!this.store.get().launcherPassword || this.lock.unlocked) return;
    if (!(LOCK_FREE_METHODS as readonly string[]).includes(method)) throw new NovaError('LOCKED', 'Launcher kilitli. Önce şifrenizi girin.');
  }

  async getLockState(): Promise<LockStatus> {
    const d = this.store.get();
    return {
      ...this.lock.status(!!d.launcherPassword),
      passwordPrompted: !!d.passwordPrompted || !!d.launcherPassword,
      hasClientId: !!(d.settings.msClientId.trim() || DEFAULT_MS_CLIENT_ID),
    };
  }

  async unlock(password: string): Promise<void> {
    await this.lock.tryUnlock(String(password ?? ''), this.store.get().launcherPassword);
  }

  async setLauncherPassword(newPassword: string | null, currentPassword?: string): Promise<void> {
    const existing = this.store.get().launcherPassword;
    if (existing && !(await verifyPassword(String(currentPassword ?? ''), existing))) {
      throw new NovaError('BAD_PASSWORD', 'Mevcut şifre yanlış.');
    }
    if (newPassword !== null) {
      if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD) throw new NovaError('SHORT_PASSWORD', `Şifre en az ${MIN_PASSWORD} karakter olmalı.`);
      if (newPassword.length > 128) throw new NovaError('LONG_PASSWORD', 'Şifre en fazla 128 karakter olabilir.');
    }
    const hash = newPassword === null ? undefined : await hashPassword(newPassword);
    await this.store.update((d) => { d.launcherPassword = hash; d.passwordPrompted = true; });
    this.lock.unlocked = true; // the user who just set it is already in
  }

  async skipPasswordPrompt(): Promise<void> {
    await this.store.update((d) => { d.passwordPrompted = true; });
  }

  async resetLockAndAccounts(): Promise<void> {
    await this.store.update((d) => {
      d.launcherPassword = undefined;
      d.passwordPrompted = false;
      d.accounts = [];
      d.activeAccountId = undefined;
    });
    this.lock.unlocked = true;
  }

  // ---------- app & settings ----------

  async appInfo() {
    return { name: 'Singular Client', version: this.opts.host.appVersion, platform: `${process.platform}-${process.arch}`, dataDir: this.opts.dataDir };
  }

  async getSettings(): Promise<Settings> {
    return { ...this.store.get().settings, curseforgeApiKeySet: !!this.store.get().curseforgeKey };
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const clean: Partial<Settings> = { ...patch };
    delete clean.curseforgeApiKeySet;
    if (clean.defaultMemoryMb !== undefined) clean.defaultMemoryMb = clampMemory(clean.defaultMemoryMb);
    if (clean.maxConcurrentDownloads !== undefined) clean.maxConcurrentDownloads = Math.min(32, Math.max(1, Math.round(clean.maxConcurrentDownloads)));
    await this.store.update((d) => { d.settings = { ...d.settings, ...clean }; });
    if (clean.discordRichPresence !== undefined) this.discord.setEnabled(clean.discordRichPresence);
    if (clean.discordAppId !== undefined) this.discord.restart();
    if (clean.language !== undefined) this.updatePresence();
    if (clean.minecraftDir) await ensureDir(clean.minecraftDir);
    if (clean.instancesDir) await ensureDir(clean.instancesDir);
    return this.getSettings();
  }

  async setCurseforgeApiKey(key: string | null): Promise<void> {
    await this.store.update((d) => { d.curseforgeKey = key ? this.opts.cipher.encrypt(key.trim()) : undefined; });
  }

  // ---------- versions ----------

  listVersions(force = false) { return this.versions.list(force); }

  // ---------- profiles ----------

  async listProfiles(): Promise<Profile[]> {
    return [...this.store.get().profiles].sort((a, b) => (b.lastPlayedAt ?? b.createdAt).localeCompare(a.lastPlayedAt ?? a.createdAt));
  }

  private profile(id: string): Profile {
    const p = this.store.get().profiles.find((x) => x.id === id);
    if (!p) throw new NovaError('NO_PROFILE', 'Profil bulunamadı.');
    return p;
  }

  async createProfile(input: { name: string; versionId: string }): Promise<Profile> {
    const name = input.name.trim() || input.versionId;
    if (!input.versionId) throw new NovaError('NO_VERSION', 'Bir Minecraft sürümü seçin.');
    const id = newId(6);
    const slug = name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'profil';
    const profile: Profile = {
      id, name, versionId: input.versionId, loader: { type: 'vanilla' },
      gameDir: join(this.store.get().settings.instancesDir, `${slug}-${id}`),
      createdAt: new Date().toISOString(), totalPlaySeconds: 0,
    };
    await ensureDir(profile.gameDir);
    for (const sub of ['mods', 'resourcepacks', 'shaderpacks']) await ensureDir(join(profile.gameDir, sub));
    await this.store.update((d) => { d.profiles.push(profile); });
    return profile;
  }

  async updateProfile(id: string, patch: Partial<Omit<Profile, 'id' | 'createdAt'>>): Promise<Profile> {
    this.profile(id);
    const clean = { ...patch } as Partial<Profile>;
    delete (clean as any).id; delete (clean as any).createdAt; delete clean.gameDir; delete clean.totalPlaySeconds;
    if (clean.name !== undefined && !clean.name.trim()) throw new NovaError('BAD_NAME', 'Profil adı boş olamaz.');
    if (clean.memoryMb !== undefined && clean.memoryMb !== null) clean.memoryMb = clampMemory(clean.memoryMb);
    // Loader changes go through setProfileLoader (which installs the loader); ignore a raw loader patch unless it carries an installed id.
    if (clean.loader && clean.loader.type !== 'vanilla' && !clean.loader.installedVersionId) delete clean.loader;
    await this.store.update((d) => {
      const i = d.profiles.findIndex((x) => x.id === id);
      d.profiles[i] = { ...d.profiles[i], ...clean };
    });
    return this.profile(id);
  }

  async duplicateProfile(id: string): Promise<Profile> {
    const src = this.profile(id);
    const copy = await this.createProfile({ name: `${src.name} (kopya)`, versionId: src.versionId });
    await cp(src.gameDir, copy.gameDir, { recursive: true, force: true }).catch(() => {});
    return this.updateProfile(copy.id, {
      loader: src.loader, javaPath: src.javaPath, memoryMb: src.memoryMb, jvmArgs: src.jvmArgs, resolution: src.resolution,
    });
  }

  async deleteProfile(id: string, deleteFiles: boolean): Promise<void> {
    const p = this.profile(id);
    if (this.games.has(id)) throw new NovaError('RUNNING', 'Oyun çalışırken profil silinemez.');
    await this.store.update((d) => {
      d.profiles = d.profiles.filter((x) => x.id !== id);
      if (d.lastProfileId === id) d.lastProfileId = undefined;
    });
    if (deleteFiles) await rm(p.gameDir, { recursive: true, force: true });
  }

  async openProfileFolder(id: string): Promise<void> {
    const p = this.profile(id);
    await ensureDir(p.gameDir);
    await this.opts.host.openPath(p.gameDir);
  }

  // ---------- accounts ----------

  async listAccounts(): Promise<AccountPublic[]> {
    const { accounts, activeAccountId } = this.store.get();
    return accounts.map((a) => ({ id: a.id, username: a.username, skinUrl: a.skinUrl, addedAt: a.addedAt, active: a.id === activeAccountId }));
  }

  private auth(): MicrosoftAuth {
    return new MicrosoftAuth(this.store.get().settings.msClientId.trim() || DEFAULT_MS_CLIENT_ID, this.opts.authEndpoints ?? MICROSOFT_ENDPOINTS);
  }

  async startMicrosoftLogin(): Promise<DeviceCodeInfo> {
    this.loginAbort?.abort();
    const auth = this.auth();
    const dc = await auth.startDeviceCode();
    const ctrl = new AbortController();
    this.loginAbort = ctrl;
    this.events.emit({ type: 'auth', state: 'waiting' });
    void (async () => {
      try {
        const tokens = await auth.pollDeviceCode(dc, ctrl.signal);
        const login = await auth.loginMinecraft(tokens);
        const account = await this.saveAccount(login);
        this.events.emit({ type: 'auth', state: 'success', account });
      } catch (e: any) {
        if (!ctrl.signal.aborted) this.events.emit({ type: 'auth', state: 'error', message: e?.message ?? String(e), errorCode: e?.code });
      }
    })();
    return { userCode: dc.user_code, verificationUri: dc.verification_uri, expiresIn: dc.expires_in, message: dc.message };
  }

  async cancelMicrosoftLogin(): Promise<void> {
    this.loginAbort?.abort();
    this.loginAbort = undefined;
  }

  private async saveAccount(login: Awaited<ReturnType<MicrosoftAuth['loginMinecraft']>>): Promise<AccountPublic> {
    const secrets: AccountSecrets = {
      msRefreshToken: login.msRefreshToken,
      mcAccessToken: login.mcAccessToken,
      mcAccessTokenExpiresAt: login.mcAccessTokenExpiresAt,
    };
    const stored: StoredAccount = {
      id: login.uuid, username: login.username, skinUrl: login.skinUrl,
      addedAt: new Date().toISOString(), secrets: this.opts.cipher.encrypt(JSON.stringify(secrets)),
    };
    await this.store.update((d) => {
      const prev = d.accounts.find((a) => a.id === stored.id);
      if (prev) stored.addedAt = prev.addedAt;
      d.accounts = [...d.accounts.filter((a) => a.id !== stored.id), stored];
      d.activeAccountId = stored.id;
    });
    return (await this.listAccounts()).find((a) => a.id === stored.id)!;
  }

  async setActiveAccount(id: string): Promise<void> {
    if (!this.store.get().accounts.some((a) => a.id === id)) throw new NovaError('NO_ACCOUNT', 'Hesap bulunamadı.');
    await this.store.update((d) => { d.activeAccountId = id; });
  }

  async removeAccount(id: string): Promise<void> {
    await this.store.update((d) => {
      d.accounts = d.accounts.filter((a) => a.id !== id);
      if (d.activeAccountId === id) d.activeAccountId = d.accounts[0]?.id;
    });
  }

  private skinCache = new Map<string, string>();

  async skinDataUrl(accountId: string): Promise<string | null> {
    const acc = this.store.get().accounts.find((a) => a.id === accountId);
    if (!acc?.skinUrl) return null;
    const cached = this.skinCache.get(acc.skinUrl);
    if (cached) return cached;
    const url = new URL(acc.skinUrl.replace(/^http:/, 'https:'));
    if (url.hostname !== 'textures.minecraft.net') return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const data = `data:image/png;base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
      this.skinCache.set(acc.skinUrl, data);
      return data;
    } catch {
      return null;
    }
  }

  /** Valid Minecraft token for the active account, refreshing through Microsoft when it is about to expire. */
  private async activeLaunchAccount() {
    const { accounts, activeAccountId } = this.store.get();
    const acc = accounts.find((a) => a.id === activeAccountId);
    if (!acc) throw new NovaError('NO_ACCOUNT', 'Oynamak için önce Hesaplar sayfasından Microsoft hesabı ekleyin.');
    let secrets = JSON.parse(this.opts.cipher.decrypt(acc.secrets)) as AccountSecrets;
    if (secrets.mcAccessTokenExpiresAt - Date.now() < 5 * 60_000) {
      const auth = this.auth();
      const login = await auth.loginMinecraft(await auth.refresh(secrets.msRefreshToken));
      await this.saveAccount(login);
      secrets = { msRefreshToken: login.msRefreshToken, mcAccessToken: login.mcAccessToken, mcAccessTokenExpiresAt: login.mcAccessTokenExpiresAt };
    }
    return { username: acc.username, uuid: acc.id, accessToken: secrets.mcAccessToken, userType: 'msa' as const };
  }

  // ---------- downloads ----------

  async listDownloads() { return this.downloads.list(); }
  async pauseDownload(id: string) { this.downloads.pause(id); }
  async resumeDownload(id: string) { this.downloads.resume(id); }
  async cancelDownload(id: string) { this.downloads.cancel(id); }
  async retryDownload(id: string) { this.downloads.retry(id); }
  async clearFinishedDownloads() { this.downloads.clearFinished(); }

  // ---------- java ----------

  detectJava(): Promise<JavaInstall[]> { return this.java.detect(); }

  private async javaFor(profile: Profile, required: number, component: string): Promise<string> {
    const custom = profile.javaPath || this.store.get().settings.defaultJavaPath;
    if (custom) {
      const info = await this.java.probe(custom, 'custom');
      if (!info) throw new NovaError('BAD_JAVA', `Seçilen Java çalıştırılamadı: ${custom}`);
      if (info.major < required) throw new NovaError('OLD_JAVA', `Bu sürüm Java ${required} gerektiriyor, seçilen Java ${info.major}.`);
      return custom;
    }
    const found = (await this.java.detect()).find((j) => j.major === required);
    if (found) return found.path;
    return this.java.ensureRuntime(component, required);
  }

  // ---------- install & launch ----------

  /** The versions/ id to launch: the loader profile for a modded profile, else the vanilla version. */
  private async launchVersionId(p: Profile): Promise<string> {
    if (p.loader.type === 'vanilla') return p.versionId;
    if (p.loader.installedVersionId) return p.loader.installedVersionId;
    // Loader chosen but not yet installed (e.g. duplicated/imported): install it now.
    const id = await this.loaders.install(p.loader.type, p.versionId, p.loader.version);
    await this.store.update((d) => { const x = d.profiles.find((q) => q.id === p.id); if (x) x.loader.installedVersionId = id; });
    return id;
  }

  async installProfile(id: string): Promise<void> {
    const p = this.profile(id);
    const v = await this.versions.resolve(await this.launchVersionId(p));
    await this.installer.install(v, this.store.get().settings.minecraftDir);
  }

  async launchProfile(id: string): Promise<GameSession> {
    const p = this.profile(id);
    if (this.games.has(id)) throw new NovaError('RUNNING', 'Bu profil zaten çalışıyor.');
    const settings = this.store.get().settings;
    this.events.emit({ type: 'game-state', profileId: id, state: 'preparing', message: 'Hesap doğrulanıyor…' });
    try {
      const account = await this.activeLaunchAccount();
      this.events.emit({ type: 'game-state', profileId: id, state: 'preparing', message: 'Dosyalar kontrol ediliyor…' });
      const v = await this.versions.resolve(await this.launchVersionId(p));
      const install = await this.installer.install(v, settings.minecraftDir);
      const required = v.javaVersion?.majorVersion ?? 8;
      this.events.emit({ type: 'game-state', profileId: id, state: 'preparing', message: `Java ${required} hazırlanıyor…` });
      const javaPath = await this.javaFor(p, required, v.javaVersion?.component ?? 'jre-legacy');

      await ensureDir(p.gameDir);
      if (p.resolution) await setOption(join(p.gameDir, 'options.txt'), 'fullscreen', String(p.resolution.fullscreen));

      const args = buildLaunchArgs({
        install, gameDir: p.gameDir, account,
        memoryMb: p.memoryMb ?? settings.defaultMemoryMb,
        extraJvmArgs: p.jvmArgs || settings.defaultJvmArgs,
        resolution: p.resolution,
        launcherName: LAUNCHER_NAME, launcherVersion: this.opts.host.appVersion,
        clientId: settings.msClientId, platform: currentPlatform(),
        librariesDir: layout(settings.minecraftDir).librariesDir,
      });
      const bin = JavaManager.guiBinary(javaPath);
      this.log(id, `> ${bin} ${redactArgs(args, account.accessToken).join(' ')}`, 'stdout');
      const proc = spawn(bin, args, { cwd: p.gameDir, windowsHide: false, stdio: ['ignore', 'pipe', 'pipe'] });
      const session: GameSession = { profileId: id, pid: proc.pid ?? -1, startedAt: new Date().toISOString() };

      await new Promise<void>((resolve, reject) => {
        proc.once('spawn', () => resolve());
        proc.once('error', (e) => reject(new NovaError('SPAWN', `Java başlatılamadı: ${e.message}`)));
      });
      session.pid = proc.pid ?? -1;
      this.games.set(id, { proc, session });
      const pipe = (stream: NodeJS.ReadableStream | null, kind: 'stdout' | 'stderr') => {
        let buf = '';
        stream?.on('data', (c: Buffer) => {
          buf += c.toString('utf8');
          const lines = buf.split(/\r?\n/);
          buf = lines.pop() ?? '';
          for (const line of lines) this.log(id, redactArgs([line], account.accessToken)[0], kind);
        });
      };
      pipe(proc.stdout, 'stdout');
      pipe(proc.stderr, 'stderr');
      proc.on('exit', (code) => void this.onExit(id, session, code));

      await this.store.update((d) => {
        d.lastProfileId = id;
        const prof = d.profiles.find((x) => x.id === id);
        if (prof) prof.lastPlayedAt = session.startedAt;
      });
      this.events.emit({ type: 'game-state', profileId: id, state: 'running' });
      this.updatePresence();
      return session;
    } catch (e: any) {
      this.events.emit({ type: 'game-state', profileId: id, state: 'exited', code: null, message: e?.message ?? String(e), errorCode: e?.code });
      throw e;
    }
  }

  private async onExit(id: string, session: GameSession, code: number | null) {
    this.games.delete(id);
    this.updatePresence();
    const seconds = Math.round((Date.now() - Date.parse(session.startedAt)) / 1000);
    await this.store.update((d) => {
      const prof = d.profiles.find((x) => x.id === id);
      if (prof) prof.totalPlaySeconds = (prof.totalPlaySeconds ?? 0) + seconds;
    });
    const crashed = code !== 0 && code !== null;
    this.events.emit({
      type: 'game-state', profileId: id, state: 'exited', code,
      message: crashed ? `Minecraft ${code} çıkış koduyla kapandı. Ayrıntılar için günlüğe bakın.` : undefined,
    });
  }

  private log(profileId: string, line: string, stream: 'stdout' | 'stderr') {
    this.events.emit({ type: 'game-log', profileId, line, stream });
  }

  async killGame(profileId: string): Promise<void> {
    this.games.get(profileId)?.proc.kill();
  }

  async runningGames(): Promise<GameSession[]> {
    return [...this.games.values()].map((g) => g.session);
  }

  private news?: { at: number; items: NewsItem[] };

  async getNews(): Promise<NewsItem[]> {
    if (this.news && Date.now() - this.news.at < 30 * 60_000) return this.news.items;
    const base = 'https://launchercontent.mojang.com';
    const feed = await httpJson<{ entries: any[] }>(`${base}/v2/javaPatchNotes.json`, { timeoutMs: 10000 });
    const items: NewsItem[] = (feed.entries ?? []).slice(0, 12).map((e) => ({
      id: String(e.id ?? e.version),
      title: String(e.title ?? e.version),
      version: String(e.version ?? ''),
      type: String(e.type ?? ''),
      date: String(e.date ?? ''),
      imageUrl: e.image?.url ? base + e.image.url : undefined,
      // Public article for each Java Edition version.
      url: e.type === 'snapshot'
        ? `https://www.minecraft.net/article/minecraft-snapshot-${String(e.version ?? '')}`
        : `https://www.minecraft.net/article/minecraft-java-edition-${String(e.version ?? '').replace(/\./g, '-')}`,
    }));
    this.news = { at: Date.now(), items };
    return items;
  }

  async openExternal(url: string): Promise<void> {
    if (!/^https:\/\//i.test(url)) throw new NovaError('BAD_URL', 'Yalnızca https bağlantıları açılabilir.');
    await this.opts.host.openExternal(url);
  }

  // ---------- content: mods, shaders, resource packs ----------

  async isCurseforgeEnabled(): Promise<boolean> { return !!this.curseforgeKey(); }

  searchContent(source: ContentSource, query: { q: string; kind: ContentKind; gameVersion?: string; loader?: string; sort?: 'relevance' | 'downloads' | 'newest' | 'updated'; offset?: number; limit?: number }): Promise<ContentSearchResult> {
    return this.content.search(source, {
      q: (query.q ?? '').slice(0, 100), kind: query.kind,
      gameVersion: query.gameVersion, loader: query.loader,
      sort: query.sort ?? 'relevance', offset: Math.max(0, Math.min(9900, query.offset ?? 0)), limit: Math.max(1, Math.min(50, query.limit ?? 30)),
    });
  }

  listContentVersions(source: ContentSource, projectId: string, kind: ContentKind, q: { gameVersion?: string; loader?: string }): Promise<ContentVersion[]> {
    return this.content.listVersions(source, projectId, kind, q);
  }

  /** Default version query for a profile: its MC version, and its loader for mods. */
  private contentQueryFor(p: Profile, kind: ContentKind, override?: { gameVersion?: string; loader?: string }) {
    return {
      gameVersion: override?.gameVersion ?? p.versionId,
      loader: override?.loader ?? (kind === 'mod' && p.loader.type !== 'vanilla' ? p.loader.type : undefined),
    };
  }

  async installContent(profileId: string, item: ContentItem, versionQuery?: { gameVersion?: string; loader?: string }): Promise<{ installed: number; skipped: string[] }> {
    const p = this.profile(profileId);
    if (item.kind === 'mod' && p.loader.type === 'vanilla') {
      throw new NovaError('NEED_LOADER', 'Mod kurmak için önce profile bir mod yükleyici (Fabric veya Quilt) ekleyin.');
    }
    const q = this.contentQueryFor(p, item.kind, versionQuery);
    const result = await this.content.install(p.gameDir, item, q);
    if (result.installed.length) {
      await this.store.update((d) => {
        const prof = d.profiles.find((x) => x.id === profileId);
        if (!prof) return;
        const list = prof.content ?? [];
        for (const r of result.installed) {
          const idx = list.findIndex((c) => c.projectId === r.projectId && c.source === r.source);
          const entry: InstalledContent = { ...r, installedAt: new Date().toISOString() };
          if (idx >= 0) list[idx] = entry; else list.push(entry);
        }
        prof.content = list;
      });
    }
    return { installed: result.installed.length, skipped: result.skipped };
  }

  /** Installed content, reconciled with what is actually on disk. */
  async listContent(profileId: string): Promise<InstalledContent[]> {
    const p = this.profile(profileId);
    const list = p.content ?? [];
    const present: InstalledContent[] = [];
    let changed = false;
    for (const c of list) {
      if (await this.content.fileExists(p.gameDir, c.kind, c.filename)) present.push(c);
      else changed = true;
    }
    if (changed) await this.store.update((d) => { const x = d.profiles.find((q) => q.id === profileId); if (x) x.content = present; });
    return present;
  }

  async removeContent(profileId: string, kind: ContentKind, filename: string): Promise<void> {
    const p = this.profile(profileId);
    await this.content.removeFile(p.gameDir, kind, filename);
    await this.store.update((d) => {
      const x = d.profiles.find((q) => q.id === profileId);
      if (x?.content) x.content = x.content.filter((c) => c.filename !== filename);
    });
  }

  /**
   * Install our own in-game mod ("Singular HUD") from its GitHub release straight into
   * a Fabric/Quilt profile's mods folder. No manual building or copying — the jar is
   * compiled by a GitHub Action and published as a release asset.
   */
  async installSingularHud(profileId: string): Promise<{ installed: number; version: string }> {
    const p = this.profile(profileId);
    if (p.loader.type === 'vanilla') {
      throw new NovaError('NEED_LOADER', 'Singular HUD için önce profile bir mod yükleyici (Fabric veya Quilt) ekleyin.');
    }
    const modsDir = join(p.gameDir, contentFolder('mod'));
    await ensureDir(modsDir);

    // Preferred path: the mod jar is bundled inside the launcher, so it installs
    // instantly with no network. (Falls back to the GitHub release below if absent.)
    if (BUNDLED_MOD?.base64 && !this.opts.disableBundledMod) {
      const dest = join(modsDir, BUNDLED_MOD.filename);
      await writeFile(dest, Buffer.from(BUNDLED_MOD.base64, 'base64'));
      await this.recordSingularHud(profileId, BUNDLED_MOD.filename, BUNDLED_MOD.version);
      return { installed: 1, version: BUNDLED_MOD.version };
    }

    const repo = this.opts.ingameModRepo ?? DEFAULT_INGAME_MOD_REPO;
    const apiBase = this.opts.updateApiBase ?? 'https://api.github.com';
    const list = await httpJson<any[]>(`${apiBase}/repos/${repo}/releases?per_page=20`, {
      headers: { Accept: 'application/vnd.github+json' }, timeoutMs: 15000,
    });
    let pick: { url: string; name: string; size?: number; version: string } | undefined;
    for (const r of list ?? []) {
      if (r.draft || r.prerelease) continue;
      const asset = (r.assets ?? []).find((a: any) => /\.jar$/i.test(a.name) && !/sources?\.jar$/i.test(a.name));
      if (!asset) continue;
      const version = String(r.tag_name ?? r.name ?? asset.name).match(/(\d+\.\d+\.\d+)/)?.[1] ?? '0.0.0';
      pick = { url: asset.browser_download_url, name: asset.name, size: asset.size, version };
      break; // releases are newest-first
    }
    if (!pick) throw new NovaError('NO_INGAME_RELEASE', 'Singular HUD sürümü bulunamadı. Mod deposunda henüz bir sürüm yayınlanmamış olabilir.');

    const dest = join(modsDir, pick.name);
    await this.downloads.enqueue(`Singular HUD · ${pick.version}`, [{ url: pick.url, dest, size: pick.size }]).done;
    await this.recordSingularHud(profileId, pick.name, pick.version);
    return { installed: 1, version: pick.version };
  }

  private async recordSingularHud(profileId: string, filename: string, version: string): Promise<void> {
    await this.store.update((d) => {
      const prof = d.profiles.find((x) => x.id === profileId);
      if (!prof) return;
      const list = prof.content ?? [];
      const entry: InstalledContent = {
        projectId: 'singular-ingame', source: 'modrinth', kind: 'mod', title: 'Singular HUD',
        filename, versionId: version, versionNumber: version, installedAt: new Date().toISOString(),
      };
      const idx = list.findIndex((c) => c.projectId === 'singular-ingame');
      if (idx >= 0) list[idx] = entry; else list.push(entry);
      prof.content = list;
    });
  }

  // ---------- loaders ----------

  availableLoaderVersions(loader: LoaderType, gameVersion: string): Promise<{ version: string; stable: boolean }[]> {
    return this.loaders.listVersions(loader, gameVersion);
  }

  async setProfileLoader(profileId: string, loader: LoaderType, loaderVersion?: string): Promise<Profile> {
    const p = this.profile(profileId);
    if (loader === 'vanilla') {
      await this.store.update((d) => { const x = d.profiles.find((q) => q.id === profileId); if (x) x.loader = { type: 'vanilla' }; });
      return this.profile(profileId);
    }
    if (!this.loaders.supports(loader)) throw new NovaError('LOADER_UNSUPPORTED', `${loaderName(loader)} kurulumu henüz desteklenmiyor. Fabric veya Quilt kullanın.`);
    const installedVersionId = await this.loaders.install(loader, p.versionId, loaderVersion);
    const usedVersion = loaderVersion ?? installedVersionId.split('-').slice(-2, -1)[0];
    await this.store.update((d) => { const x = d.profiles.find((q) => q.id === profileId); if (x) x.loader = { type: loader, version: usedVersion, installedVersionId }; });
    return this.profile(profileId);
  }

  // ---------- modpacks ----------

  async importModpack(filePath: string): Promise<Profile> {
    const zip = await ZipFile.open(filePath);
    let profile: Profile | undefined;
    try {
      // Parse into a temp dir name first so we know the name/version before creating the profile.
      const parsedTmp = await parseModpack(zip, '/__parse__');
      profile = await this.createProfile({ name: parsedTmp.name, versionId: parsedTmp.mcVersion });
      const parsed = await parseModpack(zip, profile.gameDir);
      if (parsed.loader !== 'vanilla') {
        if (!this.loaders.supports(parsed.loader)) throw new NovaError('LOADER_UNSUPPORTED', `Bu modpack ${loaderName(parsed.loader)} gerektiriyor; henüz desteklenmiyor.`);
        await this.setProfileLoader(profile.id, parsed.loader, parsed.loaderVersion);
      }
      await extractOverrides(zip, profile.gameDir);
      if (parsed.format === 'mrpack' && parsed.files.length) {
        await this.downloads.enqueue(`${parsed.name} içerikleri`, parsed.files).done;
      } else if (parsed.format === 'curseforge' && parsed.curseforgeFiles.length) {
        await this.installCurseforgeModpackFiles(profile, parsed.curseforgeFiles);
      }
      return this.profile(profile.id);
    } catch (e) {
      if (profile) await this.deleteProfile(profile.id, true).catch(() => {});
      throw e;
    } finally {
      await zip.close();
    }
  }

  // ---------- in-app updates ----------

  checkForUpdate() { return this.updater.check(); }

  async downloadAndInstallUpdate(): Promise<void> {
    const info = await this.updater.check();
    if (!info) { this.events.emit({ type: 'update', state: 'none' }); return; }
    if (!this.opts.host.installUpdate) throw new NovaError('NO_INSTALLER', 'Güncelleme bu ortamda yüklenemiyor.');
    this.events.emit({ type: 'update', state: 'downloading', info });
    const dest = join(this.opts.dataDir, 'updates', info.filename);
    try {
      await this.downloads.enqueue(`Güncelleme ${info.version}`, [{ url: info.url, dest, size: info.size }]).done;
    } catch (e: any) {
      this.events.emit({ type: 'update', state: 'error', message: e?.message ?? String(e) });
      throw e;
    }
    this.events.emit({ type: 'update', state: 'ready', info });
    await this.opts.host.installUpdate(dest);
  }

  async importModpackViaDialog(): Promise<Profile | null> {
    if (!this.opts.host.pickFile) throw new NovaError('NO_DIALOG', 'Dosya seçici bu ortamda kullanılamıyor.');
    const path = await this.opts.host.pickFile([{ name: 'Modpack', extensions: ['mrpack', 'zip'] }]);
    if (!path) return null;
    return this.importModpack(path);
  }

  async installModpackFromBrowser(item: ContentItem): Promise<Profile> {
    const version = await this.content.bestVersion(item.source, item.id, 'modpack', {});
    if (!version?.file.url) throw new NovaError('NO_MODPACK_FILE', 'Bu modpack için indirilebilir dosya bulunamadı.');
    const dest = join(this.opts.dataDir, 'modpacks', version.file.filename);
    await this.downloads.enqueue(`${item.title} · ${version.versionNumber}`, [{ url: version.file.url, dest, sha1: version.file.sha1, size: version.file.size }]).done;
    return this.importModpack(dest);
  }

  private async installCurseforgeModpackFiles(profile: Profile, files: { projectId: string; fileId: string }[]): Promise<void> {
    if (!this.curseforgeKey()) throw new NovaError('NO_CF_KEY', 'CurseForge modpack için Ayarlar > API anahtarları bölümünden bir anahtar girin.');
    const base = this.opts.curseforgeBase ?? 'https://api.curseforge.com/v1';
    const headers = { 'x-api-key': this.curseforgeKey()!, Accept: 'application/json' };
    const tasks = [];
    for (const f of files) {
      const data = await httpJson<any>(`${base}/mods/${f.projectId}/files/${f.fileId}`, { headers }).catch(() => undefined);
      const file = data?.data;
      if (file?.downloadUrl) tasks.push({ url: file.downloadUrl, dest: join(profile.gameDir, contentFolder('mod'), file.fileName), sha1: (file.hashes ?? []).find((h: any) => h.algo === 1)?.value, size: file.fileLength });
    }
    if (tasks.length) await this.downloads.enqueue(`${profile.name} modları`, tasks).done;
  }
}

function clampMemory(mb: number): number {
  return Math.min(65536, Math.max(512, Math.round(mb)));
}

/** Set a key in Minecraft's options.txt, creating the file if needed. */
export async function setOption(file: string, key: string, value: string): Promise<void> {
  let text = '';
  try { text = await readFile(file, 'utf8'); } catch { /* new file */ }
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  const i = lines.findIndex((l) => l.startsWith(key + ':'));
  if (i >= 0) lines[i] = `${key}:${value}`; else lines.push(`${key}:${value}`);
  await writeFileAtomic(file, lines.join('\n') + '\n');
}
