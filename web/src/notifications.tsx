import type { CaseFile } from '../../domain/contracts.js';
import type { TimelineKind } from '../../domain/workflow.js';

function notificationText(kind: TimelineKind, claimant: boolean) {
  switch (kind) {
    case 'matched':
      return 'A potential match was found for your report.';
    case 'questions':
      return claimant
        ? 'Your ownership questions are ready.'
        : 'The claimant has started ownership verification.';
    case 'retry':
      return claimant
        ? 'Verification was unsuccessful. You have one attempt left.'
        : undefined;
    case 'verified':
      return claimant
        ? 'Ownership verified. Your handover code is ready.'
        : 'Ownership verified. Ask the claimant for their handover code at pickup.';
    case 'review':
      return 'Your case needs manual review.';
    case 'review_approved':
      return claimant
        ? 'Manual review approved. Your handover code is ready.'
        : 'Manual review approved. You can complete the handover.';
    case 'review_rejected':
      return 'Manual review declined and the case was closed.';
    case 'returned':
      return 'The item was marked returned.';
    case 'closed':
      return 'Your case closed because an item was reserved for another match.';
    case 'intake':
      return undefined;
  }
}

export function Notifications({
  cases,
  live = true,
}: {
  cases: CaseFile[];
  live?: boolean;
}) {
  const notifications = cases
    .flatMap((match) =>
      (match.workflow?.timeline ?? []).flatMap(({ kind, at }, index) => {
        const message = notificationText(kind, match.reportType === 'lost');
        return message ? [{ message, at, key: `${match.id}-${index}` }] : [];
      }),
    )
    .sort((first, second) => second.at - first.at);
  return (
    <details className="notifications" open>
      <summary>
        <span className="notification-label">
          <i aria-hidden="true" />
          Notifications
        </span>
        <span className="notification-count">{notifications.length}</span>
      </summary>
      <div aria-live={live ? 'polite' : undefined}>
        {notifications.length ? (
          <ul>
            {notifications.slice(0, 10).map(({ key, message, at }) => (
              <li key={key}>
                {message}
                <time dateTime={new Date(at).toISOString()}>
                  {new Date(at).toLocaleString([], {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p>No notifications yet.</p>
        )}
      </div>
    </details>
  );
}
