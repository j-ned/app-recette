import userEvent from '@testing-library/user-event';
import {
  type Reply,
  describedBy,
  networkFailure,
  openAuthPage,
  pathOf,
  refuse,
  tooManyAttempts,
} from '../testing/auth-page.harness';

const RESET = { method: 'POST', url: '/api/auth/reset-password' };

const TOKEN = 'jeton-de-reinitialisation-7f3a9c';
const NEW_PASSWORD = 'nouveau-mot-de-passe-solide';
const WITH_TOKEN = `/reinitialiser-mot-de-passe?token=${TOKEN}`;

const LINK_EXPIRED = 'Ce lien de réinitialisation n’est plus valide. Demandez-en un nouveau.';
const PASSWORD_CHANGED = 'Votre mot de passe a été modifié. Vous pouvez vous connecter.';

const openResetPassword = async (url = WITH_TOKEN) => {
  const page = await openAuthPage(url);
  expect(page.navigation).toBe('arrivé');
  const { view } = page;
  const send = () =>
    userEvent.click(view.getByRole('button', { name: 'Enregistrer le mot de passe' }));
  const submit = async (password = NEW_PASSWORD, confirmation = password): Promise<void> => {
    await userEvent.type(view.getByLabelText('Nouveau mot de passe'), password);
    await userEvent.type(view.getByLabelText('Confirmer le mot de passe'), confirmation);
    await send();
  };
  return { ...page, send, submit };
};

const storedValues = (): string =>
  JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]);

describe('ResetPasswordPage — /reinitialiser-mot-de-passe', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('déplace le focus sur le titre de la page à l’arrivée', async () => {
    const { view } = await openResetPassword();

    const title = view.getByRole('heading', { level: 1, name: 'Nouveau mot de passe' });
    expect(document.activeElement).toBe(title);
    expect(view.getByLabelText('Nouveau mot de passe').getAttribute('type')).toBe('password');
    expect(view.getByLabelText('Confirmer le mot de passe').getAttribute('type')).toBe('password');
  });

  it('déclare la finalité de chaque champ pour le remplissage automatique', async () => {
    const { view } = await openResetPassword();

    expect(view.getByLabelText('Nouveau mot de passe').getAttribute('autocomplete')).toBe(
      'new-password',
    );
    expect(view.getByLabelText('Confirmer le mot de passe').getAttribute('autocomplete')).toBe(
      'new-password',
    );
  });

  describe('quand la saisie est invalide', () => {
    it.each<[string, string, string, string, string]>([
      [
        'un mot de passe de 11 caractères',
        'pistou-1234',
        'pistou-1234',
        'Nouveau mot de passe',
        'Le mot de passe doit contenir au moins 12 caractères.',
      ],
      [
        'une confirmation différente',
        NEW_PASSWORD,
        'nouveau-mot-de-passe-solidE',
        'Confirmer le mot de passe',
        'Les deux mots de passe ne correspondent pas.',
      ],
    ])(
      'refuse %s sans appeler le serveur et le dit sur le champ',
      async (_case, password, confirmation, label, message) => {
        const { submit, view, httpMock, settle } = await openResetPassword();

        await submit(password, confirmation);
        await settle();

        const field = view.getByLabelText(label);
        expect(httpMock.match(RESET)).toHaveLength(0);
        expect(field.getAttribute('aria-invalid')).toBe('true');
        expect(describedBy(field)).toBe(message);
        expect(document.activeElement).toBe(field);
      },
    );

    it('place le focus sur le premier champ en erreur quand tout est vide', async () => {
      const { send, view, httpMock, settle } = await openResetPassword();

      await send();
      await settle();

      expect(document.activeElement).toBe(view.getByLabelText('Nouveau mot de passe'));
      expect(httpMock.match(RESET)).toHaveLength(0);
    });
  });

  describe('quand le nouveau mot de passe est accepté', () => {
    it('envoie le jeton lu dans l’adresse avec le nouveau mot de passe', async () => {
      const { submit, httpMock } = await openResetPassword();

      await submit();

      expect(httpMock.expectOne(RESET).request.body).toEqual({
        newPassword: NEW_PASSWORD,
        token: TOKEN,
      });
    });

    it('mène à la connexion et y annonce le changement', async () => {
      const { submit, httpMock, view, router, settle } = await openResetPassword();

      await submit();
      httpMock.expectOne(RESET).flush({ status: true });
      await settle();

      await vi.waitFor(() => {
        expect(pathOf(router.url)).toBe('/connexion');
      });
      await settle();
      expect(view.getByRole('heading', { level: 1, name: 'Connexion' })).toBeTruthy();
      const status = await view.findByRole('status');
      expect(status.textContent.trim()).toBe(PASSWORD_CHANGED);
      expect(router.url).not.toContain(TOKEN);
    });

    it('n’écrit jamais le jeton dans le stockage du navigateur', async () => {
      const { submit, httpMock, router, settle } = await openResetPassword();

      await submit();
      httpMock.expectOne(RESET).flush({ status: true });
      await settle();
      await vi.waitFor(() => {
        expect(pathOf(router.url)).toBe('/connexion');
      });

      expect(storedValues()).not.toContain(TOKEN);
    });
  });

  describe('quand le lien n’est plus utilisable', () => {
    it.each([
      ['le serveur signale un jeton invalide', '/reinitialiser-mot-de-passe?error=INVALID_TOKEN'],
      ['l’adresse ne porte aucun jeton', '/reinitialiser-mot-de-passe'],
      ['le jeton est vide', '/reinitialiser-mot-de-passe?token='],
    ])('le dit et propose une nouvelle demande quand %s', async (_case: string, url: string) => {
      const { view, httpMock } = await openResetPassword(url);

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe(LINK_EXPIRED);
      expect(view.queryByLabelText('Nouveau mot de passe')).toBeNull();
      expect(
        view.getByRole('link', { name: 'Demander un nouveau lien' }).getAttribute('href'),
      ).toBe('/mot-de-passe-oublie');
      expect(httpMock.match(RESET)).toHaveLength(0);
    });

    it('le dit quand le serveur refuse le jeton à l’envoi', async () => {
      const { submit, httpMock, view, router, settle } = await openResetPassword();

      await submit();
      refuse(400, { code: 'INVALID_TOKEN', message: 'Invalid token' })(httpMock.expectOne(RESET));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe(LINK_EXPIRED);
      expect(view.getByRole('link', { name: 'Demander un nouveau lien' })).toBeTruthy();
      expect(router.url).toBe(WITH_TOKEN);
    });

    it('mène à la demande d’un nouveau lien', async () => {
      const { view, router } = await openResetPassword(
        '/reinitialiser-mot-de-passe?error=INVALID_TOKEN',
      );

      await userEvent.click(view.getByRole('link', { name: 'Demander un nouveau lien' }));

      await vi.waitFor(() => {
        expect(pathOf(router.url)).toBe('/mot-de-passe-oublie');
      });
    });
  });

  describe('quand l’envoi échoue', () => {
    it('annonce le délai d’attente quand les tentatives sont limitées', async () => {
      const { submit, httpMock, view, settle } = await openResetPassword();

      await submit();
      tooManyAttempts(httpMock.expectOne(RESET));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('Trop de tentatives. Réessayez dans 30 secondes.');
      expect(view.getByLabelText('Nouveau mot de passe')).toBeTruthy();
    });

    it.each<[string, Reply]>([
      ['une erreur serveur', refuse(500, null)],
      ['une panne réseau', networkFailure],
    ])('annonce un échec générique après %s', async (_case, reply) => {
      const { submit, httpMock, view, settle } = await openResetPassword();

      await submit();
      reply(httpMock.expectOne(RESET));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('La modification a échoué. Réessayez plus tard.');
    });
  });

  it('n’envoie qu’une requête malgré une seconde soumission', async () => {
    const { submit, send, httpMock, settle } = await openResetPassword();

    await submit();
    await settle();
    await send();
    await settle();

    expect(httpMock.match(RESET)).toHaveLength(1);
  });
});
