import type { Routes } from '@angular/router';
import { GroupsGateway } from './domain/groups.gateway';
import { HttpGroupsGateway } from './infra/http-groups.gateway';
import GroupPage from './ui/group-page';
import GroupsPage from './ui/groups-page';

export const groupsRoutes: Routes = [
  {
    path: '',
    providers: [{ provide: GroupsGateway, useClass: HttpGroupsGateway }],
    children: [
      { path: '', component: GroupsPage },
      { path: ':id', component: GroupPage },
    ],
  },
];
