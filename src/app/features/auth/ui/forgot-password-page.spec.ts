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

const REQUEST_RESET = { method: 'POST', url: '/api/auth/request-password-reset' };

const EMAIL = 'ana@example.com';

const LINK_SENT =
  'Si un compte existe pour cette adresse, un lien pour choisir un nouveau mot de passe vient d’y être envoyé.';

const openForgotPassword = async () => {
  const page = await openAuthPage('/mot-de-passe-oublie');
  expect(page.navigation).toBe('arrivé');
  const { view } = page;
  const send = () => userEvent.click(view.getByRole('button', { name: 'Envoyer le lien' }));
  const submit = async (email = EMAIL): Promise<void> => {
    await userEvent.type(view.getByLabelText('Email'), email);
    await send();
  };
  return { ...page, send, submit };
};

describe('ForgotPasswordPage — /mot-de-passe-oublie', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('déplace le focus sur le titre de la page à l’arrivée', async () => {
    const { view } = await openForgotPassword();

    const title = view.getByRole('heading', { level: 1, name: 'Mot de passe oublié' });
    expect(document.activeElement).toBe(title);
    expect(view.getByLabelText('Email').getAttribute('type')).toBe('email');
  });

  it('déclare la finalité du champ email pour le remplissage automatique', async () => {
    const { view } = await openForgotPassword();

    expect(view.getByLabelText('Email').getAttribute('autocomplete')).toBe('email');
  });

  it.each([
    ['vide', ''],
    ['mal formé', 'ana@'],
  ])(
    'refuse un email %s sans appeler le serveur et le dit sur le champ',
    async (_case: string, email: string) => {
      const { view, httpMock, send, settle } = await openForgotPassword();
      if (email !== '') await userEvent.type(view.getByLabelText('Email'), email);

      await send();
      await settle();

      const field = view.getByLabelText('Email');
      expect(httpMock.match(REQUEST_RESET)).toHaveLength(0);
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(field)).toBe('Saisissez une adresse email valide.');
      expect(document.activeElement).toBe(field);
    },
  );

  it('demande un lien qui ramène sur l’écran de réinitialisation', async () => {
    const { submit, httpMock } = await openForgotPassword();

    await submit();

    expect(httpMock.expectOne(REQUEST_RESET).request.body).toEqual({
      email: EMAIL,
      redirectTo: '/reinitialiser-mot-de-passe',
    });
  });

  it.each<[string, Reply]>([
    [
      'un compte existant',
      (req) => {
        req.flush({
          status: true,
          message: 'If this email exists in our system, check your email',
        });
      },
    ],
    [
      'une adresse inconnue',
      (req) => {
        req.flush({ status: true });
      },
    ],
    ['une adresse refusée par le serveur', refuse(404, { code: 'USER_NOT_FOUND' })],
  ])('affiche la même confirmation pour %s', async (_case, reply) => {
    const { submit, httpMock, view, settle } = await openForgotPassword();

    await submit();
    reply(httpMock.expectOne(REQUEST_RESET));
    await settle();

    const title = await view.findByRole('heading', {
      level: 1,
      name: 'Vérifiez votre boîte mail',
    });
    expect(document.activeElement).toBe(title);
    expect(view.getByText(LINK_SENT)).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Envoyer le lien' })).toBeNull();
    expect(view.queryByRole('alert')).toBeNull();
  });

  it('annonce le délai d’attente quand les demandes sont limitées', async () => {
    const { submit, httpMock, view, settle } = await openForgotPassword();

    await submit();
    tooManyAttempts(httpMock.expectOne(REQUEST_RESET));
    await settle();

    const alert = await view.findByRole('alert');
    expect(alert.textContent.trim()).toBe('Trop de tentatives. Réessayez dans 30 secondes.');
    expect(view.getByRole('button', { name: 'Envoyer le lien' })).toBeTruthy();
  });

  it.each<[string, Reply]>([
    ['une erreur serveur', refuse(500, null)],
    ['une panne réseau', networkFailure],
  ])('annonce un échec générique après %s', async (_case, reply) => {
    const { submit, httpMock, view, settle } = await openForgotPassword();

    await submit();
    reply(httpMock.expectOne(REQUEST_RESET));
    await settle();

    const alert = await view.findByRole('alert');
    expect(alert.textContent.trim()).toBe('L’envoi a échoué. Réessayez plus tard.');
  });

  it('n’envoie qu’une demande malgré une seconde soumission', async () => {
    const { submit, send, httpMock, settle } = await openForgotPassword();

    await submit();
    await settle();
    await send();
    await settle();

    expect(httpMock.match(REQUEST_RESET)).toHaveLength(1);
  });

  it('garde le lien de retour à la connexion sur la confirmation d’envoi', async () => {
    const { submit, httpMock, view, settle } = await openForgotPassword();

    await submit();
    httpMock.expectOne(REQUEST_RESET).flush({ status: true });
    await settle();

    await view.findByRole('heading', { level: 1, name: 'Vérifiez votre boîte mail' });
    expect(view.getByRole('link', { name: 'Retour à la connexion' }).getAttribute('href')).toBe(
      '/connexion',
    );
  });

  it('ramène à la connexion', async () => {
    const { view, router } = await openForgotPassword();

    await userEvent.click(view.getByRole('link', { name: 'Retour à la connexion' }));

    await vi.waitFor(() => {
      expect(pathOf(router.url)).toBe('/connexion');
    });
  });
});
