import { describeDevice, deviceLabel } from './device-label';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IPAD_SAFARI =
  'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.102 Mobile Safari/537.36';
const WINDOWS_EDGE =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.2849.68';
const MACOS_FIREFOX =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:132.0) Gecko/20100101 Firefox/132.0';
const ANDROID_EDGE =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 EdgA/130.0.2849.80';
const IPHONE_EDGE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/130.2849.80 Version/17.0 Mobile/15E148 Safari/604.1';
const IPHONE_FIREFOX =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/132.0 Mobile/15E148 Safari/605.1.15';
const IPHONE_CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.6723.90 Mobile/15E148 Safari/604.1';
const ANDROID_TABLET_CHROME =
  'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const CHROMEOS_CHROME =
  'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const LINUX_CHROME =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

describe('describeDevice', () => {
  it.each([
    ['Safari sur iPhone', IPHONE_SAFARI, { device: 'mobile', browser: 'Safari', os: 'iOS' }],
    ['Safari sur iPad', IPAD_SAFARI, { device: 'tablette', browser: 'Safari', os: 'iPadOS' }],
    ['Chrome sur Android', ANDROID_CHROME, { device: 'mobile', browser: 'Chrome', os: 'Android' }],
    ['Edge sur Windows', WINDOWS_EDGE, { device: 'ordinateur', browser: 'Edge', os: 'Windows' }],
    ['Firefox sur macOS', MACOS_FIREFOX, { device: 'ordinateur', browser: 'Firefox', os: 'macOS' }],
    ['Chrome sur Linux', LINUX_CHROME, { device: 'ordinateur', browser: 'Chrome', os: 'Linux' }],
    ['Edge sur Android', ANDROID_EDGE, { device: 'mobile', browser: 'Edge', os: 'Android' }],
    ['Edge sur iPhone', IPHONE_EDGE, { device: 'mobile', browser: 'Edge', os: 'iOS' }],
    ['Firefox sur iPhone', IPHONE_FIREFOX, { device: 'mobile', browser: 'Firefox', os: 'iOS' }],
    ['Chrome sur iPhone', IPHONE_CHROME, { device: 'mobile', browser: 'Chrome', os: 'iOS' }],
    [
      'Chrome sur une tablette Android',
      ANDROID_TABLET_CHROME,
      { device: 'tablette', browser: 'Chrome', os: 'Android' },
    ],
  ])('reconnaît %s', (_cas, userAgent, expected) => {
    expect(describeDevice(userAgent)).toEqual(expected);
  });

  it.each([
    ['un appareil non renseigné', null],
    ['une chaîne vide', ''],
    ['un client inconnu', 'curl/8.4.0'],
  ])('décrit %s comme inconnu', (_cas, userAgent) => {
    expect(describeDevice(userAgent)).toEqual({ device: 'inconnu', browser: null, os: null });
  });

  it('garde le navigateur reconnu quand le système ne l’est pas', () => {
    expect(describeDevice(CHROMEOS_CHROME)).toEqual({
      device: 'inconnu',
      browser: 'Chrome',
      os: null,
    });
  });
});

describe('deviceLabel', () => {
  it.each([
    ['un appareil reconnu', ANDROID_TABLET_CHROME, 'Chrome sur Android'],
    ['un navigateur reconnu sur un système inconnu', CHROMEOS_CHROME, 'Appareil inconnu'],
    ['un appareil non renseigné', null, 'Appareil inconnu'],
  ])('nomme %s', (_cas, userAgent, label) => {
    expect(deviceLabel(userAgent)).toBe(label);
  });
});
