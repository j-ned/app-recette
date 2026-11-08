import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { RecipeGateway } from './features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from './features/recipes/infra/http-recipe.gateway';
import { AuthGateway } from './features/auth/domain/auth.gateway';
import { HttpAuthGateway } from './features/auth/infra/http-auth.gateway';
import { sessionExpiredInterceptor } from './features/auth/infra/session-expired.interceptor';
import { FavoritesGateway } from './features/favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from './features/favorites/infra/http-favorites.gateway';
import { AccountGateway } from './features/account/domain/account.gateway';
import { HttpAccountGateway } from './features/account/infra/http-account.gateway';
import { SecurityGateway } from './features/account/domain/security.gateway';
import { HttpSecurityGateway } from './features/account/infra/http-security.gateway';
import { TwoFactorGateway } from './features/account/domain/two-factor.gateway';
import { HttpTwoFactorGateway } from './features/account/infra/http-two-factor.gateway';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withInterceptors([sessionExpiredInterceptor])),
    { provide: RecipeGateway, useClass: HttpRecipeGateway },
    { provide: AuthGateway, useClass: HttpAuthGateway },
    { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
    { provide: AccountGateway, useClass: HttpAccountGateway },
    { provide: SecurityGateway, useClass: HttpSecurityGateway },
    { provide: TwoFactorGateway, useClass: HttpTwoFactorGateway },
  ],
};
