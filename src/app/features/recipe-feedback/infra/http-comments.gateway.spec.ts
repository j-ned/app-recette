import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import { HttpCommentsGateway } from './http-comments.gateway';
import {
  aComment,
  aCommentPage,
  commentsReadOf,
  deleteComment,
  editComment,
  publishComment,
  readComments,
} from '../testing/feedback-http';

describe('HttpCommentsGateway — lecture', () => {
  let gateway: HttpCommentsGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpCommentsGateway],
    });
    gateway = TestBed.inject(HttpCommentsGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('demande la première page de 10 commentaires et la renvoie', async () => {
    const page = aCommentPage([aComment({ id: 'c-2' }), aComment({ id: 'c-1' })], 'suite-c1');
    const read = firstValueFrom(gateway.page('tatin', null));

    const req = httpMock.expectOne(readComments('tatin'));
    req.flush(page);

    expect(commentsReadOf(req.request)).toEqual({ recipeId: 'tatin', cursor: null, limit: '10' });
    await expect(read).resolves.toEqual(page);
  });

  it('demande la page suivante au curseur reçu', async () => {
    const read = firstValueFrom(gateway.page('tatin', 'eyJpZCI6ImMtMSJ9_-'));

    const req = httpMock.expectOne(readComments('tatin', 'eyJpZCI6ImMtMSJ9_-'));
    req.flush(aCommentPage());

    expect(commentsReadOf(req.request)).toEqual({
      recipeId: 'tatin',
      cursor: 'eyJpZCI6ImMtMSJ9_-',
      limit: '10',
    });
    await expect(read).resolves.toEqual({ items: [], nextCursor: null });
  });

  it('encode l’identifiant de la recette dans l’adresse', async () => {
    const read = firstValueFrom(gateway.page('../r 1', null));

    httpMock.expectOne(readComments('..%2Fr%201')).flush(aCommentPage());

    await expect(read).resolves.toEqual({ items: [], nextCursor: null });
  });

  it('rejette une page qui ne respecte pas le schéma', async () => {
    const read = firstValueFrom(gateway.page('tatin', null));

    httpMock
      .expectOne(readComments('tatin'))
      .flush({ items: [{ ...aComment(), kind: 'autre' }], nextCursor: null });

    await expect(read).rejects.toBeInstanceOf(ZodError);
  });

  it('ne garde d’un commentaire reçu que les champs du contrat public', async () => {
    const read = firstValueFrom(gateway.page('tatin', null));

    httpMock
      .expectOne(readComments('tatin'))
      .flush({ items: [{ ...aComment(), authorId: 'user-ana' }], nextCursor: null });

    await expect(read).resolves.toEqual({ items: [aComment()], nextCursor: null });
  });
});

describe('HttpCommentsGateway — écriture', () => {
  let gateway: HttpCommentsGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpCommentsGateway],
    });
    gateway = TestBed.inject(HttpCommentsGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('publie le type et le texte du commentaire et renvoie le commentaire créé', async () => {
    const created = aComment({ id: 'c-9', kind: 'suggestion', canEdit: true, canDelete: true });
    const sent = firstValueFrom(
      gateway.create('tatin', { kind: 'suggestion', body: 'Un peu moins de crème ?' }),
    );

    const req = httpMock.expectOne(publishComment('tatin'));
    req.flush(created, { status: 201, statusText: 'Created' });

    expect(req.request.body).toEqual({ kind: 'suggestion', body: 'Un peu moins de crème ?' });
    await expect(sent).resolves.toEqual(created);
  });

  it('envoie la modification au commentaire visé et renvoie le commentaire modifié', async () => {
    const edited = aComment({
      id: 'c-1',
      body: 'Texte corrigé',
      editedAt: '2026-11-11T11:30:00.000Z',
    });
    const sent = firstValueFrom(gateway.update('c-1', { kind: 'avis', body: 'Texte corrigé' }));

    const req = httpMock.expectOne(editComment('c-1'));
    req.flush(edited);

    expect(req.request.body).toEqual({ kind: 'avis', body: 'Texte corrigé' });
    await expect(sent).resolves.toEqual(edited);
  });

  it('supprime le commentaire visé, sans attendre de corps en retour', async () => {
    const sent = firstValueFrom(gateway.remove('c-1'), { defaultValue: undefined });

    const req = httpMock.expectOne(deleteComment('c-1'));
    req.flush(null, { status: 204, statusText: 'No Content' });

    await sent;
    expect(req.request.body).toBeNull();
  });

  it.each([
    {
      label: 'la publication',
      send: (g: HttpCommentsGateway) => g.create('../r 1', { kind: 'avis', body: 'Parfait.' }),
      match: publishComment('..%2Fr%201'),
    },
    {
      label: 'la modification',
      send: (g: HttpCommentsGateway) => g.update('../c 1', { body: 'Parfait.' }),
      match: editComment('..%2Fc%201'),
    },
  ])('encode l’identifiant dans l’adresse pour $label', async ({ send, match }) => {
    const sent = firstValueFrom(send(gateway));

    httpMock.expectOne(match).flush(aComment());

    await expect(sent).resolves.toEqual(aComment());
  });

  it('encode l’identifiant du commentaire dans l’adresse pour la suppression', async () => {
    const sent = firstValueFrom(gateway.remove('../c 1'), { defaultValue: undefined });

    const req = httpMock.expectOne(deleteComment('..%2Fc%201'));
    req.flush(null, { status: 204, statusText: 'No Content' });

    await sent;
    expect(req.request.url).toBe('/api/comments/..%2Fc%201');
  });

  it.each([
    {
      label: 'publié',
      send: (g: HttpCommentsGateway) => g.create('tatin', { kind: 'avis', body: 'Parfait.' }),
      match: publishComment('tatin'),
    },
    {
      label: 'modifié',
      send: (g: HttpCommentsGateway) => g.update('c-1', { body: 'Parfait.' }),
      match: editComment('c-1'),
    },
  ])('rejette un commentaire $label qui ne respecte pas le schéma', async ({ send, match }) => {
    const sent = firstValueFrom(send(gateway));

    httpMock.expectOne(match).flush({ ...aComment(), canEdit: 'oui' });

    await expect(sent).rejects.toBeInstanceOf(ZodError);
  });
});
