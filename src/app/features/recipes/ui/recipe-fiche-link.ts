import { Directive, computed, inject, input, output } from '@angular/core';
import { Router } from '@angular/router';

const opensElsewhere = (event: MouseEvent): boolean =>
  event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;

/**
 * Lien vers l'adresse d'une recette qui, sur un clic simple, ouvre sa fiche sur place : la page
 * courante (groupe, « Mes recettes », fiche) reste ouverte dessous. Ctrl, Cmd, Maj, Alt et le clic
 * du milieu laissent le navigateur ouvrir l'adresse ailleurs.
 */
@Directive({
  selector: 'a[appRecipeFicheLink]',
  host: { '[attr.href]': 'href()', '(click)': 'onClick($event)' },
})
export class RecipeFicheLink {
  readonly recipeId = input.required<string>({ alias: 'appRecipeFicheLink' });
  readonly openInPlace = output();

  private readonly router = inject(Router);

  protected readonly href = computed(() =>
    this.router.serializeUrl(this.router.createUrlTree(['/recettes', this.recipeId()])),
  );

  protected onClick(event: MouseEvent): void {
    if (opensElsewhere(event)) return;
    event.preventDefault();
    this.openInPlace.emit();
  }
}
