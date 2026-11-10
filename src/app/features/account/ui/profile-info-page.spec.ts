import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import {
  GET_SESSION,
  type Reply,
  describedBy,
  networkFailure,
  refuse,
} from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { UPDATE_USER, openAccountApp } from '../testing/account-app.harness';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const openInformations = async () => {
  const app = await openAccountApp(
    '/compte/informations',
    aSessionBody({
      name: 'Ana Lefèvre',
      email: 'ana@example.com',
      createdAt: '2026-03-11T23:30:00.000Z',
    }),
  );
  const section = () => within(app.main().getByRole('region', { name: 'Informations' }));
  const nameField = () => section().getByLabelText('Nom');
  const save = () => userEvent.click(section().getByRole('button', { name: 'Enregistrer' }));
  const rename = async (name: string): Promise<void> => {
    await userEvent.clear(nameField());
    if (name !== '') {
      await userEvent.click(nameField());
      await userEvent.paste(name);
    }
    await save();
    await app.settle();
  };
  return { ...app, section, nameField, save, rename };
};

describe('ProfileInfoPage — /compte/informations', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('affiche le nom modifiable, l’email et la date d’inscription du compte', async () => {
    const { section, nameField } = await openInformations();

    expect(nameField()).toHaveProperty('value', 'Ana Lefèvre');
    expect(nameField().getAttribute('autocomplete')).toBe('name');
    expect(section().getByText('ana@example.com')).toBeTruthy();
    expect(section().getByText('12 mars 2026')).toBeTruthy();
  });

  describe('quand le nom saisi est invalide', () => {
    it.each([
      ['un nom vide', '', 'Saisissez votre nom.'],
      ['un nom fait d’espaces', '   ', 'Saisissez votre nom.'],
      ['un nom de 61 caractères', 'A'.repeat(61), 'Le nom ne doit pas dépasser 60 caractères.'],
      ['une adresse web', 'Ana https://evil.example', 'Le nom ne peut pas contenir d’adresse web.'],
      ['un domaine nu', 'Ana www.evil.example', 'Le nom ne peut pas contenir d’adresse web.'],
    ])('refuse %s sans appeler le serveur et le dit sur le champ', async (_cas, name, message) => {
      const { rename, nameField, httpMock } = await openInformations();

      await rename(name);

      expect(httpMock.match(UPDATE_USER)).toHaveLength(0);
      expect(nameField().getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(nameField())).toBe(message);
      expect(document.activeElement).toBe(nameField());
    });
  });

  describe('quand le nom est envoyé', () => {
    it('envoie le seul nom au serveur', async () => {
      const { rename, httpMock } = await openInformations();

      await rename('Ana Dupont');

      expect(httpMock.expectOne(UPDATE_USER).request.body).toEqual({ name: 'Ana Dupont' });
    });

    it('accepte un nom de 60 caractères exactement', async () => {
      const { rename, httpMock } = await openInformations();

      await rename('B'.repeat(60));

      expect(httpMock.expectOne(UPDATE_USER).request.body).toEqual({ name: 'B'.repeat(60) });
    });

    it('n’envoie qu’une demande quand on clique deux fois de suite', async () => {
      const { nameField, save, settle, httpMock } = await openInformations();
      await userEvent.clear(nameField());
      await userEvent.type(nameField(), 'Ana Dupont');

      await save();
      await save();
      await settle();

      expect(httpMock.match(UPDATE_USER)).toHaveLength(1);
    });

    it('met à jour le nom affiché dans la barre et annonce le succès', async () => {
      const { rename, httpMock, settle, view } = await openInformations();
      await rename('Ana Dupont');

      httpMock.expectOne(UPDATE_USER).flush({ status: true });
      await settle();
      httpMock.expectOne(GET_SESSION).flush(aSessionBody({ name: 'Ana Dupont' }));
      await settle();

      const banner = within(view.getByRole('banner'));
      expect(await banner.findByRole('link', { name: 'Mon compte, Ana Dupont' })).toBeTruthy();
      expect(view.getAllByRole('status').map((region) => region.textContent.trim())).toContain(
        'Information : Votre nom a été mis à jour.',
      );
    });

    it('affiche dans une alerte le motif d’un refus 400 du serveur, sans changer le nom', async () => {
      const { rename, httpMock, settle, main, view, nameField } = await openInformations();
      await rename('Ana Dupont');

      refuse(400, {
        type: 'about:blank',
        title: 'Requête invalide',
        status: 400,
        errors: [{ path: 'name', message: 'Le nom ne peut pas contenir d’adresse web.' }],
      })(httpMock.expectOne(UPDATE_USER));
      await settle();

      expect(main().getByRole('alert').textContent.trim()).toBe(
        'Le nom ne peut pas contenir d’adresse web.',
      );
      expect(httpMock.match(GET_SESSION)).toHaveLength(0);
      expect(nameField()).toHaveProperty('value', 'Ana Dupont');
      expect(
        within(view.getByRole('banner')).getByRole('link', { name: 'Mon compte, Ana Lefèvre' }),
      ).toBeTruthy();
    });

    it.each<[string, Reply]>([
      ['une erreur serveur', refuse(500, null)],
      ['une panne réseau', networkFailure],
    ])('annonce l’échec de la modification après %s', async (_cas, reply) => {
      const { rename, httpMock, settle, main } = await openInformations();
      await rename('Ana Dupont');

      reply(httpMock.expectOne(UPDATE_USER));
      await settle();

      expect(main().getByRole('alert').textContent.trim()).toBe(
        'La modification a échoué. Réessayez plus tard.',
      );
    });
  });

  it('ne présente aucune violation axe avec une erreur de saisie affichée', async () => {
    const { rename, root, nameField } = await openInformations();
    await rename('');

    const results = await axe.run(root, AXE_OPTIONS);

    expect(nameField().getAttribute('aria-invalid')).toBe('true');
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
