export interface DeviceSessionBody {
  readonly id: string;
  readonly current: boolean;
  readonly userAgent: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly expiresAt: string;
}

export const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
export const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.102 Mobile Safari/537.36';
export const WINDOWS_EDGE =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.2849.68';

export function aDeviceSession(overrides: Partial<DeviceSessionBody> = {}): DeviceSessionBody {
  return {
    id: 'session-ordinateur',
    current: true,
    userAgent: WINDOWS_EDGE,
    createdAt: '2026-11-01T09:00:00.000Z',
    updatedAt: '2026-11-05T09:00:00.000Z',
    expiresAt: '2026-11-12T09:00:00.000Z',
    ...overrides,
  };
}
