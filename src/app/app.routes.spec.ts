import { routes } from './app.routes';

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
