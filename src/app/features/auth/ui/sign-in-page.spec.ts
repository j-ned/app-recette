import { TestBed } from '@angular/core/testing';
import userEvent from '@testing-library/user-event';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { shownNotices } from '../../../core/notifications/testing/shown-notices';
import { BrowserLocation } from '../infra/browser-location';
import {
  aSessionBody,
  aSessionUser,
  aSignInResponse,
  aTwoFactorChallenge,
} from '../testing/session-body.builder';
import {
  GET_SESSION,
  type Reply,
  describedBy,
  networkFailure,
  openAuthPage,
  pathOf,
  refuse,
  tooManyAttempts,
} from '../testing/auth-page.harness';

const SIGN_IN = { method: 'POST', url: '/api/auth/sign-in/email' };
const RESEND = { method: 'POST', url: '/api/auth/send-verification-email' };
const MAGIC_LINK = { method: 'POST', url: '/api/auth/sign-in/magic-link' };
const SOCIAL = { method: 'POST', url: '/api/auth/sign-in/social' };

const EMAIL = 'ana@example.com';
const WELCOME = { kind: 'success', text: 'Connexion réussie. Bienvenue, Ana Lefèvre !' } as const;
const notices = () => shownNotices(TestBed.inject(NotificationStore));
const PASSWORD = 'pates-au-pistou-du-dimanche';

const openSignIn = async (url: string) => {
  const assign = vi.fn<(target: string) => void>();
  const page = await openAuthPage(url, [{ provide: BrowserLocation, useValue: { assign } }]);
  expect(page.navigation).toBe('arrivé');
  const { view } = page;
  const submit = async (email = EMAIL, password = PASSWORD): Promise<void> => {
    await userEvent.type(view.getByLabelText('Email'), email);
    await userEvent.type(view.getByLabelText('Mot de passe'), password);
    await userEvent.click(view.getByRole('button', { name: 'Se connecter' }));
  };
  return { ...page, submit, assign };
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

  it('prévient qu’un compte créé par Google ou par lien de connexion accepte les conditions', async () => {
    const { view } = await openSignIn('/connexion');

    expect(
      view.getByText(
        /^En créant votre compte avec Google ou par lien de connexion, vous acceptez les conditions générales d’utilisation et la politique de confidentialité\.$/,
      ),
    ).toBeTruthy();
    expect(
      [
        view.getByRole('link', { name: 'Lire les conditions générales d’utilisation' }),
        view.getByRole('link', { name: 'Lire la politique de confidentialité' }),
      ].map((link) => link.getAttribute('href')),
    ).toEqual(['/cgu', '/confidentialite']);
  });

  it('associe un libellé à chaque champ du formulaire', async () => {
    const { view } = await openSignIn('/connexion');

    expect(view.getByLabelText('Email').getAttribute('type')).toBe('email');
    expect(view.getByLabelText('Mot de passe').getAttribute('type')).toBe('password');
  });

  it('déclare la finalité de chaque champ pour le remplissage automatique', async () => {
    const { view } = await openSignIn('/connexion');

    expect(view.getByLabelText('Email').getAttribute('autocomplete')).toBe('email');
    expect(view.getByLabelText('Mot de passe').getAttribute('autocomplete')).toBe(
      'current-password',
    );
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
    it('souhaite la bienvenue par un seul toast de succès en revenant à l’intention initiale', async () => {
      const { submit, httpMock, router, settle } = await openSignIn(
        '/connexion?returnUrl=%2Frecettes%2Fnouvelle',
      );

      await submit();
      httpMock.expectOne(SIGN_IN).flush(aSignInResponse());
      await settle();
      expect(notices()).toEqual([]);
      httpMock.expectOne(GET_SESSION).flush(aSessionBody());

      await vi.waitFor(() => {
        expect(router.url).toBe('/recettes/nouvelle');
      });
      expect(notices()).toEqual([WELCOME]);
    });

    it('souhaite la bienvenue sans nom quand la session n’en a pas', async () => {
      const { submit, httpMock, router, settle } = await openSignIn('/connexion');

      await submit();
      httpMock.expectOne(SIGN_IN).flush(aSignInResponse());
      await settle();
      httpMock.expectOne(GET_SESSION).flush(aSessionBody({ name: '  ' }));

      await vi.waitFor(() => {
        expect(router.url).toBe('/');
      });
      expect(notices()).toEqual([{ kind: 'success', text: 'Connexion réussie. Bienvenue !' }]);
    });
  });

  describe('quand l’intention initiale porte encore la marque d’un retour de connexion', () => {
    const MARKED_RETURN =
      '/connexion?returnUrl=%2Fcompte%2Ffavoris%3Ftri%3Drecent%26connexion%3Dreussie%23liste';

    it('ne garde pas la marque dans l’adresse atteinte après la connexion, d’où un second toast au rechargement', async () => {
      const { submit, httpMock, router, settle } = await openSignIn(MARKED_RETURN);

      await submit();
      httpMock.expectOne(SIGN_IN).flush(aSignInResponse());
      await settle();
      httpMock.expectOne(GET_SESSION).flush(aSessionBody());

      await vi.waitFor(() => {
        expect(router.url).toBe('/compte/favoris?tri=recent#liste');
      });
      expect(notices()).toEqual([WELCOME]);
    });

    it('ne transmet pas la marque à l’inscription', async () => {
      const { view } = await openSignIn(MARKED_RETURN);

      expect(view.getByRole('link', { name: 'Créer un compte' }).getAttribute('href')).toBe(
        '/inscription?returnUrl=%2Fcompte%2Ffavoris%3Ftri%3Drecent%23liste',
      );
    });

    it('ne transmet pas la marque au second facteur', async () => {
      const { submit, httpMock, router } = await openSignIn(MARKED_RETURN);

      await submit();
      httpMock.expectOne(SIGN_IN).flush(aTwoFactorChallenge());

      await vi.waitFor(() => {
        expect(router.url).toBe(
          '/connexion/second-facteur?returnUrl=%2Fcompte%2Ffavoris%3Ftri%3Drecent%23liste',
        );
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

    it('ne souhaite pas la bienvenue, l’échec restant annoncé en ligne', async () => {
      const { submit, httpMock, view, settle } = await openSignIn('/connexion');

      await submit();
      httpMock.expectOne(SIGN_IN).flush(aSignInResponse());
      await settle();
      httpMock.expectOne(GET_SESSION).flush(null);
      await settle();

      await view.findByRole('alert');
      expect(notices()).toEqual([]);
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

    it('annonce un compte suspendu sans ouvrir de session ni quitter la page', async () => {
      const { submit, httpMock, session, router, view, settle } = await openSignIn('/connexion');

      await submit();
      refuse(403, { code: 'BANNED_USER', message: 'Ce compte est suspendu.' })(
        httpMock.expectOne(SIGN_IN),
      );
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe(
        'Ce compte est suspendu. Vous ne pouvez plus vous connecter pour le moment.',
      );
      httpMock.expectNone(GET_SESSION);
      expect(session.state()).toEqual({ status: 'anonymous' });
      expect(router.url).toBe('/connexion');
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

    it.each<[string, Reply]>([
      [
        'des identifiants incorrects',
        refuse(401, { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' }),
      ],
      ['trop de tentatives', tooManyAttempts],
      ['une erreur serveur', refuse(500, null)],
      ['une panne réseau', networkFailure],
    ])('ne montre aucun toast après %s, l’échec restant en ligne', async (_case, reply) => {
      const { submit, httpMock, view, settle } = await openSignIn('/connexion');

      await submit();
      reply(httpMock.expectOne(SIGN_IN));
      await settle();

      await view.findByRole('alert');
      expect(notices()).toEqual([]);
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
      expect(resend.request.body).toEqual({
        email: EMAIL,
        callbackURL: '/recettes/nouvelle?connexion=reussie',
      });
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

      expect(httpMock.expectOne(RESEND).request.body).toEqual({
        email: EMAIL,
        callbackURL: '/?connexion=reussie',
      });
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
  describe('quand la saisie est invalide', () => {
    it('place le focus sur le premier champ en erreur et y relie le message', async () => {
      const { view, settle } = await openSignIn('/connexion');

      await userEvent.click(view.getByRole('button', { name: 'Se connecter' }));
      await settle();

      const email = view.getByLabelText('Email');
      expect(document.activeElement).toBe(email);
      expect(email.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(email)).toBe('Saisissez une adresse email valide.');
    });

    it('place le focus sur le mot de passe quand seul lui manque', async () => {
      const { view, httpMock, settle } = await openSignIn('/connexion');

      await userEvent.type(view.getByLabelText('Email'), EMAIL);
      await userEvent.click(view.getByRole('button', { name: 'Se connecter' }));
      await settle();

      const password = view.getByLabelText('Mot de passe');
      expect(document.activeElement).toBe(password);
      expect(describedBy(password)).toBe('Saisissez votre mot de passe.');
      expect(httpMock.match(SIGN_IN)).toHaveLength(0);
    });
  });

  describe('vers les autres parcours', () => {
    it.each([
      ['Créer un compte', '/inscription'],
      ['Mot de passe oublié ?', '/mot-de-passe-oublie'],
    ])('le lien « %s » mène à %s', async (name: string, path: string) => {
      const { view, router } = await openSignIn('/connexion');

      await userEvent.click(view.getByRole('link', { name }));

      await vi.waitFor(() => {
        expect(pathOf(router.url)).toBe(path);
      });
    });
  });

  describe('transmission de l’intention à l’inscription', () => {
    it.each([
      [
        'un retour interne',
        '/connexion?returnUrl=%2Frecettes%2Fnouvelle',
        '/inscription?returnUrl=%2Frecettes%2Fnouvelle',
      ],
      ['aucun retour', '/connexion', '/inscription'],
      [
        'un retour absolu externe',
        '/connexion?returnUrl=https%3A%2F%2Fevil.example',
        '/inscription',
      ],
      ['un retour protocol-relative', '/connexion?returnUrl=%2F%2Fevil.example', '/inscription'],
    ])(
      'le lien « Créer un compte » reprend %s validé',
      async (_case: string, url: string, href: string) => {
        const { view } = await openSignIn(url);

        expect(view.getByRole('link', { name: 'Créer un compte' }).getAttribute('href')).toBe(href);
      },
    );

    it('mène à l’inscription en gardant l’intention initiale', async () => {
      const { view, router } = await openSignIn('/connexion?returnUrl=%2Frecettes%2Fnouvelle');

      await userEvent.click(view.getByRole('link', { name: 'Créer un compte' }));

      await vi.waitFor(() => {
        expect(router.url).toBe('/inscription?returnUrl=%2Frecettes%2Fnouvelle');
      });
    });
  });

  describe('lien de connexion par email', () => {
    const MAGIC_LINK_SENT =
      'Si cette adresse peut être utilisée, un lien de connexion vient d’y être envoyé.';
    const askForLink = async (view: Awaited<ReturnType<typeof openSignIn>>['view']) => {
      await userEvent.click(view.getByRole('button', { name: 'Recevoir un lien de connexion' }));
    };

    it('demande un lien qui ramène à l’intention initiale validée, et à la connexion en cas d’échec', async () => {
      const { view, httpMock } = await openSignIn('/connexion?returnUrl=%2Frecettes%2Fnouvelle');

      await userEvent.type(view.getByLabelText('Email'), EMAIL);
      await askForLink(view);

      expect(httpMock.expectOne(MAGIC_LINK).request.body).toEqual({
        email: EMAIL,
        callbackURL: '/recettes/nouvelle?connexion=reussie',
        errorCallbackURL: '/connexion',
      });
    });

    it.each([
      ['sans returnUrl', '/connexion'],
      ['avec un returnUrl protocol-relative', '/connexion?returnUrl=%2F%2Fevil.example'],
      ['avec un returnUrl absolu externe', '/connexion?returnUrl=https%3A%2F%2Fevil.example'],
    ])('ramène au catalogue après le lien %s', async (_case: string, url: string) => {
      const { view, httpMock } = await openSignIn(url);

      await userEvent.type(view.getByLabelText('Email'), EMAIL);
      await askForLink(view);

      expect(httpMock.expectOne(MAGIC_LINK).request.body).toEqual({
        email: EMAIL,
        callbackURL: '/?connexion=reussie',
        errorCallbackURL: '/connexion',
      });
    });

    it('confirme l’envoi sans dire si un compte existe, sans ouvrir de session ni quitter la page', async () => {
      const { view, httpMock, session, router, settle } = await openSignIn(
        '/connexion?returnUrl=%2Frecettes%2Fnouvelle',
      );

      await userEvent.type(view.getByLabelText('Email'), EMAIL);
      await askForLink(view);
      httpMock.expectOne(MAGIC_LINK).flush({ status: true });
      await settle();

      const status = await view.findByRole('status');
      expect(status.textContent.trim()).toBe(MAGIC_LINK_SENT);
      expect(view.queryByRole('alert')).toBeNull();
      httpMock.expectNone(GET_SESSION);
      expect(session.state()).toEqual({ status: 'anonymous' });
      expect(router.url).toBe('/connexion?returnUrl=%2Frecettes%2Fnouvelle');
    });

    it('n’exige pas le mot de passe pour demander un lien', async () => {
      const { view, httpMock } = await openSignIn('/connexion');

      await userEvent.type(view.getByLabelText('Email'), EMAIL);
      await askForLink(view);

      expect(httpMock.match(MAGIC_LINK)).toHaveLength(1);
      expect(view.getByLabelText('Mot de passe').getAttribute('aria-invalid')).toBe('false');
    });

    it.each([
      ['vide', ''],
      ['mal formé', 'ana@'],
    ])(
      'refuse un email %s sans appeler le serveur, le dit sur le champ et y place le focus',
      async (_case: string, email: string) => {
        const { view, httpMock, settle } = await openSignIn('/connexion');

        if (email !== '') await userEvent.type(view.getByLabelText('Email'), email);
        await askForLink(view);
        await settle();

        const field = view.getByLabelText('Email');
        expect(httpMock.match(MAGIC_LINK)).toHaveLength(0);
        expect(document.activeElement).toBe(field);
        expect(field.getAttribute('aria-invalid')).toBe('true');
        expect(describedBy(field)).toBe('Saisissez une adresse email valide.');
      },
    );

    it('annonce le délai d’attente quand les demandes sont limitées', async () => {
      const { view, httpMock, settle } = await openSignIn('/connexion');

      await userEvent.type(view.getByLabelText('Email'), EMAIL);
      await askForLink(view);
      tooManyAttempts(httpMock.expectOne(MAGIC_LINK));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('Trop de tentatives. Réessayez dans 30 secondes.');
      expect(view.queryByRole('status')).toBeNull();
    });

    it.each<[string, Reply]>([
      ['une erreur serveur à corps vide', refuse(500, null)],
      ['une panne réseau', networkFailure],
    ])('annonce un échec d’envoi après %s', async (_case, reply) => {
      const { view, httpMock, settle } = await openSignIn('/connexion');

      await userEvent.type(view.getByLabelText('Email'), EMAIL);
      await askForLink(view);
      reply(httpMock.expectOne(MAGIC_LINK));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('L’envoi a échoué. Réessayez plus tard.');
      expect(view.queryByRole('status')).toBeNull();
    });

    it('n’envoie qu’une demande malgré un second clic pendant l’envoi', async () => {
      const { view, httpMock, settle } = await openSignIn('/connexion');

      await userEvent.type(view.getByLabelText('Email'), EMAIL);
      await askForLink(view);
      await settle();
      await askForLink(view);
      await settle();

      expect(httpMock.match(MAGIC_LINK)).toHaveLength(1);
    });

    it('permet une nouvelle demande une fois l’échec annoncé', async () => {
      const { view, httpMock, settle } = await openSignIn('/connexion');
      await userEvent.type(view.getByLabelText('Email'), EMAIL);
      await askForLink(view);
      refuse(500, null)(httpMock.expectOne(MAGIC_LINK));
      await settle();

      await askForLink(view);
      await settle();

      expect(httpMock.match(MAGIC_LINK)).toHaveLength(1);
    });

    it('signale l’envoi en cours sur le bouton jusqu’à la réponse', async () => {
      const { view, httpMock, settle } = await openSignIn('/connexion');
      const button = view.getByRole('button', { name: 'Recevoir un lien de connexion' });
      await userEvent.type(view.getByLabelText('Email'), EMAIL);

      await askForLink(view);
      await settle();
      expect(button.getAttribute('aria-busy')).toBe('true');

      httpMock.expectOne(MAGIC_LINK).flush({ status: true });
      await vi.waitFor(() => {
        expect(button.getAttribute('aria-busy')).toBe('false');
      });
    });

    it('retire la confirmation d’envoi pendant une nouvelle demande', async () => {
      const { view, httpMock, settle } = await openSignIn('/connexion');
      await userEvent.type(view.getByLabelText('Email'), EMAIL);
      await askForLink(view);
      httpMock.expectOne(MAGIC_LINK).flush({ status: true });
      await view.findByRole('status');

      await askForLink(view);
      await settle();

      expect(httpMock.match(MAGIC_LINK)).toHaveLength(1);
      expect(view.queryByRole('status')).toBeNull();
    });
  });

  describe('connexion avec Google', () => {
    const GOOGLE_AUTHORIZATION =
      'https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=client-factice.apps.googleusercontent.com&state=etat-1&redirect_uri=http%3A%2F%2Flocalhost%3A4200%2Fapi%2Fauth%2Fcallback%2Fgoogle';
    const continueWithGoogle = async (view: Awaited<ReturnType<typeof openSignIn>>['view']) => {
      await userEvent.click(view.getByRole('button', { name: 'Continuer avec Google' }));
    };

    it('demande l’adresse d’autorisation puis y emmène le navigateur, retour vers l’intention initiale validée', async () => {
      const { view, httpMock, assign, settle } = await openSignIn(
        '/connexion?returnUrl=%2Frecettes%2Fnouvelle',
      );

      await continueWithGoogle(view);
      const social = httpMock.expectOne(SOCIAL);
      expect(social.request.body).toEqual({
        provider: 'google',
        callbackURL: '/recettes/nouvelle?connexion=reussie',
        errorCallbackURL: '/connexion',
        disableRedirect: true,
      });
      social.flush({ url: GOOGLE_AUTHORIZATION, redirect: false });
      await settle();

      await vi.waitFor(() => {
        expect(assign).toHaveBeenCalledWith(GOOGLE_AUTHORIZATION);
      });
      expect(assign).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['sans returnUrl', '/connexion'],
      ['avec un returnUrl protocol-relative', '/connexion?returnUrl=%2F%2Fevil.example'],
      ['avec un returnUrl absolu externe', '/connexion?returnUrl=https%3A%2F%2Fevil.example'],
      ['avec un returnUrl à antislash', '/connexion?returnUrl=%2F%5Cevil.example'],
    ])('revient au catalogue après Google %s', async (_case: string, url: string) => {
      const { view, httpMock } = await openSignIn(url);

      await continueWithGoogle(view);

      expect(httpMock.expectOne(SOCIAL).request.body).toEqual({
        provider: 'google',
        callbackURL: '/?connexion=reussie',
        errorCallbackURL: '/connexion',
        disableRedirect: true,
      });
    });

    it('annonce que Google est indisponible quand le fournisseur n’est pas configuré, sans quitter la page', async () => {
      const { view, httpMock, assign, router, settle } = await openSignIn('/connexion');

      await continueWithGoogle(view);
      refuse(404, { code: 'PROVIDER_NOT_FOUND', message: 'Provider not found' })(
        httpMock.expectOne(SOCIAL),
      );
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('La connexion Google est indisponible pour le moment.');
      expect(assign).not.toHaveBeenCalled();
      expect(router.url).toBe('/connexion');
    });

    it('annonce le délai d’attente quand les tentatives sont limitées', async () => {
      const { view, httpMock, assign, settle } = await openSignIn('/connexion');

      await continueWithGoogle(view);
      tooManyAttempts(httpMock.expectOne(SOCIAL));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('Trop de tentatives. Réessayez dans 30 secondes.');
      expect(assign).not.toHaveBeenCalled();
    });

    it.each<[string, Reply]>([
      ['une erreur serveur', refuse(500, null)],
      ['une panne réseau', networkFailure],
      [
        'une adresse en http',
        (req) => {
          req.flush({ url: GOOGLE_AUTHORIZATION.replace('https:', 'http:'), redirect: false });
        },
      ],
      [
        'une adresse hors de Google',
        (req) => {
          req.flush({ url: 'https://evil.example/o/oauth2/v2/auth', redirect: false });
        },
      ],
      [
        'un domaine qui imite Google',
        (req) => {
          req.flush({ url: 'https://accounts.google.com.evil.example/auth', redirect: false });
        },
      ],
      [
        'une adresse javascript:',
        (req) => {
          req.flush({ url: 'javascript:alert(1)', redirect: false });
        },
      ],
      [
        'une réponse sans adresse',
        (req) => {
          req.flush({ redirect: false });
        },
      ],
    ])('annonce un échec générique sans naviguer après %s', async (_case: string, reply: Reply) => {
      const { view, httpMock, assign, settle } = await openSignIn('/connexion');

      await continueWithGoogle(view);
      reply(httpMock.expectOne(SOCIAL));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('La connexion a échoué. Réessayez plus tard.');
      expect(assign).not.toHaveBeenCalled();
    });

    it('n’envoie qu’une demande malgré un second clic pendant l’envoi', async () => {
      const { view, httpMock, settle } = await openSignIn('/connexion');

      await continueWithGoogle(view);
      await settle();
      await continueWithGoogle(view);
      await settle();

      expect(httpMock.match(SOCIAL)).toHaveLength(1);
    });

    it('permet une nouvelle tentative une fois l’échec annoncé', async () => {
      const { view, httpMock, settle } = await openSignIn('/connexion');
      await continueWithGoogle(view);
      refuse(500, null)(httpMock.expectOne(SOCIAL));
      await view.findByRole('alert');

      await continueWithGoogle(view);
      await settle();

      expect(httpMock.match(SOCIAL)).toHaveLength(1);
    });

    it('signale la demande en cours sur le bouton jusqu’à la réponse', async () => {
      const { view, httpMock, settle } = await openSignIn('/connexion');
      const button = view.getByRole('button', { name: 'Continuer avec Google' });

      await continueWithGoogle(view);
      await settle();
      expect(button.getAttribute('aria-busy')).toBe('true');

      refuse(500, null)(httpMock.expectOne(SOCIAL));
      await vi.waitFor(() => {
        expect(button.getAttribute('aria-busy')).toBe('false');
      });
    });

    it.each<[string, Reply]>([
      ['sans code', refuse(404, null)],
      ['avec un autre code', refuse(404, { code: 'NOT_FOUND', message: 'Not found' })],
    ])('annonce un échec générique après une 404 %s', async (_case: string, reply: Reply) => {
      const { view, httpMock, assign, settle } = await openSignIn('/connexion');

      await continueWithGoogle(view);
      reply(httpMock.expectOne(SOCIAL));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('La connexion a échoué. Réessayez plus tard.');
      expect(assign).not.toHaveBeenCalled();
    });
  });

  describe('quand une nouvelle action est lancée après une alerte', () => {
    it.each<[string, (page: Awaited<ReturnType<typeof openSignIn>>) => Promise<void>]>([
      ['la connexion par mot de passe', ({ submit }) => submit()],
      [
        'la demande de lien',
        async ({ view }) => {
          await userEvent.type(view.getByLabelText('Email'), EMAIL);
          await userEvent.click(
            view.getByRole('button', { name: 'Recevoir un lien de connexion' }),
          );
        },
      ],
      [
        'la connexion Google',
        async ({ view }) => {
          await userEvent.click(view.getByRole('button', { name: 'Continuer avec Google' }));
        },
      ],
    ])('efface l’alerte du retour en échec dès %s', async (_case, act) => {
      const page = await openSignIn('/connexion?error=INVALID_TOKEN');
      await page.view.findByRole('alert');

      await act(page);
      await page.settle();

      expect(page.view.queryByRole('alert')).toBeNull();
    });

    it('efface l’alerte d’un échec Google dès la demande de lien', async () => {
      const { view, httpMock, settle } = await openSignIn('/connexion');
      await userEvent.click(view.getByRole('button', { name: 'Continuer avec Google' }));
      refuse(500, null)(httpMock.expectOne(SOCIAL));
      await view.findByRole('alert');

      await userEvent.type(view.getByLabelText('Email'), EMAIL);
      await userEvent.click(view.getByRole('button', { name: 'Recevoir un lien de connexion' }));
      await settle();

      expect(httpMock.match(MAGIC_LINK)).toHaveLength(1);
      expect(view.queryByRole('alert')).toBeNull();
    });
  });

  describe('quand le compte demande un second facteur', () => {
    it('mène à la saisie du second facteur en gardant l’intention initiale, sans ouvrir de session', async () => {
      const { submit, httpMock, session, router, view } = await openSignIn(
        '/connexion?returnUrl=%2Frecettes%2Fnouvelle',
      );

      await submit();
      httpMock.expectOne(SIGN_IN).flush(aTwoFactorChallenge());

      await vi.waitFor(() => {
        expect(router.url).toBe('/connexion/second-facteur?returnUrl=%2Frecettes%2Fnouvelle');
      });
      httpMock.expectNone(GET_SESSION);
      expect(session.state()).toEqual({ status: 'anonymous' });
      expect(view.queryByRole('alert')).toBeNull();
    });

    it('ne souhaite pas la bienvenue avant la saisie du second facteur', async () => {
      const { submit, httpMock, router, settle } = await openSignIn('/connexion');

      await submit();
      httpMock.expectOne(SIGN_IN).flush(aTwoFactorChallenge());
      await vi.waitFor(() => {
        expect(router.url).toBe('/connexion/second-facteur');
      });
      await settle();

      expect(notices()).toEqual([]);
    });

    it.each([
      ['sans returnUrl', '/connexion'],
      ['avec un returnUrl absolu externe', '/connexion?returnUrl=https%3A%2F%2Fevil.example'],
      ['avec un returnUrl protocol-relative', '/connexion?returnUrl=%2F%2Fevil.example'],
      ['avec un returnUrl à antislash', '/connexion?returnUrl=%2F%5Cevil.example'],
    ])(
      'mène à la saisie du second facteur sans intention à transmettre %s',
      async (_case: string, url: string) => {
        const { submit, httpMock, router } = await openSignIn(url);

        await submit();
        httpMock.expectOne(SIGN_IN).flush(aTwoFactorChallenge());

        await vi.waitFor(() => {
          expect(router.url).toBe('/connexion/second-facteur');
        });
      },
    );
  });

  describe('au retour d’un lien ou d’un fournisseur en échec', () => {
    it('demande à un compte protégé par la double authentification de se connecter par mot de passe', async () => {
      const { view } = await openSignIn('/connexion?error=second_factor_required');

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe(
        'Ce compte est protégé par la double authentification : connectez-vous avec votre email et votre mot de passe.',
      );
    });
    it('affiche le message de compte suspendu au retour error=BANNED_USER', async () => {
      const { view } = await openSignIn('/connexion?error=BANNED_USER');

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe(
        'Ce compte est suspendu. Vous ne pouvez plus vous connecter pour le moment.',
      );
    });

    it('dit qu’un lien de connexion rejoué ou expiré n’est plus valide', async () => {
      const { view } = await openSignIn('/connexion?error=INVALID_TOKEN');

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe(
        'Ce lien de connexion n’est plus valide. Demandez-en un nouveau.',
      );
    });

    it.each(['access_denied', 'state_not_found', 'oauth_provider_not_found', 'inconnu'])(
      'annonce un échec générique pour le code %s',
      async (code: string) => {
        const { view } = await openSignIn(`/connexion?error=${code}`);

        const alert = await view.findByRole('alert');
        expect(alert.textContent.trim()).toBe('La connexion a échoué. Réessayez plus tard.');
      },
    );

    it('n’interprète jamais le code ni la description d’erreur reçus comme du HTML', async () => {
      const { view } = await openSignIn(
        `/connexion?error=${encodeURIComponent('<img src=x onerror=alert(1)>')}&error_description=${encodeURIComponent('<b>pirate</b>')}`,
      );

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('La connexion a échoué. Réessayez plus tard.');
      expect(view.queryByRole('img')).toBeNull();
      expect(alert.querySelector('b')).toBeNull();
    });

    it('annonce un échec générique pour un code vide, sans afficher la description reçue', async () => {
      const { view } = await openSignIn('/connexion?error=&error_description=Acces%20refuse');

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('La connexion a échoué. Réessayez plus tard.');
      expect(view.queryByText(/Acces refuse/)).toBeNull();
    });

    it('n’affiche aucune alerte sans code d’erreur', async () => {
      const { view } = await openSignIn('/connexion');

      expect(view.queryByRole('alert')).toBeNull();
    });
  });
});
