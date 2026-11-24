import { Command } from 'commander';
import { createClient, type PowerAction } from '../client.js';
import { formatTable, formatJson } from '../format.js';

const POWER_ACTIONS: PowerAction[] = ['start', 'stop', 'restart'];

export function registerInstanceCommands(program: Command): void {
  const instances = program
    .command('instances')
    .alias('i')
    .description('Manage VM instances');

  instances
    .command('list')
    .alias('ls')
    .description('List your instances')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      const client = createClient();
      const list = await client.listInstances();

      if (opts.json) {
        console.log(formatJson(list));
        return;
      }
      if (list.length === 0) {
        console.log('No instances found.');
        return;
      }
      formatTable(
        list.map((i) => ({
          id: i.id,
          name: i.name,
          status: i.status,
          ip: i.publicIp ?? '-',
          os: i.selectedOs ?? '-',
          plan: i.product?.name ?? '-',
        })),
        ['id', 'name', 'status', 'ip', 'os', 'plan'],
      );
    });

  instances
    .command('get <id>')
    .description('Show details for one instance')
    .option('--json', 'Output as JSON')
    .action(async (id: string, opts: { json?: boolean }) => {
      const client = createClient();
      const instance = await client.getInstance(id);
      if (opts.json) {
        console.log(formatJson(instance));
        return;
      }
      console.log(`Name:     ${instance.name}`);
      console.log(`ID:       ${instance.id}`);
      console.log(`Status:   ${instance.status}`);
      console.log(`IP:       ${instance.publicIp ?? 'None'}`);
      console.log(`Hostname: ${instance.hostname ?? 'None'}`);
      console.log(`OS:       ${instance.selectedOs ?? 'Unknown'}`);
      console.log(`Plan:     ${instance.product?.name ?? 'Unknown'}`);
      console.log(`Created:  ${instance.createdAt}`);
    });

  instances
    .command('power <id> <action>')
    .description('Power an instance (action: start | stop | restart)')
    .action(async (id: string, action: string) => {
      if (!POWER_ACTIONS.includes(action as PowerAction)) {
        console.error(`Invalid action "${action}". Use one of: ${POWER_ACTIONS.join(', ')}`);
        process.exit(1);
      }
      const client = createClient();
      await client.powerInstance(id, action as PowerAction);
      const verb = action === 'stop' ? 'stopping' : action === 'restart' ? 'restarting' : 'starting';
      console.log(`Instance ${id} ${verb}...`);
    });

  instances
    .command('delete <id>')
    .alias('rm')
    .description('Recycle an instance, or explicitly request permanent cleanup')
    .option('--permanent', 'Permanently remove the stopped instance and its resources (irreversible)')
    .option('--idempotency-key <key>', 'Reuse this key when retrying the same deletion')
    .action(async (id: string, opts: { permanent?: boolean; idempotencyKey?: string }) => {
      const client = createClient();
      const res = await client.deleteInstance(id, opts);
      console.log(res.message ?? (opts.permanent ? `Permanent cleanup accepted for ${id}.` : `Instance ${id} moved to recycle bin.`));
    });

  instances
    .command('rebuild <id>')
    .description('Rebuild/reinstall OS (optional: --os slug)')
    .option('--os <slug>', 'Target OS slug')
    .action(async (id: string, opts: { os?: string }) => {
      const client = createClient();
      await client.rebuildInstance(id, { os: opts.os });
      console.log(`Instance ${id} rebuild started.`);
    });

  instances
    .command('resize <id>')
    .description('Resize instance to a target plan (--plan linux-pro) or custom size (--size 4vcpu-8gb-160gb)')
    .option('--plan <slug>', 'Target plan slug (e.g. linux-pro)')
    .option('--size <spec>', 'Custom Linux VM size (e.g. 4vcpu-8gb-160gb)')
    .option('--cores <n>', 'vCPU count', parseInt)
    .option('--ram <mb>', 'RAM in MB', parseInt)
    .action(async (id: string, opts: { plan?: string; size?: string; cores?: number; ram?: number }) => {
      const client = createClient();
      const res = await client.resizeInstance(id, {
        plan: opts.plan,
        size: opts.size,
        cores: opts.cores,
        ramMb: opts.ram,
      });
      if (res.plan || opts.plan || res.size || opts.size) {
        console.log(res.message ?? `Instance ${id} resize queued for ${res.size ?? opts.size ?? res.plan ?? opts.plan}.`);
        return;
      }
      console.log(`Instance ${id} resized to ${res.resized?.cores ?? opts.cores} vCPU / ${res.resized?.ramMb ?? opts.ram} MB RAM.`);
    });
}
