import { aSessionBody } from '../../features/auth/testing/session-body.builder';
import { GetSessionResponseSchema } from './session.model';

const withoutImage = (body: object): unknown =>
  JSON.parse(JSON.stringify(body, (key, value: unknown) => (key === 'image' ? undefined : value)));

const withoutRole = (body: object): unknown =>
  JSON.parse(JSON.stringify(body, (key, value: unknown) => (key === 'role' ? undefined : value)));

describe('GetSessionResponseSchema (session servie par l’API d’authentification)', () => {
  it('normalise à null une image absente de la réponse', () => {
    const session = GetSessionResponseSchema.parse(withoutImage(aSessionBody()));

    expect(session?.user.image).toBeNull();
  });

  it('refuse une session sans rôle', () => {
    expect(GetSessionResponseSchema.safeParse(withoutRole(aSessionBody())).success).toBe(false);
  });

  it.each(['user', 'admin'] as const)('accepte le rôle %s', (role) => {
    const session = GetSessionResponseSchema.parse(aSessionBody({ role }));

    expect(session).toEqual(aSessionBody({ role }));
  });

  it('refuse un rôle hors de user et admin', () => {
    const body = aSessionBody();

    expect(
      GetSessionResponseSchema.safeParse({ ...body, user: { ...body.user, role: 'owner' } })
        .success,
    ).toBe(false);
  });
});
