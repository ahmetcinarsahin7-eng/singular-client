import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { LoaderType } from '../shared/types';
import type { FileTask } from './download/manager';
import { safeJoin } from './install/installer';
import { NovaError } from './util';
import { ZipFile } from './zip';

export interface ParsedModpack {
  format: 'mrpack' | 'curseforge';
  name: string;
  versionLabel?: string;
  mcVersion: string;
  loader: LoaderType;
  loaderVersion?: string;
  /** Files to download straight into the game dir (Modrinth). */
  files: FileTask[];
  /** CurseForge project/file pairs to resolve via the API. */
  curseforgeFiles: { projectId: string; fileId: string }[];
}

const LOADER_KEYS: Record<string, LoaderType> = {
  'fabric-loader': 'fabric', 'quilt-loader': 'quilt', forge: 'forge', neoforge: 'neoforge',
};

/** Read and validate a modpack archive (Modrinth .mrpack or CurseForge zip). */
export async function parseModpack(zip: ZipFile, gameDir: string): Promise<ParsedModpack> {
  const mrindex = zip.find('modrinth.index.json');
  if (mrindex) return parseMrpack(JSON.parse((await zip.read(mrindex)).toString('utf8')), gameDir);
  const cfManifest = zip.find('manifest.json');
  if (cfManifest) return parseCurseforge(JSON.parse((await zip.read(cfManifest)).toString('utf8')));
  throw new NovaError('BAD_MODPACK', 'Tanınmayan modpack biçimi (.mrpack veya CurseForge zip bekleniyor).');
}

function parseMrpack(index: any, gameDir: string): ParsedModpack {
  if (index.formatVersion !== 1 || index.game !== 'minecraft') throw new NovaError('BAD_MODPACK', 'Desteklenmeyen mrpack sürümü.');
  const deps = index.dependencies ?? {};
  const mcVersion = deps.minecraft;
  if (!mcVersion) throw new NovaError('BAD_MODPACK', 'Modpack Minecraft sürümünü belirtmiyor.');
  let loader: LoaderType = 'vanilla';
  let loaderVersion: string | undefined;
  for (const [k, v] of Object.entries(LOADER_KEYS)) if (deps[k]) { loader = v; loaderVersion = String(deps[k]); }
  const files: FileTask[] = [];
  for (const f of index.files ?? []) {
    // Skip files meant only for a server.
    if (f.env && f.env.client === 'unsupported') continue;
    const url = f.downloads?.[0];
    if (!url) continue;
    files.push({ url, dest: safeJoin(gameDir, f.path), sha1: f.hashes?.sha1, size: f.fileSize });
  }
  return { format: 'mrpack', name: index.name ?? 'Modpack', versionLabel: index.versionId, mcVersion, loader, loaderVersion, files, curseforgeFiles: [] };
}

function parseCurseforge(manifest: any): ParsedModpack {
  const mcVersion = manifest.minecraft?.version;
  if (!mcVersion) throw new NovaError('BAD_MODPACK', 'Modpack Minecraft sürümünü belirtmiyor.');
  let loader: LoaderType = 'vanilla';
  let loaderVersion: string | undefined;
  const id: string = manifest.minecraft?.modLoaders?.find((m: any) => m.primary)?.id ?? manifest.minecraft?.modLoaders?.[0]?.id ?? '';
  if (id.startsWith('fabric')) loader = 'fabric';
  else if (id.startsWith('quilt')) loader = 'quilt';
  else if (id.startsWith('neoforge')) loader = 'neoforge';
  else if (id.startsWith('forge')) loader = 'forge';
  if (id.includes('-')) loaderVersion = id.split('-').slice(1).join('-');
  const curseforgeFiles = (manifest.files ?? []).filter((f: any) => f.required !== false).map((f: any) => ({ projectId: String(f.projectID), fileId: String(f.fileID) }));
  return { format: 'curseforge', name: manifest.name ?? 'Modpack', versionLabel: manifest.version, mcVersion, loader, loaderVersion, files: [], curseforgeFiles };
}

/** Copy the archive's overrides/ (and client-overrides/) tree into the game dir. */
export async function extractOverrides(zip: ZipFile, gameDir: string): Promise<number> {
  let count = 0;
  for (const prefix of ['overrides/', 'client-overrides/']) {
    for (const entry of zip.entries) {
      if (entry.isDirectory || !entry.name.startsWith(prefix)) continue;
      const rel = entry.name.slice(prefix.length);
      if (!rel) continue;
      const target = safeJoin(gameDir, rel);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, await zip.read(entry));
      count++;
    }
  }
  return count;
}

export { join };
