import { within } from '@testing-library/angular';
import { expect } from 'vitest';

const normalized = (element: Element): string => element.textContent.replace(/\s+/g, ' ').trim();

export const badgeParts = (badge: HTMLElement) => ({
  text: normalized(badge),
  srOnly: Array.from(badge.querySelectorAll('.sr-only')).map(normalized),
});

/** Badges « Masqué » du conteneur, chacun vérifié complet pour un lecteur d'écran. */
export function hiddenBadgesIn(container: HTMLElement): HTMLElement[] {
  const badges = within(container).queryAllByText('Masqué', { exact: true });
  for (const badge of badges) {
    expect(badgeParts(badge)).toEqual({
      text: 'Masqué par la modération',
      srOnly: ['par la modération'],
    });
  }
  return badges;
}
