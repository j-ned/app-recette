import { Component } from '@angular/core';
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
export class App {}
