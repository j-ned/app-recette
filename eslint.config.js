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

export default defineConfig(
  { ignores: ['dist/', '.angular/', 'coverage/', 'node_modules/', '.claude/'] },
  {
    files: ['**/*.ts'],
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
    // Les outils (Vitest, drizzle-kit) et les fonctions Vercel (api/) imposent un export default.
    files: ['*.config.ts', 'api/**/*.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    files: ['src/**/*.ts'],
    rules: { 'no-console': ['error', { allow: ['error'] }], 'no-alert': 'error' },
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
