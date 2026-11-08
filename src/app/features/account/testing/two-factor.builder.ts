export const TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXPJBSW';

export const TOTP_URI = `otpauth://totp/RecetteFlix:ana%40example.com?secret=${TOTP_SECRET}&issuer=RecetteFlix&digits=6&period=30`;

const codes = (prefix: string): readonly string[] =>
  Array.from({ length: 10 }, (_, i) => `${prefix}${String(i)}-k7Pq${String(i)}`);

export const FIRST_BACKUP_CODES = codes('aB3dE');
export const RENEWED_BACKUP_CODES = codes('Zy9xW');

export interface TwoFactorEnableBody {
  readonly method: 'totp';
  readonly totpURI: string;
  readonly backupCodes: readonly string[];
}

export function aTwoFactorEnableResponse(
  overrides: Partial<TwoFactorEnableBody> = {},
): TwoFactorEnableBody {
  return { method: 'totp', totpURI: TOTP_URI, backupCodes: FIRST_BACKUP_CODES, ...overrides };
}

export function aBackupCodesResponse(backupCodes: readonly string[] = RENEWED_BACKUP_CODES) {
  return { status: true, backupCodes };
}
