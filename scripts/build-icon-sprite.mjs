import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WEIGHTS = new Set(['bold', 'fill']);
const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PHOSPHOR_SVG = /^\s*<svg\b[^>]*\bviewBox="0 0 256 256"[^>]*>([\s\S]*)<\/svg>\s*$/;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

const entriesOf = (manifest) => {
  if (!isRecord(manifest)) {
    throw new Error('Liste d’icônes : un objet { "<nom>": { phosphor, weight } } est attendu.');
  }
  const entries = Object.entries(manifest).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (entries.length === 0) throw new Error('Liste d’icônes vide.');
  return entries.map(([name, entry]) => {
    if (!KEBAB_CASE.test(name)) {
      throw new Error(`Icône « ${name} » : le nom doit être en kebab-case.`);
    }
    if (
      !isRecord(entry) ||
      typeof entry.phosphor !== 'string' ||
      !KEBAB_CASE.test(entry.phosphor) ||
      !WEIGHTS.has(entry.weight)
    ) {
      throw new Error(
        `Icône « ${name} » : attendu { "phosphor": "<icône>", "weight": "bold" | "fill" }.`,
      );
    }
    return { name, phosphor: entry.phosphor, weight: entry.weight };
  });
};

const drawingOf = ({ name, phosphor, weight }, readIcon) => {
  const source = readIcon(phosphor, weight);
  if (source === undefined) {
    throw new Error(`Icône « ${name} » : Phosphor ne connaît pas « ${phosphor} » en ${weight}.`);
  }
  const body = PHOSPHOR_SVG.exec(source)?.[1]?.trim();
  if (body === undefined || body === '') {
    throw new Error(`Icône « ${name} » : dessin Phosphor « ${phosphor} » illisible.`);
  }
  return body;
};

export const buildSprite = (manifest, readIcon) => {
  const icons = entriesOf(manifest);
  const symbols = icons.map(
    (icon) =>
      `<symbol id="${icon.name}" viewBox="0 0 256 256">${drawingOf(icon, readIcon)}</symbol>`,
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">\n${symbols.join('\n')}\n</svg>\n`;
  const fileName = `sprite.${createHash('sha256').update(svg).digest('hex').slice(0, 12)}.svg`;
  const typesSource = [
    '// Généré par `pnpm icons:build` depuis icons.manifest.json : ne pas modifier à la main.',
    `export type IconName = ${icons.map(({ name }) => `'${name}'`).join(' | ')};`,
    `export const ICON_SPRITE_URL = '/icons/${fileName}';`,
    '',
  ].join('\n');
  return { svg, typesSource, fileName };
};

const root = new URL('../', import.meta.url);
const SPRITE_DIR = new URL('public/icons/', root);
const MANIFEST = new URL('src/app/shared/ui/icon/icons.manifest.json', root);
const TYPES = new URL('src/app/shared/ui/icon/icon-sprite.generated.ts', root);
const PHOSPHOR_ASSETS = new URL('node_modules/@phosphor-icons/core/assets/', root);

const unlessMissing = (read) => {
  try {
    return read();
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
};

const readIfPresent = (url) => unlessMissing(() => readFileSync(url, 'utf8'));

const readPhosphorIcon = (phosphor, weight) =>
  readIfPresent(new URL(`${weight}/${phosphor}-${weight}.svg`, PHOSPHOR_ASSETS));

const generate = async () => {
  const { format, resolveConfig } = await import('prettier');
  const typesPath = fileURLToPath(TYPES);
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  const sprite = buildSprite(manifest, readPhosphorIcon);
  const typesSource = await format(sprite.typesSource, {
    ...(await resolveConfig(typesPath)),
    filepath: typesPath,
  });
  return { ...sprite, typesSource };
};

const spriteFiles = () => unlessMissing(() => readdirSync(SPRITE_DIR)) ?? [];

const build = async () => {
  const { svg, typesSource, fileName } = await generate();
  mkdirSync(SPRITE_DIR, { recursive: true });
  for (const stale of spriteFiles()) {
    if (stale !== fileName) rmSync(new URL(stale, SPRITE_DIR));
  }
  writeFileSync(new URL(fileName, SPRITE_DIR), svg);
  writeFileSync(TYPES, typesSource);
  console.info(`Icônes : public/icons/${fileName} et icon-sprite.generated.ts régénérés.`);
};

const check = async () => {
  const { svg, typesSource, fileName } = await generate();
  const problems = [];
  if (readIfPresent(new URL(fileName, SPRITE_DIR)) !== svg) {
    problems.push(`public/icons/${fileName} absent ou différent de la liste`);
  }
  const strays = spriteFiles().filter((file) => file !== fileName);
  if (strays.length > 0) problems.push(`fichiers en trop dans public/icons : ${strays.join(', ')}`);
  if (readIfPresent(TYPES) !== typesSource) {
    problems.push('icon-sprite.generated.ts absent ou différent de la liste');
  }
  if (problems.length > 0) {
    console.error(
      `Icônes désynchronisées (lancer « pnpm icons:build ») :\n- ${problems.join('\n- ')}`,
    );
    process.exit(1);
  }
  console.info(`Icônes : public/icons/${fileName} et icon-sprite.generated.ts à jour.`);
};

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await (process.argv.includes('--check') ? check() : build());
}
