import { Component } from '@angular/core';
import { FocusOnArrival } from './focus-on-arrival';

@Component({
  selector: 'app-security-page',
  imports: [FocusOnArrival],
  template: `
    <section aria-labelledby="security-title">
      <h2
        id="security-title"
        appFocusOnArrival
        class="text-xl font-bold text-white focus:outline-none"
      >
        Sécurité
      </h2>
    </section>
  `,
})
export default class SecurityPage {}
