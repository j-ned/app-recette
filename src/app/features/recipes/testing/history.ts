import type { SpyLocation } from '@angular/common/testing';
import { NavigationEnd, type Router } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';

export const goBack = async (router: Router, location: SpyLocation): Promise<void> => {
  const arrived = firstValueFrom(router.events.pipe(filter((e) => e instanceof NavigationEnd)));
  location.back();
  await arrived;
};
