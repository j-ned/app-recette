import { Routes } from '@angular/router';
import CatalogPage from './features/recipes/ui/catalog-page';

export const routes: Routes = [
  { path: '', component: CatalogPage },
  { path: 'connexion', loadComponent: () => import('./features/auth/ui/sign-in-page') },
  { path: 'inscription', loadComponent: () => import('./features/auth/ui/sign-up-page') },
  {
    path: 'mot-de-passe-oublie',
    loadComponent: () => import('./features/auth/ui/forgot-password-page'),
  },
  {
    path: 'reinitialiser-mot-de-passe',
    loadComponent: () => import('./features/auth/ui/reset-password-page'),
  },
  { path: '**', redirectTo: '' },
];
