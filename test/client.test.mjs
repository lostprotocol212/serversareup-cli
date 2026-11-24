import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { SAUClient, ApiError } from '../dist/client.js';
import { buildProgram } from '../dist/index.js';
import { mkdtempSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const client = new SAUClient('sau_scoped_test', 'https://serversareup.com');

test('registered guest exec prints pending receipts and polls their result with a read', async () => {
  const priorToken = process.env.SAU_API_TOKEN;
  const priorBase = process.env.SAU_API_BASE;
  const priorLog = console.log;
  const priorExit = process.exitCode;
  const output = [], calls = [];
  process.env.SAU_API_TOKEN = 'sau_scoped_test';
  process.env.SAU_API_BASE = 'https://serversareup.com';
  console.log = value => output.push(value);
  const receipt = { pending: true, operationId: 'owned/op', status: 'PENDING', pollUrl: '/api/v1/instances/owned/game-server/control?operationId=owned%2Fop' };
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json(calls.length === 1 ? receipt : { success: false, exitCode: 3, operationId: receipt.operationId }, { status: calls.length === 1 ? 202 : 200 });
  };
  try {
    await buildProgram().parseAsync(['node', 'sau', 'instances', 'exec', 'owned', 'false']);
    assert.deepEqual(JSON.parse(output[0]), receipt);
    await buildProgram().parseAsync(['node', 'sau', 'instances', 'operation', 'owned', receipt.operationId]);
    assert.equal(calls[1].options.method, 'GET');
    assert.equal(calls[1].url, 'https://serversareup.com/api/v1/instances/owned/game-server/control?operationId=owned%2Fop');
    assert.equal(JSON.parse(output[1]).exitCode, 3);
    assert.equal(process.exitCode, 1);
    assert.equal(calls.filter(call => call.options.method === 'POST').length, 1);
  } finally {
    console.log = priorLog;
    process.exitCode = priorExit;
    if (priorToken === undefined) delete process.env.SAU_API_TOKEN; else process.env.SAU_API_TOKEN = priorToken;
    if (priorBase === undefined) delete process.env.SAU_API_BASE; else process.env.SAU_API_BASE = priorBase;
  }
});

test('CLI quotes an exact source without writes and only requests permanent deletion with the explicit option', async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return Response.json({ eligible: true }); };
  await client.quoteBackupPolicy('backup-standard', 'lineage/owned');
  await client.deleteInstance('instance/owned');
  await client.deleteInstance('instance/owned', { permanent: true, idempotencyKey: 'delete-owned-1' });
  assert.equal(calls[0].url, 'https://serversareup.com/api/v1/backups/quote?productSlug=backup-standard&lineageId=lineage%2Fowned');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[1].url, 'https://serversareup.com/api/v1/instances/instance%2Fowned');
  assert.equal(calls[2].url, calls[1].url + '?permanent=true');
  assert.equal(calls[2].options.method, 'DELETE');
  assert.equal(calls[2].options.headers['Idempotency-Key'], 'delete-owned-1');
});

test('CLI discovers all owned backup source pages before an order and refuses malformed pagination', async () => {
  const urls = [];
  globalThis.fetch = async (url, options) => {
    urls.push(url);
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, 'Bearer sau_scoped_test');
    return Response.json({ sources: [{ lineageId: `lineage-${urls.length}`, sizeGiB: 40 }], total: 101 });
  };
  assert.deepEqual((await client.listBackupSources()).map(source => source.lineageId), ['lineage-1', 'lineage-2']);
  assert.deepEqual(urls, ['https://serversareup.com/api/v1/backups/sources?limit=100&offset=0', 'https://serversareup.com/api/v1/backups/sources?limit=100&offset=100']);
  assert.ok(buildProgram().commands.find(command => command.name() === 'backups').commands.some(command => command.name() === 'sources'));
  globalThis.fetch = async () => Response.json({ sources: [] });
  await assert.rejects(client.listBackupSources(), /Invalid backup source response/);
});

test('registered quote and permanent-delete commands preserve the explicit caller options', async () => {
  const priorToken = process.env.SAU_API_TOKEN;
  const priorBase = process.env.SAU_API_BASE;
  const priorLog = console.log;
  const calls = []; const output = [];
  process.env.SAU_API_TOKEN = 'sau_scoped_test'; process.env.SAU_API_BASE = 'https://serversareup.com';
  console.log = value => output.push(value);
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json(options.method === 'GET' ? { eligible: true, checkout: { order: { legalAcceptance: { accepted: false } } } } : { success: true, softDeleted: false });
  };
  try {
    await buildProgram().parseAsync(['node', 'sau', 'backups', 'quote', 'lineage-owned', '--product', 'backup-standard', '--json']);
    await buildProgram().parseAsync(['node', 'sau', 'instances', 'delete', 'instance-owned', '--permanent', '--idempotency-key', 'cleanup-owned-1']);
    assert.equal(calls[0].options.method, 'GET');
    assert.equal(calls[0].url, 'https://serversareup.com/api/v1/backups/quote?productSlug=backup-standard&lineageId=lineage-owned');
    assert.equal(JSON.parse(output[0]).checkout.order.legalAcceptance.accepted, false);
    assert.equal(calls[1].url, 'https://serversareup.com/api/v1/instances/instance-owned?permanent=true');
    assert.equal(calls[1].options.headers['Idempotency-Key'], 'cleanup-owned-1');
    assert.equal(output[1], 'Permanent cleanup accepted for instance-owned.');
  } finally {
    console.log = priorLog;
    if (priorToken === undefined) delete process.env.SAU_API_TOKEN; else process.env.SAU_API_TOKEN = priorToken;
    if (priorBase === undefined) delete process.env.SAU_API_BASE; else process.env.SAU_API_BASE = priorBase;
  }
});

test('CLI purchase requires a file and caller retry key, and registers guest access/exec', () => {
  const program = buildProgram();
  const orders = program.commands.find((command) => command.name() === 'orders');
  const create = orders.commands.find((command) => command.name() === 'create');
  assert.deepEqual(create.options.filter((option) => option.mandatory).map((option) => option.long), ['--file', '--idempotency-key']);
  const instanceCommands = program.commands.find((command) => command.name() === 'instances').commands.map((command) => command.name());
  assert.ok(instanceCommands.includes('ssh'));
  assert.ok(instanceCommands.includes('exec'));
});

test('sau backups sources --json uses authenticated discovery without creating an order', async () => {
  const previousToken = process.env.SAU_API_TOKEN;
  const previousBase = process.env.SAU_API_BASE;
  const originalLog = console.log;
  const output = [];
  process.env.SAU_API_TOKEN = 'sau_scoped_test';
  process.env.SAU_API_BASE = 'https://serversareup.com';
  const sources = [{ lineageId: 'lineage-owned', instanceId: 'instance-owned', instanceName: 'Guest', sizeGiB: 40 }];
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(url, 'https://serversareup.com/api/v1/backups/sources?limit=100&offset=0');
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, 'Bearer sau_scoped_test');
    return Response.json({ sources, total: 1 });
  };
  console.log = value => output.push(value);
  try {
    await buildProgram().parseAsync(['node', 'sau', 'backups', 'sources', '--json']);
    assert.deepEqual(JSON.parse(output[0]), sources);
    assert.equal(calls, 1);
  } finally {
    console.log = originalLog;
    if (previousToken === undefined) delete process.env.SAU_API_TOKEN; else process.env.SAU_API_TOKEN = previousToken;
    if (previousBase === undefined) delete process.env.SAU_API_BASE; else process.env.SAU_API_BASE = previousBase;
  }
});

test('CLI sends an unchanged order and stable attempt key and uses published access', async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return Response.json({ orderId: 'order-1' }); };
  const order = { item: { productSlug: 'linux-basic' }, legalAcceptance: { accepted: true }, confirm: false };
  await client.createOrder(order, 'purchase-attempt-1');
  await client.getOrder('order-1');
  await client.getInstanceAccess('instance/1');
  assert.equal(calls[0].url, 'https://serversareup.com/api/v1/orders');
  assert.equal(calls[0].options.headers['Idempotency-Key'], 'purchase-attempt-1');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer sau_scoped_test');
  assert.deepEqual(JSON.parse(calls[0].options.body), order);
  assert.equal(calls[1].url, 'https://serversareup.com/api/v1/orders/order-1');
  assert.equal(calls[2].url, 'https://serversareup.com/api/v1/instances/instance%2F1/access');
});

test('CLI exposes error code/retry delay and never automatically repeats a purchase', async () => {
  let count = 0;
  globalThis.fetch = async () => { count++; return Response.json({ error: 'Already processing', code: 'ERR_IDEMPOTENCY_IN_FLIGHT' }, { status: 409, headers: { 'Retry-After': '5' } }); };
  await assert.rejects(client.createOrder({}, 'purchase-attempt-1'), (error) => error instanceof ApiError && error.status === 409 && error.code === 'ERR_IDEMPOTENCY_IN_FLIGHT' && error.retryAfter === '5');
  assert.equal(count, 1);
});

test('CLI login saves an authenticated scoped token without requiring account:read', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sau-cli-scope-'));
  const previousConfig = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = directory;
  globalThis.fetch = async () => Response.json({ error: 'Missing scope: account:read', code: 'AUTH-1003' }, { status: 403 });
  const file = join(directory, 'sau', 'config.json');
  try {
    await buildProgram().parseAsync(['node', 'sau', 'auth', 'login', '--token', 'sau_scoped_test']);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).token, 'sau_scoped_test');
  } finally {
    if (previousConfig === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousConfig;
    unlinkSync(file);
    rmdirSync(join(directory, 'sau'));
    rmdirSync(directory);
  }
});
