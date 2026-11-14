import { MAX_GROUPS_PER_USER } from '../../src/app/core/models/group.model.js';

type CreationDecision = { readonly kind: 'create' } | { readonly kind: 'quota-reached' };

/** `groupsOfUser` compte toutes les adhésions, possédées et rejointes. */
export const decideCreation = (groupsOfUser: number): CreationDecision =>
  groupsOfUser >= MAX_GROUPS_PER_USER ? { kind: 'quota-reached' } : { kind: 'create' };
