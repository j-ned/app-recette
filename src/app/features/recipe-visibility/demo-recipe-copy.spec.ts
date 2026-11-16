import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { Recipe } from '../../core/models/recipe.model';
import { NotificationStore } from '../../core/notifications/notification-store';
import { shownNotices } from '../../core/notifications/testing/shown-notices';
import { RecipeService } from '../../core/services/recipe.service';
import { visibilityLabelsIn } from '../../shared/ui/testing/visibility-badges';
import { openAccountApp } from '../account/testing/account-app.harness';
import { isGroupsRead } from '../groups/testing/groups-http';
import {
  ANA,
  COPY,
  COPY_SUBMIT,
  COPYABLE_DEMO,
  FAMILLE_GROUP,
  GROUP_FIELD,
  PANEL,
  SOUPE,
  copiedFrom,
  groupsServed,
  quoted,
} from './testing/visibility-fiche';
import { isCopyRequest } from './testing/visibility-http';

const LIST = { method: 'GET', url: '/api/recipes' };
const DEMO_COPY = copiedFrom(COPYABLE_DEMO, 'r-copie');
const COPIED = { kind: 'success', text: `Recette copiée dans ${quoted('Famille Martin')}.` };

const cardOf = (heading: HTMLElement): HTMLElement => {
  let card = heading.parentElement;
  while (card !== null && card.querySelector('img') === null) card = card.parentElement;
  if (card === null) throw new Error(`Aucune carte autour de « ${heading.textContent} »`);
  return card;
};

describe('Copier une recette de démonstration depuis le catalogue', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('une personne connectée ouvre une démonstration, la copie dans son groupe, et la copie apparaît en tête du catalogue avec son badge', async () => {
    const served: readonly Recipe[] = [COPYABLE_DEMO, SOUPE];
    const app = await openAccountApp('/', ANA, [
      {
        request: LIST,
        reply: (req) => {
          req.flush(served);
        },
      },
    ]);
    const demoCards = () =>
      app.main().getAllByRole('heading', { level: 3, name: COPYABLE_DEMO.title }).map(cardOf);
    const [demoCard] = demoCards();
    if (demoCard === undefined) throw new Error('carte de la démonstration attendue');

    await userEvent.click(within(demoCard).getByRole('button', { name: COPYABLE_DEMO.title }));
    await app.settle();
    const panel = await vi.waitFor(() => {
      TestBed.tick();
      return app.view.getByRole('group', { name: PANEL });
    });
    await userEvent.click(within(panel).getByRole('button', { name: COPY }));
    groupsServed([FAMILLE_GROUP])(await app.pending(isGroupsRead));
    await app.settle();
    const dialog = await vi.waitFor(() => {
      TestBed.tick();
      return app.view.getByRole('dialog', { name: COPY });
    });
    await userEvent.selectOptions(
      within(dialog).getByRole('combobox', { name: GROUP_FIELD }),
      within(dialog).getByRole('option', { name: 'Famille Martin' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: COPY_SUBMIT }));
    const request = await app.pending(isCopyRequest(COPYABLE_DEMO.id));
    request.flush(DEMO_COPY, { status: 201, statusText: 'Created' });
    await app.settle();

    expect(request.request.body).toEqual({ groupId: FAMILLE_GROUP.id });
    expect(shownNotices(TestBed.inject(NotificationStore))).toEqual([COPIED]);
    expect(
      TestBed.inject(RecipeService)
        .recipes()
        .map((recipe) => recipe.id),
    ).toEqual(['r-copie', 'r-1', 'r-2']);
    const badged = demoCards()
      .map(visibilityLabelsIn)
      .filter((labels) => labels.length > 0);
    expect(badged.length).toBeGreaterThan(0);
    expect(badged).toEqual(badged.map(() => ['Groupe Famille Martin']));
  });
});
