import assert from 'node:assert/strict';
import { test } from 'vitest';

import { createIntakeAgent } from '../agents/intake.js';
import type { ReportInput } from '../domain/reports.js';

const input: ReportInput = {
  submissionId: 'c09b8792-6489-4509-a2fe-72330572f0e0',
  type: 'found',
  description: 'A blue umbrella',
  location: 'Library',
  occurredAt: '2026-12-08T12:00:00.000Z',
  photo: { mimeType: 'image/png', data: 'AA==' },
};
const details = {
  category: 'umbrella',
  colour: 'Blue',
  brand: null,
  publicDetails: ['Wooden handle'],
  privateDetails: ['Initials under handle'],
};

test('validates extracted fields and creates exactly one image and text embedding', async () => {
  const calls: string[] = [];
  const intake = createIntakeAgent(
    async (model, method, payload) => {
      calls.push(`${model}:${method}`);
      assert.match(JSON.stringify(payload), /inlineData/);
      if (method === 'generateContent') {
        return {
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  { text: 'Hidden reasoning', thought: true },
                  { text: JSON.stringify(details) },
                ],
              },
            },
          ],
        };
      }

      const body = JSON.stringify(payload);
      assert.match(body, /blue umbrella/);
      assert.match(body, /Wooden handle/);
      assert.doesNotMatch(body, /Initials under handle/);
      return { embedding: { values: Array<number>(768).fill(0.5) } };
    },
    'configured-generation',
    'configured-embedding',
  );

  const result = await intake(input);
  assert.deepEqual(result.details, details);
  assert.equal(result.embedding.length, 768);
  assert.deepEqual(calls, [
    'configured-generation:generateContent',
    'configured-embedding:embedContent',
  ]);
});

test('invalid extracted JSON stops intake before creating an embedding', async () => {
  const intake = createIntakeAgent(
    async (_model, method) => {
      assert.equal(method, 'generateContent');
      return {
        candidates: [
          {
            finishReason: 'STOP',
            content: { parts: [{ text: '{"category":"invalid"}' }] },
          },
        ],
      };
    },
    'configured-generation',
    'configured-embedding',
  );
  await assert.rejects(intake(input), { name: 'ZodError' });
});

test('forwards structured privateClues and guarantees selected absentFeature stays private', async () => {
  const intake = createIntakeAgent(
    async (_model, method, payload) => {
      const body = JSON.stringify(payload);
      if (method === 'generateContent') {
        assert.match(body, /Tag reads MK/);
        assert.match(body, /combination lock/);
        return {
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      category: 'bag',
                      colour: 'Navy',
                      brand: null,
                      publicDetails: ['Two straps'],
                      privateDetails: ['Tag reads MK', 'Orange keyring'],
                    }),
                  },
                ],
              },
            },
          ],
        };
      }
      assert.doesNotMatch(body, /Tag reads MK|combination lock/);
      return { embedding: { values: Array<number>(768).fill(0.5) } };
    },
    'configured-generation',
    'configured-embedding',
  );

  const result = await intake({
    ...input,
    privateClues: ['Tag reads MK', 'Orange keyring inside'],
    absentFeature: 'combination lock',
  });
  assert.deepEqual(result.details.privateDetails, [
    'Tag reads MK',
    'Orange keyring',
    'Absent: combination lock',
  ]);
});
