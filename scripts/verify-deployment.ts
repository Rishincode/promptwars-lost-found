import { pathToFileURL } from 'node:url';
import { z } from 'zod';

const demoSchema = z.object({
  id: z.uuidv4(),
  claimant: z.object({
    workflow: z.object({
      phase: z.string(),
      handoverCode: z
        .string()
        .regex(/^\d{6}$/)
        .optional(),
    }),
  }),
  finder: z.object({
    workflow: z.object({
      phase: z.string(),
      handoverCode: z.string().optional(),
    }),
  }),
});

function expect(condition: unknown, failure: string): asserts condition {
  if (!condition) throw new Error(failure);
}

function deploymentOrigin(value: string): string {
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  expect(
    url.protocol === 'https:' || (loopback && url.protocol === 'http:'),
    'Use HTTPS for a hosted deployment or HTTP on loopback.',
  );
  expect(
    !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname === '/',
    'Use the service origin without credentials, a path, or query parameters.',
  );
  return url.origin;
}

export async function verifyDeployment(
  value: string,
  live = false,
  fetcher = fetch,
) {
  const origin = deploymentOrigin(value);
  const cookies = new Map<string, string>();
  const checks: string[] = [];

  async function app(
    path: string,
    status: number,
    body?: object,
    token?: string,
  ) {
    const headers = new Headers();
    if (body) headers.set('Content-Type', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (cookies.size) headers.set('Cookie', [...cookies.values()].join('; '));
    const response = await fetcher(origin + path, {
      method: body ? 'POST' : 'GET',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    expect(
      response.status === status,
      `${path} returned HTTP ${response.status}; expected ${status}.`,
    );
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';', 1)[0] ?? '';
      if (pair.includes('='))
        cookies.set(pair.slice(0, pair.indexOf('=')), pair);
    }
    return response;
  }

  const html = await (await app('/', 200)).text();
  const assetPath = html.match(/src="(\/assets\/[\w.-]+\.js)"/)?.[1];
  expect(assetPath, 'The HTML is missing its built JavaScript asset.');
  await (await app(assetPath, 200)).arrayBuffer();
  const health = z
    .object({ status: z.literal('ok') })
    .safeParse(await (await app('/health', 200)).json());
  expect(
    health.success,
    'The health route did not return its liveness response.',
  );
  checks.push('Page, JavaScript bundle, and health endpoint');

  const demo = demoSchema.parse(await (await app('/api/demo', 201, {})).json());
  const actions = `/api/demo/${demo.id}/actions`;
  const ready = demoSchema.parse(
    await (
      await app(actions, 200, { role: 'lost', request: { action: 'prepare' } })
    ).json(),
  );
  expect(
    ready.claimant.workflow.phase === 'verifying',
    'The sample case did not enter verification.',
  );
  const verified = demoSchema.parse(
    await (
      await app(actions, 200, {
        role: 'lost',
        request: {
          action: 'answer',
          attempt: 1,
          answers: ['MK', 'Not present', 'orange keyring'],
        },
      })
    ).json(),
  );
  const code = verified.claimant.workflow.handoverCode;
  expect(
    verified.claimant.workflow.phase === 'verified' &&
      code &&
      !verified.finder.workflow.handoverCode,
    'The sample handover code was unavailable or visible to the finder.',
  );
  const handover = { role: 'found', request: { action: 'return', code } };
  const returned = demoSchema.parse(
    await (await app(actions, 200, handover)).json(),
  );
  expect(
    returned.finder.workflow.phase === 'returned' &&
      !returned.claimant.workflow.handoverCode,
    'The sample return did not consume the code.',
  );
  await (await app(actions, 409, handover)).arrayBuffer();
  checks.push('Sample verification, handover, and code replay rejection');

  if (!live) return checks;

  const config = z
    .object({ apiKey: z.string().min(1) })
    .parse(await (await app('/api/config', 200)).json());
  await (await app('/api/cases', 401)).arrayBuffer();

  async function firebase(action: 'signUp' | 'delete', body: object) {
    const endpoint = new URL(
      `https://identitytoolkit.googleapis.com/v1/accounts:${action}`,
    );
    endpoint.searchParams.set('key', config.apiKey);
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    expect(
      response.ok,
      `Firebase accounts:${action} returned HTTP ${response.status}.`,
    );
    return response.json();
  }

  const { idToken } = z
    .object({ idToken: z.string().min(1) })
    .parse(await firebase('signUp', { returnSecureToken: true }));
  try {
    const cases = z
      .object({ cases: z.array(z.unknown()).length(0) })
      .safeParse(
        await (await app('/api/cases', 200, undefined, idToken)).json(),
      );
    expect(
      cases.success,
      'The temporary Firebase user should have an empty Firestore-backed case list.',
    );
    await (
      await app('/api/admin/reviews', 403, undefined, idToken)
    ).arrayBuffer();
    checks.push(
      'Firebase anonymous sign-in, Firestore-backed case list, and admin access denial',
    );
  } finally {
    await firebase('delete', { idToken });
  }

  return checks;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [origin, mode, extra] = process.argv.slice(2);
  if (!origin || (mode && mode !== '--live') || extra) {
    console.error(
      'Usage: npm run verify:deployment -- <service-origin> [--live]',
    );
    process.exitCode = 1;
  } else {
    try {
      for (const check of await verifyDeployment(origin, mode === '--live'))
        console.log(`PASS  ${check}`);
    } catch (error) {
      console.error(
        error instanceof z.ZodError
          ? 'The deployment returned an unexpected response.'
          : error instanceof Error
            ? error.message
            : 'The deployment check failed.',
      );
      process.exitCode = 1;
    }
  }
}
