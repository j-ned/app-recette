export type CatalogView =
  | { readonly kind: 'unavailable' | 'loading' | 'empty-catalogue' | 'results' }
  | { readonly kind: 'home'; readonly audience: 'visitor' | 'member' };

type CatalogueStatus = 'loading' | 'unavailable' | 'empty' | 'ready';

type SessionStatus = 'loading' | 'anonymous' | 'authenticated';

export const foundLabel = (count: number): string =>
  count > 1 ? `${String(count)} recettes trouvées` : `${String(count)} recette trouvée`;

export const catalogView = ({
  catalogue,
  refined,
  visibleCount,
  session,
}: {
  readonly catalogue: CatalogueStatus;
  readonly refined: boolean;
  readonly visibleCount: number;
  readonly session: SessionStatus;
}): CatalogView => {
  if (catalogue === 'unavailable') return { kind: 'unavailable' };
  if (refined) return { kind: 'results' };
  if (catalogue === 'loading') return { kind: 'loading' };
  if (catalogue === 'empty') return { kind: 'empty-catalogue' };
  if (visibleCount === 0) return { kind: 'results' };
  if (session === 'loading') return { kind: 'loading' };
  return { kind: 'home', audience: session === 'anonymous' ? 'visitor' : 'member' };
};

export const resultsAnnouncement = ({
  view,
  filtering,
  resultCount,
  visibleCount,
}: {
  readonly view: CatalogView;
  readonly filtering: boolean;
  readonly resultCount: number;
  readonly visibleCount: number;
}): string => {
  if (!filtering) return '';
  switch (view.kind) {
    case 'results':
      return foundLabel(resultCount);
    case 'home':
      return foundLabel(visibleCount);
    case 'unavailable':
    case 'loading':
    case 'empty-catalogue':
      return '';
  }
};
