import { Component, DestroyRef, effect, inject, input, untracked } from '@angular/core';
import { Location } from '@angular/common';
import { RedirectCommand, type ResolveFn, type Route, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { Recipe } from '../../../core/models/recipe.model';
import { RecipeService } from '../../../core/services/recipe.service';
import { NotificationStore } from '../../../core/notifications/notification-store';
import type { NoticeMessage } from '../../../core/notifications/notice';
import { failureNotice } from '../../../core/http/failure-message';
import { toAppError } from '../../../core/http/http-problem';
import { pageTitle } from '../../../core/routing/page-title';
import { SessionStore } from '../../auth/session.store';
import { RecipeGateway } from '../domain/gateways/recipe.gateway';
import { OPENED_FROM_CATALOGUE } from '../domain/recipe-link-state';

// Le serveur répond 404 aussi pour une recette de groupe invisible : on ne peut pas les distinguer.
const unreachedNotice = (cause: unknown, signedIn: boolean): NoticeMessage => {
  const { kind } = toAppError(cause);
  if (kind !== 'not-found' && kind !== 'invalid') return failureNotice(cause);
  return {
    kind: 'error',
    text: signedIn
      ? 'Recette introuvable.'
      : 'Recette introuvable. Si on vous l’a partagée, connectez-vous pour la voir.',
  };
};

export const recipeResolver: ResolveFn<Recipe> = async (route) => {
  const id = route.paramMap.get('id') ?? '';
  const known = inject(RecipeService)
    .recipes()
    .find((recipe) => recipe.id === id);
  if (known !== undefined) return known;

  const gateway = inject(RecipeGateway);
  const notifications = inject(NotificationStore);
  const session = inject(SessionStore);
  const router = inject(Router);
  try {
    return await firstValueFrom(gateway.getById(id));
  } catch (cause: unknown) {
    notifications.notify(unreachedNotice(cause, session.state().status === 'authenticated'));
    return new RedirectCommand(router.parseUrl('/'));
  }
};

const titleOf = (value: unknown): string | null =>
  typeof value === 'object' && value !== null && 'title' in value && typeof value.title === 'string'
    ? value.title
    : null;

// Lit la recette résolue par la route parente : ses résolveurs passent avant ceux de l'enfant.
export const recipeTitle: ResolveFn<string> = (route) =>
  pageTitle(titleOf(route.data['recipe']) ?? 'Recette');

/**
 * Tient la fiche (modale globale) et l'adresse `/recettes/:id` d'accord : l'adresse ouvre la
 * fiche, fermer la fiche quitte l'adresse, une autre recette ouverte depuis la fiche la remplace.
 */
@Component({
  selector: 'app-recipe-link',
  template: '',
})
export class RecipeLink {
  readonly recipe = input.required<Recipe>();

  private readonly recipes = inject(RecipeService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  // Ouverte depuis une carte, l'entrée précédente de l'historique est le catalogue : y revenir rend
  // la page quittée, défilement compris. Sinon (lien reçu), revenir quitterait le site.
  private readonly openedFromCatalogue =
    this.router.currentNavigation()?.extras.state?.[OPENED_FROM_CATALOGUE] === true;
  // La fiche a affiché la recette de l'adresse : une fiche vide signifie désormais « fermée ».
  private shown = false;

  private readonly openRoutedRecipeEffect = effect(() => {
    const routed = this.recipe();
    untracked(() => {
      this.recipes.openRecipeDetail(routed);
    });
  });

  private readonly followFicheEffect = effect(() => {
    const open = this.recipes.selectedRecipe();
    untracked(() => {
      this.follow(open);
    });
  });

  constructor() {
    // Quitter l'adresse (« Précédent ») ferme la fiche qu'elle avait ouverte.
    inject(DestroyRef).onDestroy(() => {
      if (this.recipes.selectedRecipe()?.id === this.recipe().id) {
        this.recipes.closeRecipeDetail();
      }
    });
  }

  private follow(open: Recipe | null): void {
    if (open === null) {
      if (this.shown) this.leave();
      return;
    }
    if (open.id === this.recipe().id) {
      this.shown = true;
    } else if (this.shown) {
      void this.router.navigate(['/recettes', open.id], {
        replaceUrl: true,
        state: { [OPENED_FROM_CATALOGUE]: this.openedFromCatalogue },
      });
    }
  }

  private leave(): void {
    if (this.openedFromCatalogue) {
      this.location.back();
      return;
    }
    void this.router.navigateByUrl('/', { replaceUrl: true });
  }
}

/**
 * `/recettes/:id`, enfant du catalogue. Le titre est porté par l'enfant : il lit la recette déjà
 * résolue par le parent.
 */
export const recipeRoute: Route = {
  path: 'recettes/:id',
  resolve: { recipe: recipeResolver },
  children: [{ path: '', title: recipeTitle, component: RecipeLink }],
};
