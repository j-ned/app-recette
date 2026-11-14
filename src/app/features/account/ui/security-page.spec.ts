import { TestBed } from '@angular/core/testing';
import { NavigationStart } from '@angular/router';
import { isInaccessible, within } from '@testing-library/angular';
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
import { aSecondFactorResponse, aSessionBody } from '../../auth/testing/session-body.builder';
import {
  CHANGE_EMAIL,
  type ExpectedRequest,
  openAccountApp,
  startAccountApp,
} from '../testing/account-app.harness';
import {
  ANDROID_CHROME,
  type DeviceSessionBody,
  aDeviceSession,
} from '../testing/device-session.builder';
import {
  type LinkedAccountBody,
  aGoogleAccount,
  aPasswordAccount,
} from '../testing/linked-account.builder';
import {
  CHANGE_PASSWORD,
  DELETE_USER,
  DEVICE_SESSIONS,
  LINK_SOCIAL,
  LIST_ACCOUNTS,
  MAGIC_LINK,
  MY_RECIPES,
  REVOKE_OTHER_SESSIONS,
  SET_PASSWORD,
  SOCIAL_SIGN_IN,
  TWO_FACTOR_BACKUP_CODES,
  TWO_FACTOR_DISABLE,
  TWO_FACTOR_ENABLE,
  TWO_FACTOR_VERIFY,
  UNLINK_ACCOUNT,
  deviceSessions,
  linkedAccounts,
  revokeSession,
} from '../testing/security-http';
import {
  FIRST_BACKUP_CODES,
  RENEWED_BACKUP_CODES,
  aBackupCodesResponse,
  TOTP_URI,
  aTwoFactorEnableResponse,
} from '../testing/two-factor.builder';
import { SessionStore } from '../../auth/session.store';
import { FavoritesStore } from '../../favorites/favorites.store';
import {
  ACCOUNT_FAVORITES,
  MERGE_FAVORITES,
  storedFavoriteIds,
} from '../../favorites/testing/favorites-http';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import { qrModules } from '../domain/totp-uri';
import { toastStackOf } from '../../../core/notifications/testing/toast-stack';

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

const openSecurity = async (
  accounts: readonly LinkedAccountBody[],
  sessions: readonly DeviceSessionBody[] = [aDeviceSession()],
  url = '/compte/securite',
  sessionBody: object = aSessionBody({ email: 'ana@example.com' }),
) => {
  const assign = vi.fn<(url: string) => void>();
  const app = await openAccountApp(
    url,
    sessionBody,
    [linkedAccounts(accounts), deviceSessions(sessions)],
    [{ provide: BrowserLocation, useValue: { assign } }],
  );
  const security = () => within(app.main().getByRole('region', { name: 'Sécurité' }));
  const changeForm = () =>
    within(security().getByRole('region', { name: 'Changer mon mot de passe' }));
  const defineForm = () =>
    within(security().getByRole('region', { name: 'Définir un mot de passe' }));
  const reauthPanel = () =>
    within(security().getByRole('region', { name: 'Confirmez votre identité' }));
  const devices = () => within(security().getByRole('region', { name: 'Appareils connectés' }));
  const methods = () => within(security().getByRole('region', { name: 'Méthodes de connexion' }));
  const emailChange = () => within(security().getByRole('region', { name: 'Adresse email' }));
  const twoFactor = () =>
    within(security().getByRole('region', { name: 'Double authentification' }));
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
  const submitEmailChange = async (newEmail: string): Promise<void> => {
    await fill(emailChange().getByLabelText('Nouvelle adresse email'), newEmail);
    await userEvent.click(emailChange().getByRole('button', { name: 'Changer d’adresse email' }));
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
    devices,
    methods,
    emailChange,
    twoFactor,
    fill,
    submitEmailChange,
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
    await respond(linkedAccounts([aPasswordAccount()]), deviceSessions([aDeviceSession()]));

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
      const { openBlock, security, changeForm } = await openSecurity([aPasswordAccount()]);
      await openBlock('Gérer le mot de passe');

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
        const { openBlock, submitChange, pending } = await openSecurity([aPasswordAccount()]);
        await openBlock('Gérer le mot de passe');

        await submitChange(CURRENT_PASSWORD, NEW_PASSWORD, signOutOthers);

        expect((await pending(CHANGE_PASSWORD)).request.body).toEqual({
          currentPassword: CURRENT_PASSWORD,
          newPassword: NEW_PASSWORD,
          revokeOtherSessions: signOutOthers,
        });
      },
    );

    it('annonce le changement, rafraîchit la session et vide les champs', async () => {
      const { openBlock, submitChange, pending, respond, view, changeForm } = await openSecurity([
        aPasswordAccount(),
      ]);
      await openBlock('Gérer le mot de passe');
      await submitChange(CURRENT_PASSWORD, NEW_PASSWORD);

      (await pending(CHANGE_PASSWORD)).flush({ token: null, user: aSessionBody().user });
      await respond({
        request: GET_SESSION,
        reply: (req) => {
          req.flush(aSessionBody());
        },
      });

      expect(view.getByRole('status').textContent.trim()).toBe(
        'Succès : Votre mot de passe a été changé.',
      );
      expect(changeForm().getByLabelText('Mot de passe actuel')).toHaveProperty('value', '');
      expect(changeForm().getByLabelText('Nouveau mot de passe')).toHaveProperty('value', '');
    });

    it('rattache au champ du mot de passe actuel le refus d’un mot de passe erroné', async () => {
      const { openBlock, submitChange, pending, settle, changeForm, httpMock } = await openSecurity(
        [aPasswordAccount()],
      );
      await openBlock('Gérer le mot de passe');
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
      const { openBlock, submitChange, settle, changeForm, httpMock } = await openSecurity([
        aPasswordAccount(),
      ]);
      await openBlock('Gérer le mot de passe');

      await submitChange(CURRENT_PASSWORD, 'pistou-1234');
      await settle();

      const next = changeForm().getByLabelText('Nouveau mot de passe');
      expect(httpMock.match(CHANGE_PASSWORD)).toHaveLength(0);
      expect(next.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(next)).toBe(TOO_SHORT_MESSAGE);
    });

    it('refuse un mot de passe actuel vide sans appeler le serveur et le dit sur le champ', async () => {
      const { openBlock, submitChange, settle, changeForm, httpMock } = await openSecurity([
        aPasswordAccount(),
      ]);
      await openBlock('Gérer le mot de passe');

      await submitChange('', NEW_PASSWORD);
      await settle();

      const current = changeForm().getByLabelText('Mot de passe actuel');
      expect(httpMock.match(CHANGE_PASSWORD)).toHaveLength(0);
      expect(current.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(current)).toBe('Saisissez votre mot de passe actuel.');
      expect(document.activeElement).toBe(current);
    });

    it('place le focus sur le mot de passe actuel quand le serveur le refuse', async () => {
      const { openBlock, submitChange, pending, settle, changeForm } = await openSecurity([
        aPasswordAccount(),
      ]);
      await openBlock('Gérer le mot de passe');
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
        const { openBlock, submitChange, pending, settle, changeForm, httpMock } =
          await openSecurity([aPasswordAccount()]);
        await openBlock('Gérer le mot de passe');
        await submitChange(CURRENT_PASSWORD, NEW_PASSWORD);

        reply(await pending(CHANGE_PASSWORD));
        await settle();

        expect(alertsIn(changeForm())).toEqual([message]);
        expect(httpMock.match(GET_SESSION)).toHaveLength(0);
      },
    );

    it('ne présente aucune violation axe avec une erreur affichée sur le mot de passe actuel', async () => {
      const { openBlock, submitChange, pending, settle, root, changeForm } = await openSecurity([
        aPasswordAccount(),
      ]);
      await openBlock('Gérer le mot de passe');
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
      const { openBlock, security, defineForm } = await openSecurity(accounts);
      await openBlock('Gérer le mot de passe');

      expect(defineForm().getByLabelText('Nouveau mot de passe').getAttribute('autocomplete')).toBe(
        'new-password',
      );
      expect(defineForm().queryByLabelText('Mot de passe actuel')).toBeNull();
      expect(security().queryByRole('region', { name: 'Changer mon mot de passe' })).toBeNull();
    });

    it('définit le mot de passe puis propose de le changer', async () => {
      const { openBlock, submitDefine, pending, respond, view, security } = await openSecurity([]);
      await openBlock('Gérer le mot de passe');
      await submitDefine(NEW_PASSWORD);

      const request = await pending(SET_PASSWORD);
      expect(request.request.body).toEqual({ newPassword: NEW_PASSWORD });
      request.flush(null, { status: 204, statusText: 'No Content' });
      await respond(linkedAccounts([aPasswordAccount()]));

      expect(view.getByRole('status').textContent.trim()).toBe(
        'Succès : Votre mot de passe a été défini.',
      );
      expect(security().getByRole('region', { name: 'Changer mon mot de passe' })).toBeTruthy();
      expect(security().queryByRole('region', { name: 'Définir un mot de passe' })).toBeNull();
    });

    it('refuse un mot de passe de 11 caractères sans appeler le serveur', async () => {
      const { openBlock, submitDefine, settle, defineForm, httpMock } = await openSecurity([]);
      await openBlock('Gérer le mot de passe');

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
        const { openBlock, submitDefine, pending, settle, defineForm, httpMock } =
          await openSecurity([]);
        await openBlock('Gérer le mot de passe');
        await submitDefine(NEW_PASSWORD);

        reply(await pending(SET_PASSWORD));
        await settle();

        expect(alertsIn(defineForm())).toEqual([message]);
        expect(httpMock.match(LIST_ACCOUNTS)).toHaveLength(0);
      },
    );

    describe('quand le serveur exige une connexion récente', () => {
      it('propose de se reconnecter par lien magique, sans Google pour un compte qui n’y est pas lié', async () => {
        const { openBlock, askReauth, reauthPanel } = await openSecurity([]);
        await openBlock('Gérer le mot de passe');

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
        const { openBlock, askReauth, reauthPanel, pending, settle, view } = await openSecurity([]);
        await openBlock('Gérer le mot de passe');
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
          'Information : Un lien de connexion a été envoyé à ana@example.com.',
        );
      });

      it('propose Google à un compte qui y est lié et y emmène le navigateur', async () => {
        const { openBlock, askReauth, reauthPanel, pending, settle, assign } = await openSecurity([
          aGoogleAccount(),
        ]);
        await openBlock('Gérer le mot de passe');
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
          const { openBlock, askReauth, reauthPanel, pending, settle } = await openSecurity([]);
          await openBlock('Gérer le mot de passe');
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
          const { openBlock, askReauth, reauthPanel, pending, settle, assign } = await openSecurity(
            [aGoogleAccount()],
          );
          await openBlock('Gérer le mot de passe');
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
        const { openBlock, askReauth, reauthPanel, root } = await openSecurity([aGoogleAccount()]);
        await openBlock('Gérer le mot de passe');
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
      deviceSessions([aDeviceSession()]),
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

  describe('méthodes de connexion', () => {
    const RETURN_TO_SECURITY = {
      provider: 'google',
      callbackURL: '/compte/securite',
      errorCallbackURL: '/compte/securite',
      disableRedirect: true,
    };
    const LINK_FAILED = 'La liaison avec Google a échoué. Réessayez plus tard.';
    const EXPIRED_LINK = 'Ce lien n’est plus valide. Demandez-en un nouveau.';
    const OTHER_ACCOUNT_LINK =
      'Ce lien ne correspond pas au compte connecté. Ouvrez-le depuis le navigateur où vous êtes connecté.';
    const BOTH = [aPasswordAccount(), aGoogleAccount()];

    type MethodsScope = () => {
      queryAllByRole: (role: 'listitem' | 'button', options?: { name: string }) => HTMLElement[];
    };

    const textOf = (element: HTMLElement): string =>
      element.textContent.replace(/\s+/g, ' ').trim();
    const rowsIn = (methods: MethodsScope) => methods().queryAllByRole('listitem');
    const startsWith = (name: string): unknown =>
      expect.stringMatching(new RegExp(`^${name}(\\s|$)`));
    const rowFor = (methods: MethodsScope, name: string): HTMLElement => {
      const row = rowsIn(methods).find((item) => textOf(item).startsWith(name));
      if (row === undefined) throw new Error(`aucune ligne « ${name} »`);
      return row;
    };
    const unlinkButtons = (methods: MethodsScope) =>
      methods().queryAllByRole('button', { name: 'Délier' });

    it.each<[string, readonly LinkedAccountBody[], readonly string[], readonly string[], boolean]>([
      [
        'un compte à mot de passe',
        [aPasswordAccount()],
        ['Mot de passe', 'Lien magique'],
        [],
        true,
      ],
      ['un compte ouvert par lien magique', [], ['Lien magique'], [], true],
      [
        'un compte lié à Google seulement',
        [aGoogleAccount()],
        ['Google', 'Lien magique'],
        [],
        false,
      ],
      [
        'un compte à mot de passe lié à Google',
        BOTH,
        ['Mot de passe', 'Google', 'Lien magique'],
        ['Mot de passe', 'Google'],
        false,
      ],
    ])(
      'liste les méthodes d’%s et ne propose de délier que s’il en reste une autre',
      async (_cas, accounts, names, unlinkable, canLinkGoogle) => {
        const { openBlock, methods } = await openSecurity(accounts);
        await openBlock('Gérer les méthodes de connexion');

        expect(rowsIn(methods).map(textOf)).toEqual(names.map(startsWith));
        expect(unlinkButtons(methods).map(describedBy)).toEqual(unlinkable);
        expect(within(rowFor(methods, 'Lien magique')).queryAllByRole('button')).toEqual([]);
        expect(methods().queryAllByRole('button', { name: 'Lier Google' })).toHaveLength(
          canLinkGoogle ? 1 : 0,
        );
        expect(alertsIn(methods())).toEqual([]);
      },
    );

    it('lie Google en emmenant le navigateur vers Google, retour sur la rubrique Sécurité', async () => {
      const { openBlock, methods, pending, settle, assign } = await openSecurity([
        aPasswordAccount(),
      ]);
      await openBlock('Gérer les méthodes de connexion');

      await userEvent.click(methods().getByRole('button', { name: 'Lier Google' }));
      const request = await pending(LINK_SOCIAL);
      expect(request.request.body).toEqual(RETURN_TO_SECURITY);
      request.flush({ url: GOOGLE_AUTHORIZATION, redirect: false });
      await settle();

      expect(assign).toHaveBeenCalledExactlyOnceWith(GOOGLE_AUTHORIZATION);
    });

    it('n’émet qu’une demande de liaison sur un double clic et signale le bouton occupé', async () => {
      const { openBlock, methods, httpMock, settle, assign } = await openSecurity([
        aPasswordAccount(),
      ]);
      await openBlock('Gérer les méthodes de connexion');
      const button = methods().getByRole('button', { name: 'Lier Google' });

      await userEvent.dblClick(button);
      TestBed.tick();
      const requests = httpMock.match(LINK_SOCIAL);

      expect(requests).toHaveLength(1);
      expect(button.getAttribute('aria-busy')).toBe('true');
      for (const request of requests) request.flush({ url: GOOGLE_AUTHORIZATION, redirect: false });
      await settle();
      expect(assign).toHaveBeenCalledExactlyOnceWith(GOOGLE_AUTHORIZATION);
    });

    it('garde « Lier Google » occupé une fois la navigation vers Google lancée', async () => {
      const { openBlock, methods, pending, settle, httpMock, assign } = await openSecurity([
        aPasswordAccount(),
      ]);
      await openBlock('Gérer les méthodes de connexion');
      const button = methods().getByRole('button', { name: 'Lier Google' });
      await userEvent.click(button);
      (await pending(LINK_SOCIAL)).flush({ url: GOOGLE_AUTHORIZATION, redirect: false });
      await settle();

      await userEvent.click(button);
      TestBed.tick();

      expect(httpMock.match(LINK_SOCIAL)).toHaveLength(0);
      expect(button.getAttribute('aria-busy')).toBe('true');
      expect(assign).toHaveBeenCalledExactlyOnceWith(GOOGLE_AUTHORIZATION);
    });

    it('efface le refus rapporté par Google dès une nouvelle demande de liaison', async () => {
      const { openBlock, security, methods, pending, settle, assign } = await openSecurity(
        [aPasswordAccount()],
        [aDeviceSession()],
        '/compte/securite?error=email_does_not_match',
      );
      await openBlock('Gérer les méthodes de connexion');

      await userEvent.click(methods().getByRole('button', { name: 'Lier Google' }));
      (await pending(LINK_SOCIAL)).flush({ url: GOOGLE_AUTHORIZATION, redirect: false });
      await settle();

      expect(alertsIn(security())).toEqual([]);
      expect(assign).toHaveBeenCalledExactlyOnceWith(GOOGLE_AUTHORIZATION);
    });

    it('efface le refus rapporté par Google après une déliaison réussie', async () => {
      const { openBlock, security, methods, pending, respond } = await openSecurity(
        BOTH,
        [aDeviceSession()],
        '/compte/securite?error=email_does_not_match',
      );
      await openBlock('Gérer les méthodes de connexion');

      await userEvent.click(
        within(rowFor(methods, 'Google')).getByRole('button', { name: 'Délier' }),
      );
      (await pending(UNLINK_ACCOUNT)).flush({ status: true });
      await respond(linkedAccounts([aPasswordAccount()]));

      expect(alertsIn(security())).toEqual([]);
    });

    it.each<[string, Reply, string]>([
      [
        'Google non configuré',
        refuse(404, { code: 'PROVIDER_NOT_FOUND', message: 'Provider not found' }),
        'La connexion Google est indisponible pour le moment.',
      ],
      ['un 429', tooManyAttempts, 'Trop de tentatives. Réessayez dans 30 secondes.'],
      ['un 500', serverDown, LINK_FAILED],
      [
        'une adresse hors de Google',
        (req) => {
          req.flush({ url: 'https://accounts.google.com.evil.example/auth', redirect: false });
        },
        LINK_FAILED,
      ],
    ])(
      'annonce l’échec de la demande de liaison (%s) sans quitter la page',
      async (_cas, reply, message) => {
        const { openBlock, methods, pending, settle, assign } = await openSecurity([
          aPasswordAccount(),
        ]);
        await openBlock('Gérer les méthodes de connexion');

        await userEvent.click(methods().getByRole('button', { name: 'Lier Google' }));
        reply(await pending(LINK_SOCIAL));
        await settle();

        expect(alertsIn(methods())).toEqual([message]);
        expect(assign).not.toHaveBeenCalled();
        expect(methods().getByRole('button', { name: 'Lier Google' })).toBeTruthy();
      },
    );

    it.each([
      [
        'email_does_not_match',
        'Ce compte Google n’utilise pas la même adresse email que votre compte.',
      ],
      [
        'account_already_linked_to_different_user',
        'Ce compte Google est déjà lié à un autre compte.',
      ],
      ['INVALID_TOKEN', EXPIRED_LINK],
      ['EXPIRED_TOKEN', EXPIRED_LINK],
      ['TOKEN_EXPIRED', EXPIRED_LINK],
      ['INVALID_USER', OTHER_ACCOUNT_LINK],
      ['USER_NOT_FOUND', OTHER_ACCOUNT_LINK],
      ['unable_to_link_account', 'La connexion a échoué. Réessayez plus tard.'],
      ['<script>alert(1)</script>', 'La connexion a échoué. Réessayez plus tard.'],
    ])(
      'explique en tête de la rubrique le refus ?error=%s rapporté par un lien de retour',
      async (code, message) => {
        const { openBlock, security, methods } = await openSecurity(
          [aPasswordAccount()],
          [aDeviceSession()],
          `/compte/securite?error=${encodeURIComponent(code)}`,
        );
        await openBlock('Gérer les méthodes de connexion');

        expect(alertsIn(security())).toEqual([message]);
        expect(alertsIn(methods())).toEqual([]);
        expect(
          security().getByRole('heading', { level: 2, name: 'Sécurité' }).nextElementSibling,
        ).toBe(security().getByRole('alert'));
      },
    );

    it('explique le refus ?error= en tête de la rubrique même si les méthodes de connexion sont illisibles', async () => {
      const { main } = await openAccountApp('/compte/securite?error=INVALID_USER', aSessionBody(), [
        { request: LIST_ACCOUNTS, reply: serverDown },
        deviceSessions([aDeviceSession()]),
      ]);
      const security = within(main().getByRole('region', { name: 'Sécurité' }));

      expect(alertsIn(security)).toEqual([
        OTHER_ACCOUNT_LINK,
        'Impossible de charger vos méthodes de connexion.',
      ]);
    });

    it('délie Google et ne le retire de la liste qu’après la réponse', async () => {
      const { openBlock, methods, pending, respond, view } = await openSecurity(BOTH);
      await openBlock('Gérer les méthodes de connexion');

      await userEvent.click(
        within(rowFor(methods, 'Google')).getByRole('button', { name: 'Délier' }),
      );
      const request = await pending(UNLINK_ACCOUNT);
      expect(request.request.body).toEqual({ accountId: 'account-google' });
      const beforeAnswer = rowsIn(methods).map(textOf);
      request.flush({ status: true });
      await respond(linkedAccounts([aPasswordAccount()]));

      expect(beforeAnswer).toEqual(['Mot de passe', 'Google', 'Lien magique'].map(startsWith));
      expect(rowsIn(methods).map(textOf)).toEqual(['Mot de passe', 'Lien magique'].map(startsWith));
      expect(unlinkButtons(methods)).toEqual([]);
      expect(view.getByRole('status').textContent.trim()).toBe(
        'Succès : La méthode de connexion a été déliée.',
      );
    });

    it('délie le mot de passe par l’identifiant de sa ligne', async () => {
      const { openBlock, methods, pending } = await openSecurity(BOTH);
      await openBlock('Gérer les méthodes de connexion');

      await userEvent.click(
        within(rowFor(methods, 'Mot de passe')).getByRole('button', { name: 'Délier' }),
      );

      expect((await pending(UNLINK_ACCOUNT)).request.body).toEqual({
        accountId: 'account-credential',
      });
    });

    it('n’émet qu’une déliaison sur un double clic et signale le bouton occupé', async () => {
      const { openBlock, methods, httpMock, respond } = await openSecurity(BOTH);
      await openBlock('Gérer les méthodes de connexion');
      const button = within(rowFor(methods, 'Google')).getByRole('button', { name: 'Délier' });

      await userEvent.dblClick(button);
      TestBed.tick();
      const requests = httpMock.match(UNLINK_ACCOUNT);

      expect(requests).toHaveLength(1);
      expect(button.getAttribute('aria-busy')).toBe('true');
      for (const request of requests) request.flush({ status: true });
      await respond(linkedAccounts([aPasswordAccount()]));
      expect(alertsIn(methods())).toEqual([]);
    });

    it('propose de se reconnecter quand le serveur exige une session récente, sans rien retirer', async () => {
      const { openBlock, methods, pending, settle, reauthPanel, httpMock } =
        await openSecurity(BOTH);
      await openBlock('Gérer les méthodes de connexion');

      await userEvent.click(
        within(rowFor(methods, 'Google')).getByRole('button', { name: 'Délier' }),
      );
      refuse(403, { code: 'SESSION_NOT_FRESH', message: 'Session is not fresh' })(
        await pending(UNLINK_ACCOUNT),
      );
      await settle();

      expect(document.activeElement).toBe(
        reauthPanel().getByRole('heading', { name: 'Confirmez votre identité' }),
      );
      expect(reauthPanel().getByRole('button', { name: 'Continuer avec Google' })).toBeTruthy();
      expect(alertsIn(methods())).toEqual([]);
      expect(rowsIn(methods).map(textOf)).toEqual(
        ['Mot de passe', 'Google', 'Lien magique'].map(startsWith),
      );
      expect(httpMock.match(LIST_ACCOUNTS)).toHaveLength(0);
    });

    it.each<[string, Reply, string]>([
      [
        'la dernière méthode',
        refuse(400, {
          code: 'FAILED_TO_UNLINK_LAST_ACCOUNT',
          message: 'You cannot unlink your last account',
        }),
        'Vous ne pouvez pas délier votre dernière méthode de connexion.',
      ],
      ['un 429', tooManyAttempts, 'Trop de tentatives. Réessayez dans 30 secondes.'],
      ['un 500', serverDown, 'La modification a échoué. Réessayez plus tard.'],
    ])('annonce le refus de délier (%s), méthode conservée', async (_cas, reply, message) => {
      const { openBlock, methods, pending, settle, view } = await openSecurity(BOTH);
      await openBlock('Gérer les méthodes de connexion');

      await userEvent.click(
        within(rowFor(methods, 'Google')).getByRole('button', { name: 'Délier' }),
      );
      reply(await pending(UNLINK_ACCOUNT));
      await settle();

      expect(alertsIn(methods())).toEqual([message]);
      expect(rowsIn(methods).map(textOf)).toEqual(
        ['Mot de passe', 'Google', 'Lien magique'].map(startsWith),
      );
      expect(view.queryByRole('region', { name: 'Confirmez votre identité' })).toBeNull();
    });

    it('explique qu’un compte protégé par la double authentification garde son mot de passe', async () => {
      const { openBlock, methods, pending, settle } = await openSecurity(
        BOTH,
        [aDeviceSession()],
        '/compte/securite',
        aSessionBody({ email: 'ana@example.com', twoFactorEnabled: true }),
      );
      await openBlock('Gérer les méthodes de connexion');

      await userEvent.click(
        within(rowFor(methods, 'Mot de passe')).getByRole('button', { name: 'Délier' }),
      );
      refuse(409, {
        type: 'about:blank',
        title: 'Double authentification active',
        status: 409,
        code: 'TWO_FACTOR_REQUIRES_PASSWORD',
      })(await pending(UNLINK_ACCOUNT));
      await settle();

      expect(alertsIn(methods())).toEqual([
        'Désactivez d’abord la double authentification : elle exige votre mot de passe.',
      ]);
      expect(rowsIn(methods).map(textOf)).toEqual(
        ['Mot de passe', 'Google', 'Lien magique'].map(startsWith),
      );
    });

    it('ne présente aucune violation axe avec les méthodes et un refus de Google affichés', async () => {
      const { openBlock, security, methods, root } = await openSecurity(
        BOTH,
        [aDeviceSession()],
        '/compte/securite?error=email_does_not_match',
      );
      await openBlock('Gérer les méthodes de connexion');

      const violations = await axeViolations(root);

      expect(alertsIn(security())).toHaveLength(1);
      expect(unlinkButtons(methods)).toHaveLength(2);
      expect(violations).toEqual([]);
    });
  });

  describe('appareils connectés', () => {
    const THIS_LAPTOP = aDeviceSession();
    const PHONE = aDeviceSession({
      id: 'session-telephone',
      current: false,
      userAgent: ANDROID_CHROME,
      updatedAt: '2026-11-07T18:30:00.000Z',
    });
    const OLD_DEVICE = aDeviceSession({
      id: 'session-ancienne',
      current: false,
      userAgent: null,
      updatedAt: '2026-11-01T09:00:00.000Z',
    });
    const UNORDERED = [OLD_DEVICE, THIS_LAPTOP, PHONE];

    type DevicesScope = () => { queryAllByRole: (role: 'listitem') => HTMLElement[] };

    const textOf = (element: HTMLElement): string =>
      element.textContent.replace(/\s+/g, ' ').trim();
    const rowsIn = (devices: DevicesScope) => devices().queryAllByRole('listitem');
    const rowFor = (devices: DevicesScope, label: string): HTMLElement => {
      const row = rowsIn(devices).find((item) => textOf(item).includes(label));
      if (row === undefined) throw new Error(`aucune ligne « ${label} »`);
      return row;
    };

    it('liste les appareils, celui-ci d’abord puis du plus récemment actif au plus ancien', async () => {
      const { openBlock, devices } = await openSecurity([aPasswordAccount()], UNORDERED);
      await openBlock('Gérer les appareils connectés');

      const rows = rowsIn(devices).map(textOf);

      expect(rows).toHaveLength(3);
      expect(rows[0]).toContain('Edge sur Windows');
      expect(rows[0]).toContain('Dernière activité : 5 novembre 2026');
      expect(rows[1]).toContain('Chrome sur Android');
      expect(rows[1]).toContain('Dernière activité : 7 novembre 2026');
      expect(rows[2]).toContain('Appareil inconnu');
      expect(rows[2]).toContain('Dernière activité : 1 novembre 2026');
    });

    it('signale en texte l’appareil utilisé et ne propose de déconnecter que les autres', async () => {
      const { openBlock, devices } = await openSecurity([aPasswordAccount()], UNORDERED);
      await openBlock('Gérer les appareils connectés');

      const current = rowFor(devices, 'Edge sur Windows');
      const others = rowsIn(devices).filter((row) => row !== current);

      expect(within(current).getByText('Cet appareil')).toBeTruthy();
      expect(within(current).queryAllByRole('button')).toEqual([]);
      expect(
        others.map((row) => describedBy(within(row).getByRole('button', { name: 'Déconnecter' }))),
      ).toEqual(['Chrome sur Android', 'Appareil inconnu']);
      expect(rowsIn(devices).filter((row) => textOf(row).includes('Cet appareil'))).toEqual([
        current,
      ]);
    });

    it('déconnecte un autre appareil et ne le retire de la liste qu’après la réponse', async () => {
      const { openBlock, devices, pending, respond, view } = await openSecurity(
        [aPasswordAccount()],
        UNORDERED,
      );
      await openBlock('Gérer les appareils connectés');

      await userEvent.click(
        within(rowFor(devices, 'Chrome sur Android')).getByRole('button', { name: 'Déconnecter' }),
      );
      const request = await pending(revokeSession('session-telephone'));
      const beforeAnswer = rowsIn(devices).map(textOf);
      request.flush(null, { status: 204, statusText: 'No Content' });
      await respond(deviceSessions([OLD_DEVICE, THIS_LAPTOP]));

      expect(beforeAnswer.some((row) => row.includes('Chrome sur Android'))).toBe(true);
      const after = rowsIn(devices).map(textOf);
      expect(after).toHaveLength(2);
      expect(after.some((row) => row.includes('Chrome sur Android'))).toBe(false);
      expect(view.getByRole('status').textContent.trim()).toBe(
        'Succès : L’appareil a été déconnecté.',
      );
    });

    it('déconnecte tous les autres appareils et ne garde que celui-ci', async () => {
      const { openBlock, devices, pending, respond, view } = await openSecurity(
        [aPasswordAccount()],
        UNORDERED,
      );
      await openBlock('Gérer les appareils connectés');

      await userEvent.click(
        devices().getByRole('button', { name: 'Déconnecter tous les autres appareils' }),
      );
      (await pending(REVOKE_OTHER_SESSIONS)).flush({ status: true });
      await respond(deviceSessions([THIS_LAPTOP]));

      const rows = rowsIn(devices).map(textOf);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toContain('Cet appareil');
      expect(
        devices().queryByRole('button', { name: 'Déconnecter tous les autres appareils' }),
      ).toBeNull();
      expect(view.getByRole('status').textContent.trim()).toBe(
        'Succès : Vos autres appareils ont été déconnectés.',
      );
    });

    it('n’émet qu’une révocation sur un double clic et signale le bouton occupé', async () => {
      const { openBlock, devices, httpMock, respond } = await openSecurity(
        [aPasswordAccount()],
        UNORDERED,
      );
      await openBlock('Gérer les appareils connectés');
      const button = within(rowFor(devices, 'Chrome sur Android')).getByRole('button', {
        name: 'Déconnecter',
      });

      await userEvent.dblClick(button);
      TestBed.tick();
      const requests = httpMock.match(revokeSession('session-telephone'));

      expect(requests).toHaveLength(1);
      expect(button.getAttribute('aria-busy')).toBe('true');
      for (const request of requests)
        request.flush(null, { status: 204, statusText: 'No Content' });
      await respond(deviceSessions([OLD_DEVICE, THIS_LAPTOP]));
      expect(alertsIn(devices())).toEqual([]);
    });

    it('n’émet qu’une déconnexion des autres appareils sur un double clic et signale le bouton occupé', async () => {
      const { openBlock, devices, httpMock, respond } = await openSecurity(
        [aPasswordAccount()],
        UNORDERED,
      );
      await openBlock('Gérer les appareils connectés');
      const button = devices().getByRole('button', {
        name: 'Déconnecter tous les autres appareils',
      });

      await userEvent.dblClick(button);
      TestBed.tick();
      const requests = httpMock.match(REVOKE_OTHER_SESSIONS);

      expect(requests).toHaveLength(1);
      expect(button.getAttribute('aria-busy')).toBe('true');
      for (const request of requests) request.flush({ status: true });
      await respond(deviceSessions([THIS_LAPTOP]));
      expect(alertsIn(devices())).toEqual([]);
    });

    it('explique le refus de déconnecter l’appareil utilisé', async () => {
      const { openBlock, devices, pending, settle } = await openSecurity(
        [aPasswordAccount()],
        UNORDERED,
      );
      await openBlock('Gérer les appareils connectés');

      await userEvent.click(
        within(rowFor(devices, 'Chrome sur Android')).getByRole('button', { name: 'Déconnecter' }),
      );
      refuse(409, {
        type: 'about:blank',
        title: 'Session courante',
        status: 409,
        code: 'CURRENT_SESSION',
      })(await pending(revokeSession('session-telephone')));
      await settle();

      expect(alertsIn(devices())).toEqual([
        'Vous ne pouvez pas déconnecter ici l’appareil que vous utilisez.',
      ]);
    });

    it('annonce l’échec de la lecture des appareils et la relance à la demande', async () => {
      const { main, respond } = await openAccountApp('/compte/securite', aSessionBody(), [
        linkedAccounts([aPasswordAccount()]),
        { request: DEVICE_SESSIONS, reply: serverDown },
      ]);
      const devices = () =>
        within(
          within(main().getByRole('region', { name: 'Sécurité' })).getByRole('region', {
            name: 'Appareils connectés',
          }),
        );

      expect(alertsIn(devices())).toEqual(['Impossible de charger vos appareils connectés.']);
      await userEvent.click(devices().getByRole('button', { name: 'Réessayer' }));
      await respond(deviceSessions([THIS_LAPTOP, PHONE]));

      expect(rowsIn(devices)).toHaveLength(2);
      expect(alertsIn(devices())).toEqual([]);
    });

    it('lit les appareils du compte une seule fois à l’arrivée', async () => {
      const { httpMock } = await openSecurity([aPasswordAccount()], UNORDERED);

      expect(httpMock.match(DEVICE_SESSIONS)).toHaveLength(0);
    });

    it('ne présente aucune violation axe avec la liste des appareils affichée', async () => {
      const { openBlock, devices, root } = await openSecurity([aPasswordAccount()], UNORDERED);
      await openBlock('Gérer les appareils connectés');

      const violations = await axeViolations(root);

      expect(rowsIn(devices)).toHaveLength(3);
      expect(violations).toEqual([]);
    });
  });

  describe('adresse email', () => {
    const CURRENT_EMAIL = 'ana@example.com';
    const NEW_EMAIL = 'ana.nouvelle@example.com';
    const INVALID_EMAIL = 'Saisissez une adresse email valide.';
    const SAME_EMAIL = 'Saisissez une adresse différente de votre adresse actuelle.';
    const LINK_SENT = 'Un lien de confirmation a été envoyé à votre adresse actuelle.';

    it('affiche l’adresse actuelle et demande la nouvelle avec le champ email du navigateur', async () => {
      const { openBlock, emailChange } = await openSecurity([aPasswordAccount()]);
      await openBlock('Gérer l’adresse email');

      const field = emailChange().getByLabelText('Nouvelle adresse email');
      expect(emailChange().getByText(CURRENT_EMAIL)).toBeTruthy();
      expect(field.getAttribute('type')).toBe('email');
      expect(field.getAttribute('autocomplete')).toBe('email');
      expect(alertsIn(emailChange())).toEqual([]);
    });

    it('envoie la nouvelle adresse avec un retour sur la rubrique Sécurité', async () => {
      const { openBlock, submitEmailChange, pending } = await openSecurity([aPasswordAccount()]);
      await openBlock('Gérer l’adresse email');

      await submitEmailChange(NEW_EMAIL);

      expect((await pending(CHANGE_EMAIL)).request.body).toEqual({
        newEmail: NEW_EMAIL,
        callbackURL: '/compte/securite',
      });
    });

    it('annonce l’envoi du lien à l’adresse actuelle, garde l’adresse affichée et vide le champ', async () => {
      const { openBlock, submitEmailChange, pending, settle, view, emailChange, httpMock } =
        await openSecurity([aPasswordAccount()]);
      await openBlock('Gérer l’adresse email');
      await submitEmailChange(NEW_EMAIL);

      (await pending(CHANGE_EMAIL)).flush({ status: true });
      await settle();

      expect(view.getByRole('status').textContent.trim()).toBe(`Information : ${LINK_SENT}`);
      expect(emailChange().getByText(CURRENT_EMAIL)).toBeTruthy();
      expect(emailChange().queryByText(NEW_EMAIL)).toBeNull();
      expect(emailChange().getByLabelText('Nouvelle adresse email')).toHaveProperty('value', '');
      expect(alertsIn(emailChange())).toEqual([]);
      expect(httpMock.match(GET_SESSION)).toHaveLength(0);
    });

    it.each([
      ['vide', '', INVALID_EMAIL],
      ['invalide', 'ana.nouvelle@', INVALID_EMAIL],
      ['identique à l’adresse actuelle', CURRENT_EMAIL, SAME_EMAIL],
      ['identique à l’adresse actuelle à la casse près', 'Ana@Example.COM', SAME_EMAIL],
    ])(
      'refuse une nouvelle adresse %s sans appeler le serveur et le dit sur le champ',
      async (_cas, newEmail, message) => {
        const { openBlock, submitEmailChange, settle, emailChange, httpMock } = await openSecurity([
          aPasswordAccount(),
        ]);
        await openBlock('Gérer l’adresse email');

        await submitEmailChange(newEmail);
        await settle();

        const field = emailChange().getByLabelText('Nouvelle adresse email');
        expect(httpMock.match(CHANGE_EMAIL)).toHaveLength(0);
        expect(field.getAttribute('aria-invalid')).toBe('true');
        expect(describedBy(field)).toBe(message);
        expect(document.activeElement).toBe(field);
      },
    );

    it.each(GENERIC_REFUSALS)(
      'annonce dans la section le refus de la demande après %s, adresse inchangée',
      async (_cas, reply, message) => {
        const { openBlock, submitEmailChange, pending, settle, emailChange, view } =
          await openSecurity([aPasswordAccount()]);
        await openBlock('Gérer l’adresse email');
        await submitEmailChange(NEW_EMAIL);

        reply(await pending(CHANGE_EMAIL));
        await settle();

        expect(alertsIn(emailChange())).toEqual([message]);
        expect(emailChange().getByText(CURRENT_EMAIL)).toBeTruthy();
        expect(view.queryAllByText(LINK_SENT, { exact: false })).toEqual([]);
      },
    );

    it('n’émet qu’une demande sur un double clic et signale le bouton occupé', async () => {
      const { openBlock, emailChange, httpMock, settle, view } = await openSecurity([
        aPasswordAccount(),
      ]);
      await openBlock('Gérer l’adresse email');
      await userEvent.click(emailChange().getByLabelText('Nouvelle adresse email'));
      await userEvent.paste(NEW_EMAIL);
      const button = emailChange().getByRole('button', { name: 'Changer d’adresse email' });

      await userEvent.dblClick(button);
      TestBed.tick();
      const requests = httpMock.match(CHANGE_EMAIL);

      expect(requests).toHaveLength(1);
      expect(button.getAttribute('aria-busy')).toBe('true');
      for (const request of requests) request.flush({ status: true });
      await settle();
      expect(view.getByRole('status').textContent.trim()).toBe(`Information : ${LINK_SENT}`);
    });

    it('propose de changer d’adresse même si les méthodes de connexion sont illisibles', async () => {
      const { openBlock, main } = await openAccountApp('/compte/securite', aSessionBody(), [
        { request: LIST_ACCOUNTS, reply: serverDown },
        deviceSessions([aDeviceSession()]),
      ]);
      await openBlock('Gérer l’adresse email');
      const emailChange = within(
        within(main().getByRole('region', { name: 'Sécurité' })).getByRole('region', {
          name: 'Adresse email',
        }),
      );

      expect(emailChange.getByText(CURRENT_EMAIL)).toBeTruthy();
      expect(emailChange.getByLabelText('Nouvelle adresse email')).toBeTruthy();
    });

    it('affiche la nouvelle adresse au retour du lien de vérification, lue par la session à l’arrivée', async () => {
      const { openBlock, main } = await openAccountApp(
        '/compte/securite',
        aSessionBody({ email: NEW_EMAIL }),
        [linkedAccounts([aPasswordAccount()]), deviceSessions([aDeviceSession()])],
      );
      await openBlock('Gérer l’adresse email');
      const emailChange = within(
        within(main().getByRole('region', { name: 'Sécurité' })).getByRole('region', {
          name: 'Adresse email',
        }),
      );

      expect(emailChange.getByText(NEW_EMAIL)).toBeTruthy();
      expect(emailChange.queryByText(CURRENT_EMAIL)).toBeNull();
    });

    it('ne présente aucune violation axe avec une erreur affichée sur la nouvelle adresse', async () => {
      const { openBlock, submitEmailChange, settle, root, emailChange } = await openSecurity([
        aPasswordAccount(),
      ]);
      await openBlock('Gérer l’adresse email');
      await submitEmailChange('ana.nouvelle@');
      await settle();

      const violations = await axeViolations(root);

      expect(
        emailChange().getByLabelText('Nouvelle adresse email').getAttribute('aria-invalid'),
      ).toBe('true');
      expect(violations).toEqual([]);
    });
  });
  describe('double authentification', () => {
    const MANUAL_KEY = 'JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP JBSW';
    const QR_NAME = 'QR code à scanner avec votre application d’authentification';
    const WRONG_PASSWORD_MESSAGE = 'Le mot de passe actuel est incorrect.';
    const wrongPassword = refuse(400, { code: 'INVALID_PASSWORD', message: 'Invalid password' });
    const wrongCode = refuse(401, { code: 'INVALID_CODE', message: 'Invalid code' });
    const INACTIVE = aSessionBody({ email: 'ana@example.com' });
    const ACTIVE = aSessionBody({ email: 'ana@example.com', twoFactorEnabled: true });
    const sessionReread = (body: object): ExpectedRequest => ({
      request: GET_SESSION,
      reply: (req) => {
        req.flush(body);
      },
    });

    const openTwoFactor = async (
      session: object = INACTIVE,
      accounts: readonly LinkedAccountBody[] = [aPasswordAccount()],
    ) => {
      const app = await openSecurity(accounts, [aDeviceSession()], '/compte/securite', session);
      await app.openBlock('Gérer la double authentification');
      const passwordField = () => app.twoFactor().getByLabelText('Mot de passe actuel');
      const codeField = () => app.twoFactor().getByLabelText('Code de vérification');
      const openStep = async (action: string): Promise<void> => {
        await userEvent.click(app.twoFactor().getByRole('button', { name: action }));
        await app.settle();
      };
      const askPassword = async (action: string, password: string, confirm: string) => {
        await openStep(action);
        await app.fill(passwordField(), password);
        await userEvent.click(app.twoFactor().getByRole('button', { name: confirm }));
      };
      const startEnabling = (password = CURRENT_PASSWORD) =>
        askPassword('Activer la double authentification', password, 'Continuer');
      const scan = async (): Promise<void> => {
        await startEnabling();
        (await app.pending(TWO_FACTOR_ENABLE)).flush(aTwoFactorEnableResponse());
        await app.settle();
      };
      const submitCode = async (code: string): Promise<void> => {
        await app.fill(codeField(), code);
        await userEvent.click(app.twoFactor().getByRole('button', { name: 'Vérifier le code' }));
      };
      const confirm = async (): Promise<void> => {
        await scan();
        await submitCode('123456');
        (await app.pending(TWO_FACTOR_VERIFY)).flush(
          aSecondFactorResponse({ email: 'ana@example.com' }),
        );
        await app.respond(sessionReread(ACTIVE));
      };
      const shownCodes = () =>
        app
          .twoFactor()
          .queryAllByRole('listitem')
          .map((item) => item.textContent.trim());
      const refusedField = (field: () => HTMLElement) =>
        vi.waitFor(() => {
          TestBed.tick();
          expect(field().getAttribute('aria-invalid')).toBe('true');
        });
      return {
        ...app,
        passwordField,
        codeField,
        openStep,
        askPassword,
        startEnabling,
        scan,
        submitCode,
        confirm,
        shownCodes,
        refusedField,
      };
    };

    const twoFactorEnabled = (): boolean | undefined =>
      TestBed.inject(SessionStore).user()?.twoFactorEnabled;

    it('propose d’activer la double authentification à un compte qui a un mot de passe', async () => {
      const { twoFactor } = await openTwoFactor();

      expect(
        twoFactor().getByRole('button', { name: 'Activer la double authentification' }),
      ).toBeTruthy();
      expect(
        twoFactor().queryByRole('button', { name: 'Désactiver la double authentification' }),
      ).toBeNull();
      expect(twoFactor().queryByRole('img')).toBeNull();
    });

    it.each<[string, readonly LinkedAccountBody[]]>([
      ['un compte Google', [aGoogleAccount()]],
      ['un compte ouvert par lien magique', []],
    ])(
      'demande à %s de définir d’abord un mot de passe, sans bouton d’activation',
      async (_cas, accounts) => {
        const { twoFactor } = await openTwoFactor(INACTIVE, accounts);

        expect(
          twoFactor().getByText(
            'Définissez d’abord un mot de passe pour activer la double authentification.',
          ),
        ).toBeTruthy();
        expect(
          twoFactor().queryByRole('button', { name: 'Activer la double authentification' }),
        ).toBeNull();
      },
    );

    it('demande le mot de passe actuel avant toute requête, champ focalisé', async () => {
      const { openStep, passwordField, httpMock } = await openTwoFactor();

      await openStep('Activer la double authentification');

      expect(passwordField().getAttribute('autocomplete')).toBe('current-password');
      expect(document.activeElement).toBe(passwordField());
      expect(httpMock.match(TWO_FACTOR_ENABLE)).toHaveLength(0);
    });

    it('envoie le seul mot de passe pour démarrer l’activation', async () => {
      const { startEnabling, pending } = await openTwoFactor();

      await startEnabling();

      expect((await pending(TWO_FACTOR_ENABLE)).request.body).toEqual({
        password: CURRENT_PASSWORD,
      });
    });

    it('présente le QR code et la clé à saisir, sans les codes de secours, titre de l’étape focalisé', async () => {
      const { scan, twoFactor, codeField, root } = await openTwoFactor();

      await scan();

      const qr = twoFactor().getByRole('img', { name: QR_NAME });
      expect(qr.tagName.toLowerCase()).toBe('svg');
      expect(qr.children.length).toBeGreaterThan(0);
      expect(twoFactor().getByText(MANUAL_KEY)).toBeTruthy();
      expect(codeField().getAttribute('autocomplete')).toBe('one-time-code');
      expect(codeField().getAttribute('inputmode')).toBe('numeric');
      expect(document.activeElement).toBe(
        twoFactor().getByRole('heading', { level: 4, name: 'Scannez le QR code' }),
      );
      expect(FIRST_BACKUP_CODES.filter((code) => root.textContent.includes(code))).toEqual([]);
    });

    it('envoie le seul code saisi pour confirmer l’activation', async () => {
      const { scan, submitCode, pending } = await openTwoFactor();
      await scan();

      await submitCode('123456');

      expect((await pending(TWO_FACTOR_VERIFY)).request.body).toEqual({ code: '123456' });
    });

    it('active au code valide, relit la session puis affiche les codes de secours, titre focalisé', async () => {
      const { confirm, twoFactor, shownCodes, view } = await openTwoFactor();

      await confirm();

      expect(shownCodes()).toEqual(FIRST_BACKUP_CODES);
      expect(document.activeElement).toBe(
        twoFactor().getByRole('heading', { level: 4, name: 'Vos codes de secours' }),
      );
      expect(twoFactor().queryByRole('img')).toBeNull();
      expect(view.getByRole('status').textContent.trim()).toBe(
        'Succès : La double authentification est activée.',
      );
      expect(twoFactorEnabled()).toBe(true);
    });

    it('retire les codes de secours une fois notés, sans jamais les écrire dans le navigateur', async () => {
      const { confirm, twoFactor, root, settle } = await openTwoFactor();
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      await confirm();

      await userEvent.click(twoFactor().getByRole('button', { name: 'J’ai noté mes codes' }));
      await settle();

      expect(FIRST_BACKUP_CODES.filter((code) => root.textContent.includes(code))).toEqual([]);
      expect(setItem).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(
        twoFactor().getByRole('button', { name: 'Désactiver la double authentification' }),
      );
    });

    it('reste sur l’étape du QR code et le dit sur le champ quand le code est refusé', async () => {
      const { scan, submitCode, pending, refusedField, codeField, twoFactor, httpMock } =
        await openTwoFactor();
      await scan();
      await submitCode('000000');

      wrongCode(await pending(TWO_FACTOR_VERIFY));
      await refusedField(codeField);

      expect(describedBy(codeField())).toBe(
        'Code incorrect. Vérifiez votre application et réessayez.',
      );
      expect(document.activeElement).toBe(codeField());
      expect(twoFactor().getByRole('img', { name: QR_NAME })).toBeTruthy();
      expect(httpMock.match(GET_SESSION)).toHaveLength(0);
      expect(twoFactorEnabled()).toBe(false);
    });

    it('n’appelle pas le serveur sans code et le dit sur le champ, focalisé', async () => {
      const { scan, submitCode, settle, codeField, httpMock } = await openTwoFactor();
      await scan();

      await submitCode('');
      await settle();

      expect(httpMock.match(TWO_FACTOR_VERIFY)).toHaveLength(0);
      expect(codeField().getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(codeField())).toBe(
        'Saisissez le code à 6 chiffres affiché par votre application.',
      );
      expect(document.activeElement).toBe(codeField());
    });

    it('laisse la double authentification inactive quand on renonce avant de confirmer', async () => {
      const { scan, twoFactor, settle, httpMock, root } = await openTwoFactor();
      await scan();

      await userEvent.click(twoFactor().getByRole('button', { name: 'Annuler' }));
      await settle();

      expect(twoFactor().queryByRole('img')).toBeNull();
      expect(root.textContent).not.toContain(MANUAL_KEY);
      expect(document.activeElement).toBe(
        twoFactor().getByRole('button', { name: 'Activer la double authentification' }),
      );
      expect(httpMock.match(TWO_FACTOR_VERIFY)).toHaveLength(0);
      expect(httpMock.match(GET_SESSION)).toHaveLength(0);
      expect(twoFactorEnabled()).toBe(false);
    });

    it('rattache au champ le refus d’un mot de passe erroné, sans présenter de QR code', async () => {
      const { startEnabling, pending, refusedField, passwordField, twoFactor } =
        await openTwoFactor();
      await startEnabling('pas-le-bon-mot-de-passe');

      wrongPassword(await pending(TWO_FACTOR_ENABLE));
      await refusedField(passwordField);

      expect(describedBy(passwordField())).toBe(WRONG_PASSWORD_MESSAGE);
      expect(document.activeElement).toBe(passwordField());
      expect(twoFactor().queryByRole('img')).toBeNull();
    });

    it('n’appelle pas le serveur sans mot de passe et le dit sur le champ', async () => {
      const { startEnabling, settle, passwordField, httpMock } = await openTwoFactor();

      await startEnabling('');
      await settle();

      expect(httpMock.match(TWO_FACTOR_ENABLE)).toHaveLength(0);
      expect(passwordField().getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(passwordField())).toBe('Saisissez votre mot de passe actuel.');
    });

    it.each(GENERIC_REFUSALS)(
      'annonce dans la section le refus de l’activation après %s, sans QR code',
      async (_cas, reply, message) => {
        const { startEnabling, pending, settle, twoFactor } = await openTwoFactor();
        await startEnabling();

        reply(await pending(TWO_FACTOR_ENABLE));
        await settle();

        expect(alertsIn(twoFactor())).toEqual([message]);
        expect(twoFactor().queryByRole('img')).toBeNull();
      },
    );

    it('n’émet qu’une activation sur un double clic et signale le bouton occupé', async () => {
      const { openStep, fill, passwordField, twoFactor, httpMock, settle } = await openTwoFactor();
      await openStep('Activer la double authentification');
      await fill(passwordField(), CURRENT_PASSWORD);
      const button = twoFactor().getByRole('button', { name: 'Continuer' });

      await userEvent.dblClick(button);
      TestBed.tick();
      const requests = httpMock.match(TWO_FACTOR_ENABLE);

      expect(requests).toHaveLength(1);
      expect(button.getAttribute('aria-busy')).toBe('true');
      for (const request of requests) request.flush(aTwoFactorEnableResponse());
      await settle();
    });

    it('n’émet qu’une vérification du code sur un double clic et signale le bouton occupé', async () => {
      const { scan, fill, codeField, twoFactor, httpMock } = await openTwoFactor();
      await scan();
      await fill(codeField(), '123456');
      const button = twoFactor().getByRole('button', { name: 'Vérifier le code' });

      await userEvent.dblClick(button);
      TestBed.tick();
      const requests = httpMock.match(TWO_FACTOR_VERIFY);

      expect(requests).toHaveLength(1);
      expect(button.getAttribute('aria-busy')).toBe('true');
      for (const request of requests) request.flush(aSecondFactorResponse());
    });

    it('demande le mot de passe actuel pour désactiver, champ focalisé, avant toute requête', async () => {
      const { openStep, passwordField, httpMock } = await openTwoFactor(ACTIVE);

      await openStep('Désactiver la double authentification');

      expect(passwordField().getAttribute('autocomplete')).toBe('current-password');
      expect(document.activeElement).toBe(passwordField());
      expect(httpMock.match(TWO_FACTOR_DISABLE)).toHaveLength(0);
    });

    it('désactive avec le mot de passe, relit la session et propose de réactiver', async () => {
      const { askPassword, pending, respond, twoFactor, view } = await openTwoFactor(ACTIVE);
      await askPassword('Désactiver la double authentification', CURRENT_PASSWORD, 'Désactiver');

      const request = await pending(TWO_FACTOR_DISABLE);
      expect(request.request.body).toEqual({ password: CURRENT_PASSWORD });
      request.flush({ status: true });
      await respond(sessionReread(INACTIVE));

      expect(twoFactorEnabled()).toBe(false);
      expect(
        twoFactor().getByRole('button', { name: 'Activer la double authentification' }),
      ).toBeTruthy();
      expect(
        twoFactor().queryByRole('button', { name: 'Désactiver la double authentification' }),
      ).toBeNull();
      expect(view.getByRole('status').textContent.trim()).toBe(
        'Succès : La double authentification est désactivée.',
      );
    });

    it('garde la double authentification et le dit sur le champ quand le mot de passe est faux', async () => {
      const { askPassword, pending, refusedField, passwordField, httpMock } =
        await openTwoFactor(ACTIVE);
      await askPassword('Désactiver la double authentification', 'pas-le-bon', 'Désactiver');

      wrongPassword(await pending(TWO_FACTOR_DISABLE));
      await refusedField(passwordField);

      expect(describedBy(passwordField())).toBe(WRONG_PASSWORD_MESSAGE);
      expect(document.activeElement).toBe(passwordField());
      expect(httpMock.match(GET_SESSION)).toHaveLength(0);
      expect(twoFactorEnabled()).toBe(true);
    });

    it('génère de nouveaux codes de secours après le mot de passe et ne les montre qu’une fois', async () => {
      const { askPassword, pending, settle, twoFactor, shownCodes, root, httpMock } =
        await openTwoFactor(ACTIVE);
      await askPassword('Générer de nouveaux codes de secours', CURRENT_PASSWORD, 'Générer');

      const request = await pending(TWO_FACTOR_BACKUP_CODES);
      expect(request.request.body).toEqual({ password: CURRENT_PASSWORD });
      request.flush(aBackupCodesResponse());
      await settle();

      expect(shownCodes()).toEqual(RENEWED_BACKUP_CODES);
      expect(document.activeElement).toBe(
        twoFactor().getByRole('heading', { level: 4, name: 'Vos codes de secours' }),
      );
      await userEvent.click(twoFactor().getByRole('button', { name: 'J’ai noté mes codes' }));
      await settle();
      expect(RENEWED_BACKUP_CODES.filter((code) => root.textContent.includes(code))).toEqual([]);
      expect(httpMock.match(GET_SESSION)).toHaveLength(0);
    });

    it('ne présente aucune violation axe à l’étape du QR code', async () => {
      const { scan, twoFactor, root } = await openTwoFactor();
      await scan();

      const violations = await axeViolations(root);

      expect(twoFactor().getByRole('img', { name: QR_NAME })).toBeTruthy();
      expect(violations).toEqual([]);
    });

    it('ne présente aucune violation axe avec les codes de secours affichés', async () => {
      const { confirm, shownCodes, root } = await openTwoFactor();
      await confirm();

      const violations = await axeViolations(root);

      expect(shownCodes()).toHaveLength(10);
      expect(violations).toEqual([]);
    });

    describe('compléments', () => {
      const regenerate = async (app: Awaited<ReturnType<typeof openTwoFactor>>) => {
        await app.askPassword('Générer de nouveaux codes de secours', CURRENT_PASSWORD, 'Générer');
        (await app.pending(TWO_FACTOR_BACKUP_CODES)).flush(aBackupCodesResponse());
        await app.settle();
      };
      const leaveAndComeBack = async (app: Awaited<ReturnType<typeof openTwoFactor>>) => {
        await app.router.navigateByUrl('/compte/informations');
        await app.settle();
        await app.router.navigateByUrl('/compte/securite');
        await app.respond(linkedAccounts([aPasswordAccount()]), deviceSessions([aDeviceSession()]));
        await app.openBlock('Gérer la double authentification');
      };
      const textOfRoot = (root: HTMLElement): string => root.textContent;

      it('n’écrit jamais les codes de secours régénérés dans le stockage du navigateur', async () => {
        const app = await openTwoFactor(ACTIVE);
        const setItem = vi.spyOn(Storage.prototype, 'setItem');
        await regenerate(app);

        await userEvent.click(app.twoFactor().getByRole('button', { name: 'J’ai noté mes codes' }));
        await app.settle();

        expect(setItem).not.toHaveBeenCalled();
        expect(RENEWED_BACKUP_CODES.filter((code) => textOfRoot(app.root).includes(code))).toEqual(
          [],
        );
      });

      it('ne montre plus les codes de l’activation après être sorti de la rubrique puis revenu', async () => {
        const app = await openTwoFactor();
        await app.confirm();

        await leaveAndComeBack(app);

        expect(app.shownCodes()).toEqual([]);
        expect(FIRST_BACKUP_CODES.filter((code) => textOfRoot(app.root).includes(code))).toEqual(
          [],
        );
        expect(
          app.twoFactor().getByRole('button', { name: 'Désactiver la double authentification' }),
        ).toBeTruthy();
      });

      it('ne montre plus les codes régénérés après être sorti de la rubrique puis revenu', async () => {
        const app = await openTwoFactor(ACTIVE);
        await regenerate(app);

        await leaveAndComeBack(app);

        expect(app.shownCodes()).toEqual([]);
        expect(RENEWED_BACKUP_CODES.filter((code) => textOfRoot(app.root).includes(code))).toEqual(
          [],
        );
      });

      it('dessine dans le SVG du template un module sombre par case sombre de la matrice', async () => {
        const { scan, twoFactor } = await openTwoFactor();
        await scan();

        const path = twoFactor().getByRole('img', { name: QR_NAME }).querySelector('path');
        const darkCells = qrModules(TOTP_URI)
          .flat()
          .filter((dark) => dark).length;

        expect(path?.getAttribute('d')?.match(/M/g)?.length).toBe(darkCells);
      });

      it('présente le QR code sans clé à recopier quand l’URI ne porte pas de secret', async () => {
        const { startEnabling, pending, settle, twoFactor, codeField } = await openTwoFactor();
        await startEnabling();

        (await pending(TWO_FACTOR_ENABLE)).flush(
          aTwoFactorEnableResponse({
            totpURI: 'otpauth://totp/RecetteFlix:ana%40example.com?issuer=RecetteFlix',
          }),
        );
        await settle();

        expect(twoFactor().getByRole('img', { name: QR_NAME })).toBeTruthy();
        expect(twoFactor().queryByText(/Impossible de scanner/)).toBeNull();
        expect(codeField()).toBeTruthy();
      });

      it('rend le focus au bouton d’activation quand on renonce au mot de passe', async () => {
        const { openStep, twoFactor, settle, httpMock } = await openTwoFactor();
        await openStep('Activer la double authentification');

        await userEvent.click(twoFactor().getByRole('button', { name: 'Annuler' }));
        await settle();

        expect(twoFactor().queryByLabelText('Mot de passe actuel')).toBeNull();
        expect(document.activeElement).toBe(
          twoFactor().getByRole('button', { name: 'Activer la double authentification' }),
        );
        expect(httpMock.match(TWO_FACTOR_ENABLE)).toHaveLength(0);
      });

      it.each([
        ['la désactivation', 'Désactiver la double authentification', TWO_FACTOR_DISABLE],
        [
          'la régénération des codes',
          'Générer de nouveaux codes de secours',
          TWO_FACTOR_BACKUP_CODES,
        ],
      ])(
        'rend le focus au bouton principal quand on renonce à %s',
        async (_cas, action, request) => {
          const { openStep, twoFactor, settle, httpMock } = await openTwoFactor(ACTIVE);
          await openStep(action);

          await userEvent.click(twoFactor().getByRole('button', { name: 'Annuler' }));
          await settle();

          expect(twoFactor().queryByLabelText('Mot de passe actuel')).toBeNull();
          expect(document.activeElement).toBe(
            twoFactor().getByRole('button', { name: 'Désactiver la double authentification' }),
          );
          expect(httpMock.match(request)).toHaveLength(0);
        },
      );

      it('ignore « Annuler » pendant la vérification du code puis affiche les codes', async () => {
        const { scan, submitCode, pending, respond, twoFactor, shownCodes } = await openTwoFactor();
        await scan();
        await submitCode('123456');
        const request = await pending(TWO_FACTOR_VERIFY);

        await userEvent.click(twoFactor().getByRole('button', { name: 'Annuler' }));
        TestBed.tick();

        expect(twoFactor().getByRole('img', { name: QR_NAME })).toBeTruthy();
        request.flush(aSecondFactorResponse({ email: 'ana@example.com' }));
        await respond(sessionReread(ACTIVE));
        expect(shownCodes()).toEqual(FIRST_BACKUP_CODES);
      });

      it.each(
        GENERIC_REFUSALS.flatMap(([cas, reply, message]) => [
          [
            'la désactivation',
            cas,
            'Désactiver la double authentification',
            'Désactiver',
            TWO_FACTOR_DISABLE,
            reply,
            message,
          ] as const,
          [
            'la régénération des codes',
            cas,
            'Générer de nouveaux codes de secours',
            'Générer',
            TWO_FACTOR_BACKUP_CODES,
            reply,
            message,
          ] as const,
        ]),
      )(
        'annonce dans la section le refus de %s après %s, mot de passe toujours demandé',
        async (_cas, _refus, action, confirmLabel, request, reply, message) => {
          const { askPassword, pending, settle, twoFactor, passwordField, httpMock } =
            await openTwoFactor(ACTIVE);
          await askPassword(action, CURRENT_PASSWORD, confirmLabel);

          reply(await pending(request));
          await settle();

          expect(alertsIn(twoFactor())).toEqual([message]);
          expect(passwordField()).toBeTruthy();
          expect(httpMock.match(GET_SESSION)).toHaveLength(0);
        },
      );

      it.each(GENERIC_REFUSALS)(
        'annonce dans la section le refus de la confirmation après %s, QR code conservé',
        async (_cas, reply, message) => {
          const { scan, submitCode, pending, settle, twoFactor, codeField, httpMock } =
            await openTwoFactor();
          await scan();
          await submitCode('123456');

          reply(await pending(TWO_FACTOR_VERIFY));
          await settle();

          expect(alertsIn(twoFactor())).toEqual([message]);
          expect(twoFactor().getByRole('img', { name: QR_NAME })).toBeTruthy();
          expect(codeField().getAttribute('aria-invalid')).toBe('false');
          expect(httpMock.match(GET_SESSION)).toHaveLength(0);
          expect(twoFactorEnabled()).toBe(false);
        },
      );
    });
  });

  describe('suppression du compte', () => {
    const IRREVERSIBLE = 'Cette action est définitive et ne peut pas être annulée.';
    const UNDERSTOOD = 'Je comprends que cette action est définitive';
    const DELETED: Reply = (req) => {
      req.flush({ success: true, message: 'User deleted' });
    };
    const sessionExpired = refuse(400, {
      code: 'SESSION_EXPIRED',
      message: 'Session expired. Re-authenticate to perform this action.',
    });
    const wrongPassword = refuse(400, { code: 'INVALID_PASSWORD', message: 'Invalid password' });
    const tarte = aRecipe({ id: 'tarte', title: 'Tarte aux pommes' });
    const soupe = aRecipe({ id: 'soupe', title: 'Soupe au pistou' });
    const published =
      (recipes: readonly object[], hasMore = false): Reply =>
      (req) => {
        req.flush({ recipes, hasMore });
      };
    const hundredRecipes = Array.from({ length: 100 }, (_, n) =>
      aRecipe({ id: `recette-${String(n)}`, title: `Recette ${String(n)}` }),
    );

    type DeletionScope = Awaited<ReturnType<typeof startAccountApp>> & {
      readonly security: Awaited<ReturnType<typeof openSecurity>>['security'];
      readonly fill: (field: HTMLElement, value: string) => Promise<void>;
    };

    const withDeletion = <T extends DeletionScope>(app: T) => {
      const deletion = () =>
        within(app.security().getByRole('region', { name: 'Supprimer mon compte' }));
      const passwordField = () => deletion().getByLabelText('Mot de passe actuel');
      const understood = () => deletion().getByRole('checkbox', { name: UNDERSTOOD });
      const confirmButton = () =>
        deletion().getByRole('button', { name: 'Supprimer définitivement' });
      const startDeletion = async (recipes: Reply = published([tarte, soupe])): Promise<void> => {
        await userEvent.click(deletion().getByRole('button', { name: 'Supprimer mon compte' }));
        await app.respond({ request: MY_RECIPES, reply: recipes });
      };
      const confirmWithPassword = async (password = CURRENT_PASSWORD): Promise<void> => {
        await startDeletion();
        await app.fill(passwordField(), password);
        await userEvent.click(confirmButton());
      };
      const leaveAfterDeletion = async (): Promise<void> => {
        DELETED(await app.pending(DELETE_USER));
        await vi.waitFor(() => {
          TestBed.tick();
          for (const req of app.httpMock.match(GET_SESSION)) req.flush(null);
          expect(app.router.url).toBe('/');
        });
        await app.settle();
      };
      const refusedField = () =>
        vi.waitFor(() => {
          TestBed.tick();
          expect(passwordField().getAttribute('aria-invalid')).toBe('true');
        });
      return {
        ...app,
        deletion,
        passwordField,
        understood,
        confirmButton,
        startDeletion,
        confirmWithPassword,
        leaveAfterDeletion,
        refusedField,
      };
    };

    const openDeletion = async (accounts: readonly LinkedAccountBody[] = [aPasswordAccount()]) =>
      withDeletion(await openSecurity(accounts));

    const sessionStatus = () => TestBed.inject(SessionStore).state().status;

    it('annonce une action définitive sans lire les recettes à l’arrivée', async () => {
      const { deletion, httpMock } = await openDeletion();

      expect(deletion().getByText(IRREVERSIBLE)).toBeTruthy();
      expect(deletion().getByRole('button', { name: 'Supprimer mon compte' })).toBeTruthy();
      expect(deletion().queryByRole('button', { name: 'Supprimer définitivement' })).toBeNull();
      expect(httpMock.match(MY_RECIPES)).toHaveLength(0);
    });

    it('annonce dès l’arrivée que mes groupes passent à leur membre le plus ancien', async () => {
      const { deletion } = await openDeletion();

      expect(
        deletion().getByText('Vos groupes passent à leur membre le plus ancien.'),
      ).toBeTruthy();
    });

    it.each<[string, Reply, string]>([
      ['aucune recette', published([]), 'Vous n’avez publié aucune recette.'],
      [
        'une recette',
        published([tarte]),
        'Votre recette publiée sera supprimée avec votre compte.',
      ],
      [
        'deux recettes',
        published([tarte, soupe]),
        'Vos 2 recettes publiées seront supprimées avec votre compte.',
      ],
      [
        'plus de cent recettes',
        published(hundredRecipes, true),
        'Plus de 100 recettes publiées seront supprimées avec votre compte.',
      ],
    ])(
      'annonce avant confirmation le sort de mes recettes publiées : %s',
      async (_cas, recipes, message) => {
        const { startDeletion, deletion } = await openDeletion();

        await startDeletion(recipes);

        expect(deletion().getByText(message)).toBeTruthy();
      },
    );

    it('demande le mot de passe actuel, titre de l’étape focalisé, bouton destructif désactivé tant qu’il manque', async () => {
      const { startDeletion, deletion, passwordField, confirmButton, httpMock } =
        await openDeletion();

      await startDeletion();

      expect(document.activeElement).toBe(
        deletion().getByRole('heading', { level: 4, name: 'Confirmer la suppression' }),
      );
      expect(passwordField().getAttribute('autocomplete')).toBe('current-password');
      expect(confirmButton().hasAttribute('disabled')).toBe(true);
      expect(deletion().queryByRole('checkbox', { name: UNDERSTOOD })).toBeNull();
      expect(httpMock.match(DELETE_USER)).toHaveLength(0);
    });

    it('envoie le seul mot de passe saisi, bouton activé dès qu’il est rempli', async () => {
      const { startDeletion, fill, passwordField, confirmButton, pending } = await openDeletion();
      await startDeletion();

      await fill(passwordField(), CURRENT_PASSWORD);
      const enabled = !confirmButton().hasAttribute('disabled');
      await userEvent.click(confirmButton());

      expect(enabled).toBe(true);
      expect((await pending(DELETE_USER)).request.body).toEqual({ password: CURRENT_PASSWORD });
    });

    it.each<[string, readonly LinkedAccountBody[]]>([
      ['un compte Google', [aGoogleAccount()]],
      ['un compte ouvert par lien magique', []],
    ])(
      'demande à %s de cocher « je comprends » avant de supprimer, sans mot de passe',
      async (_cas, accounts) => {
        const { startDeletion, deletion, understood, confirmButton, pending } =
          await openDeletion(accounts);
        await startDeletion();
        const disabledBefore = confirmButton().hasAttribute('disabled');

        await userEvent.click(understood());
        const disabledAfter = confirmButton().hasAttribute('disabled');
        await userEvent.click(confirmButton());

        expect(deletion().queryByLabelText('Mot de passe actuel')).toBeNull();
        expect([disabledBefore, disabledAfter]).toEqual([true, false]);
        expect((await pending(DELETE_USER)).request.body).toEqual({});
      },
    );

    it('déconnecte, ramène à l’accueil et annonce la suppression', async () => {
      const { confirmWithPassword, leaveAfterDeletion, root } = await openDeletion();
      await confirmWithPassword();

      await leaveAfterDeletion();

      expect(sessionStatus()).toBe('anonymous');
      expect(toastStackOf(root).getByRole('status').textContent.trim()).toBe(
        'Succès : Votre compte a été supprimé.',
      );
    });

    it('ne recrée pas sur l’appareil les favoris du compte supprimé', async () => {
      const app = await startAccountApp(
        '/compte/securite',
        aSessionBody({ email: 'ana@example.com' }),
      );
      await app.answer({
        request: ACCOUNT_FAVORITES,
        reply: (req) => {
          req.flush({ recipeIds: ['recette-1'] });
        },
      });
      await app.respond(linkedAccounts([aPasswordAccount()]), deviceSessions([aDeviceSession()]));
      const security = () => within(app.main().getByRole('region', { name: 'Sécurité' }));
      const { confirmWithPassword, leaveAfterDeletion } = withDeletion({
        ...app,
        security,
        fill: async (field: HTMLElement, value: string) => {
          await userEvent.click(field);
          await userEvent.paste(value);
        },
      });
      const favorites = TestBed.inject(FavoritesStore);
      const before = [...favorites.ids()];
      await confirmWithPassword();

      await leaveAfterDeletion();

      expect(before).toEqual(['recette-1']);
      expect([...favorites.ids()]).toEqual([]);
      expect(storedFavoriteIds()).toBeNull();
      expect(app.httpMock.match(MERGE_FAVORITES)).toHaveLength(0);
    });

    it('propose de se reconnecter quand le serveur exige une connexion récente, compte conservé', async () => {
      const { startDeletion, understood, confirmButton, pending, settle, reauthPanel, router } =
        await openDeletion([]);
      await startDeletion();
      await userEvent.click(understood());
      await userEvent.click(confirmButton());

      sessionExpired(await pending(DELETE_USER));
      await settle();

      expect(document.activeElement).toBe(
        reauthPanel().getByRole('heading', { name: 'Confirmez votre identité' }),
      );
      expect(sessionStatus()).toBe('authenticated');
      expect(router.url).toBe('/compte/securite');
    });

    it('rattache au champ le refus d’un mot de passe erroné, compte conservé', async () => {
      const { confirmWithPassword, pending, refusedField, passwordField, router } =
        await openDeletion();
      await confirmWithPassword('pas-le-bon-mot-de-passe');

      wrongPassword(await pending(DELETE_USER));
      await refusedField();

      expect(describedBy(passwordField())).toBe('Le mot de passe actuel est incorrect.');
      expect(document.activeElement).toBe(passwordField());
      expect(sessionStatus()).toBe('authenticated');
      expect(router.url).toBe('/compte/securite');
    });

    it.each(GENERIC_REFUSALS)(
      'annonce dans la section le refus de la suppression après %s, compte conservé',
      async (_cas, reply, message) => {
        const { confirmWithPassword, pending, settle, deletion, router } = await openDeletion();
        await confirmWithPassword();

        reply(await pending(DELETE_USER));
        await settle();

        expect(alertsIn(deletion())).toEqual([message]);
        expect(sessionStatus()).toBe('authenticated');
        expect(router.url).toBe('/compte/securite');
      },
    );

    it('n’émet qu’une suppression sur un double clic et signale le bouton occupé', async () => {
      const { startDeletion, fill, passwordField, confirmButton, httpMock } = await openDeletion();
      await startDeletion();
      await fill(passwordField(), CURRENT_PASSWORD);
      const button = confirmButton();

      await userEvent.dblClick(button);
      TestBed.tick();
      const requests = httpMock.match(DELETE_USER);

      expect(requests).toHaveLength(1);
      expect(button.getAttribute('aria-busy')).toBe('true');
      for (const request of requests) DELETED(request);
      await vi.waitFor(() => {
        TestBed.tick();
        for (const req of httpMock.match(GET_SESSION)) req.flush(null);
        expect(sessionStatus()).toBe('anonymous');
      });
    });

    it('va directement à l’accueil après la suppression, sans passer par la connexion', async () => {
      const { confirmWithPassword, leaveAfterDeletion, router } = await openDeletion();
      await confirmWithPassword();
      const started: string[] = [];
      const subscription = router.events.subscribe((event) => {
        if (event instanceof NavigationStart) started.push(event.url);
      });

      await leaveAfterDeletion();
      subscription.unsubscribe();

      expect(started).toEqual(['/']);
    });

    it('ne lit qu’une fois le décompte sur un double clic et signale le bouton occupé', async () => {
      const { deletion, httpMock, settle } = await openDeletion();
      const button = deletion().getByRole('button', { name: 'Supprimer mon compte' });

      await userEvent.dblClick(button);
      TestBed.tick();
      const requests = httpMock.match(MY_RECIPES);

      expect(requests).toHaveLength(1);
      expect(button.getAttribute('aria-busy')).toBe('true');
      for (const request of requests) published([tarte])(request);
      await settle();
    });

    it('n’envoie rien quand on valide par Entrée sans avoir saisi le mot de passe', async () => {
      const { startDeletion, passwordField, httpMock, settle } = await openDeletion();
      await startDeletion();

      await userEvent.click(passwordField());
      await userEvent.keyboard('{Enter}');
      await settle();

      expect(httpMock.match(DELETE_USER)).toHaveLength(0);
    });

    it('supprime par Entrée une fois le mot de passe saisi', async () => {
      const { startDeletion, fill, passwordField, pending } = await openDeletion();
      await startDeletion();
      await fill(passwordField(), CURRENT_PASSWORD);

      await userEvent.keyboard('{Enter}');

      expect((await pending(DELETE_USER)).request.body).toEqual({ password: CURRENT_PASSWORD });
    });

    it('rend le focus au bouton de suppression quand on renonce, sans requête', async () => {
      const { startDeletion, deletion, httpMock } = await openDeletion();
      await startDeletion();

      await userEvent.click(deletion().getByRole('button', { name: 'Annuler' }));

      expect(deletion().queryByLabelText('Mot de passe actuel')).toBeNull();
      expect(document.activeElement).toBe(
        deletion().getByRole('button', { name: 'Supprimer mon compte' }),
      );
      expect(httpMock.match(DELETE_USER)).toHaveLength(0);
    });

    it('ne propose pas de supprimer quand le nombre de recettes publiées ne peut pas être lu', async () => {
      const { startDeletion, deletion } = await openDeletion();

      await startDeletion(serverDown);

      expect(alertsIn(deletion())).toEqual([
        'Impossible de compter vos recettes publiées. Réessayez plus tard.',
      ]);
      expect(deletion().queryByRole('button', { name: 'Supprimer définitivement' })).toBeNull();
    });

    it('ne présente aucune violation axe à l’étape de confirmation', async () => {
      const { startDeletion, passwordField, root } = await openDeletion();
      await startDeletion();

      const violations = await axeViolations(root);

      expect(passwordField()).toBeTruthy();
      expect(violations).toEqual([]);
    });
  });

  describe('résumé et blocs repliables', () => {
    const INACTIVE = aSessionBody({ email: 'ana@example.com' });
    const ACTIVE = aSessionBody({ email: 'ana@example.com', twoFactorEnabled: true });
    const BOTH = [aPasswordAccount(), aGoogleAccount()];
    const PHONE = aDeviceSession({
      id: 'session-telephone',
      current: false,
      userAgent: ANDROID_CHROME,
    });
    const OLD_DEVICE = aDeviceSession({ id: 'session-ancienne', current: false, userAgent: null });

    const textOf = (element: Element): string => element.textContent.replace(/\s+/g, ' ').trim();
    const summaryIn = (security: Awaited<ReturnType<typeof openSecurity>>['security']): string[] =>
      within(security().getByRole('list', { name: 'État de la sécurité' }))
        .getAllByRole('listitem')
        .map(textOf);
    const panelOf = (toggle: HTMLElement): HTMLElement | null =>
      document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    const hiddenFromAssistiveTech = (panel: HTMLElement | null): boolean =>
      panel === null || isInaccessible(panel);

    const BLOCKS: readonly [string, string, (panel: HTMLElement) => HTMLElement[], number][] = [
      [
        'Changer mon mot de passe',
        'Gérer le mot de passe',
        (panel) => within(panel).queryAllByLabelText('Mot de passe actuel'),
        1,
      ],
      [
        'Méthodes de connexion',
        'Gérer les méthodes de connexion',
        (panel) => within(panel).queryAllByRole('button', { name: 'Délier' }),
        2,
      ],
      [
        'Double authentification',
        'Gérer la double authentification',
        (panel) =>
          within(panel).queryAllByRole('button', { name: 'Activer la double authentification' }),
        1,
      ],
      [
        'Adresse email',
        'Gérer l’adresse email',
        (panel) => within(panel).queryAllByLabelText('Nouvelle adresse email'),
        1,
      ],
      [
        'Appareils connectés',
        'Gérer les appareils connectés',
        (panel) => within(panel).queryAllByRole('listitem'),
        1,
      ],
    ];
    const TOGGLES = BLOCKS.map(([, toggle]) => toggle);

    it.each<[string, readonly LinkedAccountBody[], object, readonly DeviceSessionBody[], string[]]>(
      [
        [
          'un compte à mot de passe sur deux appareils',
          [aPasswordAccount()],
          INACTIVE,
          [aDeviceSession(), PHONE],
          [
            'Mot de passe : défini',
            'Double authentification : désactivée',
            'Google : non lié',
            'Appareils connectés : 2',
          ],
        ],
        [
          'un compte Google seul sur un appareil',
          [aGoogleAccount()],
          INACTIVE,
          [aDeviceSession()],
          [
            'Mot de passe : non défini',
            'Double authentification : désactivée',
            'Google : lié',
            'Appareils connectés : 1',
          ],
        ],
        [
          'un compte protégé et lié à Google sur trois appareils',
          BOTH,
          ACTIVE,
          [aDeviceSession(), PHONE, OLD_DEVICE],
          [
            'Mot de passe : défini',
            'Double authentification : activée',
            'Google : lié',
            'Appareils connectés : 3',
          ],
        ],
      ],
    )(
      'résume en texte l’état de la sécurité pour %s',
      async (_cas, accounts, session, sessions, summary) => {
        const { security } = await openSecurity(accounts, sessions, '/compte/securite', session);

        expect(summaryIn(security)).toEqual(summary);
      },
    );

    it('place le résumé avant le premier bloc de la rubrique', async () => {
      const { security, root } = await openSecurity([aPasswordAccount()]);
      const order = (element: HTMLElement): number =>
        Array.from(root.querySelectorAll('*')).indexOf(element);

      const summary = security().getByRole('list', { name: 'État de la sécurité' });
      const firstToggle = security().getByRole('button', { name: 'Gérer le mot de passe' });

      expect(order(summary)).toBeGreaterThanOrEqual(0);
      expect(order(summary)).toBeLessThan(order(firstToggle));
    });

    it('met à jour le nombre d’appareils du résumé après une déconnexion', async () => {
      const { security, devices, openBlock, pending, respond } = await openSecurity(
        [aPasswordAccount()],
        [aDeviceSession(), PHONE],
      );
      await openBlock('Gérer les appareils connectés');

      await userEvent.click(devices().getByRole('button', { name: 'Déconnecter' }));
      (await pending(revokeSession('session-telephone'))).flush(null, {
        status: 204,
        statusText: 'No Content',
      });
      await respond(deviceSessions([aDeviceSession()]));

      expect(summaryIn(security).at(-1)).toBe('Appareils connectés : 1');
    });

    it.each(BLOCKS)(
      'replie « %s » à l’arrivée derrière un bouton « %s » qui en masque le contenu',
      async (region, toggleName) => {
        const { security } = await openSecurity(BOTH);
        const block = within(security().getByRole('region', { name: region }));

        const toggle = block.getByRole('button', { name: toggleName });

        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(toggle.getAttribute('aria-controls')).toMatch(/\S/);
        expect(hiddenFromAssistiveTech(panelOf(toggle))).toBe(true);
        expect(block.getAllByRole('button')).toEqual([toggle]);
      },
    );

    it.each(BLOCKS)(
      'déplie « %s » avec « %s », contenu exposé et focus gardé sur le bouton',
      async (region, toggleName, content, shown) => {
        const { security, openBlock } = await openSecurity(BOTH);
        const toggle = within(security().getByRole('region', { name: region })).getByRole(
          'button',
          { name: toggleName },
        );

        await openBlock(toggleName);

        const panel = panelOf(toggle);
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(panel === null ? 0 : content(panel).length).toBe(shown);
        expect(hiddenFromAssistiveTech(panel)).toBe(false);
        expect(document.activeElement).toBe(toggle);
      },
    );

    it('replie un bloc ouvert d’un second clic sur son bouton', async () => {
      const { security, openBlock } = await openSecurity(BOTH);
      await openBlock('Gérer l’adresse email');
      const toggle = security().getByRole('button', { name: 'Gérer l’adresse email' });

      await userEvent.click(toggle);
      TestBed.tick();

      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(hiddenFromAssistiveTech(panelOf(toggle))).toBe(true);
    });

    it('n’ouvre que le bloc demandé', async () => {
      const { security, openBlock } = await openSecurity(BOTH);

      await openBlock('Gérer la double authentification');

      expect(
        TOGGLES.map((name) =>
          security().getByRole('button', { name }).getAttribute('aria-expanded'),
        ),
      ).toEqual(['false', 'false', 'true', 'false', 'false']);
    });

    it('replie aussi le bloc de définition d’un mot de passe, derrière le même bouton', async () => {
      const { security } = await openSecurity([]);

      const toggle = within(
        security().getByRole('region', { name: 'Définir un mot de passe' }),
      ).getByRole('button', { name: 'Gérer le mot de passe' });

      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    });

    it('ouvre de lui-même le bloc des appareils quand leur lecture a échoué', async () => {
      const { main } = await openAccountApp('/compte/securite', INACTIVE, [
        linkedAccounts([aPasswordAccount()]),
        { request: DEVICE_SESSIONS, reply: serverDown },
      ]);

      const toggle = main().getByRole('button', { name: 'Gérer les appareils connectés' });

      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(hiddenFromAssistiveTech(panelOf(toggle))).toBe(false);
    });

    it('garde la suppression du compte en dernière région, visible sans bouton de dépliage', async () => {
      const { security } = await openSecurity(BOTH);
      const deletion = security().getByRole('region', { name: 'Supprimer mon compte' });

      const buttons = within(deletion).getAllByRole('button');

      expect(security().getAllByRole('region').at(-1)).toBe(deletion);
      expect(buttons.map(textOf)).toEqual(['Supprimer mon compte']);
      expect(buttons.map((button) => button.hasAttribute('aria-expanded'))).toEqual([false]);
    });

    it('ne présente aucune violation axe avec tous les blocs repliés', async () => {
      const { security, root } = await openSecurity(BOTH);

      const violations = await axeViolations(root);

      expect(
        TOGGLES.map((name) =>
          security().getByRole('button', { name }).getAttribute('aria-expanded'),
        ),
      ).toEqual(['false', 'false', 'false', 'false', 'false']);
      expect(violations).toEqual([]);
    });

    it('ne présente aucune violation axe avec tous les blocs dépliés', async () => {
      const { security, openBlock, root } = await openSecurity(BOTH);
      for (const name of TOGGLES) await openBlock(name);

      const violations = await axeViolations(root);

      expect(
        TOGGLES.map((name) =>
          security().getByRole('button', { name }).getAttribute('aria-expanded'),
        ),
      ).toEqual(['true', 'true', 'true', 'true', 'true']);
      expect(violations).toEqual([]);
    });
  });
});
