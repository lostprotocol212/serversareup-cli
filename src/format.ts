/**
 * Output formatting utilities for the CLI
 */

export function shouldUseColor(opts?: { noColor?: boolean; env?: NodeJS.ProcessEnv; isTTY?: boolean }): boolean {
  if (opts?.noColor) return false;
  const env = opts?.env ?? process.env;
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '') return false;
  if (env.FORCE_COLOR !== undefined && env.FORCE_COLOR !== '0' && env.FORCE_COLOR !== '') return true;
  return opts?.isTTY ?? Boolean(process.stdout.isTTY);
}

export function formatJson(data: unknown): string {
  return JSON.stringify(data, null, 2);
}

export function formatTable(rows: object[], columns: string[]): void {
  if (rows.length === 0) return;

  // Calculate column widths
  const widths: Record<string, number> = {};
  for (const col of columns) {
    widths[col] = col.length;
    for (const row of rows) {
      const val = String((row as Record<string, unknown>)[col] ?? '');
      if (val.length > widths[col]) {
        widths[col] = val.length;
      }
    }
  }

  // Header
  const header = columns.map(col => col.toUpperCase().padEnd(widths[col])).join('  ');
  console.log(header);
  console.log(columns.map(col => '─'.repeat(widths[col])).join('  '));

  // Rows
  for (const row of rows) {
    const line = columns.map(col => String((row as Record<string, unknown>)[col] ?? '').padEnd(widths[col])).join('  ');
    console.log(line);
  }
}

/**
 * Evaluate a lightweight Azure CLI (`--query`) JMESPath-like selector:
 * supports dot paths (`portalSettings.defaultLocation`), array index (`items[0].name`),
 * and array projection (`resourceGroups[].name` or `[].id`).
 */
export function applyQuerySelector(data: unknown, expr?: string): unknown {
  const trimmed = expr?.trim();
  if (!trimmed) return data;

  const evalTokens = (current: unknown, tokens: string[]): unknown => {
    if (tokens.length === 0 || current === null || current === undefined) return current;
    const [head, ...rest] = tokens;

    if (head === '[]') {
      if (!Array.isArray(current)) return [];
      return rest.length === 0 ? current : current.map((item) => evalTokens(item, rest));
    }

    const projMatch = /^([^[\]]+)\[\]$/.exec(head);
    if (projMatch) {
      const prop = (current as Record<string, unknown>)[projMatch[1]];
      if (!Array.isArray(prop)) return [];
      return rest.length === 0 ? prop : prop.map((item) => evalTokens(item, rest));
    }

    const idxMatch = /^([^[\]]*)\[(\d+)\]$/.exec(head);
    if (idxMatch) {
      const propName = idxMatch[1];
      const idx = Number(idxMatch[2]);
      const base = propName ? (current as Record<string, unknown>)[propName] : current;
      if (!Array.isArray(base)) return undefined;
      return evalTokens(base[idx], rest);
    }

    if (Array.isArray(current)) {
      return current.map((item) => evalTokens(item, tokens));
    }

    if (typeof current === 'object') {
      return evalTokens((current as Record<string, unknown>)[head], rest);
    }
    return undefined;
  };

  const normalized = trimmed.replace(/^\[\]\./, '[].');
  const tokens = normalized === '[]' ? ['[]'] : normalized.split('.').filter(Boolean);
  return evalTokens(data, tokens);
}

export function formatSimpleYaml(value: unknown, indent = 0): string {
  const pad = '  '.repeat(indent);
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'string') {
    if (value === '' || /[:#\n\r\t"']/.test(value)) return JSON.stringify(value);
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return value
      .map((item) => {
        if (item && typeof item === 'object') {
          const nested = formatSimpleYaml(item, indent + 1);
          const lines = nested.split('\n');
          return `${pad}- ${lines[0].trimStart()}${lines.length > 1 ? '\n' + lines.slice(1).join('\n') : ''}`;
        }
        return `${pad}- ${formatSimpleYaml(item, indent + 1)}`;
      })
      .join('\n');
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return '{}';
    return entries
      .map(([k, v]) => {
        if (v && typeof v === 'object') {
          const isEmptyArr = Array.isArray(v) && v.length === 0;
          const isEmptyObj = !Array.isArray(v) && Object.keys(v as object).length === 0;
          if (isEmptyArr) return `${pad}${k}: []`;
          if (isEmptyObj) return `${pad}${k}: {}`;
          return `${pad}${k}:\n${formatSimpleYaml(v, indent + 1)}`;
        }
        return `${pad}${k}: ${formatSimpleYaml(v, indent + 1)}`;
      })
      .join('\n');
  }
  return String(value);
}

function extractTabularRows(data: unknown): Record<string, unknown>[] | null {
  if (Array.isArray(data)) {
    if (data.length === 0) return [];
    if (data.every((r) => r && typeof r === 'object' && !Array.isArray(r))) {
      return data as Record<string, unknown>[];
    }
    return data.map((v, i) => ({ index: i, value: v }));
  }
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    const arrayKeys = Object.keys(obj).filter((k) => Array.isArray(obj[k]));
    if (arrayKeys.length === 1) {
      return extractTabularRows(obj[arrayKeys[0]]);
    }
    return [obj];
  }
  return null;
}

export function printFormattedOutput(
  raw: unknown,
  opts?: { output?: string; query?: string; columns?: string[]; jsonFlag?: boolean },
): void {
  const projected = applyQuerySelector(raw, opts?.query);
  const mode = (opts?.jsonFlag ? 'json' : opts?.output || 'json').toLowerCase();

  if (mode === 'none') return;

  if (mode === 'yaml') {
    console.log(formatSimpleYaml(projected));
    return;
  }

  if (mode === 'tsv') {
    const rows = extractTabularRows(projected);
    if (!rows || rows.length === 0) return;
    const cols = opts?.columns?.length
      ? opts.columns
      : Object.keys(rows[0]).filter((k) => {
          const v = rows[0][k];
          return v === null || v === undefined || typeof v !== 'object';
        });
    for (const row of rows) {
      console.log(cols.map((c) => String(row[c] ?? '')).join('\t'));
    }
    return;
  }

  if (mode === 'table') {
    const rows = extractTabularRows(projected);
    if (!rows) {
      console.log(String(projected ?? ''));
      return;
    }
    if (rows.length === 0) {
      console.log('(empty)');
      return;
    }
    const cols = opts?.columns?.length
      ? opts.columns
      : Object.keys(rows[0])
          .filter((k) => {
            const v = rows[0][k];
            return v === null || v === undefined || typeof v !== 'object';
          })
          .slice(0, 7);
    if (cols.length === 0) {
      console.log(formatJson(projected));
      return;
    }
    formatTable(rows, cols);
    return;
  }

  // json / jsonc default
  console.log(formatJson(projected));
}
