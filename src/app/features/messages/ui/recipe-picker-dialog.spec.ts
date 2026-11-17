import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { openedAsModal } from '../../../../testing/dialog-polyfill';
import type { Recipe } from '../../../core/models/recipe.model';
import { normalized } from '../../groups/testing/group-page.harness';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import {
  CITE,
  CONVERSATION_ID,
  NOW,
  REMOVE_CITATION,
  axeViolations,
  describedTexts,
  numbered,
  openConversation,
  recipeUnavailable,
  serverDown,
} from '../testing/conversation-app.harness';
import { aMessage, catalogueArrival, messageSent, threadArrival } from '../testing/messages-http';

const TARTE = aRecipe({
  id: 'tarte',
  title: 'Tarte aux poireaux',
  category: 'Classiques & Terroir',
  prepTimeMinutes: 30,
  cookTimeMinutes: 45,
});
const ECLAIR = aRecipe({ id: 'eclair', title: 'Éclair au café' });
const BLANQUETTE = aRecipe({ id: 'blanquette', title: 'Blanquette de veau' });
const CATALOGUE = [TARTE, ECLAIR, BLANQUETTE];

const SEARCH = 'Rechercher une recette';
const CHOICES = 'Recette à citer';
const CHOICE_REQUIRED = 'Choisissez une recette.';
const NO_MATCH = 'Aucune recette ne correspond à votre recherche.';
const CATALOGUE_FAILED = 'Les recettes n’ont pas pu être chargées.';
const RECIPE_GONE = 'Cette recette n’est plus disponible.';
const SENT = 'Message envoyé.';
const SERVICE_DOWN = 'Erreur : Le service est indisponible. Réessayez plus tard.';

// Fil de départ : deux messages de la personne connectée, aucun marquage lu à servir.
const openWriting = (catalogue: readonly Recipe[] = CATALOGUE) =>
  openConversation([
    catalogueArrival(catalogue),
    threadArrival(CONVERSATION_ID, {
      items: [numbered(2, { fromViewer: true }), numbered(1, { fromViewer: true })],
    }),
  ]);

type WritingApp = Awaited<ReturnType<typeof openWriting>>;

const sentWithCitation = (body: string, recipe: Recipe) =>
  messageSent(
    aMessage({
      id: '9c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f',
      body,
      sentAt: new Date(NOW).toISOString(),
      fromViewer: true,
      citation: { kind: 'recipe', recipeId: recipe.id },
    }),
    [recipe],
  );

const sentWithout = (body: string) =>
  messageSent(
    aMessage({
      id: '9c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f',
      body,
      sentAt: new Date(NOW).toISOString(),
      fromViewer: true,
    }),
  );

const statusTexts = (app: WritingApp): string[] =>
  app.section().queryAllByRole('status').map(normalized);

const removeButton = (app: WritingApp): HTMLElement => {
  const button = app.removeCitationButton();
  if (button === null) throw new Error(`bouton « ${REMOVE_CITATION} » attendu`);
  return button;
};

const sendRefusedCitation = async (app: WritingApp) => {
  await app.cite('Tarte aux poireaux');
  await app.draft('Regarde celle-ci');
  await userEvent.click(app.sendButton());
  recipeUnavailable(await app.nextSend());
  await vi.waitFor(() => {
    TestBed.tick();
    expect(app.section().getByText(RECIPE_GONE)).toBeTruthy();
  });
  await app.settle();
};

describe('RecipePickerDialog — citer une recette depuis le formulaire d’envoi', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  describe('ouvrir le dialogue', () => {
    it('propose « Citer une recette » dans le formulaire, sans rien citer d’avance', async () => {
      const app = await openWriting();

      const button = app.citeButton();

      expect(button?.getAttribute('type')).toBe('button');
      expect(app.citedChip()).toBeNull();
      expect(app.removeCitationButton()).toBeNull();
    });

    it('ouvre en modale le dialogue « Citer une recette », focus sur la recherche, sans rien envoyer', async () => {
      const app = await openWriting();

      const { dialog } = await app.openPicker();

      expect(openedAsModal(dialog)).toBe(true);
      expect(document.activeElement).toBe(app.searchField());
      expect(app.sends()).toEqual([]);
    });

    it('s’ouvre au clavier depuis « Citer une recette »', async () => {
      const app = await openWriting();
      app.citeButton()?.focus();

      await userEvent.keyboard('{Enter}');
      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.pickers()).toHaveLength(1);
      });
      await app.settle();

      expect(document.activeElement).toBe(app.searchField());
    });

    it('propose les recettes du catalogue par ordre alphabétique dans un groupe « Recette à citer », aucune choisie', async () => {
      const app = await openWriting();

      await app.openPicker();

      const group = within(app.picker()).getByRole('group', { name: CHOICES });
      expect(within(group).getAllByRole('radio')).toEqual(app.choices());
      expect(app.choiceNames()).toEqual([
        'Blanquette de veau',
        'Éclair au café',
        'Tarte aux poireaux',
      ]);
      expect(
        app.choices().filter((radio) => radio instanceof HTMLInputElement && radio.checked),
      ).toEqual([]);
    });

    it('ne propose que 20 recettes d’un grand catalogue', async () => {
      const many = Array.from({ length: 25 }, (_, i) =>
        aRecipe({ id: `r-${String(i)}`, title: `Recette ${String(i + 1).padStart(2, '0')}` }),
      );
      const app = await openWriting(many);

      await app.openPicker();

      expect(app.choiceNames()).toEqual(
        Array.from({ length: 20 }, (_, i) => `Recette ${String(i + 1).padStart(2, '0')}`),
      );
    });

    it('filtre par titre sans tenir compte de la casse ni des accents', async () => {
      const app = await openWriting();
      await app.openPicker();

      await app.search('ECLAIR');

      expect(app.choiceNames()).toEqual(['Éclair au café']);
    });

    it('dit qu’aucune recette ne correspond, sans aucun choix', async () => {
      const app = await openWriting();
      await app.openPicker();

      await app.search('pistou');

      expect(app.choices()).toEqual([]);
      expect(normalized(within(app.picker()).getByText(NO_MATCH))).toBe(NO_MATCH);
    });

    it('n’a aucune violation axe, dialogue ouvert', async () => {
      const app = await openWriting();
      await app.openPicker();

      expect(within(app.picker()).getByRole('searchbox', { name: SEARCH })).toBeTruthy();
      expect(await axeViolations(app.root)).toEqual([]);
    });
  });

  describe('choisir une recette', () => {
    it('exige un choix : erreur décrivant le groupe, focus dans le groupe, dialogue ouvert, rien de cité', async () => {
      const app = await openWriting();
      const { dialog } = await app.openPicker();

      await app.confirmCitation();

      const group = within(app.picker()).getByRole('group', { name: CHOICES });
      expect(describedTexts(group)).toEqual([CHOICE_REQUIRED]);
      expect(group.contains(document.activeElement)).toBe(true);
      expect(app.pickers()).toEqual([dialog]);
      expect(app.citedChip()).toBeNull();
    });

    it('cite la recette choisie : dialogue fermé, puce « Recette citée », « Retirer la recette », focus sur le message, rien envoyé', async () => {
      const app = await openWriting();

      await app.cite('Tarte aux poireaux');

      expect(app.pickers()).toEqual([]);
      expect(app.citedChip()).toBe('Recette citée : Tarte aux poireaux');
      expect(app.removeCitationButton()).not.toBeNull();
      expect(app.citeButton()).toBeNull();
      expect(document.activeElement).toBe(app.field());
      expect(app.sends()).toEqual([]);
    });

    it('cite une recette trouvée par la recherche', async () => {
      const app = await openWriting();
      await app.openPicker();
      await app.search('veau');

      await userEvent.click(
        within(app.picker()).getByRole('radio', { name: 'Blanquette de veau' }),
      );
      await app.confirmCitation();

      expect(app.citedChip()).toBe('Recette citée : Blanquette de veau');
    });

    it.each([
      {
        way: '« Annuler »',
        dismiss: async (dialog: HTMLDialogElement) => {
          await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
        },
      },
      {
        way: 'Échap',
        dismiss: async () => {
          await userEvent.keyboard('{Escape}');
        },
      },
      {
        way: 'un clic sur le fond',
        dismiss: async (dialog: HTMLDialogElement) => {
          await userEvent.click(dialog);
        },
      },
    ])(
      'ferme sans rien citer par $way, focus rendu à « Citer une recette »',
      async ({ dismiss }) => {
        const app = await openWriting();
        const { opener, dialog } = await app.openPicker();
        await userEvent.click(within(dialog).getByRole('radio', { name: 'Tarte aux poireaux' }));

        await dismiss(dialog);
        await app.settle();

        expect(app.pickers()).toEqual([]);
        expect(app.citedChip()).toBeNull();
        expect(document.activeElement).toBe(opener);
      },
    );
  });

  describe('retirer la recette', () => {
    it('retire la puce, rend « Citer une recette » et y porte le focus', async () => {
      const app = await openWriting();
      await app.cite('Tarte aux poireaux');

      await userEvent.click(removeButton(app));
      await app.settle();

      expect(app.citedChip()).toBeNull();
      expect(app.removeCitationButton()).toBeNull();
      expect(document.activeElement).toBe(app.citeButton());
    });

    it('envoie ensuite le message sans recette citée', async () => {
      const app = await openWriting();
      await app.cite('Tarte aux poireaux');
      await userEvent.click(removeButton(app));
      await app.draft('Finalement non');

      await userEvent.click(app.sendButton());
      const req = await app.nextSend();

      expect(req.request.body).toEqual({ body: 'Finalement non', recipeId: null });
      sentWithout('Finalement non')(req);
      await app.settle();
    });
  });

  describe('catalogue indisponible', () => {
    const openWithoutCatalogue = () =>
      openConversation([
        { request: catalogueArrival([]).request, reply: serverDown },
        threadArrival(CONVERSATION_ID, { items: [numbered(1, { fromViewer: true })] }),
      ]);

    it('le dit dans le dialogue, avec « Fermer » pour seule action et focalisé', async () => {
      const app = await openWithoutCatalogue();

      await app.openPicker();

      const inside = within(app.picker());
      expect(normalized(inside.getByText(CATALOGUE_FAILED))).toBe(CATALOGUE_FAILED);
      expect(inside.getAllByRole('button').map(normalized)).toEqual(['Fermer']);
      expect(inside.queryByRole('searchbox')).toBeNull();
      expect(inside.queryAllByRole('radio')).toEqual([]);
      expect(document.activeElement).toBe(inside.getByRole('button', { name: 'Fermer' }));
    });

    it('ferme par « Fermer », rien de cité, focus rendu à « Citer une recette »', async () => {
      const app = await openWithoutCatalogue();
      const { opener } = await app.openPicker();

      await userEvent.click(within(app.picker()).getByRole('button', { name: 'Fermer' }));
      await app.settle();

      expect(app.pickers()).toEqual([]);
      expect(app.citedChip()).toBeNull();
      expect(document.activeElement).toBe(opener);
    });

    it('n’a aucune violation axe', async () => {
      const app = await openWithoutCatalogue();
      await app.openPicker();

      expect(within(app.picker()).getByText(CATALOGUE_FAILED)).toBeTruthy();
      expect(await axeViolations(app.root)).toEqual([]);
    });
  });

  describe('envoyer avec une recette citée', () => {
    it('envoie le texte et l’identifiant de la recette citée', async () => {
      const app = await openWriting();
      await app.cite('Tarte aux poireaux');
      await app.draft('Regarde celle-ci');

      await userEvent.click(app.sendButton());
      const req = await app.nextSend();

      expect(req.request.body).toEqual({ body: 'Regarde celle-ci', recipeId: 'tarte' });
      sentWithCitation('Regarde celle-ci', TARTE)(req);
      await app.settle();
    });

    it('ajoute le message avec sa carte au fil, vide le brouillon et sa citation, et l’annonce', async () => {
      const app = await openWriting();
      await app.cite('Tarte aux poireaux');
      await app.draft('Regarde celle-ci');

      await userEvent.click(app.sendButton());
      sentWithCitation('Regarde celle-ci', TARTE)(await app.nextSend());
      await app.shown(3);
      await app.settle();

      const last = app.items()[2];
      if (last === undefined) throw new Error('trois messages attendus');
      expect(
        within(last).getByRole('button', { name: 'Voir la recette Tarte aux poireaux' }),
      ).toBeTruthy();
      expect(app.field().value).toBe('');
      expect(app.citedChip()).toBeNull();
      expect(app.citeButton()).not.toBeNull();
      expect(statusTexts(app)).toEqual([SENT]);
      expect(app.toasts()).toEqual([]);
    });

    it('refuse un texte vide sans rien envoyer et garde la recette citée', async () => {
      const app = await openWriting();
      await app.cite('Tarte aux poireaux');

      await userEvent.click(app.sendButton());
      await app.settle();

      expect(app.sends()).toEqual([]);
      expect(describedTexts(app.field())).toEqual(['0/1000', 'Écrivez votre message.'].sort());
      expect(app.citedChip()).toBe('Recette citée : Tarte aux poireaux');
    });

    it('rattache le refus de la recette (422) à la citation : erreur décrivant « Retirer la recette », focalisé, sans toast, saisie gardée', async () => {
      const app = await openWriting();

      await sendRefusedCitation(app);

      expect(describedTexts(removeButton(app))).toEqual([RECIPE_GONE]);
      expect(document.activeElement).toBe(removeButton(app));
      expect(app.citedChip()).toBe('Recette citée : Tarte aux poireaux');
      expect(app.field().value).toBe('Regarde celle-ci');
      expect(app.bodies()).toEqual(['Message n°1', 'Message n°2']);
      expect(app.toasts()).toEqual([]);
      expect(statusTexts(app)).toEqual(['']);
    });

    it('efface l’erreur avec la recette retirée, puis envoie sans citation', async () => {
      const app = await openWriting();
      await sendRefusedCitation(app);

      await userEvent.click(removeButton(app));
      await app.settle();
      const errorAfterRemoval = app.section().queryByText(RECIPE_GONE);
      await userEvent.click(app.sendButton());
      const retry = await app.nextSend();

      expect(errorAfterRemoval).toBeNull();
      expect(retry.request.body).toEqual({ body: 'Regarde celle-ci', recipeId: null });
      sentWithout('Regarde celle-ci')(retry);
      await app.shown(3);
      await app.settle();
    });

    it('garde la recette citée après un autre échec et la renvoie', async () => {
      const app = await openWriting();
      await app.cite('Tarte aux poireaux');
      await app.draft('Regarde celle-ci');
      await userEvent.click(app.sendButton());
      serverDown(await app.nextSend());
      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.toasts()).toEqual([SERVICE_DOWN]);
      });
      await app.settle();
      const chipAfterFailure = app.citedChip();

      await userEvent.click(app.sendButton());
      const retry = await app.nextSend();

      expect(chipAfterFailure).toBe('Recette citée : Tarte aux poireaux');
      expect(retry.request.body).toEqual({ body: 'Regarde celle-ci', recipeId: 'tarte' });
      sentWithCitation('Regarde celle-ci', TARTE)(retry);
      await app.shown(3);
      await app.settle();
    });

    it('n’a aucune violation axe, recette citée puis refusée', async () => {
      const app = await openWriting();

      await sendRefusedCitation(app);

      expect(app.citedChip()).not.toBeNull();
      expect(await axeViolations(app.root)).toEqual([]);
    });
  });

  it('n’offre pas de citer depuis une conversation en lecture seule', async () => {
    const app = await openConversation([
      catalogueArrival(CATALOGUE),
      threadArrival(CONVERSATION_ID, {
        items: [numbered(1, { fromViewer: true })],
        conversation: { canWrite: false },
      }),
    ]);

    expect(app.section().queryByRole('button', { name: CITE })).toBeNull();
  });
});
