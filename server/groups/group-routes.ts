import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { CreateGroupSchema } from '../../src/app/core/models/group.model.js';
import type { AuthService } from '../auth/auth-service.js';
import { requireUser } from '../auth/session.js';
import { problem } from '../problem.js';
import type { Clock } from '../rate-limit.js';
import { validate } from '../validate.js';
import { GroupIdSchema, type GroupStore } from './group-store.js';
import { toGroupDetailView } from './group-view.js';

interface GroupRoutesDeps {
  readonly auth: AuthService;
  readonly groups: GroupStore;
  readonly clock: Clock;
  readonly groupCreateLimit: MiddlewareHandler;
}

/** Même réponse pour un groupe inconnu, un non-membre et un identifiant mal formé : rien ne fuit. */
const notFound = (c: Context) => problem(c, { title: 'Ressource introuvable', status: 404 });

export function groupRoutes({ auth, groups, clock, groupCreateLimit }: GroupRoutesDeps) {
  const signedIn = requireUser(auth);

  return new Hono()
    .get('/groups', signedIn, async (c) => {
      c.header('cache-control', 'no-store');
      return c.json(await groups.listFor(c.var.viewer.id));
    })
    .post('/groups', groupCreateLimit, signedIn, validate('json', CreateGroupSchema), async (c) => {
      const { viewer } = c.var;
      const outcome = await groups.create(
        { id: viewer.id, name: viewer.name },
        c.req.valid('json'),
        new Date(clock.now()),
      );
      switch (outcome.kind) {
        case 'quota-reached':
          return problem(c, {
            title: 'Nombre maximal de groupes atteint',
            status: 409,
            code: 'GROUP_QUOTA_REACHED',
          });
        case 'created':
          return c.json(toGroupDetailView(outcome.group, viewer.id), 201);
      }
    })
    .get('/groups/:id', signedIn, async (c) => {
      c.header('cache-control', 'no-store');
      const id = GroupIdSchema.safeParse(c.req.param('id'));
      const group = id.success ? await groups.getForMember(id.data, c.var.viewer.id) : null;
      return group ? c.json(toGroupDetailView(group, c.var.viewer.id)) : notFound(c);
    });
}
