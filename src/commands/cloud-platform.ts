/**
 * SAU Cloud Platform, Resource Manager, Security, Identity, Data & SaaS command groups for the `sau` CLI.
 *
 * Every command maps 1:1 to a live `/api/v1/*` endpoint on ServersAreUp,
 * supporting `-o/--output <json|jsonc|table|tsv|yaml|none>` and `--query <expr>`.
 */

import type { Command } from 'commander';
import { createClient } from '../client.js';
import { readConfig, writeConfig, type CliOutputFormat } from '../config.js';
import { printFormattedOutput } from '../format.js';

interface GlobalFormattingOpts {
  output?: string;
  query?: string;
  json?: boolean;
}

function emit(data: unknown, actionCmd: Command, columns?: string[]): void {
  const globals = actionCmd.optsWithGlobals<GlobalFormattingOpts>();
  const saved = readConfig();
  printFormattedOutput(data, {
    output: globals.output || saved.output || 'json',
    query: globals.query,
    jsonFlag: globals.json,
    columns,
  });
}

function parseTagsCsv(csv?: string): Record<string, string> {
  if (!csv || !csv.trim()) return {};
  const out: Record<string, string> = {};
  for (const pair of csv.split(',')) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) {
      out[trimmed] = 'true';
    } else {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (k) out[k] = v;
    }
  }
  return out;
}

function parseJsonSafe(raw: string | undefined, fallback: Record<string, unknown> = {}): Record<string, unknown> {
  if (!raw || !raw.trim()) return fallback;
  const parsed = JSON.parse(raw) as unknown;
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return parsed as Record<string, unknown>;
  }
  return { value: parsed };
}

export function registerCloudPlatformCommands(program: Command): void {
  // ---------------------------------------------------------------------------
  // 1. sau config
  // ---------------------------------------------------------------------------
  const configCmd = program
    .command('config')
    .description('Manage local CLI defaults and remote Portal/AI settings');

  configCmd
    .command('show')
    .description('Show local CLI config and optionally remote Portal settings')
    .option('--remote', 'Also fetch remote Portal & AI Agent settings from /api/v1/resource-manager')
    .action(async function (this: Command, opts: { remote?: boolean }) {
      const local = readConfig();
      const sanitizedLocal = {
        ...local,
        token: local.token ? `${local.token.slice(0, 8)}...` : undefined,
      };
      if (!opts.remote) {
        emit({ local: sanitizedLocal }, this);
        return;
      }
      const remote = await createClient().callV1('GET', '/resource-manager?section=settings');
      emit({ local: sanitizedLocal, remote }, this);
    });

  configCmd
    .command('set <key> <value>')
    .description('Set a CLI default (group|location|output|aiWriteMode|theme|density) locally or remotely')
    .option('--remote', 'Persist setting to remote Portal Settings via /api/v1/resource-manager')
    .action(async function (this: Command, key: string, value: string, opts: { remote?: boolean }) {
      const current = readConfig();
      const k = key.trim().toLowerCase();
      if (k === 'group' || k === 'defaults.group' || k === 'defaultresourcegroup') {
        current.defaultResourceGroup = value.trim();
        writeConfig(current);
      } else if (k === 'location' || k === 'defaults.location' || k === 'defaultlocation') {
        current.defaultLocation = value.trim();
        writeConfig(current);
      } else if (k === 'output' || k === 'core.output') {
        const fmt = value.trim().toLowerCase() as CliOutputFormat;
        if (!['json', 'jsonc', 'table', 'tsv', 'yaml', 'none'].includes(fmt)) {
          throw new Error('Invalid output format. Expected json|jsonc|table|tsv|yaml|none.');
        }
        current.output = fmt;
        writeConfig(current);
      }

      if (opts.remote || ['aiwritemode', 'theme', 'density'].includes(k)) {
        const body: Record<string, unknown> = { action: 'update-portal-settings' };
        if (k === 'group' || k === 'defaults.group' || k === 'defaultresourcegroup') {
          body.defaultResourceGroup = value.trim();
        } else if (k === 'location' || k === 'defaults.location' || k === 'defaultlocation') {
          body.defaultLocation = value.trim();
        } else if (k === 'output' || k === 'core.output') {
          body.cliOutputFormat = value.trim().toLowerCase();
        } else if (k === 'aiwritemode') {
          body.aiAgentWriteMode = value.trim().toUpperCase();
        } else if (k === 'theme') {
          body.portalTheme = value.trim().toUpperCase();
        } else if (k === 'density') {
          body.portalDensity = value.trim().toUpperCase();
        }
        const remote = await createClient().callV1('POST', '/resource-manager', body);
        emit(remote, this);
        return;
      }

      emit({ updated: true, key, value }, this);
    });

  // ---------------------------------------------------------------------------
  // 2. sau group
  // ---------------------------------------------------------------------------
  const groupCmd = program
    .command('group')
    .description('Manage Resource Groups and export Declarative JSON/Terraform templates');

  groupCmd
    .command('list')
    .description('List Resource Groups')
    .action(async function (this: Command) {
      const res = await createClient().callV1<{ resourceGroups?: unknown[] }>('GET', '/resource-manager?section=groups');
      emit(res.resourceGroups ?? res, this, ['name', 'location', 'provisioningState', 'updatedAt']);
    });

  groupCmd
    .command('create <name>')
    .description('Create or update a Resource Group')
    .option('-l, --location <location>', 'Region/location (e.g. us-central-sau-1)')
    .option('--tags <csv>', 'Comma-separated key=value tags')
    .option('--notes <notes>', 'Optional description notes')
    .action(async function (
      this: Command,
      name: string,
      opts: { location?: string; tags?: string; notes?: string },
    ) {
      const saved = readConfig();
      const res = await createClient().callV1('POST', '/resource-manager', {
        action: 'upsert-resource-group',
        name,
        location: opts.location || saved.defaultLocation,
        tags: opts.tags ? parseTagsCsv(opts.tags) : undefined,
        notes: opts.notes,
      });
      emit(res, this);
    });

  groupCmd
    .command('delete <name>')
    .description('Delete a Resource Group (enforces CanNotDelete / ReadOnly locks)')
    .action(async function (this: Command, name: string) {
      const res = await createClient().callV1('POST', '/resource-manager', {
        action: 'delete-resource-group',
        nameOrId: name,
      });
      emit(res, this);
    });

  groupCmd
    .command('export')
    .description('Export infrastructure as Declarative JSON or Terraform HCL template')
    .option('-f, --format <fmt>', 'arm | hcl', 'arm')
    .option('-g, --group <rg>', 'Optional Resource Group filter')
    .action(async function (this: Command, opts: { format?: string; group?: string }) {
      const fmt = opts.format?.toLowerCase() === 'hcl' ? 'TERRAFORM_HCL' : 'ARM_JSON';
      const qs = new URLSearchParams({ section: 'export', format: fmt });
      if (opts.group) qs.set('resourceGroup', opts.group);
      const res = await createClient().callV1('GET', `/resource-manager?${qs.toString()}`);
      emit(res, this);
    });

  // ---------------------------------------------------------------------------
  // 3. sau tag
  // ---------------------------------------------------------------------------
  const tagCmd = program
    .command('tag')
    .description('Manage universal resource tags across VMs, databases, and SaaS resources');

  tagCmd
    .command('list')
    .description('List resource tag bindings')
    .option('-g, --group <rg>', 'Filter by Resource Group')
    .option('-k, --key <tagKey>', 'Filter by tag key')
    .option('-v, --value <tagValue>', 'Filter by tag value')
    .action(async function (this: Command, opts: { group?: string; key?: string; value?: string }) {
      const qs = new URLSearchParams({ section: 'tags' });
      if (opts.group) qs.set('resourceGroup', opts.group);
      if (opts.key) qs.set('tagKey', opts.key);
      if (opts.value) qs.set('tagValue', opts.value);
      const res = await createClient().callV1<{ tags?: unknown[] }>('GET', `/resource-manager?${qs.toString()}`);
      emit(res.tags ?? res, this, ['resourceUri', 'resourceType', 'resourceGroup', 'updatedAt']);
    });

  tagCmd
    .command('create <resourceUri> <tagsCsv>')
    .description('Apply or merge key=value tags onto a resource URI')
    .option('-g, --group <rg>', 'Resource Group name')
    .option('--replace', 'Replace existing tags instead of merging')
    .action(async function (
      this: Command,
      resourceUri: string,
      tagsCsv: string,
      opts: { group?: string; replace?: boolean },
    ) {
      const saved = readConfig();
      const res = await createClient().callV1('POST', '/resource-manager', {
        action: 'upsert-tags',
        resourceUri,
        resourceGroup: opts.group || saved.defaultResourceGroup,
        tags: parseTagsCsv(tagsCsv),
        mode: opts.replace ? 'REPLACE' : 'MERGE',
      });
      emit(res, this);
    });

  tagCmd
    .command('delete <resourceUri>')
    .description('Delete tags for a resource URI')
    .action(async function (this: Command, resourceUri: string) {
      const res = await createClient().callV1('POST', '/resource-manager', {
        action: 'delete-tags',
        resourceUri,
      });
      emit(res, this);
    });

  // ---------------------------------------------------------------------------
  // 4. sau lock
  // ---------------------------------------------------------------------------
  const lockCmd = program
    .command('lock')
    .description('Manage CanNotDelete and ReadOnly Management Locks');

  lockCmd
    .command('list')
    .description('List Management Locks')
    .action(async function (this: Command) {
      const res = await createClient().callV1<{ locks?: unknown[] }>('GET', '/resource-manager?section=locks');
      emit(res.locks ?? res, this, ['id', 'name', 'lockLevel', 'scopeType', 'scopeTarget']);
    });

  lockCmd
    .command('create <name>')
    .description('Create a Management Lock')
    .requiredOption('--level <level>', 'CanNotDelete | ReadOnly')
    .option('-g, --group <rg>', 'Lock a Resource Group')
    .option('--resource <uri>', 'Lock a specific Resource URI or ID')
    .option('--subscription', 'Lock the entire tenant subscription')
    .option('--notes <notes>', 'Optional notes')
    .action(async function (
      this: Command,
      name: string,
      opts: { level: string; group?: string; resource?: string; subscription?: boolean; notes?: string },
    ) {
      const saved = readConfig();
      const scopeType = opts.subscription
        ? 'SUBSCRIPTION'
        : opts.resource
          ? 'RESOURCE'
          : 'RESOURCE_GROUP';
      const scopeTarget = opts.subscription
        ? '/'
        : opts.resource || opts.group || saved.defaultResourceGroup || 'default-rg';
      const res = await createClient().callV1('POST', '/resource-manager', {
        action: 'create-lock',
        name,
        lockLevel: opts.level === 'ReadOnly' ? 'ReadOnly' : 'CanNotDelete',
        scopeType,
        scopeTarget,
        notes: opts.notes,
      });
      emit(res, this);
    });

  lockCmd
    .command('delete <idOrName>')
    .description('Remove a Management Lock by ID or name')
    .action(async function (this: Command, idOrName: string) {
      const res = await createClient().callV1('POST', '/resource-manager', {
        action: 'delete-lock',
        lockIdOrName: idOrName,
      });
      emit(res, this);
    });

  // ---------------------------------------------------------------------------
  // 5. sau role
  // ---------------------------------------------------------------------------
  const roleCmd = program
    .command('role')
    .description('Manage granular RBAC & ABAC role assignments for users and AI agents');

  roleCmd
    .command('list')
    .description('List RBAC role assignments')
    .option('--scope <scope>', 'Filter by scope prefix')
    .action(async function (this: Command, opts: { scope?: string }) {
      const qs = new URLSearchParams({ section: 'roles' });
      if (opts.scope) qs.set('scope', opts.scope);
      const res = await createClient().callV1<{ roleAssignments?: unknown[] }>('GET', `/resource-manager?${qs.toString()}`);
      emit(res.roleAssignments ?? res, this, ['id', 'principalId', 'principalType', 'roleDefinitionName', 'scope']);
    });

  roleCmd
    .command('create')
    .description('Create an RBAC role assignment')
    .requiredOption('--assignee <principalId>', 'Principal ID, email, or AI agent ID')
    .requiredOption('--role <roleName>', 'Owner | Contributor | Reader | User Access Administrator | Key Vault Secrets Officer | Cloud Database Operator | Storage Blob Data Contributor | Cloud SIEM Responder | AI Automation Operator | Network Contributor')
    .option('--scope <scope>', 'Resource scope URI', '/')
    .option('--type <principalType>', 'AIAgent | User | ServicePrincipal | ManagedIdentity', 'AIAgent')
    .option('--condition <expr>', 'Optional ABAC condition expression')
    .action(async function (
      this: Command,
      opts: { assignee: string; role: string; scope: string; type: string; condition?: string },
    ) {
      const res = await createClient().callV1('POST', '/resource-manager', {
        action: 'create-role-assignment',
        principalId: opts.assignee,
        roleDefinitionName: opts.role,
        scope: opts.scope,
        principalType: opts.type,
        conditionExpression: opts.condition,
      });
      emit(res, this);
    });

  roleCmd
    .command('delete <assignmentId>')
    .description('Delete an RBAC role assignment')
    .action(async function (this: Command, assignmentId: string) {
      const res = await createClient().callV1('POST', '/resource-manager', {
        action: 'delete-role-assignment',
        assignmentId,
      });
      emit(res, this);
    });

  // ---------------------------------------------------------------------------
  // 6. sau monitor
  // ---------------------------------------------------------------------------
  const monitorCmd = program
    .command('monitor')
    .description('Manage Diagnostic Settings and query Unified Activity Logs');

  monitorCmd
    .command('diagnostics-list')
    .description('List Diagnostic Settings')
    .action(async function (this: Command) {
      const res = await createClient().callV1<{ diagnosticSettings?: unknown[] }>('GET', '/resource-manager?section=diagnostics');
      emit(res.diagnosticSettings ?? res, this, ['id', 'name', 'targetResourceUri', 'sendToSentinel', 'retentionDays']);
    });

  monitorCmd
    .command('diagnostics-create <name>')
    .description('Create or update a Diagnostic Setting')
    .option('--scope <uri>', 'Target resource URI', '/')
    .option('--blob <container>', 'Archive to Blob Storage container')
    .option('--queue <queueName>', 'Stream to Cloud Message Bus queue/topic')
    .option('--webhook <httpsUrl>', 'Stream to HTTPS webhook sink')
    .option('--retention <days>', 'Retention days (1-2555)', '90')
    .action(async function (
      this: Command,
      name: string,
      opts: { scope: string; blob?: string; queue?: string; webhook?: string; retention: string },
    ) {
      const res = await createClient().callV1('POST', '/resource-manager', {
        action: 'upsert-diagnostic-setting',
        name,
        targetResourceUri: opts.scope,
        sendToSentinel: true,
        archiveBlobContainer: opts.blob,
        eventHubOrQueueName: opts.queue,
        webhookSinkUrl: opts.webhook,
        retentionDays: Number(opts.retention) || 90,
      });
      emit(res, this);
    });

  monitorCmd
    .command('diagnostics-delete <idOrName>')
    .description('Delete a Diagnostic Setting')
    .action(async function (this: Command, idOrName: string) {
      const res = await createClient().callV1('POST', '/resource-manager', {
        action: 'delete-diagnostic-setting',
        idOrName,
      });
      emit(res, this);
    });

  monitorCmd
    .command('activity-log')
    .description('Query the Unified Activity Log across Resource Manager, VM, Network, and Cloud SIEM planes')
    .option('-n, --limit <n>', 'Max entries to return', '40')
    .action(async function (this: Command, opts: { limit: string }) {
      const limit = Math.max(1, Math.min(200, Number(opts.limit) || 40));
      const res = await createClient().callV1<{ activityLog?: unknown[] }>('GET', `/resource-manager?section=activity&limit=${limit}`);
      emit(res.activityLog ?? res, this, ['timestamp', 'category', 'operationName', 'resourceUri', 'status']);
    });

  // ---------------------------------------------------------------------------
  // 7. sau quota
  // ---------------------------------------------------------------------------
  const quotaCmd = program
    .command('quota')
    .description('Inspect live subscription quotas and utilization');

  quotaCmd
    .command('list')
    .description('List live compute, storage, database, and SaaS quotas')
    .action(async function (this: Command) {
      const res = await createClient().callV1<{ quotas?: unknown[] }>('GET', '/resource-manager?section=quotas');
      emit(res.quotas ?? res, this, ['quotaName', 'displayName', 'currentValue', 'limit', 'unit', 'utilizationPercent']);
    });

  // ---------------------------------------------------------------------------
  // 8. sau network
  // ---------------------------------------------------------------------------
  const netCmd = program
    .command('network')
    .description('Manage VPCs, firewalls, WireGuard tunnels, checkpoints, DNS, APIM & Access Gateway');

  netCmd
    .command('list')
    .description('Show environment network fabric and subnets')
    .action(async function (this: Command) {
      emit(await createClient().callV1('GET', '/networks'), this);
    });

  netCmd
    .command('firewall-list')
    .description('List perimeter and east-west firewall rules')
    .action(async function (this: Command) {
      emit(await createClient().callV1('GET', '/network/firewall'), this);
    });

  netCmd
    .command('tunnels-list')
    .description('List cloud VPN / WireGuard tunnels')
    .action(async function (this: Command) {
      emit(await createClient().callV1('GET', '/network/tunnels'), this);
    });

  netCmd
    .command('checkpoints-list')
    .description('List saved network configuration checkpoints')
    .action(async function (this: Command) {
      const res = await createClient().callV1<{ checkpoints?: unknown[] }>('GET', '/network/checkpoints');
      emit(res.checkpoints ?? res, this, ['id', 'name', 'kind', 'restoreCount', 'createdAt']);
    });

  netCmd
    .command('checkpoint-create [name]')
    .description('Save a named network configuration checkpoint')
    .option('-d, --description <desc>', 'Optional checkpoint description')
    .action(async function (this: Command, name: string | undefined, opts: { description?: string }) {
      const res = await createClient().callV1('POST', '/network/checkpoints', {
        ...(name ? { name } : {}),
        ...(opts.description ? { description: opts.description } : {}),
      });
      emit(res, this);
    });

  netCmd
    .command('checkpoint-restore <nameOrId>')
    .description('Record and restore a saved network checkpoint')
    .action(async function (this: Command, nameOrId: string) {
      const res = await createClient().callV1('POST', '/network/checkpoints', {
        action: 'restore',
        checkpointId: nameOrId,
        name: nameOrId,
      });
      emit(res, this);
    });

  netCmd
    .command('dns-list')
    .description('List Cloud DNS zones and records')
    .option('-z, --zone <zone>', 'Optional zone filter')
    .action(async function (this: Command, opts: { zone?: string }) {
      const qs = opts.zone ? `?zone=${encodeURIComponent(opts.zone)}` : '';
      emit(await createClient().callV1('GET', `/cloud-dns${qs}`), this);
    });

  netCmd
    .command('dns-create <zoneName>')
    .description('Create a public or private Cloud DNS zone')
    .option('--private', 'Create PRIVATE_VNET split-horizon zone')
    .option('--dnssec', 'Enable DNSSEC signing')
    .action(async function (this: Command, zoneName: string, opts: { private?: boolean; dnssec?: boolean }) {
      const res = await createClient().callV1('POST', '/cloud-dns', {
        action: 'create-zone',
        zoneName,
        zoneType: opts.private ? 'PRIVATE_VNET' : 'PUBLIC',
        dnssecEnabled: Boolean(opts.dnssec),
      });
      emit(res, this);
    });

  netCmd
    .command('apim-list')
    .description('List API Management & Global Edge Gateway routes and WAF pools')
    .action(async function (this: Command) {
      emit(await createClient().callV1('GET', '/apim'), this);
    });

  netCmd
    .command('access-gateway-list')
    .alias('bastion-list')
    .description('List zero-public-IP Access Gateway hosts and JIT sessions')
    .action(async function (this: Command) {
      emit(await createClient().callV1('GET', '/access-gateway'), this);
    });

  // ---------------------------------------------------------------------------
  // 9. sau secrets (alias: keyvault)
  // ---------------------------------------------------------------------------
  const kvCmd = program
    .command('secrets')
    .alias('keyvault')
    .description('Manage AES-256-GCM envelope-encrypted Secrets & KMS entries');

  kvCmd
    .command('list')
    .description('List secret metadata in Secrets & KMS')
    .option('-v, --vault <vaultName>', 'Vault name', 'default-vault')
    .action(async function (this: Command, opts: { vault: string }) {
      emit(await createClient().callV1('GET', `/secrets?vault=${encodeURIComponent(opts.vault)}`), this);
    });

  kvCmd
    .command('secret-get <name>')
    .description('Read and decrypt a stored secret')
    .option('-v, --vault <vaultName>', 'Vault name', 'default-vault')
    .action(async function (this: Command, name: string, opts: { vault: string }) {
      const qs = new URLSearchParams({ vault: opts.vault, name });
      emit(await createClient().callV1('GET', `/secrets?${qs.toString()}`), this);
    });

  kvCmd
    .command('secret-set <name> <value>')
    .description('Store a new versioned secret in Secrets & KMS')
    .option('-v, --vault <vaultName>', 'Vault name', 'default-vault')
    .option('--content-type <ct>', 'MIME content type', 'text/plain')
    .action(async function (this: Command, name: string, value: string, opts: { vault: string; contentType: string }) {
      const res = await createClient().callV1('POST', '/secrets', {
        vaultName: opts.vault,
        name,
        value,
        contentType: opts.contentType,
      });
      emit(res, this);
    });

  // ---------------------------------------------------------------------------
  // 10. sau cloud-db (alias: cosmosdb)
  // ---------------------------------------------------------------------------
  const cosmosCmd = program
    .command('cloud-db')
    .alias('cosmosdb')
    .description('Manage SAU Multi-Model Cloud Database & pgvector instances');

  cosmosCmd
    .command('list')
    .description('List Multi-Model Cloud Database instances')
    .action(async function (this: Command) {
      const res = await createClient().callV1<{ databases?: unknown[] }>('GET', '/cosmos');
      emit(res.databases ?? res, this, ['id', 'name', 'engineModel', 'consistencyLevel', 'status']);
    });

  cosmosCmd
    .command('create <name>')
    .description('Provision a new Multi-Model Cloud Database')
    .option('-m, --model <model>', 'DOCUMENT_NOSQL | VECTOR_AI | KEY_VALUE | KEY_VALUE_TTL | RELATIONAL_SQL | GRAPH_RELATIONS', 'DOCUMENT_NOSQL')
    .option('-c, --consistency <level>', 'STRONG | BOUNDED_STALENESS | SESSION | EVENTUAL', 'SESSION')
    .action(async function (this: Command, name: string, opts: { model: string; consistency: string }) {
      const res = await createClient().callV1('POST', '/cosmos', {
        action: 'create-db',
        name,
        engineModel: opts.model,
        consistencyLevel: opts.consistency,
      });
      emit(res, this);
    });

  cosmosCmd
    .command('delete <databaseId>')
    .description('Delete a Multi-Model Cloud Database (enforces Management Locks)')
    .action(async function (this: Command, databaseId: string) {
      const res = await createClient().callV1('POST', '/cosmos', {
        action: 'delete-db',
        databaseId,
      });
      emit(res, this);
    });

  cosmosCmd
    .command('keys-rotate <databaseId>')
    .description('Rotate primary & secondary Cloud Database keys')
    .action(async function (this: Command, databaseId: string) {
      const res = await createClient().callV1('POST', '/cosmos', {
        action: 'rotate-keys',
        databaseId,
      });
      emit(res, this);
    });

  cosmosCmd
    .command('item-upsert <databaseId> <itemKey> <jsonDoc>')
    .description('Upsert a JSON document into a Cloud Database collection')
    .option('--collection <name>', 'Collection name', 'default')
    .action(async function (
      this: Command,
      databaseId: string,
      itemKey: string,
      jsonDoc: string,
      opts: { collection: string },
    ) {
      const res = await createClient().callV1('POST', '/cosmos', {
        action: 'upsert-item',
        databaseId,
        collectionName: opts.collection,
        itemKey,
        document: parseJsonSafe(jsonDoc),
      });
      emit(res, this);
    });

  cosmosCmd
    .command('items-query <databaseId>')
    .description('Query items from a Cloud Database collection')
    .option('--collection <name>', 'Collection name')
    .action(async function (this: Command, databaseId: string, opts: { collection?: string }) {
      const res = await createClient().callV1('POST', '/cosmos', {
        action: 'query-items',
        databaseId,
        collectionName: opts.collection,
      });
      emit(res, this);
    });

  // ---------------------------------------------------------------------------
  // 11. sau storage
  // ---------------------------------------------------------------------------
  const storageCmd = program
    .command('storage')
    .description('Manage Azure-backed Cloud Blob Storage, quotas, and cloud file providers');

  storageCmd
    .command('blobs-list')
    .description('List Blob containers, objects, and storage quota')
    .option('-c, --container <name>', 'Optional container filter')
    .action(async function (this: Command, opts: { container?: string }) {
      const qs = opts.container ? `?container=${encodeURIComponent(opts.container)}` : '';
      emit(await createClient().callV1('GET', `/blob-storage${qs}`), this);
    });

  storageCmd
    .command('blob-put <container> <blobPath> <content>')
    .description('Upload string/JSON content to a Blob container')
    .action(async function (this: Command, container: string, blobPath: string, content: string) {
      const qs = new URLSearchParams({ container, blob: blobPath });
      const res = await createClient().putRawV1(`/blob-storage?${qs.toString()}`, content);
      emit(res, this);
    });

  storageCmd
    .command('plan-purchase [tierCode]')
    .description('Purchase a Azure-backed Cloud Blob Storage plan (BLOB_250GB | BLOB_1TB | BLOB_5TB | BLOB_25TB)')
    .action(async function (this: Command, tierCode = 'BLOB_250GB') {
      const res = await createClient().callV1('POST', '/blob-storage', {
        action: 'purchase-storage-plan',
        tierCode,
      });
      emit(res, this);
    });

  storageCmd
    .command('files-list')
    .description('List cloud storage files')
    .option('-p, --provider <provider>', 'telegramdrive | environment', 'environment')
    .option('--path <dir>', 'Directory path', '/')
    .action(async function (this: Command, opts: { provider: string; path: string }) {
      const qs = new URLSearchParams({ provider: opts.provider, path: opts.path });
      emit(await createClient().callV1('GET', `/storage?${qs.toString()}`), this);
    });

  // ---------------------------------------------------------------------------
  // 12. sau acr
  // ---------------------------------------------------------------------------
  const acrCmd = program
    .command('acr')
    .description('Manage OCI Container Registries and vulnerability-gated manifests');

  acrCmd
    .command('list')
    .description('List Container Registries and OCI manifests')
    .option('-r, --registry <idOrName>', 'Optional registry filter')
    .action(async function (this: Command, opts: { registry?: string }) {
      const qs = opts.registry ? `?registry=${encodeURIComponent(opts.registry)}` : '';
      emit(await createClient().callV1('GET', `/container-registry${qs}`), this);
    });

  acrCmd
    .command('push-manifest <registryIdOrName> <repository> [tag]')
    .description('Register an OCI container manifest')
    .action(async function (this: Command, registryIdOrName: string, repository: string, tag = 'latest') {
      const res = await createClient().callV1('POST', '/container-registry', {
        registryIdOrName,
        repository,
        tag,
      });
      emit(res, this);
    });

  // ---------------------------------------------------------------------------
  // 13. sau cloud-siem (aliases: siem, sentinel)
  // ---------------------------------------------------------------------------
  const sentinelCmd = program
    .command('cloud-siem')
    .aliases(['siem', 'sentinel'])
    .description('Operate SAU Cloud SIEM, threat hunting, and SOAR playbooks');

  sentinelCmd
    .command('show')
    .description('Show Cloud SIEM workspace, open incidents, playbooks, and recent events')
    .option('--kql <query>', 'Optional KQL query')
    .action(async function (this: Command, opts: { kql?: string }) {
      const qs = opts.kql ? `?kql=${encodeURIComponent(opts.kql)}` : '';
      emit(await createClient().callV1('GET', `/cloud-siem${qs}`), this);
    });

  sentinelCmd
    .command('kql <query>')
    .description('Execute a KQL threat-hunting query against SAU Cloud SIEM')
    .action(async function (this: Command, query: string) {
      const res = await createClient().callV1('POST', '/cloud-siem', {
        action: 'run-kql',
        kql: query,
      });
      emit(res, this);
    });

  sentinelCmd
    .command('playbook-create <name>')
    .description('Create an automated Cloud SIEM SOAR playbook')
    .option('--severity <sev>', 'INFO | LOW | MEDIUM | HIGH | CRITICAL', 'HIGH')
    .option('--action <act>', 'CREATE_INCIDENT_ONLY | BLOCK_SOURCE_IP | WEBHOOK_POST', 'CREATE_INCIDENT_ONLY')
    .option('--webhook <url>', 'Webhook URL when action is WEBHOOK_POST')
    .action(async function (
      this: Command,
      name: string,
      opts: { severity: string; action: string; webhook?: string },
    ) {
      const res = await createClient().callV1('POST', '/cloud-siem', {
        action: 'create-playbook',
        name,
        minSeverity: opts.severity,
        actionType: opts.action,
        webhookUrl: opts.webhook,
      });
      emit(res, this);
    });

  sentinelCmd
    .command('triage <incidentId>')
    .description('Run automated AI incident triage on a Cloud SIEM incident')
    .action(async function (this: Command, incidentId: string) {
      const res = await createClient().callV1('POST', '/cloud-siem', {
        action: 'triage-ai',
        incidentId,
      });
      emit(res, this);
    });

  // ---------------------------------------------------------------------------
  // 14. sau security
  // ---------------------------------------------------------------------------
  const secCmd = program
    .command('security')
    .description('Manage Cloud Security Posture (CSPM), EASM, and Data Governance (DLP)');

  secCmd
    .command('posture')
    .description('Show Cloud Secure Score, EASM findings, and Data Governance classifications')
    .action(async function (this: Command) {
      emit(await createClient().callV1('GET', '/security-posture'), this);
    });

  secCmd
    .command('scan')
    .description('Trigger a live Cloud CSPM posture scan')
    .action(async function (this: Command) {
      emit(await createClient().callV1('POST', '/security-posture', { action: 'scan-posture' }), this);
    });

  secCmd
    .command('easm-scan <domain>')
    .description('Scan an external domain for EASM attack surface exposure')
    .action(async function (this: Command, domain: string) {
      emit(
        await createClient().callV1('POST', '/security-posture', {
          action: 'scan-easm',
          assetTarget: domain,
        }),
        this,
      );
    });

  // ---------------------------------------------------------------------------
  // 15. sau identity (alias: entra)
  // ---------------------------------------------------------------------------
  const entraCmd = program
    .command('identity')
    .alias('entra')
    .description('Manage Cloud Identity Governance, Zero-Trust Access (ZTNA), and Verified Credentials');

  entraCmd
    .command('show')
    .description('Show Cloud Identity Governance, Zero-Trust Access, and Verified Credentials snapshot')
    .action(async function (this: Command) {
      emit(await createClient().callV1('GET', '/identity-governance'), this);
    });

  entraCmd
    .command('gsa-evaluate <destination>')
    .description('Evaluate Zero-Trust Zero-Trust Access policy for a destination host')
    .action(async function (this: Command, destination: string) {
      emit(
        await createClient().callV1('POST', '/identity-governance', {
          action: 'evaluate-gsa',
          destination,
        }),
        this,
      );
    });

  entraCmd
    .command('vc-issue <subjectDisplayName>')
    .description('Issue an ES256 W3C Verifiable Credential')
    .option('--type <vcType>', 'VerifiedEmployee | ZeroTrustContractor | HardwareEnclaveOperator | CustomerKYB', 'VerifiedEmployee')
    .action(async function (this: Command, subjectDisplayName: string, opts: { type: string }) {
      emit(
        await createClient().callV1('POST', '/identity-governance', {
          subjectDisplayName,
          credentialType: opts.type,
        }),
        this,
      );
    });

  // ---------------------------------------------------------------------------
  // 16. sau functionapp
  // ---------------------------------------------------------------------------
  const fnCmd = program
    .command('functionapp')
    .description('Manage Serverless Functions, Batch Pools, and Confidential Enclaves');

  fnCmd
    .command('list')
    .description('List Serverless Functions, Batch Pools, and Confidential Attestations')
    .action(async function (this: Command) {
      emit(await createClient().callV1('GET', '/serverless-compute'), this);
    });

  fnCmd
    .command('invoke <nameOrId> [jsonPayload]')
    .description('Invoke a Serverless Function by name or ID')
    .action(async function (this: Command, nameOrId: string, jsonPayload?: string) {
      emit(
        await createClient().callV1('POST', '/serverless-compute', {
          functionIdOrName: nameOrId,
          payload: parseJsonSafe(jsonPayload),
        }),
        this,
      );
    });

  // ---------------------------------------------------------------------------
  // 17. sau iot
  // ---------------------------------------------------------------------------
  const iotCmd = program
    .command('iot')
    .description('Manage IoT Device Broker, Spatial Asset Graph, and Resiliency Chaos drills');

  iotCmd
    .command('show')
    .description('Show IoT devices, Spatial Asset Graph, and Chaos experiments')
    .action(async function (this: Command) {
      emit(await createClient().callV1('GET', '/iot-chaos'), this);
    });

  iotCmd
    .command('chaos-run <name> [targetResource]')
    .description('Run a safe Resiliency Chaos drill')
    .option('--fault <faultType>', 'LATENCY_INJECTION | ORIGIN_BLACKHOLE_SIM | DNS_FAILOVER_DRILL', 'LATENCY_INJECTION')
    .action(async function (this: Command, name: string, targetResource = 'sau-primary-origin', opts: { fault: string }) {
      emit(
        await createClient().callV1('POST', '/iot-chaos', {
          action: 'run-chaos-experiment',
          name,
          targetResource,
          faultType: opts.fault,
        }),
        this,
      );
    });

  iotCmd
    .command('twin-upsert <twinName>')
    .description('Create or update a Spatial Asset Graph node')
    .action(async function (this: Command, twinName: string) {
      emit(await createClient().callV1('POST', '/iot-chaos', { twinName }), this);
    });

  // ---------------------------------------------------------------------------
  // 19. sau flags (alias: appconfig)
  // ---------------------------------------------------------------------------
  const appCfgCmd = program
    .command('flags')
    .alias('appconfig')
    .description('Manage Dynamic Config key-values and feature flags');

  appCfgCmd
    .command('list')
    .description('List Dynamic Config entries and feature flags')
    .option('-s, --store <storeName>', 'Store name', 'default-config')
    .option('-l, --label <label>', 'Environment label', 'production')
    .action(async function (this: Command, opts: { store: string; label: string }) {
      const qs = new URLSearchParams({ store: opts.store, label: opts.label });
      emit(await createClient().callV1('GET', `/feature-flags?${qs.toString()}`), this);
    });

  appCfgCmd
    .command('set <key> <value>')
    .description('Upsert a configuration value or feature flag')
    .option('-s, --store <storeName>', 'Store name', 'default-config')
    .option('-l, --label <label>', 'Environment label', 'production')
    .option('--flag', 'Create as FEATURE_FLAG instead of CONFIG_VALUE')
    .action(async function (
      this: Command,
      key: string,
      value: string,
      opts: { store: string; label: string; flag?: boolean },
    ) {
      emit(
        await createClient().callV1('POST', '/feature-flags', {
          storeName: opts.store,
          label: opts.label,
          key,
          value,
          kind: opts.flag ? 'FEATURE_FLAG' : 'CONFIG_VALUE',
        }),
        this,
      );
    });

  // ---------------------------------------------------------------------------
  // 20. sau queues (alias: servicebus)
  // ---------------------------------------------------------------------------
  const sbCmd = program
    .command('queues')
    .alias('servicebus')
    .description('Publish and receive CloudEvents on Cloud Message Bus queues/topics');

  sbCmd
    .command('receive <entityId>')
    .description('Receive and complete messages from a Cloud Message Bus entity')
    .option('-m, --max <n>', 'Max messages (1-50)', '10')
    .action(async function (this: Command, entityId: string, opts: { max: string }) {
      const qs = new URLSearchParams({ entityId, max: opts.max });
      emit(await createClient().callV1('GET', `/queues?${qs.toString()}`), this);
    });

  sbCmd
    .command('send <entityId> <jsonBody>')
    .description('Publish a JSON message to a Cloud Message Bus entity')
    .option('--subject <subject>', 'Optional CloudEvents subject')
    .action(async function (this: Command, entityId: string, jsonBody: string, opts: { subject?: string }) {
      emit(
        await createClient().callV1('POST', '/queues', {
          entityId,
          subject: opts.subject,
          data: parseJsonSafe(jsonBody),
        }),
        this,
      );
    });

  // ---------------------------------------------------------------------------
  // 21. sau workflows
  // ---------------------------------------------------------------------------
  const wfCmd = program
    .command('workflows')
    .description('List and trigger serverless Cloud Workflows');

  wfCmd
    .command('list')
    .description('List Cloud Workflows and recent execution runs')
    .option('-w, --workflow <id>', 'Optional workflow ID filter')
    .action(async function (this: Command, opts: { workflow?: string }) {
      const qs = opts.workflow ? `?workflowId=${encodeURIComponent(opts.workflow)}` : '';
      emit(await createClient().callV1('GET', `/workflows${qs}`), this);
    });

  wfCmd
    .command('trigger <workflowIdOrName> [jsonInput]')
    .description('Trigger a Cloud Workflow execution')
    .action(async function (this: Command, workflowIdOrName: string, jsonInput?: string) {
      emit(
        await createClient().callV1('POST', '/workflows', {
          workflowId: workflowIdOrName,
          input: parseJsonSafe(jsonInput),
        }),
        this,
      );
    });

  // ---------------------------------------------------------------------------
  // 22. sau governance
  // ---------------------------------------------------------------------------
  const govCmd = program
    .command('governance')
    .description('Inspect Cloud Policy compliance, FinOps Advisor, and Recovery Stores');

  govCmd
    .command('show')
    .description('Show Policy rules, compliance evaluation, FinOps Advisor, and metered usage')
    .action(async function (this: Command) {
      emit(await createClient().callV1('GET', '/governance'), this);
    });

  govCmd
    .command('settle')
    .description('Settle accrued metered usage')
    .option('--channel <ch>', 'CREDIT_WALLET | STRIPE_INVOICE_ITEM', 'CREDIT_WALLET')
    .action(async function (this: Command, opts: { channel: string }) {
      emit(
        await createClient().callV1('POST', '/governance', {
          action: 'settle-metered-usage',
          channel: opts.channel,
        }),
        this,
      );
    });

  govCmd
    .command('recovery-stores')
    .alias('recovery-vaults')
    .description('List immutable WORM Backup & Recovery Stores and backup items')
    .action(async function (this: Command) {
      emit(await createClient().callV1('GET', '/backup-recovery'), this);
    });

  // ---------------------------------------------------------------------------
  // 23. sau saas (SAU Cloud & Commercial SaaS Marketplace)
  // ---------------------------------------------------------------------------
  const saasCmd = program
    .command('saas')
    .description('Browse, subscribe to, and manage SAU Cloud & Commercial SaaS offerings');

  saasCmd
    .command('catalog')
    .description('Search the 139-offering Cloud & Commercial SaaS catalog')
    .option('-q, --query <text>', 'Search keyword')
    .option('-c, --category <cat>', 'Category ID or HOT_2026 | SAAS_ONLY')
    .action(async function (this: Command, opts: { query?: string; category?: string }) {
      const qs = new URLSearchParams();
      if (opts.query) qs.set('q', opts.query);
      if (opts.category) qs.set('category', opts.category);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const res = await createClient().callV1<{ catalog?: unknown[] }>('GET', `/cloud-services${suffix}`);
      emit(res.catalog ?? res, this, ['id', 'name', 'category', 'starterMonthlyCents', 'deliveryMode']);
    });

  saasCmd
    .command('subscriptions')
    .description('List active Cloud & SaaS subscriptions')
    .action(async function (this: Command) {
      const res = await createClient().callV1<{ subscriptions?: unknown[] }>('GET', '/cloud-services');
      emit(res.subscriptions ?? res, this, ['id', 'serviceId', 'serviceName', 'tier', 'status']);
    });

  saasCmd
    .command('subscribe <serviceId>')
    .description('Subscribe to and auto-provision a Cloud or SaaS service')
    .option('-t, --tier <tier>', 'STARTER | PRO | ENTERPRISE', 'STARTER')
    .option('--domain <customDomainOrName>', 'Optional custom name or domain')
    .action(async function (this: Command, serviceId: string, opts: { tier: string; domain?: string }) {
      const res = await createClient().callV1('POST', '/cloud-services', {
        serviceId,
        tier: opts.tier,
        customDomainOrName: opts.domain,
      });
      emit(res, this);
    });

  saasCmd
    .command('cancel <subscriptionId>')
    .description('Cancel an active Cloud or SaaS subscription (enforces Management Locks)')
    .action(async function (this: Command, subscriptionId: string) {
      const res = await createClient().callV1('POST', '/cloud-services', {
        action: 'cancel',
        subscriptionId,
      });
      emit(res, this);
    });
}
