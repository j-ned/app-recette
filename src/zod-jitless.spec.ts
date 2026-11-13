import { afterEach, describe, expect, it } from 'vitest';
import * as z from 'zod';
import './zod-jitless';

const NativeFunction = globalThis.Function;

afterEach(() => {
  globalThis.Function = NativeFunction;
});

describe('Zod sans compilation à la volée (CSP script-src sans unsafe-eval)', () => {
  it('valide un objet sans jamais construire de fonction depuis une chaîne', () => {
    let constructed = 0;
    globalThis.Function = new Proxy(NativeFunction, {
      construct(target, args: string[]) {
        constructed += 1;
        return Reflect.construct(target, args);
      },
      apply(target, thisArg, args: string[]) {
        constructed += 1;
        return Reflect.apply(target, thisArg, args);
      },
    });
    const Schema = z.object({ id: z.string(), servings: z.number().int() });

    const parsed = Schema.parse({ id: 'r1', servings: 4 });

    expect(parsed).toEqual({ id: 'r1', servings: 4 });
    expect(constructed).toBe(0);
  });
});
