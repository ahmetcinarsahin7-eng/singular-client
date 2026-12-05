import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ContentItem, ContentKind, ContentSearchResult, ContentSource, ContentVersion } from '../shared/types';
import type { DownloadManager } from './download/manager';
import { httpJson, NovaError } from './util';

export interface ContentQuery {
  q: string;
  kind: ContentKind;
  gameVersion?: string;
  loader?: string;
  sort: 'relevance' | 'downloads' | 'newest' | 'updated';
  offset: number;
  limit: number;
}

export interface VersionQuery {
  gameVersion?: string;
  loader?: string;
}

const UA = 'SingularClient/0.4 (launcher)';
const LOADER_CATEGORIES = new Set(['fabric', 'forge', 'neoforge', 'quilt', 'iris', 'optifine', 'canvas', 'vanilla', 'minecraft', 'datapack']);

/** Folder (relative to the game dir) where a kind's files live. */
export function contentFolder(kind: ContentKind): string {
  return kind === 'shader' ? 'shaderpacks' : kind === 'resourcepack' ? 'resourcepacks' : 'mods';
}

export interface ContentClient {
  readonly source: ContentSource;
  search(q: ContentQuery): Promise<ContentSearchResult>;
  listVersions(projectId: string, kind: ContentKind, q: VersionQuery): Promise<ContentVersion[]>;
}

// ---------------- Modrinth ----------------

const MODRINTH_TYPE: Record<ContentKind, string> = { mod: 'mod', shader: 'shader', resourcepack: 'resourcepack', modpack: 'modpack' };
const MODRINTH_INDEX = { relevance: 'relevance', downloads: 'downloads', newest: 'newest', updated: 'updated' } as const;

export class ModrinthClient implements ContentClient {
  readonly source = 'modrinth' as const;
  constructor(private base = 'https://api.modrinth.com/v2') {}

  async search(q: ContentQuery): Promise<ContentSearchResult> {
    const facets: string[][] = [[`project_type:${MODRINTH_TYPE[q.kind]}`]];
    if (q.gameVersion) facets.push([`versions:${q.gameVersion}`]);
    if (q.loader && (q.kind === 'mod' || q.kind === 'modpack')) facets.push([`categories:${q.loader}`]);
    const params = new URLSearchParams({ query: q.q, facets: JSON.stringify(facets), index: MODRINTH_INDEX[q.sort], offset: String(q.offset), limit: String(q.limit) });
    const data = await httpJson<any>(`${this.base}/search?${params}`, { headers: { 'User-Agent': UA } });
    const items: ContentItem[] = (data.hits ?? []).map((h: any) => ({
      id: h.project_id, source: 'modrinth', kind: q.kind, slug: h.slug, title: h.title, author: h.author, summary: h.description ?? '',
      iconUrl: h.icon_url || undefined, downloads: h.downloads ?? 0,
      categories: (h.display_categories ?? h.categories ?? []).filter((c: string) => !LOADER_CATEGORIES.has(c)),
      gameVersions: (h.versions ?? []).filter((v: string) => /^\d+\.\d+(\.\d+)?$/.test(v)).slice(-6).reverse(),
      loaders: (h.categories ?? []).filter((c: string) => LOADER_CATEGORIES.has(c)),
      updated: h.date_modified, url: `https://modrinth.com/${MODRINTH_TYPE[q.kind]}/${h.slug}`,
    }));
    return { items, total: data.total_hits ?? items.length, offset: q.offset, limit: q.limit };
  }

  async listVersions(projectId: string, _kind: ContentKind, q: VersionQuery): Promise<ContentVersion[]> {
    const params = new URLSearchParams();
    if (q.gameVersion) params.set('game_versions', JSON.stringify([q.gameVersion]));
    if (q.loader) params.set('loaders', JSON.stringify([q.loader]));
    const data = await httpJson<any[]>(`${this.base}/project/${encodeURIComponent(projectId)}/version?${params}`, { headers: { 'User-Agent': UA } });
    return (data ?? []).map((v) => {
      const file = (v.files ?? []).find((f: any) => f.primary) ?? v.files?.[0];
      return {
        id: v.id, name: v.name, versionNumber: v.version_number,
        gameVersions: v.game_versions ?? [], loaders: v.loaders ?? [], datePublished: v.date_published, downloads: v.downloads ?? 0,
        file: file ? { url: file.url, filename: file.filename, sha1: file.hashes?.sha1, size: file.size } : { url: '', filename: '' },
        dependencies: (v.dependencies ?? []).map((d: any) => ({ projectId: d.project_id ?? undefined, type: d.dependency_type })),
      } as ContentVersion;
    }).filter((v) => v.file.url);
  }
}

// ---------------- CurseForge ----------------

const CF_CLASS: Record<ContentKind, number> = { mod: 6, modpack: 4471, resourcepack: 12, shader: 6552 };
const CF_LOADER: Record<string, number> = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
const CF_SORT = { relevance: 1, downloads: 6, newest: 11, updated: 3 } as const;
const CF_GAME = 432;

export class CurseForgeClient implements ContentClient {
  readonly source = 'curseforge' as const;
  constructor(private apiKey: () => string | undefined, private base = 'https://api.curseforge.com/v1') {}

  private headers() {
    const key = this.apiKey();
    if (!key) throw new NovaError('NO_CF_KEY', 'CurseForge için Ayarlar > API anahtarları bölümünden bir anahtar girin.');
    return { 'x-api-key': key, Accept: 'application/json', 'User-Agent': UA };
  }

  async search(q: ContentQuery): Promise<ContentSearchResult> {
    const params = new URLSearchParams({ gameId: String(CF_GAME), classId: String(CF_CLASS[q.kind]), searchFilter: q.q, sortField: String(CF_SORT[q.sort]), sortOrder: 'desc', index: String(q.offset), pageSize: String(q.limit) });
    if (q.gameVersion) params.set('gameVersion', q.gameVersion);
    if (q.loader && CF_LOADER[q.loader] && (q.kind === 'mod' || q.kind === 'modpack')) params.set('modLoaderType', String(CF_LOADER[q.loader]));
    const data = await httpJson<any>(`${this.base}/mods/search?${params}`, { headers: this.headers() });
    const items: ContentItem[] = (data.data ?? []).map((m: any) => {
      const files: any[] = m.latestFilesIndexes ?? [];
      return {
        id: String(m.id), source: 'curseforge', kind: q.kind, slug: m.slug, title: m.name, author: m.authors?.[0]?.name ?? '', summary: m.summary ?? '',
        iconUrl: m.logo?.thumbnailUrl || undefined, downloads: Math.round(m.downloadCount ?? 0),
        categories: (m.categories ?? []).map((c: any) => c.name).slice(0, 4),
        gameVersions: [...new Set(files.map((f) => f.gameVersion as string))].filter(Boolean).slice(0, 6),
        loaders: [...new Set(files.map((f) => ({ 1: 'forge', 4: 'fabric', 5: 'quilt', 6: 'neoforge' } as Record<number, string>)[f.modLoader]).filter(Boolean) as string[])],
        updated: m.dateModified, url: m.links?.websiteUrl ?? 'https://www.curseforge.com/minecraft',
      };
    });
    const total = Math.min(data.pagination?.totalCount ?? items.length, 10_000 - q.limit);
    return { items, total, offset: q.offset, limit: q.limit };
  }

  async listVersions(projectId: string, _kind: ContentKind, q: VersionQuery): Promise<ContentVersion[]> {
    const params = new URLSearchParams({ pageSize: '50' });
    if (q.gameVersion) params.set('gameVersion', q.gameVersion);
    if (q.loader && CF_LOADER[q.loader]) params.set('modLoaderType', String(CF_LOADER[q.loader]));
    const data = await httpJson<any>(`${this.base}/mods/${encodeURIComponent(projectId)}/files?${params}`, { headers: this.headers() });
    return (data.data ?? []).map((f: any) => {
      const sha1 = (f.hashes ?? []).find((h: any) => h.algo === 1)?.value;
      return {
        id: String(f.id), name: f.displayName, versionNumber: f.fileName,
        gameVersions: (f.gameVersions ?? []).filter((v: string) => /^\d/.test(v)), loaders: (f.gameVersions ?? []).map((v: string) => v.toLowerCase()).filter((v: string) => CF_LOADER[v] !== undefined),
        datePublished: f.fileDate, downloads: Math.round(f.downloadCount ?? 0),
        // downloadUrl is null when the author disabled third-party downloads.
        file: { url: f.downloadUrl ?? '', filename: f.fileName, sha1, size: f.fileLength },
        dependencies: (f.dependencies ?? []).map((d: any) => ({ projectId: d.modId ? String(d.modId) : undefined, type: d.relationType === 3 ? 'required' : d.relationType === 2 ? 'optional' : d.relationType === 5 ? 'incompatible' : 'embedded' })),
      } as ContentVersion;
    }).filter((v: ContentVersion) => v.file.url);
  }
}

// ---------------- service ----------------

export class ContentService {
  private clients: Record<ContentSource, ContentClient>;
  constructor(private downloads: DownloadManager, modrinth: ModrinthClient, curseforge: CurseForgeClient) {
    this.clients = { modrinth, curseforge };
  }

  client(source: ContentSource): ContentClient { return this.clients[source]; }

  search(source: ContentSource, q: ContentQuery): Promise<ContentSearchResult> {
    return this.clients[source].search(q);
  }

  listVersions(source: ContentSource, projectId: string, kind: ContentKind, q: VersionQuery): Promise<ContentVersion[]> {
    return this.clients[source].listVersions(projectId, kind, q);
  }

  /** Pick the newest version compatible with the profile. */
  async bestVersion(source: ContentSource, projectId: string, kind: ContentKind, q: VersionQuery): Promise<ContentVersion | undefined> {
    const versions = await this.listVersions(source, projectId, kind, q);
    return versions[0];
  }

  /** Download one project (and, for Modrinth mods, its required dependencies) into the profile folder. */
  async install(gameDir: string, item: { id: string; source: ContentSource; kind: ContentKind; title: string; iconUrl?: string }, q: VersionQuery): Promise<{ installed: InstalledLite[]; skipped: string[] }> {
    const installed: InstalledLite[] = [];
    const skipped: string[] = [];
    const seen = new Set<string>();

    const installOne = async (projectId: string, title: string, iconUrl: string | undefined, depth: number): Promise<void> => {
      if (seen.has(projectId)) return;
      seen.add(projectId);
      const version = await this.bestVersion(item.source, projectId, item.kind, q);
      if (!version || !version.file.url) { skipped.push(title); return; }
      const dest = join(gameDir, contentFolder(item.kind), version.file.filename);
      await this.downloads.enqueue(`${title} · ${version.versionNumber}`, [{ url: version.file.url, dest, sha1: version.file.sha1, size: version.file.size }]).done;
      installed.push({ projectId, source: item.source, kind: item.kind, title, filename: version.file.filename, versionId: version.id, versionNumber: version.versionNumber, iconUrl });
      // Modrinth exposes dependency project ids; install required ones one level deep.
      if (item.source === 'modrinth' && item.kind === 'mod' && depth < 3) {
        for (const dep of version.dependencies) {
          if (dep.type === 'required' && dep.projectId) await installOne(dep.projectId, dep.projectId, undefined, depth + 1);
        }
      }
    };

    await installOne(item.id, item.title, item.iconUrl, 0);
    return { installed, skipped };
  }

  /** Delete a file from the profile folder. */
  async removeFile(gameDir: string, kind: ContentKind, filename: string): Promise<void> {
    if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) throw new NovaError('BAD_FILE', 'Geçersiz dosya adı.');
    await rm(join(gameDir, contentFolder(kind), filename), { force: true });
  }

  /** Files actually present in a profile's folder, for reconciling the stored list. */
  async listFiles(gameDir: string, kind: ContentKind): Promise<string[]> {
    try {
      const names = await readdir(join(gameDir, contentFolder(kind)));
      return names.filter((n) => /\.(jar|zip)$/i.test(n));
    } catch { return []; }
  }

  async fileExists(gameDir: string, kind: ContentKind, filename: string): Promise<boolean> {
    try { await stat(join(gameDir, contentFolder(kind), filename)); return true; } catch { return false; }
  }
}

export interface InstalledLite {
  projectId: string; source: ContentSource; kind: ContentKind; title: string; filename: string; versionId: string; versionNumber: string; iconUrl?: string;
}
