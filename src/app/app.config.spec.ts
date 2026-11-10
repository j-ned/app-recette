import { TestBed } from '@angular/core/testing';
import { FetchBackend, HttpBackend, HttpXhrBackend } from '@angular/common/http';
import { appConfig } from './app.config';

describe('appConfig — transport HTTP', () => {
  // Seul le backend XHR sait suivre la progression d'un envoi ; FetchBackend lève NG02824.
  it('envoie les requêtes par XHR pour pouvoir suivre la progression du dépôt d’une photo', () => {
    TestBed.configureTestingModule({ providers: [...appConfig.providers] });

    const backend = TestBed.inject(HttpBackend);

    expect(backend).toBeInstanceOf(HttpXhrBackend);
    expect(backend).not.toBeInstanceOf(FetchBackend);
  });
});
