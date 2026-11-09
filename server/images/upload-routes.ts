import { Hono, type MiddlewareHandler } from 'hono';
import {
  CreateUploadSchema,
  type UploadAvailability,
} from '../../src/app/core/models/upload.model.js';
import type { AuthService } from '../auth/auth-service.js';
import { requireUser } from '../auth/session.js';
import { jsonBodyMatching } from '../json-body.js';
import { problem } from '../problem.js';
import type { PhotoLibrary } from './photo-library.js';

interface UploadRoutesDeps {
  readonly auth: AuthService;
  readonly photos: PhotoLibrary | undefined;
  readonly uploadLimit: MiddlewareHandler;
}

export function uploadRoutes({ auth, photos, uploadLimit }: UploadRoutesDeps) {
  return new Hono()
    .get('/availability', (c) =>
      c.json({ enabled: photos !== undefined } satisfies UploadAvailability),
    )
    .post('/', uploadLimit, requireUser(auth), jsonBodyMatching(CreateUploadSchema), async (c) => {
      if (!photos) {
        return problem(c, {
          title: 'Envoi de photo indisponible',
          status: 503,
          code: 'UPLOADS_UNAVAILABLE',
        });
      }
      const result = await photos.issueTicket(c.var.viewer.id, c.var.jsonBody);
      switch (result.kind) {
        case 'issued':
          return c.json(result.ticket, 201);
        case 'too-many-pending':
          return problem(c, {
            title: 'Trop d’envois de photo en attente',
            status: 429,
            code: 'TOO_MANY_PENDING_UPLOADS',
          });
      }
    });
}
