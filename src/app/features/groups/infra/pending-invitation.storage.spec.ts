import { TestBed } from '@angular/core/testing';
import { Clock } from '../../../core/time/clock';
import { anIssuedInvitation } from '../testing/groups-http';
import { PendingInvitationStorage } from './pending-invitation.storage';

const PENDING_KEY = 'recetteflix_pending_invitation_v1';
const TOKEN = anIssuedInvitation().token;
const OTHER_TOKEN = 'Zr7Pq2_Lw9Xc4Vb1Nm6Ks3Jd8Hf5Gt0Ya-Ue2Io7Ckx';
const SAVED_AT = Date.parse('2026-11-14T10:00:00.000Z');
const ONE_HOUR = 3_600_000;

const storedEntry = (): unknown => {
  const raw = localStorage.getItem(PENDING_KEY);
  if (raw === null) return null;
  const parsed: unknown = JSON.parse(raw);
  return parsed;
};

const refuseStorage = (method: 'getItem' | 'setItem' | 'removeItem') =>
  vi.spyOn(Storage.prototype, method).mockImplementation(() => {
    throw new DOMException('Accès refusé', 'SecurityError');
  });

describe('PendingInvitationStorage', () => {
  let now: number;
  let storage: PendingInvitationStorage;

  beforeEach(() => {
    localStorage.clear();
    now = SAVED_AT;
    TestBed.configureTestingModule({
      providers: [PendingInvitationStorage, { provide: Clock, useValue: { now: () => now } }],
    });
    storage = TestBed.inject(PendingInvitationStorage);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('garde le jeton avec son heure d’enregistrement et le relit', () => {
    storage.write(TOKEN);

    expect(storedEntry()).toEqual({ token: TOKEN, savedAt: SAVED_AT });
    expect(storage.read()).toBe(TOKEN);
  });

  it('remplace le jeton gardé par le dernier reçu', () => {
    storage.write(OTHER_TOKEN);
    now = SAVED_AT + 1000;

    storage.write(TOKEN);

    expect(storedEntry()).toEqual({ token: TOKEN, savedAt: SAVED_AT + 1000 });
    expect(storage.read()).toBe(TOKEN);
  });

  it('relit encore le jeton une milliseconde avant l’heure écoulée', () => {
    storage.write(TOKEN);
    now = SAVED_AT + ONE_HOUR - 1;

    expect(storage.read()).toBe(TOKEN);
  });

  it('oublie le jeton une heure après son enregistrement et efface sa clé', () => {
    storage.write(TOKEN);
    now = SAVED_AT + ONE_HOUR;

    expect(storage.read()).toBeNull();
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it.each([
    ['du texte qui n’est pas du JSON', '{pas du json'],
    ['un tableau', JSON.stringify([TOKEN, SAVED_AT])],
    ['un jeton mal formé', JSON.stringify({ token: 'trop-court', savedAt: SAVED_AT })],
    ['une heure d’enregistrement absente', JSON.stringify({ token: TOKEN })],
    ['une heure d’enregistrement en texte', JSON.stringify({ token: TOKEN, savedAt: 'hier' })],
    [
      'une heure d’enregistrement à venir',
      JSON.stringify({ token: TOKEN, savedAt: SAVED_AT + 60_000 }),
    ],
  ])('ignore et efface une valeur gardée corrompue : %s', (_case, raw) => {
    localStorage.setItem(PENDING_KEY, raw);

    expect(storage.read()).toBeNull();
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it('efface sa clé sans toucher aux autres données de l’appareil', () => {
    localStorage.setItem('recetteflix_active_profile_v1', 'profil-1');
    storage.write(TOKEN);

    storage.clear();

    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    expect(storage.read()).toBeNull();
    expect(localStorage.getItem('recetteflix_active_profile_v1')).toBe('profil-1');
  });

  it('ne relit aucun jeton quand le stockage refuse la lecture', () => {
    storage.write(TOKEN);
    refuseStorage('getItem');

    expect(storage.read()).toBeNull();
  });

  it('n’interrompt pas l’application quand le stockage refuse l’écriture', () => {
    refuseStorage('setItem');

    expect(() => {
      storage.write(TOKEN);
    }).not.toThrow();
    expect(storage.read()).toBeNull();
  });

  it('n’interrompt pas l’application quand le stockage refuse l’effacement', () => {
    storage.write(TOKEN);
    now = SAVED_AT + ONE_HOUR;
    refuseStorage('removeItem');

    expect(() => {
      storage.clear();
    }).not.toThrow();
    expect(storage.read()).toBeNull();
  });
});
