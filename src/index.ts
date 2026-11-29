#!/usr/bin/env node
/**
 * sau — CLI for ServersAreUp cloud infrastructure.
 *
 * A thin, real wrapper over the public v1 REST API. Every command below calls a
 * shipping /api/v1/* endpoint with a personal access token (sau_...).
 *
 * Quick start:
 *   sau auth login --token sau_xxx   # save a token (or set SAU_API_TOKEN)
 *   sau instances list               # list your instances
 *   sau instances power <id> stop    # start | stop | restart an instance
 *   sau account                      # show the active token's account
 */

import { Command } from 'commander';
import { registerAuthCommands } from './commands/auth.js';
import { registerInstanceCommands } from './commands/instances.js';
import { registerSSHKeyCommands } from './commands/ssh-keys.js';
import { registerAccountCommand } from './commands/account.js';
import { registerVersionCommand } from './commands/version.js';
import { registerConsoleCommands } from './commands/console.js';
import { registerBackupCommands } from './commands/backups.js';
import { registerSnapshotCommands } from './commands/snapshots.js';
import { registerBillingCommands } from './commands/billing.js';
import { registerSshGuestCommands } from './commands/ssh-guest.js';
import { registerOrderCommands } from './commands/orders.js';
import { registerCloudPlatformCommands } from './commands/cloud-platform.js';
import { registerUpdateCommands } from './commands/updates.js';
import { registerCompletionCommand } from './commands/completion.js';

const CLI_VERSION = '0.3.2';

export function buildProgram(): Command {
  const program = new Command();
  program
    .name('sau')
    .description('CLI for managing ServersAreUp cloud infrastructure, Resource Manager, Security & SaaS')
    .version(CLI_VERSION)
    .option('-o, --output <format>', 'Output format: json | jsonc | table | tsv | yaml | none')
    .option('--query <expr>', 'JMESPath-style selector expression (e.g. resourceGroups[].name)');

  registerAuthCommands(program);
  registerInstanceCommands(program);
  registerSshGuestCommands(program);
  registerOrderCommands(program);
  registerSSHKeyCommands(program);
  registerConsoleCommands(program);
  registerBackupCommands(program);
  registerSnapshotCommands(program);
  registerBillingCommands(program);
  registerCloudPlatformCommands(program);
  registerUpdateCommands(program);
  registerAccountCommand(program);
  registerVersionCommand(program, CLI_VERSION);
  registerCompletionCommand(program);

  return program;
}

// Wrap action errors (e.g. API failures) so the CLI exits non-zero with a clean
// message instead of an unhandled-rejection stack trace.
async function main(): Promise<void> {
  const program = buildProgram();
  program.exitOverride();
  try {
    await program.parseAsync(process.argv);
  } catch (err) {
    // commander throws for --help/--version and parse errors; it has already
    // printed the relevant output, so only surface genuine runtime failures.
    const e = err as { code?: string; exitCode?: number; message?: string };
    if (e?.code === 'commander.helpDisplayed' || e?.code === 'commander.version' || e?.code === 'commander.help') {
      return;
    }
    if (e?.exitCode === 0) return;
    if (e?.message) console.error(e.message);
    process.exit(e?.exitCode ?? 1);
  }
}

// Only auto-run when invoked as a binary (not when imported by tests).
const invokedDirectly =
  process.argv[1] !== undefined && /(?:^|[\\/])(?:index\.(?:js|ts)|sau)$/.test(process.argv[1]);
if (invokedDirectly) {
  void main();
}
