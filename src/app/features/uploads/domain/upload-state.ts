export type UploadFailure =
  | { readonly kind: 'too-large'; readonly bytes: number; readonly maxBytes: number }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'network' };

interface UploadedPhoto {
  readonly uploadId: string;
  readonly publicUrl: string;
  readonly previewUrl: string;
  readonly bytes: number;
}

export type UploadState =
  | { readonly status: 'idle' }
  | { readonly status: 'preparing' }
  | { readonly status: 'uploading'; readonly ratio: number }
  | ({ readonly status: 'ready' } & UploadedPhoto)
  | { readonly status: 'failed'; readonly reason: UploadFailure };

export type UploadEvent =
  | { readonly type: 'chosen' }
  | { readonly type: 'progress'; readonly ratio: number }
  | ({ readonly type: 'sent' } & UploadedPhoto)
  | { readonly type: 'failed'; readonly reason: UploadFailure }
  | { readonly type: 'reset' };

export const INITIAL_UPLOAD: UploadState = { status: 'idle' };

const isInFlight = (state: UploadState): boolean =>
  state.status === 'preparing' || state.status === 'uploading';

export function nextUploadState(state: UploadState, event: UploadEvent): UploadState {
  switch (event.type) {
    case 'chosen':
      return { status: 'preparing' };
    case 'reset':
      return INITIAL_UPLOAD;
    case 'progress':
      return isInFlight(state) ? { status: 'uploading', ratio: event.ratio } : state;
    case 'sent': {
      if (state.status !== 'uploading') return state;
      const { uploadId, publicUrl, previewUrl, bytes } = event;
      return { status: 'ready', uploadId, publicUrl, previewUrl, bytes };
    }
    case 'failed':
      return isInFlight(state) ? { status: 'failed', reason: event.reason } : state;
  }
}

const kilobytes = (bytes: number): string => String(Math.round(bytes / 1024));

export function uploadFailureMessage(reason: UploadFailure): string {
  switch (reason.kind) {
    case 'too-large':
      return `Photo trop lourde : ${kilobytes(reason.bytes)} Ko après optimisation, la limite est de ${kilobytes(reason.maxBytes)} Ko.`;
    case 'unreadable':
      return 'Format de photo illisible. Choisissez une image JPEG, PNG ou WebP.';
    case 'unavailable':
      return 'L’envoi de photo est indisponible, collez une URL.';
    case 'rejected':
      return 'La photo a été refusée. Réessayez avec une autre image.';
    case 'network':
      return 'L’envoi de la photo a échoué. Vérifiez votre réseau et réessayez.';
  }
}
