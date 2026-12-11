import type { Reconstruction } from '@cube/timer';
import type { GradeResult, GradeTier, SolveGrade } from './solve-grade.js';

const STATUS_LABEL:Record<Exclude<GradeResult['status'],'ranked'>,string>={
  unreconstructed:'Not reconstructed',
  unverified:'Unverified reconstruction',
  'rank-unavailable':'Reconstructed · rank unavailable',
  ineligible:'Not ranked',
};
const COMPACT_STATUS_LABEL:Record<Exclude<GradeResult['status'],'ranked'>,string>={
  unreconstructed:'Personal grade unavailable: no reconstruction',
  unverified:'Personal grade unavailable: reconstruction is unverified',
  'rank-unavailable':'Personal grade unavailable: not enough reference solves',
  ineligible:'Personal grade unavailable: solve not eligible',
};
const GRADE_GLYPHS:Record<GradeTier,string>={
  S:'M26 8 C24 6 21 5 17 5 H12 C8 5 6 7 6 11 C6 14 8 16 12 16 H20 C24 16 26 18 26 21 C26 25 23 27 19 27 H12 C8 27 6 26 5 24',
  A:'M6 27 16 5 26 27 M10 19 H22',
  B:'M8 27 V5 H18 C23 5 25 7 25 11 C25 14 22 16 18 16 H8 M18 16 C23 16 26 18 26 21 C26 25 23 27 18 27 H8',
  C:'M26 9 C24 6 21 5 17 5 C10 5 6 9 6 16 C6 23 10 27 17 27 C21 27 24 26 26 23',
};

export function GradeIndicator({result,compact=false}:{result:GradeResult;compact?:boolean}) {
  if(result.grade)return compact
    ? <span className="grade-slot"><GradeBadge grade={result.grade}/></span>
    : <GradeBadge grade={result.grade}/>;
  const label=STATUS_LABEL[result.status as Exclude<GradeResult['status'],'ranked'>];
  if(!label)return null;
  if(compact){
    const compactLabel=COMPACT_STATUS_LABEL[result.status as Exclude<GradeResult['status'],'ranked'>];
    return <span className="grade-slot grade-slot--empty" title={compactLabel}><span className="visually-hidden">{compactLabel}</span></span>;
  }
  return <span className="grade-status" role="status" aria-label={label} title={label}>{label}</span>;
}

export function ReconstructionIndicator({reconstruction,verified}:{reconstruction:Reconstruction|undefined;verified?:boolean}) {
  if(!reconstruction)return null;
  const isVerified=verified ?? reconstruction.source!=='archive';
  const label=isVerified?'Verified reconstruction':'Unverified reconstruction';
  return <span className="reconstruction-indicator" role="img" aria-label={label} title={label}>
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M4.5 4.1A5.5 5.5 0 1 1 2.6 8.8M4.5 1.7v3.5H1" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="m9 5.3 3 1.7v3.5L9 12.2 6 10.5V7zM6 7l3 1.8L12 7M9 8.8v3.4" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"/>
    </svg>
  </span>;
}

export function GradeBadge({ grade }: { grade: SolveGrade }) {
  const label = `Personal grade ${grade.tier}${grade.approximate ? ' (estimated)' : ''}`;
  return <svg className={`solve-grade-badge solve-grade-badge--${grade.tier}`} viewBox="0 0 32 32" role="img" aria-label={label}>
    <title>{label}</title>
    <path d={GRADE_GLYPHS[grade.tier]} fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}
