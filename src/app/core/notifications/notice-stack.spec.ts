import type { HoldReason, NoticeKind, NoticeMessage } from './notice';
import {
  announcement,
  dismiss,
  expire,
  hold,
  push,
  release,
  type NoticeStack,
} from './notice-stack';

const EMPTY: NoticeStack = { notices: [], announced: { polite: null, assertive: null } };

const message = (kind: NoticeKind, text = `Message ${kind}`): NoticeMessage => ({ kind, text });

const pushAll = (messages: readonly NoticeMessage[], now = 0): NoticeStack =>
  messages.reduce((stack, next, index) => push(stack, next, index + 1, now), EMPTY);

const idsOf = (stack: NoticeStack) => stack.notices.map(({ id }) => id);
const textsOf = (stack: NoticeStack) => stack.notices.map(({ text }) => text);

describe('push', () => {
  it.each([
    { kind: 'success', deadline: 6000 },
    { kind: 'info', deadline: 6000 },
    { kind: 'warning', deadline: 9000 },
  ] as const)('arme une notice $kind jusqu’à now + sa durée', ({ kind, deadline }) => {
    const stack = push(EMPTY, message(kind, 'Recette enregistrée.'), 7, 1000);

    expect(stack.notices).toEqual([
      { id: 7, kind, text: 'Recette enregistrée.', timing: { mode: 'running', deadline } },
    ]);
  });

  it('ajoute une erreur sans aucun minuteur', () => {
    const stack = push(EMPTY, message('error', 'Le service est indisponible.'), 3, 1000);

    expect(stack.notices).toEqual([{ id: 3, kind: 'error', text: 'Le service est indisponible.' }]);
  });

  it('range les notices dans l’ordre d’arrivée, la plus ancienne en tête', () => {
    const stack = pushAll([message('info', 'A'), message('error', 'B'), message('success', 'C')]);

    expect(textsOf(stack)).toEqual(['A', 'B', 'C']);
    expect(idsOf(stack)).toEqual([1, 2, 3]);
  });

  it.each([
    { kind: 'success', polite: 'Succès : Ajoutée.', assertive: '' },
    { kind: 'info', polite: 'Information : Ajoutée.', assertive: '' },
    { kind: 'warning', polite: 'Avertissement : Ajoutée.', assertive: '' },
    { kind: 'error', polite: '', assertive: 'Erreur : Ajoutée.' },
  ] as const)('annonce une notice $kind dans sa seule région', ({ kind, polite, assertive }) => {
    const stack = push(EMPTY, message(kind, 'Ajoutée.'), 1, 0);

    expect(announcement(stack, 'polite')).toBe(polite);
    expect(announcement(stack, 'assertive')).toBe(assertive);
  });

  it('annonce la dernière notice ajoutée de chaque politesse', () => {
    const stack = pushAll([
      message('success', 'Premier succès.'),
      message('error', 'Erreur.'),
      message('warning', 'Avertissement.'),
    ]);

    expect(announcement(stack, 'polite')).toBe('Avertissement : Avertissement.');
    expect(announcement(stack, 'assertive')).toBe('Erreur : Erreur.');
  });

  describe('message identique à une notice affichée', () => {
    it('n’ajoute rien et relance le minuteur à partir de now, en gardant l’id', () => {
      const stack = push(EMPTY, message('success', 'Nom mis à jour.'), 1, 0);

      const again = push(stack, message('success', 'Nom mis à jour.'), 2, 4000);

      expect(again.notices).toEqual([
        {
          id: 1,
          kind: 'success',
          text: 'Nom mis à jour.',
          timing: { mode: 'running', deadline: 9000 },
        },
      ]);
    });

    it('remet le temps restant à la durée complète d’une notice en pause, sans la relancer', () => {
      const held = hold(
        push(EMPTY, message('warning', 'Trop de requêtes.'), 1, 0),
        1,
        'focus',
        6000,
      );

      const again = push(held, message('warning', 'Trop de requêtes.'), 2, 7000);

      expect(again.notices).toEqual([
        {
          id: 1,
          kind: 'warning',
          text: 'Trop de requêtes.',
          timing: { mode: 'held', remaining: 8000, holds: new Set<HoldReason>(['focus']) },
        },
      ]);
    });

    it('laisse une erreur identique inchangée', () => {
      const stack = push(EMPTY, message('error', 'Réseau indisponible.'), 1, 0);

      const again = push(stack, message('error', 'Réseau indisponible.'), 2, 4000);

      expect(again).toEqual(stack);
    });

    it('ne ré-annonce pas le doublon quand une autre notice a été annoncée depuis', () => {
      const stack = pushAll([message('success', 'Ancien.'), message('info', 'Récent.')]);

      const again = push(stack, message('success', 'Ancien.'), 3, 1000);

      expect(idsOf(again)).toEqual([1, 2]);
      expect(announcement(again, 'polite')).toBe('Information : Récent.');
    });

    it('ajoute un même texte sous un autre type', () => {
      const stack = push(EMPTY, message('info', 'Même texte.'), 1, 0);

      const again = push(stack, message('warning', 'Même texte.'), 2, 0);

      expect(idsOf(again)).toEqual([1, 2]);
    });
  });

  describe('au-delà de trois notices', () => {
    it.each([
      { before: ['success', 'success', 'success'], added: 'success', kept: [2, 3, 4] },
      { before: ['error', 'success', 'success'], added: 'success', kept: [1, 3, 4] },
      { before: ['success', 'error', 'success'], added: 'success', kept: [2, 3, 4] },
      { before: ['error', 'error', 'success'], added: 'success', kept: [1, 2, 4] },
      { before: ['error', 'error', 'warning'], added: 'error', kept: [1, 2, 4] },
      { before: ['info', 'error', 'error'], added: 'error', kept: [2, 3, 4] },
      { before: ['error', 'error', 'error'], added: 'success', kept: [2, 3, 4] },
      { before: ['error', 'error', 'error'], added: 'error', kept: [2, 3, 4] },
    ] as const)('pile [$before] + $added garde les ids $kept', ({ before, added, kept }) => {
      const stack = pushAll(before.map((kind, index) => message(kind, `n${index + 1}`)));

      const next = push(stack, message(added, 'n4'), 4, 0);

      expect(idsOf(next)).toEqual(kept);
    });

    it('cesse d’annoncer une notice évincée sans retomber sur une plus ancienne', () => {
      const stack = pushAll([
        message('success', 'Évincé.'),
        message('error', 'Erreur 1.'),
        message('error', 'Erreur 2.'),
      ]);

      const next = push(stack, message('error', 'Erreur 3.'), 4, 0);

      expect(textsOf(next)).toEqual(['Erreur 1.', 'Erreur 2.', 'Erreur 3.']);
      expect(announcement(next, 'polite')).toBe('');
      expect(announcement(next, 'assertive')).toBe('Erreur : Erreur 3.');
    });
  });
});

describe('dismiss', () => {
  it('retire la seule notice visée', () => {
    const stack = pushAll([message('info', 'A'), message('error', 'B'), message('success', 'C')]);

    expect(textsOf(dismiss(stack, 2))).toEqual(['A', 'C']);
  });

  it('vide la région de la notice annoncée au lieu d’y remettre la précédente', () => {
    const stack = pushAll([message('success', 'Ancien.'), message('success', 'Récent.')]);

    const next = dismiss(stack, 2);

    expect(textsOf(next)).toEqual(['Ancien.']);
    expect(announcement(next, 'polite')).toBe('');
  });

  it('garde l’annonce en cours quand la notice retirée n’est pas celle annoncée', () => {
    const stack = pushAll([message('success', 'Ancien.'), message('success', 'Récent.')]);

    expect(announcement(dismiss(stack, 1), 'polite')).toBe('Succès : Récent.');
  });

  it('laisse la pile inchangée pour un id absent', () => {
    const stack = pushAll([message('info', 'A')]);

    expect(dismiss(stack, 42)).toEqual(stack);
  });
});

describe('hold', () => {
  it('fige une notice en cours sur le temps qu’il lui reste', () => {
    const stack = push(EMPTY, message('success', 'A'), 1, 0);

    expect(hold(stack, 1, 'pointer', 2000).notices).toEqual([
      {
        id: 1,
        kind: 'success',
        text: 'A',
        timing: { mode: 'held', remaining: 3000, holds: new Set<HoldReason>(['pointer']) },
      },
    ]);
  });

  it('ne donne jamais un temps restant négatif', () => {
    const stack = push(EMPTY, message('info', 'A'), 1, 0);

    expect(hold(stack, 1, 'focus', 9000).notices).toEqual([
      {
        id: 1,
        kind: 'info',
        text: 'A',
        timing: { mode: 'held', remaining: 0, holds: new Set<HoldReason>(['focus']) },
      },
    ]);
  });

  it('cumule le survol et le focus sans toucher au temps restant', () => {
    const held = hold(push(EMPTY, message('warning', 'A'), 1, 0), 1, 'pointer', 1000);

    expect(hold(held, 1, 'focus', 5000).notices).toEqual([
      {
        id: 1,
        kind: 'warning',
        text: 'A',
        timing: {
          mode: 'held',
          remaining: 7000,
          holds: new Set<HoldReason>(['pointer', 'focus']),
        },
      },
    ]);
  });

  it('laisse une erreur inchangée', () => {
    const stack = push(EMPTY, message('error', 'A'), 1, 0);

    expect(hold(stack, 1, 'pointer', 1000)).toEqual(stack);
  });

  it('laisse la pile inchangée pour un id absent', () => {
    const stack = push(EMPTY, message('success', 'A'), 1, 0);

    expect(hold(stack, 42, 'pointer', 1000)).toEqual(stack);
  });
});

describe('release', () => {
  it('relance la notice à partir de now pour le temps qu’il lui restait', () => {
    const held = hold(push(EMPTY, message('success', 'A'), 1, 0), 1, 'pointer', 2000);

    expect(release(held, 1, 'pointer', 10_000).notices).toEqual([
      { id: 1, kind: 'success', text: 'A', timing: { mode: 'running', deadline: 13_000 } },
    ]);
  });

  it('reste en pause tant qu’une autre raison la retient', () => {
    const held = hold(
      hold(push(EMPTY, message('info', 'A'), 1, 0), 1, 'pointer', 1000),
      1,
      'focus',
      1000,
    );

    expect(release(held, 1, 'pointer', 3000).notices).toEqual([
      {
        id: 1,
        kind: 'info',
        text: 'A',
        timing: { mode: 'held', remaining: 4000, holds: new Set<HoldReason>(['focus']) },
      },
    ]);
  });

  it('ne relance pas une notice retenue pour une autre raison que celle relâchée', () => {
    const held = hold(push(EMPTY, message('info', 'A'), 1, 0), 1, 'focus', 1000);

    expect(release(held, 1, 'pointer', 3000)).toEqual(held);
  });

  it.each([
    { label: 'en cours', kind: 'success' },
    { label: 'erreur', kind: 'error' },
  ] as const)('laisse inchangée une notice $label', ({ kind }) => {
    const stack = push(EMPTY, message(kind, 'A'), 1, 0);

    expect(release(stack, 1, 'pointer', 1000)).toEqual(stack);
  });
});

describe('expire', () => {
  it('retire les notices en cours arrivées à échéance et garde les autres', () => {
    const stack = push(
      push(EMPTY, message('success', 'Courte.'), 1, 0),
      message('warning', 'Longue.'),
      2,
      0,
    );

    expect(textsOf(expire(stack, 4999))).toEqual(['Courte.', 'Longue.']);
    expect(textsOf(expire(stack, 5000))).toEqual(['Longue.']);
    expect(textsOf(expire(stack, 8000))).toEqual([]);
  });

  it('n’expire jamais une erreur', () => {
    const stack = push(EMPTY, message('error', 'Persistante.'), 1, 0);

    expect(textsOf(expire(stack, Number.MAX_SAFE_INTEGER))).toEqual(['Persistante.']);
  });

  it('n’expire pas une notice en pause, même au-delà de son échéance', () => {
    const held = hold(push(EMPTY, message('success', 'En pause.'), 1, 0), 1, 'pointer', 1000);

    expect(textsOf(expire(held, 60_000))).toEqual(['En pause.']);
  });

  it('vide la région de la notice annoncée qui expire', () => {
    const stack = pushAll([message('warning', 'Longue.'), message('success', 'Annoncée.')]);

    const next = expire(stack, 5000);

    expect(textsOf(next)).toEqual(['Longue.']);
    expect(announcement(next, 'polite')).toBe('');
  });
});

describe('announcement', () => {
  it('est vide pour une pile vide', () => {
    expect(announcement(EMPTY, 'polite')).toBe('');
    expect(announcement(EMPTY, 'assertive')).toBe('');
  });
});

describe('propriétés de la pile (toutes les suites de 1 à 6 ajouts)', () => {
  const KINDS: readonly NoticeKind[] = ['success', 'info', 'warning', 'error'];

  const sequences = (length: number): readonly (readonly NoticeKind[])[] =>
    length === 0
      ? [[]]
      : sequences(length - 1).flatMap((prefix) => KINDS.map((kind) => [...prefix, kind]));

  const allSequences = [1, 2, 3, 4, 5, 6].flatMap(sequences);

  interface Step {
    readonly before: NoticeStack;
    readonly after: NoticeStack;
    readonly id: number;
  }

  const stepsOf = (kinds: readonly NoticeKind[]): readonly Step[] =>
    kinds.reduce<{ readonly stack: NoticeStack; readonly steps: readonly Step[] }>(
      ({ stack, steps }, kind, index) => {
        const id = index + 1;
        const after = push(stack, message(kind, `n${id}`), id, 0);
        return { stack: after, steps: [...steps, { before: stack, after, id }] };
      },
      { stack: EMPTY, steps: [] },
    ).steps;

  const failing = (holds: (step: Step) => boolean) =>
    allSequences.filter((kinds) => !stepsOf(kinds).every(holds)).map((kinds) => kinds.join(' '));

  it('ne dépasse jamais trois notices', () => {
    expect(failing(({ after }) => after.notices.length <= 3)).toEqual([]);
  });

  it('place toujours la notice ajoutée en queue', () => {
    expect(failing(({ after, id }) => after.notices.at(-1)?.id === id)).toEqual([]);
  });

  it('n’évince une erreur que si la pile ne contenait que des erreurs', () => {
    const evictsErrorWrongly = ({ before, after }: Step) => {
      const remaining = new Set(idsOf(after));
      const evictedError = before.notices.some(
        (notice) => notice.kind === 'error' && !remaining.has(notice.id),
      );
      return evictedError && before.notices.some((notice) => notice.kind !== 'error');
    };

    expect(failing((step) => !evictsErrorWrongly(step))).toEqual([]);
  });

  it('n’évince au plus qu’une notice, et seulement quand la pile était pleine', () => {
    expect(
      failing(({ before, after }) => {
        const evicted = before.notices.length + 1 - after.notices.length;
        return before.notices.length === 3 ? evicted === 1 : evicted === 0;
      }),
    ).toEqual([]);
  });
});
