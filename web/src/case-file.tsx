import { evidenceText, scoreWeights } from '../../domain/contracts.js';
import type {
  CaseFile as CaseFileData,
  ScoreBreakdown,
} from '../../domain/contracts.js';
import type { WorkflowAction } from '../../domain/workflow.js';
import { CaseWorkflow } from './case-workflow.js';

const labels: Record<keyof ScoreBreakdown, string> = {
  similarity: 'Item similarity',
  location: 'Location',
  time: 'Time',
  category: 'Category',
};

export function CaseFile({
  match,
  onAction,
}: {
  match: CaseFileData;
  onAction: (action: WorkflowAction) => Promise<void>;
}) {
  return (
    <article className="case-file">
      <header className="match-header">
        <div>
          <h3>
            {match.workflow?.phase === 'returned'
              ? 'Completed match'
              : 'Item match'}
          </h3>
          <p>
            {match.reportType === 'lost'
              ? 'For your lost report'
              : 'For your found report'}
          </p>
        </div>
        <strong className="match-score">
          {(match.score * 100).toFixed(1)}%
          <span className="sr-only"> match</span>
        </strong>
      </header>

      <CaseWorkflow match={match} onAction={onAction} />
      <details className="match-evidence" open>
        <summary>Match evidence</summary>
        <h4>Score breakdown</h4>
        <dl className="breakdown">
          {(Object.keys(scoreWeights) as Array<keyof ScoreBreakdown>).map(
            (key) => {
              const weight = scoreWeights[key];
              const points = match.breakdown[key] * weight;
              return (
                <div key={key} className="score-row">
                  <dt>{labels[key]}</dt>
                  <dd>
                    {points.toFixed(1)} / {weight}
                  </dd>
                  <dd className="score-meter">
                    <meter
                      min={0}
                      max={weight}
                      value={points}
                      aria-label={labels[key]}
                    />
                  </dd>
                </div>
              );
            },
          )}
        </dl>

        <div className="evidence">
          <div>
            <h4>Evidence for</h4>
            <ul>
              {match.evidenceFor.map((evidence) => (
                <li key={evidence}>{evidenceText[evidence]}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4>Evidence against</h4>
            {match.evidenceAgainst.length ? (
              <ul>
                {match.evidenceAgainst.map((evidence) => (
                  <li key={evidence}>{evidenceText[evidence]}</li>
                ))}
              </ul>
            ) : (
              <p>No conflicting signals.</p>
            )}
          </div>
        </div>
      </details>
    </article>
  );
}
