import { ApplicationRef, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { within } from '@testing-library/angular';
import { expect, vi } from 'vitest';
import { routes } from '../../../app.routes';
import { AuthGateway } from '../domain/auth.gateway';
import { HttpAuthGateway } from '../infra/http-auth.gateway';
import { SessionStore } from '../session.store';
import { RecipeGateway } from '../../recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../recipes/infra/http-recipe.gateway';
import { FavoritesGateway } from '../../favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from '../../favorites/infra/http-favorites.gateway';

export const GET_SESSION = { method: 'GET', url: '/api/auth/get-session' };

export type TestRequest = ReturnType<HttpTestingController['expectOne']>;
export type Reply = (req: TestRequest) => void;

export const refuse =
  (status: number, body: object | null, headers: Record<string, string> = {}): Reply =>
  (req) => {
    req.flush(body, { status, statusText: 'Refus', headers });
  };

export const networkFailure: Reply = (req) => {
  req.error(new ProgressEvent('error'));
};

export const tooManyAttempts = refuse(
  429,
  { type: 'about:blank', title: 'Trop de requêtes', status: 429 },
  { 'Retry-After': '30' },
);

export async function answerSession(
  httpMock: HttpTestingController,
  body: object | null,
): Promise<void> {
  const session = TestBed.inject(SessionStore);
  httpMock.expectOne(GET_SESSION).flush(body);
  await vi.waitFor(() => {
    expect(session.state().status).not.toBe('loading');
  });
}

export async function openAuthPage(url: string, providers: readonly Provider[] = []) {
  const page = await startAuthPage(url, providers);
  await page.settle();
  return page;
}

// Navigue sans attendre la stabilité : une page de repli peut laisser des requêtes en vol.
export async function startAuthPage(url: string, providers: readonly Provider[] = []) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: 'recettes/nouvelle', children: [] }, ...routes]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
      ...providers,
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const session = TestBed.inject(SessionStore);
  httpMock.expectOne(GET_SESSION).flush(null);
  await TestBed.inject(ApplicationRef).whenStable();

  const harness = await RouterTestingHarness.create();
  const navigation = await harness.navigateByUrl(url).then(
    () => 'arrivé',
    (error: unknown) => error,
  );

  const router = TestBed.inject(Router);
  const view = within(harness.fixture.nativeElement as HTMLElement);
  const settle = () => harness.fixture.whenStable();
  return { navigation, httpMock, session, router, view, settle };
}

export function describedBy(field: HTMLElement): string {
  const ids = (field.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
  return ids
    .map((id) => field.ownerDocument.getElementById(id)?.textContent.trim() ?? '')
    .join(' ');
}

export function pathOf(url: string): string {
  return new URL(url, 'http://app.test').pathname;
}
