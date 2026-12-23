import { Routes } from '@angular/router';
import { keepEntry } from './components/add-recipe-modal/keep-entry.guard';
import CatalogPage from './features/recipes/ui/catalog-page';
import { requireSession } from './features/auth/require-session.guard';
import { requireAnonymous } from './features/auth/require-anonymous.guard';
import { requireAdmin } from './features/auth/require-admin.guard';
import { HOME_TITLE, pageTitle } from './core/routing/page-title';
import { recipeRoute } from './features/recipes/ui/recipe-link';

export const routes: Routes = [
  {
    path: '',
    title: HOME_TITLE,
    component: CatalogPage,
    children: [
      {
        path: 'recettes/nouvelle',
        title: pageTitle('Créer une recette'),
        canActivate: [requireSession],
        canDeactivate: [keepEntry],
        loadComponent: () =>
          import('./components/add-recipe-modal/add-recipe-modal').then(
            (m) => m.AddRecipeModalComponent,
          ),
      },
      recipeRoute,
    ],
  },
  {
    path: 'connexion',
    title: pageTitle('Connexion'),
    canActivate: [requireAnonymous],
    loadComponent: () => import('./features/auth/ui/sign-in-page'),
  },
  {
    path: 'connexion/second-facteur',
    title: pageTitle('Vérification en deux étapes'),
    canActivate: [requireAnonymous],
    loadComponent: () => import('./features/auth/ui/second-factor-page'),
  },
  {
    path: 'inscription',
    title: pageTitle('Inscription'),
    canActivate: [requireAnonymous],
    loadComponent: () => import('./features/auth/ui/sign-up-page'),
  },
  {
    path: 'mot-de-passe-oublie',
    title: pageTitle('Mot de passe oublié'),
    canActivate: [requireAnonymous],
    loadComponent: () => import('./features/auth/ui/forgot-password-page'),
  },
  {
    path: 'reinitialiser-mot-de-passe',
    title: pageTitle('Nouveau mot de passe'),
    loadComponent: () => import('./features/auth/ui/reset-password-page'),
  },
  {
    path: 'compte',
    title: pageTitle('Mon compte'),
    canActivate: [requireSession],
    loadComponent: () => import('./features/account/ui/account-page'),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'informations' },
      {
        path: 'informations',
        title: pageTitle('Mes informations'),
        loadComponent: () => import('./features/account/ui/profile-info-page'),
      },
      {
        path: 'securite',
        title: pageTitle('Sécurité du compte'),
        loadComponent: () => import('./features/account/ui/security-page'),
      },
      {
        path: 'recettes',
        title: pageTitle('Mes recettes'),
        loadComponent: () => import('./features/account/ui/my-recipes-page'),
      },
      {
        path: 'favoris',
        title: pageTitle('Mes favoris'),
        loadComponent: () => import('./features/account/ui/my-favorites-page'),
      },
    ],
  },
  {
    path: 'admin',
    canMatch: [requireAdmin],
    loadChildren: () => import('./features/admin/admin.routes').then((m) => m.adminRoutes),
  },
  {
    path: 'groupes',
    canActivate: [requireSession],
    loadChildren: () => import('./features/groups/groups.routes').then((m) => m.groupsRoutes),
  },
  {
    path: 'messages',
    canActivate: [requireSession],
    loadChildren: () => import('./features/messages/messages.routes').then((m) => m.messagesRoutes),
  },
  {
    path: 'invitation',
    title: pageTitle('Invitation'),
    loadComponent: () => import('./features/groups/ui/invitation-page'),
  },
  {
    path: 'recette-introuvable',
    title: pageTitle('Recette introuvable'),
    loadComponent: () => import('./features/recipes/ui/unreached-recipe-page'),
  },
  {
    path: 'cgu',
    title: pageTitle('Conditions générales d’utilisation'),
    loadComponent: () => import('./features/legal/ui/terms-page'),
  },
  {
    path: 'confidentialite',
    title: pageTitle('Politique de confidentialité'),
    loadComponent: () => import('./features/legal/ui/privacy-page'),
  },
  {
    path: 'mentions-legales',
    title: pageTitle('Mentions légales'),
    loadComponent: () => import('./features/legal/ui/legal-notice-page'),
  },
  { path: '**', redirectTo: '' },
];
