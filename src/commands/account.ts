import { Command } from 'commander';
import { createClient } from '../client.js';
import { formatJson } from '../format.js';

export function registerAccountCommand(program: Command): void {
  program
    .command('account')
    .alias('me')
    .description('Show account information for the active token')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      const client = createClient();
      const account = await client.getAccount();

      if (opts.json) {
        console.log(formatJson(account));
        return;
      }
      console.log(`Email:      ${account.email}`);
      console.log(`Name:       ${account.name ?? '-'}`);
      console.log(`Role:       ${account.role}`);
      console.log(`Instances:  ${account.resources.instances}`);
      console.log(`SSH keys:   ${account.resources.sshKeys}`);
      console.log(`Orders:     ${account.resources.orders}`);
    });
}
