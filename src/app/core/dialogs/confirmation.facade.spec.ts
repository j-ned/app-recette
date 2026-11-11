import { TestBed } from '@angular/core/testing';
import type { ConfirmationRequest } from './confirmation-request';
import { ConfirmationFacade } from './confirmation.facade';

const tarte = {
  title: 'Supprimer « Tarte aux pommes » ?',
  message: 'Cette action est définitive.',
  confirmLabel: 'Supprimer',
} as const satisfies ConfirmationRequest;

const soupe = {
  title: 'Supprimer « Soupe au pistou » ?',
  message: 'Cette action est définitive.',
  confirmLabel: 'Supprimer',
} as const satisfies ConfirmationRequest;

const PENDING = 'en attente';
const stateOf = (promise: Promise<boolean>) => Promise.race([promise, Promise.resolve(PENDING)]);

describe('ConfirmationFacade', () => {
  const facade = () => TestBed.inject(ConfirmationFacade);

  it('ne présente aucune demande au démarrage', () => {
    expect(facade().request()).toBeNull();
  });

  it('présente la demande posée et laisse sa réponse en attente', async () => {
    const answer = facade().ask(tarte);

    expect(facade().request()).toEqual(tarte);
    expect(await stateOf(answer)).toBe(PENDING);
  });

  it.each([
    ['confirmée', true],
    ['refusée', false],
  ])('rend la réponse %s et retire la demande', async (_case, confirmed) => {
    const answer = facade().ask(tarte);

    facade().answer(confirmed);

    expect(await answer).toBe(confirmed);
    expect(facade().request()).toBeNull();
  });

  it('retire la demande avant que l’appelant ne reprenne la main', async () => {
    const seenOnResume = facade()
      .ask(tarte)
      .then(() => facade().request());

    facade().answer(true);

    expect(await seenOnResume).toBeNull();
  });

  it('traite deux demandes successives indépendamment', async () => {
    const first = facade().ask(tarte);
    facade().answer(true);
    const second = facade().ask(soupe);

    expect(facade().request()).toEqual(soupe);
    facade().answer(false);

    expect([await first, await second]).toEqual([true, false]);
  });

  it('refuse la demande en attente quand une nouvelle la remplace', async () => {
    const replaced = facade().ask(tarte);
    const current = facade().ask(soupe);

    expect(await replaced).toBe(false);
    expect(facade().request()).toEqual(soupe);
    expect(await stateOf(current)).toBe(PENDING);
  });

  it('ignore une réponse sans demande en attente', async () => {
    facade().answer(true);
    const answer = facade().ask(tarte);

    expect(facade().request()).toEqual(tarte);
    expect(await stateOf(answer)).toBe(PENDING);
  });
});
