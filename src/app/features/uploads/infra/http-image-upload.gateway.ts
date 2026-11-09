import { Injectable, inject } from '@angular/core';
import { HttpClient, type HttpEvent, HttpEventType, HttpHeaders } from '@angular/common/http';
import { type Observable, filter, map } from 'rxjs';
import {
  type CreateUploadInput,
  type UploadAvailability,
  UploadAvailabilitySchema,
  type UploadTicket,
  UploadTicketSchema,
} from '../../../core/models/upload.model';
import type { ImageUploadGateway, UploadProgress } from '../domain/image-upload.gateway';

const toProgress = (event: HttpEvent<unknown>): UploadProgress | null => {
  switch (event.type) {
    case HttpEventType.UploadProgress:
      return { kind: 'progress', ratio: event.total ? event.loaded / event.total : 0 };
    case HttpEventType.Response:
      return { kind: 'sent' };
    default:
      return null;
  }
};

@Injectable()
export class HttpImageUploadGateway implements ImageUploadGateway {
  private readonly http = inject(HttpClient);

  availability(): Observable<UploadAvailability> {
    return this.http
      .get<unknown>('/api/uploads/availability')
      .pipe(map((body) => UploadAvailabilitySchema.parse(body)));
  }

  requestTicket(input: CreateUploadInput): Observable<UploadTicket> {
    return this.http
      .post<unknown>('/api/uploads', input)
      .pipe(map((body) => UploadTicketSchema.parse(body)));
  }

  send(ticket: UploadTicket, blob: Blob): Observable<UploadProgress> {
    return this.http
      .put(ticket.uploadUrl, blob, {
        headers: new HttpHeaders(ticket.headers),
        withCredentials: false,
        reportUploadProgress: true,
        observe: 'events',
        responseType: 'text',
      })
      .pipe(
        map(toProgress),
        filter((progress) => progress !== null),
      );
  }
}
