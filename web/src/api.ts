import { initializeApp } from '@firebase/app';
import {
  browserLocalPersistence,
  initializeAuth,
  signInAnonymously,
} from '@firebase/auth';
import type { Auth, User } from '@firebase/auth';

import type {
  CasePage,
  ReportReceipt,
  ReportSubmission,
} from '../../domain/contracts.js';
import type { DemoCase, WorkflowAction } from '../../domain/workflow.js';
import type { ReviewDecision, ReviewPage } from '../../domain/admin.js';

let authPromise: Promise<Auth> | undefined;
let signInPromise: Promise<User> | undefined;
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const data: { error?: string } | undefined = await response
      .json()
      .catch(() => undefined);
    throw new ApiError(
      typeof data?.error === 'string'
        ? data.error
        : 'The service could not finish this request. Try again shortly.',
      response.status,
    );
  }
  return response.json() as Promise<T>;
}

function getAuth() {
  authPromise ??= fetch('/api/config')
    .then(
      readResponse<{
        apiKey: string;
        appId: string;
        authDomain: string;
        projectId: string;
      }>,
    )
    .then(async (config) => {
      const auth = initializeAuth(initializeApp(config), {
        persistence: browserLocalPersistence,
      });
      await auth.authStateReady();
      return auth;
    })
    .catch((error: unknown) => {
      authPromise = undefined;
      if (error instanceof ApiError) throw error;
      throw new Error(
        'Could not initialize your browser session. Reload and try again.',
      );
    });
  return authPromise;
}

async function ensureUser() {
  const auth = await getAuth();
  if (!auth.currentUser) {
    signInPromise ??= signInAnonymously(auth)
      .then(({ user }) => user)
      .catch(() => {
        throw new Error('Could not start a session. Reload and try again.');
      })
      .finally(() => {
        signInPromise = undefined;
      });
  }
  const user = auth.currentUser ?? (await signInPromise);
  if (!user)
    throw new Error('Could not start a session. Reload and try again.');
  return user;
}

async function authorization(user: User, forceRefresh = false) {
  try {
    return `Bearer ${await user.getIdToken(forceRefresh)}`;
  } catch {
    throw new Error(
      'Your session could not be refreshed. Reload and try again.',
    );
  }
}

export async function submitReport(
  report: Omit<ReportSubmission, 'photo'>,
  photo?: File,
) {
  const user = await ensureUser();
  const headers = new Headers({ Authorization: await authorization(user) });
  let body: string | FormData = JSON.stringify(report);
  if (photo) {
    const upload = new FormData();
    upload.append('report', body);
    upload.append('photo', photo);
    body = upload;
  } else {
    headers.set('Content-Type', 'application/json');
  }

  return readResponse<ReportReceipt>(
    await fetch('/api/reports', {
      method: 'POST',
      headers,
      body,
    }),
  );
}

export async function adminSession() {
  return ensureUser();
}

export async function unlockReview(user: User, pin: string) {
  return readResponse<{ token: string; expiresAt: number }>(
    await fetch('/api/admin/unlock', {
      method: 'POST',
      headers: {
        Authorization: await authorization(user, true),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pin }),
    }),
  );
}

export async function listReviews(user: User, token: string, before?: string) {
  return readResponse<ReviewPage>(
    await fetch(
      '/api/admin/reviews' +
        (before ? '?before=' + encodeURIComponent(before) : ''),
      {
        headers: {
          Authorization: await authorization(user),
          'X-Admin-Unlock': token,
        },
      },
    ),
  );
}

export async function decideReview(
  user: User,
  token: string,
  id: string,
  decision: ReviewDecision,
) {
  const response = await fetch('/api/admin/reviews/' + encodeURIComponent(id), {
    method: 'POST',
    headers: {
      Authorization: await authorization(user),
      'X-Admin-Unlock': token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(decision),
  });
  if (!response.ok) await readResponse(response);
}

export async function listCases(before?: string, signal?: AbortSignal) {
  const { currentUser } = await getAuth();
  if (!currentUser) return { cases: [], nextCursor: null };

  return readResponse<CasePage>(
    await fetch(
      before ? '/api/cases?before=' + encodeURIComponent(before) : '/api/cases',
      {
        headers: { Authorization: await authorization(currentUser) },
        signal: signal ?? null,
      },
    ),
  );
}

export async function actOnCase(id: string, action: WorkflowAction) {
  const { currentUser } = await getAuth();
  if (!currentUser) throw new Error('Reload to restore your session.');
  const response = await fetch(`/api/cases/${encodeURIComponent(id)}/actions`, {
    method: 'POST',
    headers: {
      Authorization: await authorization(currentUser),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(action),
  });
  if (!response.ok) await readResponse(response);
}

export async function startDemo() {
  return readResponse<DemoCase>(await fetch('/api/demo', { method: 'POST' }));
}

export async function actOnDemo(
  id: string,
  role: 'lost' | 'found',
  action: WorkflowAction,
) {
  return readResponse<DemoCase>(
    await fetch(`/api/demo/${encodeURIComponent(id)}/actions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, request: action }),
    }),
  );
}
