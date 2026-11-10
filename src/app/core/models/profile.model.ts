interface UserProfile {
  readonly id: string;
  readonly name: string;
  readonly avatarEmoji: string;
  readonly avatarBg: string;
  readonly role: string;
}

export const DEFAULT_PROFILES = [
  {
    id: 'chef-family',
    name: 'Chef de Famille',
    avatarEmoji: '👨‍🍳',
    avatarBg: 'from-red-600 to-rose-700',
    role: 'Plats gourmands & tradition',
  },
  {
    id: 'patissier',
    name: 'Atelier Sucré',
    avatarEmoji: '🍰',
    avatarBg: 'from-amber-500 to-orange-600',
    role: 'Desserts & douceurs',
  },
  {
    id: 'express-runner',
    name: 'Cuisine Express',
    avatarEmoji: '⚡',
    avatarBg: 'from-emerald-500 to-teal-700',
    role: 'Moins de 20 min chrono',
  },
  {
    id: 'kids',
    name: 'Les Petits Chefs',
    avatarEmoji: '🍕',
    avatarBg: 'from-sky-500 to-indigo-600',
    role: 'Recettes fun & faciles',
  },
] as const satisfies readonly UserProfile[];

export type KnownProfile = (typeof DEFAULT_PROFILES)[number];
export type ProfileId = KnownProfile['id'];

export const DEFAULT_PROFILE: KnownProfile = DEFAULT_PROFILES[0];
