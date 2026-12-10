import type { GradeTier } from '../components/solve-grade.js';
import { abortable } from './lifecycle.js';

/** Optional local artwork. No third-party requests or art in the production bundle. */
export function rankArtPath(tier: GradeTier): string | undefined {
  return import.meta.env.DEV ? `/local-rank-art/osu-${tier}.png` : undefined;
}

export async function loadRankArt(tier: GradeTier|undefined, signal: AbortSignal, artwork?: Blob) {
  const localUrl=tier&&artwork?URL.createObjectURL(artwork):undefined;
  const path=localUrl??(tier&&rankArtPath(tier));
  if(!path) return undefined;
  const image=new Image();
  image.src=path;
  try {
    await abortable(image.decode(),signal);
    return image.naturalWidth>0&&image.naturalHeight>0?image:undefined;
  } catch(error) {
    if(signal.aborted) throw error;
    return undefined;
  } finally { if(localUrl)URL.revokeObjectURL(localUrl); }
}
