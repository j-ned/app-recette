import { Component, ElementRef, viewChild } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NavbarComponent } from './components/navbar/navbar';
import { RecipeDetailModalComponent } from './components/recipe-detail-modal/recipe-detail-modal';
import { CookingModeComponent } from './components/cooking-mode/cooking-mode';
import { ConfirmDialog } from './shared/ui/dialog/confirm-dialog';
import { ToastStack } from './shared/ui/toasts/toast-stack';
import { SiteFooter } from './components/site-footer/site-footer';

@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    NavbarComponent,
    RecipeDetailModalComponent,
    CookingModeComponent,
    ToastStack,
    ConfirmDialog,
    SiteFooter,
  ],
  templateUrl: './app.html',
})
export class App {
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');

  /** `<base href="/">` ferait naviguer `#contenu` vers `/#contenu` : le focus est posé à la main. */
  protected skipToContent(event: Event): void {
    event.preventDefault();
    this.content().nativeElement.focus();
  }
}
