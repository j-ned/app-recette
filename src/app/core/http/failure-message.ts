import { HttpErrorResponse } from '@angular/common/http';
import { z } from 'zod';
import { toAppError } from './http-problem';

const ProblemDetailSchema = z.object({ detail: z.string().min(1) });

export function failureMessage(cause: unknown): string {
  const error = toAppError(cause);
  switch (error.kind) {
    case 'unauthenticated':
      return 'Votre session a expiré. Connectez-vous pour continuer.';
    case 'forbidden':
      return 'Cette action ne vous est pas autorisée.';
    case 'rate-limited':
      return error.retryAfterSeconds === null
        ? 'Trop de requêtes. Réessayez dans quelques instants.'
        : `Trop de requêtes. Réessayez dans ${secondsLabel(error.retryAfterSeconds)}.`;
    case 'invalid':
      return (
        photoRefusal(error.code) ??
        problemDetail(cause) ??
        'La demande a été refusée par le serveur.'
      );
    case 'not-found':
      return 'La recette demandée est introuvable.';
    case 'conflict':
      return 'La demande est en conflit avec l’état actuel. Rechargez la page.';
    case 'network':
      return 'Connexion au serveur impossible. Vérifiez votre réseau.';
    case 'server':
      return 'Le service est indisponible. Réessayez plus tard.';
  }
}

const PHOTO_REFUSALS: ReadonlyMap<string, string> = new Map([
  ['IMAGE_TOO_LARGE', 'La photo reçue ne correspond pas à celle envoyée.'],
  ['IMAGE_REJECTED', 'La photo a été refusée : ce n’est pas une image JPEG ou WebP valide.'],
  ['UPLOAD_NOT_FOUND', 'La photo envoyée n’est plus disponible. Envoyez-la à nouveau.'],
  ['UPLOAD_INCOMPLETE', 'La photo n’a pas fini d’arriver. Réessayez dans un instant.'],
]);

function photoRefusal(code: string | undefined): string | undefined {
  return code === undefined ? undefined : PHOTO_REFUSALS.get(code);
}

function problemDetail(cause: unknown): string | undefined {
  return cause instanceof HttpErrorResponse
    ? ProblemDetailSchema.safeParse(cause.error).data?.detail
    : undefined;
}

function secondsLabel(seconds: number): string {
  return seconds > 1 ? `${String(seconds)} secondes` : `${String(seconds)} seconde`;
}
