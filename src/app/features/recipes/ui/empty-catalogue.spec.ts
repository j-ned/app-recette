import { inputBinding, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { within } from '@testing-library/angular';
import { EmptyCatalogue } from './empty-catalogue';

type SessionStatus = 'loading' | 'anonymous' | 'authenticated';

const EMPTY_TITLE = 'Le catalogue attend sa première recette';

const showEmptyCatalogue = async (initial: SessionStatus) => {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const session = signal<SessionStatus>(initial);
  const fixture = TestBed.createComponent(EmptyCatalogue, {
    bindings: [inputBinding('session', session)],
  });
  await fixture.whenStable();
  const view = within(fixture.nativeElement as HTMLElement);
  const links = () =>
    view.queryAllByRole('link').map((link) => [link.textContent.trim(), link.getAttribute('href')]);
  const setSession = async (status: SessionStatus) => {
    session.set(status);
    await fixture.whenStable();
  };
  return { view, links, setSession };
};

describe('EmptyCatalogue', () => {
  it.each([
    { session: 'loading' as const, links: [] },
    {
      session: 'anonymous' as const,
      links: [
        ['Se connecter pour publier', '/connexion?returnUrl=%2Frecettes%2Fnouvelle'],
        ['Créer un compte', '/inscription?returnUrl=%2Frecettes%2Fnouvelle'],
      ],
    },
    {
      session: 'authenticated' as const,
      links: [
        ['Créer ma première recette', '/recettes/nouvelle'],
        ['Importer depuis un site', '/recettes/nouvelle?import=1'],
      ],
    },
  ])('propose exactement les actions de la session « $session »', async ({ session, links }) => {
    const shown = await showEmptyCatalogue(session);

    expect(
      shown.view.getAllByRole('heading', { level: 1 }).map((h) => h.textContent.trim()),
    ).toEqual([EMPTY_TITLE]);
    expect(shown.links()).toEqual(links);
  });

  it('fait apparaître les actions du visiteur seulement une fois la session connue', async () => {
    const shown = await showEmptyCatalogue('loading');
    const whileUnknown = shown.links();

    await shown.setSession('anonymous');

    expect(whileUnknown).toEqual([]);
    expect(shown.links().map(([name]) => name)).toEqual([
      'Se connecter pour publier',
      'Créer un compte',
    ]);
  });
});
