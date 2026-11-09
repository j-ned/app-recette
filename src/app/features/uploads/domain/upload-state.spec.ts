import {
  INITIAL_UPLOAD,
  type UploadEvent,
  type UploadFailure,
  type UploadState,
  nextUploadState,
  uploadFailureMessage,
} from './upload-state';

const PHOTO = {
  uploadId: '0b9c6c1e-3f0a-4c5e-9a1b-000000000001',
  publicUrl: 'https://recetteflix.test/photos/recipes/0b9c6c1e-3f0a-4c5e-9a1b-000000000001.webp',
  previewUrl: 'blob:http://localhost/photo-1',
  bytes: 319_488,
} as const;

const TOO_LARGE: UploadFailure = { kind: 'too-large', bytes: 1_699_840, maxBytes: 1_572_864 };

const IDLE: UploadState = { status: 'idle' };
const PREPARING: UploadState = { status: 'preparing' };
const UPLOADING: UploadState = { status: 'uploading', ratio: 0.5 };
const READY: UploadState = { status: 'ready', ...PHOTO };
const FAILED: UploadState = { status: 'failed', reason: { kind: 'network' } };

const CHOSEN: UploadEvent = { type: 'chosen' };
const SENT: UploadEvent = { type: 'sent', ...PHOTO };
const progress = (ratio: number): UploadEvent => ({ type: 'progress', ratio });
const failed = (reason: UploadFailure): UploadEvent => ({ type: 'failed', reason });

function deepFrozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const nested of Object.values(value)) deepFrozen(nested);
    Object.freeze(value);
  }
  return value;
}

describe('nextUploadState — envoi d’une photo', () => {
  it('part du repos', () => {
    expect(INITIAL_UPLOAD).toStrictEqual({ status: 'idle' });
  });

  it.each<[string, UploadState, UploadEvent, UploadState]>([
    ['prépare la photo choisie', IDLE, CHOSEN, PREPARING],
    [
      'commence l’envoi à 0 % une fois la photo prête',
      PREPARING,
      progress(0),
      { status: 'uploading', ratio: 0 },
    ],
    [
      'suit la progression de l’envoi',
      UPLOADING,
      progress(0.75),
      { status: 'uploading', ratio: 0.75 },
    ],
    ['retient la photo envoyée', UPLOADING, SENT, READY],
    [
      'échoue pendant la préparation',
      PREPARING,
      failed(TOO_LARGE),
      { status: 'failed', reason: TOO_LARGE },
    ],
    ['échoue pendant l’envoi', UPLOADING, failed({ kind: 'network' }), FAILED],
    ['prépare une nouvelle photo à la place de la précédente', READY, CHOSEN, PREPARING],
    ['prépare une nouvelle photo après un échec', FAILED, CHOSEN, PREPARING],
    ['abandonne l’envoi en cours pour une nouvelle photo', UPLOADING, CHOSEN, PREPARING],
    ['revient au repos quand on retire la photo', READY, { type: 'reset' }, IDLE],
    ['revient au repos quand on renonce après un échec', FAILED, { type: 'reset' }, IDLE],
  ])('%s', (_cas, state, event, expected) => {
    expect(nextUploadState(deepFrozen(state), deepFrozen(event))).toStrictEqual(expected);
  });

  it.each<[string, UploadState, UploadEvent]>([
    ['une progression sans photo choisie', IDLE, progress(0.5)],
    ['une photo envoyée sans photo choisie', IDLE, SENT],
    ['une photo envoyée avant la fin de la préparation', PREPARING, SENT],
    ['un échec sans photo choisie', IDLE, failed({ kind: 'network' })],
    ['une progression tardive d’un envoi terminé', READY, progress(0.5)],
    ['un échec tardif d’un envoi terminé', READY, failed({ kind: 'network' })],
    ['une seconde réussite', READY, { type: 'sent', ...PHOTO, uploadId: 'autre' }],
    ['une progression après un échec', FAILED, progress(0.5)],
  ])('ignore %s', (_cas, state, event) => {
    expect(nextUploadState(deepFrozen(state), deepFrozen(event))).toBe(state);
  });
});

describe('uploadFailureMessage', () => {
  it.each<[string, UploadFailure, string]>([
    [
      'une photo trop lourde, avec son poids et la limite en Ko',
      TOO_LARGE,
      'Photo trop lourde : 1660 Ko après optimisation, la limite est de 1536 Ko.',
    ],
    [
      'un avatar trop lourd',
      { kind: 'too-large', bytes: 307_200, maxBytes: 262_144 },
      'Photo trop lourde : 300 Ko après optimisation, la limite est de 256 Ko.',
    ],
    [
      'un format illisible',
      { kind: 'unreadable' },
      'Format de photo illisible. Choisissez une image JPEG, PNG ou WebP.',
    ],
    [
      'un envoi indisponible',
      { kind: 'unavailable' },
      'L’envoi de photo est indisponible, collez une URL.',
    ],
    [
      'un refus du serveur',
      { kind: 'rejected' },
      'La photo a été refusée. Réessayez avec une autre image.',
    ],
    [
      'une panne de réseau',
      { kind: 'network' },
      'L’envoi de la photo a échoué. Vérifiez votre réseau et réessayez.',
    ],
  ])('explique %s', (_cas, reason, message) => {
    expect(uploadFailureMessage(reason)).toBe(message);
  });
});
