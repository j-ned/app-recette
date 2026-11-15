import { spriteIconsIn } from '../icon/testing/sprite-icons';

const normalized = (text: string): string => text.replace(/\s+/g, ' ').trim();

const spokenText = (node: Node): string => {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  if (node instanceof Element && node.getAttribute('aria-hidden') === 'true') return '';
  return Array.from(node.childNodes).map(spokenText).join('');
};

export const visibilityBadgesIn = (container: Element): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>('app-visibility-badge'));

/** Ce qu'un lecteur d'écran entend de chaque badge de visibilité du conteneur. */
export const visibilityLabelsIn = (container: Element): string[] =>
  visibilityBadgesIn(container).map((badge) => normalized(spokenText(badge)));

export const visibilityBadgeParts = (badge: HTMLElement) => ({
  shown: normalized(badge.textContent),
  spoken: normalized(spokenText(badge)),
  icons: spriteIconsIn(badge),
  iconsHidden: Array.from(badge.querySelectorAll('svg')).every(
    (svg) => svg.getAttribute('aria-hidden') === 'true',
  ),
});

export const visibilityBadgeTitle = (badge: HTMLElement): string | null =>
  [badge, ...Array.from(badge.querySelectorAll('[title]'))]
    .find((element) => element.hasAttribute('title'))
    ?.getAttribute('title') ?? null;
