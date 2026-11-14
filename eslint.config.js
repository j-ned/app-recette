// @ts-check
import eslint from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import angular from 'angular-eslint';
import vitest from '@vitest/eslint-plugin';
import aak, {
  aakAngularRules,
  aakAngularTemplateRules,
  aakImmutabilityRules,
  aakTemplateA11yRules,
  aakTestRules,
  aakZonelessRules,
} from './.claude/eslint/aak-conventions.mjs';

// L'export `z` de Zod est un objet espace de noms : l'importer par son nom empêche esbuild d'élaguer
// Zod, qui embarque alors ses ~40 traductions et son JSON Schema dans le bundle initial (~330 kB).
// `no-restricted-imports` refuserait aussi `import * as z`, d'où cette règle ciblée.
const zodNamespaceImport = {
  meta: {
    type: 'problem',
    messages: { named: "Importer Zod en espace de noms : `import * as z from 'zod'`." },
    schema: [],
  },
  create(context) {
    return {
      /** @param {import('estree').ImportDeclaration} node */
      ImportDeclaration(node) {
        if (node.source.value !== 'zod') return;
        for (const specifier of node.specifiers) {
          if (
            specifier.type === 'ImportSpecifier' &&
            specifier.imported.type === 'Identifier' &&
            specifier.imported.name === 'z'
          ) {
            context.report({ node: specifier, messageId: 'named' });
          }
        }
      },
    };
  },
};

export default defineConfig(
  { ignores: ['dist/', '.angular/', 'coverage/', 'node_modules/', '.claude/', 'api/_bundle/'] },
  {
    files: ['**/*.ts', '**/*.mts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      angular.configs.tsRecommended,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: 'app', style: 'camelCase' },
      ],
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: 'app', style: 'kebab-case' },
      ],
      '@typescript-eslint/no-floating-promises': 'error',
      // Les nombres s'interpolent sans ambiguïté ; seuls objets/unions douteux sont refusés.
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // `str || 'défaut'` traite volontairement la chaîne vide comme absente.
      '@typescript-eslint/prefer-nullish-coalescing': [
        'error',
        { ignorePrimitives: { string: true } },
      ],
      '@typescript-eslint/no-extraneous-class': 'off',
      ...aakAngularRules,
      ...aakImmutabilityRules,
      ...aakZonelessRules,
    },
  },
  ...aak,
  {
    // Les outils (Vitest, drizzle-kit) imposent un export default.
    files: ['*.config.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    files: ['src/**/*.ts'],
    plugins: { local: { rules: { 'zod-namespace-import': zodNamespaceImport } } },
    rules: {
      'no-console': ['error', { allow: ['error'] }],
      'no-alert': 'error',
      'local/zod-namespace-import': 'error',
    },
  },
  {
    // Logs de démarrage et d'exploitation du serveur : canal assumé, pas un résidu.
    files: ['server/**/*.ts'],
    rules: { 'no-console': ['error', { allow: ['info', 'warn', 'error'] }] },
  },
  {
    files: ['**/*.spec.ts'],
    plugins: { vitest },
    languageOptions: { globals: vitest.environments.env.globals },
    rules: { ...aakTestRules },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: { ...aakTemplateA11yRules, ...aakAngularTemplateRules },
  },
);
