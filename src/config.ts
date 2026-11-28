/**
 * CLI configuration + credential storage.
 *
 * A personal access token (sau_...) is resolved in this order:
 *   1. SAU_API_TOKEN environment variable (highest priority; great for CI)
 *   2. The token saved by `sau auth login` at ~/.config/sau/config.json
 *
 * The base URL is resolved from SAU_API_BASE, then the saved config, then the
 * public default. We deliberately keep this tiny and dependency-free.
 */

import { chmodSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';

export const DEFAULT_BASE_URL = 'https://serversareup.com';

export type CliOutputFormat = 'json' | 'jsonc' | 'table' | 'tsv' | 'yaml' | 'none';

export interface StoredConfig {
  token?: string;
  baseUrl?: string;
  defaultResourceGroup?: string;
  defaultLocation?: string;
  output?: CliOutputFormat;
}

/** Absolute path to the CLI config file (honours XDG_CONFIG_HOME when set). */
export function configPath(): string {
  const base = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), '.config');
  return join(base, 'sau', 'config.json');
}

/** Read the saved config, or an empty object if none/unreadable. */
export function readConfig(): StoredConfig {
  try {
    const raw = readFileSync(configPath(), 'utf-8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as StoredConfig) : {};
  } catch {
    return {};
  }
}

/** Persist config to disk with owner-only permissions (0600). */
export function writeConfig(config: StoredConfig): void {
  const path = configPath();
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
  if (process.platform !== 'win32') chmodSync(path, 0o600);
}

/** Remove the saved config file (used by `sau auth logout`). Idempotent. */
export function clearConfig(): boolean {
  const path = configPath();
  if (!existsSync(path)) return false;
  rmSync(path, { force: true });
  return true;
}

/**
 * Resolve the effective token + base URL from env and saved config.
 * Pure given its inputs — `env` is injectable so this is unit-testable.
 */
export function resolveCredentials(
  config: StoredConfig = readConfig(),
  env: NodeJS.ProcessEnv = process.env,
): { token?: string; baseUrl: string } {
  const token = env.SAU_API_TOKEN?.trim() || env.SAU_API_KEY?.trim() || config.token;
  const baseUrl = (env.SAU_API_BASE?.trim() || config.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  return { token, baseUrl };
}
