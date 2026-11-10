import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, from, switchMap, take } from 'rxjs';
import { NotificationStore } from '../../core/notifications/notification-store';
import { SIGN_IN_MARKER, hasSignInMarker } from './domain/sign-in-marker';
import { signedInNotice } from './domain/signed-in-notice';
import { SessionStore } from './session.store';

@Injectable({ providedIn: 'root' })
export class SignInWelcome {
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);
  private readonly notifications = inject(NotificationStore);
  private readonly destroyRef = inject(DestroyRef);

  start(): void {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        take(1),
        filter((arrival) => hasSignInMarker(arrival.urlAfterRedirects)),
        switchMap(() => from(this.welcome())),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  private async welcome(): Promise<void> {
    await this.session.whenKnown();
    const user = this.session.user();
    if (user !== null) this.notifications.notify(signedInNotice(user.name));
    await this.router.navigate([], {
      queryParams: { [SIGN_IN_MARKER.name]: null },
      queryParamsHandling: 'merge',
      preserveFragment: true,
      replaceUrl: true,
    });
  }
}
