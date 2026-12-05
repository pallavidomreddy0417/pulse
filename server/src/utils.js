import crypto from 'node:crypto';

export const uid = (prefix = 'id') => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;

export const nowIso = () => new Date().toISOString();

export function parseJson(value, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function toJson(value) {
  return JSON.stringify(value === undefined ? null : value);
}

export const boolInt = (value) => (value ? 1 : 0);

export function maskSecret(value) {
  const text = String(value ?? '');
  if (!text) return '';
  if (text.length <= 8) return '••••••••';
  return `${text.slice(0, 4)}••••${text.slice(-2)}`;
}

const SENSITIVE_KEYS = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api[-_]?key|access[-_]?token|refresh[-_]?token|client[-_]?secret|password|passwd|secret|token)$/i;

export function redactHeaders(headers) {
  if (!headers) return {};
  const entries = Array.isArray(headers)
    ? headers.map((h) => [h.key ?? h.name, h.value])
    : Object.entries(headers);
  const out = {};
  for (const [key, value] of entries) {
    if (!key) continue;
    out[key] = SENSITIVE_KEYS.test(String(key).trim()) ? maskSecret(value) : value;
  }
  return out;
}

export function redactValue(value, depth = 0) {
  if (depth > 8) return value;
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = SENSITIVE_KEYS.test(key) ? maskSecret(typeof inner === 'string' ? inner : JSON.stringify(inner)) : redactValue(inner, depth + 1);
    }
    return out;
  }
  return value;
}

export function redactBody(body) {
  if (body === null || body === undefined) return body;
  if (typeof body !== 'string') return redactValue(body);
  const trimmed = body.trim();
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return body;
  try {
    return JSON.stringify(redactValue(JSON.parse(trimmed)), null, 2);
  } catch {
    return body;
  }
}

export function truncate(text, max = 100_000) {
  const value = String(text ?? '');
  if (value.length <= max) return { text: value, truncated: false };
  return { text: `${value.slice(0, max)}\n… [truncated ${value.length - max} characters]`, truncated: true };
}

export class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

export function toInt(value, fallback = 0) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

export function requireString(value, name, { min = 1, max = 500 } = {}) {
  if (typeof value !== 'string' || value.trim().length < min) {
    throw new HttpError(400, `${name} is required`);
  }
  const trimmed = value.trim();
  if (trimmed.length > max) throw new HttpError(400, `${name} must be at most ${max} characters`);
  return trimmed;
}

export function optionalString(value, name, { max = 5000 } = {}) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new HttpError(400, `${name} must be a string`);
  if (value.length > max) throw new HttpError(400, `${name} must be at most ${max} characters`);
  return value;
}

export const DEFAULT_PROJECT_SETTINGS = {
  slaMs: 5000,
  autoNegative: true,
  negativeMissingField: true,
  negativeInvalidJson: true,
  negativeNoAuth: true,
  // A create/update that reports the resource already exists is an expected
  // positive outcome (the request is effectively idempotent), not a failure.
  duplicateAsPass: true,
};

export function projectSettings(project) {
  return { ...DEFAULT_PROJECT_SETTINGS, ...(parseJson(project?.settings, {}) || {}) };
}

export function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}
