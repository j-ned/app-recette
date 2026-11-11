import {
  CommentPageQuerySchema,
  CommentPageSchema,
  RecipeCommentSchema,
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
};

describe('RecipeCommentSchema (commentaire servi par l’API)', () => {
  it.each([
    served,
    { ...served, kind: 'avis', editedAt: '2026-11-11T11:30:00.000Z', canEdit: true },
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
