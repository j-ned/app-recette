import { Observable } from 'rxjs';

export abstract class FavoritesGateway {
  abstract list(): Observable<readonly string[]>;
  abstract add(id: string): Observable<void>;
  abstract remove(id: string): Observable<void>;
  abstract merge(ids: readonly string[]): Observable<readonly string[]>;
}
