import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { render, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { NavbarComponent } from './navbar';
import { AuthGateway } from '../../features/auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../features/auth/infra/http-auth.gateway';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../features/recipes/infra/http-recipe.gateway';
import { aSessionBody } from '../../features/auth/testing/session-body.builder';

const GET_SESSION = { method: 'GET', url: '/api/auth/get-session' };
const SIGN_OUT = { method: 'POST', url: '/api/auth/sign-out' };
const LIST = { method: 'GET', url: '/api/recipes' };

type Reply = (req: ReturnType<HttpTestingController['expectOne']>) => void;

const renderNavbar = async () => {
  localStorage.clear();
  const result = await render(NavbarComponent, {
    providers: [
      provideRouter([{ path: 'connexion', children: [] }]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  TestBed.tick();
  httpMock.expectOne(LIST).flush([]);
  const view = within(result.fixture.nativeElement as HTMLElement);
  const answerSession = async (body: object | null): Promise<void> => {
    httpMock.expectOne(GET_SESSION).flush(body);
    await result.fixture.whenStable();
  };
  return { ...result, httpMock, view, answerSession };
};

describe('NavbarComponent — session', () => {
  it('n’affiche ni connexion ni déconnexion tant que la session est inconnue', async () => {
    const { view, httpMock } = await renderNavbar();

    httpMock.expectOne(GET_SESSION);

    expect(view.queryByRole('link', { name: 'Se connecter' })).toBeNull();
    expect(view.queryByRole('button', { name: 'Se déconnecter' })).toBeNull();
  });

  it('propose « Se connecter » vers /connexion à un visiteur anonyme', async () => {
    const { view, answerSession } = await renderNavbar();

    await answerSession(null);

    const link = view.getByRole('link', { name: 'Se connecter' });
    expect(link.getAttribute('href')).toBe('/connexion');
    expect(view.queryByRole('button', { name: 'Se déconnecter' })).toBeNull();
  });

  it('mène à la page de connexion quand le visiteur clique « Se connecter »', async () => {
    const { view, answerSession, fixture } = await renderNavbar();
    await answerSession(null);

    await userEvent.click(view.getByRole('link', { name: 'Se connecter' }));
    await fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/connexion');
  });

  it('montre le nom de l’utilisateur connecté et « Se déconnecter »', async () => {
    const { view, answerSession } = await renderNavbar();

    await answerSession(aSessionBody({ name: 'Ana Lefèvre' }));

    expect(view.getByText('Ana Lefèvre')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Se déconnecter' })).toBeTruthy();
    expect(view.queryByRole('link', { name: 'Se connecter' })).toBeNull();
  });

  it('déconnecte côté serveur puis repasse en visiteur anonyme', async () => {
    const { view, answerSession, httpMock } = await renderNavbar();
    await answerSession(aSessionBody({ name: 'Ana Lefèvre' }));

    await userEvent.click(view.getByRole('button', { name: 'Se déconnecter' }));
    httpMock.expectOne(SIGN_OUT).flush({ success: true });

    const link = await view.findByRole('link', { name: 'Se connecter' });
    expect(link.getAttribute('href')).toBe('/connexion');
    expect(view.queryByText('Ana Lefèvre')).toBeNull();
    expect(view.queryByRole('button', { name: 'Se déconnecter' })).toBeNull();
  });

  it('rend le focus au lien « Se connecter » après une déconnexion réussie', async () => {
    const { view, answerSession, httpMock, fixture } = await renderNavbar();
    await answerSession(aSessionBody({ name: 'Ana Lefèvre' }));

    await userEvent.click(view.getByRole('button', { name: 'Se déconnecter' }));
    httpMock.expectOne(SIGN_OUT).flush({ success: true });
    const link = await view.findByRole('link', { name: 'Se connecter' });
    await fixture.whenStable();

    expect(document.activeElement).toBe(link);
  });

  it.each<[string, Reply]>([
    [
      'une erreur serveur',
      (req) => {
        req.flush(null, { status: 500, statusText: 'Internal Server Error' });
      },
    ],
    [
      'une panne réseau',
      (req) => {
        req.error(new ProgressEvent('error'));
      },
    ],
  ])('reste connecté et annonce l’échec de la déconnexion après %s', async (_case, reply) => {
    const { view, answerSession, httpMock } = await renderNavbar();
    await answerSession(aSessionBody({ name: 'Ana Lefèvre' }));

    await userEvent.click(view.getByRole('button', { name: 'Se déconnecter' }));
    reply(httpMock.expectOne(SIGN_OUT));

    const alert = await view.findByRole('alert');
    expect(alert.textContent.trim()).toBe('La déconnexion a échoué. Réessayez.');
    expect(view.getByText('Ana Lefèvre')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Se déconnecter' })).toBeTruthy();
  });
});
