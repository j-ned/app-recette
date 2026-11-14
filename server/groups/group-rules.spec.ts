import { describe, expect, it } from 'vitest';
import { UserIdSchema } from '../auth/auth-service.js';
import { decideCreation, decideJoin, decideLeave, decideRemoval } from './group-rules.js';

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
    expect(decideCreation(groupsOfUser)).toEqual(expected);
  });
});

describe('decideJoin', () => {
  it.each([
    {
      label: 'fait adhérer par un lien valide',
      situation: { invitationValid: true, alreadyMember: false, memberCount: 1, groupsOfUser: 0 },
      expected: { kind: 'join' },
    },
    {
      label: 'fait adhérer le 30ᵉ membre, dont c’est le 10ᵉ groupe',
      situation: { invitationValid: true, alreadyMember: false, memberCount: 29, groupsOfUser: 9 },
      expected: { kind: 'join' },
    },
    {
      label: 'refuse un lien invalide avant tout autre motif',
      situation: { invitationValid: false, alreadyMember: true, memberCount: 30, groupsOfUser: 10 },
      expected: { kind: 'invalid' },
    },
    {
      label: 'reconnaît un membre avant de regarder les plafonds',
      situation: { invitationValid: true, alreadyMember: true, memberCount: 30, groupsOfUser: 10 },
      expected: { kind: 'already-member' },
    },
    {
      label: 'refuse un groupe de 30 membres',
      situation: { invitationValid: true, alreadyMember: false, memberCount: 30, groupsOfUser: 0 },
      expected: { kind: 'group-full' },
    },
    {
      label: 'refuse un groupe au-delà de 30 membres',
      situation: { invitationValid: true, alreadyMember: false, memberCount: 31, groupsOfUser: 0 },
      expected: { kind: 'group-full' },
    },
    {
      label: 'refuse une personne qui a 10 groupes',
      situation: { invitationValid: true, alreadyMember: false, memberCount: 29, groupsOfUser: 10 },
      expected: { kind: 'quota-reached' },
    },
    {
      label: 'refuse une personne qui a plus de 10 groupes',
      situation: { invitationValid: true, alreadyMember: false, memberCount: 1, groupsOfUser: 11 },
      expected: { kind: 'quota-reached' },
    },
    {
      label: 'signale le groupe plein avant le quota de la personne',
      situation: { invitationValid: true, alreadyMember: false, memberCount: 30, groupsOfUser: 10 },
      expected: { kind: 'group-full' },
    },
  ])('$label', ({ situation, expected }) => {
    expect(decideJoin(situation)).toEqual(expected);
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
