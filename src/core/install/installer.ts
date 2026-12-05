import { copyFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, normalize, sep } from 'node:path';
import type { DownloadManager, FileTask } from '../download/manager';
import { Library, mavenPath, Platform, rulesAllow, VersionJson } from '../versions';
import { ensureDir, isFileValid, NovaError, readJsonFile, sha1 } from '../util';
import { ZipFile } from '../zip';

export const LIBRARIES_BASE = 'https://libraries.minecraft.net/';
export const RESOURCES_BASE = 'https://resources.download.minecraft.net/';

export interface AssetIndex {
  objects: Record<string, { hash: string; size: number }>;
  virtual?: boolean;
  map_to_resources?: boolean;
}

export interface Layout {
  mcDir: string;
  librariesDir: string;
  assetsDir: string;
  versionsDir: string;
}

export function layout(mcDir: string): Layout {
  return { mcDir, librariesDir: join(mcDir, 'libraries'), assetsDir: join(mcDir, 'assets'), versionsDir: join(mcDir, 'versions') };
}

/** Classifier name of the natives jar for this library on this platform, if any. */
export function nativeClassifier(lib: Library, platform: Platform): string | undefined {
  const c = lib.natives?.[platform.name];
  return c?.replace('${arch}', platform.arch === 'x86' ? '32' : '64');
}

/** Library jar for the classpath (undefined for natives-only entries). */
export function libraryArtifact(lib: Library, librariesDir: string): FileTask | undefined {
  const a = lib.downloads?.artifact;
  if (a) {
    const rel = a.path ?? mavenPath(lib.name);
    return { url: a.url || LIBRARIES_BASE + rel, dest: join(librariesDir, ...rel.split('/')), sha1: a.sha1, size: a.size };
  }
  if (lib.downloads?.classifiers && !lib.downloads.artifact) return undefined; // old natives-only entry
  const rel = mavenPath(lib.name);
  const base = (lib.url ?? LIBRARIES_BASE).replace(/\/?$/, '/');
  return { url: base + rel, dest: join(librariesDir, ...rel.split('/')), sha1: lib.sha1, size: lib.size };
}

export function nativeArtifact(lib: Library, platform: Platform, librariesDir: string): FileTask | undefined {
  const cls = nativeClassifier(lib, platform);
  if (!cls) return undefined;
  const a = lib.downloads?.classifiers?.[cls];
  const [coords, ext] = lib.name.split('@');
  const rel = a?.path ?? mavenPath(`${coords}:${cls}${ext ? '@' + ext : ''}`);
  return { url: a?.url ?? (lib.url ?? LIBRARIES_BASE) + rel, dest: join(librariesDir, ...rel.split('/')), sha1: a?.sha1, size: a?.size };
}

/** Everything needed to start the version, minus assets (which need the index first). */
export function collectFiles(v: VersionJson, platform: Platform, l: Layout): { classpath: FileTask[]; natives: { task: FileTask; exclude: string[] }[]; other: FileTask[] } {
  const classpath: FileTask[] = [];
  const natives: { task: FileTask; exclude: string[] }[] = [];
  const other: FileTask[] = [];
  for (const lib of v.libraries) {
    if (!rulesAllow(lib.rules, platform)) continue;
    const art = libraryArtifact(lib, l.librariesDir);
    if (art) classpath.push(art);
    const nat = nativeArtifact(lib, platform, l.librariesDir);
    if (nat) natives.push({ task: nat, exclude: lib.extract?.exclude ?? ['META-INF/'] });
  }
  const jarId = v.jar ?? v.id;
  const client = v.downloads?.client;
  if (!client) throw new NovaError('NO_CLIENT', `${v.id} için istemci dosyası tanımlı değil.`);
  classpath.push({ url: client.url, dest: join(l.versionsDir, jarId, `${jarId}.jar`), sha1: client.sha1, size: client.size });
  if (v.logging?.client) {
    const f = v.logging.client.file;
    other.push({ url: f.url, dest: join(l.assetsDir, 'log_configs', f.id), sha1: f.sha1, size: f.size });
  }
  return { classpath, natives, other };
}

export function assetTasks(index: AssetIndex, assetsDir: string, base = RESOURCES_BASE): FileTask[] {
  const tasks: FileTask[] = [];
  for (const { hash, size } of Object.values(index.objects)) {
    const sub = hash.slice(0, 2);
    tasks.push({ url: `${base}${sub}/${hash}`, dest: join(assetsDir, 'objects', sub, hash), sha1: hash, size });
  }
  return tasks;
}

export interface InstallResult {
  version: VersionJson;
  classpath: string[];
  nativesDir: string;
  assetsRoot: string;      // value for ${assets_root}
  gameAssets: string;      // value for ${game_assets} (legacy)
  assetIndexId: string;
}

export class Installer {
  constructor(private downloads: DownloadManager, private platform: Platform, private resourcesBase = RESOURCES_BASE) {}

  async loadAssetIndex(v: VersionJson, l: Layout): Promise<AssetIndex> {
    const ai = v.assetIndex;
    if (!ai) throw new NovaError('NO_ASSETS', `${v.id} için asset listesi tanımlı değil.`);
    const path = join(l.assetsDir, 'indexes', `${ai.id}.json`);
    if (!(await isFileValid(path, { sha1: ai.sha1 }))) {
      const res = await fetch(ai.url);
      if (!res.ok) throw new NovaError('ASSET_INDEX', `Asset listesi indirilemedi (${res.status}).`);
      const text = await res.text();
      if (sha1(text) !== ai.sha1) throw new NovaError('HASH_MISMATCH', 'Asset listesi doğrulanamadı.');
      await ensureDir(dirname(path));
      await writeFile(path, text);
    }
    return (await readJsonFile<AssetIndex>(path))!;
  }

  /** Download everything, extract natives and lay out legacy assets. Idempotent: verified files are skipped. */
  async install(v: VersionJson, mcDir: string, title = `Minecraft ${v.id}`): Promise<InstallResult> {
    const l = layout(mcDir);
    const index = await this.loadAssetIndex(v, l);
    const files = collectFiles(v, this.platform, l);
    const tasks = [...files.classpath, ...files.natives.map((n) => n.task), ...files.other, ...assetTasks(index, l.assetsDir, this.resourcesBase)];
    await this.downloads.enqueue(title, tasks).done;

    const nativesDir = join(l.versionsDir, v.id, 'natives');
    await rm(nativesDir, { recursive: true, force: true });
    await ensureDir(nativesDir);
    for (const n of files.natives) await extractNatives(n.task.dest, nativesDir, n.exclude);

    const assetIndexId = v.assetIndex!.id;
    let gameAssets = l.assetsDir;
    if (index.virtual || index.map_to_resources) {
      // Pre-1.6 versions read loose files by name instead of by hash.
      gameAssets = index.map_to_resources ? join(mcDir, 'resources') : join(l.assetsDir, 'virtual', assetIndexId);
      for (const [name, { hash }] of Object.entries(index.objects)) {
        const target = safeJoin(gameAssets, name);
        if (await isFileValid(target, { sha1: hash })) continue;
        await ensureDir(dirname(target));
        await copyFile(join(l.assetsDir, 'objects', hash.slice(0, 2), hash), target);
      }
    }
    return {
      version: v,
      classpath: files.classpath.map((t) => t.dest),
      nativesDir,
      assetsRoot: l.assetsDir,
      gameAssets,
      assetIndexId,
    };
  }
}

/** Resolve `name` under `root`, refusing paths that escape it (zip-slip). */
export function safeJoin(root: string, name: string): string {
  const target = normalize(join(root, name));
  const r = normalize(root.endsWith(sep) ? root : root + sep);
  if (!target.startsWith(r)) throw new NovaError('UNSAFE_PATH', `Güvensiz dosya yolu reddedildi: ${name}`);
  return target;
}

export async function extractNatives(jar: string, dest: string, exclude: string[]): Promise<void> {
  const zip = await ZipFile.open(jar);
  try {
    for (const e of zip.entries) {
      if (e.isDirectory || exclude.some((x) => e.name.startsWith(x))) continue;
      const target = safeJoin(dest, e.name);
      await ensureDir(dirname(target));
      await writeFile(target, await zip.read(e));
    }
  } finally {
    await zip.close();
  }
}
