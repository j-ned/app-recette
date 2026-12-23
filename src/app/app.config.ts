import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import {
  provideRouter,
  withComponentInputBinding,
  withNavigationErrorHandler,
  withRouterConfig,
} from '@angular/router';
import { routes } from './app.routes';
import { reloadOnMissingChunk } from './core/routing/missing-chunk-reload';
import { RecipeGateway } from './features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from './features/recipes/infra/http-recipe.gateway';
import { AuthGateway } from './features/auth/domain/auth.gateway';
import { HttpAuthGateway } from './features/auth/infra/http-auth.gateway';
import { sessionExpiredInterceptor } from './features/auth/infra/session-expired.interceptor';
import { SignInWelcome } from './features/auth/sign-in-welcome';
import { FavoritesGateway } from './features/favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from './features/favorites/infra/http-favorites.gateway';
import { AccountGateway } from './features/account/domain/account.gateway';
import { HttpAccountGateway } from './features/account/infra/http-account.gateway';
import { SecurityGateway } from './features/account/domain/security.gateway';
import { HttpSecurityGateway } from './features/account/infra/http-security.gateway';
import { TwoFactorGateway } from './features/account/domain/two-factor.gateway';
import { HttpTwoFactorGateway } from './features/account/infra/http-two-factor.gateway';
import { ImageUploadGateway } from './features/uploads/domain/image-upload.gateway';
import { HttpImageUploadGateway } from './features/uploads/infra/http-image-upload.gateway';
import { ImageEncoder } from './features/uploads/domain/image-encoder';
import { CanvasImageEncoder } from './features/uploads/infra/canvas-image-encoder';
import { VotesGateway } from './features/recipe-feedback/domain/votes.gateway';
import { HttpVotesGateway } from './features/recipe-feedback/infra/http-votes.gateway';
import { CommentsGateway } from './features/recipe-feedback/domain/comments.gateway';
import { HttpCommentsGateway } from './features/recipe-feedback/infra/http-comments.gateway';
import { UnreadMessagesGateway } from './features/messages/domain/unread-messages.gateway';
import { HttpUnreadMessagesGateway } from './features/messages/infra/http-unread-messages.gateway';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withNavigationErrorHandler(reloadOnMissingChunk),
      // Refuser de quitter une page après un « retour » laisse l'historique du navigateur intact.
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
    // FetchBackend refuse le suivi de progression d'un envoi : la barre de dépôt de photo l'exige.
    provideHttpClient(withInterceptors([sessionExpiredInterceptor]), withXhr()),
    { provide: RecipeGateway, useClass: HttpRecipeGateway },
    { provide: AuthGateway, useClass: HttpAuthGateway },
    { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
    { provide: AccountGateway, useClass: HttpAccountGateway },
    { provide: SecurityGateway, useClass: HttpSecurityGateway },
    { provide: TwoFactorGateway, useClass: HttpTwoFactorGateway },
    { provide: ImageUploadGateway, useClass: HttpImageUploadGateway },
    { provide: ImageEncoder, useClass: CanvasImageEncoder },
    { provide: VotesGateway, useClass: HttpVotesGateway },
    { provide: CommentsGateway, useClass: HttpCommentsGateway },
    { provide: UnreadMessagesGateway, useClass: HttpUnreadMessagesGateway },
    provideAppInitializer(() => {
      inject(SignInWelcome).start();
    }),
  ],
};
