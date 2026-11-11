import { aRecipe } from './recipe.builder';

export const ACTIVE_PROFILE_KEY = 'recetteflix_active_profile_v1';

export const storeActiveProfile = (id: string): void => {
  localStorage.setItem(ACTIVE_PROFILE_KEY, JSON.stringify({ id }));
};

export const storedProfileId = (): unknown => {
  const raw = localStorage.getItem(ACTIVE_PROFILE_KEY);
  if (raw === null) return null;
  const parsed: unknown = JSON.parse(raw);
  return typeof parsed === 'object' && parsed !== null && 'id' in parsed ? parsed.id : undefined;
};

const BANNER = 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=1600';

export const BURGER = aRecipe({
  id: 'burger',
  title: 'Smash burger',
  category: 'Tendances',
  prepTimeMinutes: 15,
  cookTimeMinutes: 10,
  difficulty: 'Moyen',
  matchPercentage: 99,
  bannerUrl: BANNER,
  tags: ['Fait maison'],
});
export const CACIO = aRecipe({
  id: 'cacio',
  title: 'Cacio e pepe',
  category: 'Express (<20m)',
  prepTimeMinutes: 5,
  cookTimeMinutes: 10,
  difficulty: 'Facile',
  matchPercentage: 96,
  bannerUrl: BANNER,
  tags: ['Rapide'],
});
export const TATIN = aRecipe({
  id: 'tatin',
  title: 'Tarte Tatin',
  category: 'Desserts & Douceurs',
  prepTimeMinutes: 20,
  cookTimeMinutes: 40,
  difficulty: 'Moyen',
  matchPercentage: 90,
  bannerUrl: BANNER,
  tags: ['Fait maison'],
});
export const MOUSSE = aRecipe({
  id: 'mousse',
  title: 'Mousse au chocolat',
  category: 'Desserts & Douceurs',
  prepTimeMinutes: 15,
  cookTimeMinutes: 0,
  difficulty: 'Moyen',
  matchPercentage: 85,
  tags: ['Rapide'],
});
export const BOEUF = aRecipe({
  id: 'boeuf',
  title: 'Bœuf bourguignon',
  category: 'Classiques & Terroir',
  prepTimeMinutes: 30,
  cookTimeMinutes: 180,
  difficulty: 'Difficile',
  matchPercentage: 97,
  bannerUrl: BANNER,
  tags: ['Rapide'],
});
export const CURRY = aRecipe({
  id: 'curry',
  title: 'Curry vert',
  category: 'Végétarien',
  prepTimeMinutes: 15,
  cookTimeMinutes: 25,
  difficulty: 'Facile',
  matchPercentage: 88,
  tags: ['Fait maison'],
});

export const PROFILE_CATALOGUE = [BURGER, CACIO, TATIN, MOUSSE, BOEUF, CURRY] as const;

export const PROFILE_CATALOGUE_FAVORITES = [MOUSSE.id, CURRY.id, BOEUF.id] as const;
