export interface SpriteSymbol {
  readonly id: string | undefined;
  readonly viewBox: string | undefined;
  readonly body: string;
}

const attributesOf = (tag: string): ReadonlyMap<string, string> =>
  new Map(
    Array.from(tag.matchAll(/([\w:-]+)="([^"]*)"/g), ([, name = '', value = '']) => [name, value]),
  );

export const symbolsOf = (svg: string): SpriteSymbol[] =>
  Array.from(svg.matchAll(/<symbol\b([^>]*)>([\s\S]*?)<\/symbol>/g), ([, tag = '', body = '']) => {
    const attributes = attributesOf(tag);
    return { id: attributes.get('id'), viewBox: attributes.get('viewBox'), body: body.trim() };
  });

export const iconNamesOf = (typesSource: string): string[] => {
  const union = /export\s+type\s+IconName\s*=([^;]*);/.exec(typesSource)?.[1];
  if (union === undefined) throw new Error('aucun « export type IconName = … ; » dans la source');
  return Array.from(
    union.matchAll(/'([^']*)'|"([^"]*)"/g),
    ([, single, double]) => single ?? double ?? '',
  );
};

export const spriteUrlOf = (typesSource: string): string => {
  const url = /export\s+const\s+ICON_SPRITE_URL\b[^=]*=\s*['"]([^'"]+)['"]/.exec(typesSource)?.[1];
  if (url === undefined)
    throw new Error('aucun « export const ICON_SPRITE_URL = … » dans la source');
  return url;
};
