import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { NoticeKind } from '../../../core/notifications/notice';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { shownNotices } from '../../../core/notifications/testing/shown-notices';
import { spriteIconsIn } from '../icon/testing/sprite-icons';
import { ToastStack } from './toast-stack';

// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const CLOSE = 'Fermer la notification';
const LABEL = {
  success: 'Succès',
  info: 'Information',
  warning: 'Avertissement',
  error: 'Erreur',
} as const satisfies Record<NoticeKind, string>;

const normalized = (element: Element) => element.textContent.replace(/\s+/g, ' ').trim();

const showStack = async () => {
  const fixture = TestBed.createComponent(ToastStack);
  const host = fixture.nativeElement as HTMLElement;
  const view = within(host);
  const store = TestBed.inject(NotificationStore);
  const user = userEvent.setup({
    advanceTimers: async (ms) => {
      await vi.advanceTimersByTimeAsync(ms);
    },
  });

  const settle = async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(0);
    await fixture.whenStable();
  };
  // Rendu synchrone : une expiration tombée en fin d'avance planifie un rendu à now + 1 ms que whenStable attendrait.
  const wait = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  };
  const notify = async (kind: NoticeKind, text: string): Promise<void> => {
    store.notify({ kind, text });
    await settle();
  };

  const list = () => view.queryByRole('list', { name: 'Notifications' });
  const toasts = (): HTMLElement[] => {
    const shown = list();
    return shown === null ? [] : within(shown).getAllByRole('listitem');
  };
  const toastTexts = () => toasts().map(normalized);
  const toastWith = (text: string): HTMLElement => {
    const matching = toasts().filter((toast) => normalized(toast).endsWith(` : ${text}`));
    expect(matching.map(normalized)).toHaveLength(1);
    const [only] = matching;
    if (only === undefined) throw new Error(`aucun toast pour « ${text} »`);
    return only;
  };
  const closeOf = (text: string) => within(toastWith(text)).getByRole('button', { name: CLOSE });
  const politeRegion = () => view.getByRole('status');
  const assertiveRegion = () => view.getByRole('alert');

  await settle();
  return {
    fixture,
    host,
    view,
    store,
    user,
    settle,
    wait,
    notify,
    list,
    toasts,
    toastTexts,
    toastWith,
    closeOf,
    politeRegion,
    assertiveRegion,
  };
};

describe('ToastStack', () => {
  let outside: HTMLButtonElement;

  beforeEach(() => {
    vi.useFakeTimers();
    outside = document.createElement('button');
    outside.type = 'button';
    outside.textContent = 'Action hors des toasts';
    document.body.prepend(outside);
  });

  afterEach(() => {
    outside.remove();
    vi.useRealTimers();
  });

  describe('rendu', () => {
    it.each([
      { kind: 'success', label: 'Succès', icon: 'check-circle-fill' },
      { kind: 'info', label: 'Information', icon: 'info-fill' },
      { kind: 'warning', label: 'Avertissement', icon: 'warning-fill' },
      { kind: 'error', label: 'Erreur', icon: 'warning-octagon-fill' },
    ] as const)(
      'montre une notice $kind sous l’intitulé « $label » avec l’icône $icon',
      async ({ kind, label, icon }) => {
        const { notify, toasts, toastTexts } = await showStack();

        await notify(kind, 'Recette enregistrée.');

        const [toast] = toasts();
        expect(toastTexts()).toEqual([`${label} : Recette enregistrée.`]);
        expect(toast === undefined ? [] : spriteIconsIn(toast)).toEqual([icon, 'x']);
        expect(
          Array.from(toast?.querySelectorAll('app-icon svg') ?? []).map((svg) =>
            svg.getAttribute('aria-hidden'),
          ),
        ).toEqual(['true', 'true']);
      },
    );

    it('donne à chaque toast un bouton « Fermer la notification »', async () => {
      const { notify, toasts } = await showStack();
      await notify('success', 'Premier.');
      await notify('error', 'Deuxième.');

      expect(
        toasts().map((toast) =>
          within(toast)
            .getAllByRole('button')
            .map((button) => button.getAttribute('aria-label')),
        ),
      ).toEqual([[CLOSE], [CLOSE]]);
    });

    it('empile au plus trois toasts, le plus ancien en haut', async () => {
      const { notify, toastTexts } = await showStack();

      await notify('success', 'n1');
      await notify('info', 'n2');
      await notify('warning', 'n3');
      await notify('success', 'n4');

      expect(toastTexts()).toEqual(['Information : n2', 'Avertissement : n3', 'Succès : n4']);
    });

    it('garde une erreur affichée quand un quatrième toast arrive', async () => {
      const { notify, toastTexts } = await showStack();

      await notify('error', 'n1');
      await notify('success', 'n2');
      await notify('success', 'n3');
      await notify('success', 'n4');

      expect(toastTexts()).toEqual(['Erreur : n1', 'Succès : n3', 'Succès : n4']);
    });
  });

  describe('fermeture', () => {
    it('retire le toast dont on clique le bouton de fermeture, et la liste avec le dernier', async () => {
      const { notify, user, closeOf, settle, list, store } = await showStack();
      await notify('error', 'Le service est indisponible.');

      await user.click(closeOf('Le service est indisponible.'));
      await settle();

      expect(list()).toBeNull();
      expect(shownNotices(store)).toEqual([]);
    });

    it('ne retire que le toast fermé', async () => {
      const { notify, user, closeOf, settle, toastTexts } = await showStack();
      await notify('success', 'n1');
      await notify('error', 'n2');
      await notify('info', 'n3');

      await user.click(closeOf('n2'));
      await settle();

      expect(toastTexts()).toEqual(['Succès : n1', 'Information : n3']);
    });

    it('ferme avec Échap le toast qui a le focus', async () => {
      const { notify, user, closeOf, settle, toastTexts } = await showStack();
      await notify('success', 'n1');
      await notify('error', 'n2');
      await notify('info', 'n3');
      closeOf('n2').focus();

      await user.keyboard('{Escape}');
      await settle();

      expect(toastTexts()).toEqual(['Succès : n1', 'Information : n3']);
    });

    it('ne ferme rien sur Échap quand le focus est hors des toasts', async () => {
      const { notify, user, settle, toastTexts } = await showStack();
      await notify('error', 'n1');
      await notify('warning', 'n2');
      outside.focus();

      await user.keyboard('{Escape}');
      await settle();

      expect(toastTexts()).toEqual(['Erreur : n1', 'Avertissement : n2']);
    });

    it('ferme seul un succès après 5 s et retire son toast du DOM', async () => {
      const { notify, wait, toastTexts } = await showStack();
      await notify('success', 'Bientôt fermé.');

      await wait(4999);
      const beforeDeadline = toastTexts();
      await wait(1);

      expect(beforeDeadline).toEqual(['Succès : Bientôt fermé.']);
      expect(toastTexts()).toEqual([]);
    });

    it('garde une erreur affichée tant qu’on ne la ferme pas', async () => {
      const { notify, wait, toastTexts } = await showStack();
      await notify('error', 'Réseau indisponible.');

      await wait(3_600_000);

      expect(toastTexts()).toEqual(['Erreur : Réseau indisponible.']);
    });
  });

  describe('pause du minuteur', () => {
    it('suspend la fermeture pendant le survol et la reprend au temps restant', async () => {
      const { notify, user, wait, closeOf, toastTexts } = await showStack();
      await notify('success', 'Survolé.');
      await wait(1000);

      await user.hover(closeOf('Survolé.'));
      await wait(60_000);
      const whileHovered = toastTexts();
      await user.unhover(closeOf('Survolé.'));
      await wait(3999);
      const justBeforeDeadline = toastTexts();
      await wait(1);

      expect(whileHovered).toEqual(['Succès : Survolé.']);
      expect(justBeforeDeadline).toEqual(['Succès : Survolé.']);
      expect(toastTexts()).toEqual([]);
    });

    it('suspend la fermeture tant que le focus est dans le toast et la reprend à sa sortie', async () => {
      const { notify, user, wait, toastTexts } = await showStack();
      await notify('info', 'Focalisé.');
      await wait(1000);
      outside.focus();

      await user.tab();
      await wait(60_000);
      const whileFocused = toastTexts();
      await user.tab({ shift: true });
      await wait(3999);
      const justBeforeDeadline = toastTexts();
      await wait(1);

      expect(document.activeElement).toBe(outside);
      expect(whileFocused).toEqual(['Information : Focalisé.']);
      expect(justBeforeDeadline).toEqual(['Information : Focalisé.']);
      expect(toastTexts()).toEqual([]);
    });

    it('ne reprend pas à la fin du survol tant que le focus reste dans le toast', async () => {
      const { notify, user, wait, closeOf, toastTexts } = await showStack();
      await notify('warning', 'Tenu.');
      await wait(1000);
      outside.focus();
      await user.tab();
      await user.hover(closeOf('Tenu.'));

      await user.unhover(closeOf('Tenu.'));
      await wait(60_000);
      const afterHover = toastTexts();
      await user.tab({ shift: true });
      await wait(6999);
      const justBeforeDeadline = toastTexts();
      await wait(1);

      expect(afterHover).toEqual(['Avertissement : Tenu.']);
      expect(justBeforeDeadline).toEqual(['Avertissement : Tenu.']);
      expect(toastTexts()).toEqual([]);
    });
  });

  describe('focus après la disparition d’un toast', () => {
    it.each([
      { touche: 'Entrée', keys: '{Enter}' },
      { touche: 'Espace', keys: ' ' },
    ])(
      'passe au bouton de fermeture du toast qui prend la place du toast fermé avec $touche',
      async ({ keys }) => {
        const { notify, user, closeOf, settle } = await showStack();
        await notify('error', 'n1');
        await notify('error', 'n2');
        await notify('error', 'n3');
        const close = closeOf('n2');
        outside.focus();
        await user.tab();
        await user.tab();
        const focusedToast = document.activeElement;

        await user.keyboard(keys);
        await settle();

        expect(focusedToast).toBe(close);
        expect(document.activeElement).toBe(closeOf('n3'));
      },
    );

    it('laisse le focus au document après une fermeture à la souris, sans figer le toast voisin', async () => {
      const { notify, user, closeOf, settle, wait, toastTexts } = await showStack();
      await notify('success', 'n1');
      await notify('success', 'n2');
      await notify('success', 'n3');

      await user.click(closeOf('n2'));
      await settle();
      const focusedAfterClose = document.activeElement;
      await wait(4999);
      const justBeforeDeadline = toastTexts();
      await wait(1);

      expect(focusedAfterClose).toBe(document.body);
      expect(justBeforeDeadline).toEqual(['Succès : n1', 'Succès : n3']);
      expect(toastTexts()).toEqual([]);
    });

    it('ne vole pas le focus à l’échéance d’un succès quand l’utilisateur a cliqué hors de la pile', async () => {
      const { notify, user, closeOf, settle, wait, toastTexts } = await showStack();
      await notify('error', 'A');
      await notify('success', 'B');
      await notify('success', 'C');
      await user.click(closeOf('B'));
      await settle();

      await user.click(document.body);
      await settle();
      const focusedAfterLeaving = document.activeElement;
      await wait(4999);
      const justBeforeDeadline = toastTexts();
      await wait(1);

      expect(focusedAfterLeaving).toBe(document.body);
      expect(justBeforeDeadline).toEqual(['Erreur : A', 'Succès : C']);
      expect(toastTexts()).toEqual(['Erreur : A']);
      expect(document.activeElement).toBe(document.body);
    });

    it('ne vole pas le focus ni ne fige un autre succès quand le focus a quitté la pile avant l’échéance', async () => {
      const { notify, user, closeOf, wait, toastTexts } = await showStack();
      await notify('success', 'n1');
      await wait(1000);
      await notify('success', 'n2');
      const close = closeOf('n1');
      outside.focus();
      await user.tab();
      const focusedToast = document.activeElement;

      close.blur();
      await wait(4000);
      const afterFirstDeadline = toastTexts();
      const focusedAfterDeadline = document.activeElement;
      await wait(1000);

      expect(focusedToast).toBe(close);
      expect(afterFirstDeadline).toEqual(['Succès : n2']);
      expect(focusedAfterDeadline).toBe(document.body);
      expect(toastTexts()).toEqual([]);
    });

    it('passe au bouton de fermeture du toast précédent quand le dernier est fermé', async () => {
      const { notify, user, closeOf, settle } = await showStack();
      await notify('error', 'n1');
      await notify('error', 'n2');
      closeOf('n2').focus();

      await user.keyboard('{Escape}');
      await settle();

      expect(document.activeElement).toBe(closeOf('n1'));
    });

    it('rend le focus à l’élément d’où il venait quand le dernier toast est fermé', async () => {
      const { notify, user, settle } = await showStack();
      await notify('error', 'Seul.');
      outside.focus();
      await user.tab();

      await user.keyboard('{Escape}');
      await settle();

      expect(document.activeElement).toBe(outside);
    });

    it('laisse le focus au document quand l’élément d’origine a disparu', async () => {
      const { notify, user, settle, list, closeOf } = await showStack();
      await notify('error', 'Seul.');
      outside.focus();
      await user.tab();
      const focusedToast = document.activeElement;
      const close = closeOf('Seul.');
      outside.remove();

      await user.keyboard('{Escape}');
      await settle();

      expect(focusedToast).toBe(close);
      expect(list()).toBeNull();
      expect(document.activeElement).toBe(document.body);
    });

    it('passe au toast qui prend la place du toast focalisé évincé par un quatrième', async () => {
      const { notify, user, closeOf, toastTexts } = await showStack();
      await notify('success', 'n1');
      await notify('success', 'n2');
      await notify('success', 'n3');
      outside.focus();
      await user.tab();

      await notify('success', 'n4');

      expect(toastTexts()).toEqual(['Succès : n2', 'Succès : n3', 'Succès : n4']);
      expect(document.activeElement).toBe(closeOf('n2'));
    });

    it('laisse le focus sur un toast qui n’est pas évincé', async () => {
      const { notify, closeOf } = await showStack();
      await notify('success', 'n1');
      await notify('success', 'n2');
      await notify('success', 'n3');
      closeOf('n3').focus();

      await notify('success', 'n4');

      expect(document.activeElement).toBe(closeOf('n3'));
    });
  });

  describe('annonce', () => {
    it('expose dès le rendu exactement deux régions vivantes vides, polie et assertive', async () => {
      const { host, politeRegion, assertiveRegion } = await showStack();

      const live = Array.from(host.querySelectorAll('[aria-live]'));
      expect(live).toHaveLength(2);
      expect(live[0]).toBe(politeRegion());
      expect(live[1]).toBe(assertiveRegion());
      expect(live.map((region) => region.getAttribute('aria-live'))).toEqual([
        'polite',
        'assertive',
      ]);
      expect(live.map((region) => region.getAttribute('aria-atomic'))).toEqual(['true', 'true']);
      expect(live.map(normalized)).toEqual(['', '']);
    });

    it.each([
      { kind: 'success', polite: 'Succès : Fait.', assertive: '' },
      { kind: 'info', polite: 'Information : Fait.', assertive: '' },
      { kind: 'warning', polite: 'Avertissement : Fait.', assertive: '' },
      { kind: 'error', polite: '', assertive: 'Erreur : Fait.' },
    ] as const)(
      'annonce une notice $kind dans sa seule région, préfixée de son intitulé',
      async ({ kind, polite, assertive }) => {
        const { notify, politeRegion, assertiveRegion } = await showStack();

        await notify(kind, 'Fait.');

        expect(normalized(politeRegion())).toBe(polite);
        expect(normalized(assertiveRegion())).toBe(assertive);
      },
    );

    it('ne met dans les régions que le texte annoncé, sans bouton', async () => {
      const { notify, politeRegion, assertiveRegion } = await showStack();

      await notify('success', 'Succès annoncé.');
      await notify('error', 'Erreur annoncée.');

      expect(within(politeRegion()).queryAllByRole('button')).toEqual([]);
      expect(within(assertiveRegion()).queryAllByRole('button')).toEqual([]);
    });

    it('garde les mêmes régions après l’arrivée et la fermeture d’une notice, vidées', async () => {
      const { notify, user, closeOf, settle, politeRegion, assertiveRegion } = await showStack();
      const polite = politeRegion();
      const assertive = assertiveRegion();
      await notify('error', 'Erreur.');
      await notify('success', 'Succès.');

      await user.click(closeOf('Erreur.'));
      await user.click(closeOf('Succès.'));
      await settle();

      expect(politeRegion()).toBe(polite);
      expect(assertiveRegion()).toBe(assertive);
      expect([polite.isConnected, assertive.isConnected]).toEqual([true, true]);
      expect([normalized(polite), normalized(assertive)]).toEqual(['', '']);
    });

    it('ne fait d’aucun toast visible une région vivante', async () => {
      const { host, notify, list } = await showStack();

      await notify('success', 'n1');
      await notify('warning', 'n2');
      await notify('error', 'n3');

      expect(host.querySelectorAll('[aria-live]')).toHaveLength(2);
      expect(
        Array.from(
          list()?.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="log"]') ??
            [],
        ),
      ).toEqual([]);
      expect(list()?.getAttribute('role') ?? null).toBeNull();
    });
  });

  it.each([
    { cas: 'sans notice', kinds: [] },
    {
      cas: 'avec un succès, une information et un avertissement',
      kinds: ['success', 'info', 'warning'],
    },
    { cas: 'avec une erreur', kinds: ['error'] },
  ] as const)(
    'ne présente aucune violation WCAG 2.2 AA détectable par axe $cas',
    async ({ kinds }) => {
      const { host, notify, toasts } = await showStack();
      for (const [index, kind] of kinds.entries()) {
        await notify(kind, `${LABEL[kind]} numéro ${String(index + 1)}.`);
      }

      vi.useRealTimers();
      const results = await axe.run(host, AXE_OPTIONS);

      expect(host.querySelectorAll('[aria-live]')).toHaveLength(2);
      expect(toasts()).toHaveLength(kinds.length);
      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    },
  );
});
