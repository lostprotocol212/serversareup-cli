import { Command } from 'commander';
import { createClient } from '../client.js';
import { formatTable, formatJson } from '../format.js';

export function registerBackupCommands(program: Command): void {
  const backups = program
    .command('backups')
    .description('Instance backup management');

  backups
    .command('sources')
    .description('Find managed volumes and lineage IDs for a backup policy purchase (instances:read)')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      const sources = await createClient().listBackupSources();
      if (opts.json) return console.log(formatJson(sources));
      if (!sources.length) return console.log('No managed Linux data volumes found.');
      formatTable(sources.map(source => ({ lineageId: source.lineageId, instance: source.instanceName,
        mount: source.mountPath, GiB: source.sizeGiB, os: source.selectedOs })), ['lineageId', 'instance', 'mount', 'GiB', 'os']);
    });

  backups
    .command('quote <lineageId>')
    .description('Check a source and backup tier at the exact monthly price without purchasing')
    .requiredOption('--product <slug>', 'Backup policy product slug, for example backup-standard')
    .option('--json', 'Output the quote and unaccepted order draft as JSON')
    .action(async (lineageId: string, opts: { product: string; json?: boolean }) => {
      const quote = await createClient().quoteBackupPolicy(opts.product, lineageId);
      if (opts.json) return console.log(formatJson(quote));
      console.log(`${opts.product}: $${(quote.price.amountCents / 100).toFixed(2)}/month for ${quote.source.sizeGiB} GiB at ${quote.source.mountPath}`);
      console.log(`${quote.policy.maximumRecoveryPoints} recovery points; maximum age ${quote.policy.maximumAgeMinutes / 1440} days.`);
      console.log(quote.checkout.instructions);
    });

  backups
    .command('list <instanceId>')
    .alias('ls')
    .description('List backups for an instance')
    .option('--json', 'Output as JSON')
    .action(async (instanceId: string, opts: { json?: boolean }) => {
      const client = createClient();
      const list = await client.listBackups(instanceId);
      if (opts.json) {
        console.log(formatJson(list));
        return;
      }
      if (list.length === 0) {
        console.log('No backups found.');
        return;
      }
      formatTable(
        list.map((b) => ({
          id: b.id,
          name: b.name,
          status: b.status,
          created: b.createdAt.slice(0, 10),
        })),
        ['id', 'name', 'status', 'created'],
      );
    });

  backups
    .command('create <instanceId>')
    .description('Create a backup')
    .option('--notes <text>', 'Backup notes')
    .option('--json', 'Output as JSON')
    .action(async (instanceId: string, opts: { notes?: string; json?: boolean }) => {
      const client = createClient();
      const backup = await client.createBackup(instanceId, { notes: opts.notes });
      if (opts.json) {
        console.log(formatJson(backup));
        return;
      }
      console.log(`Backup created: ${backup.id} (${backup.status})`);
    });
}
