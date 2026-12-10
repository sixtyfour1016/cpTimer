import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { STOCK_MODELS, downloadModels, downloadVerifiedModel, type StockModel } from '../src/camera/model-download.js';

const fixture = new TextEncoder().encode('model checkpoint test bytes');
const fixtureHash = createHash('sha256').update(fixture).digest('hex');
const testModel = {
  name: 'test.onnx',
  url: 'https://models.example.invalid/test.onnx',
  sha256: fixtureHash,
  bytes: fixture.length,
} as StockModel;

function response(bytes: Uint8Array, status = 200): Response {
  return new Response(new Blob([bytes.buffer as ArrayBuffer]), { status, headers: { 'content-length': String(bytes.length) } });
}

describe('pinned model downloads', () => {
  it("pins the author's exact checkpoint URLs, byte lengths, and SHA-256 digests", () => {
    expect(STOCK_MODELS).toEqual([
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
    ]);
  });

  it('uses direct anonymous, uncached GETs and returns bytes only after integrity verification', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response(fixture)).mockResolvedValueOnce(response(fixture));
    try {
      const [first, second] = await downloadModels([testModel, testModel]);
      expect(Array.from(first!)).toEqual(Array.from(fixture));
      expect(Array.from(second!)).toEqual(Array.from(fixture));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      for (const [url, options] of fetchMock.mock.calls) {
        expect(url).toBe(testModel.url);
        expect(options).toMatchObject({
          method: 'GET', cache: 'no-store', credentials: 'omit', mode: 'cors', redirect: 'error', referrerPolicy: 'no-referrer',
        });
      }
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('retries a failed response and reports progress with the attempt count', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('unavailable', { status: 503, statusText: 'Service Unavailable' })).mockResolvedValueOnce(response(fixture)).mockResolvedValueOnce(response(fixture));
    const progress: Array<[string, number, number]> = [];
    try {
      await expect(downloadModels([testModel, testModel], (name, fraction, attempt) => progress.push([name, fraction, attempt])))
        .resolves.toEqual([fixture, fixture]);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(progress).toContainEqual(['test.onnx', 0, 2]);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('rejects an incorrect byte length, retries, and gives a usable final error', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(new TextEncoder().encode('altered model')));
    try {
      await expect(downloadVerifiedModel(testModel)).rejects.toThrow(/test\.onnx.*after 3 attempts.*Incomplete download/);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('rejects a complete-length but corrupted checkpoint by SHA-256', async () => {
    const badModel = { ...testModel, sha256: '0'.repeat(64) };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(fixture));
    try {
      await expect(downloadVerifiedModel(badModel)).rejects.toThrow(/SHA-256 integrity check failed/);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      fetchMock.mockRestore();
    }
  });
});
