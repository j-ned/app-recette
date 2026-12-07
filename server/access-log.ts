const RESET_LINK_TOKEN = /^(\/api\/auth\/reset-password\/)[^/]+/;

/**
 * Ligne du journal d'accès telle que la compose le `logger` de Hono (`préfixe méthode cible …`),
 * sans ce qui vaut identifiant : la chaîne de requête porte les jetons des liens envoyés par email
 * et les termes de recherche, et le lien de réinitialisation porte son jeton dans le chemin.
 */
export function redactAccessLogLine(line: string): string {
  const [prefix, method, target, ...rest] = line.split(' ');
  if (prefix === undefined || method === undefined || target === undefined) return line;
  const path = (target.split('?')[0] ?? target).replace(RESET_LINK_TOKEN, '$1[masqué]');
  return [prefix, method, path, ...rest].join(' ');
}
