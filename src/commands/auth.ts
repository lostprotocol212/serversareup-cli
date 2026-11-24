import { Command } from 'commander';
import { SAUClient, ApiError } from '../client.js';
import {
  readConfig,
  writeConfig,
  clearConfig,
  resolveCredentials,
  configPath,
  DEFAULT_BASE_URL,
} from '../config.js';

export function registerAuthCommands(program: Command): void {
  const auth = program.command('auth').description('Authenticate the CLI with a personal access token');

  auth
    .command('login')
    .description('Save a personal access token (sau_...) for future commands')
    .option('--token <token>', 'Personal access token (sau_...)')
    .option('--base-url <url>', 'API base URL', DEFAULT_BASE_URL)
    .action(async (opts: { token?: string; baseUrl?: string }) => {
      const token = (opts.token ?? process.env.SAU_API_TOKEN)?.trim();
      if (!token) {
        console.error('Error: provide a token with --token <sau_...> or via SAU_API_TOKEN.');
        console.error('Create one at https://serversareup.com/account/api-keys');
        process.exit(1);
      }
      if (!token.startsWith('sau_')) {
        console.error('Error: tokens must start with "sau_". Double-check the value you pasted.');
        process.exit(1);
      }

      const baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');

      // Validate the token against the live API before persisting it.
      try {
        const client = new SAUClient(token, baseUrl);
        const account = await client.getAccount().catch((error: unknown) => {
          // AUTH-1003 is emitted only after token authentication. Saving a scoped
          // token must not require expanding its permissions to read account PII.
          if (error instanceof ApiError && error.status === 403 && error.code === 'AUTH-1003') return null;
          throw error;
        });
        writeConfig({ ...readConfig(), token, baseUrl });
        console.log(account ? `Logged in as ${account.email}.` : 'Authenticated scoped API token.');
        console.log(`Token saved to ${configPath()}`);
      } catch (err) {
        console.error(`Login failed: ${err instanceof Error ? err.message : String(err)}`);
        console.error('Check the token, API connection, and any required connection approval.');
        process.exit(1);
      }
    });

  auth
    .command('whoami')
    .description('Show the account the saved/active token belongs to')
    .action(async () => {
      const { token, baseUrl } = resolveCredentials();
      if (!token) {
        console.error('Not logged in. Run "sau auth login" or set SAU_API_TOKEN.');
        process.exit(1);
      }
      try {
        const account = await new SAUClient(token, baseUrl).getAccount();
        console.log(`${account.email} (${account.role})`);
        console.log(`Token scopes: ${account.token.scopes.join(', ') || 'none'}`);
      } catch (err) {
        console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
      }
    });

  auth
    .command('logout')
    .description('Remove the saved token')
    .action(() => {
      const removed = clearConfig();
      console.log(removed ? 'Logged out (saved token removed).' : 'No saved token to remove.');
    });
}
