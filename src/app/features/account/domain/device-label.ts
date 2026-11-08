type Device = 'mobile' | 'tablette' | 'ordinateur' | 'inconnu';
type Browser = 'Edge' | 'Firefox' | 'Chrome' | 'Safari';
type OperatingSystem = 'iOS' | 'iPadOS' | 'Android' | 'Windows' | 'macOS' | 'Linux';

interface DeviceDescription {
  readonly device: Device;
  readonly browser: Browser | null;
  readonly os: OperatingSystem | null;
}

const UNKNOWN: DeviceDescription = { device: 'inconnu', browser: null, os: null };

// Ordre significatif : Edge et Chrome annoncent aussi « Safari », iOS annonce aussi « Mac OS X ».
const BROWSERS: readonly (readonly [RegExp, Browser])[] = [
  [/\bEdg(e|A|iOS)?\//, 'Edge'],
  [/\b(Firefox|FxiOS)\//, 'Firefox'],
  [/\b(Chrome|CriOS)\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
];

const SYSTEMS: readonly (readonly [RegExp, OperatingSystem])[] = [
  [/\biPhone\b/, 'iOS'],
  [/\biPad\b/, 'iPadOS'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bMac OS X\b/, 'macOS'],
  [/\bLinux\b/, 'Linux'],
];

const firstMatch = <T>(userAgent: string, patterns: readonly (readonly [RegExp, T])[]): T | null =>
  patterns.find(([pattern]) => pattern.test(userAgent))?.[1] ?? null;

function deviceOf(os: OperatingSystem, userAgent: string): Device {
  switch (os) {
    case 'iOS':
      return 'mobile';
    case 'iPadOS':
      return 'tablette';
    case 'Android':
      return /\bMobile\b/.test(userAgent) ? 'mobile' : 'tablette';
    case 'Windows':
    case 'macOS':
    case 'Linux':
      return 'ordinateur';
  }
}

export function describeDevice(userAgent: string | null): DeviceDescription {
  if (userAgent === null) return UNKNOWN;
  const browser = firstMatch(userAgent, BROWSERS);
  const os = firstMatch(userAgent, SYSTEMS);
  if (os === null) return browser === null ? UNKNOWN : { ...UNKNOWN, browser };
  return { device: deviceOf(os, userAgent), browser, os };
}

export function deviceLabel(userAgent: string | null): string {
  const { browser, os } = describeDevice(userAgent);
  return browser === null || os === null ? 'Appareil inconnu' : `${browser} sur ${os}`;
}
