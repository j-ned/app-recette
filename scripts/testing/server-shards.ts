export interface WeightedFile {
  readonly path: string;
  readonly weight: number;
}

const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// Glouton « le plus lourd d'abord, dans le shard le moins chargé ». Chaque job de la CI le
// recalcule seul : le résultat ne doit dépendre que des poids et des chemins, jamais de l'ordre.
export function balanceShards(files: readonly WeightedFile[], count: number): string[][] {
  const shards = Array.from({ length: count }, () => ({ load: 0, paths: [] as string[] }));
  const heaviestFirst = [...files].sort((a, b) => b.weight - a.weight || byPath(a.path, b.path));
  for (const file of heaviestFirst) {
    const lightest = shards.reduce((min, shard) => (shard.load < min.load ? shard : min));
    lightest.load += file.weight;
    lightest.paths.push(file.path);
  }
  return shards.map(({ paths }) => paths);
}

// Un fichier jamais mesuré est estimé d'après sa taille, au rythme moyen des fichiers mesurés.
export function weightsOf(
  paths: readonly string[],
  durations: Readonly<Record<string, number>>,
  sizeOf: (path: string) => number,
): WeightedFile[] {
  const measured = paths.filter((path) => durations[path] !== undefined);
  const measuredTime = measured.reduce((sum, path) => sum + (durations[path] ?? 0), 0);
  const measuredSize = measured.reduce((sum, path) => sum + sizeOf(path), 0);
  const msPerByte = measuredSize > 0 ? measuredTime / measuredSize : 1;
  return paths.map((path) => ({ path, weight: durations[path] ?? sizeOf(path) * msPerByte }));
}
