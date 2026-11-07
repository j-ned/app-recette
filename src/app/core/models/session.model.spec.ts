import { aSessionBody } from '../../features/auth/testing/session-body.builder';
import { GetSessionResponseSchema } from './session.model';

const withoutImage = (body: object): unknown =>
  JSON.parse(JSON.stringify(body, (key, value: unknown) => (key === 'image' ? undefined : value)));

describe('GetSessionResponseSchema (session servie par l’API d’authentification)', () => {
  it('normalise à null une image absente de la réponse', () => {
    const session = GetSessionResponseSchema.parse(withoutImage(aSessionBody()));

    expect(session?.user.image).toBeNull();
  });
});
