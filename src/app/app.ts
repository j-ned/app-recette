import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NavbarComponent } from './components/navbar/navbar';
import { RecipeDetailModalComponent } from './components/recipe-detail-modal/recipe-detail-modal';
import { CookingModeComponent } from './components/cooking-mode/cooking-mode';
import { AddRecipeModalComponent } from './components/add-recipe-modal/add-recipe-modal';

@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    NavbarComponent,
    RecipeDetailModalComponent,
    CookingModeComponent,
    AddRecipeModalComponent,
  ],
  templateUrl: './app.html',
})
export class App {}
