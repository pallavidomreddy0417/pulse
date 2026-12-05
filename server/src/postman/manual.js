/**
 * Normalizes manually entered endpoints into the same internal request shape
 * used by the Postman parser, so both entry points share generation/execution.
 */
import { analyzeRequest } from './parser.js';
import { HttpError, requireString } from '../utils.js';

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'TRACE']);
const AUTH_TYPES = new Set(['none', 'bearer', 'basic', 'apikey']);

function asString(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function normalizeHeaders(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value
      .filter((entry) => entry && String(entry.key || entry.name || '').trim())
      .map((entry) => ({
        key: String(entry.key ?? entry.name).trim(),
        value: asString(entry.value),
        disabled: Boolean(entry.disabled),
      }));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value)
      .filter(([key]) => key.trim())
      .map(([key, entry]) => ({
        key: key.trim(),
        value: asString(typeof entry === 'object' ? entry?.value : entry),
        disabled: Boolean(entry?.disabled),
      }));
  }

  const text = String(value).trim();
  if (!text) return [];
  if (text.startsWith('{') || text.startsWith('[')) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new HttpError(400, `Headers JSON is invalid: ${error.message}`);
    }
    return normalizeHeaders(parsed);
  }

  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const split = line.match(/^([^:=]+?)\s*[:=]\s*(.*)$/);
      if (!split) throw new HttpError(400, `Invalid header line "${line}". Use "Name: value".`);
      const key = split[1].trim();
      if (!key) throw new HttpError(400, 'A header name is required');
      return { key, value: split[2].trim(), disabled: false };
    });
}

function normalizeBody(value) {
  if (!value) return null;
  if (typeof value === 'object' && value.mode) {
    return value;
  }
  const raw = typeof value === 'string' ? value : asString(value.raw ?? value.body ?? value);
  if (!raw.trim()) return null;
  let language = asString(value?.language || value?.bodyType).toLowerCase();
  if (!language) language = /^\s*[[{]/.test(raw) ? 'json' : 'text';
  return { mode: 'raw', raw, language };
}

function normalizeAuth(value) {
  if (!value) return null;
  const type = asString(typeof value === 'string' ? value : value.type).toLowerCase();
  if (!type || type === 'none' || type === 'noauth') return null;
  if (!AUTH_TYPES.has(type)) throw new HttpError(400, `Unsupported auth type "${type}"`);
  if (type === 'bearer') return { type, token: asString(value.token) };
  if (type === 'basic') {
    return { type, username: asString(value.username), password: asString(value.password) };
  }
  return {
    type: 'apikey',
    key: asString(value.key) || 'X-Api-Key',
    value: asString(value.value),
    in: asString(value.in).toLowerCase() === 'query' ? 'query' : 'header',
  };
}

export function normalizeManualCollection(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, 'Manual endpoint payload must be an object');
  }
  if (!Array.isArray(input.requests) || !input.requests.length) {
    throw new HttpError(400, 'Add at least one endpoint');
  }
  if (input.requests.length > 50) throw new HttpError(400, 'A manual collection can contain at most 50 endpoints');

  const name = asString(input.name).trim().slice(0, 200) || 'Manual endpoints';
  const description = asString(input.description).slice(0, 2000);
  const requests = input.requests.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new HttpError(400, `Request ${index + 1} is invalid`);
    }
    const url = requireString(item.url, `Request ${index + 1} URL`, { max: 10000 });
    const methodRaw = asString(item.method).toUpperCase() || 'GET';
    if (!METHODS.has(methodRaw)) throw new HttpError(400, `Unsupported method "${methodRaw}"`);
    const headers = normalizeHeaders(item.headers);
    const body = normalizeBody(item.body);
    const auth = normalizeAuth(item.auth);
    const requestName = asString(item.name).trim().slice(0, 200) || `${methodRaw} ${url}`;
    const folder = asString(item.folder).trim().slice(0, 200);
    const scripts = { test: asString(item.testScript), prerequest: asString(item.preRequestScript) };
    const meta = analyzeRequest({ name: requestName, method: methodRaw, url: { raw: url }, headers, body, auth, scripts });

    return {
      key: `r${index + 1}`,
      name: requestName,
      folder,
      method: methodRaw,
      url,
      urlJson: { raw: url, query: [], variable: [] },
      headers,
      body,
      auth,
      scripts,
      meta,
      order: index,
    };
  });

  return {
    name,
    description,
    variables: {},
    auth: null,
    folders: [],
    requests,
    raw: { source: 'manual', name, requests: input.requests },
  };
}
