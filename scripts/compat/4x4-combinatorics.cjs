// cpTimer replacement for the three operations required by cubing 0.66.1's 4×4 solver.
// Binomial coefficients use a multiplicative recurrence, and permutations use
// factoradic digits and a shrinking list of available labels.
const Cnk = Array.from({ length: 32 }, (_, n) => {
  let coefficient = 1;
  return Array.from({ length: 32 }, (_, k) => {
    if (k > n) return 0;
    if (k !== 0) coefficient = Math.round((coefficient * (n - k + 1)) / k);
    return coefficient;
  });
});
function circle(sequence, ...positions) {
  if (positions.length < 2) return circle;
  let carried = sequence[positions.at(-1)];
  for (const position of positions) {
    const displaced = sequence[position];
    sequence[position] = carried;
    carried = displaced;
  }
  return circle;
}
function set8Perm(output, rank, length = 8, parityMode = 0) {
  const size = length || 8;
  const evenOnly = parityMode < 0;
  let remainingRank = evenOnly ? rank * 2 : rank;
  const digits = new Uint8Array(size);
  let inversionCount = 0;
  for (let radix = 1; radix <= size; radix++) {
    const digit = remainingRank % radix;
    digits[size - radix] = digit;
    remainingRank = Math.floor(remainingRank / radix);
    inversionCount += digit;
  }
  const labels = Array.from({ length: size }, (_, index) => index);
  for (let position = 0; position < size; position++) {
    output[position] = labels.splice(digits[position], 1)[0];
  }
  if (evenOnly && size >= 2 && inversionCount % 2 === 1) {
    [output[size - 2], output[size - 1]] = [output[size - 1], output[size - 2]];
  }
  return output;
}
