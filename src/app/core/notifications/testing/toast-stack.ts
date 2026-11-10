import { within } from '@testing-library/angular';

export const toastStackOf = (root: HTMLElement) => {
  const stack = root.querySelector<HTMLElement>('app-toast-stack');
  if (stack === null) throw new Error('app-toast-stack absent du shell');
  return within(stack);
};
