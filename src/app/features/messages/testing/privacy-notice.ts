import { within } from '@testing-library/angular';
import { normalized } from '../../groups/testing/group-page.harness';

export const PRIVACY_NOTICE =
  'Vos messages sont privés : seuls vous et votre correspondant pouvez les lire. Ils sont conservés un an puis effacés automatiquement, et supprimés avec votre compte. L’administration du site n’y a pas accès depuis l’application. Ils ne sont pas chiffrés de bout en bout : la personne qui exploite le site peut techniquement y accéder en base.';

// L'élément le plus profond qui porte le texte entier : le découpage en balises reste libre.
const carriesNotice = (_: string, element: Element | null): boolean =>
  element !== null &&
  normalized(element) === PRIVACY_NOTICE &&
  Array.from(element.children).every((child) => normalized(child) !== PRIVACY_NOTICE);

export const privacyNoticeIn = (region: HTMLElement): HTMLElement =>
  within(region).getByText(carriesNotice);

export const queryPrivacyNoticeIn = (region: HTMLElement): HTMLElement | null =>
  within(region).queryByText(carriesNotice);
