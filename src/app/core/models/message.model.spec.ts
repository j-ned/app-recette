import { aRecipe } from '../../features/recipes/testing/recipe.builder';
import {
  CitationSchema,
  ConversationListPageSchema,
  ConversationListQuerySchema,
  ConversationRefSchema,
  ConversationSummarySchema,
  MarkReadSchema,
  MessageBodySchema,
  MessageSchema,
  OpenConversationSchema,
  SendMessageSchema,
  SentMessageSchema,
  ThreadPageSchema,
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

describe('ConversationListQuerySchema (page de la liste)', () => {
  it('rend 20 conversations par défaut', () => {
    expect(ConversationListQuerySchema.parse({})).toEqual({ limit: 20 });
  });

  it('lit la limite et le curseur de la requête', () => {
    expect(ConversationListQuerySchema.parse({ limit: '50', cursor: 'abc' })).toEqual({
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
    expect(ConversationListQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe('ConversationSummarySchema (ligne de la liste)', () => {
  const summary = {
    id: '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d',
    correspondentName: 'Cléo',
    lastMessage: {
      excerpt: 'Tu viens dimanche ?',
      sentAt: '2026-11-16T09:00:30.000Z',
      fromViewer: false,
    },
    unread: true,
  };

  it('accepte une conversation, son dernier message et son état de lecture', () => {
    expect(ConversationSummarySchema.parse(summary)).toEqual(summary);
  });

  it('accepte un extrait de 120 caractères et refuse 121', () => {
    const withExcerpt = (excerpt: string) => ({
      ...summary,
      lastMessage: { ...summary.lastMessage, excerpt },
    });

    expect(ConversationSummarySchema.safeParse(withExcerpt('é'.repeat(120))).success).toBe(true);
    expect(ConversationSummarySchema.safeParse(withExcerpt('é'.repeat(121))).success).toBe(false);
  });

  it('rend une page de lignes et son curseur', () => {
    expect(ConversationListPageSchema.parse({ items: [summary], nextCursor: null })).toEqual({
      items: [summary],
      nextCursor: null,
    });
  });
});

describe('MarkReadSchema (marque de lecture)', () => {
  it('accepte un instant ISO à la milliseconde', () => {
    expect(MarkReadSchema.parse({ through: '2026-11-16T09:00:30.000Z' })).toEqual({
      through: '2026-11-16T09:00:30.000Z',
    });
  });

  it.each([
    ['sans instant', {}],
    ['qui n’est pas une date', { through: 'hier' }],
    ['sans heure', { through: '2026-11-16' }],
  ])('refuse une marque %s', (_case, body) => {
    expect(MarkReadSchema.safeParse(body).success).toBe(false);
  });
});

describe('CitationSchema (recette citée)', () => {
  it('accepte une recette lisible avec son identifiant', () => {
    expect(CitationSchema.parse({ kind: 'recipe', recipeId: 'r-1' })).toEqual({
      kind: 'recipe',
      recipeId: 'r-1',
    });
  });

  it('ne garde ni identifiant, ni titre, ni photo d’une recette indisponible', () => {
    expect(
      CitationSchema.parse({
        kind: 'unavailable',
        recipeId: 'r-1',
        title: 'Gratin secret',
        imageUrl: 'https://images.example/gratin.jpg',
      }),
    ).toEqual({ kind: 'unavailable' });
  });

  it('accepte l’absence de citation', () => {
    expect(CitationSchema.parse(null)).toBeNull();
  });

  it.each([
    ['une recette lisible sans identifiant', { kind: 'recipe' }],
    ['un genre inconnu', { kind: 'photo', recipeId: 'r-1' }],
  ])('refuse %s', (_case, citation) => {
    expect(CitationSchema.safeParse(citation).success).toBe(false);
  });
});

describe('MessageSchema (bulle)', () => {
  const message = {
    id: '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d',
    body: 'Regarde celle-ci',
    sentAt: '2026-11-17T09:00:30.000Z',
    fromViewer: true,
  };

  it('porte la citation du message', () => {
    const cited = { ...message, citation: { kind: 'recipe', recipeId: 'r-1' } };

    expect(MessageSchema.parse(cited)).toEqual(cited);
  });

  it('refuse un message sans champ de citation', () => {
    expect(MessageSchema.safeParse(message).success).toBe(false);
  });
});

describe('ThreadPageSchema et SentMessageSchema (recettes jointes)', () => {
  const item = {
    id: '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d',
    body: 'Regarde celle-ci',
    sentAt: '2026-11-17T09:00:30.000Z',
    fromViewer: true,
    citation: { kind: 'recipe', recipeId: 'r-1' },
  };
  const conversation = {
    id: '0b6d7e8f-1a2b-4c3d-9e4f-5a6b7c8d9e0f',
    correspondentName: 'Cléo',
    canWrite: true,
  };

  it('joint au fil les recettes citées lisibles', () => {
    const page = {
      conversation,
      items: [item],
      recipes: [aRecipe({ id: 'r-1' })],
      nextCursor: null,
    };

    expect(ThreadPageSchema.parse(page)).toEqual(page);
  });

  it('refuse un fil sans recettes jointes', () => {
    expect(
      ThreadPageSchema.safeParse({ conversation, items: [item], nextCursor: null }).success,
    ).toBe(false);
  });

  it('joint au message envoyé au plus une recette', () => {
    const sent = (count: number) => ({
      item,
      recipes: Array.from({ length: count }, (_, index) => aRecipe({ id: `r-${String(index)}` })),
    });

    expect(SentMessageSchema.safeParse(sent(1)).success).toBe(true);
    expect(SentMessageSchema.safeParse(sent(2)).success).toBe(false);
  });
});
