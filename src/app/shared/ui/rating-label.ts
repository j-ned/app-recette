import type { RecipeRating } from '../../core/models/recipe-rating.model';

export type RatingLabel = Readonly<{
  kind: RecipeRating['kind'];
  text: string;
  hint: string | null;
}>;

export const ratingLabel = (rating: RecipeRating): RatingLabel => {
  switch (rating.kind) {
    case 'new':
      return { kind: 'new', text: 'Nouveau', hint: 'pas encore assez de votes' };
    case 'rated':
      return { kind: 'rated', text: `${String(rating.percent)}% Recommandé`, hint: null };
  }
};
