import { Routes } from '@angular/router';
import CatalogPage from './features/recipes/ui/catalog-page';
import { requireSession } from './features/auth/require-session.guard';
import { requireAnonymous } from './features/auth/require-anonymous.guard';
import { requireAdmin } from './features/auth/require-admin.guard';

export const routes: Routes = [
  {
    path: '',
    component: CatalogPage,
    children: [
      {
        path: 'recettes/nouvelle',
        canActivate: [requireSession],
        loadComponent: () =>
          import('./components/add-recipe-modal/add-recipe-modal').then(
            (m) => m.AddRecipeModalComponent,
          ),
      },
    ],
  },
  {
    path: 'connexion',
    canActivate: [requireAnonymous],
    loadComponent: () => import('./features/auth/ui/sign-in-page'),
  },
  {
    path: 'connexion/second-facteur',
    canActivate: [requireAnonymous],
    loadComponent: () => import('./features/auth/ui/second-factor-page'),
  },
  {
    path: 'inscription',
    canActivate: [requireAnonymous],
    loadComponent: () => import('./features/auth/ui/sign-up-page'),
  },
  {
    path: 'mot-de-passe-oublie',
    canActivate: [requireAnonymous],
    loadComponent: () => import('./features/auth/ui/forgot-password-page'),
  },
  {
    path: 'reinitialiser-mot-de-passe',
    loadComponent: () => import('./features/auth/ui/reset-password-page'),
  },
  {
    path: 'compte',
    canActivate: [requireSession],
    loadComponent: () => import('./features/account/ui/account-page'),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'informations' },
      {
        path: 'informations',
        loadComponent: () => import('./features/account/ui/profile-info-page'),
      },
      {
        path: 'securite',
        loadComponent: () => import('./features/account/ui/security-page'),
      },
      {
        path: 'recettes',
        loadComponent: () => import('./features/account/ui/my-recipes-page'),
      },
      {
        path: 'favoris',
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
    loadComponent: () => import('./features/groups/ui/invitation-page'),
  },
  { path: '**', redirectTo: '' },
];
