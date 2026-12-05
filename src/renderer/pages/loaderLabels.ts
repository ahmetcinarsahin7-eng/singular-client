import type { LoaderType } from '../../shared/types';
export function loaderLabel(l: LoaderType): string {
  return { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' }[l];
}
