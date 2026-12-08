import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const firebaseAppMock = {
  initializeApp: vi.fn((config: unknown) => ({ config })),
};

const authState = {
  currentUser: null as {
    uid: string;
    getIdToken: (force?: boolean) => Promise<string>;
  } | null,
  authStateReady: vi.fn(async () => undefined),
};

const firebaseAuthMock = {
  browserLocalPersistence: { type: 'LOCAL' },
  initializeAuth: vi.fn(() => authState),
  signInAnonymously: vi.fn(async () => {
    const user = {
      uid: 'anon-1',
      getIdToken: vi.fn(async (force?: boolean) =>
        force ? 'fresh-token' : 'id-token',
      ),
    };
    authState.currentUser = user;
    return { user };
  }),
};

vi.mock('@firebase/app', () => firebaseAppMock);
vi.mock('@firebase/auth', () => firebaseAuthMock);

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('web api client', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    authState.currentUser = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('initializes Firebase auth once, signs in anonymously, and submits JSON or multipart reports', async () => {
    const fetchMock = vi.fn<
      (url: string, init?: RequestInit) => Promise<Response>
    >(async (url) => {
      if (url === '/api/config') {
        return jsonResponse({
          apiKey: 'key',
          appId: 'app',
          authDomain: 'auth.example',
          projectId: 'proj',
        });
      }
      return jsonResponse({ reportId: 'r-1', matchCount: 1 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const api = await import('../web/src/api.js');
    const report = {
      submissionId: 'sub-1',
      type: 'lost' as const,
      description: 'Navy backpack',
      location: 'Library',
      occurredAt: '2026-12-08T10:00:00.000Z',
    };

    const receipt = await api.submitReport(report);
    expect(receipt).toEqual({ reportId: 'r-1', matchCount: 1 });
    expect(firebaseAppMock.initializeApp).toHaveBeenCalledTimes(1);
    expect(firebaseAuthMock.signInAnonymously).toHaveBeenCalledTimes(1);

    const jsonCall = fetchMock.mock.calls[1] as [string, RequestInit?];
    expect(jsonCall[0]).toBe('/api/reports');
    expect(new Headers(jsonCall[1]?.headers).get('Authorization')).toBe(
      'Bearer id-token',
    );
    expect(new Headers(jsonCall[1]?.headers).get('Content-Type')).toBe(
      'application/json',
    );

    const photo = new File([new Uint8Array([1, 2, 3])], 'bag.webp', {
      type: 'image/webp',
    });
    await api.submitReport({ ...report, type: 'found' }, photo);
    const multipartCall = fetchMock.mock.calls[2] as [string, RequestInit?];
    expect(multipartCall[1]?.body).toBeInstanceOf(FormData);
    expect(
      new Headers(multipartCall[1]?.headers).get('Content-Type'),
    ).toBeNull();
  });

  test('lists cases, performs workflow actions, and runs demo endpoints', async () => {
    const fetchMock = vi.fn<
      (url: string, init?: RequestInit) => Promise<Response>
    >(async (url) => {
      if (url === '/api/config') {
        return jsonResponse({
          apiKey: 'key',
          appId: 'app',
          authDomain: 'auth.example',
          projectId: 'proj',
        });
      }
      if (url.startsWith('/api/cases?before=')) {
        return jsonResponse({ cases: [], nextCursor: null });
      }
      if (url === '/api/cases') {
        return jsonResponse({ cases: [], nextCursor: 'next-1' });
      }
      if (url === '/api/cases/case%201/actions') {
        return new Response(null, { status: 204 });
      }
      if (url === '/api/demo') {
        return jsonResponse({ id: 'demo-1' });
      }
      return jsonResponse({ id: 'demo-1', updated: true });
    });
    vi.stubGlobal('fetch', fetchMock);

    const api = await import('../web/src/api.js');

    expect(await api.listCases()).toEqual({ cases: [], nextCursor: null });
    await expect(
      api.actOnCase('case 1', { action: 'prepare' }),
    ).rejects.toThrow('Reload to restore your session.');

    const user = await api.adminSession();
    expect(user.uid).toBe('anon-1');

    expect(await api.listCases('cursor:1')).toEqual({
      cases: [],
      nextCursor: null,
    });
    await api.actOnCase('case 1', { action: 'prepare' });
    expect(await api.startDemo()).toEqual({ id: 'demo-1' });
    expect(
      await api.actOnDemo('demo-1', 'lost', { action: 'prepare' }),
    ).toEqual({ id: 'demo-1', updated: true });
  });

  test('admin endpoints pass forced token refresh and unlock headers, and propagate ApiError', async () => {
    const fetchMock = vi.fn<
      (url: string, init?: RequestInit) => Promise<Response>
    >(async (url) => {
      if (url === '/api/config') {
        return jsonResponse({
          apiKey: 'key',
          appId: 'app',
          authDomain: 'auth.example',
          projectId: 'proj',
        });
      }
      if (url === '/api/admin/unlock') {
        return jsonResponse({ token: 'unlock-tok', expiresAt: 999999 });
      }
      if (url.startsWith('/api/admin/reviews?before=')) {
        return jsonResponse({ cases: [], nextCursor: null });
      }
      if (url === '/api/admin/reviews/case-1') {
        return jsonResponse({ error: 'Reason too short.' }, 400);
      }
      return jsonResponse({}, 500);
    });
    vi.stubGlobal('fetch', fetchMock);

    const api = await import('../web/src/api.js');
    const user = await api.adminSession();

    const unlock = await api.unlockReview(user, '12345678');
    expect(unlock).toEqual({ token: 'unlock-tok', expiresAt: 999999 });
    const unlockHeaders = new Headers(fetchMock.mock.calls[1]?.[1]?.headers);
    expect(unlockHeaders.get('Authorization')).toBe('Bearer fresh-token');

    await api.listReviews(user, unlock.token, '100:abc');
    const reviewHeaders = new Headers(fetchMock.mock.calls[2]?.[1]?.headers);
    expect(reviewHeaders.get('X-Admin-Unlock')).toBe('unlock-tok');

    await expect(
      api.decideReview(user, unlock.token, 'case-1', {
        decision: 'approve',
        reason: 'Valid proof',
      }),
    ).rejects.toMatchObject({
      name: 'Error',
      status: 400,
      message: 'Reason too short.',
    });
  });

  test('handles unavailable config, non-JSON errors, and token refresh failures cleanly', async () => {
    const fetchMock = vi.fn(
      async () => new Response('bad gateway', { status: 502 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const api = await import('../web/src/api.js');
    await expect(api.startDemo()).rejects.toMatchObject({
      status: 502,
      message: 'The service could not finish this request. Try again shortly.',
    });
    await expect(api.listCases()).rejects.toMatchObject({ status: 502 });

    fetchMock.mockRejectedValueOnce(new Error('network down'));
    await expect(api.listCases()).rejects.toThrow(
      'Could not initialize your browser session. Reload and try again.',
    );

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        apiKey: 'key',
        appId: 'app',
        authDomain: 'auth.example',
        projectId: 'proj',
      }),
    );
    authState.currentUser = {
      uid: 'broken',
      getIdToken: vi.fn(async () => {
        throw new Error('expired');
      }),
    };
    await expect(api.listCases()).rejects.toThrow(
      'Your session could not be refreshed. Reload and try again.',
    );

    authState.currentUser = null;
    firebaseAuthMock.signInAnonymously.mockRejectedValueOnce(
      new Error('auth disabled'),
    );
    await expect(api.adminSession()).rejects.toThrow(
      'Could not start a session. Reload and try again.',
    );
  });
});
