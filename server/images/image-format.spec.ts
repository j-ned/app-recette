import { describe, expect, it } from 'vitest';
import { photoBytes } from '../testing/upload-builder.js';
import { sniffImageType } from './image-format.js';

const bytesOf = (...parts: readonly (string | readonly number[])[]): Uint8Array =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === 'string' ? [...new TextEncoder().encode(part)] : part,
    ),
  );

describe('sniffImageType', () => {
  it.each([
    ['un WebP', photoBytes('webp'), 'image/webp'],
    ['un JPEG', photoBytes('jpeg'), 'image/jpeg'],
    ['un PNG', photoBytes('png'), 'image/png'],
    ['un WebP de 12 octets tout juste', bytesOf('RIFF', [4, 0, 0, 0], 'WEBP'), 'image/webp'],
    [
      'un JPEG de 12 octets tout juste',
      bytesOf([0xff, 0xd8, 0xff, 0xdb], 'quantif!'),
      'image/jpeg',
    ],
  ] as const)('reconnaît %s par ses octets magiques', (_case, bytes, expected) => {
    expect(sniffImageType(bytes)).toBe(expected);
  });

  it.each([
    ['un GIF', photoBytes('gif', 64)],
    ['un SVG', photoBytes('svg', 64)],
    ['un document HTML', photoBytes('html', 64)],
    ['un fichier vide', new Uint8Array()],
    ['un en-tête WebP tronqué à 11 octets', bytesOf('RIFF', [4, 0, 0, 0], 'WEB')],
    ['un en-tête JPEG de moins de 12 octets', bytesOf([0xff, 0xd8, 0xff, 0xe0])],
    ['un son RIFF…WAVE', bytesOf('RIFF', [36, 0, 0, 0], 'WAVEfmt ')],
    ['un RIFF sans WEBP en 8–11', bytesOf('RIFF', [4, 0, 0, 0], 'AVI LIST')],
    ['WEBP hors de sa position', bytesOf('WEBP', [4, 0, 0, 0], 'RIFFVP8 ')],
    ['un début JPEG incomplet', bytesOf([0xff, 0xd8, 0x00, 0xe0], 'presque-jpeg')],
    [
      'une signature PNG altérée',
      bytesOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x00], 'IHDR'),
    ],
  ] as const)('ne reconnaît aucune image dans %s', (_case, bytes) => {
    expect(sniffImageType(bytes)).toBeNull();
  });
});
