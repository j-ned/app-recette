import type { Routes } from '@angular/router';
import { AdminAccountsGateway } from './domain/admin-accounts.gateway';
import { HttpAdminAccountsGateway } from './infra/http-admin-accounts.gateway';
import AdminPage from './ui/admin-page';
import { pageTitle } from '../../core/routing/page-title';

export const adminRoutes: Routes = [
  {
    path: '',
    title: pageTitle('Administration'),
    component: AdminPage,
    providers: [{ provide: AdminAccountsGateway, useClass: HttpAdminAccountsGateway }],
  },
];
