import { ICON_SPRITE_URL } from '../icon-sprite.generated';

const SYMBOL_PREFIX = `${ICON_SPRITE_URL}#`;

const symbolOf = (use: Element): string => {
  const href = use.getAttribute('href') ?? '';
  return href.startsWith(SYMBOL_PREFIX)
    ? href.slice(SYMBOL_PREFIX.length)
    : `hors sprite : ${href}`;
};

const isSpriteIcon = (svg: SVGSVGElement): boolean => {
  const uses = Array.from(svg.children).filter((child) => child.localName === 'use');
  return (
    svg.parentElement?.localName === 'app-icon' &&
    svg.children.length === 1 &&
    uses.length === 1 &&
    uses.every((use) => (use.getAttribute('href') ?? '').startsWith(SYMBOL_PREFIX))
  );
};

const contextOf = (svg: SVGSVGElement): string => {
  const holder = svg.closest('button, a, li, h3');
  const text = holder?.textContent.replace(/\s+/g, ' ').trim() ?? '';
  return text === '' ? `svg isolé dans <${svg.parentElement?.localName ?? '?'}>` : text;
};

export const spriteIconsIn = (element: Element): string[] =>
  Array.from(element.querySelectorAll('app-icon svg use')).map(symbolOf);

export const handDrawnSvgsIn = (root: Element): string[] =>
  Array.from(root.querySelectorAll('svg'))
    .filter((svg) => svg.closest('app-totp-qr-code') === null && !isSpriteIcon(svg))
    .map(contextOf);
