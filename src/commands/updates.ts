/**
 * Update Orchestration & Auto-Update Policy commands for the `sau` CLI.
 *
 * Maps directly to `/api/v1/updates` (instances:read / instances:write).
 */

import type { Command } from 'commander';
import { createClient } from '../client.js';
import { readConfig } from '../config.js';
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

function parseOnOff(val: string, flag: string): boolean {
  const norm = val.trim().toLowerCase();
  if (norm === 'on' || norm === 'true' || norm === 'yes' || norm === '1') return true;
  if (norm === 'off' || norm === 'false' || norm === 'no' || norm === '0') return false;
  throw new Error(`Invalid value "${val}" for ${flag}: expected on|off or true|false.`);
}

export function registerUpdateCommands(program: Command): void {
  const updates = program
    .command('updates')
    .description('Inspect software/OS/product versions, manage auto-update policies, apply updates & roll back');

  updates
    .command('list')
    .description('List available updates, installed versions, release changelogs, and update jobs')
    .action(async function (this: Command) {
      const data = await createClient().listUpdates();
      emit(data, this);
    });

  updates
    .command('policy')
    .description('Get or update customer auto-update policy (platform ON by default, apps/products/services OFF by default)')
    .option('--platform-auto <on|off>', 'Auto-update core platform, Cloud SaaS, Cloud Storage, BYOC & BYOCloud connectors')
    .option('--app-auto <on|off>', 'Auto-update catalog apps, products, VMs & services')
    .option('--auto-rollback <on|off>', 'Automatically roll back failed or unhealthy updates')
    .option('--notify <on|off>', 'Send notifications when new product/service versions are published')
    .option('--window <utc>', 'Preferred UTC maintenance window (e.g. "02:00-04:00" or "any")')
    .action(async function (
      this: Command,
      opts: {
        platformAuto?: string;
        appAuto?: string;
        autoRollback?: string;
        notify?: string;
        window?: string;
      },
    ) {
      const client = createClient();
      const hasMutation =
        opts.platformAuto !== undefined ||
        opts.appAuto !== undefined ||
        opts.autoRollback !== undefined ||
        opts.notify !== undefined ||
        opts.window !== undefined;

      if (!hasMutation) {
        const res = await client.getUpdatePolicy();
        emit(res, this);
        return;
      }

      const patch: {
        platformAutoUpdate?: boolean;
        appProductAutoUpdate?: boolean;
        autoRollbackOnFailure?: boolean;
        notifyOnNewReleases?: boolean;
        maintenanceWindowUtc?: string | null;
      } = {};
      if (opts.platformAuto !== undefined) {
        patch.platformAutoUpdate = parseOnOff(opts.platformAuto, '--platform-auto');
      }
      if (opts.appAuto !== undefined) {
        patch.appProductAutoUpdate = parseOnOff(opts.appAuto, '--app-auto');
      }
      if (opts.autoRollback !== undefined) {
        patch.autoRollbackOnFailure = parseOnOff(opts.autoRollback, '--auto-rollback');
      }
      if (opts.notify !== undefined) {
        patch.notifyOnNewReleases = parseOnOff(opts.notify, '--notify');
      }
      if (opts.window !== undefined) {
        patch.maintenanceWindowUtc = opts.window.trim().toLowerCase() === 'any' ? null : opts.window.trim();
      }
      const updated = await client.setUpdatePolicy(patch);
      emit(updated, this);
    });

  updates
    .command('apply <targetId>')
    .description('Apply the latest verified update for a server, instant app, hybrid host, cloud connector, or service')
    .option('--domain <domain>', 'Target domain (INSTANCE_VM, INSTANT_APP, SERVER_APP, HYBRID_SERVER, HYBRID_APP, CLOUD_CONNECTION, CLOUD_SAAS, CLOUD_STORAGE)')
    .option('--release-id <releaseId>', 'Specific active ProductVersionRelease ID to apply')
    .action(async function (this: Command, targetId: string, opts: { domain?: string; releaseId?: string }) {
      const res = await createClient().applyUpdate({
        targetId,
        targetDomain: opts.domain,
        releaseId: opts.releaseId,
      });
      emit(res, this);
    });

  updates
    .command('rollback <jobId>')
    .description('Roll back and recover an update job using its pre-update checkpoint snapshot')
    .option('--reason <text>', 'Audit reason for rollback')
    .action(async function (this: Command, jobId: string, opts: { reason?: string }) {
      const res = await createClient().rollbackUpdate(jobId, opts.reason);
      emit(res, this);
    });
}
