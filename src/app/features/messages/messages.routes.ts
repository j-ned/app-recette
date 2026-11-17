import type { Routes } from '@angular/router';
import { MessagesGateway } from './domain/messages.gateway';
import { HttpMessagesGateway } from './infra/http-messages.gateway';
import ConversationsPage from './ui/conversations-page';

export const messagesRoutes: Routes = [
  {
    path: '',
    providers: [{ provide: MessagesGateway, useClass: HttpMessagesGateway }],
    children: [{ path: '', component: ConversationsPage }],
  },
];
