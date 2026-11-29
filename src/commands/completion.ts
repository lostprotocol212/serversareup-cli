/** Shell completion script generator for the `sau` CLI. */
import { Command } from 'commander';

export function generateCliCompletion(shell: string): string {
  const s = String(shell || '').trim().toLowerCase();
  const topCmds = 'auth instances ssh-keys console backups snapshots billing group tag lock role monitor quota network secrets cloud-db storage acr cloud-siem security identity saas account version completion';
  if (s === 'bash') {
    return `_sau_completions() {\n  local cur="\${COMP_WORDS[COMP_CWORD]}"\n  COMPREPLY=( \$(compgen -W "${topCmds} --output --query --json --help --version" -- "\$cur") )\n}\ncomplete -F _sau_completions sau\n`;
  }
  if (s === 'zsh') {
    return `#compdef sau\n_arguments '*:options:(${topCmds} --output --query --json --help --version)'\n`;
  }
  if (s === 'fish') {
    return topCmds.split(' ').map((c) => `complete -c sau -f -a "${c}"`).join('\n') + '\n';
  }
  if (s === 'pwsh' || s === 'powershell') {
    const items = topCmds.split(' ').map((c) => `'${c}'`).join(',');
    return `Register-ArgumentCompleter -Native -CommandName sau -ScriptBlock {\n  param(\$wordToComplete)\n  @(${items}) | Where-Object { \$_ -like "\$wordToComplete*" } | ForEach-Object { [System.Management.Automation.CompletionResult]::new(\$_, \$_, 'ParameterValue', \$_) }\n}\n`;
  }
  throw new Error(`Unsupported shell "${shell}". Expected bash, zsh, fish, or pwsh.`);
}

export function registerCompletionCommand(program: Command): void {
  program
    .command('completion <shell>')
    .description('Generate shell completion script (bash | zsh | fish | pwsh)')
    .action((shell: string) => {
      process.stdout.write(generateCliCompletion(shell));
    });
}
