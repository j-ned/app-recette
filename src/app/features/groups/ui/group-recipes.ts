import {
  Component,
  type ElementRef,
  Injector,
  afterNextRender,
  inject,
  input,
  viewChildren,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { HiddenNotice } from '../../../shared/ui/hidden-notice';
import { RecipeFicheLink } from '../../recipes/ui/recipe-fiche-link';
import { GroupRecipesFacade } from '../group-recipes.facade';
import { SECONDARY_BUTTON_CLASS } from './secondary-button';
import { PhotoSrcsetPipe, ResizedPhotoPipe } from '../../../shared/images/photo-variants';

@Component({
  selector: 'app-group-recipes',
  imports: [HiddenNotice, RecipeFicheLink, RouterLink, ResizedPhotoPipe, PhotoSrcsetPipe],
  host: {
    role: 'region',
    'aria-labelledby': 'group-recipes-title',
    class: 'block space-y-3',
  },
  template: `
    <h2
      id="group-recipes-title"
      tabindex="-1"
      class="text-xl font-bold text-white focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      Recettes du groupe
    </h2>
    <p role="status" class="text-sm text-zinc-400">
      @if (recipes.state() === 'loading') {
        Chargement des recettes…
      }
    </p>
    @switch (recipes.state()) {
      @case ('failed') {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          Les recettes du groupe n’ont pas pu être chargées.
        </p>
        <button type="button" (click)="recipes.retry()" [class]="secondaryClass">Réessayer</button>
      }
      @case ('empty') {
        <p class="text-zinc-300">Aucune recette n’est encore partagée avec ce groupe.</p>
      }
      @case ('ready') {
        <ul role="list" class="grid gap-3 sm:grid-cols-2">
          @for (card of recipes.cards(); track card.id) {
            <li
              class="relative flex items-center gap-3 rounded-xl border border-white/10 bg-zinc-900/60 p-3"
            >
              <img
                [src]="card.imageUrl | resizedPhoto"
                [attr.srcset]="card.imageUrl | photoSrcset"
                sizes="64px"
                alt=""
                loading="lazy"
                class="size-16 shrink-0 rounded-md object-cover"
              />
              <div class="flex min-w-0 flex-col gap-1">
                <a
                  #open
                  [appRecipeFicheLink]="card.id"
                  (openInPlace)="recipes.open(card.id)"
                  class="cursor-pointer text-left font-semibold break-words text-white after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-white"
                >
                  {{ card.title }}
                </a>
                <p class="flex flex-wrap items-center gap-2 text-sm text-zinc-400">
                  <span>{{ card.category }}</span>
                  <span>{{ card.minutesLabel }}</span>
                  @if (card.hidden) {
                    <app-hidden-notice variant="badge" />
                  }
                </p>
              </div>
            </li>
          }
        </ul>
        @if (recipes.hasMore()) {
          <p id="group-recipes-count" class="text-sm text-zinc-400">
            {{ recipes.cards().length }} recettes affichées
          </p>
          <button
            type="button"
            aria-describedby="group-recipes-count"
            (click)="more()"
            [class]="secondaryClass"
          >
            Afficher plus de recettes
          </button>
        }
      }
    }
    @if (recipes.state() === 'ready' || recipes.state() === 'empty') {
      <a
        routerLink="/recettes/nouvelle"
        [queryParams]="{ groupe: groupId(), depuis: 'groupe' }"
        class="inline-block"
        [class]="secondaryClass"
      >
        Ajouter une recette
      </a>
    }
  `,
})
export class GroupRecipes {
  readonly groupId = input.required<string>();
  readonly revision = input.required<number>();

  protected readonly recipes = new GroupRecipesFacade(this.groupId, this.revision);
  protected readonly secondaryClass = SECONDARY_BUTTON_CLASS;

  private readonly openButtons = viewChildren<ElementRef<HTMLAnchorElement>>('open');
  private readonly injector = inject(Injector);

  protected async more(): Promise<void> {
    const firstAdded = this.recipes.cards().length;
    if (!(await this.recipes.loadMore())) return;
    afterNextRender(() => this.openButtons()[firstAdded]?.nativeElement.focus(), {
      injector: this.injector,
    });
  }
}
