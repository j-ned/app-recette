import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';

const AUTHORIZATION = 'https://accounts.google.com/o/oauth2/v2/auth';

const withDocumentDouble = () => {
  const documentAssign = vi.fn<(url: string) => void>();
  TestBed.configureTestingModule({
    providers: [{ provide: DOCUMENT, useValue: { location: { assign: documentAssign } } }],
  });
  return documentAssign;
};

describe('BrowserLocation par défaut', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('emmène le document injecté vers l’adresse demandée', async () => {
    const { BrowserLocation } = await import('./browser-location');
    const documentAssign = withDocumentDouble();

    TestBed.inject(BrowserLocation).assign(AUTHORIZATION);

    expect(documentAssign).toHaveBeenCalledExactlyOnceWith(AUTHORIZATION);
  });

  it('se charge sans toucher à window', async () => {
    vi.resetModules();
    vi.stubGlobal('window', undefined);
    const { BrowserLocation } = await import('./browser-location');
    vi.unstubAllGlobals();
    const documentAssign = withDocumentDouble();

    TestBed.inject(BrowserLocation).assign(AUTHORIZATION);

    expect(documentAssign).toHaveBeenCalledExactlyOnceWith(AUTHORIZATION);
  });
});
