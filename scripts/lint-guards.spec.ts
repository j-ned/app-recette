import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../', import.meta.url));

// Le lint typé exige un fichier connu du projet TypeScript : l'échantillon emprunte le chemin du point d'entrée.
const FRONT_FILE = 'src/main.ts';

const NATIVE_DIALOGS = [
  'export function ask(): void {',
  "  alert('Bon appétit !');",
  "  confirm('Supprimer ?');",
  "  window.prompt('Titre ?');",
  '}',
  '',
].join('\n');

describe('Garde de lint — boîtes natives du navigateur', () => {
  it('refuse en erreur alert, confirm et window.prompt dans le code front', async () => {
    const eslint = new ESLint({ cwd: root });

    const [result] = await eslint.lintText(NATIVE_DIALOGS, { filePath: FRONT_FILE });

    expect(result?.fatalErrorCount).toBe(0);
    expect(
      result?.messages
        .filter((message) => message.ruleId === 'no-alert')
        .map(({ line, severity }) => ({ line, severity })),
    ).toEqual([
      { line: 2, severity: 2 },
      { line: 3, severity: 2 },
      { line: 4, severity: 2 },
    ]);
  });
});
