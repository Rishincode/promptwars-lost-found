import { z } from 'zod';

const answer = z.string().trim().min(1).max(200);
export const workflowActionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('prepare') }),
  z.strictObject({
    action: z.literal('answer'),
    attempt: z.number().int().min(1).max(2),
    answers: z.tuple([answer, answer, answer]),
  }),
  z.strictObject({
    action: z.literal('return'),
    code: z.string().regex(/^\d{6}$/),
  }),
]);
