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
