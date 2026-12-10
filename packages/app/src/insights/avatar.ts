/**
 * The profile picture: any image the browser can open, cropped to the centre
 * square and scaled to 256 px, stored in the settings as a small data URL.
 */

export const AVATAR_SIZE = 256;
const MAX_LENGTH = 300_000;
const DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

/** A stored avatar, or undefined when it is not a small image data URL. */
export function validAvatar(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= MAX_LENGTH && DATA_URL.test(value) ? value : undefined;
}

/** The centre square of a w × h image, as source x, y and side. */
export function centreSquare(w: number, h: number): { sx: number; sy: number; side: number } {
  const side = Math.min(w, h);
  return { sx: Math.round((w - side) / 2), sy: Math.round((h - side) / 2), side };
}

/** Reads an image file and returns the cropped, scaled picture as a data URL. */
export async function avatarFromFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('That file is not an image.');
  const bitmap = await createImageBitmap(file);
  const { sx, sy, side } = centreSquare(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot resize images.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  bitmap.close();
  const url = canvas.toDataURL('image/webp', 0.86);
  // Browsers without WebP encoding fall back to PNG; JPEG keeps that small.
  const small = url.startsWith('data:image/webp') ? url : canvas.toDataURL('image/jpeg', 0.86);
  const ok = validAvatar(small);
  if (!ok) throw new Error('The picture came out too large.');
  return ok;
}
