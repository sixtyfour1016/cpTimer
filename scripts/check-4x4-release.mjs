import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { randomScrambleForEvent } from 'cubing/scramble';
import { puzzles } from 'cubing/puzzles';

const adapter = readFileSync(new URL('./compat/4x4-combinatorics.cjs', import.meta.url), 'utf8');
const { Cnk, circle, set8Perm } = runInNewContext(adapter + '\n({ Cnk, circle, set8Perm })');
assert.equal(Cnk[31][15], 300540195);
assert.equal(Cnk[4][7], 0);
const cyclic = [0, 1, 2, 3, 4];
circle(cyclic, 1, 3, 4);
assert.deepEqual(cyclic, [0, 4, 2, 1, 3]);
let previous = '';
for (let rank = 0; rank < 40320; rank++) {
  const permutation = set8Perm([], rank).join('');
  assert.ok(permutation > previous && [...permutation].sort().join('') === '01234567');
  previous = permutation;
}
const even = new Set();
for (let rank = 0; rank < 20160; rank++) {
  const permutation = set8Perm([], rank, 8, -1);
  const inversions = permutation.reduce((count, a, i) =>
    count + permutation.slice(i + 1).filter((b) => a > b).length, 0);
  assert.equal(inversions % 2, 0);
  even.add(permutation.join(''));
}
assert.equal(even.size, 20160);
for (const event of ['333', '444', '444', '444']) {
  const scramble = await randomScrambleForEvent(event);
  const kpuzzle = await puzzles[event === '444' ? '4x4x4' : '3x3x3'].kpuzzle();
  assert.equal(kpuzzle.algToTransformation(scramble).isIdentityTransformation(), false);
  console.log(event, scramble.toString().split(' ').length, 'moves');
}
console.log('Passed combination, cycle, all 40,320 ranks, all 20,160 even ranks, and public scramble API checks.');
