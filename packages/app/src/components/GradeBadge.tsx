import { useId } from 'react';
import { gradeBadge } from './grade-badge.js';
import type { GradeResult, SolveGrade } from './solve-grade.js';

const STATUS_LABEL:Record<Exclude<GradeResult['status'],'ranked'>,string>={
  unreconstructed:'Not reconstructed',
  unverified:'Unverified reconstruction',
  'rank-unavailable':'Reconstructed · rank unavailable',
  ineligible:'Not ranked',
};
const COMPACT_STATUS_LABEL:Partial<Record<Exclude<GradeResult['status'],'ranked'>,string>>={
  unverified:'Unverified',
  'rank-unavailable':'Rank unavailable',
};

export function GradeIndicator({result,compact=false}:{result:GradeResult;compact?:boolean}) {
  if(result.grade)return <GradeBadge grade={result.grade}/>;
  const label=STATUS_LABEL[result.status as Exclude<GradeResult['status'],'ranked'>];
  if(!label)return null;
  const visible=compact?COMPACT_STATUS_LABEL[result.status as Exclude<GradeResult['status'],'ranked'>]??label:label;
  return <span className={`grade-status${compact?' grade-status--compact':''}`} role="status" aria-label={label} title={label}>{visible}</span>;
}

export function GradeBadge({ grade }: { grade: SolveGrade }) {
  const id = useId();
  const [light, mid, deep] = gradeBadge.colours[grade.tier];
  const label = `Personal grade ${grade.tier}${grade.approximate ? ' (estimated)' : ''}`;
  return <svg className="solve-grade-badge" viewBox="0 0 128 100" role="img" aria-label={label}>
    <title>{label}</title>
    <defs>
      <linearGradient id={id} x1="0" x2="0" y1="0" y2="100%" >
        <stop stopColor={light}/><stop offset=".47" stopColor={mid}/><stop offset="1" stopColor={deep}/>
      </linearGradient>
    </defs>
    <path d={gradeBadge.shell} fill={`url(#${id})`} stroke={deep} strokeWidth="2" strokeLinejoin="round"/>
    <path d={gradeBadge.face} fill="#121726" stroke={light} strokeWidth="1.5"/>
    <path d={gradeBadge.shines} fill={light}/>
    <path d={gradeBadge.glyphs[grade.tier]} fill={light} fillRule="evenodd"/>
    {grade.approximate && <text x="64" y="98" textAnchor="middle" fill="currentColor" fontSize="12" fontWeight="700" fontFamily="system-ui, sans-serif">EST.</text>}
  </svg>;
}
