import { Routes } from '@angular/router';
import CatalogPage from './features/recipes/ui/catalog-page';

export const routes: Routes = [
  { path: '', component: CatalogPage },
  { path: 'connexion', loadComponent: () => import('./features/auth/ui/sign-in-page') },
  { path: '**', redirectTo: '' },
];
