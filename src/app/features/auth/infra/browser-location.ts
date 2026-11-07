import { DOCUMENT, InjectionToken, inject } from '@angular/core';

export interface BrowserLocation {
  assign(url: string): void;
}

export const BrowserLocation = new InjectionToken<BrowserLocation>('BrowserLocation', {
  providedIn: 'root',
  factory: () => {
    const document = inject(DOCUMENT);
    return {
      assign: (url) => {
        document.location.assign(url);
      },
    };
  },
});
