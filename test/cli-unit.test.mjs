import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildRequest, validateSauApiBaseUrl } from '../dist/client.js';
import { generateCliCompletion } from '../dist/commands/completion.js';
import { DEFAULT_BASE_URL, resolveCredentials } from '../dist/config.js';
import { applyQuerySelector, formatSimpleYaml, shouldUseColor } from '../dist/format.js';
import { buildProgram } from '../dist/index.js';

describe('buildRequest & validateSauApiBaseUrl', () => {
  it('targets the /api/v1 base and joins paths without a double slash', () => {
    const spec = buildRequest('https://serversareup.com/', 'GET', '/instances');
    assert.deepEqual(spec, { method: 'GET', url: 'https://serversareup.com/api/v1/instances', body: undefined });
  });

  it('rejects cleartext remote http:// URLs and credential-bearing URLs', () => {
    assert.throws(() => validateSauApiBaseUrl('http://remote.example.com'), /must use https:\/\//);
    assert.throws(() => validateSauApiBaseUrl('https://user:pass@serversareup.com'), /credentials/);
    assert.equal(validateSauApiBaseUrl('http://127.0.0.1:3000/'), 'http://127.0.0.1:3000');
  });

  it('serializes a JSON body for power actions and resize/rebuild endpoints', () => {
    const spec = buildRequest('https://serversareup.com', 'POST', '/instances/ins_1/power', { action: 'stop' });
    assert.equal(spec.method, 'POST');
    assert.equal(spec.url, 'https://serversareup.com/api/v1/instances/ins_1/power');
    assert.deepEqual(JSON.parse(spec.body), { action: 'stop' });
  });
});

describe('resolveCredentials', () => {
  it('prefers SAU_API_TOKEN over saved config and handles SAU_API_BASE override', () => {
    const creds = resolveCredentials({ token: 'sau_saved', baseUrl: 'https://saved.example' }, { SAU_API_TOKEN: 'sau_env' });
    assert.equal(creds.token, 'sau_env');
    assert.equal(creds.baseUrl, 'https://saved.example');

    const baseOverride = resolveCredentials({ baseUrl: 'https://saved.example' }, { SAU_API_BASE: 'https://override.example/' });
    assert.equal(baseOverride.baseUrl, 'https://override.example');
    assert.equal(baseOverride.token, undefined);
    assert.equal(resolveCredentials({}, {}).baseUrl, DEFAULT_BASE_URL);
  });
});

describe('command tree & formatting helpers', () => {
  it('registers top-level cloud platform and legacy alias commands', () => {
    const program = buildProgram();
    const names = program.commands.map((c) => c.name());
    for (const expected of ['auth', 'instances', 'ssh-keys', 'console', 'backups', 'snapshots', 'billing', 'account', 'version', 'group', 'secrets', 'cloud-db', 'saas']) {
      assert.ok(names.includes(expected), `Expected command ${expected}`);
    }
    const aliases = new Set(program.commands.flatMap((c) => c.aliases()));
    assert.ok(aliases.has('keyvault'));
    assert.ok(aliases.has('cosmosdb'));
    assert.ok(names.includes('completion'));
  });

  it('supports JMESPath selectors, YAML formatting, NO_COLOR & shell completions', () => {
    const payload = { resourceGroups: [{ name: 'rg-prod', location: 'us-central-sau-1' }, { name: 'rg-ai', location: 'eu-west-sau-1' }] };
    assert.deepEqual(applyQuerySelector(payload, 'resourceGroups[].name'), ['rg-prod', 'rg-ai']);
    assert.equal(applyQuerySelector(payload, 'resourceGroups[1].location'), 'eu-west-sau-1');
    assert.match(formatSimpleYaml({ group: 'rg-prod', locked: true }), /group: rg-prod/);
    assert.equal(shouldUseColor({ env: { NO_COLOR: '1' }, isTTY: true }), false);
    assert.match(generateCliCompletion('bash'), /_sau_completions/);
    assert.match(generateCliCompletion('pwsh'), /Register-ArgumentCompleter/);
  });
});
