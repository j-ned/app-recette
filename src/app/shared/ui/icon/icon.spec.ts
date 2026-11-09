import { inputBinding, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import { Icon } from './icon';
import { ICON_SPRITE_URL, type IconName } from './icon-sprite.generated';

const showIcon = async (initialName: IconName, initialLabel?: string) => {
  const name = signal<IconName>(initialName);
  const label = signal<string | undefined>(initialLabel);
  const fixture = TestBed.createComponent(Icon, {
    bindings: [inputBinding('name', name), inputBinding('label', label)],
  });
  await fixture.whenStable();
  const host = fixture.nativeElement as HTMLElement;
  const svgs = () => Array.from(host.querySelectorAll('svg'));
  const svg = () => {
    const [only, ...others] = svgs();
    if (only === undefined || others.length > 0) {
      throw new Error(`attendu un seul svg, trouvé ${svgs().length}`);
    }
    return only;
  };
  const hrefs = () =>
    Array.from(svg().querySelectorAll('use')).map((use) => use.getAttribute('href'));
  const update = async (change: () => void) => {
    change();
    await fixture.whenStable();
  };
  return { host, view: within(host), svg, hrefs, name, label, update };
};

describe('Icon', () => {
  it('pointe vers le symbole du sprite qui porte son nom', async () => {
    const { hrefs } = await showIcon('heart-fill');

    expect(hrefs()).toEqual([`${ICON_SPRITE_URL}#heart-fill`]);
  });

  it('dessine dans la grille 256 × 256 des icônes Phosphor, à la couleur du texte', async () => {
    const { svg } = await showIcon('heart');

    expect(svg().getAttribute('viewBox')).toBe('0 0 256 256');
    expect(svg().getAttribute('fill')).toBe('currentColor');
  });

  it('reste décorative sans libellé : masquée des aides techniques et hors du parcours clavier', async () => {
    const { svg, view } = await showIcon('heart');

    expect(svg().getAttribute('aria-hidden')).toBe('true');
    expect(svg().getAttribute('focusable')).toBe('false');
    expect(svg().getAttribute('role')).toBeNull();
    expect(svg().getAttribute('aria-label')).toBeNull();
    expect(view.queryAllByRole('img')).toEqual([]);
  });

  it('devient une image nommée par son libellé quand on lui en donne un', async () => {
    const { svg, view } = await showIcon('heart-fill', 'Dans ma liste');

    expect(view.getByRole('img', { name: 'Dans ma liste' })).toBe(svg());
    expect(svg().getAttribute('aria-hidden')).toBeNull();
    expect(svg().getAttribute('focusable')).toBe('false');
  });

  it('suit le changement de nom', async () => {
    const { hrefs, name, update } = await showIcon('heart');

    await update(() => {
      name.set('heart-fill');
    });

    expect(hrefs()).toEqual([`${ICON_SPRITE_URL}#heart-fill`]);
  });

  it('passe de décorative à nommée, puis l’inverse, au gré du libellé', async () => {
    const { svg, view, label, update } = await showIcon('heart');

    await update(() => {
      label.set('Ajouter à ma liste');
    });
    const named = view.queryAllByRole('img').map((img) => img.getAttribute('aria-label'));

    await update(() => {
      label.set(undefined);
    });

    expect(named).toEqual(['Ajouter à ma liste']);
    expect(view.queryAllByRole('img')).toEqual([]);
    expect(svg().getAttribute('aria-hidden')).toBe('true');
  });
});
