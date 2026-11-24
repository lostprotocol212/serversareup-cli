import { Command } from 'commander';
import { createClient } from '../client.js';
import { formatJson } from '../format.js';

export function registerBillingCommands(program: Command): void {
  const billing = program
    .command('billing')
    .description('Usage and billing telemetry');

  billing
    .command('usage')
    .description('Show usage summary for the current billing window')
    .option('--since <date>', 'Window start (ISO date)')
    .option('--until <date>', 'Window end (ISO date)')
    .option('--json', 'Output as JSON')
    .action(async (opts: { since?: string; until?: string; json?: boolean }) => {
      const client = createClient();
      const usage = await client.getUsage({ since: opts.since, until: opts.until });
      if (opts.json) {
        console.log(formatJson(usage));
        return;
      }
      console.log(`Window: ${usage.window.since} → ${usage.window.until}`);
      console.log(`Instances: ${usage.instances.total} total`);
      for (const [status, count] of Object.entries(usage.instances.byStatus)) {
        console.log(`  ${status}: ${count}`);
      }
      const gb = (usage.bandwidth.totalBytes / (1024 ** 3)).toFixed(2);
      console.log(`Bandwidth: ${gb} GB`);
      if (usage.overageCharges.amountCents > 0) {
        console.log(`Overage charges: $${(usage.overageCharges.amountCents / 100).toFixed(2)}`);
      }
      console.log(`Paid invoices: ${usage.invoicesPaid.count} ($${(usage.invoicesPaid.totalCents / 100).toFixed(2)})`);
      if (usage.subscriptions.length) {
        console.log(`Active subscriptions: ${usage.subscriptions.length}`);
      }
    });
}