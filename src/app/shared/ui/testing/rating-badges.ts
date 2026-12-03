import { isInaccessible } from '@testing-library/angular';

const normalized = (text: string): string => text.replace(/\s+/g, ' ').trim();

const textOf = (node: Node, skipped: (element: Element) => boolean): string => {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  if (node instanceof Element && skipped(node)) return '';
  return Array.from(node.childNodes)
    .map((child) => textOf(child, skipped))
    .join('');
};

const hiddenFromReaders = (element: Element) => element.getAttribute('aria-hidden') === 'true';

const hiddenFromSight = (element: Element) =>
  hiddenFromReaders(element) || element.classList.contains('sr-only');

export const ratingBadgesIn = (container: Element): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>('app-rating-badge'));

/** Ce que voit l'œil (`shown`) et ce qu'entend un lecteur d'écran (`spoken`) d'un badge de score. */
export const ratingBadgeParts = (badge: HTMLElement) => ({
  shown: normalized(textOf(badge, hiddenFromSight)),
  spoken: normalized(textOf(badge, hiddenFromReaders)),
  readable: !isInaccessible(badge),
});

/** Tous les pourcentages affichés dans un élément, dans l'ordre du document. */
export const percentagesIn = (element: Element): string[] =>
  Array.from(normalized(element.textContent).matchAll(/\d+ ?%/g), ([percent]) => percent);

/** Score complet d'un élément : ses badges et tout pourcentage, porté ou non par un badge. */
export const scoreIn = (element: Element) => ({
  badges: ratingBadgesIn(element).map(ratingBadgeParts),
  percentages: percentagesIn(element),
});
