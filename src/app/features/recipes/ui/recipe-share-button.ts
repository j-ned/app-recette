import {
  Component,
  type ElementRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router } from '@angular/router';
import type { Recipe } from '../../../core/models/recipe.model';
import { copyText } from '../../../core/browser/clipboard';
import { canShareNatively, shareLink } from '../../../core/browser/share-link';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { Icon } from '../../../shared/ui/icon/icon';
import type { IconName } from '../../../shared/ui/icon/icon-sprite.generated';
import { type ShareTargetId, isShareable, shareNotice, shareTargets } from '../domain/recipe-share';

const TARGET_ICONS = {
  whatsapp: 'whatsapp-logo',
  facebook: 'facebook-logo',
  pinterest: 'pinterest-logo',
  email: 'envelope-simple',
} as const satisfies Record<ShareTargetId, IconName>;

let nextMenuId = 0;

/**
 * Partage l'adresse de la recette, construite depuis son identifiant : la fiche peut être ouverte hors
 * catalogue. Feuille de partage du système quand elle existe (surtout mobile), sinon un menu de
 * liens vers les plateformes et la copie.
 */
@Component({
  selector: 'app-recipe-share-button',
  imports: [Icon],
  host: {
    class: 'relative',
    '(keydown.escape)': 'closeMenu($event)',
    '(document:click)': 'closeMenuFrom($event)',
  },
  template: `
    @if (shareable()) {
      <div #wrapper>
        <button
          #button
          type="button"
          (click)="share()"
          aria-label="Partager la recette"
          title="Partager la recette"
          [attr.aria-expanded]="native ? null : menuOpen()"
          [attr.aria-controls]="native ? null : menuId"
          class="w-10 h-10 rounded-full border border-zinc-500 bg-zinc-800/80 hover:bg-zinc-700 text-white flex items-center justify-center transition-transform hover:scale-110 active:scale-95 cursor-pointer"
        >
          <app-icon name="share-network" class="w-5 h-5" />
        </button>

        @if (menuOpen()) {
          <div
            [id]="menuId"
            role="group"
            [attr.aria-label]="'Partager « ' + recipe().title + ' »'"
            class="absolute left-0 top-12 z-50 w-56 rounded-xl border border-zinc-700 bg-zinc-900 p-1.5 shadow-2xl"
          >
            @for (target of targets(); track target.id) {
              <a
                [href]="target.href"
                [attr.target]="target.id === 'email' ? null : '_blank'"
                [attr.rel]="target.id === 'email' ? null : 'noopener noreferrer'"
                (click)="menuOpen.set(false)"
                class="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-zinc-100 hover:bg-zinc-800 focus-visible:bg-zinc-800"
              >
                <app-icon [name]="icons[target.id]" class="h-5 w-5 text-zinc-400" />
                {{ target.label }}
              </a>
            }
            <button
              type="button"
              (click)="copy()"
              class="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-zinc-100 hover:bg-zinc-800 focus-visible:bg-zinc-800 cursor-pointer"
            >
              <app-icon name="link" class="h-5 w-5 text-zinc-400" />
              Copier le lien
            </button>
          </div>
        }
      </div>
    }
  `,
})
export class RecipeShareButton {
  readonly recipe = input.required<Recipe>();

  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly notifications = inject(NotificationStore);
  private readonly wrapper = viewChild<ElementRef<HTMLElement>>('wrapper');
  private readonly button = viewChild<ElementRef<HTMLButtonElement>>('button');

  protected readonly native = canShareNatively();
  protected readonly menuId = `menu-partage-${nextMenuId++}`;
  protected readonly icons = TARGET_ICONS;
  protected readonly menuOpen = signal(false);
  protected readonly shareable = computed(() => isShareable(this.recipe()));
  private readonly url = computed(() => {
    const path = this.router.serializeUrl(
      this.router.createUrlTree(['/recettes', this.recipe().id]),
    );
    return new URL(path, this.document.baseURI).href;
  });
  protected readonly targets = computed(() => shareTargets(this.recipe(), this.url()));

  protected async share(): Promise<void> {
    if (!this.native) {
      this.menuOpen.update((open) => !open);
      return;
    }
    const recipe = this.recipe();
    const url = this.url();
    this.notify(shareNotice(await shareLink({ title: recipe.title, url }), recipe, url));
  }

  protected async copy(): Promise<void> {
    this.menuOpen.set(false);
    const url = this.url();
    this.notify(shareNotice((await copyText(url)) ? 'copied' : 'failed', this.recipe(), url));
  }

  /** Échap ne ferme que le menu : sans l'arrêter ici, il remonterait jusqu'à la fiche et la fermerait. */
  protected closeMenu(event: Event): void {
    if (!this.menuOpen()) return;
    event.stopPropagation();
    this.menuOpen.set(false);
    this.button()?.nativeElement.focus();
  }

  protected closeMenuFrom(event: MouseEvent): void {
    const wrapper = this.wrapper()?.nativeElement;
    if (event.target instanceof Node && wrapper?.contains(event.target) === true) return;
    this.menuOpen.set(false);
  }

  private notify(notice: ReturnType<typeof shareNotice>): void {
    if (notice !== null) this.notifications.notify(notice);
  }
}
