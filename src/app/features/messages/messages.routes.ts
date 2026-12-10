import type { Routes } from '@angular/router';
import { MessagesGateway } from './domain/messages.gateway';
import { HttpMessagesGateway } from './infra/http-messages.gateway';
import ConversationPage from './ui/conversation-page';
import ConversationsPage from './ui/conversations-page';
import NewConversationPage from './ui/new-conversation-page';
import { pageTitle } from '../../core/routing/page-title';

export const messagesRoutes: Routes = [
  {
    path: '',
    providers: [{ provide: MessagesGateway, useClass: HttpMessagesGateway }],
    children: [
      { path: '', title: pageTitle('Messages'), component: ConversationsPage },
      {
        path: 'ecrire/:memberId',
        title: pageTitle('Nouveau message'),
        component: NewConversationPage,
      },
      { path: ':id', title: pageTitle('Conversation'), component: ConversationPage },
    ],
  },
];
