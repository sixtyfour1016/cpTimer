import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dependency = resolve(root, 'node_modules/cubing');
const version = JSON.parse(readFileSync(resolve(dependency, 'package.json'), 'utf8')).version;
if (version !== '0.66.1') throw new Error(`Review the 4×4 adapter before using cubing ${version}.`);
const target = resolve(dependency, 'dist/lib/cubing/chunks/search-dynamic-solve-4x4x4-KNSBAM7Q.js');
const original = readFileSync(target, 'utf8');
const hash = (s) => createHash('sha256').update(s).digest('hex');
const oldStart = '// src/cubing/vendor/mit/cs0x7f/cstimer/src/js/lib/mathlib.ts';
const oldEnd = '// src/cubing/vendor/mit/cs0x7f/cstimer/src/js/scramble/444-solver.ts';
const adapter = readFileSync(resolve(import.meta.dirname, 'compat/4x4-combinatorics.cjs'), 'utf8').trimEnd();
if (!original.includes(oldStart)) {
  if (!original.includes(adapter) || !original.includes(oldEnd)) throw new Error('Unexpected installed 4×4 implementation.');
  console.log('Verified cpTimer 4×4 replacement is already installed.');
} else {
  if (hash(original) !== '5d7882bae80d568dfb30c845dbd02ea596a1c2699128e75a2f770b62a6dd67d3') throw new Error('Unexpected cubing 4×4 chunk hash.');
  const start = original.indexOf(oldStart);
  const end = original.indexOf(oldEnd, start + oldStart.length);
  if (end <= start || original.indexOf(oldStart, start + 1) !== -1) throw new Error('Could not isolate 4×4 helper.');
  const patched = original.slice(0, start) + adapter + '\n\n' + original.slice(end);
  writeFileSync(target + '.cptimer.tmp', patched);
  renameSync(target + '.cptimer.tmp', target);
  console.log('Replaced the upstream 4×4 helper with cpTimer combinatorics.');
}

// cpTimer does not offer these unofficial puzzle solvers. Don't emit their
// bundled code in the public app just because the upstream worker can load it.
const worker = resolve(dependency, 'dist/lib/cubing/chunks/inside-UWSZBO4Y.js');
const workerCode = readFileSync(worker, 'utf8');
const unofficialImports = [
  'search-dynamic-sgs-unofficial-YM23KVCN.js',
  'search-dynamic-solve-kilominx-EHAUQJXS.js',
  'search-dynamic-solve-master_tetraminx-ZQ25QK7E.js',
];
const disabled = 'Promise.reject(new Error("Unofficial solver not bundled in cpTimer"))';
if (unofficialImports.some((chunk) => workerCode.includes(chunk))) {
  if (hash(workerCode) !== '4e51b1001e16aa43573b3f375478cfe66ad6fc2f59d0751a810d2eb45217a2ce') {
    throw new Error('Unexpected cubing inside-worker hash; review unofficial solver exclusions.');
  }
  let patched = workerCode;
  for (const chunk of unofficialImports) patched = patched.replaceAll(`import("./${chunk}")`, disabled);
  writeFileSync(worker + '.cptimer.tmp', patched);
  renameSync(worker + '.cptimer.tmp', worker);
  console.log('Excluded unused Redi Cube, Kilominx, and Master Tetraminx worker dependencies.');
} else if (workerCode.split(disabled).length !== 5) {
  throw new Error('Unexpected installed inside-worker exclusions.');
}
