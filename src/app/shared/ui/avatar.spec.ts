import { inputBinding, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { isInaccessible, within } from '@testing-library/angular';
import axe from 'axe-core';
import { Avatar } from './avatar';

const HOSTED = 'https://recetteflix.test/photos/avatars/0b9c6c1e-3f0a-4c5e-9a1b-000000000001.webp';
const ALT = 'Photo de profil de Ana Lefèvre';
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const showAvatar = async ({
  image = null,
  name = 'Ana Lefèvre',
  alt = ALT,
}: { image?: string | null; name?: string; alt?: string } = {}) => {
  const source = signal<string | null>(image);
  const fixture = TestBed.createComponent(Avatar, {
    bindings: [
      inputBinding('image', source),
      inputBinding('name', () => name),
      inputBinding('alt', () => alt),
    ],
  });
  await fixture.whenStable();
  const host = fixture.nativeElement as HTMLElement;
  const show = async (next: string | null) => {
    source.set(next);
    await fixture.whenStable();
  };
  return { host, view: within(host), show };
};

describe('Avatar', () => {
  it('montre la photo https sous son texte alternatif, sans transmettre la page d’origine', async () => {
    const { view } = await showAvatar({ image: HOSTED });

    const photo = view.getByRole('img', { name: ALT });

    expect(photo.getAttribute('src')).toBe(HOSTED);
    expect(photo.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(view.queryByText('AL')).toBeNull();
  });

  it('montre les initiales hors de l’arbre d’accessibilité quand il n’y a pas de photo', async () => {
    const { view, host } = await showAvatar();

    const initials = view.getByText('AL');

    expect(isInaccessible(initials)).toBe(true);
    expect(host.querySelector('img')).toBeNull();
  });

  it.each([
    ['une adresse http', 'http://images.example/ana.jpg'],
    ['une adresse javascript', 'javascript:alert(1)'],
    ['une image data', 'data:image/png;base64,iVBORw0KGgo='],
    ['une adresse relative', '/photos/avatars/0b9c6c1e-3f0a-4c5e-9a1b-000000000001.webp'],
    ['une chaîne vide', ''],
    ['un texte qui n’est pas une adresse', 'https//images.example/ana.jpg'],
  ])('montre les initiales plutôt que %s', async (_cas, image) => {
    const { view, host } = await showAvatar({ image });

    expect(view.getByText('AL')).toBeTruthy();
    expect(host.querySelector('img')).toBeNull();
  });

  it.each([
    ['Ana Lefèvre', 'AL'],
    ['ana', 'A'],
    ['Marie Anne Dupont', 'MD'],
  ])('tire les initiales de « %s »', async (name, initials) => {
    const { host } = await showAvatar({ name });

    expect(host.textContent.trim()).toBe(initials);
  });

  it('rend une photo décorative absente de l’arbre d’accessibilité quand le texte alternatif est vide', async () => {
    const { host } = await showAvatar({ image: HOSTED, alt: '' });

    const photo = host.querySelector('img');

    expect(photo?.getAttribute('src')).toBe(HOSTED);
    expect(photo?.getAttribute('alt')).toBe('');
    expect(photo !== null && isInaccessible(photo)).toBe(true);
  });

  it('passe de la photo aux initiales quand la photo est retirée, et inversement', async () => {
    const { view, show } = await showAvatar({ image: HOSTED });

    await show(null);
    const withoutPhoto = { img: view.queryByRole('img'), initials: view.queryByText('AL') };
    await show(HOSTED);

    expect(withoutPhoto.img).toBeNull();
    expect(withoutPhoto.initials).not.toBeNull();
    expect(view.getByRole('img', { name: ALT }).getAttribute('src')).toBe(HOSTED);
    expect(view.queryByText('AL')).toBeNull();
  });

  it('ne présente aucune violation axe, avec ou sans photo', async () => {
    const withPhoto = await showAvatar({ image: HOSTED });
    expect(withPhoto.view.getByRole('img', { name: ALT })).toBeTruthy();
    const withPhotoResults = await axe.run(withPhoto.host, AXE_OPTIONS);
    const withInitials = await showAvatar();
    expect(withInitials.view.getByText('AL')).toBeTruthy();
    const withInitialsResults = await axe.run(withInitials.host, AXE_OPTIONS);

    expect(withPhotoResults.violations.map((v) => v.id)).toEqual([]);
    expect(withInitialsResults.violations.map((v) => v.id)).toEqual([]);
  });
});
