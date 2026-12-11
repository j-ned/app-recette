import type { Route, Routes } from '@angular/router';
import { routes } from './app.routes';
import { adminRoutes } from './features/admin/admin.routes';
import { groupsRoutes } from './features/groups/groups.routes';
import { messagesRoutes } from './features/messages/messages.routes';

const rendersAPage = (route: Route): boolean =>
  route.component !== undefined || route.loadComponent !== undefined;

const titles = (tree: Routes, parent = ''): { path: string; title: Route['title'] }[] =>
  tree.flatMap((route) => {
    const path = `${parent}/${route.path ?? ''}`;
    const own = rendersAPage(route) ? [{ path, title: route.title }] : [];
    return [...own, ...titles(route.children ?? [], path)];
  });

describe('Routes — titre de page', () => {
  it.each([
    ['principales', routes],
    ['d’administration', adminRoutes],
    ['des groupes', groupsRoutes],
    ['des messages', messagesRoutes],
  ])('donne un titre à chaque page des routes %s', (_name, tree) => {
    // Un titre calculé (ResolveFn, ex. la fiche d'une recette) est vérifié par le test de sa page.
    const untitled = titles(tree)
      .filter(({ title }) =>
        typeof title === 'function' ? false : typeof title !== 'string' || title.trim() === '',
      )
      .map(({ path }) => path);

    expect(untitled).toEqual([]);
  });

  it('ne donne pas deux fois le même titre', () => {
    const all = [routes, adminRoutes, groupsRoutes, messagesRoutes]
      .flatMap((tree) => titles(tree))
      .map(({ title }) => title);

    expect(all).toEqual([...new Set(all)]);
  });
});
