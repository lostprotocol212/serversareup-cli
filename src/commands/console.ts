import { Command } from 'commander';
import { createClient } from '../client.js';
import { formatJson } from '../format.js';

export function registerConsoleCommands(program: Command): void {
  const consoleCmd = program
    .command('console')
    .description('Instance console access (VNC / availability probe)');

  consoleCmd
    .command('probe <instanceId>')
    .description('Check whether a console session can be opened')
    .option('--json', 'Output as JSON')
    .action(async (instanceId: string, opts: { json?: boolean }) => {
      const client = createClient();
      const probe = await client.probeConsole(instanceId);
      if (opts.json) {
        console.log(formatJson(probe));
        return;
      }
      console.log(`Instance:  ${instanceId}`);
      console.log(`Available: ${probe.available ? 'yes' : 'no'}`);
      if (probe.type) console.log(`Type:      ${probe.type}`);
      if (probe.reason) console.log(`Reason:    ${probe.reason}`);
    });

  consoleCmd
    .command('open <instanceId>')
    .description('Open a console session (returns iframe URL for noVNC)')
    .option('--json', 'Output as JSON')
    .action(async (instanceId: string, opts: { json?: boolean }) => {
      const client = createClient();
      const session = await client.openConsole(instanceId);
      if (opts.json) {
        console.log(formatJson(session));
        return;
      }
      console.log(`Type:       ${session.type}`);
      if (session.iframeUrl) console.log(`Iframe URL: ${session.iframeUrl}`);
      if (session.expiresIn) console.log(`Expires in: ${session.expiresIn}s`);
      if (session.note) console.log(`Note:       ${session.note}`);
    });
}