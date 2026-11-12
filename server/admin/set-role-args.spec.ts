import { describe, expect, it } from 'vitest';
import { parseSetRoleArgs } from './set-role-args.js';

describe('parseSetRoleArgs', () => {
  it('accepte email, rôle et confirmation identique, email normalisé', () => {
    expect(
      parseSetRoleArgs([
        '--email',
        ' Ana@Famille.example ',
        '--role',
        'admin',
        '--confirm',
        'ana@famille.EXAMPLE',
      ]),
    ).toEqual({ kind: 'valid', email: 'ana@famille.example', role: 'admin' });
  });

  it('accepte la rétrogradation en user', () => {
    expect(
      parseSetRoleArgs([
        '--email',
        'ana@famille.example',
        '--role',
        'user',
        '--confirm',
        'ana@famille.example',
      ]),
    ).toEqual({ kind: 'valid', email: 'ana@famille.example', role: 'user' });
  });

  it.each([
    [
      'une confirmation différente de l’email',
      ['--email', 'ana@famille.example', '--role', 'admin', '--confirm', 'bob@famille.example'],
    ],
    ['une confirmation absente', ['--email', 'ana@famille.example', '--role', 'admin']],
    [
      'un rôle hors de user et admin',
      ['--email', 'ana@famille.example', '--role', 'owner', '--confirm', 'ana@famille.example'],
    ],
    ['un rôle absent', ['--email', 'ana@famille.example', '--confirm', 'ana@famille.example']],
    [
      'un email invalide',
      ['--email', 'pas-un-email', '--role', 'admin', '--confirm', 'pas-un-email'],
    ],
    ['un email absent', ['--role', 'admin', '--confirm', 'ana@famille.example']],
    [
      'une option inconnue',
      [
        '--email',
        'ana@famille.example',
        '--role',
        'admin',
        '--confirm',
        'ana@famille.example',
        '--force',
      ],
    ],
  ])('refuse %s', (_label, argv) => {
    expect(parseSetRoleArgs(argv)).toMatchObject({ kind: 'refused' });
  });
});
