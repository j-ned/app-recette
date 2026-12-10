import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type {
  RecipeCategory,
  RecipeDifficulty,
  RecipeIngredient,
  RecipeStep,
} from '../../src/app/core/models/recipe.model.js';
import type { UploadContentType, UploadPurpose } from '../../src/app/core/models/upload.model.js';
import type { CommentKind } from '../../src/app/core/models/recipe-comment.model.js';
import type { VoteValue } from '../../src/app/core/models/recipe-vote.model.js';
import type { UserRole } from '../../src/app/core/models/user-role.model.js';
import type { GroupRole } from '../../src/app/core/models/group.model.js';
import type { RecipeVisibilityKind } from '../../src/app/core/models/recipe-visibility.model.js';

export const recipes = pgTable(
  'recipes',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    synopsis: text('synopsis').notNull(),
    category: text('category').$type<RecipeCategory>().notNull(),
    imageUrl: text('image_url').notNull(),
    bannerUrl: text('banner_url'),
    prepTimeMinutes: integer('prep_time_minutes').notNull(),
    cookTimeMinutes: integer('cook_time_minutes').notNull(),
    servings: integer('servings').notNull(),
    difficulty: text('difficulty').$type<RecipeDifficulty>().notNull(),
    // Colonne gelée, plus lue ni écrite : la retirer d'ici génère sa suppression, à n'appliquer qu'une fois ce retrait déployé.
    matchPercentage: integer('match_percentage').notNull().default(98),
    tags: jsonb('tags')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    caloriesPerServing: integer('calories_per_serving'),
    isFavorite: boolean('is_favorite').notNull().default(false),
    ingredients: jsonb('ingredients')
      .$type<RecipeIngredient[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    steps: jsonb('steps')
      .$type<RecipeStep[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    ownerId: text('owner_id').references(() => users.id, { onDelete: 'cascade' }),
    hiddenAt: timestamp('hidden_at', { withTimezone: true, precision: 3 }),
    groupId: text('group_id'),
    visibility: text('visibility').$type<RecipeVisibilityKind>().notNull().default('public'),
  },
  (t) => [
    index('recipes_created_at_idx').on(t.createdAt.desc()),
    index('recipes_owner_id_idx').on(t.ownerId),
    index('recipes_hidden_at_idx')
      .on(t.hiddenAt.desc(), t.id.desc())
      .where(sql`${t.hiddenAt} IS NOT NULL`),
    index('recipes_group_page_idx')
      .on(t.groupId, t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst())
      .where(sql`${t.groupId} IS NOT NULL`),
    check('recipes_visibility_check', sql`${t.visibility} IN ('public', 'group', 'private')`),
    check(
      'recipes_group_visibility_check',
      sql`(${t.visibility} = 'group') = (${t.groupId} IS NOT NULL)`,
    ),
    check(
      'recipes_restricted_owner_check',
      sql`${t.visibility} = 'public' OR ${t.ownerId} IS NOT NULL`,
    ),
    // Mêmes listes que `RecipeCategorySchema` et `RecipeDifficultySchema` : en ajouter une valeur
    // demande une migration, `recipe-constraints.spec.ts` le rappelle.
    check(
      'recipes_category_check',
      sql`${t.category} IN ('Tendances', 'Express (<20m)', 'Classiques & Terroir', 'Saveurs du Monde', 'Desserts & Douceurs', 'Végétarien')`,
    ),
    check('recipes_difficulty_check', sql`${t.difficulty} IN ('Facile', 'Moyen', 'Difficile')`),
    check('recipes_times_check', sql`${t.prepTimeMinutes} >= 0 AND ${t.cookTimeMinutes} >= 0`),
    check('recipes_servings_check', sql`${t.servings} > 0`),
    check('recipes_calories_check', sql`${t.caloriesPerServing} > 0`),
    check('recipes_title_check', sql`char_length(${t.title}) <= 120`),
    check(
      'recipes_lists_check',
      sql`jsonb_typeof(${t.tags}) = 'array' AND jsonb_typeof(${t.ingredients}) = 'array' AND jsonb_typeof(${t.steps}) = 'array'`,
    ),
    // Sans cascade : retirer l'adhésion d'une autrice sans privatiser ses recettes échoue au lieu de fuiter.
    foreignKey({
      name: 'recipes_group_author_membership_fk',
      columns: [t.groupId, t.ownerId],
      foreignColumns: [groupMembers.groupId, groupMembers.userId],
    }),
  ],
);

export type RecipeRow = Omit<typeof recipes.$inferSelect, 'matchPercentage' | 'isFavorite'>;
export type NewRecipeRow = typeof recipes.$inferInsert;

/** Une ligne par clé (budget + IP) : la fenêtre courante et son compteur. */
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').primaryKey(),
    windowStart: bigint('window_start', { mode: 'number' }).notNull(),
    count: integer('count').notNull(),
  },
  (t) => [
    index('rate_limits_window_start_idx').on(t.windowStart),
    check('rate_limits_count_check', sql`${t.count} >= 1`),
  ],
);

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

/** Tables Better Auth : clés JS = noms de champs attendus par l'adaptateur Drizzle. */
export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text('image'),
    twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
    role: text('role').$type<UserRole>().notNull().default('user'),
    banned: boolean('banned').notNull().default(false),
    banReason: text('ban_reason'),
    banExpires: timestamp('ban_expires', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [check('users_role_check', sql`${t.role} IN ('user', 'admin')`)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    impersonatedBy: text('impersonated_by'),
    ...timestamps,
  },
  (t) => [index('sessions_user_id_idx').on(t.userId)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    password: text('password'),
    ...timestamps,
  },
  (t) => [index('accounts_user_id_idx').on(t.userId)],
);

export const verifications = pgTable(
  'verifications',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index('verifications_identifier_idx').on(t.identifier)],
);

/** Secret et codes de secours chiffrés par Better Auth ; une ligne au plus par compte. */
export const twoFactors = pgTable(
  'two_factors',
  {
    id: text('id').primaryKey(),
    secret: text('secret').notNull(),
    backupCodes: text('backup_codes').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    verified: boolean('verified').notNull().default(true),
    failedVerificationCount: integer('failed_verification_count').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
  },
  (t) => [uniqueIndex('two_factors_user_id_idx').on(t.userId)],
);

export const favorites = pgTable(
  'favorites',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.recipeId] }),
    index('favorites_recipe_id_idx').on(t.recipeId),
  ],
);

/** Inventaire des photos envoyées sur R2 : seul un envoi inscrit peut être associé. */
export const uploads = pgTable(
  'uploads',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: text('purpose').$type<UploadPurpose>().notNull(),
    contentType: text('content_type').$type<UploadContentType>().notNull(),
    byteSize: integer('byte_size').notNull(),
    status: text('status').$type<'pending' | 'attached'>().notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attachedAt: timestamp('attached_at', { withTimezone: true }),
  },
  (t) => [
    index('uploads_owner_id_idx').on(t.ownerId),
    index('uploads_pending_expires_at_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'pending'`),
    check('uploads_purpose_check', sql`${t.purpose} IN ('recipe', 'avatar')`),
    check('uploads_content_type_check', sql`${t.contentType} IN ('image/webp', 'image/jpeg')`),
    check('uploads_byte_size_check', sql`${t.byteSize} > 0`),
    check('uploads_status_check', sql`${t.status} IN ('pending', 'attached')`),
  ],
);

export const recipeComments = pgTable(
  'recipe_comments',
  {
    id: text('id').primaryKey(),
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<CommentKind>().notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 }),
    hiddenAt: timestamp('hidden_at', { withTimezone: true, precision: 3 }),
  },
  (t) => [
    // NULLS FIRST = ordre implicite de `ORDER BY … DESC` : la page se lit sur l'index, sans tri.
    index('recipe_comments_page_idx').on(
      t.recipeId,
      t.createdAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    index('recipe_comments_author_id_idx').on(t.authorId),
    index('recipe_comments_hidden_at_idx')
      .on(t.hiddenAt.desc(), t.id.desc())
      .where(sql`${t.hiddenAt} IS NOT NULL`),
    check('recipe_comments_kind_check', sql`${t.kind} IN ('avis', 'suggestion')`),
    check('recipe_comments_body_check', sql`char_length(${t.body}) BETWEEN 1 AND 500`),
  ],
);

export const recipeVotes = pgTable(
  'recipe_votes',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    value: smallint('value').$type<VoteValue>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.recipeId] }),
    index('recipe_votes_recipe_id_idx').on(t.recipeId),
    check('recipe_votes_value_check', sql`${t.value} IN (-1, 1)`),
  ],
);

export const groups = pgTable(
  'groups',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [
    check('groups_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 60`),
    check(
      'groups_description_check',
      sql`${t.description} IS NULL OR char_length(${t.description}) BETWEEN 1 AND 280`,
    ),
  ],
);

export const groupMembers = pgTable(
  'group_members',
  {
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').$type<GroupRole>().notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true, precision: 3 }).notNull(),
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.groupId, t.userId] }),
    index('group_members_user_id_idx').on(t.userId),
    uniqueIndex('group_members_one_owner_idx')
      .on(t.groupId)
      .where(sql`${t.role} = 'owner'`),
    check('group_members_role_check', sql`${t.role} IN ('owner', 'member')`),
  ],
);

/** Une ligne par compte en cours d'effacement ; la suppression du compte l'emporte. */
export const accountErasures = pgTable('account_erasures', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  startedAt: timestamp('started_at', { withTimezone: true, precision: 3 }).notNull(),
});

export const groupInvitations = pgTable(
  'group_invitations',
  {
    groupId: text('group_id')
      .primaryKey()
      .references(() => groups.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, precision: 3 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('group_invitations_token_hash_idx').on(t.tokenHash),
    check('group_invitations_token_hash_check', sql`char_length(${t.tokenHash}) = 43`),
  ],
);

export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    userLow: text('user_low')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userHigh: text('user_high')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lowReadAt: timestamp('low_read_at', { withTimezone: true, precision: 3 }),
    highReadAt: timestamp('high_read_at', { withTimezone: true, precision: 3 }),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('conversations_pair_idx').on(t.userLow, t.userHigh),
    index('conversations_user_high_idx').on(t.userHigh),
    // Ordre octet, indépendant de la collation de la base : identique au `<` des chaînes en TypeScript.
    check(
      'conversations_pair_order_check',
      sql`${t.userLow} COLLATE "C" < ${t.userHigh} COLLATE "C"`,
    ),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderId: text('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    // Sans clé étrangère : une recette supprimée laisse une citation « indisponible » au lieu de l'effacer.
    recipeId: text('recipe_id'),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [
    index('messages_thread_idx').on(
      t.conversationId,
      t.createdAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    index('messages_sender_id_idx').on(t.senderId),
    index('messages_created_at_idx').on(t.createdAt),
    check('messages_body_check', sql`char_length(${t.body}) BETWEEN 1 AND 1000`),
  ],
);
