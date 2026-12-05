import { release } from 'node:os';
import { join } from 'node:path';
import { readdir } from 'node:fs/promises';
import type { VersionList, VersionSummary, VersionType } from '../shared/types';
import { httpJson, isFileValid, NovaError, readJsonFile, writeFileAtomic, sha1 } from './util';

// ---------- Mojang JSON shapes ----------

export interface Rule {
  action: 'allow' | 'disallow';
  os?: { name?: string; arch?: string; version?: string };
  features?: Record<string, boolean>;
}

export type ArgValue = string | { rules?: Rule[]; value: string | string[] };

export interface Artifact { path?: string; sha1?: string; size?: number; url: string }

export interface Library {
  name: string;
  url?: string; // maven base (Fabric/Forge style)
  sha1?: string;
  size?: number;
  downloads?: { artifact?: Artifact; classifiers?: Record<string, Artifact> };
  natives?: Record<string, string>;
  extract?: { exclude?: string[] };
  rules?: Rule[];
}

export interface VersionJson {
  id: string;
  type?: string;
  inheritsFrom?: string;
  mainClass: string;
  minecraftArguments?: string;
  arguments?: { game?: ArgValue[]; jvm?: ArgValue[] };
  libraries: Library[];
  assetIndex?: { id: string; sha1: string; size: number; totalSize?: number; url: string };
  assets?: string;
  downloads?: { client?: Artifact };
  javaVersion?: { component: string; majorVersion: number };
  logging?: { client?: { argument: string; file: { id: string; sha1: string; size: number; url: string } } };
  jar?: string;
  releaseTime?: string;
}

interface Manifest {
  latest: { release: string; snapshot: string };
  versions: { id: string; type: VersionType; url: string; sha1: string; releaseTime: string }[];
}

// ---------- Platform & rules ----------

export interface Platform {
  name: 'windows' | 'osx' | 'linux';
  arch: 'x64' | 'x86' | 'arm64';
  version: string;
}

export function currentPlatform(): Platform {
  const name = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
  const arch = process.arch === 'arm64' ? 'arm64' : process.arch === 'ia32' ? 'x86' : 'x64';
  return { name, arch, version: release() };
}

export function rulesAllow(rules: Rule[] | undefined, platform: Platform, features: Record<string, boolean> = {}): boolean {
  if (!rules || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    let matches = true;
    if (rule.os) {
      if (rule.os.name && rule.os.name !== platform.name) matches = false;
      if (rule.os.arch && rule.os.arch !== platform.arch) matches = false;
      if (rule.os.version) {
        try { if (!new RegExp(rule.os.version).test(platform.version)) matches = false; } catch { matches = false; }
      }
    }
    if (rule.features) {
      for (const [k, v] of Object.entries(rule.features)) if ((features[k] ?? false) !== v) matches = false;
    }
    if (matches) allowed = rule.action === 'allow';
  }
  return allowed;
}

/** "group:artifact:version[:classifier][@ext]" → relative maven path. */
export function mavenPath(name: string): string {
  const [coords, ext = 'jar'] = name.split('@');
  const parts = coords.split(':');
  if (parts.length < 3) throw new NovaError('BAD_LIB', `Geçersiz kütüphane adı: ${name}`);
  const [group, artifact, version, classifier] = parts;
  const file = `${artifact}-${version}${classifier ? '-' + classifier : ''}.${ext}`;
  return [...group.split('.'), artifact, version, file].join('/');
}

/** Merge a loader profile (inheritsFrom) on top of its parent, the way the official launcher does. */
export function mergeVersion(child: VersionJson, parent: VersionJson): VersionJson {
  const childLibNames = new Set(child.libraries.map((l) => l.name.split(':').slice(0, 2).join(':') + ':' + (l.name.split(':')[3] ?? '')));
  const parentLibs = parent.libraries.filter((l) => !childLibNames.has(l.name.split(':').slice(0, 2).join(':') + ':' + (l.name.split(':')[3] ?? '')));
  return {
    ...parent,
    ...child,
    inheritsFrom: undefined,
    libraries: [...child.libraries, ...parentLibs],
    arguments: (parent.arguments || child.arguments) ? {
      game: [...(parent.arguments?.game ?? []), ...(child.arguments?.game ?? [])],
      jvm: [...(parent.arguments?.jvm ?? []), ...(child.arguments?.jvm ?? [])],
    } : undefined,
    minecraftArguments: child.minecraftArguments ?? parent.minecraftArguments,
    assetIndex: child.assetIndex ?? parent.assetIndex,
    assets: child.assets ?? parent.assets,
    downloads: child.downloads ?? parent.downloads,
    javaVersion: child.javaVersion ?? parent.javaVersion,
    logging: child.logging ?? parent.logging,
    jar: child.jar ?? parent.jar ?? parent.id,
  };
}

// ---------- Version service ----------

export const MOJANG_MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';

export class VersionService {
  private manifest?: { data: Manifest; fetchedAt: string; fromCache: boolean };

  constructor(private mcDir: () => string, private manifestUrl = MOJANG_MANIFEST_URL) {}

  private cachePath() { return join(this.mcDir(), 'versions', 'version_manifest_v2.json'); }

  async getManifest(force = false): Promise<{ data: Manifest; fetchedAt: string; fromCache: boolean }> {
    if (this.manifest && !force) return this.manifest;
    try {
      const data = await httpJson<Manifest>(this.manifestUrl, { timeoutMs: 15000 });
      if (!Array.isArray(data.versions)) throw new NovaError('BAD_MANIFEST', 'Mojang sürüm listesi beklenmeyen biçimde.');
      await writeFileAtomic(this.cachePath(), JSON.stringify({ fetchedAt: new Date().toISOString(), data }));
      this.manifest = { data, fetchedAt: new Date().toISOString(), fromCache: false };
    } catch (e) {
      // Offline: fall back to the last manifest we downloaded from Mojang.
      const cached = await readJsonFile<{ fetchedAt: string; data: Manifest }>(this.cachePath());
      if (!cached) throw e;
      this.manifest = { data: cached.data, fetchedAt: cached.fetchedAt, fromCache: true };
    }
    return this.manifest;
  }

  async list(force = false): Promise<VersionList> {
    const m = await this.getManifest(force);
    const installed = await this.installedIds();
    const versions: VersionSummary[] = m.data.versions.map((v) => ({
      id: v.id, type: v.type, url: v.url, sha1: v.sha1, releaseTime: v.releaseTime, installed: installed.has(v.id),
    }));
    return { latest: m.data.latest, versions, fetchedAt: m.fetchedAt, fromCache: m.fromCache };
  }

  async installedIds(): Promise<Set<string>> {
    const dir = join(this.mcDir(), 'versions');
    const ids = new Set<string>();
    try {
      for (const d of await readdir(dir, { withFileTypes: true })) {
        if (d.isDirectory()) {
          const jar = join(dir, d.name, `${d.name}.jar`);
          if (await isFileValid(jar, {})) ids.add(d.name);
        }
      }
    } catch { /* no versions yet */ }
    return ids;
  }

  versionJsonPath(id: string) { return join(this.mcDir(), 'versions', id, `${id}.json`); }

  /** Fetch (and verify) a version JSON, using the local copy when its hash matches. */
  async getVersionJson(id: string): Promise<VersionJson> {
    const path = this.versionJsonPath(id);
    let entry: Manifest['versions'][number] | undefined;
    try {
      entry = (await this.getManifest()).data.versions.find((v) => v.id === id);
    } catch { /* offline: use local file below */ }

    if (entry) {
      if (await isFileValid(path, { sha1: entry.sha1 })) return (await readJsonFile<VersionJson>(path))!;
      const res = await fetch(entry.url);
      if (!res.ok) throw new NovaError('VERSION_JSON', `${id} sürüm bilgisi indirilemedi (${res.status}).`);
      const text = await res.text();
      if (sha1(text) !== entry.sha1) throw new NovaError('HASH_MISMATCH', `${id} sürüm bilgisi doğrulanamadı.`);
      await writeFileAtomic(path, text);
      return JSON.parse(text) as VersionJson;
    }
    // Not in Mojang manifest: custom/loader version stored locally.
    const local = await readJsonFile<VersionJson>(path);
    if (!local) throw new NovaError('UNKNOWN_VERSION', `${id} sürümü bulunamadı.`);
    return local;
  }

  /** Resolve the full inheritance chain into a single launchable version. */
  async resolve(id: string, depth = 0): Promise<VersionJson> {
    if (depth > 5) throw new NovaError('INHERIT_LOOP', 'Sürüm kalıtım zinciri çok derin.');
    const v = await this.getVersionJson(id);
    if (!v.inheritsFrom) return { ...v, jar: v.jar ?? v.id };
    return mergeVersion(v, await this.resolve(v.inheritsFrom, depth + 1));
  }
}
