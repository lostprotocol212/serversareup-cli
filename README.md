# @serversareup/cli (`v0.3.0`)

[![Servers Are Up Status](https://serversareup.com/api/badges/status)](https://serversareup.com/status)
[![Cloud VPS — US KVM Compute](https://serversareup.com/api/badges/cloud-vps)](https://serversareup.com/pricing)
[![MCP Ready — 129 Scoped Tools](https://serversareup.com/api/badges/mcp-ready)](https://serversareup.com/mcp)

Official terminal CLI (`sau` `v0.3.0`) for [Servers Are Up](https://serversareup.com) — wrapping the public **v1 REST API** across KVM servers, orders, snapshots, backups, **Global Update Orchestration & Rollback**, **SAU Resource Manager**, **Managed Cloud Storage Hosted via Microsoft Azure**, Multi-Model Cloud Databases, Key Vault, Cloud Identity, Cloud SIEM, and `112` Cloud & Managed SaaS services.

## Installation & Authentication

Requires **Node.js 20 or later**. Install from npm or directly from the verified Servers Are Up build:

```bash
npm install -g @serversareup/cli
# or direct verified tarball from Servers Are Up:
npm install -g https://serversareup.com/downloads/serversareup-cli.tgz

sau auth login --token sau_your_token
sau instances list -o table
```

Create a scoped Personal Access Token (`sau_...`) or Organization API key at [https://serversareup.com/account/api-keys](https://serversareup.com/account/api-keys). Contributors with repository access can also run `npm ci && npm run build` inside `packages/cli`.

## Global Formatting & Query Flags

Every command supports structured output formatting and JMESPath-style selector queries:

```bash
# Output formats: json (default) | jsonc | table | tsv | yaml | none
sau instances list -o table
sau group list -o yaml

# Filter output with --query <expr>
sau group list --query "resourceGroups[].name" -o tsv
sau saas catalog --category DATABASE --query "[].id" -o json

# Persist your preferred defaults locally or to remote Portal Settings
sau config set output table
sau config set group rg-prod-core --remote
sau config set aiWriteMode SAFE_MUTATIONS --remote
```

## Command Groups

### Compute, Orders, Backups & Snapshots

```bash
sau catalog
sau backups sources --json
sau backups quote <lineage-id> --product backup-standard --json
sau orders create --file order.json --idempotency-key my-purchase-20261112
sau orders get <order-id>
sau instances list -o table
sau instances get <instance-id>
sau instances power <instance-id> <start|stop|restart>
sau instances ssh <instance-id> --json
sau instances exec <instance-id> -- uname -a
sau instances operation <instance-id> <operation-id>
sau instances delete <instance-id>
sau snapshots list <instance-id>
sau ssh-keys list
sau billing usage
sau account
sau version

# Global Update Orchestration & Auto-Update Policies (/api/v1/updates)
sau updates list
sau updates policy --platform-auto on --app-auto off
sau updates apply <target-id>
sau updates rollback <job-id> --reason "Post-upgrade verification rollback"
```

### SAU Resource Manager (`cloud:read` / `cloud:write`)

```bash
sau config show --remote
sau group list -o table
sau group create rg-prod-core --location us-central-sau-1 --tags env=prod,team=platform
sau group export --format hcl --group rg-prod-core
sau tag list
sau lock list
sau lock create prod-delete-guard --level CanNotDelete --group rg-prod-core
sau role list
sau monitor activity-log --limit 25 -o table
sau quota list -o table
```

### Cloud Platform, Security, Identity, Data & Managed SaaS (`cloud:read` / `cloud:write`)

```bash
# Managed Cloud Storage Hosted via Microsoft Azure & Private OCI Registry
sau storage blobs-list -o table
sau storage plan-purchase BLOB_250GB
sau acr list

# Multi-Model Cloud Database (Document JSONB, Vector AI, Key-Value, Dedicated SQL)
sau cosmosdb list -o table
sau cosmosdb create app-rag-db --model VECTOR_AI

# Key Vault & KMS, Identity (OIDC/SCIM/ZTNA), Cloud SIEM & Security Posture
sau keyvault list --vault default-vault
sau keyvault secret-set db-url "postgres://..." --vault default-vault
sau entra show
sau sentinel show -o table
sau sentinel kql "SecurityEvent | where Severity == 'CRITICAL' | limit 25"
sau security posture

# Networking, Serverless, Messaging, Workflows, IoT, Governance & 112 SaaS Offerings
sau network checkpoints-list
sau functionapp list
sau appconfig list --store default-config --label production
sau servicebus send orders-queue '{"orderId":"ord_101"}'
sau workflows list
sau iot show
sau governance show
sau governance recovery-vaults
sau saas catalog -o table
sau saas subscriptions -o table
```

## Operational Safety & Ordering Contract

- **Orders & Legal Acceptance:** `order.json` contains one `item` (`productSlug`, `billingInterval`, `configuration`) plus the current `legalAcceptance` from `sau catalog`. Set `accepted: true` only with the account holder's authorization. Ordering requires `billing:write` and `instances:write`; polling requires `billing:read`. Reuse the same `--idempotency-key` on retries.
- **Game & Guest Operations:** Game command/file operations may return `pending: true` with `operationId`; poll with `sau instances operation <instance-id> <operation-id>` rather than resubmitting. Guest execution and optional `sau instances ssh --credentials` require `instances:exec` (audited).
- **Recycle Bin vs Permanent Cleanup:** `sau instances delete <id>` soft-deletes to the 30-day recycle bin. Adding `--permanent --idempotency-key <stable-key>` requests irreversible worker cleanup on a stopped instance; poll `sau instances get <id>` for completion.
- **Management Locks & AI Write Guardrails:** Cloud Platform mutations honor `CanNotDelete` / `ReadOnly` locks and your environment's `aiAgentWriteMode` (`READ_ONLY`, `SAFE_MUTATIONS`, `FULL_AUTONOMOUS`) configured on **Operations > Resource manager & settings**.

## Documentation & Links

- **CLI Documentation**: [https://serversareup.com/docs/cli](https://serversareup.com/docs/cli)
- **Public Guide Library**: [https://serversareup.com/docs/products/cli-install-and-first-commands](https://serversareup.com/docs/products/cli-install-and-first-commands)
- **REST API v1 & OpenAPI 3.1**: [https://serversareup.com/docs/api](https://serversareup.com/docs/api) (`https://serversareup.com/api/v1/openapi`)
- **Hosted MCP Server (`129` Tools)**: [https://serversareup.com/docs/mcp](https://serversareup.com/docs/mcp)
- **Managed Cloud Storage (Azure-Backed)**: [https://serversareup.com/cloud-storage](https://serversareup.com/cloud-storage)

## Environment Variables

| Variable | Description |
|----------|-------------|
| `SAU_API_TOKEN` | Personal or organization access token (`sau_...`) — skips `sau auth login` |
| `SAU_API_BASE` | API base URL (default `https://serversareup.com`) |
