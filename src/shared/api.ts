import type {
  LockStatus,
  AccountPublic, DeviceCodeInfo, DownloadJobInfo, GameSession, JavaInstall, NewsItem,
  Profile, Settings, VersionList,
  ContentItem, ContentKind, ContentSearchResult, ContentSource, ContentVersion, InstalledContent, LoaderType, UpdateInfo,
} from './types';

/**
 * Every method the UI may call. The main process only dispatches names that
 * appear in NOVA_API_METHODS, so this list is also the IPC allow-list.
 */
export interface NovaApi {
  appInfo(): Promise<{ name: string; version: string; platform: string; dataDir: string }>;

  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  setCurseforgeApiKey(key: string | null): Promise<void>;

  listVersions(force?: boolean): Promise<VersionList>;

  listProfiles(): Promise<Profile[]>;
  createProfile(input: { name: string; versionId: string }): Promise<Profile>;
  updateProfile(id: string, patch: Partial<Omit<Profile, 'id' | 'createdAt'>>): Promise<Profile>;
  duplicateProfile(id: string): Promise<Profile>;
  deleteProfile(id: string, deleteFiles: boolean): Promise<void>;
  openProfileFolder(id: string): Promise<void>;

  listAccounts(): Promise<AccountPublic[]>;
  startMicrosoftLogin(): Promise<DeviceCodeInfo>;
  cancelMicrosoftLogin(): Promise<void>;
  setActiveAccount(id: string): Promise<void>;
  removeAccount(id: string): Promise<void>;
  /** PNG skin texture as a data URL (fetched by the main process from textures.minecraft.net). */
  skinDataUrl(accountId: string): Promise<string | null>;

  listDownloads(): Promise<DownloadJobInfo[]>;
  pauseDownload(id: string): Promise<void>;
  resumeDownload(id: string): Promise<void>;
  cancelDownload(id: string): Promise<void>;
  retryDownload(id: string): Promise<void>;
  clearFinishedDownloads(): Promise<void>;

  detectJava(): Promise<JavaInstall[]>;

  installProfile(id: string): Promise<void>;
  launchProfile(id: string): Promise<GameSession>;
  killGame(profileId: string): Promise<void>;
  runningGames(): Promise<GameSession[]>;

  /** Official Java Edition patch notes from Mojang's launcher content feed. */
  getNews(): Promise<NewsItem[]>;
  openExternal(url: string): Promise<void>;

  // launcher lock (optional password)
  getLockState(): Promise<LockStatus>;
  unlock(password: string): Promise<void>;
  /** Set (string) or remove (null) the launcher password. currentPassword is required when one is already set. */
  setLauncherPassword(newPassword: string | null, currentPassword?: string): Promise<void>;
  /** Record that the user declined the password question. */
  skipPasswordPrompt(): Promise<void>;
  /** "Forgot password": removes the password and all accounts, so the user must sign in with Microsoft again. */
  resetLockAndAccounts(): Promise<void>;

  // content: mods, shaders, resource packs (Modrinth + CurseForge)
  searchContent(source: ContentSource, query: { q: string; kind: ContentKind; gameVersion?: string; loader?: string; sort?: 'relevance' | 'downloads' | 'newest' | 'updated'; offset?: number; limit?: number }): Promise<ContentSearchResult>;
  listContentVersions(source: ContentSource, projectId: string, kind: ContentKind, q: { gameVersion?: string; loader?: string }): Promise<ContentVersion[]>;
  /** Install a project (and required deps) into a profile. versionQuery defaults to the profile's version + loader. */
  installContent(profileId: string, item: ContentItem, versionQuery?: { gameVersion?: string; loader?: string }): Promise<{ installed: number; skipped: string[] }>;
  listContent(profileId: string): Promise<InstalledContent[]>;
  removeContent(profileId: string, kind: ContentKind, filename: string): Promise<void>;
  isCurseforgeEnabled(): Promise<boolean>;
  /** Install the first-party Singular HUD mod from its GitHub release into a Fabric/Quilt profile. */
  installSingularHud(profileId: string): Promise<{ installed: number; version: string }>;

  // loaders
  availableLoaderVersions(loader: LoaderType, gameVersion: string): Promise<{ version: string; stable: boolean }[]>;
  /** Install a mod loader for a profile and switch it to that loader. */
  setProfileLoader(profileId: string, loader: LoaderType, loaderVersion?: string): Promise<Profile>;

  // modpacks
  importModpack(filePath: string): Promise<Profile>;
  /** Open a file picker for a .mrpack/.zip modpack and import it. Returns null if cancelled. */
  importModpackViaDialog(): Promise<Profile | null>;
  /** Download a modpack from the browser (Modrinth/CurseForge) and import it. */
  installModpackFromBrowser(item: ContentItem): Promise<Profile>;

  // in-app updates
  checkForUpdate(): Promise<UpdateInfo | null>;
  /** Download the latest installer and launch it (the app then quits to let it install). */
  downloadAndInstallUpdate(): Promise<void>;
}

export type NovaMethod = keyof NovaApi;

export const NOVA_API_METHODS: readonly NovaMethod[] = [
  'appInfo', 'getSettings', 'updateSettings', 'setCurseforgeApiKey', 'listVersions',
  'listProfiles', 'createProfile', 'updateProfile', 'duplicateProfile', 'deleteProfile', 'openProfileFolder',
  'listAccounts', 'startMicrosoftLogin', 'cancelMicrosoftLogin', 'setActiveAccount', 'removeAccount', 'skinDataUrl',
  'listDownloads', 'pauseDownload', 'resumeDownload', 'cancelDownload', 'retryDownload', 'clearFinishedDownloads',
  'detectJava', 'installProfile', 'launchProfile', 'killGame', 'runningGames', 'getNews', 'openExternal',
  'getLockState', 'unlock', 'setLauncherPassword', 'skipPasswordPrompt', 'resetLockAndAccounts',
  'searchContent', 'listContentVersions', 'installContent', 'listContent', 'removeContent', 'isCurseforgeEnabled', 'installSingularHud',
  'availableLoaderVersions', 'setProfileLoader', 'importModpack', 'importModpackViaDialog', 'installModpackFromBrowser',
  'checkForUpdate', 'downloadAndInstallUpdate',
] as const;

export function isNovaMethod(name: unknown): name is NovaMethod {
  return typeof name === 'string' && (NOVA_API_METHODS as readonly string[]).includes(name);
}
