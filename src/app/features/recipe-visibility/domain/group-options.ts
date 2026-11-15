import type { GroupSummary } from '../../../core/models/group.model';

type GroupOption = Readonly<{ id: string; name: string }>;

export const toGroupOptions = (summaries: readonly GroupSummary[]): readonly GroupOption[] =>
  summaries
    .map(({ id, name }) => ({ id, name }))
    .sort((left, right) => left.name.localeCompare(right.name, 'fr'));
