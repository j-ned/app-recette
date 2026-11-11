import { TestBed } from '@angular/core/testing';
import userEvent from '@testing-library/user-event';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { shownNotices } from '../../../core/notifications/testing/shown-notices';
import axe from 'axe-core';
import { aSecondFactorResponse, aSessionBody, aSessionUser } from '../testing/session-body.builder';
import {
  GET_SESSION,
  type Reply,
  describedBy,
  networkFailure,
  pathOf,
  refuse,
  startAuthPage,
  tooManyAttempts,
} from '../testing/auth-page.harness';

const VERIFY_TOTP = { method: 'POST', url: '/api/auth/two-factor/verify-totp' };
const VERIFY_BACKUP_CODE = { method: 'POST', url: '/api/auth/two-factor/verify-backup-code' };

const SECOND_FACTOR = '/connexion/second-facteur?returnUrl=%2Frecettes%2Fnouvelle';
const RESTART = '/connexion?returnUrl=%2Frecettes%2Fnouvelle';
const notices = () => shownNotices(TestBed.inject(NotificationStore));

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const openSecondFactor = async (url: string = SECOND_FACTOR) => {
  const page = await startAuthPage(url);
  expect(page.navigation).toBe('arrivé');
  expect(pathOf(page.router.url)).toBe('/connexion/second-facteur');
  await page.settle();
  const { view } = page;
  const submitCode = async (code: string): Promise<void> => {
    await userEvent.type(view.getByLabelText('Code de vérification'), code);
    await userEvent.click(view.getByRole('button', { name: 'Vérifier' }));
  };
  const useBackupCode = async (): Promise<void> => {
    await userEvent.click(view.getByRole('button', { name: 'Utiliser un code de secours' }));
  };
  const submitBackupCode = async (code: string): Promise<void> => {
    await userEvent.type(view.getByLabelText('Code de secours'), code);
    await userEvent.click(view.getByRole('button', { name: 'Vérifier' }));
  };
  return { ...page, submitCode, useBackupCode, submitBackupCode };
};

/** Un refus du serveur n'est affiché qu'au rendu qui suit la réponse : on attend l'état rendu. */
const refusedField = (
  view: { readonly getByLabelText: (label: string) => HTMLElement },
  label: string,
) =>
  vi.waitFor(() => {
    const field = view.getByLabelText(label);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    return field;
  });

describe('SecondFactorPage — /connexion/second-facteur', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('demande le code de l’application d’authentification, titre focalisé', async () => {
    const { view, router } = await openSecondFactor();

    expect(router.url).toBe(SECOND_FACTOR);
    const title = view.getByRole('heading', { level: 1, name: 'Vérification en deux étapes' });
    expect(document.activeElement).toBe(title);
    const field = view.getByLabelText('Code de vérification');
    expect(field.getAttribute('autocomplete')).toBe('one-time-code');
    expect(field.getAttribute('inputmode')).toBe('numeric');
    expect(view.getByRole('button', { name: 'Vérifier' })).toBeTruthy();
    expect(view.queryByRole('alert')).toBeNull();
  });

  describe('quand le code est accepté', () => {
    it('envoie le seul code, ouvre la session puis revient à l’intention initiale', async () => {
      const { submitCode, httpMock, session, router, settle } = await openSecondFactor();

      await submitCode('123456');
      const verify = httpMock.expectOne(VERIFY_TOTP);
      expect(verify.request.body).toEqual({ code: '123456' });
      verify.flush(aSecondFactorResponse());
      await settle();
      httpMock.expectOne(GET_SESSION).flush(aSessionBody({ twoFactorEnabled: true }));

      await vi.waitFor(() => {
        expect(router.url).toBe('/recettes/nouvelle');
      });
      expect(session.state()).toEqual({
        status: 'authenticated',
        user: aSessionUser({ twoFactorEnabled: true }),
      });
    });

    it('souhaite la bienvenue par un seul toast de succès en revenant à l’intention initiale', async () => {
      const { submitCode, httpMock, router, settle } = await openSecondFactor();

      await submitCode('123456');
      httpMock.expectOne(VERIFY_TOTP).flush(aSecondFactorResponse());
      await settle();
      expect(notices()).toEqual([]);
      httpMock.expectOne(GET_SESSION).flush(aSessionBody({ twoFactorEnabled: true }));

      await vi.waitFor(() => {
        expect(router.url).toBe('/recettes/nouvelle');
      });
      expect(notices()).toEqual([
        { kind: 'success', text: 'Connexion réussie. Bienvenue, Ana Lefèvre !' },
      ]);
    });

    it('ne garde pas la marque d’un retour de connexion dans l’adresse atteinte, d’où un second toast au rechargement', async () => {
      const { submitCode, httpMock, router, settle } = await openSecondFactor(
        '/connexion/second-facteur?returnUrl=%2Fcompte%2Ffavoris%3Fconnexion%3Dreussie%26tri%3Drecent',
      );

      await submitCode('123456');
      httpMock.expectOne(VERIFY_TOTP).flush(aSecondFactorResponse());
      await settle();
      httpMock.expectOne(GET_SESSION).flush(aSessionBody({ twoFactorEnabled: true }));

      await vi.waitFor(() => {
        expect(router.url).toBe('/compte/favoris?tri=recent');
      });
      expect(notices()).toEqual([
        { kind: 'success', text: 'Connexion réussie. Bienvenue, Ana Lefèvre !' },
      ]);
    });

    it('envoie le code sans les espaces copiés autour', async () => {
      const { submitCode, httpMock } = await openSecondFactor();

      await submitCode(' 123456 ');

      expect(httpMock.expectOne(VERIFY_TOTP).request.body).toEqual({ code: '123456' });
    });

    it.each([
      ['sans returnUrl', '/connexion/second-facteur'],
      [
        'avec un returnUrl absolu externe',
        '/connexion/second-facteur?returnUrl=https%3A%2F%2Fevil.example',
      ],
      [
        'avec un returnUrl protocol-relative',
        '/connexion/second-facteur?returnUrl=%2F%2Fevil.example',
      ],
      ['avec un returnUrl à antislash', '/connexion/second-facteur?returnUrl=%2F%5Cevil.example'],
    ])('revient au catalogue %s', async (_case: string, url: string) => {
      const { submitCode, httpMock, router, settle } = await openSecondFactor(url);

      await submitCode('123456');
      httpMock.expectOne(VERIFY_TOTP).flush(aSecondFactorResponse());
      await settle();
      httpMock.expectOne(GET_SESSION).flush(aSessionBody({ twoFactorEnabled: true }));

      await vi.waitFor(() => {
        expect(router.url).toBe('/');
      });
    });
  });

  describe('quand la session relue reste vide après un code accepté', () => {
    it('annonce un échec générique sans quitter la page ni ouvrir de session', async () => {
      const { submitCode, view, httpMock, session, router, settle } = await openSecondFactor();

      await submitCode('123456');
      httpMock.expectOne(VERIFY_TOTP).flush(aSecondFactorResponse());
      await settle();
      httpMock.expectOne(GET_SESSION).flush(null);
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('La vérification a échoué. Réessayez plus tard.');
      expect(router.url).toBe(SECOND_FACTOR);
      expect(session.state()).toEqual({ status: 'anonymous' });
    });

    it('ne souhaite pas la bienvenue', async () => {
      const { submitCode, view, httpMock, settle } = await openSecondFactor();

      await submitCode('123456');
      httpMock.expectOne(VERIFY_TOTP).flush(aSecondFactorResponse());
      await settle();
      httpMock.expectOne(GET_SESSION).flush(null);
      await settle();

      await view.findByRole('alert');
      expect(notices()).toEqual([]);
    });
  });

  describe('quand la saisie est invalide', () => {
    it('n’appelle pas le serveur sans code et le dit sur le champ, focalisé', async () => {
      const { view, httpMock, settle } = await openSecondFactor();

      await userEvent.click(view.getByRole('button', { name: 'Vérifier' }));
      await settle();

      expect(httpMock.match(VERIFY_TOTP)).toHaveLength(0);
      const field = view.getByLabelText('Code de vérification');
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(field)).toBe(
        'Saisissez le code à 6 chiffres affiché par votre application.',
      );
      expect(document.activeElement).toBe(field);
    });
  });

  describe('quand le code est refusé', () => {
    it('le dit sur le champ, sans ouvrir de session ni quitter la page', async () => {
      const { submitCode, view, httpMock, session, router, settle } = await openSecondFactor();

      await submitCode('000000');
      refuse(401, { code: 'INVALID_CODE', message: 'Invalid code' })(
        httpMock.expectOne(VERIFY_TOTP),
      );
      await settle();

      const field = await refusedField(view, 'Code de vérification');
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(field)).toBe('Code incorrect. Vérifiez votre application et réessayez.');
      httpMock.expectNone(GET_SESSION);
      expect(session.state()).toEqual({ status: 'anonymous' });
      expect(router.url).toBe(SECOND_FACTOR);
    });

    it('ne montre aucun toast, le refus restant sur le champ', async () => {
      const { submitCode, view, httpMock, settle } = await openSecondFactor();

      await submitCode('000000');
      refuse(401, { code: 'INVALID_CODE', message: 'Invalid code' })(
        httpMock.expectOne(VERIFY_TOTP),
      );
      await settle();

      await refusedField(view, 'Code de vérification');
      expect(notices()).toEqual([]);
    });

    it.each<[string, Reply, string]>([
      [
        'expirée',
        refuse(401, { code: 'INVALID_TWO_FACTOR_COOKIE', message: 'Invalid two factor cookie' }),
        'Cette vérification a expiré. Recommencez la connexion.',
      ],
      [
        'épuisée par trop d’essais',
        refuse(400, {
          code: 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE',
          message: 'Too many attempts. Please request a new code.',
        }),
        'Trop d’essais pour cette connexion. Recommencez la connexion.',
      ],
    ])(
      'propose de recommencer la connexion quand la vérification est %s',
      async (_case, reply, message) => {
        const { submitCode, view, httpMock, router, settle } = await openSecondFactor();

        await submitCode('123456');
        reply(httpMock.expectOne(VERIFY_TOTP));
        await settle();

        const alert = await view.findByRole('alert');
        expect(alert.textContent.trim()).toBe(message);
        const restart = view.getByRole('link', { name: 'Recommencer la connexion' });
        expect(restart.getAttribute('href')).toBe(RESTART);
        await userEvent.click(restart);
        await vi.waitFor(() => {
          expect(router.url).toBe(RESTART);
        });
      },
    );

    it('ne transmet jamais un returnUrl externe à la connexion à recommencer', async () => {
      const { submitCode, view, httpMock, settle } = await openSecondFactor(
        '/connexion/second-facteur?returnUrl=https%3A%2F%2Fevil.example',
      );

      await submitCode('123456');
      refuse(401, { code: 'INVALID_TWO_FACTOR_COOKIE', message: 'Invalid two factor cookie' })(
        httpMock.expectOne(VERIFY_TOTP),
      );
      await settle();

      const restart = await view.findByRole('link', { name: 'Recommencer la connexion' });
      expect(restart.getAttribute('href')).toBe('/connexion');
    });

    it('annonce le délai d’attente quand les vérifications sont limitées', async () => {
      const { submitCode, view, httpMock, settle } = await openSecondFactor();

      await submitCode('123456');
      tooManyAttempts(httpMock.expectOne(VERIFY_TOTP));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('Trop de tentatives. Réessayez dans 30 secondes.');
    });

    it('annonce le verrouillage du compte pour 15 minutes après trop d’échecs', async () => {
      const { submitCode, view, httpMock, session, settle } = await openSecondFactor();

      await submitCode('123456');
      refuse(429, {
        code: 'ACCOUNT_TEMPORARILY_LOCKED',
        message:
          'Too many failed verification attempts. Your account is temporarily locked. Please try again later.',
      })(httpMock.expectOne(VERIFY_TOTP));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe(
        'Trop d’essais : ce compte est verrouillé pendant 15 minutes.',
      );
      expect(session.state()).toEqual({ status: 'anonymous' });
    });

    it('annonce un compte suspendu entre le mot de passe et le code, sans ouvrir de session', async () => {
      const { submitCode, view, httpMock, session, settle } = await openSecondFactor();

      await submitCode('123456');
      refuse(403, { code: 'BANNED_USER', message: 'Ce compte est suspendu.' })(
        httpMock.expectOne(VERIFY_TOTP),
      );
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe(
        'Ce compte est suspendu. Vous ne pouvez plus vous connecter pour le moment.',
      );
      expect(session.state()).toEqual({ status: 'anonymous' });
    });

    it.each<[string, Reply]>([
      ['une erreur serveur', refuse(500, null)],
      ['une panne réseau', networkFailure],
    ])('annonce un échec générique après %s', async (_case, reply) => {
      const { submitCode, view, httpMock, settle } = await openSecondFactor();

      await submitCode('123456');
      reply(httpMock.expectOne(VERIFY_TOTP));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('La vérification a échoué. Réessayez plus tard.');
    });
  });

  describe('avec un code de secours', () => {
    it('remplace le code de l’application par un champ texte libre', async () => {
      const { useBackupCode, view, settle } = await openSecondFactor();

      await useBackupCode();
      await settle();

      const field = view.getByLabelText('Code de secours');
      expect(field.getAttribute('type')).toBe('text');
      expect(field.getAttribute('autocomplete')).toBe('off');
      expect(field.hasAttribute('inputmode')).toBe(false);
      expect(view.queryByLabelText('Code de vérification')).toBeNull();
    });

    it('envoie le code de secours, ouvre la session puis revient à l’intention initiale', async () => {
      const { useBackupCode, submitBackupCode, httpMock, session, router, settle } =
        await openSecondFactor();

      await useBackupCode();
      await submitBackupCode('AbCdE-12345');
      const verify = httpMock.expectOne(VERIFY_BACKUP_CODE);
      expect(verify.request.body).toEqual({ code: 'AbCdE-12345' });
      verify.flush(aSecondFactorResponse());
      await settle();
      httpMock.expectOne(GET_SESSION).flush(aSessionBody({ twoFactorEnabled: true }));

      await vi.waitFor(() => {
        expect(router.url).toBe('/recettes/nouvelle');
      });
      expect(session.isAuthenticated()).toBe(true);
      expect(httpMock.match(VERIFY_TOTP)).toHaveLength(0);
    });

    it('dit sur le champ qu’un code de secours est faux ou déjà utilisé', async () => {
      const { useBackupCode, submitBackupCode, view, httpMock, session, settle } =
        await openSecondFactor();

      await useBackupCode();
      await submitBackupCode('AbCdE-12345');
      refuse(401, { code: 'INVALID_BACKUP_CODE', message: 'Invalid backup code' })(
        httpMock.expectOne(VERIFY_BACKUP_CODE),
      );
      await settle();

      const field = await refusedField(view, 'Code de secours');
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(field)).toBe('Ce code de secours est incorrect ou a déjà été utilisé.');
      expect(session.state()).toEqual({ status: 'anonymous' });
    });

    it('vide le champ en changeant de méthode', async () => {
      const { useBackupCode, view, settle } = await openSecondFactor();
      await userEvent.type(view.getByLabelText('Code de vérification'), '123');

      await useBackupCode();
      await settle();

      expect(view.getByLabelText<HTMLInputElement>('Code de secours').value).toBe('');
    });

    it('n’appelle pas le serveur sans code de secours et le dit sur le champ', async () => {
      const { useBackupCode, view, httpMock, settle } = await openSecondFactor();
      await useBackupCode();
      await settle();

      await userEvent.click(view.getByRole('button', { name: 'Vérifier' }));
      await settle();

      expect(httpMock.match(VERIFY_BACKUP_CODE)).toHaveLength(0);
      const field = view.getByLabelText('Code de secours');
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(field)).toBe('Saisissez l’un de vos codes de secours.');
    });

    it('revient au code de l’application à la demande', async () => {
      const { useBackupCode, view, settle } = await openSecondFactor();
      await useBackupCode();
      await settle();

      await userEvent.click(
        view.getByRole('button', { name: 'Utiliser le code de l’application' }),
      );
      await settle();

      expect(view.getByLabelText('Code de vérification').getAttribute('autocomplete')).toBe(
        'one-time-code',
      );
      expect(view.queryByLabelText('Code de secours')).toBeNull();
    });
  });

  describe('pendant l’envoi', () => {
    it('n’envoie qu’une vérification malgré une seconde soumission et signale le bouton occupé', async () => {
      const { submitCode, view, httpMock, settle } = await openSecondFactor();

      await submitCode('123456');
      await settle();
      const button = view.getByRole('button', { name: 'Vérifier' });
      await userEvent.click(button);
      await settle();

      expect(httpMock.match(VERIFY_TOTP)).toHaveLength(1);
      expect(button.getAttribute('aria-busy')).toBe('true');
    });
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe avec une erreur sur le champ', async () => {
    const { view, settle } = await openSecondFactor();
    await userEvent.click(view.getByRole('button', { name: 'Vérifier' }));
    await settle();

    const results = await axe.run(
      view.getByRole('heading', { level: 1 }).closest('section') ?? document.body,
      AXE_OPTIONS,
    );

    expect(view.getByLabelText('Code de vérification').getAttribute('aria-invalid')).toBe('true');
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
