/**
 * Request preparation (variables, auth, headers, bodies) and HTTP execution.
 */
import crypto from 'node:crypto';
import { config } from '../config.js';

const DYNAMIC_VARIABLES = {
  $guid: () => crypto.randomUUID(),
  $randomUUID: () => crypto.randomUUID(),
  $timestamp: () => String(Math.floor(Date.now() / 1000)),
  $isoTimestamp: () => new Date().toISOString(),
  $randomInt: () => String(Math.floor(Math.random() * 1000)),
};

export function interpolate(text, vars, { collect } = {}) {
  if (text === null || text === undefined) return '';
  return String(text).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (match, rawKey) => {
    const key = rawKey.trim();
    if (key.startsWith('$')) {
      const dynamic = DYNAMIC_VARIABLES[key];
      return dynamic ? dynamic() : match;
    }
    if (vars && Object.prototype.hasOwnProperty.call(vars, key) && vars[key] !== undefined && vars[key] !== null) {
      return String(vars[key]);
    }
    if (collect) collect.add(key);
    return match;
  });
}

function unresolvedIn(text) {
  const found = new Set();
  for (const match of String(text || '').matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) {
    const key = match[1].trim();
    if (!key.startsWith('$')) found.add(key);
  }
  return [...found];
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasHeader(headers, name) {
  return headers.some((header) => String(header.key).toLowerCase() === name.toLowerCase());
}

function setHeaderIfMissing(headers, key, value) {
  if (!hasHeader(headers, key)) headers.push({ key, value });
}

export function normalizeHeaderList(headers) {
  if (!headers) return [];
  if (Array.isArray(headers)) {
    return headers
      .filter((header) => header && header.key && !header.disabled)
      .map((header) => ({ key: String(header.key), value: header.value === undefined ? '' : String(header.value) }));
  }
  return Object.entries(headers)
    .filter(([key]) => key)
    .map(([key, value]) => ({ key, value: value === undefined ? '' : String(value) }));
}

function buildUrl(urlJson, urlFallback, vars, unresolved) {
  let raw = urlJson?.raw || urlFallback || '';
  for (const variable of urlJson?.variable || []) {
    if (!variable?.key) continue;
    const value = interpolate(variable.value ?? '', vars, { collect: unresolved });
    raw = raw.replace(new RegExp(`:${escapeRegExp(variable.key)}(?=[/?#]|$)`, 'g'), encodeURIComponent(value));
  }
  let text = interpolate(raw, vars, { collect: unresolved });
  if (text && !/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `http://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    const missing = unresolvedIn(text);
    throw new Error(
      `Invalid request URL "${text}"${missing.length ? ` (unresolved variables: ${missing.join(', ')})` : ''}`
    );
  }
  const missing = unresolved;
  for (const entry of urlJson?.query || []) {
    if (!entry?.key || entry.disabled) continue;
    const key = interpolate(entry.key, vars);
    if (url.searchParams.has(key)) continue;
    url.searchParams.append(key, interpolate(entry.value ?? '', vars, { collect: missing }));
  }
  url.hash = '';
  return { url, unresolved: [...unresolved] };
}

function buildBody(body, headers, vars, unresolved, overrideBody) {
  if (overrideBody !== undefined && overrideBody !== null) {
    if (!hasHeader(headers, 'content-type') && /^\s*[[{]/.test(String(overrideBody))) {
      setHeaderIfMissing(headers, 'content-type', 'application/json');
    }
    return String(overrideBody);
  }
  if (!body || !body.mode || body.mode === 'none') return undefined;

  if (body.mode === 'raw') {
    const text = interpolate(body.raw ?? '', vars, { collect: unresolved });
    if (!hasHeader(headers, 'content-type')) {
      const language = String(body.language || '').toLowerCase();
      if (language === 'json' || /^\s*[[{]/.test(text)) setHeaderIfMissing(headers, 'content-type', 'application/json');
      else if (language === 'xml') setHeaderIfMissing(headers, 'content-type', 'application/xml');
      else if (language === 'html') setHeaderIfMissing(headers, 'content-type', 'text/html');
      else if (language === 'javascript') setHeaderIfMissing(headers, 'content-type', 'application/javascript');
      else if (language === 'text') setHeaderIfMissing(headers, 'content-type', 'text/plain');
    }
    return text;
  }

  if (body.mode === 'urlencoded') {
    const params = new URLSearchParams();
    for (const entry of body.urlencoded || []) {
      if (!entry || entry.disabled || !entry.key) continue;
      params.append(interpolate(entry.key, vars), interpolate(entry.value ?? '', vars, { collect: unresolved }));
    }
    setHeaderIfMissing(headers, 'content-type', 'application/x-www-form-urlencoded');
    return params.toString();
  }

  if (body.mode === 'formdata') {
    const form = new FormData();
    for (const entry of body.formdata || []) {
      if (!entry || entry.disabled || !entry.key) continue;
      if (entry.type === 'file') continue;
      form.append(interpolate(entry.key, vars), interpolate(entry.value ?? '', vars, { collect: unresolved }));
    }
    // Let fetch generate the multipart boundary.
    const index = headers.findIndex((header) => String(header.key).toLowerCase() === 'content-type');
    if (index >= 0 && /multipart\/form-data/i.test(headers[index].value)) headers.splice(index, 1);
    return form;
  }

  if (body.mode === 'graphql') {
    let variables = {};
    if (body.variables) {
      try {
        variables = JSON.parse(interpolate(body.variables, vars, { collect: unresolved }));
      } catch {
        variables = {};
      }
    }
    setHeaderIfMissing(headers, 'content-type', 'application/json');
    return JSON.stringify({ query: interpolate(body.query ?? '', vars, { collect: unresolved }), variables });
  }

  return undefined;
}

function applyAuth(auth, headers, url, vars, unresolved) {
  if (!auth || auth.unsupported) return;
  if (auth.type === 'bearer') {
    const token = interpolate(auth.token ?? '', vars, { collect: unresolved });
    if (token) setHeaderIfMissing(headers, 'authorization', `Bearer ${token}`);
    return;
  }
  if (auth.type === 'basic') {
    const username = interpolate(auth.username ?? '', vars, { collect: unresolved });
    const password = interpolate(auth.password ?? '', vars, { collect: unresolved });
    const encoded = Buffer.from(`${username}:${password}`).toString('base64');
    setHeaderIfMissing(headers, 'authorization', `Basic ${encoded}`);
    return;
  }
  if (auth.type === 'apikey') {
    const key = interpolate(auth.key ?? 'X-Api-Key', vars);
    const value = interpolate(auth.value ?? '', vars, { collect: unresolved });
    if (auth.in === 'query') url.searchParams.set(key, value);
    else setHeaderIfMissing(headers, key, value);
  }
}

/**
 * @param {object} request Internal request (url_json, headers, body, auth).
 * @param {object} vars Variables available to the request.
 * @param {object} override Test overrides ({ body, auth: 'none', stripAuthHeaders }).
 */
export function prepareRequest(request, vars = {}, override = {}) {
  const urlJson = request.urlJson || request.url_json || {};
  const headers = normalizeHeaderList(request.headers || request.headers_json);
  const unresolved = new Set();

  if (override.stripAuthHeaders) {
    for (let i = headers.length - 1; i >= 0; i -= 1) {
      if (/^(authorization|x-api-key|api-key)$/i.test(headers[i].key)) headers.splice(i, 1);
    }
  }

  for (const header of headers) {
    header.value = interpolate(header.value, vars, { collect: unresolved });
  }

  const { url } = buildUrl(urlJson, request.url, vars, unresolved);
  if (override.auth !== 'none') applyAuth(request.auth, headers, url, vars, unresolved);

  const body = buildBody(request.body, headers, vars, unresolved, override.body);

  const filtered = headers.filter(
    (header) => header.key && !/^(content-length|host|connection)$/i.test(header.key)
  );

  return {
    method: String(request.method || 'GET').toUpperCase(),
    url: url.toString(),
    headers: filtered,
    body,
    unresolved: [...unresolved].filter((key) => !key.startsWith('$')),
  };
}

export async function sendRequest(spec, { timeoutMs = config.requestTimeoutMs } = {}) {
  const started = performance.now();
  const init = {
    method: spec.method,
    headers: spec.headers.map((header) => [header.key, header.value]),
    redirect: 'follow',
    signal: AbortSignal.timeout(Math.max(1000, timeoutMs)),
  };
  if (!['GET', 'HEAD'].includes(spec.method) && spec.body !== undefined) init.body = spec.body;

  let response;
  try {
    response = await fetch(spec.url, init);
  } catch (error) {
    const durationMs = Math.round(performance.now() - started);
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      const timeoutError = new Error(`Request timed out after ${timeoutMs} ms`);
      timeoutError.durationMs = durationMs;
      throw timeoutError;
    }
    const cause = error?.cause?.message || error?.cause?.code || error?.message || String(error);
    const networkError = new Error(`Request failed: ${cause}`);
    networkError.durationMs = durationMs;
    throw networkError;
  }

  let text = '';
  let size = 0;
  try {
    text = await response.text();
    size = Buffer.byteLength(text, 'utf8');
  } catch {
    text = '';
  }

  const headers = {};
  response.headers.forEach((value, key) => {
    headers[key] = headers[key] ? `${headers[key]}, ${value}` : value;
  });

  return {
    status: response.status,
    statusText: response.statusText,
    headers,
    body: text,
    size,
    durationMs: Math.round(performance.now() - started),
    url: response.url || spec.url,
  };
}
