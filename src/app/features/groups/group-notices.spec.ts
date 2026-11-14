import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { failureNotice } from '../../core/http/failure-message';
import { groupFailureNotice } from './group-notices';

const problem = (status: number, code?: string): HttpErrorResponse =>
  new HttpErrorResponse({
    status,
    error: { type: 'about:blank', title: 'Refus', status, ...(code === undefined ? {} : { code }) },
    headers: new HttpHeaders(),
  });

describe('groupFailureNotice (échec d’une action de groupe)', () => {
  it('explique le refus d’un 11ᵉ groupe', () => {
    expect(groupFailureNotice(problem(409, 'GROUP_QUOTA_REACHED'))).toEqual({
      kind: 'warning',
      text: 'Vous faites déjà partie de 10 groupes.',
    });
  });

  it('explique une action réservée à la propriétaire du groupe', () => {
    expect(groupFailureNotice(problem(403, 'GROUP_OWNER_ONLY'))).toEqual({
      kind: 'warning',
      text: 'Action réservée au propriétaire du groupe.',
    });
  });

  it('explique le refus d’un groupe déjà complet', () => {
    expect(groupFailureNotice(problem(409, 'GROUP_FULL'))).toEqual({
      kind: 'warning',
      text: 'Ce groupe a atteint 30 membres.',
    });
  });

  it('explique un lien d’invitation inconnu, expiré ou révoqué', () => {
    expect(groupFailureNotice(problem(404, 'INVITATION_INVALID'))).toEqual({
      kind: 'warning',
      text: 'Ce lien d’invitation n’est plus valide. Demandez-en un nouveau.',
    });
  });

  it.each([
    ['un conflit sans code de groupe', problem(409)],
    ['un refus sans code de groupe', problem(403)],
    ['le refus de retirer la propriétaire', problem(409, 'OWNER_NOT_REMOVABLE')],
    ['un code inconnu', problem(409, 'TWO_FACTOR_NOT_ENABLED')],
    ['une panne du serveur', problem(500)],
    ['une coupure réseau', new HttpErrorResponse({ status: 0 })],
  ])('rend l’avis générique pour %s', (_case, cause) => {
    expect(groupFailureNotice(cause)).toEqual(failureNotice(cause));
  });
});
