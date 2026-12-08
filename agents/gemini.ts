import { z } from 'zod';

const generationResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        finishReason: z.literal('STOP'),
        content: z.object({
          parts: z.array(
            z.object({
              text: z.string().optional(),
              thought: z.boolean().optional(),
            }),
          ),
        }),
      }),
    )
    .min(1),
});

export function parseGeminiJson(result: unknown): unknown {
  const generation = generationResponseSchema.parse(result);
  const text = generation.candidates[0]!.content.parts.filter(
    (part) => !part.thought,
  )
    .map((part) => part.text ?? '')
    .join('');
  return JSON.parse(text);
}
