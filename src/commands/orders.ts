import { readFile } from 'node:fs/promises';
import { Command } from 'commander';
import { createClient } from '../client.js';
import { formatJson } from '../format.js';

export function registerOrderCommands(program: Command): void {
  program.command('catalog').description('Browse products, configuration and current purchase terms')
    .option('--type <type>', 'Catalog product type')
    .action(async (opts: { type?: string }) => console.log(formatJson(await createClient().getCatalog(opts.type))));
  const orders = program.command('orders').description('Purchase products and follow provisioning');
  orders.command('list').action(async () => console.log(formatJson(await createClient().listOrders())));
  orders.command('get <id>').action(async (id: string) => console.log(formatJson(await createClient().getOrder(id))));
  orders.command('create').description('Create an order from a JSON file; funded, confirmed orders may charge immediately')
    .requiredOption('--file <path>', 'Order JSON with item and explicitly accepted current legal terms')
    .requiredOption('--idempotency-key <key>', 'Stable 8-200 character attempt key; reuse it for retries')
    .action(async (opts: { file: string; idempotencyKey: string }) => {
      const body: unknown = JSON.parse(await readFile(opts.file, 'utf8'));
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Order file must contain a JSON object');
      console.log(formatJson(await createClient().createOrder(body as Record<string, unknown>, opts.idempotencyKey)));
    });
}
