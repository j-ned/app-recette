import type { UploadContentType, UploadPurpose } from '../../src/app/core/models/upload.model.js';
import type { UploadId } from './upload-store.js';

const FOLDER_OF = { recipe: 'recipes', avatar: 'avatars' } as const satisfies Record<
  UploadPurpose,
  string
>;

const EXTENSION_OF = { 'image/webp': 'webp', 'image/jpeg': 'jpg' } as const satisfies Record<
  UploadContentType,
  string
>;

export const tmpKey = (id: UploadId) => `tmp/${id}`;

export const finalKey = (purpose: UploadPurpose, id: UploadId, contentType: UploadContentType) =>
  `${FOLDER_OF[purpose]}/${id}.${EXTENSION_OF[contentType]}`;
