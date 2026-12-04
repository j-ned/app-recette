// Relit un rapport JSON de Vitest (suite serveur complète) et enregistre la durée de chaque
// fichier, qui sert à équilibrer les shards de la CI. Usage : pnpm test:server:durations
import { readFileSync, writeFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { z } from 'zod';
import { DURATIONS_FILE } from './testing/balanced-sequencer.js';

const ReportSchema = z.object({
  testResults: z.array(z.object({ name: z.string(), startTime: z.number(), endTime: z.number() })),
});

const reportPath = process.argv[2];
if (reportPath === undefined) throw new Error('chemin du rapport JSON de Vitest attendu');

const report = ReportSchema.parse(JSON.parse(readFileSync(reportPath, 'utf8')));
const durations = Object.fromEntries(
  report.testResults
    .map(({ name, startTime, endTime }): [string, number] => [
      relative(process.cwd(), name).split(sep).join('/'),
      Math.max(0, Math.round(endTime - startTime)),
    ])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
);

writeFileSync(DURATIONS_FILE, `${JSON.stringify(durations, null, 2)}\n`);
process.stdout.write(`${String(Object.keys(durations).length)} fichiers mesurés\n`);
