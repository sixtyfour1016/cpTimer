import type { GradeTier } from './solve-grade.js';

// Original arcade rank artwork. Paths use a shared 128 × 100 view box
// so the app and the offline video export draw the same mark.
export const gradeBadge = {
  shell: 'M6 48 21 29 32 29 43 12 86 12 97 29 107 29 122 48 107 67 97 67 86 86 43 86 32 67 21 67Z',
  face: 'M28 48 48 20 81 20 100 48 81 78 48 78Z',
  shines: 'M13 48 25 37 31 37 22 48 29 57 23 57ZM115 48 103 37 97 37 106 48 99 57 105 57Z',
  glyphs: {
    S: 'M83 31 80 39 61 39 57 43 72 43 79 49 75 60 66 66 45 66 48 57 67 57 70 53 53 53 47 47 52 36 61 31Z',
    A: 'M43 66 59 32 74 32 84 66 73 66 71 59 56 59 53 66ZM60 51 69 51 66 40Z',
    B: 'M49 32 74 32 81 38 78 47 83 52 80 60 73 66 45 66ZM59 40 57 46 69 46 72 40ZM56 53 55 58 70 58 72 53Z',
    C: 'M82 32 79 41 61 41 56 46 54 54 57 57 76 57 73 66 53 66 44 58 48 43 58 32Z',
  },
  colours: {
    S: ['#fff0a8', '#ed911e', '#743014'],
    A: ['#ddfbff', '#55bfdc', '#205681'],
    B: ['#efe0ff', '#af8be7', '#552b80'],
    C: ['#e8ebfa', '#9eaacc', '#354360'],
  } satisfies Record<GradeTier, readonly [string, string, string]>,
} as const;
