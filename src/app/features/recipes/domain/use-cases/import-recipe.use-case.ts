import { Observable, throwError } from 'rxjs';
import { CreateRecipeInput } from '../models/recipe.model';
import { RecipeGateway } from '../gateways/recipe.gateway';

export class ImportRecipeUseCase {
  constructor(private readonly gateway: RecipeGateway) {}

  execute(url: string): Observable<CreateRecipeInput> {
    const trimmed = url?.trim();
    if (!trimmed || !trimmed.startsWith('http')) {
      return throwError(() => new Error('URL invalide : doit commencer par http:// ou https://'));
    }
    return this.gateway.importFromUrl(trimmed);
  }
}
