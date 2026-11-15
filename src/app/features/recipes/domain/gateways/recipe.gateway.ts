import { Observable } from 'rxjs';
import { CreateRecipeInput, NewRecipeRequest, Recipe } from '../models/recipe.model';

export abstract class RecipeGateway {
  abstract getAll(): Observable<Recipe[]>;
  abstract getById(id: string): Observable<Recipe>;
  abstract create(request: NewRecipeRequest): Observable<Recipe>;
  abstract delete(id: string): Observable<void>;
  abstract importFromUrl(url: string): Observable<CreateRecipeInput>;
}
