import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import { HttpCommentsGateway } from './http-comments.gateway';
import { aComment, aCommentPage, commentsReadOf, readComments } from '../testing/feedback-http';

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
