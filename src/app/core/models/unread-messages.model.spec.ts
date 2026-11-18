import { UNREAD_CAP, UnreadCountSchema } from './unread-messages.model';

describe('UnreadCountSchema (compte des non-lus)', () => {
  it('plafonne le compte affiché à 99', () => {
    expect(UNREAD_CAP).toBe(99);
  });

  it.each([[{ count: 0, more: false }], [{ count: 99, more: true }]])('accepte %o', (unread) => {
    expect(UnreadCountSchema.parse(unread)).toEqual(unread);
  });

  it.each([
    ['un compte de 100', { count: 100, more: true }],
    ['un compte négatif', { count: -1, more: false }],
    ['un compte décimal', { count: 2.5, more: false }],
    ['sans indicateur de dépassement', { count: 3 }],
  ])('refuse %s', (_case, unread) => {
    expect(UnreadCountSchema.safeParse(unread).success).toBe(false);
  });
});
