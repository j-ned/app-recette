import { Observable } from 'rxjs';
import { CreateRecipeInput, Recipe } from '../models/recipe.model';

export abstract class RecipeGateway {
  abstract getAll(): Observable<Recipe[]>;
  abstract getById(id: string): Observable<Recipe>;
  abstract create(recipe: CreateRecipeInput): Observable<Recipe>;
  abstract delete(id: string): Observable<void>;
  abstract toggleFavorite(id: string): Observable<Recipe>;
  abstract importFromUrl(url: string): Observable<CreateRecipeInput>;
}
