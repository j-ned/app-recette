/** Promesse dont le test choisit l'instant de résolution. */
export function deferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void; // guardrail-allow: affecté de façon synchrone par le constructeur de Promise
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}
