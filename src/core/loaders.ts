import type { LoaderType } from '../shared/types';
import type { VersionJson } from './versions';
import { httpJson, NovaError, writeFileAtomic } from './util';

/**
 * Mod-loader support. Fabric and Quilt publish a ready-made "profile" version
 * JSON (with inheritsFrom + maven library URLs), so installing them is just:
 * fetch that JSON, write it to versions/<id>/<id>.json, and point the profile
 * at <id>. The normal installer then downloads the loader libraries, and
 * VersionService.resolve() merges the chain. Forge/NeoForge need an installer
 * that runs processors and are not supported yet.
 */
export interface LoaderMeta {
  listLoaders(gameVersion: string): Promise<{ version: string; stable: boolean }[]>;
  profileJson(gameVersion: string, loaderVersion: string): Promise<VersionJson & { id: string }>;
}

export class FabricLikeMeta implements LoaderMeta {
  constructor(private base: string) {}

  async listLoaders(gameVersion: string): Promise<{ version: string; stable: boolean }[]> {
    // /versions/loader/<gameVersion> → [{ loader: { version, stable } }]
    const data = await httpJson<any[]>(`${this.base}/versions/loader/${encodeURIComponent(gameVersion)}`, { timeoutMs: 15000 });
    const list = (data ?? []).map((e) => ({ version: e.loader?.version ?? e.version, stable: !!(e.loader?.stable ?? e.stable) }));
    if (list.length === 0) throw new NovaError('NO_LOADER', 'Bu Minecraft sürümü için yükleyici bulunamadı.');
    return list;
  }

  async profileJson(gameVersion: string, loaderVersion: string): Promise<VersionJson & { id: string }> {
    const url = `${this.base}/versions/loader/${encodeURIComponent(gameVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`;
    const json = await httpJson<VersionJson & { id: string }>(url, { timeoutMs: 20000 });
    if (!json.id || !json.mainClass) throw new NovaError('BAD_LOADER_PROFILE', 'Yükleyici profili geçersiz.');
    return json;
  }
}

export const FABRIC_META = 'https://meta.fabricmc.net/v2';
export const QUILT_META = 'https://meta.quiltmc.org/v3';

export class LoaderService {
  private metas: Partial<Record<LoaderType, LoaderMeta>>;
  constructor(
    private versionJsonPath: (id: string) => string,
    opts: { fabricBase?: string; quiltBase?: string } = {},
  ) {
    this.metas = {
      fabric: new FabricLikeMeta(opts.fabricBase ?? FABRIC_META),
      quilt: new FabricLikeMeta(opts.quiltBase ?? QUILT_META),
    };
  }

  supports(loader: LoaderType): boolean {
    return loader === 'vanilla' || !!this.metas[loader];
  }

  async listVersions(loader: LoaderType, gameVersion: string): Promise<{ version: string; stable: boolean }[]> {
    const meta = this.metas[loader];
    if (!meta) throw new NovaError('LOADER_UNSUPPORTED', `${loaderName(loader)} kurulumu henüz desteklenmiyor. Fabric veya Quilt kullanın.`);
    return meta.listLoaders(gameVersion);
  }

  /** Fetch and store the loader profile; returns the version id to launch. */
  async install(loader: LoaderType, gameVersion: string, loaderVersion?: string): Promise<string> {
    const meta = this.metas[loader];
    if (!meta) throw new NovaError('LOADER_UNSUPPORTED', `${loaderName(loader)} kurulumu henüz desteklenmiyor. Fabric veya Quilt kullanın.`);
    const version = loaderVersion ?? (await meta.listLoaders(gameVersion)).find((l) => l.stable)?.version ?? (await meta.listLoaders(gameVersion))[0]?.version;
    if (!version) throw new NovaError('NO_LOADER', 'Uygun yükleyici sürümü bulunamadı.');
    const profile = await meta.profileJson(gameVersion, version);
    await writeFileAtomic(this.versionJsonPath(profile.id), JSON.stringify(profile, null, 2));
    return profile.id;
  }
}

export function loaderName(loader: LoaderType): string {
  return { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' }[loader];
}
