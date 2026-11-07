import { TestBed } from '@angular/core/testing';
import { NotificationStore } from './notification-store';

describe('NotificationStore', () => {
  const store = () => TestBed.inject(NotificationStore);

  it('n’a aucun message au démarrage', () => {
    expect(store().current()).toBeNull();
  });

  it.each(['info', 'error'] as const)('expose le message %s notifié', (kind) => {
    store().notify(kind, 'Recette enregistrée.');

    expect(store().current()).toEqual({ kind, text: 'Recette enregistrée.' });
  });

  it('remplace le message courant par le plus récent', () => {
    store().notify('error', 'Le service est indisponible. Réessayez plus tard.');

    store().notify('info', 'Recette enregistrée.');

    expect(store().current()).toEqual({ kind: 'info', text: 'Recette enregistrée.' });
  });

  it('retire le message courant', () => {
    store().notify('error', 'Cette action ne vous est pas autorisée.');

    store().dismiss();

    expect(store().current()).toBeNull();
  });
});
