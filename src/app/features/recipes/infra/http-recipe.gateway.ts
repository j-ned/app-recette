import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, defer, map, of } from 'rxjs';
import { RecipeGateway } from '../domain/gateways/recipe.gateway';
import { CreateRecipeInput, Recipe } from '../domain/models/recipe.model';
import { INITIAL_RECIPES } from '../../../core/data/initial-recipes';

const STORAGE_KEY = 'recetteflix_custom_recipes_v1';
const FAVORITES_KEY = 'recetteflix_favorites_v1';

@Injectable({
  providedIn: 'root',
})
export class HttpRecipeGateway implements RecipeGateway {
  private readonly http = inject(HttpClient);

  getAll(): Observable<Recipe[]> {
    return this.http.get<Recipe[]>('/api/recipes').pipe(
      catchError(() => {
        // Fallback local si serveur API non démarré
        return of(this.loadLocalRecipes());
      }),
    );
  }

  getById(id: string): Observable<Recipe> {
    return this.http.get<Recipe>(`/api/recipes/${id}`).pipe(
      catchError(() => {
        const found = this.loadLocalRecipes().find((r) => r.id === id);
        if (!found) throw new Error('Recette non trouvée');
        return of(found);
      }),
    );
  }

  create(recipe: CreateRecipeInput): Observable<Recipe> {
    return this.http.post<Recipe>('/api/recipes', recipe).pipe(
      catchError(() => {
        const newRecipe: Recipe = {
          ...recipe,
          id: `recette-${Date.now()}`,
          createdAt: new Date().toISOString(),
          matchPercentage: recipe.matchPercentage ?? 98,
          isFavorite: recipe.isFavorite ?? false,
        };
        this.saveLocalCustom(newRecipe);
        return of(newRecipe);
      }),
    );
  }

  delete(id: string): Observable<void> {
    return this.http.delete<void>(`/api/recipes/${id}`).pipe(
      catchError(() => of(void 0)),
      map(() => {
        this.removeLocalCustom(id);
      }),
    );
  }

  toggleFavorite(id: string): Observable<Recipe> {
    return this.http.patch<Recipe>(`/api/recipes/${id}/favorite`, {}).pipe(
      catchError(() => {
        const list = this.loadLocalRecipes();
        const found = list.find((r) => r.id === id);
        if (!found) throw new Error('Recette introuvable');
        const updated = { ...found, isFavorite: !found.isFavorite };
        this.toggleLocalFavorite(id);
        return of(updated);
      }),
    );
  }

  importFromUrl(url: string): Observable<CreateRecipeInput> {
    return this.http.post<CreateRecipeInput>('/api/recipes/import-url', { url }).pipe(
      catchError((err) => {
        // Fallback démo si Marmiton poireaux
        if (url.includes('marmiton.org') && url.includes('poireaux')) {
          const sample: CreateRecipeInput = {
            title: 'Tarte aux poireaux et aux lardons',
            synopsis:
              'Recette Tarte aux poireaux et aux lardons rapide et facile : 6 personnes, 50 min de préparation.',
            category: 'Classiques & Terroir',
            imageUrl: 'https://assets.afcdn.com/recipe/20160325/58176_w1024h768c1cx2808cy1872.jpg',
            prepTimeMinutes: 25,
            cookTimeMinutes: 25,
            servings: 6,
            difficulty: 'Facile',
            tags: ['Marmiton', 'Tarte Salée', 'Poireaux', 'Lardons'],
            ingredients: [
              { name: 'Farine', amount: '250 g' },
              { name: 'Beurre', amount: '140 g' },
              { name: 'Eau', amount: '2 cuillères à soupe' },
              { name: 'Poireaux émincés', amount: '3 pièces' },
              { name: 'Lardons fumés', amount: '200 g' },
              { name: 'Crème fraîche épaisse', amount: '20 cl' },
              { name: 'Œufs entiers', amount: '3 pièces' },
              { name: 'Muscade râpée, sel & poivre', amount: '1 pincée' },
            ],
            steps: [
              {
                order: 1,
                title: 'Préchauffage',
                instruction: 'Préchauffer le four à 210°C (thermostat 7).',
              },
              {
                order: 2,
                title: 'Pâte brisée',
                instruction:
                  'Préparer la pâte brisée en mélangeant la farine, le beurre mou et un peu d’eau. Étaler dans un moule à tarte.',
              },
              {
                order: 3,
                title: 'Fondue de poireaux',
                instruction:
                  'Émincer les poireaux et les faire fondre doucement à la poêle avec une noisette de beurre pendant 15 minutes.',
              },
              {
                order: 4,
                title: 'Cuisson des lardons',
                instruction:
                  'Faire dorer les lardons à la poêle à sec puis les égoutter sur du papier absorbant.',
              },
              {
                order: 5,
                title: 'Appareil à quiche',
                instruction:
                  'Battre les œufs avec la crème fraîche, assaisonner de sel, poivre et d’une pointe de noix de muscade.',
              },
              {
                order: 6,
                title: 'Assemblage et cuisson',
                instruction:
                  'Déposer les poireaux et les lardons sur le fond de tarte, verser l’appareil et enfourner 25 à 30 minutes.',
              },
            ],
          };
          return of(sample);
        }
        throw new Error(err?.error?.message || 'Impossible d’extraire la recette depuis ce lien.');
      }),
    );
  }

  private loadLocalRecipes(): Recipe[] {
    try {
      const customRaw = localStorage.getItem(STORAGE_KEY);
      const custom: Recipe[] = customRaw ? JSON.parse(customRaw) : [];
      const favsRaw = localStorage.getItem(FAVORITES_KEY);
      const favSet = new Set<string>(favsRaw ? JSON.parse(favsRaw) : []);

      return [...custom, ...INITIAL_RECIPES].map((r) => ({
        ...r,
        isFavorite: favSet.has(r.id) || r.isFavorite,
      }));
    } catch {
      return [...INITIAL_RECIPES];
    }
  }

  private saveLocalCustom(recipe: Recipe): void {
    try {
      const customRaw = localStorage.getItem(STORAGE_KEY);
      const existing: Recipe[] = customRaw ? JSON.parse(customRaw) : [];
      localStorage.setItem(STORAGE_KEY, JSON.stringify([recipe, ...existing]));
    } catch {
      // ignore
    }
  }

  private removeLocalCustom(id: string): void {
    try {
      const customRaw = localStorage.getItem(STORAGE_KEY);
      const existing: Recipe[] = customRaw ? JSON.parse(customRaw) : [];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(existing.filter((r) => r.id !== id)));
    } catch {
      // ignore
    }
  }

  private toggleLocalFavorite(id: string): void {
    try {
      const favsRaw = localStorage.getItem(FAVORITES_KEY);
      const set = new Set<string>(favsRaw ? JSON.parse(favsRaw) : []);
      if (set.has(id)) {
        set.delete(id);
      } else {
        set.add(id);
      }
      localStorage.setItem(FAVORITES_KEY, JSON.stringify([...set]));
    } catch {
      // ignore
    }
  }
}
