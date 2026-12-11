import userEvent from '@testing-library/user-event';
import { aSignUpResponse } from '../testing/session-body.builder';
import {
  type Reply,
  describedBy,
  networkFailure,
  openAuthPage,
  pathOf,
  refuse,
  tooManyAttempts,
} from '../testing/auth-page.harness';

const SIGN_UP = { method: 'POST', url: '/api/auth/sign-up/email' };

const NAME = 'Ana Lefèvre';
const EMAIL = 'ana@example.com';
const PASSWORD = 'pates-au-pistou-du-dimanche';

const CONSENT =
  'J’accepte les conditions générales d’utilisation et la politique de confidentialité';
const CONSENT_REQUIRED =
  'Acceptez les conditions et la politique de confidentialité pour créer votre compte.';

const CHECK_INBOX =
  'Si cette adresse peut être utilisée, un lien pour activer votre compte vient d’y être envoyé.';

interface SignUpInput {
  readonly name: string;
  readonly email: string;
  readonly password: string;
  readonly confirmation: string;
  readonly accepted: boolean;
}

const aSignUpInput = (overrides: Partial<SignUpInput> = {}): SignUpInput => ({
  name: NAME,
  email: EMAIL,
  password: PASSWORD,
  confirmation: PASSWORD,
  accepted: true,
  ...overrides,
});

const openSignUp = async (url = '/inscription') => {
  const page = await openAuthPage(url);
  expect(page.navigation).toBe('arrivé');
  const { view } = page;
  const fill = async (input: SignUpInput): Promise<void> => {
    const fields: readonly [string, string][] = [
      ['Nom', input.name],
      ['Email', input.email],
      ['Mot de passe', input.password],
      ['Confirmer le mot de passe', input.confirmation],
    ];
    for (const [label, value] of fields) {
      if (value !== '') await userEvent.type(view.getByLabelText(label), value);
    }
    if (input.accepted) await userEvent.click(view.getByRole('checkbox', { name: CONSENT }));
  };
  const send = () => userEvent.click(view.getByRole('button', { name: 'Créer mon compte' }));
  const submit = async (input: SignUpInput = aSignUpInput()): Promise<void> => {
    await fill(input);
    await send();
  };
  return { ...page, fill, send, submit };
};

describe('SignUpPage — /inscription', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('déplace le focus sur le titre de la page à l’arrivée', async () => {
    const { view } = await openSignUp();

    const title = view.getByRole('heading', { level: 1, name: 'Créer un compte' });
    expect(document.activeElement).toBe(title);
  });

  it('associe un libellé à chaque champ du formulaire', async () => {
    const { view } = await openSignUp();

    expect(view.getByLabelText('Nom').getAttribute('type')).toBe('text');
    expect(view.getByLabelText('Email').getAttribute('type')).toBe('email');
    expect(view.getByLabelText('Mot de passe').getAttribute('type')).toBe('password');
    expect(view.getByLabelText('Confirmer le mot de passe').getAttribute('type')).toBe('password');
  });

  it('déclare la finalité de chaque champ pour le remplissage automatique', async () => {
    const { view } = await openSignUp();

    expect(view.getByLabelText('Nom').getAttribute('autocomplete')).toBe('name');
    expect(view.getByLabelText('Email').getAttribute('autocomplete')).toBe('email');
    expect(view.getByLabelText('Mot de passe').getAttribute('autocomplete')).toBe('new-password');
    expect(view.getByLabelText('Confirmer le mot de passe').getAttribute('autocomplete')).toBe(
      'new-password',
    );
  });

  describe('quand la saisie est invalide', () => {
    it.each<[string, Partial<SignUpInput>, string, string]>([
      ['un nom vide', { name: '' }, 'Nom', 'Saisissez votre nom.'],
      ['un email mal formé', { email: 'ana@' }, 'Email', 'Saisissez une adresse email valide.'],
      [
        'un mot de passe de 11 caractères',
        { password: 'pistou-1234', confirmation: 'pistou-1234' },
        'Mot de passe',
        'Le mot de passe doit contenir au moins 12 caractères.',
      ],
      [
        'une confirmation différente',
        { confirmation: 'pates-au-pistou-du-lundi' },
        'Confirmer le mot de passe',
        'Les deux mots de passe ne correspondent pas.',
      ],
    ])(
      'refuse %s sans appeler le serveur et le dit sur le champ',
      async (_case, overrides, label, message) => {
        const { submit, view, httpMock, settle } = await openSignUp();

        await submit(aSignUpInput(overrides));
        await settle();

        const field = view.getByLabelText(label);
        expect(httpMock.match(SIGN_UP)).toHaveLength(0);
        expect(field.getAttribute('aria-invalid')).toBe('true');
        expect(describedBy(field)).toBe(message);
        expect(document.activeElement).toBe(field);
      },
    );

    it('accepte un mot de passe de 12 caractères exactement', async () => {
      const { submit, httpMock, settle } = await openSignUp();

      await submit(aSignUpInput({ password: 'pistou-12345', confirmation: 'pistou-12345' }));
      await settle();

      expect(httpMock.expectOne(SIGN_UP).request.body).toMatchObject({
        password: 'pistou-12345',
      });
    });

    it('place le focus sur le premier champ en erreur quand tout est vide', async () => {
      const { send, view, httpMock, settle } = await openSignUp();

      await send();
      await settle();

      expect(document.activeElement).toBe(view.getByLabelText('Nom'));
      expect(httpMock.match(SIGN_UP)).toHaveLength(0);
    });
  });

  describe('quand l’inscription est envoyée', () => {
    it('transmet nom, email, mot de passe et l’intention initiale validée comme retour', async () => {
      const { submit, httpMock } = await openSignUp(
        '/inscription?returnUrl=%2Frecettes%2Fnouvelle',
      );

      await submit();

      expect(httpMock.expectOne(SIGN_UP).request.body).toEqual({
        name: NAME,
        email: EMAIL,
        password: PASSWORD,
        callbackURL: '/recettes/nouvelle?connexion=reussie',
      });
    });

    it.each([
      ['sans returnUrl', '/inscription'],
      ['avec un returnUrl protocol-relative', '/inscription?returnUrl=%2F%2Fevil.example'],
      ['avec un returnUrl absolu externe', '/inscription?returnUrl=https%3A%2F%2Fevil.example'],
    ])('renvoie vers le catalogue %s', async (_case: string, url: string) => {
      const { submit, httpMock } = await openSignUp(url);

      await submit();

      expect(httpMock.expectOne(SIGN_UP).request.body).toMatchObject({
        callbackURL: '/?connexion=reussie',
      });
    });

    it.each<[string, Reply]>([
      [
        'une adresse neuve',
        (req) => {
          req.flush(aSignUpResponse({ email: EMAIL }));
        },
      ],
      [
        'une adresse déjà inscrite (réponse générique)',
        (req) => {
          req.flush(aSignUpResponse({ id: 'utilisateur-factice', email: EMAIL }));
        },
      ],
      [
        'une adresse déjà inscrite (refus explicite)',
        refuse(422, { code: 'USER_ALREADY_EXISTS', message: 'User already exists' }),
      ],
    ])('affiche la même invitation à consulter sa boîte mail pour %s', async (_case, reply) => {
      const { submit, httpMock, view, router, settle } = await openSignUp();

      await submit();
      reply(httpMock.expectOne(SIGN_UP));
      await settle();

      const title = await view.findByRole('heading', {
        level: 1,
        name: 'Vérifiez votre boîte mail',
      });
      expect(document.activeElement).toBe(title);
      expect(view.getByText(CHECK_INBOX)).toBeTruthy();
      expect(view.queryByRole('button', { name: 'Créer mon compte' })).toBeNull();
      expect(view.queryByRole('alert')).toBeNull();
      expect(router.url).toBe('/inscription');
    });

    it('n’ouvre aucune session à l’inscription', async () => {
      const { submit, httpMock, session, settle } = await openSignUp();

      await submit();
      httpMock.expectOne(SIGN_UP).flush(aSignUpResponse());
      await settle();

      httpMock.expectNone({ method: 'GET', url: '/api/auth/get-session' });
      expect(session.state()).toEqual({ status: 'anonymous' });
    });
  });

  describe('quand l’inscription échoue', () => {
    it('annonce le délai d’attente quand les tentatives sont limitées', async () => {
      const { submit, httpMock, view, settle } = await openSignUp();

      await submit();
      tooManyAttempts(httpMock.expectOne(SIGN_UP));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('Trop de tentatives. Réessayez dans 30 secondes.');
      expect(view.getByRole('button', { name: 'Créer mon compte' })).toBeTruthy();
    });

    it.each<[string, Reply]>([
      ['une erreur serveur', refuse(500, null)],
      ['une panne réseau', networkFailure],
    ])('annonce un échec générique après %s', async (_case, reply) => {
      const { submit, httpMock, view, settle } = await openSignUp();

      await submit();
      reply(httpMock.expectOne(SIGN_UP));
      await settle();

      const alert = await view.findByRole('alert');
      expect(alert.textContent.trim()).toBe('L’inscription a échoué. Réessayez plus tard.');
    });
  });

  describe('pendant l’envoi', () => {
    it('n’envoie qu’une requête malgré une seconde soumission', async () => {
      const { submit, send, httpMock, settle } = await openSignUp();

      await submit();
      await settle();
      await send();
      await settle();

      expect(httpMock.match(SIGN_UP)).toHaveLength(1);
    });

    it('permet une nouvelle tentative une fois l’échec annoncé', async () => {
      const { submit, send, httpMock, settle } = await openSignUp();
      await submit();
      refuse(500, null)(httpMock.expectOne(SIGN_UP));
      await settle();

      await send();
      await settle();

      expect(httpMock.match(SIGN_UP)).toHaveLength(1);
    });
  });

  it('garde le lien vers la connexion sur l’invitation à consulter sa boîte mail', async () => {
    const { submit, httpMock, view, settle } = await openSignUp();

    await submit();
    httpMock.expectOne(SIGN_UP).flush(aSignUpResponse({ email: EMAIL }));
    await settle();

    await view.findByRole('heading', { level: 1, name: 'Vérifiez votre boîte mail' });
    expect(view.getByRole('link', { name: 'Se connecter' }).getAttribute('href')).toBe(
      '/connexion',
    );
  });

  it.each([
    [
      'un retour interne',
      '/inscription?returnUrl=%2Frecettes%2Fnouvelle',
      '/connexion?returnUrl=%2Frecettes%2Fnouvelle',
    ],
    ['aucun retour', '/inscription', '/connexion'],
    [
      'un retour marqué, sans sa marque,',
      '/inscription?returnUrl=%2Fcompte%2Ffavoris%3Fconnexion%3Dreussie',
      '/connexion?returnUrl=%2Fcompte%2Ffavoris',
    ],
    ['un retour absolu externe', '/inscription?returnUrl=https%3A%2F%2Fevil.example', '/connexion'],
    ['un retour protocol-relative', '/inscription?returnUrl=%2F%2Fevil.example', '/connexion'],
  ])(
    'le lien « Se connecter » reprend %s validé',
    async (_case: string, url: string, href: string) => {
      const { view } = await openSignUp(url);

      expect(view.getByRole('link', { name: 'Se connecter' }).getAttribute('href')).toBe(href);
    },
  );

  it('mène à la connexion en gardant l’intention initiale', async () => {
    const { view, router } = await openSignUp('/inscription?returnUrl=%2Frecettes%2Fnouvelle');

    await userEvent.click(view.getByRole('link', { name: 'Se connecter' }));

    await vi.waitFor(() => {
      expect(router.url).toBe('/connexion?returnUrl=%2Frecettes%2Fnouvelle');
    });
  });

  it('mène à la connexion pour qui a déjà un compte', async () => {
    const { view, router } = await openSignUp();

    await userEvent.click(view.getByRole('link', { name: 'Se connecter' }));

    await vi.waitFor(() => {
      expect(pathOf(router.url)).toBe('/connexion');
    });
  });

  describe('accord aux conditions', () => {
    it('présente une case décochée qui mène aux CGU et à la politique de confidentialité', async () => {
      const { view } = await openSignUp();

      const consent = view.getByRole('checkbox', { name: CONSENT });
      expect((consent as HTMLInputElement).checked).toBe(false);
      expect(
        [
          view.getByRole('link', { name: 'Lire les conditions générales d’utilisation' }),
          view.getByRole('link', { name: 'Lire la politique de confidentialité' }),
        ].map((link) => link.getAttribute('href')),
      ).toEqual(['/cgu', '/confidentialite']);
    });

    it('refuse l’inscription sans accord, sans appeler le serveur, et le dit sur la case', async () => {
      const { submit, view, httpMock, settle } = await openSignUp();

      await submit(aSignUpInput({ accepted: false }));
      await settle();

      const consent = view.getByRole('checkbox', { name: CONSENT });
      expect(httpMock.match(SIGN_UP)).toHaveLength(0);
      expect(consent.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(consent)).toBe(CONSENT_REQUIRED);
      expect(document.activeElement).toBe(consent);
    });

    it('n’envoie pas l’accord au serveur une fois la case cochée', async () => {
      const { submit, httpMock } = await openSignUp();

      await submit();

      expect(Object.keys(httpMock.expectOne(SIGN_UP).request.body as object).sort()).toEqual([
        'callbackURL',
        'email',
        'name',
        'password',
      ]);
    });
  });
});
