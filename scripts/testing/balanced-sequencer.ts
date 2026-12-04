import { readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';
import { z } from 'zod';
import { balanceShards, weightsOf } from './server-shards.js';

export const DURATIONS_FILE = new URL('./server-test-durations.json', import.meta.url);

export const DurationsSchema = z.record(z.string(), z.number().nonnegative());

// Le découpage par défaut de Vitest répartit le même nombre de fichiers par shard, sans regarder
// leur durée : un shard peut cumuler les fichiers lents. On répartit plutôt les durées mesurées.
export class BalancedSequencer extends BaseSequencer {
  override shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { root, shard } = this.ctx.config;
    if (shard === undefined) return super.shard(files);
    const pathOf = (spec: TestSpecification): string =>
      relative(root, spec.moduleId).split(sep).join('/');
    const durations = DurationsSchema.parse(JSON.parse(readFileSync(DURATIONS_FILE, 'utf8')));
    const paths = [...new Set(files.map(pathOf))];
    const weights = weightsOf(paths, durations, (path) => statSync(join(root, path)).size);
    const mine = new Set(balanceShards(weights, shard.count)[shard.index - 1]);
    return Promise.resolve(files.filter((spec) => mine.has(pathOf(spec))));
  }
}
