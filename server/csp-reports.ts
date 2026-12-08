import { z } from 'zod';
import type { CspViolationEvent } from './security-log.js';

/** Chemin de collecte annoncé par la directive `report-uri` du site. */
export const CSP_REPORT_PATH = '/api/csp-reports';

const DirectiveSchema = z.string().regex(/^[a-z][a-z-]{0,63}$/);

/** Enveloppe `application/csp-report` envoyée par les navigateurs pour `report-uri`. */
const CspReportSchema = z.object({
  'csp-report': z.object({
    'effective-directive': DirectiveSchema,
    'blocked-uri': z.string().max(2048).default(''),
  }),
});

const BLOCKED_KEYWORDS = new Set(['inline', 'eval', 'data', 'blob', 'self', 'wasm-eval']);

/** Une origine ou un mot-clé du navigateur : chemin et paramètres peuvent porter un jeton. */
function blockedSource(blocked: string): string {
  if (BLOCKED_KEYWORDS.has(blocked)) return blocked;
  if (!URL.canParse(blocked)) return 'other';
  const { origin, protocol } = new URL(blocked);
  return origin === 'null' ? protocol.replace(/:$/, '') : origin;
}

/**
 * Le rapport vient d'un navigateur sans session, donc de n'importe qui : rien de son texte libre
 * n'entre au journal, ni la page d'origine ni l'extrait de script.
 */
export function cspViolationOf(body: unknown): CspViolationEvent | null {
  const parsed = CspReportSchema.safeParse(body);
  if (!parsed.success) return null;
  const report = parsed.data['csp-report'];
  return {
    action: 'csp-violation',
    outcome: 'refused',
    directive: report['effective-directive'],
    blocked: blockedSource(report['blocked-uri']),
  };
}
