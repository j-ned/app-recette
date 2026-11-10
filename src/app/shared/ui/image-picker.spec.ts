import { inputBinding, outputBinding, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { UploadState } from '../../features/uploads/domain/upload-state';
import { aPhotoFile } from '../../features/uploads/testing/fake-image-encoder';
import { ImagePicker } from './image-picker';

const LABEL = 'Envoyer une photo';
const PREVIEW_ALT = 'Aperçu de la photo choisie';
const PREVIEW_URL = 'blob:http://localhost/photo-1';
const READY: UploadState = {
  status: 'ready',
  uploadId: '0b9c6c1e-3f0a-4c5e-9a1b-000000000001',
  publicUrl: 'https://recetteflix.test/photos/recipes/0b9c6c1e-3f0a-4c5e-9a1b-000000000001.webp',
  previewUrl: PREVIEW_URL,
  bytes: 319_488,
};
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const showPicker = async (initial: UploadState = { status: 'idle' }, initiallyAvailable = true) => {
  const state = signal<UploadState>(initial);
  const available = signal(initiallyAvailable);
  const fileChosen = vi.fn<(file: File) => void>();
  const cleared = vi.fn<() => void>();
  const fixture = TestBed.createComponent(ImagePicker, {
    bindings: [
      inputBinding('state', state),
      inputBinding('label', () => LABEL),
      inputBinding('previewAlt', () => PREVIEW_ALT),
      inputBinding('available', available),
      outputBinding('fileChosen', fileChosen),
      outputBinding('cleared', cleared),
    ],
  });
  await fixture.whenStable();
  const host = fixture.nativeElement as HTMLElement;
  const show = async (next: UploadState) => {
    state.set(next);
    await fixture.whenStable();
  };
  return { host, view: within(host), fileChosen, cleared, show };
};

const valueOf = (bar: HTMLElement) => (bar instanceof HTMLProgressElement ? bar.value : Number.NaN);

const statusIn = (host: HTMLElement): HTMLElement | undefined => {
  const [region, ...others] = within(host).getAllByRole('status');
  expect(others).toStrictEqual([]);
  expect(region?.getAttribute('aria-live')).toBe('polite');
  return region;
};

const violationsIn = async (host: HTMLElement) =>
  (await axe.run(host, AXE_OPTIONS)).violations.map(
    (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );

describe('ImagePicker', () => {
  it('propose un champ fichier nommé, réservé aux images', async () => {
    const { view } = await showPicker();

    const field = view.getByLabelText(LABEL);

    expect(field.getAttribute('type')).toBe('file');
    expect(field.getAttribute('accept')).toBe('image/*');
    expect(view.queryByRole('progressbar')).toBeNull();
    expect(view.queryByRole('alert')).toBeNull();
    expect(view.queryByRole('img')).toBeNull();
  });

  it('se laisse atteindre au clavier', async () => {
    const { view } = await showPicker();

    await userEvent.tab();

    expect(document.activeElement).toBe(view.getByLabelText(LABEL));
  });

  it('transmet le fichier choisi', async () => {
    const { view, fileChosen } = await showPicker();
    const file = aPhotoFile();

    await userEvent.upload(view.getByLabelText(LABEL), file);

    expect(fileChosen).toHaveBeenCalledExactlyOnceWith(file);
  });

  it('transmet de nouveau le même fichier choisi une seconde fois', async () => {
    const { view, fileChosen } = await showPicker();
    const file = aPhotoFile();

    await userEvent.upload(view.getByLabelText(LABEL), file);
    await userEvent.upload(view.getByLabelText(LABEL), file);

    expect(fileChosen.mock.calls).toStrictEqual([[file], [file]]);
  });

  it('annonce la préparation de la photo dans une région de statut polie', async () => {
    const { host } = await showPicker({ status: 'preparing' });

    expect(statusIn(host)?.textContent.trim()).toBe('Préparation de la photo…');
  });

  it('expose la progression de l’envoi dans une barre native nommée, sans ARIA redondant', async () => {
    const { view, host } = await showPicker({ status: 'uploading', ratio: 0.42 });

    const bar = view.getByRole('progressbar', { name: 'Envoi de la photo' });

    expect(valueOf(bar)).toBe(42);
    expect(bar.hasAttribute('aria-valuenow')).toBe(false);
    expect(statusIn(host)?.textContent.trim()).toBe('Envoi : 42 %');
  });

  it('suit l’avancée de l’envoi', async () => {
    const { view, host, show } = await showPicker({ status: 'uploading', ratio: 0 });

    await show({ status: 'uploading', ratio: 0.5 });

    expect(valueOf(view.getByRole('progressbar', { name: 'Envoi de la photo' }))).toBe(50);
    expect(statusIn(host)?.textContent.trim()).toBe('Envoi : 50 %');
  });

  it('annonce chaque étape dans la même région de statut, présente dès le repos', async () => {
    const { host, show } = await showPicker();
    const region = statusIn(host);
    const announced = [region?.textContent.trim()];

    await show({ status: 'preparing' });
    announced.push(statusIn(host)?.textContent.trim());
    await show({ status: 'uploading', ratio: 0.42 });
    announced.push(statusIn(host)?.textContent.trim());

    expect(announced).toStrictEqual(['', 'Préparation de la photo…', 'Envoi : 42 %']);
    expect(statusIn(host)).toBe(region);
  });

  it('montre l’aperçu de la photo envoyée, décrit, avec son poids', async () => {
    const { view } = await showPicker(READY);

    const preview = view.getByRole('img', { name: PREVIEW_ALT });

    expect(preview.getAttribute('src')).toBe(PREVIEW_URL);
    expect(view.getByText(/^312\s*Ko$/)).toBeTruthy();
    expect(view.queryByRole('progressbar')).toBeNull();
  });

  it('retire la photo à la demande', async () => {
    const { view, cleared } = await showPicker(READY);

    await userEvent.click(view.getByRole('button', { name: 'Retirer la photo' }));

    expect(cleared).toHaveBeenCalledOnce();
  });

  it.each<[string, UploadState, string]>([
    [
      'une photo trop lourde',
      { status: 'failed', reason: { kind: 'too-large', bytes: 1_699_840, maxBytes: 1_572_864 } },
      'Photo trop lourde : 1660 Ko après optimisation, la limite est de 1536 Ko.',
    ],
    [
      'un fichier illisible',
      { status: 'failed', reason: { kind: 'unreadable' } },
      'Format de photo illisible. Choisissez une image JPEG, PNG ou WebP.',
    ],
  ])('annonce l’échec pour %s dans une alerte', async (_cas, failed, message) => {
    const { view } = await showPicker(failed);

    expect(view.getAllByRole('alert').map((alert) => alert.textContent.trim())).toStrictEqual([
      message,
    ]);
    expect(view.getByLabelText(LABEL)).toBeTruthy();
  });

  it('dit que l’envoi est indisponible et ne propose aucun champ fichier', async () => {
    const { view, host } = await showPicker({ status: 'idle' }, false);

    expect(view.getByText('L’envoi de photo est indisponible, collez une URL.')).toBeTruthy();
    expect(view.queryByLabelText(LABEL)).toBeNull();
    expect(host.querySelector('input[type="file"]')).toBeNull();
  });

  it.each<[string, UploadState, string]>([
    ['au repos', { status: 'idle' }, 'input[type="file"]'],
    ['pendant l’envoi', { status: 'uploading', ratio: 0.42 }, '[role="progressbar"], progress'],
    ['avec l’aperçu', READY, 'img'],
    ['après un échec', { status: 'failed', reason: { kind: 'unreadable' } }, '[role="alert"]'],
  ])('ne présente aucune violation axe %s', async (_cas, state, shown) => {
    const { host } = await showPicker(state);

    expect(host.querySelector(shown)).not.toBeNull();
    expect(await violationsIn(host)).toStrictEqual([]);
  });
});
