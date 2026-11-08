export type TwoFactorSetupState =
  | { readonly step: 'idle' }
  | { readonly step: 'awaiting-password' }
  | {
      readonly step: 'scanning';
      readonly totpURI: string;
      readonly backupCodes: readonly string[];
    }
  | {
      readonly step: 'confirming';
      readonly totpURI: string;
      readonly backupCodes: readonly string[];
    }
  | { readonly step: 'showing-codes'; readonly backupCodes: readonly string[] }
  | { readonly step: 'done' };

export type TwoFactorSetupEvent =
  | { readonly type: 'start' }
  | { readonly type: 'enabled'; readonly totpURI: string; readonly backupCodes: readonly string[] }
  | { readonly type: 'code-submitted' }
  | { readonly type: 'code-refused' }
  | { readonly type: 'confirmed' }
  | { readonly type: 'acknowledged' }
  | { readonly type: 'cancelled' };

export const INITIAL_SETUP: TwoFactorSetupState = { step: 'idle' };

/** Une transition non prévue depuis l'étape courante laisse l'état tel quel. */
export function nextSetupState(
  state: TwoFactorSetupState,
  event: TwoFactorSetupEvent,
): TwoFactorSetupState {
  switch (state.step) {
    case 'idle':
      return event.type === 'start' ? { step: 'awaiting-password' } : state;
    case 'awaiting-password':
      if (event.type === 'enabled') {
        return { step: 'scanning', totpURI: event.totpURI, backupCodes: event.backupCodes };
      }
      return event.type === 'cancelled' ? INITIAL_SETUP : state;
    case 'scanning':
      if (event.type === 'code-submitted') return { ...state, step: 'confirming' };
      return event.type === 'cancelled' ? INITIAL_SETUP : state;
    case 'confirming':
      if (event.type === 'code-refused') return { ...state, step: 'scanning' };
      return event.type === 'confirmed'
        ? { step: 'showing-codes', backupCodes: state.backupCodes }
        : state;
    case 'showing-codes':
      return event.type === 'acknowledged' ? { step: 'done' } : state;
    case 'done':
      return state;
    default:
      return assertNever(state);
  }
}

function assertNever(value: never): never {
  throw new Error(`Étape inattendue : ${JSON.stringify(value)}`);
}
