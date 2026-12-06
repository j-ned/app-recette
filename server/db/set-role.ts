import * as dotenv from 'dotenv';
import { z } from 'zod';
import { assignRole } from '../admin/role-assignment.js';
import { parseSetRoleArgs } from '../admin/set-role-args.js';
import { systemClock } from '../rate-limit.js';
import { consoleSecurityLog, type AdminAuditEvent } from '../security-log.js';
import { createDatabase } from './client.js';

dotenv.config({ quiet: true });

const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ }).parse(process.env['DATABASE_URL'], {
  error: () => 'DATABASE_URL (postgresql://…) est requise pour changer un rôle',
});

function journal(event: Omit<AdminAuditEvent, 'action' | 'at'>): void {
  consoleSecurityLog.record({
    action: 'admin-role-change',
    ...event,
    at: new Date(systemClock.now()).toISOString(),
  });
}

const args = parseSetRoleArgs(process.argv.slice(2));
if (args.kind === 'refused') {
  console.error(args.reason);
  journal({ outcome: 'refused' });
  process.exit(1);
}

// L'hôte seul : l'URL complète porte les identifiants de la base.
console.info(`Base visée : ${new URL(databaseUrl).host}`);
const db = createDatabase(databaseUrl);
const outcome = await assignRole(db, args).finally(() => db.$client.end());
switch (outcome.kind) {
  case 'updated':
    console.info(`Rôle ${args.role} attribué.`);
    journal({ outcome: 'succeeded', targetId: outcome.userId });
    break;
  case 'unchanged':
    console.info(`Le compte a déjà le rôle ${args.role} : rien n’a été modifié.`);
    break;
  case 'not-found':
    console.error('Aucun compte ne correspond à cet email.');
    journal({ outcome: 'refused' });
    process.exit(1);
}
