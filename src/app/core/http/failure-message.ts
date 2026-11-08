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
      return problemDetail(cause) ?? 'La demande a été refusée par le serveur.';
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

function problemDetail(cause: unknown): string | undefined {
  return cause instanceof HttpErrorResponse
    ? ProblemDetailSchema.safeParse(cause.error).data?.detail
    : undefined;
}

function secondsLabel(seconds: number): string {
  return seconds > 1 ? `${String(seconds)} secondes` : `${String(seconds)} seconde`;
}
