import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { routes } from '../../../app.routes';
import { AuthGateway } from '../domain/auth.gateway';
import { HttpAuthGateway } from '../infra/http-auth.gateway';
import { SessionStore } from '../session.store';
import { RecipeGateway } from '../../recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../recipes/infra/http-recipe.gateway';
import { aSessionBody, aSessionUser, aSignInResponse } from '../testing/session-body.builder';

const GET_SESSION = { method: 'GET', url: '/api/auth/get-session' };
const SIGN_IN = { method: 'POST', url: '/api/auth/sign-in/email' };
const RESEND = { method: 'POST', url: '/api/auth/send-verification-email' };

const EMAIL = 'ana@example.com';
const PASSWORD = 'pates-au-pistou-du-dimanche';

type Reply = (req: ReturnType<HttpTestingController['expectOne']>) => void;

const openSignIn = async (url: string) => {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: 'recettes/nouvelle', children: [] }, ...routes]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const session = TestBed.inject(SessionStore);
  httpMock.expectOne(GET_SESSION).flush(null);
  await TestBed.inject(ApplicationRef).whenStable();

  const harness = await RouterTestingHarness.create();
  const navigation = await harness.navigateByUrl(url).then(
    () => 'arrivé',
    (error: unknown) => error,
  );
  expect(navigation).toBe('arrivé');
  await harness.fixture.whenStable();

  const router = TestBed.inject(Router);
  const view = within(harness.fixture.nativeElement as HTMLElement);
  const settle = () => harness.fixture.whenStable();
  const submit = async (email = EMAIL, password = PASSWORD): Promise<void> => {
    await userEvent.type(view.getByLabelText('Email'), email);
    await userEvent.type(view.getByLabelText('Mot de passe'), password);
    await userEvent.click(view.getByRole('button', { name: 'Se connecter' }));
  };
  return { httpMock, session, router, view, settle, submit };
};

const refuse =
  (status: number, body: object | null, headers: Record<string, string> = {}): Reply =>
  (req) => {
    req.flush(body, { status, statusText: 'Refus', headers });
  };

describe('SignInPage — /connexion', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('déplace le focus sur le titre de la page à l’arrivée', async () => {
    const { view } = await openSignIn('/connexion');

    const title = view.getByRole('heading', { level: 1, name: 'Connexion' });
    expect(document.activeElement).toBe(title);
  });

  it('associe un libellé à chaque champ du formulaire', async () => {
    const { view } = await openSignIn('/connexion');

    expect(view.getByLabelText('Email').getAttribute('type')).toBe('email');
    expect(view.getByLabelText('Mot de passe').getAttribute('type')).toBe('password');
  });

  it('n’appelle pas le serveur tant que l’email et le mot de passe ne sont pas saisis', async () => {
    const { view, httpMock, settle } = await openSignIn('/connexion');

    await userEvent.click(view.getByRole('button', { name: 'Se connecter' }));
    await settle();

    expect(httpMock.match(SIGN_IN)).toHaveLength(0);
  });

  describe('quand la connexion réussit', () => {
    it('envoie l’email et le mot de passe, ouvre la session puis revient à l’intention initiale', async () => {
      const { submit, httpMock, session, router, settle } = await openSignIn(
        '/connexion?returnUrl=%2Frecettes%2Fnouvelle',
      );

      await submit();
      const signIn = httpMock.expectOne(SIGN_IN);
      expect(signIn.request.body).toEqual({ email: EMAIL, password: PASSWORD });
      signIn.flush(aSignInResponse());
      await settle();
      httpMock.expectOne(GET_SESSION).flush(aSessionBody());
      await settle();

      await vi.waitFor(() => {
        expect(router.url).toBe('/recettes/nouvelle');
      });
      expect(session.state()).toEqual({ status: 'authenticated', user: aSessionUser() });
    });

    it.each([
      ['sans returnUrl', '/connexion'],
      ['avec un returnUrl absolu externe', '/connexion?returnUrl=https%3A%2F%2Fevil.example'],
      ['avec un returnUrl protocol-relative', '/connexion?returnUrl=%2F%2Fevil.example'],
      ['avec un returnUrl à antislash', '/connexion?returnUrl=%2F%5Cevil.example'],
    ])('revient au catalogue %s', async (_case: string, url: string) => {
      const { submit, httpMock, router, settle } = await openSignIn(url);

      await submit();
      httpMock.expectOne(SIGN_IN).flush(aSignInResponse());
      await settle();
      httpMock.expectOne(GET_SESSION).flush(aSessionBody());
      await settle();

      await vi.waitFor(() => {
        expect(router.url).toBe('/');
      });
    });
  });

  describe('quand la connexion est acceptée mais la session relue reste vide', () => {
    it('annonce un échec générique sans quitter la page ni ouvrir de session', async () => {
      const { submit, httpMock, session, router, view, settle } = await openSignIn(
        '/connexion?returnUrl=%2Frecettes%2Fnouvelle',
      );

      await submit();
      httpMock.expectOne(SIGN_IN).flush(aSignInResponse());
      await settle();
      httpMock.expectOne(GET_SESSION).flush(null);
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('La connexion a échoué. Réessayez plus tard.');
      expect(router.url).toBe('/connexion?returnUrl=%2Frecettes%2Fnouvelle');
      expect(session.state()).toEqual({ status: 'anonymous' });
    });
  });

  describe('quand la connexion est refusée', () => {
    it('annonce des identifiants incorrects sans ouvrir de session ni quitter la page', async () => {
      const { submit, httpMock, session, router, view, settle } = await openSignIn(
        '/connexion?returnUrl=%2Frecettes%2Fnouvelle',
      );

      await submit();
      refuse(401, { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' })(
        httpMock.expectOne(SIGN_IN),
      );
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('Email ou mot de passe incorrect.');
      httpMock.expectNone(GET_SESSION);
      expect(session.state()).toEqual({ status: 'anonymous' });
      expect(router.url).toBe('/connexion?returnUrl=%2Frecettes%2Fnouvelle');
    });

    it('annonce le délai d’attente quand les tentatives sont limitées', async () => {
      const { submit, httpMock, view, settle } = await openSignIn('/connexion');

      await submit();
      refuse(
        429,
        { type: 'about:blank', title: 'Trop de requêtes', status: 429 },
        { 'Retry-After': '30' },
      )(httpMock.expectOne(SIGN_IN));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('Trop de tentatives. Réessayez dans 30 secondes.');
    });

    it('annonce une attente indéterminée quand la limite ne précise aucun délai', async () => {
      const { submit, httpMock, view, settle } = await openSignIn('/connexion');

      await submit();
      refuse(429, { type: 'about:blank', title: 'Trop de requêtes', status: 429 })(
        httpMock.expectOne(SIGN_IN),
      );
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe(
        'Trop de tentatives. Réessayez dans quelques instants.',
      );
    });

    it.each<[string, Reply]>([
      ['une erreur serveur', refuse(500, null)],
      [
        'une panne réseau',
        (req) => {
          req.error(new ProgressEvent('error'));
        },
      ],
    ])('annonce un échec générique après %s', async (_case, reply) => {
      const { submit, httpMock, view, settle } = await openSignIn('/connexion');

      await submit();
      reply(httpMock.expectOne(SIGN_IN));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('La connexion a échoué. Réessayez plus tard.');
    });
  });

  describe('quand l’adresse n’est pas vérifiée', () => {
    const refuseUnverified = refuse(403, {
      code: 'EMAIL_NOT_VERIFIED',
      message: 'Email not verified',
    });

    it('le dit et propose de renvoyer l’email de vérification', async () => {
      const { submit, httpMock, view, settle } = await openSignIn('/connexion');

      await submit();
      refuseUnverified(httpMock.expectOne(SIGN_IN));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe(
        'Confirmez votre adresse email avant de vous connecter.',
      );
      expect(view.getByRole('button', { name: /renvoyer l[’']email/i })).toBeTruthy();
    });

    it('renvoie l’email vers l’intention initiale validée et confirme l’envoi', async () => {
      const { submit, httpMock, view, router, settle } = await openSignIn(
        '/connexion?returnUrl=%2Frecettes%2Fnouvelle',
      );
      await submit();
      refuseUnverified(httpMock.expectOne(SIGN_IN));
      await settle();

      await userEvent.click(await view.findByRole('button', { name: /renvoyer l[’']email/i }));
      const resend = httpMock.expectOne(RESEND);
      expect(resend.request.body).toEqual({ email: EMAIL, callbackURL: '/recettes/nouvelle' });
      resend.flush({ status: true });
      await settle();

      const status = await view.findByRole('status');
      expect(status.textContent.trim()).toBe(
        'Email de vérification renvoyé. Consultez votre boîte de réception.',
      );
      expect(router.url).toBe('/connexion?returnUrl=%2Frecettes%2Fnouvelle');
    });

    it('ne transmet jamais un returnUrl externe comme destination du lien de vérification', async () => {
      const { submit, httpMock, view, settle } = await openSignIn(
        '/connexion?returnUrl=%2F%2Fevil.example',
      );
      await submit();
      refuseUnverified(httpMock.expectOne(SIGN_IN));
      await settle();

      await userEvent.click(await view.findByRole('button', { name: /renvoyer l[’']email/i }));

      expect(httpMock.expectOne(RESEND).request.body).toEqual({ email: EMAIL, callbackURL: '/' });
    });

    it.each<[string, Reply]>([
      ['une erreur serveur', refuse(500, null)],
      [
        'une panne réseau',
        (req) => {
          req.error(new ProgressEvent('error'));
        },
      ],
    ])('signale l’échec du renvoi après %s', async (_case, reply) => {
      const { submit, httpMock, view, settle } = await openSignIn('/connexion');
      await submit();
      refuseUnverified(httpMock.expectOne(SIGN_IN));
      await settle();

      await userEvent.click(await view.findByRole('button', { name: /renvoyer l[’']email/i }));
      reply(httpMock.expectOne(RESEND));
      await settle();

      const status = await view.findByRole('status');
      expect(status.textContent.trim()).toBe(
        'L’email n’a pas pu être renvoyé. Réessayez plus tard.',
      );
    });
  });

  describe('pendant l’envoi', () => {
    it('n’envoie qu’une requête malgré une seconde soumission', async () => {
      const { submit, view, httpMock, settle } = await openSignIn('/connexion');

      await submit();
      await settle();
      await userEvent.click(view.getByRole('button', { name: 'Se connecter' }));
      await settle();

      expect(httpMock.match(SIGN_IN)).toHaveLength(1);
    });

    it('permet une nouvelle tentative une fois la réponse reçue', async () => {
      const { submit, view, httpMock, settle } = await openSignIn('/connexion');
      await submit();
      refuse(401, { code: 'INVALID_EMAIL_OR_PASSWORD' })(httpMock.expectOne(SIGN_IN));
      await settle();

      await userEvent.click(view.getByRole('button', { name: 'Se connecter' }));
      await settle();

      expect(httpMock.match(SIGN_IN)).toHaveLength(1);
    });
  });
});
