/** Tout ce qu'un collecteur de journaux pourrait sérialiser : propriétés non énumérables et `cause` comprises. */
export function everythingIn(value: unknown, seen = new WeakSet()): string {
  if (typeof value !== 'object' || value === null) return String(value);
  if (seen.has(value)) return '';
  seen.add(value);
  return Object.getOwnPropertyNames(value)
    .map((key) => `${key}=${everythingIn(Reflect.get(value, key), seen)}`)
    .join('\n');
}
