export interface Sprite {
  readonly svg: string;
  readonly typesSource: string;
  readonly fileName: string;
}

export declare const buildSprite: (
  manifest: unknown,
  readIcon: (phosphor: string, weight: string) => string | undefined,
) => Sprite;
