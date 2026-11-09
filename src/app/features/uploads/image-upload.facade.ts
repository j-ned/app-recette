import { DestroyRef, Injectable, type Signal, computed, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import {
  EMPTY,
  type Observable,
  Subject,
  catchError,
  from,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import { UPLOAD_LIMITS, type UploadPurpose } from '../../core/models/upload.model';
import { type EncodedImage, ImageEncoder } from './domain/image-encoder';
import { ImageUploadGateway, type UploadProgress } from './domain/image-upload.gateway';
import { QUALITY_STEPS } from './domain/image-sizing';
import {
  INITIAL_UPLOAD,
  type UploadEvent,
  type UploadFailure,
  type UploadState,
  nextUploadState,
} from './domain/upload-state';

interface Choice {
  readonly file: File;
  readonly purpose: UploadPurpose;
}

type Prepared =
  | { readonly kind: 'encoded'; readonly image: EncodedImage }
  | { readonly kind: 'failed'; readonly reason: UploadFailure };

const transferFailure = (error: unknown): UploadFailure => {
  if (!(error instanceof HttpErrorResponse)) return { kind: 'rejected' };
  if (error.status === 0) return { kind: 'network' };
  if (error.status === 503) return { kind: 'unavailable' };
  return { kind: 'rejected' };
};

@Injectable()
export class ImageUploadFacade {
  private readonly gateway = inject(ImageUploadGateway);
  private readonly encoder = inject(ImageEncoder);
  private readonly current = signal<UploadState>(INITIAL_UPLOAD);
  private readonly choices = new Subject<Choice | null>();
  private readonly sent = new Subject<{ readonly uploadId: string; readonly publicUrl: string }>();

  readonly state = this.current.asReadonly();
  readonly uploaded = this.sent.asObservable();

  constructor() {
    this.choices
      .pipe(
        switchMap((choice) => (choice === null ? EMPTY : this.upload(choice))),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.apply(event);
      });
    inject(DestroyRef).onDestroy(() => {
      this.releasePreview();
    });
  }

  // Requête liée au contexte d'injection de l'appelant : elle s'annule avec lui, pas avec la facade.
  availability(): Signal<boolean | undefined> {
    const answer = rxResource({ stream: () => this.gateway.availability() });
    return computed(() => {
      if (answer.error() !== undefined) return false;
      return answer.hasValue() ? answer.value().enabled : undefined;
    });
  }

  choose(file: File, purpose: UploadPurpose): void {
    this.releasePreview();
    this.apply({ type: 'chosen' });
    this.choices.next({ file, purpose });
  }

  reset(): void {
    this.choices.next(null);
    this.releasePreview();
    this.apply({ type: 'reset' });
  }

  private apply(event: UploadEvent): void {
    const previous = this.current();
    const state = nextUploadState(previous, event);
    this.current.set(state);
    if (state !== previous && state.status === 'ready') {
      this.sent.next({ uploadId: state.uploadId, publicUrl: state.publicUrl });
    }
  }

  private releasePreview(): void {
    const state = this.current();
    if (state.status === 'ready') URL.revokeObjectURL(state.previewUrl);
  }

  private upload(choice: Choice): Observable<UploadEvent> {
    return from(this.prepare(choice)).pipe(
      switchMap((prepared) =>
        prepared.kind === 'failed'
          ? of<UploadEvent>({ type: 'failed', reason: prepared.reason })
          : this.transfer(choice.purpose, prepared.image),
      ),
    );
  }

  private async prepare({ file, purpose }: Choice): Promise<Prepared> {
    const { maxBytes, edge } = UPLOAD_LIMITS[purpose];
    const fit = purpose === 'avatar' ? 'square' : 'within';
    let bytes = 0;
    try {
      for (const quality of QUALITY_STEPS) {
        const image = await this.encoder.encode(file, { fit, edge, quality });
        if (image.blob.size <= maxBytes) return { kind: 'encoded', image };
        bytes = image.blob.size;
      }
    } catch {
      return { kind: 'failed', reason: { kind: 'unreadable' } };
    }
    return { kind: 'failed', reason: { kind: 'too-large', bytes, maxBytes } };
  }

  private transfer(purpose: UploadPurpose, image: EncodedImage): Observable<UploadEvent> {
    const { blob, contentType } = image;
    return this.gateway.requestTicket({ purpose, contentType, size: blob.size }).pipe(
      switchMap((ticket) =>
        this.gateway.send(ticket, blob).pipe(
          startWith<UploadProgress>({ kind: 'progress', ratio: 0 }),
          map((progress): UploadEvent =>
            progress.kind === 'progress'
              ? { type: 'progress', ratio: progress.ratio }
              : {
                  type: 'sent',
                  uploadId: ticket.id,
                  publicUrl: ticket.publicUrl,
                  previewUrl: URL.createObjectURL(blob),
                  bytes: blob.size,
                },
          ),
        ),
      ),
      catchError((error: unknown) =>
        of<UploadEvent>({ type: 'failed', reason: transferFailure(error) }),
      ),
    );
  }
}
