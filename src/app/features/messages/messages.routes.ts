import type { Routes } from '@angular/router';
import { MessagesGateway } from './domain/messages.gateway';
import { HttpMessagesGateway } from './infra/http-messages.gateway';
import ConversationPage from './ui/conversation-page';
import ConversationsPage from './ui/conversations-page';
import NewConversationPage from './ui/new-conversation-page';

export const messagesRoutes: Routes = [
  {
    path: '',
    providers: [{ provide: MessagesGateway, useClass: HttpMessagesGateway }],
    children: [
      { path: '', component: ConversationsPage },
      { path: 'ecrire/:memberId', component: NewConversationPage },
      { path: ':id', component: ConversationPage },
    ],
  },
];
