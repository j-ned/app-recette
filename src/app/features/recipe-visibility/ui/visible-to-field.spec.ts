import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal, twoWayBinding } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import type { VisibleTo } from '../../../core/models/recipe-visibility.model';
import { refuse } from '../../auth/testing/auth-page.harness';
import {
  type GroupSummaryBody,
  aGroupSummary,
  isGroupsRead,
} from '../../groups/testing/groups-http';
import { VisibleToField } from './visible-to-field';

const FAMILLE = aGroupSummary({
  id: '6f1c2b0e-4a3d-4c5e-9b7a-1d2e3f4a5b6c',
  name: 'Famille Martin',
});
const COUSINS = aGroupSummary({
  id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
  name: 'Les cousins',
  role: 'member',
});
const NO_GROUP_HELP = 'Rejoignez ou créez un groupe pour partager une recette en privé.';
const READ_FAILURE = 'Vos groupes n’ont pas pu être chargés.';

const normalized = (element: Element): string => element.textContent.replace(/\s+/g, ' ').trim();

const showField = (initial: VisibleTo = { kind: 'public' }) => {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  });
  const value = signal<VisibleTo>(initial);
  const fixture = TestBed.createComponent(VisibleToField, {
    bindings: [twoWayBinding('value', value)],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const host = fixture.nativeElement as HTMLElement;
  const view = within(host);

  const groupsRead = () =>
    vi.waitFor(() => {
      TestBed.tick();
      return httpMock.expectOne(isGroupsRead);
    });
  const serve = async (groups: readonly GroupSummaryBody[]): Promise<void> => {
    (await groupsRead()).flush(groups);
    await fixture.whenStable();
  };
  const failRead = async (): Promise<void> => {
    refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 })(await groupsRead());
    await fixture.whenStable();
  };

  const select = () => view.getByRole('combobox', { name: 'Visible par' });
  const options = () => within(select()).getAllByRole('option').map(normalized);
  const selected = () =>
    Array.from((select() as HTMLSelectElement).selectedOptions).map(normalized);
  const descriptions = () =>
    (select().getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter((id) => id !== '')
      .map((id) => ({ id, target: document.getElementById(id) }));
  const described = () =>
    descriptions().map(({ id, target }) =>
      target === null ? `#${id} absent` : normalized(target),
    );

  return {
    fixture,
    value,
    view,
    serve,
    failRead,
    groupsRead,
    select,
    options,
    selected,
    descriptions,
    described,
  };
};

describe('VisibleToField (champ « Visible par »)', () => {
  it('ne propose que « Tout le monde », sélectionnée, tant que les groupes ne sont pas lus', async () => {
    const field = showField();
    await field.groupsRead();

    expect(field.options()).toEqual(['Tout le monde']);
    expect(field.selected()).toEqual(['Tout le monde']);
    expect(field.value()).toEqual({ kind: 'public' });
  });

  it('propose « Tout le monde » puis les groupes de la personne, triés par nom', async () => {
    const field = showField();

    await field.serve([COUSINS, FAMILLE]);

    expect(field.options()).toEqual(['Tout le monde', 'Famille Martin', 'Les cousins']);
    expect(field.selected()).toEqual(['Tout le monde']);
    expect(field.described().filter((text) => text.startsWith('#'))).toEqual([]);
  });

  it('réserve la recette au groupe choisi, puis la rend à tout le monde', async () => {
    const field = showField();
    await field.serve([COUSINS, FAMILLE]);

    await userEvent.selectOptions(
      field.select(),
      within(field.select()).getByRole('option', { name: 'Famille Martin' }),
    );
    const chosen = field.value();
    await userEvent.selectOptions(
      field.select(),
      within(field.select()).getByRole('option', { name: 'Tout le monde' }),
    );

    expect(chosen).toEqual({ kind: 'group', groupId: FAMILLE.id });
    expect(field.value()).toEqual({ kind: 'public' });
  });

  it('montre le groupe que la valeur liée désigne', async () => {
    const field = showField();
    await field.serve([COUSINS, FAMILLE]);

    field.value.set({ kind: 'group', groupId: COUSINS.id });
    await field.fixture.whenStable();

    expect(field.selected()).toEqual(['Les cousins']);
  });

  it('invite à rejoindre ou créer un groupe quand la personne n’en a aucun', async () => {
    const field = showField();

    await field.serve([]);

    expect(field.options()).toEqual(['Tout le monde']);
    expect(field.described()).toEqual([NO_GROUP_HELP]);
    const links = field
      .descriptions()
      .flatMap(({ target }) => (target === null ? [] : within(target).queryAllByRole('link')));
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/groupes']);
  });

  it('garde « Tout le monde » seule et le dit quand la lecture des groupes échoue', async () => {
    const field = showField();

    await field.failRead();

    expect(field.options()).toEqual(['Tout le monde']);
    expect(field.selected()).toEqual(['Tout le monde']);
    expect(field.value()).toEqual({ kind: 'public' });
    expect(field.described()).toEqual([READ_FAILURE]);
  });
});
