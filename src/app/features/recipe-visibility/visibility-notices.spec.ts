import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { FAMILLE_MARTIN, aGroupRecipe, aPrivateRecipe } from '../recipes/testing/recipe.builder';
import { copiedNotice, visibilityFailureNotice } from './visibility-notices';

const refusal = (
  status: number,
  error: object | null = null,
  headers: Record<string, string> = {},
) => new HttpErrorResponse({ status, error, headers: new HttpHeaders(headers) });

const problem = (status: number, code?: string) => ({
  type: 'about:blank',
  title: 'Refus',
  status,
  ...(code === undefined ? {} : { code }),
});

describe('visibilityFailureNotice (échec d’un changement de visibilité)', () => {
  it('explique qu’une recette déjà partagée ne peut plus être réservée (409 RECIPE_NOT_PRIVATE)', () => {
    expect(visibilityFailureNotice(refusal(409, problem(409, 'RECIPE_NOT_PRIVATE')))).toEqual({
      kind: 'warning',
      text: 'Seule une recette privée peut être réservée à un groupe.',
    });
  });

  it('dit que le groupe n’est plus disponible (422 GROUP_UNAVAILABLE)', () => {
    expect(visibilityFailureNotice(refusal(422, problem(422, 'GROUP_UNAVAILABLE')))).toEqual({
      kind: 'error',
      text: 'Ce groupe n’est plus disponible.',
    });
  });

  it('explique que seule une recette publique se copie dans un groupe (409 RECIPE_NOT_PUBLIC)', () => {
    expect(visibilityFailureNotice(refusal(409, problem(409, 'RECIPE_NOT_PUBLIC')))).toEqual({
      kind: 'warning',
      text: 'Seule une recette publique peut être copiée dans un groupe.',
    });
  });

  it('explique qu’une recette masquée ne se copie pas (409 RECIPE_HIDDEN)', () => {
    expect(visibilityFailureNotice(refusal(409, problem(409, 'RECIPE_HIDDEN')))).toEqual({
      kind: 'warning',
      text: 'Une recette masquée ne peut pas être copiée.',
    });
  });

  it('dit que la photo est introuvable et que rien n’a été copié (422 PHOTO_UNAVAILABLE)', () => {
    expect(visibilityFailureNotice(refusal(422, problem(422, 'PHOTO_UNAVAILABLE')))).toEqual({
      kind: 'error',
      text: 'La photo de cette recette est introuvable : la copie n’a pas été faite.',
    });
  });

  it('avertit qu’une recette introuvable n’existe plus (404)', () => {
    expect(visibilityFailureNotice(refusal(404, problem(404)))).toEqual({
      kind: 'warning',
      text: 'Cette recette n’existe plus.',
    });
  });

  it.each([
    {
      label: '409 sans code de visibilité',
      cause: refusal(409, problem(409, 'AUTRE_CONFLIT')),
      notice: {
        kind: 'warning',
        text: 'La demande est en conflit avec l’état actuel. Rechargez la page.',
      },
    },
    {
      label: '401 session absente',
      cause: refusal(401, problem(401)),
      notice: { kind: 'warning', text: 'Votre session a expiré. Connectez-vous pour continuer.' },
    },
    {
      label: '403 refus',
      cause: refusal(403, problem(403)),
      notice: { kind: 'error', text: 'Cette action ne vous est pas autorisée.' },
    },
    {
      label: '429 avec Retry-After',
      cause: refusal(429, null, { 'Retry-After': '30' }),
      notice: { kind: 'warning', text: 'Trop de requêtes. Réessayez dans 30 secondes.' },
    },
    {
      label: 'panne réseau',
      cause: refusal(0),
      notice: { kind: 'error', text: 'Connexion au serveur impossible. Vérifiez votre réseau.' },
    },
    {
      label: '500 serveur',
      cause: refusal(500),
      notice: { kind: 'error', text: 'Le service est indisponible. Réessayez plus tard.' },
    },
  ])('rend le message générique d’un échec $label', ({ cause, notice }) => {
    expect(visibilityFailureNotice(cause)).toEqual(notice);
  });
});

describe('copiedNotice (copie réussie)', () => {
  it('nomme le groupe qui reçoit la copie', () => {
    expect(copiedNotice(aGroupRecipe(FAMILLE_MARTIN))).toEqual({
      kind: 'success',
      text: 'Recette copiée dans «\u00a0Famille Martin\u00a0».',
    });
  });

  it('reste générique pour une copie servie sans groupe', () => {
    expect(copiedNotice(aPrivateRecipe())).toEqual({
      kind: 'success',
      text: 'Recette copiée dans un groupe.',
    });
  });
});
