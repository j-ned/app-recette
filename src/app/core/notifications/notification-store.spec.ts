import { TestBed } from '@angular/core/testing';
import type { NoticeKind } from './notice';
import { NotificationStore } from './notification-store';
import { shownNotices } from './testing/shown-notices';

describe('NotificationStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const store = () => TestBed.inject(NotificationStore);
  const idsOf = () =>
    store()
      .notices()
      .map(({ id }) => id);
  const textsOf = () =>
    store()
      .notices()
      .map(({ text }) => text);
  const notifyAll = (kinds: readonly NoticeKind[]) => {
    kinds.forEach((kind, index) => {
      store().notify({ kind, text: `n${index + 1}` });
    });
  };

  it('n’affiche ni n’annonce rien au démarrage', () => {
    expect(shownNotices(store())).toEqual([]);
    expect(store().announcement('polite')()).toBe('');
    expect(store().announcement('assertive')()).toBe('');
  });

  it.each(['success', 'info', 'warning', 'error'] as const)(
    'affiche la notice %s notifiée',
    (kind) => {
      store().notify({ kind, text: 'Recette enregistrée.' });

      expect(shownNotices(store())).toEqual([{ kind, text: 'Recette enregistrée.' }]);
    },
  );

  describe('durée de vie', () => {
    it.each([
      { kind: 'success', duration: 5000 },
      { kind: 'info', duration: 5000 },
      { kind: 'warning', duration: 8000 },
    ] as const)('ferme seule une notice $kind après $duration ms', async ({ kind, duration }) => {
      store().notify({ kind, text: 'Bientôt fermée.' });

      await vi.advanceTimersByTimeAsync(duration - 1);
      const beforeDeadline = textsOf();
      await vi.advanceTimersByTimeAsync(1);

      expect(beforeDeadline).toEqual(['Bientôt fermée.']);
      expect(shownNotices(store())).toEqual([]);
    });

    it('garde une erreur jusqu’à sa fermeture', async () => {
      store().notify({ kind: 'error', text: 'Le service est indisponible.' });

      await vi.advanceTimersByTimeAsync(60 * 60 * 1000);

      expect(shownNotices(store())).toEqual([
        { kind: 'error', text: 'Le service est indisponible.' },
      ]);
    });

    it('fait expirer chaque notice à sa propre échéance', async () => {
      store().notify({ kind: 'success', text: 'Courte.' });
      await vi.advanceTimersByTimeAsync(1000);
      store().notify({ kind: 'warning', text: 'Longue.' });

      await vi.advanceTimersByTimeAsync(4000);
      const atFiveSeconds = textsOf();
      await vi.advanceTimersByTimeAsync(3999);
      const justBeforeNine = textsOf();
      await vi.advanceTimersByTimeAsync(1);

      expect(atFiveSeconds).toEqual(['Longue.']);
      expect(justBeforeNine).toEqual(['Longue.']);
      expect(textsOf()).toEqual([]);
    });
  });

  describe('pause et reprise', () => {
    it('suspend le minuteur pendant le survol puis le relance pour le temps restant', async () => {
      store().notify({ kind: 'success', text: 'Survolée.' });
      const [id = -1] = idsOf();
      await vi.advanceTimersByTimeAsync(2000);

      store().hold(id, 'pointer');
      await vi.advanceTimersByTimeAsync(60_000);
      const whileHeld = textsOf();
      store().release(id, 'pointer');
      await vi.advanceTimersByTimeAsync(2999);
      const justBeforeRemaining = textsOf();
      await vi.advanceTimersByTimeAsync(1);

      expect(whileHeld).toEqual(['Survolée.']);
      expect(justBeforeRemaining).toEqual(['Survolée.']);
      expect(textsOf()).toEqual([]);
    });

    it('reste en pause tant que le focus demeure après la fin du survol', async () => {
      store().notify({ kind: 'warning', text: 'Retenue.' });
      const [id = -1] = idsOf();
      await vi.advanceTimersByTimeAsync(1000);

      store().hold(id, 'pointer');
      store().hold(id, 'focus');
      store().release(id, 'pointer');
      await vi.advanceTimersByTimeAsync(60_000);
      const whileFocused = textsOf();
      store().release(id, 'focus');
      await vi.advanceTimersByTimeAsync(6999);
      const justBeforeRemaining = textsOf();
      await vi.advanceTimersByTimeAsync(1);

      expect(whileFocused).toEqual(['Retenue.']);
      expect(justBeforeRemaining).toEqual(['Retenue.']);
      expect(textsOf()).toEqual([]);
    });

    it('ignore la pause d’une erreur', async () => {
      store().notify({ kind: 'error', text: 'Persistante.' });
      const [id = -1] = idsOf();

      store().hold(id, 'pointer');
      store().release(id, 'pointer');
      await vi.advanceTimersByTimeAsync(60_000);

      expect(shownNotices(store())).toEqual([{ kind: 'error', text: 'Persistante.' }]);
    });
  });

  describe('message identique à une notice affichée', () => {
    it('ne l’ajoute pas en double et relance son minuteur', async () => {
      store().notify({ kind: 'success', text: 'Nom mis à jour.' });
      const firstIds = idsOf();
      await vi.advanceTimersByTimeAsync(4000);

      store().notify({ kind: 'success', text: 'Nom mis à jour.' });
      await vi.advanceTimersByTimeAsync(4999);
      const justBeforeNewDeadline = idsOf();
      await vi.advanceTimersByTimeAsync(1);

      expect(justBeforeNewDeadline).toEqual(firstIds);
      expect(shownNotices(store())).toEqual([]);
    });

    it('remet à la durée complète le temps restant d’une notice en pause', async () => {
      store().notify({ kind: 'success', text: 'Photo mise à jour.' });
      const [id = -1] = idsOf();
      await vi.advanceTimersByTimeAsync(3000);
      store().hold(id, 'pointer');
      await vi.advanceTimersByTimeAsync(1000);

      store().notify({ kind: 'success', text: 'Photo mise à jour.' });
      await vi.advanceTimersByTimeAsync(6000);
      store().release(id, 'pointer');
      await vi.advanceTimersByTimeAsync(4999);
      const justBeforeFullDuration = idsOf();
      await vi.advanceTimersByTimeAsync(1);

      expect(justBeforeFullDuration).toEqual([id]);
      expect(shownNotices(store())).toEqual([]);
    });

    it('ne ré-annonce pas le doublon quand une autre notice a été annoncée depuis', () => {
      store().notify({ kind: 'success', text: 'Ancien.' });
      store().notify({ kind: 'info', text: 'Récent.' });

      store().notify({ kind: 'success', text: 'Ancien.' });

      expect(textsOf()).toEqual(['Ancien.', 'Récent.']);
      expect(store().announcement('polite')()).toBe('Information : Récent.');
    });
  });

  describe('pile de trois notices au plus', () => {
    it.each([
      { before: ['success', 'info', 'warning'], added: 'success', shown: ['n2', 'n3', 'n4'] },
      { before: ['error', 'success', 'info'], added: 'warning', shown: ['n1', 'n3', 'n4'] },
      { before: ['error', 'error', 'success'], added: 'error', shown: ['n1', 'n2', 'n4'] },
      { before: ['error', 'error', 'error'], added: 'success', shown: ['n2', 'n3', 'n4'] },
    ] as const)('pile $before + $added affiche $shown', ({ before, added, shown }) => {
      notifyAll(before);

      store().notify({ kind: added, text: 'n4' });

      expect(textsOf()).toEqual(shown);
    });

    it('n’arme plus de minuteur pour une notice évincée', async () => {
      notifyAll(['success', 'error', 'error']);
      store().notify({ kind: 'error', text: 'n4' });

      await vi.advanceTimersByTimeAsync(60_000);

      expect(textsOf()).toEqual(['n2', 'n3', 'n4']);
    });
  });

  describe('identifiants', () => {
    it('n’en réutilise jamais, même après fermeture, expiration ou éviction', async () => {
      store().notify({ kind: 'info', text: 'Fermée.' });
      const [dismissed = -1] = idsOf();
      store().dismiss(dismissed);
      store().notify({ kind: 'success', text: 'Expirée.' });
      const [expired = -1] = idsOf();
      await vi.advanceTimersByTimeAsync(5000);
      notifyAll(['error', 'error', 'error']);
      const [evicted = -1] = idsOf();
      store().notify({ kind: 'error', text: 'n4' });
      store().notify({ kind: 'info', text: 'Fermée.' });

      const seen = [dismissed, expired, evicted, ...idsOf()];
      expect(new Set(seen).size).toBe(seen.length);
    });

    it('les attribue dans l’ordre croissant d’arrivée', () => {
      notifyAll(['info', 'warning', 'error']);

      const ids = idsOf();
      expect(ids).toEqual([...ids].sort((a, b) => a - b));
      expect(new Set(ids).size).toBe(3);
    });
  });

  describe('fermeture', () => {
    it('retire la seule notice fermée', () => {
      notifyAll(['info', 'error', 'success']);
      const [, error = -1] = idsOf();

      store().dismiss(error);

      expect(textsOf()).toEqual(['n1', 'n3']);
    });

    it('ne fait rien pour un identifiant inconnu', () => {
      notifyAll(['info']);

      store().dismiss(9999);

      expect(textsOf()).toEqual(['n1']);
    });

    it('n’est pas défaite par l’échéance du minuteur de la notice fermée', async () => {
      store().notify({ kind: 'success', text: 'Fermée.' });
      const [id = -1] = idsOf();
      store().dismiss(id);
      store().notify({ kind: 'warning', text: 'Restante.' });

      await vi.advanceTimersByTimeAsync(5000);

      expect(textsOf()).toEqual(['Restante.']);
    });
  });

  describe('annonces', () => {
    it('annonce poliment la dernière notice non erreur et fermement la dernière erreur', () => {
      store().notify({ kind: 'success', text: 'Succès.' });
      store().notify({ kind: 'error', text: 'Erreur.' });
      store().notify({ kind: 'warning', text: 'Avertissement.' });

      expect(store().announcement('polite')()).toBe('Avertissement : Avertissement.');
      expect(store().announcement('assertive')()).toBe('Erreur : Erreur.');
    });

    it('vide la région de la notice annoncée fermée, sans y remettre la précédente', () => {
      store().notify({ kind: 'info', text: 'Précédente.' });
      store().notify({ kind: 'info', text: 'Annoncée.' });
      const [, announced = -1] = idsOf();

      store().dismiss(announced);

      expect(store().announcement('polite')()).toBe('');
      expect(textsOf()).toEqual(['Précédente.']);
    });

    it('vide la région de la notice annoncée qui expire', async () => {
      store().notify({ kind: 'success', text: 'Expire.' });

      await vi.advanceTimersByTimeAsync(5000);

      expect(store().announcement('polite')()).toBe('');
    });
  });

  it('annule ses minuteurs à la destruction de l’injecteur', () => {
    store().notify({ kind: 'warning', text: 'En cours.' });
    const armed = vi.getTimerCount();

    TestBed.resetTestingModule();

    expect(armed).toBeGreaterThan(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
