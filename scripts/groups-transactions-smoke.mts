import { and, eq, inArray, like } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { GROUP_MAX_MEMBERS } from '../src/app/core/models/group.model.js';
import { UserIdSchema } from '../server/auth/auth-service.js';
import { createDatabase } from '../server/db/client.js';
import { createDrizzleGroupStore } from '../server/db/drizzle-group-store.js';
import type { CreateRecipeInput } from '../src/app/core/models/recipe.model.js';
import { createDrizzleStore } from '../server/db/drizzle-store.js';
import {
  groupInvitations,
  groupMembers,
  groups,
  recipes as recipes_,
  users,
} from '../server/db/schema.js';
import { poolTransactions } from '../server/db/transactions.js';
import type { GroupId, GroupMemberIdentity } from '../server/groups/group-store.js';
import { newInvitationToken } from '../server/groups/invitation-token.js';
import { UNRESTRICTED_SCOPE } from '../server/moderation/read-scope.js';

// Pas de dotenv : un `.env` local pointant une base partagée ne doit jamais être écrit par mégarde.
const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ }).parse(process.env['DATABASE_URL'], {
  error: () => 'DATABASE_URL (postgresql://…) est requise',
});
const password = decodeURIComponent(new URL(databaseUrl).password);

/** Un message d'erreur du driver ne doit jamais faire fuir l'URL ni le mot de passe dans les logs. */
const redacted = (error: unknown): string => {
  const describe = (value: unknown): string =>
    value instanceof Error ? `${value.name}: ${value.message}` : String(value);
  // Drizzle enveloppe l'erreur du driver : la cause porte le diagnostic utile.
  const message =
    error instanceof Error && error.cause !== undefined
      ? `${describe(error)}\ncause : ${describe(error.cause)}`
      : describe(error);
  const withoutUrl = message.replaceAll(databaseUrl, '[DATABASE_URL]');
  return password ? withoutUrl.replaceAll(password, '[secret]') : withoutUrl;
};

const db = createDatabase(databaseUrl);
const transact = poolTransactions(db);
const store = createDrizzleGroupStore(db, transact);
const recipes = createDrizzleStore(db, transact);

const runPrefix = `smoke-groups-${randomUUID()}`;
const accounts: readonly GroupMemberIdentity[] = Array.from(
  { length: GROUP_MAX_MEMBERS + 1 },
  (_, index) => ({
    id: UserIdSchema.parse(`${runPrefix}-${String(index).padStart(2, '0')}`),
    name: `Smoke ${String(index)}`,
  }),
);

function assertThat(condition: boolean, label: string): asserts condition {
  if (!condition) throw new Error(`Écart : ${label}`);
  console.info(`ok  ${label}`);
}

const memberCountOf = async (groupId: GroupId): Promise<number> =>
  db.$count(groupMembers, eq(groupMembers.groupId, groupId));

let createdGroupId: GroupId | undefined;
const scratchGroupIds: GroupId[] = [];

async function prove(): Promise<void> {
  const [owner, ...others] = accounts;
  const racers = others.slice(-2);
  const joiners = others.slice(0, -2);
  const [heir] = joiners;
  const [latecomer] = racers;
  if (!owner || !heir || !latecomer || racers.length !== 2) {
    throw new Error('Écart : comptes de test manquants');
  }

  await db
    .insert(users)
    .values(accounts.map(({ id, name }) => ({ id, name, email: `${id}@smoke.invalid` })));
  console.info(`ok  ${String(accounts.length)} comptes de test insérés`);

  const at = new Date();
  const created = await store.create(owner, { name: 'Smoke transactions', description: null }, at);
  if (created.kind !== 'created') throw new Error(`Écart : création refusée (${created.kind})`);
  const groupId = created.group.id;
  createdGroupId = groupId;
  console.info('ok  groupe créé par le 1er compte');

  const { hash } = newInvitationToken();
  const issued = await store.issueInvitation(groupId, owner.id, {
    tokenHash: hash,
    expiresAt: new Date(at.getTime() + 60 * 60 * 1000),
    at,
  });
  assertThat(issued.kind === 'done', 'lien émis par le propriétaire');

  for (const member of joiners) {
    const joined = await store.join(hash, member, new Date());
    if (joined.kind !== 'joined') throw new Error(`Écart : adhésion refusée (${joined.kind})`);
  }
  assertThat(
    (await memberCountOf(groupId)) === GROUP_MAX_MEMBERS - 1,
    `${String(joiners.length)} adhésions séquentielles, ${String(GROUP_MAX_MEMBERS - 1)} membres`,
  );

  const raceOutcomes = await Promise.all(
    racers.map((member) => store.join(hash, member, new Date())),
  );
  const kinds = raceOutcomes.map(({ kind }) => kind).sort();
  assertThat(
    kinds.length === 2 && kinds[0] === 'group-full' && kinds[1] === 'joined',
    `deux adhésions simultanées pour la dernière place : ${kinds.join(' + ')}`,
  );
  assertThat(
    (await memberCountOf(groupId)) === GROUP_MAX_MEMBERS,
    `${String(GROUP_MAX_MEMBERS)} membres en base, pas un de plus`,
  );

  const left = await store.leave(groupId, owner.id);
  assertThat(
    left.kind === 'transferred' && left.to === heir.id,
    'départ du propriétaire : propriété transmise au plus ancien membre',
  );
  const owners = await db.$count(
    groupMembers,
    and(eq(groupMembers.groupId, groupId), eq(groupMembers.role, 'owner')),
  );
  assertThat(owners === 1, 'un seul propriétaire en base');
  const detail = await store.getForMember(groupId, heir.id);
  assertThat(
    detail?.members.find(({ id }) => id === heir.id)?.role === 'owner' &&
      detail.invitation === null,
    'l’héritier est propriétaire et le groupe n’a plus de lien',
  );
  assertThat(
    (await db.$count(groupInvitations, eq(groupInvitations.groupId, groupId))) === 0,
    'aucun lien restant en base',
  );
  assertThat(
    (await store.previewInvitation(hash, latecomer.id, new Date())).kind === 'invalid',
    'l’ancien lien ne mène plus nulle part',
  );

  await proveGroupRecipes(groupId, joiners.slice(1, 3));
}

const recipeInput = {
  title: 'Smoke recette',
  synopsis: 'Recette de l’essai des transactions.',
  category: 'Tendances',
  imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800',
  prepTimeMinutes: 10,
  cookTimeMinutes: 5,
  servings: 2,
  difficulty: 'Facile',
  tags: [],
  ingredients: [{ name: 'Farine', amount: '100g' }],
  steps: [{ order: 1, instruction: 'Mélangez.' }],
} satisfies CreateRecipeInput;

const visibilityOf = async (id: string): Promise<string | undefined> =>
  (await recipes.getById(id, UNRESTRICTED_SCOPE))?.audience.kind;

/** Une recette privée de `author` alors qu'il reste membre de `groupId` : partagée dans un groupe éphémère qu'il quitte. */
async function privateRecipeOf(author: GroupMemberIdentity): Promise<string> {
  const scratch = await store.create(
    author,
    { name: 'Smoke brouillons', description: null },
    new Date(),
  );
  if (scratch.kind !== 'created')
    throw new Error(`Écart : groupe éphémère refusé (${scratch.kind})`);
  scratchGroupIds.push(scratch.group.id);
  const recipe = await recipes.createInGroup(recipeInput, author.id, scratch.group.id);
  if (!recipe) throw new Error('Écart : recette refusée dans le groupe éphémère');
  const left = await store.leave(scratch.group.id, author.id);
  if (left.kind !== 'group-deleted')
    throw new Error(`Écart : groupe éphémère gardé (${left.kind})`);
  return recipe.id;
}

async function proveGroupRecipes(
  groupId: GroupId,
  [author, racer]: readonly GroupMemberIdentity[],
): Promise<void> {
  if (!author || !racer) throw new Error('Écart : membres de test manquants');

  const shared = await recipes.createInGroup(recipeInput, author.id, groupId);
  assertThat(shared?.audience.kind === 'group', 'recette créée pour le groupe');
  const sharedId = shared.id;

  const left = await store.leave(groupId, author.id);
  assertThat(left.kind === 'left', 'départ d’un auteur de recette de groupe accepté');
  assertThat((await visibilityOf(sharedId)) === 'private', 'sa recette devient privée au départ');
  assertThat(
    (await recipes.reserveForGroup(sharedId, author.id, groupId)).kind === 'group-unavailable',
    'réserver à un groupe quitté est refusé',
  );
  assertThat(
    (await recipes.publish(sharedId, author.id))?.audience.kind === 'public',
    'la recette privée devient publique',
  );

  const reserved = await recipes.reserveForGroup(await privateRecipeOf(racer), racer.id, groupId);
  assertThat(reserved.kind === 'reserved', 'recette privée réservée au groupe');

  const raced = await privateRecipeOf(racer);
  const [reservation, departure] = await Promise.all([
    recipes.reserveForGroup(raced, racer.id, groupId),
    store.leave(groupId, racer.id),
  ]);
  assertThat(
    departure.kind === 'left' &&
      (reservation.kind === 'reserved' || reservation.kind === 'group-unavailable'),
    `réservation et départ simultanés : ${reservation.kind} + ${departure.kind}`,
  );
  const remaining = await db.$count(
    recipes_,
    and(eq(recipes_.groupId, groupId), eq(recipes_.ownerId, racer.id)),
  );
  assertThat(remaining === 0, 'aucune recette de groupe d’un membre parti');
}

async function cleanUp(): Promise<void> {
  // Les recettes d'abord : une recette de groupe restante bloquerait le retrait des adhésions.
  await db.delete(recipes_).where(like(recipes_.ownerId, `${runPrefix}-%`));
  // Adhésions et lien partent par cascade avec le groupe et les comptes.
  const groupIds = [...scratchGroupIds, ...(createdGroupId ? [createdGroupId] : [])];
  if (groupIds.length > 0) await db.delete(groups).where(inArray(groups.id, groupIds));
  await db.delete(users).where(like(users.id, `${runPrefix}-%`));
  const leftovers = await db.$count(users, like(users.id, `${runPrefix}-%`));
  assertThat(leftovers === 0, 'données de test supprimées');
}

console.info(`Éprouve les transactions des groupes (préfixe ${runPrefix})`);
try {
  await prove();
  console.info('Transactions des groupes : conformes');
} catch (error) {
  console.error(redacted(error));
  process.exitCode = 1;
} finally {
  try {
    await cleanUp();
  } catch (error) {
    console.error(`Nettoyage incomplet : ${redacted(error)}`);
    process.exitCode = 1;
  } finally {
    await db.$client.end();
  }
}
