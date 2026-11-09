import type { UploadContentType, UploadPurpose } from '../../src/app/core/models/upload.model.js';
import { type UploadId, UploadIdSchema } from './upload-store.js';

const FOLDER_OF = { recipe: 'recipes', avatar: 'avatars' } as const satisfies Record<
  UploadPurpose,
  string
>;

const EXTENSION_OF = { 'image/webp': 'webp', 'image/jpeg': 'jpg' } as const satisfies Record<
  UploadContentType,
  string
>;

const PURPOSE_OF_FOLDER = { recipes: 'recipe', avatars: 'avatar' } as const satisfies Record<
  (typeof FOLDER_OF)[UploadPurpose],
  UploadPurpose
>;

const CONTENT_TYPE_OF_EXTENSION = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
} as const satisfies Record<(typeof EXTENSION_OF)[UploadContentType], UploadContentType>;

// Minuscules seules : les clés sont tirées par `crypto.randomUUID`, une autre casse n'existe pas.
const FINAL_KEY =
  /^(recipes|avatars)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(webp|jpg)$/;

interface FinalKeyParts {
  readonly purpose: UploadPurpose;
  readonly id: UploadId;
  readonly contentType: UploadContentType;
}

type HostedPhoto = FinalKeyParts & { readonly key: string };

type HostedLocation =
  | { readonly kind: 'external' }
  | { readonly kind: 'hosted'; readonly photo: HostedPhoto }
  | { readonly kind: 'hosted-unknown' };

type ImageUrlKind =
  | { readonly kind: 'external' }
  | { readonly kind: 'hosted'; readonly purpose: UploadPurpose; readonly id: UploadId }
  | { readonly kind: 'hosted-unknown' };

export const tmpKey = (id: UploadId) => `tmp/${id}`;

export const finalKey = (purpose: UploadPurpose, id: UploadId, contentType: UploadContentType) =>
  `${FOLDER_OF[purpose]}/${id}.${EXTENSION_OF[contentType]}`;

/** Décompose une clé définitive (`recipes|avatars/<uuid>.webp|jpg`) ; `null` pour toute autre. */
export function parseFinalKey(key: string): FinalKeyParts | null {
  const [, folder, rawId, extension] = FINAL_KEY.exec(key) ?? [];
  if (folder !== 'recipes' && folder !== 'avatars') return null;
  if (extension !== 'webp' && extension !== 'jpg') return null;
  const id = UploadIdSchema.safeParse(rawId);
  if (!id.success) return null;
  return {
    purpose: PURPOSE_OF_FOLDER[folder],
    id: id.data,
    contentType: CONTENT_TYPE_OF_EXTENSION[extension],
  };
}

/**
 * Compare l'adresse analysée (origine normalisée, chemin résolu) à la base publique :
 * un préfixe textuel laisserait passer `<base>.evil.example` ou `<base>@evil.example`.
 */
function locateUnderBase(url: string, base: string): HostedLocation {
  if (!URL.canParse(url)) return { kind: 'external' };
  const target = new URL(url);
  const root = new URL(base);
  const basePath = root.pathname.replace(/\/$/, '');
  if (target.origin !== root.origin || !target.pathname.startsWith(`${basePath}/`)) {
    return { kind: 'external' };
  }
  const decorated =
    target.search !== '' || target.hash !== '' || target.username !== '' || target.password !== '';
  const photo = decorated ? null : finalPhotoAt(target.pathname.slice(basePath.length + 1));
  return photo ? { kind: 'hosted', photo } : { kind: 'hosted-unknown' };
}

const finalPhotoAt = (key: string): HostedPhoto | null => {
  const parts = parseFinalKey(key);
  return parts ? { ...parts, key } : null;
};

export function classifyImageUrl(url: string, base: string): ImageUrlKind {
  const location = locateUnderBase(url, base);
  return location.kind === 'hosted'
    ? { kind: 'hosted', purpose: location.photo.purpose, id: location.photo.id }
    : location;
}

/** Photo définitive désignée par une adresse hébergée valide ; `null` pour toute autre. */
export function hostedPhotoAt(url: string, base: string): HostedPhoto | null {
  const location = locateUnderBase(url, base);
  return location.kind === 'hosted' ? location.photo : null;
}
