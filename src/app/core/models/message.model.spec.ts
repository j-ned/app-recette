import {
  ConversationRefSchema,
  MessageBodySchema,
  OpenConversationSchema,
  SendMessageSchema,
  ThreadQuerySchema,
} from './message.model';

const issuesOf = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((issue) => issue.message) ?? [];

describe('MessageBodySchema (texte d’un message)', () => {
  it('retire les espaces autour et garde les retours à la ligne', () => {
    expect(MessageBodySchema.parse('  Ligne 1\nLigne 2 ')).toBe('Ligne 1\nLigne 2');
  });

  it('accepte 1 000 caractères', () => {
    expect(MessageBodySchema.parse('é'.repeat(1000))).toBe('é'.repeat(1000));
  });

  it.each([
    ['vide', '', 'Écrivez votre message.'],
    ['fait d’espaces seuls', ' \n  ', 'Écrivez votre message.'],
    ['de 1 001 caractères', 'é'.repeat(1001), 'Le message ne doit pas dépasser 1 000 caractères.'],
    [
      'de 501 émojis, compté en unités UTF-16',
      '😀'.repeat(501),
      'Le message ne doit pas dépasser 1 000 caractères.',
    ],
  ])('refuse un texte %s', (_case, body, message) => {
    expect(issuesOf(MessageBodySchema.safeParse(body))).toEqual([message]);
  });

  it('refuse le caractère NUL', () => {
    expect(MessageBodySchema.safeParse('Bon\u0000jour').success).toBe(false);
  });
});

describe('SendMessageSchema (envoi)', () => {
  it('ne cite aucune recette par défaut', () => {
    expect(SendMessageSchema.parse({ body: 'Bonjour' })).toEqual({
      body: 'Bonjour',
      recipeId: null,
    });
  });

  it('ignore un expéditeur fourni par le corps', () => {
    expect(SendMessageSchema.parse({ body: 'Bonjour', senderId: 'user-bob' })).toEqual({
      body: 'Bonjour',
      recipeId: null,
    });
  });
});

describe('OpenConversationSchema (ouverture)', () => {
  it('accepte un destinataire de 128 caractères', () => {
    expect(OpenConversationSchema.parse({ recipientId: 'u'.repeat(128) })).toEqual({
      recipientId: 'u'.repeat(128),
    });
  });

  it.each([
    ['vide', ''],
    ['de 129 caractères', 'u'.repeat(129)],
  ])('refuse un destinataire %s', (_case, recipientId) => {
    expect(OpenConversationSchema.safeParse({ recipientId }).success).toBe(false);
  });
});

describe('ConversationRefSchema (conversation ouverte)', () => {
  it('accepte un identifiant UUID et refuse un autre format', () => {
    const id = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';

    expect(ConversationRefSchema.parse({ id })).toEqual({ id });
    expect(ConversationRefSchema.safeParse({ id: 'pas-un-uuid' }).success).toBe(false);
  });
});

describe('ThreadQuerySchema (page du fil)', () => {
  it('rend 30 messages par défaut', () => {
    expect(ThreadQuerySchema.parse({})).toEqual({ limit: 30 });
  });

  it('lit la limite et le curseur de la requête', () => {
    expect(ThreadQuerySchema.parse({ limit: '50', cursor: 'abc' })).toEqual({
      limit: 50,
      cursor: 'abc',
    });
  });

  it.each([
    ['une limite nulle', { limit: '0' }],
    ['une limite de 51', { limit: '51' }],
    ['un curseur vide', { cursor: '' }],
    ['un curseur de 201 caractères', { cursor: 'a'.repeat(201) }],
  ])('refuse %s', (_case, query) => {
    expect(ThreadQuerySchema.safeParse(query).success).toBe(false);
  });
});
