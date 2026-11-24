/**
 * Unit tests for the sau CLI: command/arg wiring and the pure request/config
 * helpers. No network calls — we assert the CLI maps user input to the correct
 * live v1 endpoints, methods, and bodies.
 */

import { buildRequest } from '../src/client.js';
import { resolveCredentials, DEFAULT_BASE_URL } from '../src/config.js';
import { applyQuerySelector, formatSimpleYaml } from '../src/format.js';
import { buildProgram } from '../src/index.js';

describe('buildRequest', () => {
  it('targets the /api/v1 base and joins paths without a double slash', () => {
    const spec = buildRequest('https://serversareup.com/', 'GET', '/instances');
    expect(spec).toEqual({ method: 'GET', url: 'https://serversareup.com/api/v1/instances', body: undefined });
  });

  it('serializes a JSON body for power actions', () => {
    const spec = buildRequest('https://serversareup.com', 'POST', '/instances/ins_1/power', { action: 'stop' });
    expect(spec.method).toBe('POST');
    expect(spec.url).toBe('https://serversareup.com/api/v1/instances/ins_1/power');
    expect(JSON.parse(spec.body as string)).toEqual({ action: 'stop' });
  });

  it('honours a custom base URL (self-hosted / staging)', () => {
    const spec = buildRequest('https://staging.example.com', 'GET', '/account');
    expect(spec.url).toBe('https://staging.example.com/api/v1/account');
  });

  it('targets console, backup, snapshot, and usage endpoints', () => {
    expect(buildRequest('https://serversareup.com', 'GET', '/instances/ins_1/console').url)
      .toBe('https://serversareup.com/api/v1/instances/ins_1/console');
    expect(buildRequest('https://serversareup.com', 'POST', '/instances/ins_1/backups', { notes: 'nightly' }).body)
      .toBe(JSON.stringify({ notes: 'nightly' }));
    expect(buildRequest('https://serversareup.com', 'GET', '/instances/ins_1/snapshots').url)
      .toBe('https://serversareup.com/api/v1/instances/ins_1/snapshots');
    expect(buildRequest('https://serversareup.com', 'GET', '/usage?since=2026-01-01').url)
      .toBe('https://serversareup.com/api/v1/usage?since=2026-01-01');
  });

  it('targets delete, rebuild, and resize instance endpoints', () => {
    expect(buildRequest('https://serversareup.com', 'DELETE', '/instances/ins_1').method).toBe('DELETE');
    expect(buildRequest('https://serversareup.com', 'POST', '/instances/ins_1/rebuild', { os: 'ubuntu-24' }).body)
      .toBe(JSON.stringify({ os: 'ubuntu-24' }));
    expect(buildRequest('https://serversareup.com', 'POST', '/instances/ins_1/resize', { cores: 4, ramMb: 8192 }).body)
      .toBe(JSON.stringify({ cores: 4, ramMb: 8192 }));
  });
});

describe('resolveCredentials', () => {
  it('prefers SAU_API_TOKEN over saved config', () => {
    const creds = resolveCredentials({ token: 'sau_saved', baseUrl: 'https://saved.example' }, {
      SAU_API_TOKEN: 'sau_env',
    } as NodeJS.ProcessEnv);
    expect(creds.token).toBe('sau_env');
    expect(creds.baseUrl).toBe('https://saved.example');
  });

  it('falls back to the saved token and default base URL', () => {
    const creds = resolveCredentials({ token: 'sau_saved' }, {} as NodeJS.ProcessEnv);
    expect(creds.token).toBe('sau_saved');
    expect(creds.baseUrl).toBe(DEFAULT_BASE_URL);
  });

  it('SAU_API_BASE overrides everything and trailing slashes are trimmed', () => {
    const creds = resolveCredentials({ baseUrl: 'https://saved.example' }, {
      SAU_API_BASE: 'https://override.example/',
    } as NodeJS.ProcessEnv);
    expect(creds.baseUrl).toBe('https://override.example');
    expect(creds.token).toBeUndefined();
  });
});

describe('command tree', () => {
  it('registers the documented top-level commands', () => {
    const program = buildProgram();
    const names = program.commands.map((c) => c.name());
    expect(names).toEqual(expect.arrayContaining([
      'auth', 'instances', 'ssh-keys', 'console', 'backups', 'snapshots', 'billing', 'account', 'version',
    ]));
  });

  it('exposes instances power as a subcommand with two required args', () => {
    const program = buildProgram();
    const instances = program.commands.find((c) => c.name() === 'instances');
    const power = instances?.commands.find((c) => c.name() === 'power');
    expect(power).toBeDefined();
    // <id> and <action> are both required positional args.
    expect(power!.registeredArguments.map((a) => a.required)).toEqual([true, true]);
  });

  it('registers full SAU Cloud Platform Resource Manager, Security, Identity, Data & SaaS command groups', () => {
    const program = buildProgram();
    const names = program.commands.map((c) => c.name());
    expect(names).toEqual(expect.arrayContaining([
      'config',
      'group',
      'tag',
      'lock',
      'role',
      'monitor',
      'quota',
      'network',
      'keyvault',
      'cosmosdb',
      'storage',
      'acr',
      'sentinel',
      'security',
      'entra',
      'functionapp',
      'iot',
      'appconfig',
      'servicebus',
      'workflows',
      'governance',
      'saas',
    ]));
  });

  it('supports SAU_API_KEY fallback and --query / YAML output formatting', () => {
    const creds = resolveCredentials({ token: 'sau_saved' }, {
      SAU_API_KEY: 'sau_key_env',
    } as NodeJS.ProcessEnv);
    expect(creds.token).toBe('sau_key_env');

    const payload = {
      resourceGroups: [
        { name: 'rg-prod', location: 'us-central-sau-1' },
        { name: 'rg-ai', location: 'eu-west-sau-1' },
      ],
    };
    expect(applyQuerySelector(payload, 'resourceGroups[].name')).toEqual(['rg-prod', 'rg-ai']);
    expect(applyQuerySelector(payload, 'resourceGroups[1].location')).toBe('eu-west-sau-1');
    expect(formatSimpleYaml({ group: 'rg-prod', locked: true })).toContain('group: rg-prod');
  });
});
