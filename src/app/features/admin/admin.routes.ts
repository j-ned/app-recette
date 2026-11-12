import type { Routes } from '@angular/router';
import { AdminAccountsGateway } from './domain/admin-accounts.gateway';
import { HttpAdminAccountsGateway } from './infra/http-admin-accounts.gateway';
import AdminPage from './ui/admin-page';

export const adminRoutes: Routes = [
  {
    path: '',
    component: AdminPage,
    providers: [{ provide: AdminAccountsGateway, useClass: HttpAdminAccountsGateway }],
  },
];
