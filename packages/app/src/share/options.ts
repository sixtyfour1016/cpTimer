export interface VideoExportOptions {
  opacity: number;
  startAt: 'pickup' | 'inspection';
  endCard: boolean;
  cube: boolean;
  logo: boolean;
  audio: boolean;
  followCube: boolean;
  followZoom: number;
  sourceCrop: SourceCropOptions;
  format: 'standard' | 'shorts';
  slowReplay: boolean;
  showcaseRank: boolean;
}
export interface SourceCropOptions { enabled: boolean; x: number; y: number; width: number; height: number }
export interface ShortsMetadata { title?: string; subtitle?: string }
export const SHORTS_REPLAY_SPEED=.4;
export function normaliseVideoExport(raw?: unknown): VideoExportOptions {
  const o = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const rawCrop=o.sourceCrop&&typeof o.sourceCrop==='object'?o.sourceCrop as Record<string,unknown>:{};
  const cropX=typeof rawCrop.x==='number'&&Number.isFinite(rawCrop.x)?Math.max(0,Math.min(.9,rawCrop.x)):0;
  const cropY=typeof rawCrop.y==='number'&&Number.isFinite(rawCrop.y)?Math.max(0,Math.min(.9,rawCrop.y)):0;
  const cropWidth=typeof rawCrop.width==='number'&&Number.isFinite(rawCrop.width)?Math.max(.1,Math.min(1-cropX,rawCrop.width)):1;
  const cropHeight=typeof rawCrop.height==='number'&&Number.isFinite(rawCrop.height)?Math.max(.1,Math.min(1-cropY,rawCrop.height)):1;
  return {
    opacity: typeof o.opacity === 'number' && Number.isFinite(o.opacity) ? Math.max(.4, Math.min(.95, o.opacity)) : .6,
    startAt: o.startAt === 'inspection' ? 'inspection' : 'pickup',
    endCard: typeof o.endCard === 'boolean' ? o.endCard : true,
    cube: typeof o.cube === 'boolean' ? o.cube : true,
    logo: typeof o.logo === 'boolean' ? o.logo : true,
    audio: typeof o.audio === 'boolean' ? o.audio : true,
    followCube: typeof o.followCube === 'boolean' ? o.followCube : false,
    format: o.format==='shorts'?'shorts':'standard',
    sourceCrop:{enabled:rawCrop.enabled===true,x:cropX,y:cropY,width:cropWidth,height:cropHeight},
    slowReplay:o.slowReplay!==false,
    showcaseRank:o.showcaseRank!==false,
    followZoom: typeof o.followZoom === 'number' && Number.isFinite(o.followZoom) ? Math.max(1,Math.min(2.8,o.followZoom)) : 1.5,
  };
}
