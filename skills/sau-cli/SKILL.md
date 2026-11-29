---
name: sau-cli
description: Operate Servers Are Up KVM instances, SSH keys, ephemeral leases, backups, Resource Manager & SaaS planes using the `sau` CLI.
---

# @serversareup/cli (`sau`) Agent Skill

1. Set `SAU_API_TOKEN` or run `sau auth login --token sau_...` (stored `0600`).
2. Inspect compute with structured selectors: `sau instances list -o table` or `sau group list --query "resourceGroups[].name" -o tsv`.
3. Prefer short-lived SSH leases or `sau instances ssh <id>` rather than distributing static root keys.
4. Enable tab completions with `sau completion bash|zsh|fish|pwsh`.
