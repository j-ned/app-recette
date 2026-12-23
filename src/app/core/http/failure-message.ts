import { HttpErrorResponse } from '@angular/common/http';
import * as z from 'zod';
import type { NoticeMessage } from '../notifications/notice';
import { toAppError } from './http-problem';

const ProblemDetailSchema = z.object({ detail: z.string().min(1) });

export function failureNotice(cause: unknown): NoticeMessage {
  const error = toAppError(cause);
  switch (error.kind) {
    case 'unauthenticated':
      return warning('Votre session a expiré. Connectez-vous pour continuer.');
    case 'forbidden':
      return failure('Cette action ne vous est pas autorisée.');
    case 'rate-limited':
      return (
        codedRefusal(error.code) ??
        warning(
          error.retryAfterSeconds === null
            ? 'Trop de requêtes. Réessayez dans quelques instants.'
            : `Trop de requêtes. Réessayez dans ${secondsLabel(error.retryAfterSeconds)}.`,
        )
      );
    case 'invalid':
      return (
        codedRefusal(error.code) ??
        problemDetail(cause) ??
        failure('La demande a été refusée par le serveur.')
      );
    case 'not-found':
      return failure('La recette demandée est introuvable.');
    case 'conflict':
      return warning('La demande est en conflit avec l’état actuel. Rechargez la page.');
    case 'network':
      return failure('Connexion au serveur impossible. Vérifiez votre réseau.');
    case 'server':
      return (
        codedRefusal(error.code) ?? failure('Le service est indisponible. Réessayez plus tard.')
      );
  }
}

export const failureMessage = (cause: unknown): string => failureNotice(cause).text;

const warning = (text: string): NoticeMessage => ({ kind: 'warning', text });
const failure = (text: string): NoticeMessage => ({ kind: 'error', text });

const CODED_REFUSALS: ReadonlyMap<string, NoticeMessage> = new Map([
  ['IMAGE_TOO_LARGE', failure('La photo reçue ne correspond pas à celle envoyée.')],
  [
    'IMAGE_REJECTED',
    warning('La photo a été refusée : ce n’est pas une image JPEG ou WebP valide.'),
  ],
  ['UPLOAD_NOT_FOUND', warning('La photo envoyée n’est plus disponible. Envoyez-la à nouveau.')],
  ['UPLOAD_INCOMPLETE', warning('La photo n’a pas fini d’arriver. Réessayez dans un instant.')],
  ['IMPORT_ALREADY_RUNNING', warning('Un import est déjà en cours. Attendez qu’il se termine.')],
  ['IMPORT_SATURATED', warning('Trop d’imports en cours. Réessayez dans un instant.')],
  ['GROUP_UNAVAILABLE', failure('Ce groupe n’est plus disponible.')],
]);

function codedRefusal(code: string | undefined): NoticeMessage | undefined {
  return code === undefined ? undefined : CODED_REFUSALS.get(code);
}

function problemDetail(cause: unknown): NoticeMessage | undefined {
  if (!(cause instanceof HttpErrorResponse)) return undefined;
  const detail = ProblemDetailSchema.safeParse(cause.error).data?.detail;
  return detail === undefined ? undefined : warning(detail);
}

function secondsLabel(seconds: number): string {
  return seconds > 1 ? `${String(seconds)} secondes` : `${String(seconds)} seconde`;
}
