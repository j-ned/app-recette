export interface CatalogView {
  readonly kind: 'unavailable' | 'loading' | 'empty-catalogue' | 'results' | 'home';
}

type CatalogueStatus = 'loading' | 'unavailable' | 'empty' | 'ready';

export const foundLabel = (count: number): string =>
  count > 1 ? `${String(count)} recettes trouvées` : `${String(count)} recette trouvée`;

export const catalogView = ({
  catalogue,
  refined,
  visibleCount,
}: {
  readonly catalogue: CatalogueStatus;
  readonly refined: boolean;
  readonly visibleCount: number;
}): CatalogView => {
  if (catalogue === 'unavailable') return { kind: 'unavailable' };
  if (refined) return { kind: 'results' };
  if (catalogue === 'loading') return { kind: 'loading' };
  if (catalogue === 'empty') return { kind: 'empty-catalogue' };
  return visibleCount === 0 ? { kind: 'results' } : { kind: 'home' };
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
