/** The weakest OLL and PLL cases from the trainer's numbers, with a way into the trainer. */
import { useMemo } from 'react';
import { casesOf, rankWeak, type CaseSet } from '@cube/trainer';
import { CaseDiagram } from '../trainer/CaseDiagram.js';
import { caseTitle } from '../trainer/CaseDetail.js';
import { useTrainerData } from '../trainer/useTrainerData.js';

const SETS: CaseSet[] = ['oll', 'pll'];

export function CasesCard({ onOpenTrainer }: { onOpenTrainer: () => void }) {
  const { loaded, stats, sheet } = useTrainerData();
  const rows = useMemo(
    () =>
      SETS.flatMap((set) => {
        const byId = new Map(casesOf(set).map((c) => [c.id, c]));
        return rankWeak(set, stats, sheet)
          .slice(0, 3)
          .map((w) => ({ set, def: byId.get(w.caseId)!, top: w.warnings[0]! }));
      }),
    [stats, sheet],
  );
  if (!loaded || rows.length === 0) return null;
  return (
    <section className="card ins-card" aria-label="Cases to work on">
      <header className="ins-card-head">
        <div>
          <h3>Cases to work on</h3>
          <p className="muted">The weakest OLL and PLL cases, from your solves and drills.</p>
        </div>
        <button type="button" onClick={onOpenTrainer}>
          Open the trainer
        </button>
      </header>
      <ul className="ins-cases">
        {rows.map(({ set, def, top }) => (
          <li key={def.id}>
            <CaseDiagram def={def} size={44} />
            <span>
              <strong>
                {set.toUpperCase()} · {caseTitle(def)}
              </strong>
              <span className="muted">{top.message}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
