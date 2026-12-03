import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import { HttpVotesGateway } from './http-votes.gateway';
import { aTally, castVote, readVotes, retractVote } from '../testing/feedback-http';

describe('HttpVotesGateway', () => {
  let gateway: HttpVotesGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpVotesGateway],
    });
    gateway = TestBed.inject(HttpVotesGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('renvoie les compteurs servis pour la recette', async () => {
    const read = firstValueFrom(gateway.tally('tatin'));

    const served = aTally({
      up: 4,
      down: 1,
      mine: -1,
      rating: { kind: 'rated', percent: 80, votes: 5 },
    });

    httpMock.expectOne(readVotes('tatin')).flush(served);

    await expect(read).resolves.toEqual(served);
  });

  it('rejette des compteurs qui ne respectent pas le schéma', async () => {
    const read = firstValueFrom(gateway.tally('tatin'));

    httpMock.expectOne(readVotes('tatin')).flush({ up: '3', down: 1, mine: null });

    await expect(read).rejects.toBeInstanceOf(ZodError);
  });

  it.each([1, -1] as const)('envoie le pouce %i et renvoie les compteurs à jour', async (value) => {
    const cast = firstValueFrom(gateway.cast('tatin', value));

    const req = httpMock.expectOne(castVote('tatin'));
    req.flush(aTally({ up: 2, down: 5, mine: value }));

    expect(req.request.body).toEqual({ value });
    await expect(cast).resolves.toEqual(aTally({ up: 2, down: 5, mine: value }));
  });

  it('retire le vote et renvoie les compteurs à jour', async () => {
    const retracted = firstValueFrom(gateway.retract('tatin'));

    httpMock.expectOne(retractVote('tatin')).flush(aTally({ up: 2, down: 4, mine: null }));

    await expect(retracted).resolves.toEqual(aTally({ up: 2, down: 4, mine: null }));
  });

  it('rejette des compteurs servis sans score', async () => {
    const read = firstValueFrom(gateway.tally('tatin'));

    httpMock.expectOne(readVotes('tatin')).flush({ up: 3, down: 1, mine: -1 });

    await expect(read).rejects.toBeInstanceOf(ZodError);
  });

  it('rejette des compteurs à jour qui ne respectent pas le schéma', async () => {
    const cast = firstValueFrom(gateway.cast('tatin', 1));

    httpMock.expectOne(castVote('tatin')).flush({ up: 1, down: 0, mine: 0 });

    await expect(cast).rejects.toBeInstanceOf(ZodError);
  });

  it.each([
    ['la lecture', (g: HttpVotesGateway) => g.tally('../r 1'), readVotes],
    ['le vote', (g: HttpVotesGateway) => g.cast('../r 1', 1), castVote],
    ['le retrait', (g: HttpVotesGateway) => g.retract('../r 1'), retractVote],
  ] as const)(
    'encode l’identifiant de la recette dans l’adresse pour %s',
    async (_action, send, request) => {
      const sent = firstValueFrom(send(gateway));

      httpMock.expectOne(request('..%2Fr%201')).flush(aTally());

      await expect(sent).resolves.toEqual(aTally());
    },
  );
});
