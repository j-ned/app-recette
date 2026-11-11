import { describe, expect, it } from 'vitest';
import { type CommentCursor, decodeCursor, encodeCursor } from './comment-cursor.js';

const tokenOf = (json: string) => Buffer.from(json, 'utf8').toString('base64url');

describe('curseur de page des commentaires', () => {
  it.each<CommentCursor>([
    { createdAt: '2026-11-11T10:00:00.000Z', id: '0b5c6f0e-3a1d-4c55-9a51-2f3f1e7d9b10' },
    { createdAt: '2025-01-01T00:00:00.001Z', id: '>>>???~~~' },
    { createdAt: '2026-11-11T10:00:00.000Z', id: 'x'.repeat(128) },
  ])('relit exactement la position qu’il désigne ($id)', (cursor) => {
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it('produit un jeton utilisable tel quel dans une adresse', () => {
    const token = encodeCursor({ createdAt: '2026-11-11T10:00:00.000Z', id: '>>>???~~~' });

    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('lit un jeton base64url du JSON de la position', () => {
    const token = tokenOf('{"createdAt":"2026-11-11T10:00:00.000Z","id":"c-1"}');

    expect(decodeCursor(token)).toEqual({ createdAt: '2026-11-11T10:00:00.000Z', id: 'c-1' });
  });

  it.each([
    { label: 'des caractères hors base64url', token: '@@@!!!' },
    { label: 'du base64url qui n’est pas du JSON', token: tokenOf('pas du json') },
    { label: 'un JSON qui n’est pas un objet', token: tokenOf('[1,2]') },
    { label: 'un JSON nul', token: tokenOf('null') },
    { label: 'une position sans date', token: tokenOf('{"id":"c-1"}') },
    {
      label: 'une position sans identifiant',
      token: tokenOf('{"createdAt":"2026-11-11T10:00:00.000Z"}'),
    },
    { label: 'une date qui n’en est pas une', token: tokenOf('{"createdAt":"hier","id":"c-1"}') },
    {
      label: 'un identifiant vide',
      token: tokenOf('{"createdAt":"2026-11-11T10:00:00.000Z","id":""}'),
    },
    {
      label: 'un identifiant de 129 caractères',
      token: tokenOf(`{"createdAt":"2026-11-11T10:00:00.000Z","id":"${'x'.repeat(129)}"}`),
    },
    {
      label: 'un identifiant numérique',
      token: tokenOf('{"createdAt":"2026-11-11T10:00:00.000Z","id":7}'),
    },
    { label: 'un jeton vide', token: '' },
  ])('refuse $label', ({ token }) => {
    expect(decodeCursor(token)).toBeNull();
  });
});
