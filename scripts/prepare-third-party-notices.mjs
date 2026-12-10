import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const lock = JSON.parse(await readFile(resolve(root, 'package-lock.json'), 'utf8'));
const publicRoot = resolve(root, 'packages/app/public');
const licensesRoot = resolve(publicRoot, 'licenses');
await rm(licensesRoot, { recursive: true, force: true });
await mkdir(licensesRoot, { recursive: true });

const escapeHtml = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const slug = (value) => value.toLowerCase().replaceAll('@', '').replaceAll('/', '-').replaceAll(/[^a-z0-9.-]+/g, '-');
const entries = [];
const copied = new Map();

for (const [location, locked] of Object.entries(lock.packages)) {
  if (!location.startsWith('node_modules/') || locked.link || ((locked.dev || locked.devOptional) && !/^node_modules\/(workbox-|vite-plugin-pwa$|rolldown$|scheduler$)/.test(location))) continue;
  const dir = resolve(root, location);
  let pkg;
  try {
    pkg = JSON.parse(await readFile(resolve(dir, 'package.json'), 'utf8'));
  } catch {
    continue;
  }
  if (pkg.name?.startsWith('@cube/')) continue;
  const names = await readdir(dir).catch(() => []);
  const licenseNames = names.filter((name) => /^(license|licence|copying|notice|third-party-license|dseg-license)([-_.].*)?$/i.test(name));
  const license = typeof pkg.license === 'string' ? pkg.license : typeof locked.license === 'string' ? locked.license : 'not declared in package metadata';
  const licenseFiles = [];
  for (const licenseName of licenseNames) {
    const source = resolve(dir, licenseName);
    const bytes = await readFile(source);
    const digest = createHash('sha256').update(bytes).digest('hex');
    let licenseFile = copied.get(digest);
    if (!licenseFile) {
      licenseFile = `licenses/${slug(pkg.name ?? basename(dir))}-${pkg.version ?? locked.version}-${digest.slice(0, 10)}.txt`;
      await copyFile(source, resolve(publicRoot, licenseFile));
      copied.set(digest, licenseFile);
    }
    licenseFiles.push(licenseFile);
  }
  entries.push({ name: pkg.name ?? location.slice('node_modules/'.length), version: pkg.version ?? locked.version ?? 'unknown', license, licenseFiles });
}

// Workbox is a build dependency, but VitePWA emits its runtime into the web distribution.
for (const [location, locked] of Object.entries(lock.packages)) {
  if (!/^node_modules\/workbox-/.test(location)) continue;
  const dir = resolve(root, location);
  let pkg;
  try {
    pkg = JSON.parse(await readFile(resolve(dir, 'package.json'), 'utf8'));
  } catch {
    continue;
  }
  if (pkg.name?.startsWith('@cube/')) continue;
  if (entries.some((entry) => entry.name === pkg.name)) continue;
  const names = await readdir(dir).catch(() => []);
  const licenseNames = names.filter((name) => /^(license|licence|copying|notice|third-party-license|dseg-license)([-_.].*)?$/i.test(name));
  const license = typeof pkg.license === 'string' ? pkg.license : typeof locked.license === 'string' ? locked.license : 'not declared in package metadata';
  const licenseFiles = [];
  for (const licenseName of licenseNames) {
    const source = resolve(dir, licenseName);
    const bytes = await readFile(source);
    const digest = createHash('sha256').update(bytes).digest('hex');
    let licenseFile = copied.get(digest);
    if (!licenseFile) {
      licenseFile = `licenses/${slug(pkg.name ?? basename(dir))}-${pkg.version ?? locked.version}-${digest.slice(0, 10)}.txt`;
      await copyFile(source, resolve(publicRoot, licenseFile));
      copied.set(digest, licenseFile);
    }
    licenseFiles.push(licenseFile);
  }
  entries.push({ name: pkg.name ?? basename(dir), version: pkg.version ?? locked.version ?? 'unknown', license, licenseFiles });
}

// This exact cubing npm release omits the project license document.
const cubing = entries.find((entry) => entry.name === 'cubing');
const licenseFile = 'licenses/cubing-0.66.1-MPL-2.0.md';
await copyFile(resolve(root, 'release-licenses/cubing-0.66.1-MPL-2.0.md'), resolve(publicRoot, licenseFile));
if (!cubing || cubing.version !== '0.66.1') throw new Error('Review the cubing notice for the newly locked version.');
cubing.licenseFiles.push(licenseFile);
const solverNotice = 'licenses/cs0x7f-4x4-solver-MIT.txt';
await copyFile(resolve(root, 'release-licenses/cs0x7f-4x4-solver-MIT.txt'), resolve(publicRoot, solverNotice));
cubing.licenseFiles.push(solverNotice);
await copyFile(resolve(root, 'release-licenses/cs0x7f-fto-MIT.txt'), resolve(publicRoot, 'licenses/cs0x7f-fto-MIT.txt'));
cubing.licenseFiles.push('licenses/cs0x7f-fto-MIT.txt');
for (const notice of ['stats.js-MIT.txt', 'comlink-Apache-2.0.txt', 'twips-MPL-2.0.md', 'cs0x7f-min2phase-MIT.txt']) {
  await copyFile(resolve(root, 'release-licenses', notice), resolve(licensesRoot, notice));
  cubing.licenseFiles.push('licenses/' + notice);
}
const lazy = entries.find((entry) => entry.name === '@cubing/lazy-promise');
if (!lazy || lazy.version !== '0.1.3' || lazy.license !== 'MIT') throw new Error('Review lazy-promise provenance for the newly locked version.');
await copyFile(resolve(root, 'release-licenses/MIT-reference.txt'), resolve(publicRoot, 'licenses/MIT-reference.txt'));
lazy.licenseFiles.push('licenses/MIT-reference.txt');
await copyFile(resolve(root, 'release-licenses/AGPL-3.0-only.txt'), resolve(publicRoot, 'licenses/AGPL-3.0-only.txt'));
const sources = [
  ['cubing.js v0.66.1', 'https://github.com/cubing/cubing.js/tree/v0.66.1'],
  ['4×4 solver MIT grant by cs0x7f', 'https://github.com/cs0x7f/TPR-4x4x4-Solver/commit/e432528210ddcc4fb75586a14163b172795caa9f'],
  ['min2phase, MIT option', 'https://github.com/cs0x7f/min2phase#license-mit'],
  ['Cubing.js modified stats.js, by mrdoob and Lucas Garron', 'https://github.com/cubing/cubing.js/blob/v0.66.1/src/cubing/vendor/mit/three/examples/jsm/libs/stats.modified.module.ts'],
  ['Comlink, copyright 2019 Google LLC, Apache-2.0', 'https://github.com/GoogleChromeLabs/comlink'],
  ['Twips WASM, exact source revision', 'https://github.com/cubing/twips/tree/2bde869a68254163a1cf16300d1ce7d98c4f8493'],
  ['LazyPromise 0.1.3, by Lucas Garron (npm metadata declares MIT; upstream has no separate copyright notice)', 'https://www.npmjs.com/package/@cubing/lazy-promise/v/0.1.3'],
  ['Mediabunny v1.66.5', 'https://github.com/Vanilagy/mediabunny/tree/v1.66.5'],
];
const sourceLinks = sources.map(([title, url]) => `<li><a href="${url}">${title}</a></li>`).join('');
entries.sort((a, b) => a.name.localeCompare(b.name));
const htmlRows = entries.map((entry) => {
  const name = `${entry.name}@${entry.version}`;
  const license = escapeHtml(entry.license);
  const text = entry.licenseFiles.length
    ? entry.licenseFiles.map((file, index) => `<a href="./${escapeHtml(file)}">${entry.licenseFiles.length > 1 ? `License text ${index + 1}` : 'License text'}</a>`).join(', ')
    : 'No license text file in the installed package';
  return `<li><strong>${escapeHtml(name)}</strong> — ${license} · ${text}</li>`;
}).join('\n');
const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>cpTimer third-party notices</title>
<style>body{max-width:72rem;margin:2rem auto;padding:0 1rem;font:16px/1.5 system-ui,sans-serif;color:#17212b}li{margin:.65rem 0;overflow-wrap:anywhere}code{font-family:ui-monospace,monospace}aside{padding:1rem;background:#f3f6f9;border-left:4px solid #59718a}</style></head>
<body><main><h1>Third-party notices</h1>
<aside>cpTimer’s original source is licensed under the <a href="./licenses/AGPL-3.0-only.txt">GNU AGPLv3</a>. <a href="https://github.com/sixtyfour1016/cpTimer">Get the corresponding source</a>. Third-party components retain their own terms.</aside>
<p>Some dependencies may be tree-shaken from a particular browser bundle. The package lock is the source of exact resolutions. Where a package did not ship a license file, the metadata is shown without inventing a license text. The installed cubing package permits MPL-2.0 or GPL-3.0-or-later; this candidate stages the MPL-2.0 option.</p>
<p>The 7.4.0 Workbox runtime identifier is present in the locked 7.4.1 packages themselves; notices follow the installed package release.</p>
<ul>${htmlRows}</ul>
<h2>Component source and attribution</h2><ul>${sourceLinks}</ul>
<p>cpTimer applies its own combinatorics adapter to the cubing.js 4×4 worker. The adapter source and version-checked install script are part of the cpTimer candidate source.</p>
<p><a href="./">Return to cpTimer</a></p></main></body></html>`;
await writeFile(resolve(publicRoot, 'third-party-notices.html'), html, 'utf8');
const metadata = { generatedBy: 'node scripts/prepare-third-party-notices.mjs', packages: entries };
await writeFile(resolve(licensesRoot, 'dependency-licenses.json'), `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
const missing = entries.filter((entry) => entry.licenseFiles.length === 0);
console.log(`Prepared third-party notice page for ${entries.length} runtime package entries; copied ${copied.size} distinct license text(s); ${missing.length} package(s) lack a shipped license file.`);
if (missing.length) console.log(`Missing license text: ${missing.map((entry) => `${entry.name}@${entry.version} (${entry.license})`).join(', ')}`);
