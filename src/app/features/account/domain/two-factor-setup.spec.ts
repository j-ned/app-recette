import {
  INITIAL_SETUP,
  type TwoFactorSetupEvent,
  type TwoFactorSetupState,
  nextSetupState,
} from './two-factor-setup';

const TOTP_URI = 'otpauth://totp/RecetteFlix:ana%40example.com?secret=JBSWY3DPEHPK3PXP';
const CODES: readonly string[] = ['aB3dE-k7Pq1', 'aB3dE-k7Pq2'];

const IDLE: TwoFactorSetupState = { step: 'idle' };
const AWAITING_PASSWORD: TwoFactorSetupState = { step: 'awaiting-password' };
const SCANNING: TwoFactorSetupState = { step: 'scanning', totpURI: TOTP_URI, backupCodes: CODES };
const CONFIRMING: TwoFactorSetupState = {
  step: 'confirming',
  totpURI: TOTP_URI,
  backupCodes: CODES,
};
const SHOWING_CODES: TwoFactorSetupState = { step: 'showing-codes', backupCodes: CODES };
const DONE: TwoFactorSetupState = { step: 'done' };

const ENABLED: TwoFactorSetupEvent = { type: 'enabled', totpURI: TOTP_URI, backupCodes: CODES };

function deepFrozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const nested of Object.values(value)) deepFrozen(nested);
    Object.freeze(value);
  }
  return value;
}

describe('nextSetupState — activation de la double authentification', () => {
  it('part de l’étape de repos', () => {
    expect(INITIAL_SETUP).toStrictEqual({ step: 'idle' });
  });

  it.each<[string, TwoFactorSetupState, TwoFactorSetupEvent, TwoFactorSetupState]>([
    ['demande le mot de passe au démarrage', IDLE, { type: 'start' }, AWAITING_PASSWORD],
    ['présente l’URI et garde les codes une fois activée', AWAITING_PASSWORD, ENABLED, SCANNING],
    ['attend la réponse une fois le code soumis', SCANNING, { type: 'code-submitted' }, CONFIRMING],
    ['revient au scan quand le code est refusé', CONFIRMING, { type: 'code-refused' }, SCANNING],
    ['montre les seuls codes une fois confirmée', CONFIRMING, { type: 'confirmed' }, SHOWING_CODES],
    ['oublie les codes une fois notés', SHOWING_CODES, { type: 'acknowledged' }, DONE],
    [
      'revient au repos si l’on renonce au mot de passe',
      AWAITING_PASSWORD,
      { type: 'cancelled' },
      IDLE,
    ],
    ['revient au repos si l’on renonce pendant le scan', SCANNING, { type: 'cancelled' }, IDLE],
  ])('%s', (_cas, state, event, expected) => {
    expect(nextSetupState(deepFrozen(state), deepFrozen(event))).toStrictEqual(expected);
  });

  it.each<[string, TwoFactorSetupState, TwoFactorSetupEvent]>([
    ['un second démarrage pendant le scan', SCANNING, { type: 'start' }],
    ['une activation sans mot de passe demandé', IDLE, ENABLED],
    ['un code soumis avant le scan', AWAITING_PASSWORD, { type: 'code-submitted' }],
    ['une confirmation sans code soumis', SCANNING, { type: 'confirmed' }],
    ['un refus de code sans code soumis', SCANNING, { type: 'code-refused' }],
    ['des codes notés avant d’être montrés', CONFIRMING, { type: 'acknowledged' }],
    ['un renoncement pendant la vérification du code', CONFIRMING, { type: 'cancelled' }],
    [
      'un renoncement une fois la 2FA active, codes non notés',
      SHOWING_CODES,
      { type: 'cancelled' },
    ],
    ['un nouveau démarrage une fois terminée', DONE, { type: 'start' }],
  ])('ignore %s', (_cas, state, event) => {
    expect(nextSetupState(deepFrozen(state), deepFrozen(event))).toStrictEqual(state);
  });

  const STATES: readonly TwoFactorSetupState[] = [
    IDLE,
    AWAITING_PASSWORD,
    SCANNING,
    CONFIRMING,
    SHOWING_CODES,
    DONE,
  ];
  const EVENTS: readonly TwoFactorSetupEvent[] = [
    { type: 'start' },
    ENABLED,
    { type: 'code-submitted' },
    { type: 'code-refused' },
    { type: 'confirmed' },
    { type: 'acknowledged' },
    { type: 'cancelled' },
  ];
  const ALLOWED: ReadonlySet<string> = new Set([
    'idle + start',
    'awaiting-password + enabled',
    'awaiting-password + cancelled',
    'scanning + code-submitted',
    'scanning + cancelled',
    'confirming + code-refused',
    'confirming + confirmed',
    'showing-codes + acknowledged',
  ]);
  const forbidden = STATES.flatMap((state) =>
    EVENTS.map((event) => [`${state.step} + ${event.type}`, state, event] as const),
  ).filter(([name]) => !ALLOWED.has(name));

  it.each(forbidden)(
    'laisse l’état inchangé pour toute autre transition : %s',
    (_cas, state, event) => {
      expect(nextSetupState(deepFrozen(state), deepFrozen(event))).toStrictEqual(state);
    },
  );
});
