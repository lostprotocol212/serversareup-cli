import { Command } from 'commander';
import { createClient } from '../client.js';
import { formatTable, formatJson } from '../format.js';

export function registerSnapshotCommands(program: Command): void {
  const snapshots = program
    .command('snapshots')
    .description('Instance snapshot management');

  snapshots
    .command('list <instanceId>')
    .alias('ls')
    .description('List snapshots for an instance')
    .option('--json', 'Output as JSON')
    .action(async (instanceId: string, opts: { json?: boolean }) => {
      const client = createClient();
      const list = await client.listSnapshots(instanceId);
      if (opts.json) {
        console.log(formatJson(list));
        return;
      }
      if (list.length === 0) {
        console.log('No snapshots found.');
        return;
      }
      formatTable(
        list.map((s) => ({
          id: s.id,
          name: s.name,
          status: s.status,
          created: s.createdAt?.slice(0, 10) ?? '',
        })),
        ['id', 'name', 'status', 'created'],
      );
    });

  snapshots
    .command('create <instanceId>')
    .description('Create a snapshot')
    .option('--name <name>', 'Snapshot name (required by API if not auto-generated)')
    .option('--description <text>', 'Snapshot description')
    .option('--json', 'Output as JSON')
    .action(async (instanceId: string, opts: { name?: string; description?: string; json?: boolean }) => {
      const client = createClient();
      const snapshot = await client.createSnapshot(instanceId, {
        name: opts.name,
        description: opts.description,
      });
      if (opts.json) {
        console.log(formatJson(snapshot));
        return;
      }
      console.log(`Snapshot created: ${snapshot.name} (${snapshot.status})`);
    });
}