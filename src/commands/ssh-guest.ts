/** Published SSH endpoints and guest command execution through the customer API. */
import { Command } from 'commander';
import { createClient } from '../client.js';
import { resolveCredentials } from '../config.js';
import { formatJson } from '../format.js';

export function registerSshGuestCommands(program: Command): void {
  const instances = program.commands.find((command) => command.name() === 'instances')!;
  instances.command('ssh <id>').description('Show the published SSH endpoint and host-key pin')
    .option('--print', 'Print the SSH command only')
    .option('--web', 'Print the web console URL only')
    .option('--json', 'Output access details as JSON')
    .option('--credentials', 'Include credentials; requires instances:exec and records an audit event')
    .action(async (id: string, opts: { print?: boolean; web?: boolean; json?: boolean; credentials?: boolean }) => {
      const access = await createClient().getInstanceAccess(id, opts.credentials);
      const web = new URL(access.consolePath, resolveCredentials().baseUrl).href;
      if (opts.web) { console.log(web); return; }
      if (opts.json || opts.credentials) { console.log(formatJson(access)); return; }
      if (!access.ssh) throw new Error('No public SSH endpoint is available for this instance. Use its access details or web console.');
      console.log(access.ssh.command);
      if (!opts.print) console.log(`Web: ${web}`);
    });
  instances.command('exec <id>').description('Run a command in the customer guest via API')
    .argument('<cmd...>', 'Command and arguments; use -- before arguments beginning with -')
    .action(async (id: string, command: string[]) => {
      const result = await createClient().execInstance(id, command);
      if (result.pending) { console.log(formatJson(result)); return; }
      if (result.stdout) process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      process.exitCode = result.exitCode;
    });
  instances.command('operation <id> <operationId>').description('Poll a queued game command/file operation without resubmitting it')
    .action(async (id: string, operationId: string) => {
      const result = await createClient().getGameOperation(id, operationId);
      console.log(formatJson(result));
      if (result.success === false) process.exitCode = 1;
    });
}
