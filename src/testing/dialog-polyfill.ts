const modals: HTMLDialogElement[] = [];
const emulated = !('showModal' in HTMLDialogElement.prototype);
const returnValues = new WeakMap<HTMLDialogElement, string>();

function openModals(): readonly HTMLDialogElement[] {
  for (let i = modals.length - 1; i >= 0; i--) {
    const dialog = modals[i];
    if (dialog?.isConnected !== true || !dialog.open) modals.splice(i, 1);
  }
  return modals;
}

export function openedAsModal(dialog: HTMLDialogElement): boolean {
  return emulated ? openModals().includes(dialog) : dialog.matches(':modal');
}

export function asDialog(element: HTMLElement): HTMLDialogElement {
  if (!(element instanceof HTMLDialogElement)) {
    throw new Error(`<dialog> attendu, <${element.tagName.toLowerCase()}> trouvé`);
  }
  return element;
}

function installDialogEmulation(): void {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      writable: true,
      value(this: HTMLDialogElement): void {
        if (openModals().includes(this)) return;
        if (this.open || !this.isConnected) {
          throw new DOMException(
            'Le dialogue ne peut pas être ouvert en modal.',
            'InvalidStateError',
          );
        }
        this.setAttribute('open', '');
        modals.push(this);
      },
    },
    close: {
      configurable: true,
      writable: true,
      value(this: HTMLDialogElement, returnValue?: string): void {
        if (!this.open) return;
        if (returnValue !== undefined) returnValues.set(this, returnValue);
        this.removeAttribute('open');
        const index = modals.indexOf(this);
        if (index >= 0) modals.splice(index, 1);
        this.dispatchEvent(new Event('close'));
      },
    },
    returnValue: {
      configurable: true,
      get(this: HTMLDialogElement): string {
        return returnValues.get(this) ?? '';
      },
      set(this: HTMLDialogElement, value: string): void {
        returnValues.set(this, value);
      },
    },
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const top = openModals().at(-1);
    if (top === undefined) return;
    const cancel = new Event('cancel', { cancelable: true });
    if (top.dispatchEvent(cancel)) top.close();
  });
}

if (emulated) installDialogEmulation();
