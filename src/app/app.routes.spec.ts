import { routes } from './app.routes';
import { requireSession } from './features/auth/require-session.guard';

describe('routes de l’application — espace d’administration', () => {
  const adminRoute = () => routes.find((route) => route.path === 'admin');

  it('charge l’espace à la demande, derrière une garde de correspondance', () => {
    const admin = adminRoute();

    expect(typeof admin?.loadChildren).toBe('function');
    expect(admin?.component).toBeUndefined();
    expect(admin?.loadComponent).toBeUndefined();
    expect(admin?.canMatch).toHaveLength(1);
  });

  it('déclare l’espace avant la route de repli', () => {
    const admin = adminRoute();

    expect(admin).toBeDefined();
    expect(routes.indexOf(admin ?? {})).toBeLessThan(
      routes.findIndex((route) => route.path === '**'),
    );
  });
});

describe('routes de l’application — groupes', () => {
  const groupsRoute = () => routes.find((route) => route.path === 'groupes');

  it('charge les groupes à la demande, derrière la garde de session', () => {
    const groups = groupsRoute();

    expect(typeof groups?.loadChildren).toBe('function');
    expect(groups?.component).toBeUndefined();
    expect(groups?.loadComponent).toBeUndefined();
    expect(groups?.canActivate).toEqual([requireSession]);
  });

  it('déclare les groupes avant la route de repli', () => {
    const groups = groupsRoute();

    expect(groups).toBeDefined();
    expect(routes.indexOf(groups ?? {})).toBeLessThan(
      routes.findIndex((route) => route.path === '**'),
    );
  });
});

describe('routes de l’application — messagerie', () => {
  const messagesRoute = () => routes.find((route) => route.path === 'messages');

  it('charge la messagerie à la demande, derrière la garde de session', () => {
    const messages = messagesRoute();

    expect(typeof messages?.loadChildren).toBe('function');
    expect(messages?.component).toBeUndefined();
    expect(messages?.loadComponent).toBeUndefined();
    expect(messages?.canActivate).toEqual([requireSession]);
  });

  it('déclare la messagerie avant la route de repli', () => {
    const messages = messagesRoute();

    expect(messages).toBeDefined();
    expect(routes.indexOf(messages ?? {})).toBeLessThan(
      routes.findIndex((route) => route.path === '**'),
    );
  });
});

describe('routes de l’application — invitation', () => {
  const invitationRoute = () => routes.find((route) => route.path === 'invitation');

  it('charge la page d’invitation à la demande, sans garde, pour qu’un visiteur la lise', () => {
    const invitation = invitationRoute();

    expect(typeof invitation?.loadComponent).toBe('function');
    expect(invitation?.component).toBeUndefined();
    expect(invitation?.loadChildren).toBeUndefined();
    expect([invitation?.canActivate, invitation?.canMatch]).toEqual([undefined, undefined]);
  });

  it('déclare l’invitation avant la route de repli', () => {
    const invitation = invitationRoute();

    expect(invitation).toBeDefined();
    expect(routes.indexOf(invitation ?? {})).toBeLessThan(
      routes.findIndex((route) => route.path === '**'),
    );
  });
});

describe('routes de l’application — fenêtre d’ajout', () => {
  const studioRoute = () =>
    routes
      .find((route) => route.path === '')
      ?.children?.find((child) => child.path === 'recettes/nouvelle');

  it('charge la fenêtre d’ajout à la demande, derrière la garde de session', () => {
    const studio = studioRoute();

    expect(typeof studio?.loadComponent).toBe('function');
    expect(studio?.component).toBeUndefined();
    expect(studio?.loadChildren).toBeUndefined();
    expect(studio?.canActivate).toEqual([requireSession]);
  });
});
