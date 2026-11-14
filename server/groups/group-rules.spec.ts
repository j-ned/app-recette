import { describe, expect, it } from 'vitest';
import { decideCreation, decideJoin } from './group-rules.js';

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
