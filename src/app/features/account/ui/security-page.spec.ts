import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { BrowserLocation } from '../../auth/infra/browser-location';
import {
  GET_SESSION,
  type Reply,
  describedBy,
  refuse,
  tooManyAttempts,
} from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { openAccountApp } from '../testing/account-app.harness';
import {
  type LinkedAccountBody,
  aGoogleAccount,
  aPasswordAccount,
} from '../testing/linked-account.builder';
import {
  CHANGE_PASSWORD,
  LIST_ACCOUNTS,
  MAGIC_LINK,
  SET_PASSWORD,
  SOCIAL_SIGN_IN,
  linkedAccounts,
} from '../testing/security-http';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const CURRENT_PASSWORD = 'pates-au-pistou-du-dimanche';
const NEW_PASSWORD = 'nouveau-mot-de-passe-solide';
const TOO_SHORT_MESSAGE = 'Le mot de passe doit contenir au moins 12 caractères.';
const GOOGLE_AUTHORIZATION =
  'https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=client-factice.apps.googleusercontent.com&state=etat-1&redirect_uri=http%3A%2F%2Flocalhost%3A4200%2Fapi%2Fauth%2Fcallback%2Fgoogle';

const reauthRequired = refuse(403, {
  type: 'about:blank',
  title: 'Reconnexion requise',
  status: 403,
  code: 'REAUTH_REQUIRED',
});

const openSecurity = async (accounts: readonly LinkedAccountBody[]) => {
  const assign = vi.fn<(url: string) => void>();
  const app = await openAccountApp(
    '/compte/securite',
    aSessionBody({ email: 'ana@example.com' }),
    [linkedAccounts(accounts)],
    [{ provide: BrowserLocation, useValue: { assign } }],
  );
  const security = () => within(app.main().getByRole('region', { name: 'Sécurité' }));
  const changeForm = () =>
    within(security().getByRole('region', { name: 'Changer mon mot de passe' }));
  const defineForm = () =>
    within(security().getByRole('region', { name: 'Définir un mot de passe' }));
  const reauthPanel = () =>
    within(security().getByRole('region', { name: 'Confirmez votre identité' }));
  const fill = async (field: HTMLElement, value: string): Promise<void> => {
    await userEvent.click(field);
    if (value !== '') await userEvent.paste(value);
  };
  const submitChange = async (
    current: string,
    next: string,
    signOutOthers = false,
  ): Promise<void> => {
    await fill(changeForm().getByLabelText('Mot de passe actuel'), current);
    await fill(changeForm().getByLabelText('Nouveau mot de passe'), next);
    if (signOutOthers) {
      await userEvent.click(
        changeForm().getByRole('checkbox', { name: 'Déconnecter mes autres appareils' }),
      );
    }
    await userEvent.click(changeForm().getByRole('button', { name: 'Changer le mot de passe' }));
  };
  const submitDefine = async (next: string): Promise<void> => {
    await fill(defineForm().getByLabelText('Nouveau mot de passe'), next);
    await userEvent.click(defineForm().getByRole('button', { name: 'Définir le mot de passe' }));
  };
  const askReauth = async (): Promise<void> => {
    await submitDefine(NEW_PASSWORD);
    reauthRequired(await app.pending(SET_PASSWORD));
    await app.settle();
  };
  return {
    ...app,
    assign,
    security,
    changeForm,
    defineForm,
    reauthPanel,
    submitChange,
    submitDefine,
    askReauth,
  };
};

const serverDown = refuse(500, null);

const GENERIC_REFUSALS: readonly [string, Reply, string][] = [
  ['un 429', tooManyAttempts, 'Trop de tentatives. Réessayez dans 30 secondes.'],
  ['un 500', serverDown, 'La modification a échoué. Réessayez plus tard.'],
];

const alertsIn = (scope: { queryAllByRole: (role: 'alert') => HTMLElement[] }): string[] =>
  scope.queryAllByRole('alert').map((alert) => alert.textContent.trim());

const axeViolations = async (root: HTMLElement): Promise<string[]> => {
  const results = await axe.run(root, AXE_OPTIONS);
  return results.violations.map(
    (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
};

describe('SecurityPage — /compte/securite', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('mène à la rubrique depuis la navigation du compte, marquée active et titre focalisé', async () => {
    const { main, router, respond } = await openAccountApp('/compte/informations');

    await userEvent.click(
      within(main().getByRole('navigation', { name: 'Rubriques du compte' })).getByRole('link', {
        name: 'Sécurité',
      }),
    );
    await respond(linkedAccounts([aPasswordAccount()]));

    expect(router.url).toBe('/compte/securite');
    const current = within(main().getByRole('navigation', { name: 'Rubriques du compte' }))
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent.trim())).toEqual(['Sécurité']);
    expect(current.map((link) => link.getAttribute('href'))).toEqual(['/compte/securite']);
    expect(document.activeElement).toBe(
      main().getByRole('heading', { level: 2, name: 'Sécurité' }),
    );
  });

  describe('compte avec un mot de passe', () => {
    it('propose de changer le mot de passe avec les champs du gestionnaire de mots de passe', async () => {
      const { security, changeForm } = await openSecurity([aPasswordAccount()]);

      expect(changeForm().getByLabelText('Mot de passe actuel').getAttribute('autocomplete')).toBe(
        'current-password',
      );
      expect(changeForm().getByLabelText('Nouveau mot de passe').getAttribute('autocomplete')).toBe(
        'new-password',
      );
      expect(
        changeForm().getByRole('checkbox', { name: 'Déconnecter mes autres appareils' }),
      ).toHaveProperty('checked', false);
      expect(security().queryByRole('region', { name: 'Définir un mot de passe' })).toBeNull();
    });

    it.each([false, true])(
      'envoie le mot de passe actuel, le nouveau et le choix de déconnecter les autres appareils (%s)',
      async (signOutOthers) => {
        const { submitChange, pending } = await openSecurity([aPasswordAccount()]);

        await submitChange(CURRENT_PASSWORD, NEW_PASSWORD, signOutOthers);

        expect((await pending(CHANGE_PASSWORD)).request.body).toEqual({
          currentPassword: CURRENT_PASSWORD,
          newPassword: NEW_PASSWORD,
          revokeOtherSessions: signOutOthers,
        });
      },
    );

    it('annonce le changement, rafraîchit la session et vide les champs', async () => {
      const { submitChange, pending, respond, view, changeForm } = await openSecurity([
        aPasswordAccount(),
      ]);
      await submitChange(CURRENT_PASSWORD, NEW_PASSWORD);

      (await pending(CHANGE_PASSWORD)).flush({ token: null, user: aSessionBody().user });
      await respond({
        request: GET_SESSION,
        reply: (req) => {
          req.flush(aSessionBody());
        },
      });

      expect(view.getByRole('status').textContent.trim()).toBe('Votre mot de passe a été changé.');
      expect(changeForm().getByLabelText('Mot de passe actuel')).toHaveProperty('value', '');
      expect(changeForm().getByLabelText('Nouveau mot de passe')).toHaveProperty('value', '');
    });

    it('rattache au champ du mot de passe actuel le refus d’un mot de passe erroné', async () => {
      const { submitChange, pending, settle, changeForm, httpMock } = await openSecurity([
        aPasswordAccount(),
      ]);
      await submitChange('pas-le-bon-mot-de-passe', NEW_PASSWORD);

      refuse(400, { code: 'INVALID_PASSWORD', message: 'Invalid password' })(
        await pending(CHANGE_PASSWORD),
      );
      await settle();

      const current = changeForm().getByLabelText('Mot de passe actuel');
      expect(current.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(current)).toBe('Le mot de passe actuel est incorrect.');
      expect(httpMock.match(GET_SESSION)).toHaveLength(0);
    });

    it('refuse un nouveau mot de passe de 11 caractères sans appeler le serveur', async () => {
      const { submitChange, settle, changeForm, httpMock } = await openSecurity([
        aPasswordAccount(),
      ]);

      await submitChange(CURRENT_PASSWORD, 'pistou-1234');
      await settle();

      const next = changeForm().getByLabelText('Nouveau mot de passe');
      expect(httpMock.match(CHANGE_PASSWORD)).toHaveLength(0);
      expect(next.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(next)).toBe(TOO_SHORT_MESSAGE);
    });

    it('refuse un mot de passe actuel vide sans appeler le serveur et le dit sur le champ', async () => {
      const { submitChange, settle, changeForm, httpMock } = await openSecurity([
        aPasswordAccount(),
      ]);

      await submitChange('', NEW_PASSWORD);
      await settle();

      const current = changeForm().getByLabelText('Mot de passe actuel');
      expect(httpMock.match(CHANGE_PASSWORD)).toHaveLength(0);
      expect(current.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(current)).toBe('Saisissez votre mot de passe actuel.');
      expect(document.activeElement).toBe(current);
    });

    it('place le focus sur le mot de passe actuel quand le serveur le refuse', async () => {
      const { submitChange, pending, settle, changeForm } = await openSecurity([
        aPasswordAccount(),
      ]);
      await submitChange('pas-le-bon-mot-de-passe', NEW_PASSWORD);

      refuse(400, { code: 'INVALID_PASSWORD', message: 'Invalid password' })(
        await pending(CHANGE_PASSWORD),
      );
      await settle();

      expect(document.activeElement).toBe(changeForm().getByLabelText('Mot de passe actuel'));
    });

    it.each(GENERIC_REFUSALS)(
      'annonce dans la section le refus du changement après %s, sans rafraîchir la session',
      async (_cas, reply, message) => {
        const { submitChange, pending, settle, changeForm, httpMock } = await openSecurity([
          aPasswordAccount(),
        ]);
        await submitChange(CURRENT_PASSWORD, NEW_PASSWORD);

        reply(await pending(CHANGE_PASSWORD));
        await settle();

        expect(alertsIn(changeForm())).toEqual([message]);
        expect(httpMock.match(GET_SESSION)).toHaveLength(0);
      },
    );

    it('ne présente aucune violation axe avec une erreur affichée sur le mot de passe actuel', async () => {
      const { submitChange, pending, settle, root, changeForm } = await openSecurity([
        aPasswordAccount(),
      ]);
      await submitChange('pas-le-bon-mot-de-passe', NEW_PASSWORD);
      refuse(400, { code: 'INVALID_PASSWORD', message: 'Invalid password' })(
        await pending(CHANGE_PASSWORD),
      );
      await settle();

      const violations = await axeViolations(root);

      expect(changeForm().getByLabelText('Mot de passe actuel').getAttribute('aria-invalid')).toBe(
        'true',
      );
      expect(violations).toEqual([]);
    });
  });

  describe('compte sans mot de passe', () => {
    it.each<[string, readonly LinkedAccountBody[]]>([
      ['ouvert par lien magique', []],
      ['lié à Google seulement', [aGoogleAccount()]],
    ])('propose de définir un mot de passe à un compte %s', async (_cas, accounts) => {
      const { security, defineForm } = await openSecurity(accounts);

      expect(defineForm().getByLabelText('Nouveau mot de passe').getAttribute('autocomplete')).toBe(
        'new-password',
      );
      expect(defineForm().queryByLabelText('Mot de passe actuel')).toBeNull();
      expect(security().queryByRole('region', { name: 'Changer mon mot de passe' })).toBeNull();
    });

    it('définit le mot de passe puis propose de le changer', async () => {
      const { submitDefine, pending, respond, view, security } = await openSecurity([]);
      await submitDefine(NEW_PASSWORD);

      const request = await pending(SET_PASSWORD);
      expect(request.request.body).toEqual({ newPassword: NEW_PASSWORD });
      request.flush(null, { status: 204, statusText: 'No Content' });
      await respond(linkedAccounts([aPasswordAccount()]));

      expect(view.getByRole('status').textContent.trim()).toBe('Votre mot de passe a été défini.');
      expect(security().getByRole('region', { name: 'Changer mon mot de passe' })).toBeTruthy();
      expect(security().queryByRole('region', { name: 'Définir un mot de passe' })).toBeNull();
    });

    it('refuse un mot de passe de 11 caractères sans appeler le serveur', async () => {
      const { submitDefine, settle, defineForm, httpMock } = await openSecurity([]);

      await submitDefine('pistou-1234');
      await settle();

      const next = defineForm().getByLabelText('Nouveau mot de passe');
      expect(httpMock.match(SET_PASSWORD)).toHaveLength(0);
      expect(next.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(next)).toBe(TOO_SHORT_MESSAGE);
    });

    it.each(GENERIC_REFUSALS)(
      'annonce dans la section le refus de la définition après %s, sans recharger les méthodes',
      async (_cas, reply, message) => {
        const { submitDefine, pending, settle, defineForm, httpMock } = await openSecurity([]);
        await submitDefine(NEW_PASSWORD);

        reply(await pending(SET_PASSWORD));
        await settle();

        expect(alertsIn(defineForm())).toEqual([message]);
        expect(httpMock.match(LIST_ACCOUNTS)).toHaveLength(0);
      },
    );

    describe('quand le serveur exige une connexion récente', () => {
      it('propose de se reconnecter par lien magique, sans Google pour un compte qui n’y est pas lié', async () => {
        const { askReauth, reauthPanel } = await openSecurity([]);

        await askReauth();

        expect(document.activeElement).toBe(
          reauthPanel().getByRole('heading', { name: 'Confirmez votre identité' }),
        );
        expect(
          reauthPanel().getByRole('button', { name: 'Recevoir un lien de connexion' }),
        ).toBeTruthy();
        expect(reauthPanel().queryByRole('button', { name: 'Continuer avec Google' })).toBeNull();
      });

      it('envoie le lien de reconnexion à l’adresse du compte, avec retour sur la rubrique Sécurité', async () => {
        const { askReauth, reauthPanel, pending, settle, view } = await openSecurity([]);
        await askReauth();

        await userEvent.click(
          reauthPanel().getByRole('button', { name: 'Recevoir un lien de connexion' }),
        );
        const request = await pending(MAGIC_LINK);
        expect(request.request.body).toEqual({
          email: 'ana@example.com',
          callbackURL: '/compte/securite',
          errorCallbackURL: '/compte/securite',
        });
        request.flush({ status: true });
        await settle();

        expect(view.getByRole('status').textContent.trim()).toBe(
          'Un lien de connexion a été envoyé à ana@example.com.',
        );
      });

      it('propose Google à un compte qui y est lié et y emmène le navigateur', async () => {
        const { askReauth, reauthPanel, pending, settle, assign } = await openSecurity([
          aGoogleAccount(),
        ]);
        await askReauth();

        await userEvent.click(reauthPanel().getByRole('button', { name: 'Continuer avec Google' }));
        const request = await pending(SOCIAL_SIGN_IN);
        expect(request.request.body).toEqual({
          provider: 'google',
          callbackURL: '/compte/securite',
          errorCallbackURL: '/compte/securite',
          disableRedirect: true,
        });
        request.flush({ url: GOOGLE_AUTHORIZATION, redirect: false });
        await settle();

        expect(assign).toHaveBeenCalledExactlyOnceWith(GOOGLE_AUTHORIZATION);
      });

      it.each<[string, Reply, string]>([
        ['un 500', serverDown, 'L’envoi a échoué. Réessayez plus tard.'],
        ['un 429', tooManyAttempts, 'Trop de tentatives. Réessayez dans 30 secondes.'],
      ])(
        'annonce l’échec de l’envoi du lien de reconnexion après %s',
        async (_cas, reply, message) => {
          const { askReauth, reauthPanel, pending, settle } = await openSecurity([]);
          await askReauth();

          await userEvent.click(
            reauthPanel().getByRole('button', { name: 'Recevoir un lien de connexion' }),
          );
          reply(await pending(MAGIC_LINK));
          await settle();

          expect(alertsIn(reauthPanel())).toEqual([message]);
        },
      );

      it.each<[string, Reply, string]>([
        [
          'Google non configuré',
          refuse(404, { code: 'PROVIDER_NOT_FOUND', message: 'Provider not found' }),
          'La connexion Google est indisponible pour le moment.',
        ],
        ['un 500', serverDown, 'La connexion a échoué. Réessayez plus tard.'],
        [
          'une adresse hors de Google',
          (req) => {
            req.flush({ url: 'https://accounts.google.com.evil.example/auth', redirect: false });
          },
          'La connexion a échoué. Réessayez plus tard.',
        ],
      ])(
        'annonce l’échec de la reconnexion Google (%s) sans quitter la page',
        async (_cas, reply, message) => {
          const { askReauth, reauthPanel, pending, settle, assign } = await openSecurity([
            aGoogleAccount(),
          ]);
          await askReauth();

          await userEvent.click(
            reauthPanel().getByRole('button', { name: 'Continuer avec Google' }),
          );
          reply(await pending(SOCIAL_SIGN_IN));
          await settle();

          expect(alertsIn(reauthPanel())).toEqual([message]);
          expect(assign).not.toHaveBeenCalled();
        },
      );

      it('ne présente aucune violation axe avec le panneau de reconnexion affiché', async () => {
        const { askReauth, reauthPanel, root } = await openSecurity([aGoogleAccount()]);
        await askReauth();

        const violations = await axeViolations(root);

        expect(reauthPanel().getByRole('button', { name: 'Continuer avec Google' })).toBeTruthy();
        expect(violations).toEqual([]);
      });
    });
  });

  it('annonce l’échec de la lecture des méthodes de connexion et la relance à la demande', async () => {
    const { main, respond } = await openAccountApp('/compte/securite', aSessionBody(), [
      { request: LIST_ACCOUNTS, reply: serverDown },
    ]);
    const security = () => within(main().getByRole('region', { name: 'Sécurité' }));

    expect(alertsIn(security())).toEqual(['Impossible de charger vos méthodes de connexion.']);
    await userEvent.click(security().getByRole('button', { name: 'Réessayer' }));
    await respond(linkedAccounts([aPasswordAccount()]));

    expect(security().getByRole('region', { name: 'Changer mon mot de passe' })).toBeTruthy();
    expect(alertsIn(security())).toEqual([]);
  });

  it('lit les méthodes de connexion du compte une seule fois à l’arrivée', async () => {
    const { httpMock } = await openSecurity([aPasswordAccount()]);

    expect(httpMock.match(LIST_ACCOUNTS)).toHaveLength(0);
  });
});
