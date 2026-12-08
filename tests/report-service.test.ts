import type { Bucket } from '@google-cloud/storage';
import { expect, test, vi } from 'vitest';
import { createIntakeAgent } from '../agents/intake.js';
import { createHandoverAgent } from '../agents/handover.js';
import type { ReportInput } from '../domain/reports.js';
import { createReportService } from '../services/reports.js';
import { createCaseService } from '../services/workflow.js';
import { firestoreFixture } from './firestore-fixture.js';

const input: ReportInput = {
  submissionId: 'c09b8792-6489-4509-a2fe-72330572f0e0',
  type: 'lost',
  description: 'A blue bag',
  location: 'Library',
  occurredAt: '2026-12-08T12:00:00.000Z',
};
const geminiResult = {
  candidates: [
    {
      finishReason: 'STOP',
      content: {
        parts: [
          {
            text: JSON.stringify({
              category: 'bag',
              colour: 'Blue',
              brand: null,
              publicDetails: [],
              privateDetails: [],
            }),
          },
        ],
      },
    },
  ],
};
const embeddingResult = {
  embedding: { values: Array<number>(768).fill(0.25) },
};

test('a repeated submission reuses its stored embedding and does not call Gemini after a later write failure', async () => {
  const { database, failNextQuery } = firestoreFixture();
  const vertex = vi.fn(async (_model, method) =>
    method === 'generateContent' ? geminiResult : embeddingResult,
  );
  const service = createReportService(
    database,
    {} as Bucket,
    createIntakeAgent(vertex, 'fixture-generation', 'fixture-embedding'),
  );
  failNextQuery();
  await expect(service.submitReport('owner', input, undefined)).rejects.toThrow(
    'mock query failure',
  );
  const receipt = await service.submitReport('owner', input, undefined);
  expect(await service.submitReport('owner', input, undefined)).toEqual(
    receipt,
  );
  expect(vertex).toHaveBeenCalledTimes(2);
  await expect(
    service.submitReport(
      'owner',
      { ...input, description: 'changed' },
      undefined,
    ),
  ).rejects.toMatchObject({ status: 409 });
});

test('a duplicate concurrent intake never starts a second provider call', async () => {
  const { database } = firestoreFixture();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const vertex = vi.fn(async (_model, method) => {
    if (method === 'generateContent') {
      await gate;
      return geminiResult;
    }
    return embeddingResult;
  });
  const service = createReportService(
    database,
    {} as Bucket,
    createIntakeAgent(vertex, 'fixture-generation', 'fixture-embedding'),
  );
  const first = service.submitReport('owner', input, undefined);
  try {
    await expect(
      service.submitReport('owner', input, undefined),
    ).rejects.toMatchObject({ status: 409 });
  } finally {
    release();
  }
  await first;
  expect(vertex).toHaveBeenCalledTimes(2);
});

test('workflow checks both linked record owners before giving Gemini found-item facts', async () => {
  const { database } = firestoreFixture({
    'cases/fixture': {
      lostId: 'lost',
      foundId: 'found',
      lostOwnerId: 'claimant',
      participantIds: ['claimant', 'finder'],
      createdAt: 100,
    },
    'reports/lost': { ownerId: 'claimant', type: 'lost', status: 'open' },
    'reports/found': {
      ownerId: 'other',
      type: 'found',
      status: 'open',
      privateDetails: ['internal only'],
    },
  });
  const prepare = vi.fn();
  const act = createCaseService(
    database,
    prepare,
    createHandoverAgent(Buffer.alloc(32)),
  );
  await expect(
    act('fixture', 'outsider', { action: 'prepare' }),
  ).rejects.toMatchObject({ status: 404 });
  await expect(
    act('fixture', 'finder', { action: 'prepare' }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    act('fixture', 'claimant', { action: 'prepare' }),
  ).rejects.toMatchObject({ status: 404 });
  expect(prepare).not.toHaveBeenCalled();
});
