export type RecipeIngredient = {
  name: string;
  amount: string;
  category?: string;
};

export type RecipeStep = {
  order: number;
  title?: string;
  instruction: string;
  tip?: string;
};

export type RecipeCategory =
  | 'Tendances'
  | 'Express (<20m)'
  | 'Classiques & Terroir'
  | 'Saveurs du Monde'
  | 'Desserts & Douceurs'
  | 'Végétarien';

export type RecipeDifficulty = 'Facile' | 'Moyen' | 'Difficile';

export type Recipe = {
  id: string;
  title: string;
  synopsis: string;
  category: RecipeCategory;
  imageUrl: string;
  bannerUrl?: string;
  prepTimeMinutes: number;
  cookTimeMinutes: number;
  servings: number;
  difficulty: RecipeDifficulty;
  matchPercentage: number;
  tags: string[];
  caloriesPerServing?: number;
  isFavorite: boolean;
  ingredients: RecipeIngredient[];
  steps: RecipeStep[];
  createdAt: string;
};

export type CreateRecipeInput = Omit<
  Recipe,
  'id' | 'createdAt' | 'matchPercentage' | 'isFavorite'
> & {
  matchPercentage?: number;
  isFavorite?: boolean;
};
