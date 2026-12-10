export const PHONE_CAMERA_PATH = '/__phone-camera';
export const PHONE_CAMERA_HASH = '#phone-camera=';

export function validCode(code: unknown): code is string {
  return typeof code === 'string' && /^[a-f0-9]{32}$/.test(code);
}
