import { describe, expect, it } from 'vitest';
import { poolOptions } from './client.js';

const URL = 'postgresql://db.internal:5432/recetteflix';

describe('Délais des connexions PostgreSQL', () => {
  it('borne une requête de l’API : attente d’une connexion, instruction, verrou et transaction oubliée', () => {
    expect(poolOptions(URL, 'request')).toEqual({
      connectionString: URL,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 15_000,
      lock_timeout: 5_000,
      idle_in_transaction_session_timeout: 30_000,
    });
  });

  it('ne borne pas la durée d’une instruction de maintenance (migration, purge), seulement l’attente d’une connexion', () => {
    expect(poolOptions(URL, 'maintenance')).toEqual({
      connectionString: URL,
      connectionTimeoutMillis: 5_000,
    });
  });
});
