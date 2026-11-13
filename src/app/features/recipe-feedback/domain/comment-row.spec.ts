import { aComment } from '../testing/feedback-http';
import { toCommentRow } from './comment-row';

const NOW = Date.UTC(2026, 10, 11, 12, 0, 0);

describe('toCommentRow — commentaire masqué', () => {
  it.each([
    {
      cas: 'marque masqué un commentaire qui a une date de masquage',
      hiddenAt: '2026-11-11T11:00:00.000Z',
      hidden: true,
    },
    {
      cas: 'ne marque pas masqué un commentaire sans date de masquage',
      hiddenAt: null,
      hidden: false,
    },
  ])('$cas', ({ hiddenAt, hidden }) => {
    expect(toCommentRow(aComment({ hiddenAt }), NOW)).toMatchObject({ hidden });
  });
});
