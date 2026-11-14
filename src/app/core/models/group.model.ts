import * as z from 'zod';

export const GROUP_MAX_MEMBERS = 30;
export const MAX_GROUPS_PER_USER = 10;
export const GROUP_NAME_MAX = 60;
export const GROUP_DESCRIPTION_MAX = 280;

const CONTROL_CHARACTER = /\p{Cc}/u;

// `max` compte en unités UTF-16, `char_length` en points de code : l'API n'accepte jamais ce que la base refuse.
export const GroupNameSchema = z
  .string()
  // Avant le trim : un saut de ligne en bord serait sinon rogné au lieu d'être refusé.
  .refine((name) => !CONTROL_CHARACTER.test(name), 'Le nom tient sur une seule ligne.')
  .trim()
  .min(1, 'Saisissez le nom du groupe.')
  .max(GROUP_NAME_MAX, `Le nom ne doit pas dépasser ${String(GROUP_NAME_MAX)} caractères.`);

export const GroupDescriptionSchema = z
  .string()
  .refine(
    (description) => !CONTROL_CHARACTER.test(description),
    'La description tient sur une seule ligne.',
  )
  .trim()
  .max(
    GROUP_DESCRIPTION_MAX,
    `La description ne doit pas dépasser ${String(GROUP_DESCRIPTION_MAX)} caractères.`,
  )
  .transform((description) => (description === '' ? null : description));

const GroupFieldsSchema = z.object({
  name: GroupNameSchema,
  description: GroupDescriptionSchema.nullable(),
});

export const CreateGroupSchema = GroupFieldsSchema.readonly();

export type CreateGroupInput = z.infer<typeof CreateGroupSchema>;

export const UpdateGroupSchema = GroupFieldsSchema.partial()
  .refine(
    (patch) => patch.name !== undefined || patch.description !== undefined,
    'Rien à modifier.',
  )
  .readonly();

export type UpdateGroupInput = z.infer<typeof UpdateGroupSchema>;

export const GroupRoleSchema = z.enum(['owner', 'member']);

export type GroupRole = z.infer<typeof GroupRoleSchema>;

export const GroupSummarySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    memberCount: z.number().int().min(1).max(GROUP_MAX_MEMBERS),
    role: GroupRoleSchema,
  })
  .readonly();

export type GroupSummary = z.infer<typeof GroupSummarySchema>;

const GroupMemberSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    role: GroupRoleSchema,
    joinedAt: z.iso.datetime(),
    isViewer: z.boolean(),
  })
  .readonly();

const groupDetailFields = {
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  members: z.array(GroupMemberSchema).max(GROUP_MAX_MEMBERS).readonly(),
};

/** Seule la propriétaire reçoit le lien actif : un membre n'a aucun champ de lien. */
export const GroupDetailSchema = z
  .discriminatedUnion('viewerRole', [
    z.object({
      viewerRole: z.literal('owner'),
      ...groupDetailFields,
      invitation: z.object({ expiresAt: z.iso.datetime() }).readonly().nullable(),
    }),
    z.object({ viewerRole: z.literal('member'), ...groupDetailFields }),
  ])
  .readonly();

export type GroupDetail = z.infer<typeof GroupDetailSchema>;

export const InvitationTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, 'Lien d’invitation invalide.');

export const InvitationRequestSchema = z.object({ token: InvitationTokenSchema }).readonly();

const InvitationDurationSchema = z.union([z.literal(1), z.literal(7), z.literal(30)]);

export type InvitationDuration = z.infer<typeof InvitationDurationSchema>;

export const IssueInvitationSchema = z
  .object({ durationDays: InvitationDurationSchema })
  .readonly();

export const IssuedInvitationSchema = z
  .object({ token: InvitationTokenSchema, expiresAt: z.iso.datetime() })
  .readonly();

export type IssuedInvitation = z.infer<typeof IssuedInvitationSchema>;

export const InvitationPreviewSchema = z
  .discriminatedUnion('status', [
    z.object({
      status: z.literal('invited'),
      groupName: z.string(),
      memberCount: z.number().int().min(1).max(GROUP_MAX_MEMBERS),
    }),
    z.object({ status: z.literal('member'), groupId: z.uuid(), groupName: z.string() }),
  ])
  .readonly();

export type InvitationPreview = z.infer<typeof InvitationPreviewSchema>;

export const JoinedGroupSchema = z.object({ groupId: z.uuid() }).readonly();

export type JoinedGroup = z.infer<typeof JoinedGroupSchema>;

export const LeftGroupSchema = z.object({ outcome: z.enum(['left', 'group-deleted']) }).readonly();

export type LeftGroup = z.infer<typeof LeftGroupSchema>;
