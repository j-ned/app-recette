import { vi } from 'vitest';

type CreateObjectUrl = (blob: Blob) => string;
type RevokeObjectUrl = (url: string) => void;

// jsdom n'implémente pas les URL blob : on les fabrique, et on retient chaque révocation.
export function fakeObjectUrls() {
  const created: string[] = [];
  const create = vi.fn<CreateObjectUrl>(() => {
    const url = `blob:http://localhost/photo-${String(created.length + 1)}`;
    created.push(url);
    return url;
  });
  const revoke = vi.fn<RevokeObjectUrl>();
  const previous = {
    create: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
    revoke: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
  };
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: create,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: revoke,
  });

  const restore = (): void => {
    for (const [name, descriptor] of [
      ['createObjectURL', previous.create],
      ['revokeObjectURL', previous.revoke],
    ] as const) {
      if (descriptor === undefined) Reflect.deleteProperty(URL, name);
      else Object.defineProperty(URL, name, descriptor);
    }
  };

  return { created, revoke, restore };
}
