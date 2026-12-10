export const STOCK_MODELS = [
  {
    name: 'cube-bbox-640.onnx',
    url: 'https://raw.githubusercontent.com/joongpa/magic-stew/c8f7f96a48b81e22f2e16a1b5c8764f6a132ce7f/docs/models/cube-bbox-640.eb8735b0c9b90b6e.onnx',
    sha256: 'eb8735b0c9b90b6eb2c8612681ad005bbdcc003b0f8c2a2f35d632e7eef17382',
    bytes: 11007731,
  },
  {
    name: 'cube-pose-256.onnx',
    url: 'https://raw.githubusercontent.com/joongpa/magic-stew/c8f7f96a48b81e22f2e16a1b5c8764f6a132ce7f/docs/models/cube-pose-256.98f290d60302d185.onnx',
    sha256: '98f290d60302d1855a38297072f2220569c73da6647f1b0b6540470a44e3a60b',
    bytes: 85013015,
  },
] as const;

export interface StockModel {
  name: string;
  url: string;
  sha256: string;
  bytes: number;
}
export type ModelDownloadProgress = (fraction: number, attempt: number) => void;
const MAX_ATTEMPTS = 3;

export async function downloadVerifiedModel(
  model: StockModel,
  onProgress: ModelDownloadProgress = () => {},
): Promise<Uint8Array> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    onProgress(0, attempt);
    try {
      const response = await fetch(model.url, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        mode: 'cors',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`);
      if (response.url && response.url !== model.url) throw new Error('The model source redirected to an unexpected URL.');
      const reader = response.body?.getReader();
      if (!reader) throw new Error('The model response did not include a readable body.');

      const data = new Uint8Array(model.bytes);
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (received + value.length > model.bytes) {
          await reader.cancel();
          throw new Error(`The response is larger than the expected ${model.bytes.toLocaleString()} bytes.`);
        }
        data.set(value, received);
        received += value.length;
        onProgress(Math.min(1, received / model.bytes), attempt);
      }
      if (received !== model.bytes) {
        throw new Error(`Incomplete download: received ${received.toLocaleString()} of ${model.bytes.toLocaleString()} bytes.`);
      }
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data.buffer as ArrayBuffer));
      const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (sha256 !== model.sha256) throw new Error('SHA-256 integrity check failed; the downloaded checkpoint does not match the pinned model.');
      onProgress(1, attempt);
      return data;
    } catch (error) {
      lastError = error;
      if (attempt < MAX_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, attempt * 100));
    }
  }

  const detail = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`Couldn't download ${model.name} from its pinned public source after ${MAX_ATTEMPTS} attempts. ${detail} Check your internet connection and retry reconstruction.`);
}

export async function downloadStockModels(
  onProgress: (modelName: string, fraction: number, attempt: number) => void = () => {},
): Promise<[Uint8Array, Uint8Array]> {
  const [box, pose] = await downloadModels(STOCK_MODELS, onProgress);
  return [box!, pose!];
}

export async function downloadModels(
  models: readonly StockModel[],
  onProgress: (modelName: string, fraction: number, attempt: number) => void = () => {},
): Promise<Uint8Array[]> {
  const downloaded: Uint8Array[] = [];
  for (const model of models) {
    downloaded.push(await downloadVerifiedModel(model, (fraction, attempt) => onProgress(model.name, fraction, attempt)));
  }
  return downloaded;
}
