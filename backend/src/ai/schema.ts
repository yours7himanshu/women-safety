import { z } from 'zod';

export const citationSchema = z.strictObject({
  title: z.string().min(1).max(150),
  source: z.union([z.literal('/emergency'), z.url({ protocol: /^https$/ })]),
  verifiedDate: z.iso.date(),
});

const fields = {
  answer: z.string().min(1).max(1600),
  citations: z.array(citationSchema).max(3),
};

export const guideResponseSchema = z.discriminatedUnion('urgency', [
  z.strictObject({
    ...fields, urgency: z.literal('INFORMATION'), refused: z.boolean(),
    suggestedAction: z.enum(['VIEW_SOURCE', 'REPHRASE_OR_VIEW_RESOURCES']),
  }),
  z.strictObject({
    ...fields, urgency: z.literal('EMERGENCY'), refused: z.literal(false),
    suggestedAction: z.literal('DIAL_112_AND_SOS'),
    action: z.literal('DIAL_112_AND_SOS'),
  }),
]);

export type GuideResponse = z.infer<typeof guideResponseSchema>;
export type Citation = z.infer<typeof citationSchema>;
