import { useMemo, useState } from 'react';
import { Icon } from '../icons';
import { useNova } from '../state';
import { t } from '../i18n';

interface Rank {
  id: string; name: string; price: string; tagline: string; perks: string[]; featured?: boolean; grad: string;
}
const RANKS: Rank[] = [
  { id: 'photon', name: 'Photon', price: 'Ücretsiz', tagline: 'Işık hızında başla.', grad: 'linear-gradient(135deg,#fcd34d,#f59e0b)',
    perks: ['Launcher + tüm sürümler', 'Modlar, shader, modpack', '8 tema', 'Oyun içi Singular HUD'] },
  { id: 'quark', name: 'Quark', price: '$4.99', tagline: 'Maddenin en küçük yapı taşı.', grad: 'linear-gradient(135deg,#38bdf8,#2563eb)',
    perks: ['Photon’daki her şey', 'Renkli kullanıcı adı', '1 cosmetic yuvası', '+250 Quark / ay'] },
  { id: 'higgs', name: 'Higgs', price: '$9.99', tagline: 'Sana kütle kazandırır.', grad: 'linear-gradient(135deg,#e879f9,#9333ea)', featured: true,
    perks: ['Quark’taki her şey', '3 cosmetic yuvası', 'Özel “Higgs” pelerini', '+700 Quark / ay', 'Öncelikli destek'] },
  { id: 'darkmatter', name: 'Dark Matter', price: '$19.99', tagline: 'Görünmez ama her yeri sarar.', grad: 'linear-gradient(135deg,#cbd5e1,#475569)',
    perks: ['Higgs’teki her şey', 'Gizli “Dark” temalar', 'Animasyonlu cosmetic’ler', '+1800 Quark / ay', 'Beta’ya erken erişim'] },
  { id: 'singularity', name: 'Singularity', price: '$34.99', tagline: 'Her şeyin tek noktada toplandığı yer.', grad: 'linear-gradient(135deg,#d8b4fe,#7c3aed)',
    perks: ['Tüm cosmetic’ler kilitsiz', 'Özel “Singularity” rozeti + aura', 'Sınırsız cosmetic yuvası', 'En erken erişim', 'İsmin jeneriğe eklenir'] },
];

type Cat = 'all' | 'cape' | 'trail' | 'emote';
interface Cosmetic { name: string; cat: Exclude<Cat, 'all'>; price: string; grad: string; }
const COSMETICS: Cosmetic[] = [
  { name: 'Nebula', cat: 'cape', price: '500 Quark', grad: 'linear-gradient(135deg,#e879f9,#8b5cf6,#4f46e5)' },
  { name: 'Supernova', cat: 'cape', price: '800 Quark', grad: 'linear-gradient(135deg,#fbbf24,#f97316,#e11d48)' },
  { name: 'Event Horizon', cat: 'cape', price: '1200 Quark', grad: 'linear-gradient(135deg,#334155,#0f172a,#000)' },
  { name: 'Aurora', cat: 'cape', price: '650 Quark', grad: 'linear-gradient(135deg,#34d399,#2dd4bf,#06b6d4)' },
  { name: 'Pulsar', cat: 'cape', price: '1000 Quark', grad: 'linear-gradient(135deg,#93c5fd,#67e8f9,#fff)' },
  { name: 'Stardust', cat: 'trail', price: '400 Quark', grad: 'linear-gradient(135deg,#c084fc,#e879f9)' },
  { name: 'Cosmic Dust', cat: 'trail', price: '400 Quark', grad: 'linear-gradient(135deg,#38bdf8,#6366f1)' },
  { name: 'Gamma Ray', cat: 'trail', price: '750 Quark', grad: 'linear-gradient(135deg,#bef264,#22c55e)' },
  { name: 'Solar Wind', cat: 'trail', price: '600 Quark', grad: 'linear-gradient(135deg,#fde047,#f97316)' },
  { name: 'Big Bang', cat: 'emote', price: '900 Quark', grad: 'linear-gradient(135deg,#fb7185,#fbbf24,#fde047)' },
  { name: 'Warp', cat: 'emote', price: '700 Quark', grad: 'linear-gradient(135deg,#22d3ee,#2563eb)' },
  { name: 'Orbit', cat: 'emote', price: '500 Quark', grad: 'linear-gradient(135deg,#818cf8,#9333ea)' },
];
const CATS: { id: Cat; label: string }[] = [
  { id: 'all', label: 'Tümü' }, { id: 'cape', label: 'Pelerinler' }, { id: 'trail', label: 'İzler' }, { id: 'emote', label: 'Emote’lar' },
];
const catLabel: Record<string, string> = { cape: 'Pelerin', trail: 'İz', emote: 'Emote' };

export function Shop() {
  const { go } = useNova();
  const [cat, setCat] = useState<Cat>('all');
  const shown = useMemo(() => cat === 'all' ? COSMETICS : COSMETICS.filter((c) => c.cat === cat), [cat]);

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{t('Mağaza')}</h1><p>{t('Launcher her zaman ücretsiz. Mağaza, kozmik rütbeler ve cosmetic’lerle oyununu sana ait yapar.')}</p></div>
        <div className="chip-soon">{t('Satın alma yakında')}</div>
      </div>

      {/* founder */}
      <div className="shop-founder">
        <div className="shop-founder-badge"><Icon.star /></div>
        <div className="grow">
          <div className="shop-founder-title">Genesis <span className="shop-founder-tag">{t('Kurucu')}</span></div>
          <div className="shop-founder-desc">{t('Her şeyin başladığı nokta. Kurucuya özel — tüm rütbeler ve cosmetic’ler kilitsiz, sana özel rozet ve aura.')}</div>
          <ul className="shop-founder-perks">
            <li><Icon.check /> {t('Tüm rütbeler + cosmetic’ler kilitsiz')}</li>
            <li><Icon.check /> {t('Kurucuya özel “Genesis” rozeti + aura')}</li>
            <li><Icon.check /> {t('İsmin jeneriğin en üstünde')}</li>
            <li><Icon.check /> {t('Her yeni özelliğe ilk erişim')}</li>
          </ul>
        </div>
        <button className="btn sm ok-pill" disabled><Icon.check /> {t('Sende aktif')}</button>
      </div>

      {/* ranks */}
      <div className="shop-ranks">
        {RANKS.map((r) => (
          <div key={r.id} className={`shop-rank ${r.featured ? 'featured' : ''}`}>
            {r.featured && <span className="shop-badge">{t('En popüler')}</span>}
            <div className="shop-rank-icon" style={{ background: r.grad }} />
            <div className="shop-rank-name">{r.name}</div>
            <div className="shop-rank-price">{r.price}{r.price !== 'Ücretsiz' && <small> /tek sefer</small>}</div>
            <div className="shop-rank-tag">{t(r.tagline)}</div>
            <ul className="shop-perks">
              {r.perks.map((p) => <li key={p}><Icon.check /> <span>{t(p)}</span></li>)}
            </ul>
            {r.id === 'photon'
              ? <button className="btn sm ok-pill" disabled><Icon.check /> {t('Mevcut')}</button>
              : <button className="btn sm" disabled>{t('Yakında')}</button>}
          </div>
        ))}
      </div>

      {/* cosmetics */}
      <div className="shop-section-head">
        <div>
          <h2>{t('Cosmetic’ler')}</h2>
          <p>{t('Pelerinler, izler ve emote’lar — hepsi fizikten ilham aldı.')} <b>Quark</b> {t('ile aç.')}</p>
        </div>
        <div className="src-tabs">
          {CATS.map((c) => <button key={c.id} className={`tab ${cat === c.id ? 'active' : ''}`} onClick={() => setCat(c.id)}>{t(c.label)}</button>)}
        </div>
      </div>
      <div className="shop-cos-grid">
        {shown.map((c) => (
          <div className="shop-cos" key={c.name}>
            <div className="shop-cos-art" style={{ background: c.grad }}><span className="shop-cos-cat">{t(catLabel[c.cat])}</span></div>
            <div className="shop-cos-body">
              <div><div className="shop-cos-name">{c.name}</div><div className="shop-cos-price">{c.price}</div></div>
              <button className="btn sm" disabled>{t('Yakında')}</button>
            </div>
          </div>
        ))}
      </div>

      <div className="shop-free">
        <h2>{t('Launcher her zaman ücretsiz')}</h2>
        <p>{t('Oynamak için ödeme yok. Mağaza tamamen isteğe bağlıdır — hesap satmıyoruz, reklam göstermiyoruz.')}</p>
        <button className="btn primary" onClick={() => go('home')}>{t('Oynamaya dön')}</button>
      </div>
    </div>
  );
}
