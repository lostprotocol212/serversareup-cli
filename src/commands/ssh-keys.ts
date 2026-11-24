import { Command } from 'commander';
import { createClient } from '../client.js';
import { formatTable, formatJson } from '../format.js';

export function registerSSHKeyCommands(program: Command): void {
  const keys = program
    .command('ssh-keys')
    .alias('keys')
    .description('Manage SSH keys');

  keys
    .command('list')
    .alias('ls')
    .description('List your SSH keys')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      const client = createClient();
      const list = await client.listSSHKeys();

      if (opts.json) {
        console.log(formatJson(list));
        return;
      }
      if (list.length === 0) {
        console.log('No SSH keys found.');
        return;
      }
      formatTable(
        list.map((k) => ({
          id: k.id,
          name: k.name,
          fingerprint: k.fingerprint,
          status: k.status ?? '-',
        })),
        ['id', 'name', 'fingerprint', 'status'],
      );
    });
}
