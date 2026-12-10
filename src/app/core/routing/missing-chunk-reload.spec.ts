import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withNavigationErrorHandler } from '@angular/router';
import { PageReload, reloadOnMissingChunk } from './missing-chunk-reload';

const MISSING_CHUNK = new TypeError(
  'Failed to fetch dynamically imported module: https://recetteflix.example/chunk-AB12.js',
);

const navigateTo = async (url: string, failure: Error) => {
  const reload = vi.fn<(url: string) => void>();
  TestBed.configureTestingModule({
    providers: [
      provideRouter(
        [
          { path: 'compte', loadComponent: () => Promise.reject(failure) },
          { path: 'groupes', loadComponent: () => Promise.reject(failure) },
        ],
        withNavigationErrorHandler(reloadOnMissingChunk),
      ),
      { provide: PageReload, useValue: reload },
    ],
  });
  const router = TestBed.inject(Router);
  const go = (target: string) =>
    router.navigateByUrl(target).then(
      () => undefined,
      () => undefined,
    );
  await go(url);
  return { reload, go };
};

describe('Chunk introuvable après un déploiement', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    sessionStorage.clear();
  });

  it('recharge la page sur l’adresse demandée quand son chunk a disparu', async () => {
    const { reload } = await navigateTo('/compte?onglet=securite', MISSING_CHUNK);

    expect(reload.mock.calls).toEqual([['/compte?onglet=securite']]);
  });

  it.each([
    ['Chrome', 'Failed to fetch dynamically imported module: https://x.example/a.js'],
    ['Firefox', 'error loading dynamically imported module: https://x.example/a.js'],
    ['Safari', 'Importing a module script failed.'],
  ])('reconnaît le message de %s', async (_browser, message) => {
    const { reload } = await navigateTo('/compte', new TypeError(message));

    expect(reload.mock.calls).toEqual([['/compte']]);
  });

  it('ne recharge pas une seconde fois dans les 30 secondes, pour ne pas boucler', async () => {
    const { reload, go } = await navigateTo('/compte', MISSING_CHUNK);

    vi.setSystemTime(new Date('2026-12-10T10:00:29Z'));
    await go('/groupes');

    expect(reload.mock.calls).toEqual([['/compte']]);
  });

  it('recharge de nouveau une fois les 30 secondes passées', async () => {
    const { reload, go } = await navigateTo('/compte', MISSING_CHUNK);

    vi.setSystemTime(new Date('2026-12-10T10:00:31Z'));
    await go('/groupes');

    expect(reload.mock.calls).toEqual([['/compte'], ['/groupes']]);
  });

  it.each([
    ['une erreur d’un autre type', new Error('Failed to fetch dynamically imported module')],
    ['une autre erreur de type', new TypeError('Cannot read properties of undefined')],
  ])('ne recharge pas pour %s', async (_case, failure) => {
    const { reload } = await navigateTo('/compte', failure);

    expect(reload.mock.calls).toEqual([]);
  });
});
