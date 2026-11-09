import type { HttpRequest } from '@angular/common/http';
import {
  CreateUploadSchema,
  type UploadTicket,
  UploadTicketSchema,
} from '../../../core/models/upload.model';

export const AVAILABILITY = { method: 'GET', url: '/api/uploads/availability' };
export const REQUEST_TICKET = { method: 'POST', url: '/api/uploads' };

export const uploadIdOf = (n: number): string =>
  `0b9c6c1e-3f0a-4c5e-9a1b-${String(n).padStart(12, '0')}`;

export const anUploadTicket = (n = 1, overrides: Partial<UploadTicket> = {}): UploadTicket => {
  const id = uploadIdOf(n);
  return UploadTicketSchema.parse({
    id,
    uploadUrl: `https://4fa4d17032737c20927372c0811fa55e.r2.cloudflarestorage.com/recetteflix-img/tmp/${id}?X-Amz-Expires=300&X-Amz-Signature=f7f29dad`,
    headers: { 'content-type': 'image/webp', 'if-none-match': '*' },
    publicUrl: `https://recetteflix.test/photos/recipes/${id}.webp`,
    expiresAt: '2026-11-09T12:05:00.000Z',
    ...overrides,
  });
};

export const toR2 =
  (ticket: UploadTicket) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'PUT' && req.url === ticket.uploadUrl;

export const anyPutToR2 = (req: HttpRequest<unknown>): boolean => req.method === 'PUT';

export const announcedSize = (req: HttpRequest<unknown>): number =>
  CreateUploadSchema.parse(req.body).size;
