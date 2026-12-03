import type { VoteTally, VoteValue } from '../../../core/models/recipe-vote.model';

export const nextVote = (mine: VoteValue | null, clicked: VoteValue): VoteValue | null =>
  mine === clicked ? null : clicked;

// Le score reste celui du serveur : l'optimisme ne déplace que les compteurs.
export const withVote = (tally: VoteTally, next: VoteValue | null): VoteTally => ({
  ...tally,
  up: recount(tally.up, 1, tally.mine, next),
  down: recount(tally.down, -1, tally.mine, next),
  mine: next,
});

// Un décompte servi peut ne pas encore compter le vote du lecteur : on ne descend jamais sous zéro.
const recount = (
  count: number,
  thumb: VoteValue,
  from: VoteValue | null,
  to: VoteValue | null,
): number => Math.max(0, count - (from === thumb ? 1 : 0) + (to === thumb ? 1 : 0));
