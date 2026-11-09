import type { Observable } from 'rxjs';
import type {
  CreateUploadInput,
  UploadAvailability,
  UploadTicket,
} from '../../../core/models/upload.model';

export type UploadProgress =
  { readonly kind: 'progress'; readonly ratio: number } | { readonly kind: 'sent' };

export abstract class ImageUploadGateway {
  abstract availability(): Observable<UploadAvailability>;
  abstract requestTicket(input: CreateUploadInput): Observable<UploadTicket>;
  abstract send(ticket: UploadTicket, blob: Blob): Observable<UploadProgress>;
}
