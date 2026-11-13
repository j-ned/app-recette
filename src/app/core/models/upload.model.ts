import * as z from 'zod';

export const UploadPurposeSchema = z.enum(['recipe', 'avatar']);

export const UploadContentTypeSchema = z.enum(['image/webp', 'image/jpeg']);

export const UPLOAD_LIMITS = {
  recipe: { maxBytes: 1_572_864, edge: 1600 },
  avatar: { maxBytes: 262_144, edge: 512 },
} as const;

export const CreateUploadSchema = z
  .strictObject({
    purpose: UploadPurposeSchema,
    contentType: UploadContentTypeSchema,
    size: z.number().int().positive(),
  })
  .superRefine(({ purpose, size }, ctx) => {
    const { maxBytes } = UPLOAD_LIMITS[purpose];
    if (size > maxBytes) {
      ctx.addIssue({
        code: 'too_big',
        origin: 'number',
        maximum: maxBytes,
        inclusive: true,
        path: ['size'],
        message: `Photo trop lourde (au plus ${maxBytes} octets)`,
      });
    }
  });

export const UploadTicketSchema = z.object({
  id: z.uuid(),
  uploadUrl: z.url({ protocol: /^https$/ }),
  headers: z.strictObject({
    'content-type': UploadContentTypeSchema,
    'if-none-match': z.literal('*'),
  }),
  publicUrl: z.url(),
  expiresAt: z.iso.datetime(),
});

export const UploadAvailabilitySchema = z.object({ enabled: z.boolean() });

export const SetAvatarSchema = z.strictObject({ uploadId: z.uuid() });

export type UploadPurpose = z.infer<typeof UploadPurposeSchema>;
export type UploadContentType = z.infer<typeof UploadContentTypeSchema>;
export type CreateUploadInput = z.infer<typeof CreateUploadSchema>;
export type UploadTicket = z.infer<typeof UploadTicketSchema>;
export type UploadAvailability = z.infer<typeof UploadAvailabilitySchema>;
export type SetAvatarInput = z.infer<typeof SetAvatarSchema>;
