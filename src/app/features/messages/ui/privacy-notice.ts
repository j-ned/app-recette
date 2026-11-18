import { Component } from '@angular/core';

@Component({
  selector: 'app-privacy-notice',
  host: { class: 'block text-sm text-zinc-300' },
  template: `Vos messages sont privés : seuls vous et votre correspondant pouvez les lire. Ils sont
  conservés un an puis effacés automatiquement, et supprimés avec votre compte. L’administration du
  site n’y a pas accès depuis l’application. Ils ne sont pas chiffrés de bout en bout : la personne
  qui exploite le site peut techniquement y accéder en base.`,
})
export class PrivacyNotice {}
