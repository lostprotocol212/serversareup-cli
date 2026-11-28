/**
 * SAU API client — a thin wrapper over the public v1 REST API.
 *
 * Every method here maps 1:1 to a real, shipping `/api/v1/*` endpoint
 * (see app/api/v1/* and public/openapi.v1.json). Auth is a Bearer personal
 * access token (sau_...). Nothing in this file calls an endpoint that does
 * not exist on the live API.
 */

import { resolveCredentials } from './config.js';

/** Shape returned by GET /api/v1/instances (list) and ?id= (single). */
export interface Instance {
  id: string;
  name: string;
  status: string;
  publicIp: string | null;
  hostname: string | null;
  selectedOs: string | null;
  createdAt: string;
  product?: { name: string; type: string } | null;
}

/** Shape returned by GET /api/v1/ssh-keys. */
export interface SSHKey {
  id: string;
  name: string;
  fingerprint: string;
  status?: string;
  createdAt: string;
}

/** Shape returned by GET /api/v1/account. */
export interface Account {
  id: string;
  email: string;
  name: string | null;
  role: string;
  createdAt: string;
  resources: { instances: number; sshKeys: number; orders: number };
  token: { id: string; scopes: string[] };
}

export type PowerAction = 'start' | 'stop' | 'restart';

export interface InstanceAccess {
  instanceId: string;
  status: string;
  ssh: { host: string; port: number; username: string; command: string } | null;
  consolePath: string;
  credentials?: { username: string; password: string };
}

export interface ConsoleProbe {
  available: boolean;
  type?: string;
  reason?: string;
}

export interface ConsoleSession {
  type: string;
  iframeUrl?: string;
  expiresIn?: number;
  note?: string;
}

export interface BackupRecord {
  id: string;
  name: string;
  description?: string;
  status: string;
  createdAt: string;
}

export interface BackupSource {
  lineageId: string;
  instanceId: string;
  instanceName: string;
  selectedOs: string;
  mountPath: string;
  sizeGiB: number;
  volumeType: string;
}

export interface BackupQuote {
  eligible: true;
  observedAt: string;
  reservesCapacity: false;
  checkoutRevalidates: true;
  source: { lineageId: string; instanceId: string; selectedOs: string; mountPath: string; sizeGiB: number };
  price: { currency: 'usd'; amountCents: number; billingInterval: 'month'; quantity: 1 };
  policy: { maximumProtectedGiB: number; maximumRecoveryPoints: number; maximumAgeMinutes: number; cadenceMinutes: number };
  checkout: { endpoint: string; requiredScopes: string[]; order: Record<string, unknown>; instructions: string };
}

export interface SnapshotRecord {
  id?: string;
  name: string;
  description?: string;
  status: string;
  imageId?: string;
  createdAt?: string;
}

export interface UsageSummary {
  window: { since: string; until: string };
  instances: { byStatus: Record<string, number>; total: number };
  bandwidth: { bytesIn: number; bytesOut: number; totalBytes: number };
  overageCharges: { overageBytes: number; amountCents: number };
  subscriptions: Array<{ id: string; status: string; billingInterval: string; currentPeriodEnd: string | null }>;
  invoicesPaid: { count: number; totalCents: number };
}

export interface RequestSpec {
  method: string;
  url: string;
  body?: string;
}

const USER_AGENT = 'sau-cli/0.3.1';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * Validate SAU_API_BASE before attaching Bearer credentials: rejects credentials/queries/hashes
 * and requires HTTPS unless targeting local loopback or SAU_ALLOW_INSECURE_HTTP=1.
 */
export function validateSauApiBaseUrl(rawBaseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawBaseUrl);
  } catch {
    throw new Error('SAU_API_BASE must be a valid URL (e.g. https://serversareup.com).');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('SAU_API_BASE must not contain URL credentials, query parameters, or fragments.');
  }
  const allowInsecure = process.env.SAU_ALLOW_INSECURE_HTTP === '1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && (LOOPBACK_HOSTS.has(parsed.hostname) || allowInsecure))) {
    throw new Error('SAU_API_BASE must use https:// (http:// is allowed only for localhost/127.0.0.1 unless SAU_ALLOW_INSECURE_HTTP=1).');
  }
  return parsed.toString().replace(/\/+$/, '');
}

/**
 * Build the absolute request spec (method, URL, JSON body) for a v1 call.
 * Exported and pure so arg/route construction can be unit-tested without a
 * network round-trip.
 */
export function buildRequest(
  baseUrl: string,
  method: string,
  path: string,
  body?: unknown,
): RequestSpec {
  const base = validateSauApiBaseUrl(baseUrl);
  return {
    method,
    url: `${base}/api/v1${path}`,
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public retryAfter?: string | null) {
    super(message);
    this.name = 'ApiError';
  }
}

export type GuestCommandResult = {
  stdout: string; stderr: string; exitCode: number; pending?: false;
} | { pending: true; operationId: string; status: string; pollUrl: string };

export class SAUClient {
  constructor(private token: string, private baseUrl: string) {}

  private async request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    const spec = buildRequest(this.baseUrl, method, path, body);
    const res = await fetch(spec.url, {
      method: spec.method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
        ...headers,
      },
      body: spec.body,
      signal: AbortSignal.timeout(75_000),
    });

    if (!res.ok) {
      const text = await res.text();
      let message = text;
      let code: string | undefined;
      try {
        const json = JSON.parse(text) as { error?: string; message?: string; code?: string };
        message = json.error || json.message || text;
        code = json.code;
      } catch {
        /* keep raw text */
      }
      throw new ApiError(res.status, `${code ? `${code}: ` : ''}${message || res.statusText}`, code, res.headers.get('retry-after'));
    }

    // 204/empty bodies are valid for some endpoints.
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  }

  // --- Instances (GET /instances, GET /instances?id=, POST /instances/{id}/power) ---

  async listInstances(): Promise<Instance[]> {
    const instances: Instance[] = [];
    while (true) {
      const data = await this.request<{ instances: Instance[]; total?: number }>('GET', `/instances?limit=200&offset=${instances.length}`);
      const page = data.instances ?? [];
      instances.push(...page);
      if (page.length === 0 || instances.length >= (data.total ?? instances.length)) return instances;
    }
  }

  async getCatalog(type?: string): Promise<Record<string, unknown>> {
    return this.request('GET', `/catalog${type ? `?type=${encodeURIComponent(type)}` : ''}`);
  }

  async createOrder(order: Record<string, unknown>, idempotencyKey: string): Promise<Record<string, unknown>> {
    return this.request('POST', '/orders', order, { 'Idempotency-Key': idempotencyKey });
  }

  async getOrder(id: string): Promise<Record<string, unknown>> {
    return this.request('GET', `/orders/${encodeURIComponent(id)}`);
  }

  async listOrders(): Promise<Record<string, unknown>> { return this.request('GET', '/orders'); }

  async getInstanceAccess(id: string, credentials = false): Promise<InstanceAccess> {
    return this.request('GET', `/instances/${encodeURIComponent(id)}/access${credentials ? '?credentials=true' : ''}`);
  }

  async execInstance(id: string, command: string[]): Promise<GuestCommandResult> {
    return this.request('POST', `/instances/${encodeURIComponent(id)}/exec`, { command });
  }

  async getInstance(id: string): Promise<Instance> {
    const data = await this.request<{ instance: Instance }>(
      'GET',
      `/instances?id=${encodeURIComponent(id)}`,
    );
    return data.instance;
  }

  async powerInstance(id: string, action: PowerAction): Promise<{ success: boolean; action: string }> {
    return this.request('POST', `/instances/${encodeURIComponent(id)}/power`, { action });
  }

  async deleteInstance(id: string, options: { permanent?: boolean; idempotencyKey?: string } = {}): Promise<{
    success: boolean; softDeleted: boolean; accepted?: boolean; pending?: boolean;
    commandId?: string | null; commandStatus?: string; replayed?: boolean; message?: string;
  }> {
    return this.request('DELETE', `/instances/${encodeURIComponent(id)}${options.permanent ? '?permanent=true' : ''}`,
      undefined, options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {});
  }

  async rebuildInstance(
    id: string,
    body: { imageId?: string; os?: string; confirm?: 'REBUILD' },
  ): Promise<{ success?: boolean; accepted?: boolean; pending?: boolean; commandId?: string; status?: string; message?: string }> {
    return this.request('POST', `/instances/${encodeURIComponent(id)}/rebuild`, { confirm: 'REBUILD', ...body });
  }

  async resizeInstance(
    id: string,
    body: { plan?: string; size?: string; cores?: number; ramMb?: number },
  ): Promise<{
    success?: boolean;
    accepted?: boolean;
    pending?: boolean;
    plan?: string;
    size?: string;
    commandId?: string;
    message?: string;
    resized?: { cores: number; ramMb: number };
  }> {
    const payload = body.plan || body.size
      ? { ...(body.plan ? { plan: body.plan } : {}), ...(body.size ? { size: body.size } : {}) }
      : body;
    return this.request('POST', `/instances/${encodeURIComponent(id)}/resize`, payload);
  }

  // --- SSH keys (GET /ssh-keys) ---

  async listSSHKeys(): Promise<SSHKey[]> {
    const data = await this.request<{ sshKeys: SSHKey[] }>('GET', '/ssh-keys');
    return data.sshKeys ?? [];
  }

  // --- Account (GET /account) ---

  async getAccount(): Promise<Account> {
    return this.request<Account>('GET', '/account');
  }

  // --- Version (GET /version — unauthenticated, used to validate connectivity) ---

  async getVersion(): Promise<{ currentVersion: string; latestVersion: string }> {
    return this.request('GET', '/version');
  }

  // --- Console (GET/POST /instances/{id}/console) ---

  async probeConsole(instanceId: string): Promise<ConsoleProbe> {
    return this.request('GET', `/instances/${encodeURIComponent(instanceId)}/console`);
  }

  async openConsole(instanceId: string): Promise<ConsoleSession> {
    return this.request('POST', `/instances/${encodeURIComponent(instanceId)}/console`);
  }

  // --- Backups (GET/POST /instances/{id}/backups) ---

  async listBackupSources(): Promise<BackupSource[]> {
    const sources: BackupSource[] = [];
    for (let offset = 0; ; offset += 100) {
      const page = await this.request<{ sources: BackupSource[]; total: number }>('GET', `/backups/sources?limit=100&offset=${offset}`);
      if (!Array.isArray(page.sources) || !Number.isSafeInteger(page.total) || page.total < 0) throw new Error('Invalid backup source response');
      sources.push(...page.sources);
      if (offset + 100 >= page.total) return sources;
    }
  }

  async getGameOperation(id: string, operationId: string): Promise<Record<string, unknown>> {
    return this.request('GET', '/instances/' + encodeURIComponent(id) + '/game-server/control?operationId=' + encodeURIComponent(operationId));
  }

  async quoteBackupPolicy(productSlug: string, lineageId: string): Promise<BackupQuote> {
    return this.request('GET', `/backups/quote?productSlug=${encodeURIComponent(productSlug)}&lineageId=${encodeURIComponent(lineageId)}`);
  }

  async listBackups(instanceId: string): Promise<BackupRecord[]> {
    const data = await this.request<{ backups: BackupRecord[] }>(
      'GET',
      `/instances/${encodeURIComponent(instanceId)}/backups`,
    );
    return data.backups ?? [];
  }

  async createBackup(
    instanceId: string,
    body: { notes?: string },
  ): Promise<BackupRecord> {
    const data = await this.request<{
      backup?: BackupRecord;
      commandId?: string;
      status?: string;
    }>(
      'POST',
      `/instances/${encodeURIComponent(instanceId)}/backups`,
      body,
    );
    return data.backup ?? {
      id: data.commandId ?? instanceId,
      name: body.notes ?? 'backup',
      status: data.status ?? 'PENDING',
      createdAt: new Date().toISOString(),
    };
  }

  // --- Snapshots (GET/POST /instances/{id}/snapshots) ---

  async listSnapshots(instanceId: string): Promise<SnapshotRecord[]> {
    const data = await this.request<{ snapshots: SnapshotRecord[] }>(
      'GET',
      `/instances/${encodeURIComponent(instanceId)}/snapshots`,
    );
    return data.snapshots ?? [];
  }

  async createSnapshot(
    instanceId: string,
    body: { name?: string; description?: string },
  ): Promise<SnapshotRecord> {
    const data = await this.request<{
      snapshot?: SnapshotRecord;
      commandId?: string;
      status?: string;
      snapshotName?: string;
    }>(
      'POST',
      `/instances/${encodeURIComponent(instanceId)}/snapshots`,
      body,
    );
    return data.snapshot ?? {
      id: data.commandId,
      name: data.snapshotName ?? body.name ?? 'snapshot',
      description: body.description,
      status: data.status ?? 'PENDING',
      createdAt: new Date().toISOString(),
    };
  }

  // --- Usage (GET /usage) ---

  async getUsage(opts?: { since?: string; until?: string }): Promise<UsageSummary> {
    const params = new URLSearchParams();
    if (opts?.since) params.set('since', opts.since);
    if (opts?.until) params.set('until', opts.until);
    const qs = params.toString();
    return this.request('GET', `/usage${qs ? `?${qs}` : ''}`);
  }

  // --- Generic Cloud & Resource Manager v1 transport ---

  async callV1<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<T> {
    return this.request<T>(method, path, body, headers);
  }

  async putRawV1<T = unknown>(
    path: string,
    rawBody: string,
    contentType = 'text/plain; charset=utf-8',
  ): Promise<T> {
    const spec = buildRequest(this.baseUrl, 'PUT', path);
    const res = await fetch(spec.url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': contentType,
        'User-Agent': USER_AGENT,
      },
      body: rawBody,
      signal: AbortSignal.timeout(75_000),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new ApiError(res.status, text || res.statusText, undefined, res.headers.get('retry-after'));
    }
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  }

  // --- Global Update Orchestration & Auto-Update Policies (/updates) ---

  async listUpdates(): Promise<unknown> {
    return this.request('GET', '/updates');
  }

  async getUpdatePolicy(): Promise<unknown> {
    return this.request('GET', '/updates?section=policy');
  }

  async setUpdatePolicy(input: {
    platformAutoUpdate?: boolean;
    appProductAutoUpdate?: boolean;
    autoRollbackOnFailure?: boolean;
    notifyOnNewReleases?: boolean;
    maintenanceWindowUtc?: string | null;
    resourceOverrides?: Record<string, boolean>;
  }): Promise<unknown> {
    return this.request('POST', '/updates', { action: 'update-policy', ...input });
  }

  async applyUpdate(input: {
    targetId: string;
    targetDomain?: string;
    releaseId?: string;
  }): Promise<unknown> {
    return this.request('POST', '/updates', { action: 'apply-update', ...input });
  }

  async rollbackUpdate(jobId: string, reason?: string): Promise<unknown> {
    return this.request('POST', '/updates', { action: 'rollback', jobId, reason });
  }
}

/**
 * Construct a client from env + saved config, exiting with a helpful message
 * when no token is available. Used by every authenticated command.
 */
export function createClient(): SAUClient {
  const { token, baseUrl } = resolveCredentials();
  if (!token) {
    console.error('Error: no API token found.');
    console.error('Run "sau auth login" or set SAU_API_TOKEN (or SAU_API_KEY) in your environment.');
    console.error(`Create a token at ${baseUrl}/account/api-keys`);
    process.exit(1);
  }
  return new SAUClient(token, baseUrl);
}
