import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const repoRoot = resolve(import.meta.dirname, '..');
const appRoot = resolve(repoRoot, 'packages/app');
const server = await createServer({
  configFile: resolve(appRoot, 'vite.config.ts'),
  root: appRoot,
  logLevel: 'silent',
  server: { host: '127.0.0.1', port: 0, strictPort: false },
});

try {
  await server.listen();
  const address = server.httpServer?.address();
  assert(address && typeof address !== 'string', 'Vite did not bind a local TCP port');
  const base = `http://127.0.0.1:${address.port}`;

  const page = await fetch(base);
  assert.equal(page.status, 200, 'app document failed');
  const html = await page.text();
  assert.match(html, /<title>cpTimer<\/title>/);
  assert.match(html, /src="\/src\/main\.tsx"/, 'HTML does not point to the real application entry point');

  const entry = await fetch(`${base}/src/main.tsx`);
  assert.equal(entry.status, 200, 'Vite could not transform src/main.tsx');
  const entryCode = await entry.text();
  assert.match(entryCode, /createRoot/);
  assert.match(entryCode, /App/);

  const app = await fetch(`${base}/src/App.tsx`);
  assert.equal(app.status, 200, 'Vite could not transform the mounted App component');
  assert.match(await app.text(), /TimerApp/);

  const importer = await fetch(`${base}/src/camera/StandaloneReconstructionImport.tsx`);
  assert.equal(importer.status, 200, 'Vite could not transform the optional importer module');
  assert.match(await importer.text(), /importStandaloneReconstruction/);

  console.log('PASS: Vite served index.html, transformed the actual main.tsx entry, App.tsx, and standalone importer.');
  console.log('LIMIT: no browser interaction was executed; run in a browser to verify rendering, IndexedDB and device APIs.');
} finally {
  await server.close();
}
