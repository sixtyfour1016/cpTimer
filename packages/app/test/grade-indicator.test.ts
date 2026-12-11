import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GradeIndicator, ReconstructionIndicator } from '../src/components/GradeBadge.js';
import type { GradeResult, SolveGrade } from '../src/components/solve-grade.js';
import type { Reconstruction } from '@cube/timer';

const grade: SolveGrade = {
  tier: 'S', sampleSize: 12, approximate: false,
  metrics: { earlyTurns: 20, pauseShare: 0.1, turningTps: 5, timeMs: 10000 },
  median: { earlyTurns: 24, pauseShare: 0.12, turningTps: 4.5, timeMs: 11000 },
};
const result = (status: GradeResult['status'], value: SolveGrade | null = null): GradeResult => ({
  grade: value, eligible: value !== null, sampleSize: 11, status,
});
const visibleText = (markup: string) => markup
  .replace(/<span class="visually-hidden">.*?<\/span>/g, '')
  .replace(/<[^>]*>/g, '').replace(/&[^;]+;/g, '');

describe('Times grade indicator', () => {
  it('leaves no-grade statuses visually blank while retaining accessible status names', () => {
    const cases: [GradeResult['status'], string][] = [
      ['unreconstructed', 'Personal grade unavailable: no reconstruction'],
      ['unverified', 'Personal grade unavailable: reconstruction is unverified'],
      ['rank-unavailable', 'Personal grade unavailable: not enough reference solves'],
      ['ineligible', 'Personal grade unavailable: solve not eligible'],
    ];
    for (const [status, label] of cases) {
      const markup = renderToStaticMarkup(createElement(GradeIndicator, { result: result(status), compact: true }));
      expect(visibleText(markup)).toBe('');
      expect(markup).toContain(`<span class="visually-hidden">${label}</span>`);
      expect(markup).toContain(`title="${label}"`);
    }
  });

  it('keeps a ranked letter label accessible in compact rows', () => {
    const markup = renderToStaticMarkup(createElement(GradeIndicator, { result: result('ranked', grade), compact: true }));
    expect(markup).toContain('Personal grade S');
    expect(markup).toContain('solve-grade-badge');
  });
  it('shows a single labeled replay glyph only when a reconstruction exists', () => {
    expect(renderToStaticMarkup(createElement(ReconstructionIndicator, { reconstruction: undefined }))).toBe('');
    const verified = renderToStaticMarkup(createElement(ReconstructionIndicator, {
      reconstruction: { source: 'video', moves: [] } satisfies Reconstruction,
    }));
    expect(verified).toContain('aria-label="Verified reconstruction"');
    expect(verified).toContain('title="Verified reconstruction"');
    expect(verified).toContain('reconstruction-indicator');
    const unverifiedVideo = renderToStaticMarkup(createElement(ReconstructionIndicator, {
      reconstruction: { source: 'video', moves: [] } satisfies Reconstruction,
      verified: false,
    }));
    expect(unverifiedVideo).toContain('aria-label="Unverified reconstruction"');
    expect(unverifiedVideo).toContain('title="Unverified reconstruction"');
    const unverified = renderToStaticMarkup(createElement(ReconstructionIndicator, {
      reconstruction: { source: 'archive', moves: [] } satisfies Reconstruction,
    }));
    expect(unverified).toContain('aria-label="Unverified reconstruction"');
    expect(unverified).toContain('title="Unverified reconstruction"');
  });
});
