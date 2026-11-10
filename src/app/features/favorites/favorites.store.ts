import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { toggleId } from './domain/favorite-ids';
import { FavoritesGateway } from './domain/favorites.gateway';
import { LocalFavoritesStorage } from './infra/local-favorites.storage';
import { SessionStore } from '../auth/session.store';
import type { NoticeMessage } from '../../core/notifications/notice';
import { NotificationStore } from '../../core/notifications/notification-store';
import { failureNotice } from '../../core/http/failure-message';
import { SoundService } from '../../core/services/sound.service';

const MERGE_FAILED: NoticeMessage = {
  kind: 'warning',
  text: 'Vos favoris de cet appareil n’ont pas pu être ajoutés à votre compte. Ils restent enregistrés sur cet appareil.',
};

const VISITOR = 'anon';

export type FavoriteOutcome = 'added' | 'removed' | 'failed' | 'ignored';

interface Choice {
  readonly id: string;
  readonly favorite: boolean;
}

interface PendingWrite {
  readonly viewer: string;
  readonly favorite: boolean;
  readonly rollbackTo: boolean;
}

const withChoice = (ids: ReadonlySet<string>, { id, favorite }: Choice): ReadonlySet<string> =>
  ids.has(id) === favorite ? ids : toggleId(ids, id);

@Injectable({ providedIn: 'root' })
export class FavoritesStore {
  private readonly gateway = inject(FavoritesGateway);
  private readonly device = inject(LocalFavoritesStorage);
  private readonly session = inject(SessionStore);
  private readonly notifications = inject(NotificationStore);
  private readonly sound = inject(SoundService);

  private readonly current = signal<ReadonlySet<string>>(new Set());
  private writes: ReadonlyMap<string, PendingWrite> = new Map();
  private pendingRead: symbol | null = null;
  // Bascules acquittées pendant la lecture du compte : la réponse a pu être calculée avant elles.
  private acknowledged: readonly Choice[] = [];
  private readonly viewer = computed(() =>
    this.session.state().status === 'loading' ? null : this.session.viewerKey(),
  );

  readonly ids = this.current.asReadonly();

  private readonly followViewerEffect = effect(() => {
    const viewer = this.viewer();
    untracked(() => {
      this.follow(viewer);
    });
  });

  has(id: string): boolean {
    return this.current().has(id);
  }

  async toggle(id: string): Promise<FavoriteOutcome> {
    const viewer = this.viewer();
    if (viewer === null || this.writes.has(id)) return 'ignored';
    this.sound.playPop();
    const favorite = !this.current().has(id);
    const outcome = favorite ? 'added' : 'removed';
    this.current.update((ids) => withChoice(ids, { id, favorite }));
    if (viewer === VISITOR) {
      this.device.write(this.current());
      return outcome;
    }
    this.writes = new Map([...this.writes, [id, { viewer, favorite, rollbackTo: !favorite }]]);
    try {
      await firstValueFrom(favorite ? this.gateway.add(id) : this.gateway.remove(id), {
        defaultValue: undefined,
      });
      this.acknowledge({ id, favorite }, viewer);
      return outcome;
    } catch (cause) {
      this.rollBack(id, viewer);
      this.notifications.notify(failureNotice(cause));
      return 'failed';
    } finally {
      this.writes = new Map([...this.writes].filter(([pendingId]) => pendingId !== id));
    }
  }

  private acknowledge(choice: Choice, viewer: string): void {
    if (this.pendingRead !== null && this.viewer() === viewer) {
      this.acknowledged = [...this.acknowledged, choice];
    }
  }

  // Une session expirée a déjà remplacé la liste par celle de l'appareil : rien à annuler.
  private rollBack(id: string, viewer: string): void {
    const write = this.writes.get(id);
    if (write === undefined || this.viewer() !== viewer) return;
    this.current.update((ids) => withChoice(ids, { id, favorite: write.rollbackTo }));
  }

  private follow(viewer: string | null): void {
    this.pendingRead = null;
    this.acknowledged = [];
    if (viewer === null) return;
    const onDevice = this.device.read();
    this.current.set(onDevice);
    if (viewer === VISITOR) return;
    const read = Symbol(viewer);
    this.pendingRead = read;
    if (onDevice.size > 0) {
      void this.mergeDevice(read, viewer, onDevice);
    } else {
      void this.readAccount(read, viewer, this.gateway.list(), failureNotice);
    }
  }

  private async mergeDevice(
    read: symbol,
    viewer: string,
    onDevice: ReadonlySet<string>,
  ): Promise<void> {
    const merged = await this.readAccount(
      read,
      viewer,
      this.gateway.merge([...onDevice]),
      () => MERGE_FAILED,
    );
    if (merged) this.device.clear();
  }

  private async readAccount(
    read: symbol,
    viewer: string,
    request: Observable<readonly string[]>,
    noticeOf: (cause: unknown) => NoticeMessage,
  ): Promise<boolean> {
    try {
      const served = await firstValueFrom(request);
      this.adopt(read, viewer, served);
      return true;
    } catch (cause) {
      if (this.pendingRead === read) {
        this.pendingRead = null;
        this.acknowledged = [];
      }
      this.notifications.notify(noticeOf(cause));
      return false;
    }
  }

  private adopt(read: symbol, viewer: string, served: readonly string[]): void {
    if (this.pendingRead !== read) return;
    const confirmed = this.acknowledged.reduce(withChoice, new Set<string>(served));
    this.pendingRead = null;
    this.acknowledged = [];
    const ownWrites = [...this.writes].filter(([, write]) => write.viewer === viewer);
    this.writes = new Map(
      [...this.writes].map(([id, write]) =>
        write.viewer === viewer ? [id, { ...write, rollbackTo: confirmed.has(id) }] : [id, write],
      ),
    );
    this.current.set(
      ownWrites.reduce((ids, [id, { favorite }]) => withChoice(ids, { id, favorite }), confirmed),
    );
  }
}
