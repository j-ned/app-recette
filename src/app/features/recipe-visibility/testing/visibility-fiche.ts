import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { asDialog } from '../../../../testing/dialog-polyfill';
import type { Recipe } from '../../../core/models/recipe.model';
import { RecipeService } from '../../../core/services/recipe.service';
import { visibilityLabelsIn } from '../../../shared/ui/testing/visibility-badges';
import { type Reply, refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import {
  type GroupSummaryBody,
  aGroupSummary,
  isGroupsRead,
} from '../../groups/testing/groups-http';
import { openModeratedFiche } from '../../moderation/testing/moderated-fiche';
import {
  COPYABLE,
  FAMILLE_MARTIN,
  aGroupRecipe,
  aRecipe,
} from '../../recipes/testing/recipe.builder';
import { LIST } from '../../recipes/testing/write-failures';
import {
  isAnyCopyRequest,
  isAnyVisibilityChange,
  isCopyRequest,
  isVisibilityChange,
} from './visibility-http';

export const ANA = aSessionBody();
export const SOUPE = aRecipe({ id: 'r-2', title: 'Soupe au pistou', canEdit: false });

/** Démonstration sans auteur telle que servie à une personne connectée. */
export const COPYABLE_DEMO = aRecipe({
  id: 'r-1',
  title: 'Pizza de démonstration',
  canEdit: false,
  ...COPYABLE,
});

export const FAMILLE_GROUP = aGroupSummary({ id: FAMILLE_MARTIN.id, name: FAMILLE_MARTIN.name });
export const COUSINS_GROUP = aGroupSummary({
  id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
  name: 'Les cousins',
  role: 'member',
});

export const PANEL = 'Visibilité';
export const PUBLISH = 'Rendre publique';
export const RESERVE = 'Réserver à un groupe';
export const RESERVE_SUBMIT = 'Réserver';
export const GROUP_FIELD = 'Groupe';
export const COPY = 'Copier dans un groupe';
export const COPY_SUBMIT = 'Copier';

const NBSP = '\u00a0';

export const quoted = (text: string): string => `«${NBSP}${text}${NBSP}»`;

export const publishedFrom = (recipe: Recipe): Recipe =>
  aRecipe({ ...recipe, ...COPYABLE, visibility: { kind: 'public' } });

export const reservedFrom = (recipe: Recipe): Recipe => aGroupRecipe(FAMILLE_MARTIN, recipe);

export const copiedFrom = (recipe: Recipe, id: string): Recipe =>
  aGroupRecipe(FAMILLE_MARTIN, { ...recipe, id, canEdit: true, hiddenAt: null });

export const groupsServed =
  (groups: readonly GroupSummaryBody[]): Reply =>
  (req) => {
    req.flush(groups);
  };

export const groupsReadFailed = refuse(500, {
  type: 'about:blank',
  title: 'Erreur interne',
  status: 500,
});

// Espaces ordinaires seulement : l'espace insécable des guillemets reste comparé tel quel.
const spoken = (text: string): string => text.replace(/[ \t\r\n]+/g, ' ').trim();

export interface VisibilityFicheOptions {
  readonly session?: object | null;
}

/** Fiche du shell ouverte sur `recipe`, une autre recette au catalogue, blocs différés chargés. */
export async function openVisibilityFiche(
  recipe: Recipe,
  { session = ANA }: VisibilityFicheOptions = {},
) {
  const otherRecipes = [SOUPE];
  const fiche = await openModeratedFiche(recipe, { session, otherRecipes });
  const { view, httpMock, fixture, loaded, nextRequest, describedTexts } = fiche;
  const root = fixture.nativeElement as HTMLElement;

  let current = recipe;
  let copiesServed: readonly Recipe[] = [];
  const served =
    (updated: Recipe): Reply =>
    (req) => {
      current = updated;
      req.flush(updated);
    };
  const copied =
    (copy: Recipe): Reply =>
    (req) => {
      copiesServed = [copy, ...copiesServed];
      req.flush(copy, { status: 201, statusText: 'Created' });
    };

  // Une relecture du catalogue, si l'écran en fait une, reçoit l'état servi en dernier.
  const answerRereads = (): void => {
    TestBed.tick();
    for (const req of httpMock.match(LIST)) req.flush([...copiesServed, current, ...otherRecipes]);
  };
  const settle = async (): Promise<void> => {
    answerRereads();
    let stable = false;
    const stability = fixture.whenStable().then(() => {
      stable = true;
    });
    await vi.waitFor(
      () => {
        if (stable) return;
        answerRereads();
        throw new Error('fiche pas encore stable');
      },
      { timeout: 4000 },
    );
    await stability;
    TestBed.tick();
  };

  const panel = () => loaded(() => view.getByRole('group', { name: PANEL }));
  const panels = () => view.queryAllByRole('group', { name: PANEL });
  const actions = async () => fiche.namesOf(within(await panel()).getAllByRole('button'));
  const action = async (name: string) => within(await panel()).getByRole('button', { name });
  const visibilityButtons = () =>
    view.queryAllByRole('button', {
      name: /^(Rendre publique|Réserver à un groupe|Copier dans un groupe)$/,
    });
  const statement = async (): Promise<string> => {
    const clone = (await panel()).cloneNode(true) as HTMLElement;
    for (const button of Array.from(clone.querySelectorAll('button'))) button.remove();
    return spoken(clone.textContent);
  };
  const badges = () => visibilityLabelsIn(root);
  const shownInCatalogue = (id: string) => fiche.catalogue().find((r) => r.id === id);
  const groupsReads = () => {
    TestBed.tick();
    return httpMock.match(isGroupsRead);
  };
  const changes = () => {
    TestBed.tick();
    return httpMock.match(isAnyVisibilityChange);
  };
  const change = () => nextRequest(isVisibilityChange(recipe.id));
  const copies = () => {
    TestBed.tick();
    return httpMock.match(isAnyCopyRequest);
  };
  const copyRequest = () => nextRequest(isCopyRequest(recipe.id));
  const shownRecipeId = () => TestBed.inject(RecipeService).selectedRecipe()?.id ?? null;
  const ficheHeading = () => view.getByRole('heading', { level: 2, name: recipe.title });

  const askToPublish = async () => {
    const opener = await action(PUBLISH);
    await userEvent.click(opener);
    const dialog = await loaded(() =>
      asDialog(
        view.getByRole('alertdialog', { name: `Rendre ${quoted(recipe.title)} publique ?` }),
      ),
    );
    return { opener, dialog, inside: within(dialog) };
  };

  const publish = async (reply: Reply) => {
    const { opener, inside } = await askToPublish();
    await userEvent.click(inside.getByRole('button', { name: PUBLISH }));
    const request = await change();
    reply(request);
    await settle();
    return { opener, request };
  };

  const groupPicker = async (opener: HTMLElement, heading: string, submitName: string) => {
    const dialog = await loaded(() => asDialog(view.getByRole('dialog', { name: heading })));
    const inside = within(dialog);
    const field = () => inside.getByRole('combobox', { name: GROUP_FIELD });
    const select = () => field() as HTMLSelectElement;
    const groupOptions = () =>
      Array.from(select().options)
        .filter((option) => option.value !== '')
        .map((option) => spoken(option.textContent));
    const chosen = () => Array.from(select().selectedOptions).map((option) => option.value);
    const choose = async (name: string): Promise<void> => {
      await userEvent.selectOptions(field(), inside.getByRole('option', { name }));
    };
    const submit = () => inside.getByRole('button', { name: submitName });
    const described = () => describedTexts(field()).map(spoken);
    const links = () =>
      (field().getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .filter((id) => id !== '')
        .flatMap((id) => {
          const target = document.getElementById(id);
          return target === null ? [] : within(target).queryAllByRole('link');
        });
    return {
      opener,
      dialog,
      inside,
      field,
      groupOptions,
      chosen,
      choose,
      submit,
      described,
      links,
    };
  };

  const reservationDialog = (opener: HTMLElement) => groupPicker(opener, RESERVE, RESERVE_SUBMIT);
  const copyDialog = (opener: HTMLElement) => groupPicker(opener, COPY, COPY_SUBMIT);

  const openReservation = async (reply: Reply = groupsServed([COUSINS_GROUP, FAMILLE_GROUP])) => {
    const opener = await action(RESERVE);
    await userEvent.click(opener);
    reply(await nextRequest(isGroupsRead));
    await settle();
    return reservationDialog(opener);
  };

  const reserve = async (groupName: string, reply: Reply) => {
    const dialog = await openReservation();
    await dialog.choose(groupName);
    await userEvent.click(dialog.submit());
    const request = await change();
    reply(request);
    await settle();
    return { ...dialog, request };
  };

  const openCopy = async (reply: Reply = groupsServed([COUSINS_GROUP, FAMILLE_GROUP])) => {
    const opener = await action(COPY);
    await userEvent.click(opener);
    reply(await nextRequest(isGroupsRead));
    await settle();
    return copyDialog(opener);
  };

  const copy = async (groupName: string, reply: Reply) => {
    const dialog = await openCopy();
    await dialog.choose(groupName);
    await userEvent.click(dialog.submit());
    const request = await copyRequest();
    reply(request);
    await settle();
    return { ...dialog, request };
  };

  return {
    ...fiche,
    root,
    served,
    copied,
    settle,
    panel,
    panels,
    actions,
    action,
    visibilityButtons,
    statement,
    badges,
    shownInCatalogue,
    groupsReads,
    changes,
    change,
    copies,
    copyRequest,
    shownRecipeId,
    ficheHeading,
    askToPublish,
    publish,
    reservationDialog,
    openReservation,
    reserve,
    copyDialog,
    openCopy,
    copy,
  };
}

export type VisibilityFiche = Awaited<ReturnType<typeof openVisibilityFiche>>;
