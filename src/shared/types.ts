// Types shared between the core (main process) and the renderer.

export type VersionType = 'release' | 'snapshot' | 'old_beta' | 'old_alpha';

export interface VersionSummary {
  id: string;
  type: VersionType;
  url: string;
  sha1: string;
  releaseTime: string;
  installed: boolean;
}

export interface VersionList {
  latest: { release: string; snapshot: string };
  versions: VersionSummary[];
  fetchedAt: string;
  fromCache: boolean;
}

export type LoaderType = 'vanilla' | 'fabric' | 'quilt' | 'forge' | 'neoforge';

export interface Profile {
  id: string;
  name: string;
  versionId: string;
  /** type: the loader; version: the loader's own version (e.g. 0.16.9); installedVersionId: the versions/ folder id to launch for a modded profile. */
  loader: { type: LoaderType; version?: string; installedVersionId?: string };
  /** Absolute game directory (mods, saves, options.txt). */
  gameDir: string;
  javaPath?: string;
  memoryMb?: number;
  jvmArgs?: string;
  resolution?: { width: number; height: number; fullscreen: boolean };
  createdAt: string;
  lastPlayedAt?: string;
  totalPlaySeconds: number;
  icon?: string;
  /** Content (mods, shaders, resource packs) installed into this profile. */
  content?: InstalledContent[];
}

export type ContentSource = 'modrinth' | 'curseforge';
export type ContentKind = 'mod' | 'shader' | 'resourcepack' | 'modpack';

/** A search hit from Modrinth or CurseForge. */
export interface ContentItem {
  id: string;
  source: ContentSource;
  kind: ContentKind;
  slug: string;
  title: string;
  author: string;
  summary: string;
  iconUrl?: string;
  downloads: number;
  categories: string[];
  gameVersions: string[];
  loaders: string[];
  updated: string;
  url: string;
}

export interface ContentSearchResult {
  items: ContentItem[];
  total: number;
  offset: number;
  limit: number;
}

/** One downloadable version of a project. */
export interface ContentVersion {
  id: string;
  name: string;
  versionNumber: string;
  gameVersions: string[];
  loaders: string[];
  datePublished: string;
  downloads: number;
  file: { url: string; filename: string; sha1?: string; size?: number };
  dependencies: { projectId?: string; type: 'required' | 'optional' | 'embedded' | 'incompatible' }[];
}

/** A file placed into a profile's mods/shaderpacks/resourcepacks folder. */
export interface InstalledContent {
  projectId: string;
  source: ContentSource;
  kind: ContentKind;
  title: string;
  filename: string;
  versionId: string;
  versionNumber: string;
  iconUrl?: string;
  installedAt: string;
}

export interface AccountPublic {
  id: string; // Minecraft profile UUID (no dashes)
  username: string;
  skinUrl?: string;
  addedAt: string;
  active: boolean;
}

export interface Settings {
  language: 'tr' | 'en';
  theme: string; // theme id (see renderer/themes.ts)
  minecraftDir: string;
  instancesDir: string;
  defaultMemoryMb: number;
  defaultJvmArgs: string;
  defaultJavaPath?: string;
  maxConcurrentDownloads: number;
  discordRichPresence: boolean;
  /** Discord Application ID used for Rich Presence (empty = built-in default). */
  discordAppId: string;
  closeLauncherOnLaunch: boolean;
  msClientId: string;
  curseforgeApiKeySet: boolean;
  notifications: boolean;
  autoUpdate: boolean;
}

export type DownloadState = 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';

export interface DownloadJobInfo {
  id: string;
  title: string;
  state: DownloadState;
  totalFiles: number;
  completedFiles: number;
  totalBytes: number;
  downloadedBytes: number;
  bytesPerSecond: number;
  etaSeconds: number | null;
  error?: string;
  createdAt: string;
}

export interface JavaInstall {
  path: string;
  version: string;
  major: number;
  source: 'system' | 'mojang-runtime' | 'custom';
}

export interface GameSession {
  profileId: string;
  pid: number;
  startedAt: string;
}

export interface DeviceCodeInfo {
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  message: string;
}

export interface LockStatus {
  /** A launcher password is set. */
  enabled: boolean;
  /** Password set and not yet entered this session. */
  locked: boolean;
  /** Seconds until another unlock attempt is allowed (after repeated failures). */
  retryAfterSeconds: number;
  /** The "add a password?" question was already answered. */
  passwordPrompted: boolean;
  /** A Microsoft client ID is available (setting or built-in default). */
  hasClientId: boolean;
}

export interface NewsItem {
  id: string;
  title: string;
  version: string;
  type: string;
  date: string;
  imageUrl?: string;
  url: string;
}

export interface UpdateInfo {
  version: string;
  notes: string;
  url: string;
  filename: string;
  size?: number;
}

export type NovaEvent =
  | { type: 'downloads'; jobs: DownloadJobInfo[] }
  | { type: 'game-log'; profileId: string; line: string; stream: 'stdout' | 'stderr' }
  | { type: 'game-state'; profileId: string; state: 'preparing' | 'running' | 'exited'; code?: number | null; message?: string; errorCode?: string }
  | { type: 'auth'; state: 'waiting' | 'success' | 'error'; message?: string; errorCode?: string; account?: AccountPublic }
  | { type: 'update'; state: 'available' | 'none' | 'downloading' | 'ready' | 'error'; info?: UpdateInfo; percent?: number; message?: string };
