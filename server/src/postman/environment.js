/**
 * Postman environment / globals export parser.
 *
 * Postman exports look like:
 *   {
 *     "id": "…",
 *     "name": "Staging",
 *     "values": [
 *       { "key": "baseUrl", "value": "https://staging.example.com", "type": "default", "enabled": true },
 *       { "key": "token", "value": "…", "type": "secret", "enabled": false }
 *     ],
 *     "_postman_variable_scope": "environment"
 *   }
 *
 * The portal stores environments as a flat key/value list, so this module
 * normalizes exports into that shape while preserving enabled/secret flags.
 */

const MAX_VALUES = 500;
const MAX_NAME_LENGTH = 120;

function stringifyValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function normalizeName(value, fallback) {
  const name = String(value ?? '').trim();
  return (name || fallback).slice(0, MAX_NAME_LENGTH);
}

export function isPostmanEnvironment(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const scope = String(input._postman_variable_scope || input.scope || '').toLowerCase();
  if (scope === 'environment' || scope === 'globals') return true;
  return Array.isArray(input.values);
}

export function parsePostmanEnvironment(input, { fallbackName = 'Imported environment' } = {}) {
  let raw = input;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch (error) {
      throw new Error(`Environment is not valid JSON: ${error.message}`);
    }
  }

  // Some tools wrap the export as { "environment": { … } }.
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && !Array.isArray(raw.values) && raw.environment && typeof raw.environment === 'object') {
    raw = raw.environment;
  }

  let values;
  let name;
  let scope;

  if (Array.isArray(raw)) {
    values = raw;
    name = normalizeName(fallbackName, 'Imported environment');
    scope = 'environment';
  } else if (raw && typeof raw === 'object') {
    values = raw.values;
    name = normalizeName(raw.name, fallbackName);
    scope = String(raw._postman_variable_scope || raw.scope || 'environment').toLowerCase();
  } else {
    throw new Error('This does not look like a Postman environment export');
  }

  if (!Array.isArray(values)) {
    throw new Error('Environment export is missing the "values" array');
  }

  const normalized = [];
  const indexByKey = new Map();
  let skipped = 0;

  for (const entry of values.slice(0, MAX_VALUES)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      skipped += 1;
      continue;
    }
    const key = String(entry.key ?? '').trim();
    if (!key) {
      skipped += 1;
      continue;
    }
    const item = {
      key: key.slice(0, 200),
      value: stringifyValue(entry.value).slice(0, 20000),
      secret: entry.type === 'secret' || entry.secret === true,
      enabled: entry.enabled !== false && entry.disabled !== true,
    };
    // Postman resolves duplicate keys last-wins; mirror that while keeping order.
    if (indexByKey.has(item.key)) {
      normalized[indexByKey.get(item.key)] = item;
    } else {
      indexByKey.set(item.key, normalized.length);
      normalized.push(item);
    }
  }

  const enabled = normalized.filter((entry) => entry.enabled).length;
  return {
    name,
    scope: scope === 'globals' ? 'globals' : 'environment',
    values: normalized,
    stats: {
      total: normalized.length,
      enabled,
      disabled: normalized.length - enabled,
      skipped,
    },
  };
}
