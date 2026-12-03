import { Component, input, inputBinding, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import axe from 'axe-core';
import type { RecipeRating } from '../../core/models/recipe-rating.model';
import { RatingBadge } from './rating-badge';
import { ratingBadgeParts, ratingBadgesIn } from './testing/rating-badges';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const NEW: RecipeRating = { kind: 'new' };
const RATED_80: RecipeRating = { kind: 'rated', percent: 80, votes: 5 };

@Component({
  selector: 'app-badge-in-card',
  imports: [RatingBadge],
  template: `<button type="button"><app-rating-badge [rating]="rating()" /></button>`,
})
class BadgeInCard {
  readonly rating = input.required<RecipeRating>();
}

const showBadge = async (initial: RecipeRating) => {
  const rating = signal(initial);
  const fixture = TestBed.createComponent(BadgeInCard, {
    bindings: [inputBinding('rating', rating)],
  });
  await fixture.whenStable();
  const host = fixture.nativeElement as HTMLElement;
  const [badge] = ratingBadgesIn(host);
  if (badge === undefined) throw new Error('Aucun badge de score rendu');
  const show = async (next: RecipeRating) => {
    rating.set(next);
    await fixture.whenStable();
  };
  return { host, badge, view: within(host), show };
};

describe('RatingBadge', () => {
  it('montre et fait lire « 80% Recommandé » pour une recette notée 80 %', async () => {
    const { badge, view } = await showBadge(RATED_80);

    expect(ratingBadgeParts(badge)).toEqual({
      shown: '80% Recommandé',
      spoken: '80% Recommandé',
      readable: true,
    });
    expect(view.queryAllByRole('button', { name: '80% Recommandé' })).toHaveLength(1);
  });

  it.each([
    [{ kind: 'rated', percent: 0, votes: 5 } as const, '0% Recommandé'],
    [{ kind: 'rated', percent: 100, votes: 40 } as const, '100% Recommandé'],
  ])('montre le pourcentage aux bornes (%o)', async (rating, text) => {
    const { badge } = await showBadge(rating);

    expect(ratingBadgeParts(badge).shown).toBe(text);
  });

  it('montre « Nouveau » et fait lire « Nouveau, pas encore assez de votes » sans aucun pourcentage', async () => {
    const { badge, view } = await showBadge(NEW);

    expect(ratingBadgeParts(badge)).toEqual({
      shown: 'Nouveau',
      spoken: 'Nouveau, pas encore assez de votes',
      readable: true,
    });
    expect(
      view.queryAllByRole('button', { name: 'Nouveau, pas encore assez de votes' }),
    ).toHaveLength(1);
  });

  it('suit le score servi quand il change', async () => {
    const { badge, view, show } = await showBadge(NEW);

    await show(RATED_80);

    expect(ratingBadgeParts(badge).shown).toBe('80% Recommandé');
    expect(view.queryAllByRole('button', { name: '80% Recommandé' })).toHaveLength(1);

    await show(NEW);

    expect(
      view.queryAllByRole('button', { name: 'Nouveau, pas encore assez de votes' }),
    ).toHaveLength(1);
  });

  it.each([
    ['une recette notée', RATED_80, '80% Recommandé'],
    ['une recette nouvelle', NEW, 'Nouveau, pas encore assez de votes'],
  ])('ne présente aucune violation axe pour %s', async (_case, rating, spoken) => {
    const { host, badge } = await showBadge(rating);

    const results = await axe.run(host, AXE_OPTIONS);

    expect(ratingBadgeParts(badge).spoken).toBe(spoken);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
