import { type Observable, of, throwError } from 'rxjs';
import type { UploadAvailability, UploadTicket } from '../../../core/models/upload.model';
import { ImageUploadGateway, type UploadProgress } from '../domain/image-upload.gateway';

// Pour les écrans qui montrent le champ photo sans l'exercer : disponibilité immédiate, aucun envoi.
export class StubImageUploadGateway extends ImageUploadGateway {
  override availability(): Observable<UploadAvailability> {
    return of({ enabled: true });
  }

  override requestTicket(): Observable<UploadTicket> {
    return throwError(() => new Error('envoi de photo non prévu par ce test'));
  }

  override send(): Observable<UploadProgress> {
    return throwError(() => new Error('envoi de photo non prévu par ce test'));
  }
}
