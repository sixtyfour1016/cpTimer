import { parseAlg } from '@cube/engine';

/** A rejected line of a pasted scramble list. `line` is 1-based, counting blank lines too. */
export interface ScrambleIssue {
  line: number;
  token: string;
  message: string;
}

/**
 * Puzzles whose notation the 3x3 parser understands. Other puzzles (big cubes with
 * layer prefixes, Clock, Megaminx, ...) have no parser here, so their scrambles are not checked.
 */
const PARSED_PUZZLES = new Set(['3x3x3', '2x2x2']);

/** Non-empty trimmed lines of the pasted text, in order. */
export function scrambleLines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * Check every scramble line against the notation of `puzzle` (a cubing.js puzzle id).
 * Returns the first bad line, or null when all lines are valid or the puzzle is not checked.
 */
export function validateScrambles(text: string, puzzle: string): ScrambleIssue | null {
  if (!PARSED_PUZZLES.has(puzzle)) return null;
  const rows = text.split('\n');
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!.trim();
    if (!row) continue;
    // Words are checked one at a time so the message can name the exact bad token.
    for (const token of row.split(/\s+/)) {
      try {
        parseAlg(token);
      } catch {
        return { line: i + 1, token, message: `Line ${i + 1}: "${token}" is not valid move notation.` };
      }
    }
    if (parseAlg(row).length === 0) {
      return { line: i + 1, token: row, message: `Line ${i + 1}: "${row}" has no moves.` };
    }
  }
  return null;
}
