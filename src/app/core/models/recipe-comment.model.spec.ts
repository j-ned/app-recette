import {
  CommentPageQuerySchema,
  CommentPageSchema,
  CreateCommentSchema,
  RecipeCommentSchema,
  UpdateCommentSchema,
} from './recipe-comment.model';

const served = {
  id: 'c-1',
  kind: 'suggestion',
  body: 'Un peu moins de crème ?',
  authorName: 'Bob',
  createdAt: '2026-11-11T10:00:00.000Z',
  editedAt: null,
  canEdit: false,
  canDelete: true,
  hiddenAt: null,
};

describe('RecipeCommentSchema (commentaire servi par l’API)', () => {
  it.each([
    served,
    { ...served, kind: 'avis', editedAt: '2026-11-11T11:30:00.000Z', canEdit: true },
    { ...served, hiddenAt: '2026-11-12T09:30:00.000Z' },
  ])('accepte le commentaire %o', (comment) => {
    expect(RecipeCommentSchema.parse(comment)).toEqual(comment);
  });

  it('ne garde ni l’identifiant ni l’e-mail de l’auteur', () => {
    const parsed = RecipeCommentSchema.parse({
      ...served,
      authorId: 'user-bob',
      email: 'bob@famille.example',
    });

    expect(parsed).toEqual(served);
  });

  it.each([
    ['un type inconnu', { ...served, kind: 'autre' }],
    ['une date de publication invalide', { ...served, createdAt: 'hier' }],
    ['une date de modification absente', { ...served, editedAt: undefined }],
    ['un droit absent', { ...served, canDelete: undefined }],
    ['un auteur absent', { ...served, authorName: undefined }],
    ['une date de masquage absente', { ...served, hiddenAt: undefined }],
    ['une date de masquage invalide', { ...served, hiddenAt: 'hier' }],
  ])('refuse %s', (_case, comment) => {
    expect(RecipeCommentSchema.safeParse(comment).success).toBe(false);
  });
});

describe('CommentPageSchema (page de commentaires)', () => {
  it('accepte une page et son curseur de suite', () => {
    const page = { items: [served], nextCursor: 'eyJpZCI6ImMtMSJ9' };

    expect(CommentPageSchema.parse(page)).toEqual(page);
  });

  it('accepte la dernière page, sans curseur', () => {
    expect(CommentPageSchema.parse({ items: [], nextCursor: null })).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it('refuse une page sans curseur déclaré', () => {
    expect(CommentPageSchema.safeParse({ items: [] }).success).toBe(false);
  });
});

describe('CommentPageQuerySchema (paramètres de lecture d’une page)', () => {
  it('lit 10 commentaires sans curseur par défaut', () => {
    expect(CommentPageQuerySchema.parse({})).toEqual({ limit: 10 });
  });

  it.each([
    ['1', 1],
    ['50', 50],
  ])('convertit la limite « %s » de l’adresse en nombre', (limit, expected) => {
    expect(CommentPageQuerySchema.parse({ limit, cursor: 'abc' })).toEqual({
      limit: expected,
      cursor: 'abc',
    });
  });

  it.each([
    ['une limite nulle', { limit: '0' }],
    ['une limite de 51', { limit: '51' }],
    ['une limite décimale', { limit: '2.5' }],
    ['un curseur vide', { cursor: '' }],
    ['un curseur de 201 caractères', { cursor: 'A'.repeat(201) }],
  ])('refuse %s', (_case, query) => {
    expect(CommentPageQuerySchema.safeParse(query).success).toBe(false);
  });
});

const messagesOf = (result: { error?: { issues: readonly { message: string }[] } | undefined }) =>
  result.error?.issues.map((issue) => issue.message) ?? [];

describe('CreateCommentSchema (commentaire à publier)', () => {
  it.each([
    [
      { kind: 'avis', body: 'Parfait.' },
      { kind: 'avis', body: 'Parfait.' },
    ],
    [
      { kind: 'suggestion', body: '  Moins de sel ?  ' },
      { kind: 'suggestion', body: 'Moins de sel ?' },
    ],
    [
      { kind: 'avis', body: 'é'.repeat(500) },
      { kind: 'avis', body: 'é'.repeat(500) },
    ],
  ])('accepte %o', (input, expected) => {
    expect(CreateCommentSchema.parse(input)).toEqual(expected);
  });

  it.each([
    ['un texte vide', { kind: 'avis', body: '' }, 'Écrivez votre commentaire.'],
    ['un texte fait d’espaces', { kind: 'avis', body: '   ' }, 'Écrivez votre commentaire.'],
    [
      'un texte de 501 caractères',
      { kind: 'avis', body: 'a'.repeat(501) },
      'Le commentaire ne doit pas dépasser 500 caractères.',
    ],
    [
      'un texte contenant un caractère NUL',
      { kind: 'avis', body: 'Bon\u0000appétit' },
      'Le commentaire contient un caractère invalide.',
    ],
  ])('refuse %s avec un message pour la personne', (_case, input, message) => {
    expect(messagesOf(CreateCommentSchema.safeParse(input))).toEqual([message]);
  });

  it.each([
    ['un type inconnu', { kind: 'autre', body: 'Parfait.' }],
    ['un type absent', { body: 'Parfait.' }],
    ['un texte absent', { kind: 'avis' }],
  ])('refuse %s', (_case, input) => {
    expect(CreateCommentSchema.safeParse(input).success).toBe(false);
  });
});

describe('UpdateCommentSchema (modification d’un commentaire)', () => {
  it.each([
    [{ body: 'Texte corrigé' }],
    [{ kind: 'suggestion' }],
    [{ kind: 'avis', body: 'Texte corrigé' }],
  ])('accepte %o', (patch) => {
    expect(UpdateCommentSchema.parse(patch)).toEqual(patch);
  });

  it('refuse une modification vide', () => {
    expect(messagesOf(UpdateCommentSchema.safeParse({}))).toEqual(['Rien à modifier.']);
  });

  it('refuse un texte contenant un caractère NUL avec un message pour la personne', () => {
    expect(messagesOf(UpdateCommentSchema.safeParse({ body: 'Bon\u0000appétit' }))).toEqual([
      'Le commentaire contient un caractère invalide.',
    ]);
  });

  it.each([
    ['un texte vide', { body: '' }],
    ['un texte de 501 caractères', { body: 'a'.repeat(501) }],
    ['un type inconnu', { kind: 'autre' }],
  ])('refuse %s', (_case, patch) => {
    expect(UpdateCommentSchema.safeParse(patch).success).toBe(false);
  });
});
