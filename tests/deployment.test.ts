import { once } from 'node:events';
import { expect, test } from 'vitest';
import { verifyDeployment } from '../scripts/verify-deployment.js';
import { createApp } from '../server/app.js';

test.each([false, true])(
  'deployment check exercises the demo and cleans up its test account even on Firestore failure (%s)',
  async (fail) => {
    const calls: string[] = [];
    const server = createApp({
      firebase: {
        apiKey: 'fixture',
        appId: 'fixture',
        authDomain: 'fixture',
        projectId: 'fixture',
      },
      async verifyToken(token) {
        expect(token).toBe('fixture-id-token');
        return { uid: 'fixture-user', admin: false };
      },
      async submitReport() {
        throw new Error('Smoke check should never create live reports');
      },
      async listCases(owner) {
        expect(owner).toBe('fixture-user');
        if (fail) throw new Error('Mock Firestore outage');
        return { cases: [], nextCursor: null };
      },
    }).listen(0, '127.0.0.1');

    try {
      await once(server, 'listening');
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('Test server did not bind a port');
      const origin = `http://127.0.0.1:${address.port}`;
      const transport: typeof fetch = async (address, options) => {
        const url = new URL(String(address));
        if (url.origin === origin && url.pathname === '/') {
          return new Response(
            '<script src="/assets/index-fixture.js"></script>',
          );
        }
        if (
          url.origin === origin &&
          url.pathname === '/assets/index-fixture.js'
        )
          return new Response('fixture');
        if (url.hostname === 'identitytoolkit.googleapis.com') {
          calls.push(url.pathname);
          if (url.pathname.endsWith(':signUp'))
            return Response.json({ idToken: 'fixture-id-token' });
          expect(JSON.parse(String(options?.body))).toEqual({
            idToken: 'fixture-id-token',
          });
          return Response.json({});
        }
        return fetch(address, options);
      };
      const verification = verifyDeployment(origin, true, transport);
      if (fail)
        await expect(verification).rejects.toThrow(
          '/api/cases returned HTTP 503',
        );
      else await expect(verification).resolves.toHaveLength(3);
      expect(calls).toEqual(['/v1/accounts:signUp', '/v1/accounts:delete']);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
