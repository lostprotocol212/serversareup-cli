import { Command } from 'commander';
import { SAUClient } from '../client.js';
import { resolveCredentials } from '../config.js';

/**
 * `sau version` — prints the CLI version and queries the live API's version
 * endpoint (GET /api/v1/version, unauthenticated) as a quick connectivity check.
 */
export function registerVersionCommand(program: Command, cliVersion: string): void {
  program
    .command('version')
    .description('Show CLI version and the connected API version')
    .action(async () => {
      console.log(`sau CLI ${cliVersion}`);
      const { baseUrl, token } = resolveCredentials();
      try {
        // getVersion needs no auth; pass whatever token we have (may be empty).
        const info = await new SAUClient(token ?? '', baseUrl).getVersion();
        console.log(`API:     ${baseUrl} (v${info.currentVersion}, latest v${info.latestVersion})`);
      } catch (err) {
        console.log(`API:     ${baseUrl} (unreachable: ${err instanceof Error ? err.message : String(err)})`);
      }
    });
}
