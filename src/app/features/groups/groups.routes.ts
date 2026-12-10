import type { Routes } from '@angular/router';
import { GroupsGateway } from './domain/groups.gateway';
import { HttpGroupsGateway } from './infra/http-groups.gateway';
import GroupPage from './ui/group-page';
import GroupsPage from './ui/groups-page';
import { pageTitle } from '../../core/routing/page-title';

export const groupsRoutes: Routes = [
  {
    path: '',
    providers: [{ provide: GroupsGateway, useClass: HttpGroupsGateway }],
    children: [
      { path: '', title: pageTitle('Mes groupes'), component: GroupsPage },
      { path: ':id', title: pageTitle('Groupe'), component: GroupPage },
    ],
  },
];
