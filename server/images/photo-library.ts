import type {
  CreateUploadInput,
  UploadPurpose,
  UploadTicket,
} from '../../src/app/core/models/upload.model.js';
import type { UserId } from '../auth/auth-service.js';
import type { Clock } from '../rate-limit.js';
import { sniffImageType } from './image-format.js';
import { type ImageStorage, R2Failure, type StoredObject } from './image-storage.js';
import { classifyImageUrl, finalKey, hostedPhotoAt, parseFinalKey, tmpKey } from './photo-keys.js';
import {
  type StoredUpload,
  type UploadId,
  UploadIdSchema,
  type UploadStore,
} from './upload-store.js';

/** Le temps de remplir la fiche après l'envoi. */
const TICKET_LIFETIME_MS = 3 * 3_600_000;
const PRESIGNED_URL_LIFETIME_MS = 300_000;
const MAX_PENDING_PER_OWNER = 10;
/** Garde la demande d'autorisation courte quand beaucoup d'envois ont expiré d'un coup. */
const EXPIRED_PURGED_PER_TICKET = 100;
const MAX_PARALLEL_DELETES = 10;
/** Couvre l'en-tête le plus long reconnu par `sniffImageType`. */
const SNIFFED_PREFIX_BYTES = 16;

type IssueTicketResult =
  | { readonly kind: 'issued'; readonly ticket: UploadTicket }
  | { readonly kind: 'too-many-pending' };

type RefusalReason = 'not-found' | 'incomplete' | 'too-large' | 'type-mismatch' | 'not-an-image';

interface AttachedPhoto {
  readonly id: UploadId;
  readonly key: string;
  readonly publicUrl: string;
}

type AttachResult =
  | ({ readonly kind: 'attached' } & AttachedPhoto)
  | { readonly kind: 'rejected'; readonly reason: RefusalReason };

type HostedPhoto = NonNullable<ReturnType<typeof hostedPhotoAt>>;

type AttachImageUrlResult = AttachResult | { readonly kind: 'external' };

type DuplicateResult =
  | ({ readonly kind: 'attached' } & AttachedPhoto)
  | { readonly kind: 'kept' }
  | { readonly kind: 'unavailable' };

interface PhotoLibraryDeps {
  readonly storage: ImageStorage;
  readonly uploads: UploadStore;
  readonly clock: Clock;
  readonly publicBaseUrl: string;
}

export interface PhotoLibrary {
  issueTicket(ownerId: UserId, input: CreateUploadInput): Promise<IssueTicketResult>;
  /** Associe la photo envoyée pour cet usage, après vérification de l'objet reçu. */
  attach(ownerId: UserId, purpose: UploadPurpose, id: UploadId): Promise<AttachResult>;
  /**
   * Associe la photo désignée par une adresse hébergée, après vérification de l'objet envoyé ;
   * une adresse d'un autre site est rendue `external`, sans solliciter le stockage.
   */
  attachImageUrl(
    ownerId: UserId,
    purpose: UploadPurpose,
    url: string,
  ): Promise<AttachImageUrlResult>;
  /** Défait une association dont l'usage n'a pas pu être enregistré. */
  release(photo: AttachedPhoto): Promise<void>;
  /**
   * Copie la photo que le membre possède pour cet usage vers un nouvel objet inventorié à son nom ;
   * toute autre adresse est rendue `kept` sans solliciter le stockage : aucun chemin du membre ne
   * la supprime.
   */
  duplicate(ownerId: UserId, purpose: UploadPurpose, url: string): Promise<DuplicateResult>;
  /**
   * Supprime la photo hébergée que le membre n'utilise plus, seulement si elle lui appartient
   * pour cet usage. Une panne est signalée sans être relancée : l'écriture qui l'a remplacée a eu
   * lieu, et la ligne conservée la fait effacer au plus tard avec le compte.
   */
  discard(ownerId: UserId, purpose: UploadPurpose, url: string): Promise<void>;
  /**
   * Supprime tous les objets inventoriés du membre puis leurs lignes ; toute panne est relancée,
   * une nouvelle demande termine le travail.
   */
  eraseAllOf(ownerId: UserId): Promise<void>;
  /** Photo définitive à cette clé ; `null` sans lire le stockage si la clé n'en est pas une. */
  photoAt(key: string): Promise<StoredObject | null>;
  /** Adresse publique d'une clé définitive de photo de recette ; `null` pour toute autre clé. */
  recipePhotoUrlAt(key: string): string | null;
  /** Vrai pour toute adresse sous la base des photos, envoi temporaire ou adresse décorée compris. */
  isHosted(url: string): boolean;
}

const objectKeyOf = ({ id, status, purpose, contentType }: StoredUpload) =>
  status === 'pending' ? tmpKey(id) : finalKey(purpose, id, contentType);

/** Exécute `task` sur chaque élément, `limit` à la fois ; attend la fin de toutes avant d'échouer. */
async function forEachAtMost<T>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  const queue = items.values();
  let failed = false;
  const worker = async () => {
    for (const item of queue) {
      if (failed) return;
      try {
        await task(item);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  const outcomes = await Promise.allSettled(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  const errors = outcomes.flatMap((outcome): unknown[] =>
    outcome.status === 'rejected' ? [outcome.reason] : [],
  );
  if (errors.length > 0) throw new AggregateError(errors, 'Photos du compte non supprimées');
}

const rejected = (reason: RefusalReason) => ({ kind: 'rejected', reason }) as const;

export function createPhotoLibrary({
  storage,
  uploads,
  clock,
  publicBaseUrl,
}: PhotoLibraryDeps): PhotoLibrary {
  const refuse = async (id: UploadId, reason: RefusalReason) => {
    await storage.delete(tmpKey(id));
    await uploads.remove(id);
    return rejected(reason);
  };

  const attach = async (
    ownerId: UserId,
    purpose: UploadPurpose,
    id: UploadId,
  ): Promise<AttachResult> => {
    const now = new Date(clock.now());
    const ticket = (await uploads.listOwnedBy(ownerId)).find((upload) => upload.id === id);
    if (
      ticket?.purpose !== purpose ||
      ticket.status !== 'pending' ||
      ticket.expiresAt.getTime() <= now.getTime()
    ) {
      return rejected('not-found');
    }
    const source = tmpKey(id);
    const head = await storage.head(source);
    if (!head) return rejected('incomplete');
    if (head.size !== ticket.byteSize) return refuse(id, 'too-large');
    if (head.contentType !== ticket.contentType) return refuse(id, 'type-mismatch');
    const prefix = await storage.readPrefix(source, SNIFFED_PREFIX_BYTES, head.etag);
    if (prefix === 'changed') return refuse(id, 'not-found');
    if (!prefix) return rejected('incomplete');
    if (sniffImageType(prefix) !== ticket.contentType) return refuse(id, 'not-an-image');
    if (!(await uploads.claim({ id, ownerId, purpose, now }))) return rejected('not-found');

    const key = finalKey(purpose, id, ticket.contentType);
    const copied = await storage.copy({ from: source, to: key, ifMatch: head.etag });
    await storage.delete(source);
    if (copied !== 'copied') {
      await uploads.remove(id);
      return rejected('not-found');
    }
    // L'effacement du compte a pu retirer la ligne pendant la copie : l'objet écrit ensuite
    // survivrait hors inventaire, servi publiquement.
    if (!(await isInventoried(ownerId, id))) {
      await storage.delete(key);
      return rejected('not-found');
    }
    return { kind: 'attached', id, key, publicUrl: `${publicBaseUrl}/${key}` };
  };

  const isInventoried = async (ownerId: UserId, id: UploadId) =>
    (await uploads.listOwnedBy(ownerId)).some((upload) => upload.id === id);

  /** Ligne définitive du membre pour cette photo ; `undefined` s'il ne la possède pas. */
  const ownedUpload = async (ownerId: UserId, photo: HostedPhoto) =>
    (await uploads.listOwnedBy(ownerId)).find(
      (upload) =>
        upload.id === photo.id &&
        upload.purpose === photo.purpose &&
        upload.contentType === photo.contentType &&
        upload.status === 'attached',
    );

  const release = async ({ id, key }: AttachedPhoto) => {
    await storage.delete(key);
    await uploads.remove(id);
  };

  return {
    attach,
    release,

    async issueTicket(ownerId, { purpose, contentType, size }) {
      const now = new Date(clock.now());
      await uploads.purgeExpiredPending(now, EXPIRED_PURGED_PER_TICKET);
      if ((await uploads.countPending(ownerId, now)) >= MAX_PENDING_PER_OWNER) {
        return { kind: 'too-many-pending' };
      }
      const id = UploadIdSchema.parse(crypto.randomUUID());
      const { url } = await storage.presignPut({ key: tmpKey(id), contentType, byteSize: size });
      await uploads.create({
        id,
        ownerId,
        purpose,
        contentType,
        byteSize: size,
        createdAt: now,
        expiresAt: new Date(now.getTime() + TICKET_LIFETIME_MS),
      });
      return {
        kind: 'issued',
        ticket: {
          id,
          uploadUrl: url,
          headers: { 'content-type': contentType, 'if-none-match': '*' },
          publicUrl: `${publicBaseUrl}/${finalKey(purpose, id, contentType)}`,
          expiresAt: new Date(now.getTime() + PRESIGNED_URL_LIFETIME_MS).toISOString(),
        },
      };
    },

    attachImageUrl(ownerId, purpose, url) {
      const target = classifyImageUrl(url, publicBaseUrl);
      switch (target.kind) {
        case 'external':
          return Promise.resolve(target);
        case 'hosted-unknown':
          return Promise.resolve(rejected('not-found'));
        case 'hosted':
          return target.purpose === purpose
            ? attach(ownerId, purpose, target.id)
            : Promise.resolve(rejected('not-found'));
      }
    },

    async duplicate(ownerId, purpose, url) {
      const source = hostedPhotoAt(url, publicBaseUrl);
      const sourceUpload =
        source?.purpose === purpose ? await ownedUpload(ownerId, source) : undefined;
      if (!source || !sourceUpload) return { kind: 'kept' };
      const unavailable = () => {
        console.error('Photo à copier introuvable', { key: source.key });
        return { kind: 'unavailable' } as const;
      };
      const head = await storage.head(source.key);
      if (!head) return unavailable();
      const now = new Date(clock.now());
      const id = UploadIdSchema.parse(crypto.randomUUID());
      // La ligne précède l'objet : tout objet écrit est inventorié, donc effacé avec le compte.
      await uploads.create({
        id,
        ownerId,
        purpose,
        contentType: source.contentType,
        byteSize: sourceUpload.byteSize,
        createdAt: now,
        expiresAt: new Date(now.getTime() + TICKET_LIFETIME_MS),
      });
      if (!(await uploads.claim({ id, ownerId, purpose, now }))) {
        await uploads.remove(id);
        return unavailable();
      }
      const key = finalKey(purpose, id, source.contentType);
      const photo: AttachedPhoto = { id, key, publicUrl: `${publicBaseUrl}/${key}` };
      const outcome = await storage
        .copy({ from: source.key, to: photo.key, ifMatch: head.etag })
        .catch(async (error: unknown) => {
          try {
            await release(photo);
          } catch (releaseError) {
            throw new AggregateError([error, releaseError], 'Photo non copiée, ni libérée', {
              cause: releaseError,
            });
          }
          throw error;
        });
      if (outcome === 'copied' && (await isInventoried(ownerId, id))) {
        return { kind: 'attached', ...photo };
      }
      await release(photo);
      return unavailable();
    },

    async discard(ownerId, purpose, url) {
      const photo = hostedPhotoAt(url, publicBaseUrl);
      if (photo?.purpose !== purpose) return;
      const { key } = photo;
      try {
        if (!(await ownedUpload(ownerId, photo))) return;
        await storage.delete(key);
        await uploads.remove(photo.id);
      } catch (error) {
        const status = error instanceof R2Failure ? error.status : null;
        // Le nom seul : un message d'erreur peut porter un hôte ou une donnée interne.
        const name = error instanceof Error ? error.name : typeof error;
        console.error(
          'Photo retirée non supprimée',
          status === null ? { key, error: name } : { key, status },
        );
      }
    },

    async eraseAllOf(ownerId) {
      const owned = await uploads.listOwnedBy(ownerId);
      await forEachAtMost(owned, MAX_PARALLEL_DELETES, (upload) =>
        storage.delete(objectKeyOf(upload)),
      );
      await forEachAtMost(owned, MAX_PARALLEL_DELETES, ({ id }) => uploads.remove(id));
    },

    photoAt(key) {
      return parseFinalKey(key) ? storage.get(key) : Promise.resolve(null);
    },

    recipePhotoUrlAt(key) {
      return parseFinalKey(key)?.purpose === 'recipe' ? `${publicBaseUrl}/${key}` : null;
    },

    isHosted(url) {
      return classifyImageUrl(url, publicBaseUrl).kind !== 'external';
    },
  };
}
