import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { type Observable, firstValueFrom } from 'rxjs';
import { failureMessage } from '../../../core/http/failure-message';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { Avatar } from '../../../shared/ui/avatar';
import { SessionStore } from '../../auth/session.store';
import { PhotoUploadField } from '../../uploads/ui/photo-upload-field';
import { AccountGateway } from '../domain/account.gateway';

@Component({
  selector: 'app-avatar-section',
  imports: [Avatar, PhotoUploadField],
  host: { class: 'block' },
  template: `
    <section aria-labelledby="avatar-title" class="space-y-4 border-b border-white/10 pb-6">
      <h3
        #title
        id="avatar-title"
        tabindex="-1"
        class="text-sm font-semibold text-white focus:outline-none"
      >
        Photo de profil
      </h3>
      <div class="flex items-center gap-4">
        <app-avatar
          [image]="image()"
          [name]="name()"
          alt="Photo de profil actuelle"
          class="size-20 text-2xl ring-1 ring-white/15"
        />
        @if (image() !== null) {
          <button
            type="button"
            (click)="remove()"
            [attr.aria-busy]="removing()"
            class="rounded-lg bg-zinc-800 px-3 py-2 text-sm font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Retirer ma photo
          </button>
        }
      </div>
      @if (failure(); as message) {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          {{ message }}
        </p>
      }
      <app-photo-upload-field
        purpose="avatar"
        label="Envoyer une photo de profil"
        unavailableMessage="L’envoi de photo est indisponible pour le moment."
        (uploaded)="save($event.uploadId)"
      />
    </section>
  `,
})
export class AvatarSection {
  private readonly session = inject(SessionStore);
  private readonly gateway = inject(AccountGateway);
  private readonly notifications = inject(NotificationStore);

  protected readonly image = computed(() => this.session.user()?.image ?? null);
  protected readonly name = computed(() => this.session.user()?.name ?? '');
  protected readonly failure = signal<string | null>(null);
  protected readonly removing = signal(false);
  private readonly uploadField = viewChild.required(PhotoUploadField);
  private readonly title = viewChild.required<ElementRef<HTMLHeadingElement>>('title');

  protected async save(uploadId: string): Promise<void> {
    if (await this.apply(this.gateway.setAvatar(uploadId), 'Photo de profil mise à jour.')) {
      this.uploadField().reset();
    }
  }

  protected async remove(): Promise<void> {
    if (this.removing()) return;
    this.removing.set(true);
    try {
      // Le bouton disparaît avec la photo : le focus irait sinon au document.
      if (await this.apply(this.gateway.removeAvatar(), 'Photo de profil retirée.')) {
        if (!this.uploadField().focus()) this.title().nativeElement.focus();
      }
    } finally {
      this.removing.set(false);
    }
  }

  private async apply(request: Observable<void>, done: string): Promise<boolean> {
    this.failure.set(null);
    try {
      await firstValueFrom(request, { defaultValue: undefined });
    } catch (cause) {
      this.failure.set(failureMessage(cause));
      return false;
    }
    await this.session.refresh();
    this.notifications.notify({ kind: 'success', text: done });
    return true;
  }
}
