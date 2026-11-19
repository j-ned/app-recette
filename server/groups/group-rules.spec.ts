import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { UserIdSchema } from '../auth/auth-service.js';
import {
  ACCOUNT_ERASURE_BARRIER_MS,
  decideCreation,
  decideJoin,
  decideLeave,
  decideRemoval,
  isClosing,
} from './group-rules.js';

const ana = UserIdSchema.parse('user-ana');
const bob = UserIdSchema.parse('user-bob');
const cleo = UserIdSchema.parse('user-cleo');
const dan = UserIdSchema.parse('user-dan');

const owner = (id: typeof ana) => ({ id, role: 'owner' as const });
const member = (id: typeof ana) => ({ id, role: 'member' as const });

describe('decideCreation', () => {
  it.each([
    [0, { kind: 'create' }],
    [9, { kind: 'create' }],
    [10, { kind: 'quota-reached' }],
    [11, { kind: 'quota-reached' }],
  ])('pour une personne membre de %i groupes, décide %o', (groupsOfUser, expected) => {
    expect(decideCreation({ groupsOfUser, accountClosing: false })).toEqual(expected);
  });

  it.each([0, 10])(
    'refuse à un compte en cours d’effacement, membre de %i groupes, avant le quota',
    (groupsOfUser) => {
      expect(decideCreation({ groupsOfUser, accountClosing: true })).toEqual({
        kind: 'account-closing',
      });
    },
  );
});

describe('decideJoin', () => {
  it.each([
    {
      label: 'fait adhérer par un lien valide',
      situation: {
        invitationValid: true,
        alreadyMember: false,
        memberCount: 1,
        groupsOfUser: 0,
        accountClosing: false,
      },
      expected: { kind: 'join' },
    },
    {
      label: 'fait adhérer le 30ᵉ membre, dont c’est le 10ᵉ groupe',
      situation: {
        invitationValid: true,
        alreadyMember: false,
        memberCount: 29,
        groupsOfUser: 9,
        accountClosing: false,
      },
      expected: { kind: 'join' },
    },
    {
      label: 'refuse un lien invalide avant tout autre motif',
      situation: {
        invitationValid: false,
        alreadyMember: true,
        memberCount: 30,
        groupsOfUser: 10,
        accountClosing: false,
      },
      expected: { kind: 'invalid' },
    },
    {
      label: 'reconnaît un membre avant de regarder les plafonds',
      situation: {
        invitationValid: true,
        alreadyMember: true,
        memberCount: 30,
        groupsOfUser: 10,
        accountClosing: false,
      },
      expected: { kind: 'already-member' },
    },
    {
      label: 'refuse un groupe de 30 membres',
      situation: {
        invitationValid: true,
        alreadyMember: false,
        memberCount: 30,
        groupsOfUser: 0,
        accountClosing: false,
      },
      expected: { kind: 'group-full' },
    },
    {
      label: 'refuse un groupe au-delà de 30 membres',
      situation: {
        invitationValid: true,
        alreadyMember: false,
        memberCount: 31,
        groupsOfUser: 0,
        accountClosing: false,
      },
      expected: { kind: 'group-full' },
    },
    {
      label: 'refuse une personne qui a 10 groupes',
      situation: {
        invitationValid: true,
        alreadyMember: false,
        memberCount: 29,
        groupsOfUser: 10,
        accountClosing: false,
      },
      expected: { kind: 'quota-reached' },
    },
    {
      label: 'refuse une personne qui a plus de 10 groupes',
      situation: {
        invitationValid: true,
        alreadyMember: false,
        memberCount: 1,
        groupsOfUser: 11,
        accountClosing: false,
      },
      expected: { kind: 'quota-reached' },
    },
    {
      label: 'signale le groupe plein avant le quota de la personne',
      situation: {
        invitationValid: true,
        alreadyMember: false,
        memberCount: 30,
        groupsOfUser: 10,
        accountClosing: false,
      },
      expected: { kind: 'group-full' },
    },
  ])('$label', ({ situation, expected }) => {
    expect(decideJoin(situation)).toEqual(expected);
  });

  it.each([
    {
      label: 'un lien valide',
      situation: { invitationValid: true, alreadyMember: false, memberCount: 1, groupsOfUser: 0 },
    },
    {
      label: 'un lien invalide',
      situation: { invitationValid: false, alreadyMember: false, memberCount: 1, groupsOfUser: 0 },
    },
    {
      label: 'un groupe dont il est déjà membre',
      situation: { invitationValid: true, alreadyMember: true, memberCount: 2, groupsOfUser: 1 },
    },
    {
      label: 'un groupe complet',
      situation: { invitationValid: true, alreadyMember: false, memberCount: 30, groupsOfUser: 0 },
    },
    {
      label: 'un quota de groupes atteint',
      situation: { invitationValid: true, alreadyMember: false, memberCount: 1, groupsOfUser: 10 },
    },
    {
      label: 'tous les motifs à la fois',
      situation: { invitationValid: false, alreadyMember: true, memberCount: 30, groupsOfUser: 10 },
    },
  ])('refuse un compte en cours d’effacement avant tout autre motif : $label', ({ situation }) => {
    expect(decideJoin({ ...situation, accountClosing: true })).toEqual({
      kind: 'account-closing',
    });
  });
});

describe('isClosing', () => {
  const startedAt = new Date(Date.UTC(2031, 5, 15, 3, 0, 0));
  const after = (ms: number) => new Date(startedAt.getTime() + ms);

  it.each([
    { label: 'à l’instant où l’effacement commence', at: after(0), expected: true },
    { label: 'dix minutes moins une milliseconde après', at: after(599_999), expected: true },
    { label: 'dix minutes après', at: after(600_000), expected: false },
    { label: 'une heure après', at: after(3_600_000), expected: false },
  ])('retient un compte $label : $expected', ({ at, expected }) => {
    expect(isClosing(startedAt, at)).toBe(expected);
  });

  it('ne retient pas un compte sans effacement commencé', () => {
    expect(isClosing(null, startedAt)).toBe(false);
  });

  it('dure dix minutes', () => {
    expect(ACCOUNT_ERASURE_BARRIER_MS).toBe(600_000);
  });

  it('dure plus longtemps que la plus longue requête de la fonction, pour ne pas expirer pendant l’effacement qu’elle protège', () => {
    const vercel = z
      .object({ functions: z.record(z.string(), z.object({ maxDuration: z.number() })) })
      .parse(JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')));
    const longestRequestMs =
      Math.max(...Object.values(vercel.functions).map(({ maxDuration }) => maxDuration)) * 1000;

    expect(ACCOUNT_ERASURE_BARRIER_MS).toBeGreaterThan(longestRequestMs);
  });
});

describe('decideLeave', () => {
  it.each([
    {
      label: 'ignore une personne qui n’est pas membre',
      members: [owner(ana), member(bob)],
      leaver: dan,
      expected: { kind: 'not-member' },
    },
    {
      label: 'ignore tout départ d’un groupe sans membre',
      members: [],
      leaver: ana,
      expected: { kind: 'not-member' },
    },
    {
      label: 'supprime le groupe quand sa seule membre part',
      members: [owner(ana)],
      leaver: ana,
      expected: { kind: 'delete-group' },
    },
    {
      label: 'laisse partir un membre sans toucher à la propriété',
      members: [owner(ana), member(bob), member(cleo)],
      leaver: bob,
      expected: { kind: 'leave' },
    },
    {
      label: 'laisse partir le dernier arrivé',
      members: [owner(ana), member(bob), member(cleo)],
      leaver: cleo,
      expected: { kind: 'leave' },
    },
    {
      label: 'transmet la propriété au membre arrivé le premier après la propriétaire',
      members: [owner(ana), member(cleo), member(bob)],
      leaver: ana,
      expected: { kind: 'transfer', heir: cleo },
    },
    {
      label: 'transmet la propriété au seul autre membre',
      members: [owner(ana), member(bob)],
      leaver: ana,
      expected: { kind: 'transfer', heir: bob },
    },
    {
      label: 'choisit le premier par arrivée autre que la propriétaire, où qu’elle soit rangée',
      members: [member(cleo), owner(bob), member(dan)],
      leaver: bob,
      expected: { kind: 'transfer', heir: cleo },
    },
  ])('$label', ({ members, leaver, expected }) => {
    expect(decideLeave(members, leaver)).toEqual(expected);
  });
});

describe('decideRemoval', () => {
  const group = [owner(ana), member(bob), member(cleo)];

  it.each([
    {
      label: 'retire un membre à la demande de la propriétaire',
      actor: ana,
      target: bob,
      expected: { kind: 'remove' },
    },
    {
      label: 'ignore un acteur étranger au groupe, même visant la propriétaire',
      actor: dan,
      target: ana,
      expected: { kind: 'not-found' },
    },
    {
      label: 'ignore une cible étrangère au groupe',
      actor: ana,
      target: dan,
      expected: { kind: 'not-found' },
    },
    {
      label: 'ignore une cible étrangère avant de vérifier le rôle de l’acteur',
      actor: bob,
      target: dan,
      expected: { kind: 'not-found' },
    },
    {
      label: 'refuse à un membre de retirer un autre membre',
      actor: bob,
      target: cleo,
      expected: { kind: 'not-owner' },
    },
    {
      label: 'refuse à un membre de retirer la propriétaire',
      actor: bob,
      target: ana,
      expected: { kind: 'not-owner' },
    },
    {
      label: 'refuse à un membre de se retirer lui-même par cette voie',
      actor: cleo,
      target: cleo,
      expected: { kind: 'not-owner' },
    },
    {
      label: 'refuse à la propriétaire de se retirer elle-même',
      actor: ana,
      target: ana,
      expected: { kind: 'owner-target' },
    },
  ])('$label', ({ actor, target, expected }) => {
    expect(decideRemoval(group, actor, target)).toEqual(expected);
  });
});
