import { Icon } from '../icons';
import type { Page } from '../state';
import { t } from '../i18n';

const INFO: Partial<Record<Page, { title: string; version: string; items: string[] }>> = {
  mods: { title: 'Mod Browser', version: 'v0.5', items: ['Modrinth + CurseForge arama', 'Sürüm ve yükleyici filtreleri', 'Kategoriler, popüler ve yeni modlar', 'Otomatik bağımlılık çözümü', 'Uyumsuzluk tespiti', 'Fabric / Forge / NeoForge / Quilt kurulumu'] },
  modpacks: { title: 'Modpack Manager', version: 'v0.6', items: ['Modpack oluşturma ve kopyalama', '.mrpack içe/dışa aktarma', 'CurseForge ZIP içe aktarma', 'Modpack güncelleme'] },
  shaders: { title: 'Shader Browser', version: 'v0.7', items: ['Modrinth shader arama', 'Iris uyumluluk kontrolü', 'Profil shaderpacks klasörüne kurulum', 'Güncelleme ve kaldırma'] },
  resourcepacks: { title: 'Resource Pack Browser', version: 'v0.7', items: ['PvP / Default / Realistic / Animated kategorileri', 'Sürüm filtresi', 'Önizleme', 'Kurulum, güncelleme, kaldırma'] },
};

/** Honest placeholder for sections that are planned but not built yet. */
export function Roadmap({ page }: { page: Page }) {
  const i = INFO[page]!;
  return (
    <div className="page">
      <div className="page-head"><div><h1>{t(i.title)}</h1><p>{t('Bu bölüm henüz geliştirilmedi — {v} aşamasında eklenecek.', { v: i.version })}</p></div></div>
      <div className="card">
        <div className="row"><Icon.info className="" /><b>{t('Planlanan özellikler')}</b><span className="badge accent">{i.version}</span></div>
        <div className="roadmap">{i.items.map((x) => <div key={x}>{t(x)}</div>)}</div>
      </div>
    </div>
  );
}
