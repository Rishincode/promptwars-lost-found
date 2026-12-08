import { useState } from 'react';

import type { CaseFile } from '../../domain/contracts.js';
import type { WorkflowPhase } from '../../domain/workflow.js';

const stages = [
  {
    name: 'Intake',
    title: 'Read the report',
    description:
      'The intake agent extracts item details from the description and available photo.',
  },
  {
    name: 'Match',
    title: 'Find a candidate',
    description:
      'The matching agent weighs item similarity, location, time and category.',
  },
  {
    name: 'Verify',
    title: 'Check ownership',
    description:
      'The claimant answers two ownership questions and rejects a false detail.',
  },
  {
    name: 'Return',
    title: 'Confirm the handover',
    description: 'The finder enters a one-time code to close the case.',
  },
] as const;

const stageByPhase: Record<WorkflowPhase, number> = {
  matched: 1,
  verifying: 2,
  manual_review: 2,
  verified: 3,
  returned: 3,
  closed: 1,
};

export function CaseRadar({ match }: { match: CaseFile | undefined }) {
  const [stage, setStage] = useState<number>();
  const active = match?.workflow ? stageByPhase[match.workflow.phase] : 1;
  const selected = stage ?? active;
  const information = stages[selected] ?? stages[1];

  return (
    <section
      className="case-radar"
      aria-labelledby="radar-heading"
      data-stage={selected}
    >
      <header className="radar-header">
        <h2 id="radar-heading">Case radar</h2>
        <span className="radar-source">
          <i aria-hidden="true" />
          {match ? 'Your case' : 'Sample workflow'}
        </span>
      </header>
      <div className="radar-graphic" aria-hidden="true">
        <div className="radar-disc">
          <div className="radar-sweep" />
          <div className="radar-rings" />
          <div className="radar-axis" />
          <i className="radar-point point-intake" />
          <i className="radar-point point-match" />
          <i className="radar-point point-verify" />
          <i className="radar-point point-return" />
          <div className="radar-center" />
        </div>
        {match && (
          <span className="radar-score">
            {(match.score * 100).toFixed(1)}% match
          </span>
        )}
      </div>
      <div className="radar-readout" aria-live="polite">
        <h3>{information.title}</h3>
        <p>{information.description}</p>
      </div>
      <div
        className="radar-controls"
        role="group"
        aria-label="Explore agent stages"
      >
        {stages.map(({ name }, index) => (
          <button
            type="button"
            key={name}
            aria-pressed={selected === index}
            onClick={() => setStage(index)}
          >
            {name}
          </button>
        ))}
      </div>
    </section>
  );
}
