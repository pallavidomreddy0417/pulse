/**
 * Postman Collection v2.x parser.
 *
 * Converts a Postman collection into the portal's internal request shape and
 * derives static analysis (consumed/produced variables, expected status,
 * asserted fields, risk flags) used later by the test/scenario generator.
 */

const VARIABLE_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'TRACE']);

function asString(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function joinScript(exec) {
  if (!exec) return '';
  if (Array.isArray(exec)) return exec.map((line) => asString(line)).join('\n');
  return asString(exec);
}

export function extractScripts(events) {
  const scripts = { test: '', prerequest: '' };
  for (const event of events || []) {
    const listen = asString(event?.listen).toLowerCase();
    const code = joinScript(event?.script?.exec);
    if (!code) continue;
    if (listen === 'test') scripts.test = scripts.test ? `${scripts.test}\n${code}` : code;
    if (listen === 'prerequest' || listen === 'pre-request') {
      scripts.prerequest = scripts.prerequest ? `${scripts.prerequest}\n${code}` : code;
    }
  }
  return scripts;
}

export function normalizeAuth(auth) {
  if (!auth || typeof auth !== 'object') return null;
  const type = asString(auth.type).toLowerCase();
  if (!type || type === 'noauth' || type === 'inherit') return null;
  const list = Array.isArray(auth[type]) ? auth[type] : [];
  const val = (key) => {
    const found = list.find((entry) => String(entry?.key).toLowerCase() === key);
    return found ? asString(found.value) : '';
  };
  if (type === 'bearer') {
    return { type: 'bearer', token: val('token') || asString(auth.token) };
  }
  if (type === 'basic') {
    return { type: 'basic', username: val('username'), password: val('password') };
  }
  if (type === 'apikey') {
    return {
      type: 'apikey',
      key: val('key') || 'X-Api-Key',
      value: val('value'),
      in: val('in') === 'query' ? 'query' : 'header',
    };
  }
  if (type === 'oauth2') {
    const token = auth.oauth2?.find?.((entry) => entry?.key === 'accessToken')?.value;
    return token ? { type: 'bearer', token: asString(token) } : null;
  }
  // digest / aws / hawk / ntlm are not executed natively; keep the declaration
  // so the UI can communicate the limitation.
  return { type, unsupported: true };
}

function normalizeHeaders(header) {
  if (!header) return [];
  if (Array.isArray(header)) {
    return header
      .filter((entry) => entry && (entry.key || entry.name))
      .map((entry) => ({
        key: asString(entry.key ?? entry.name),
        value: asString(entry.value),
        disabled: Boolean(entry.disabled),
        description: asString(entry.description),
      }));
  }
  if (typeof header === 'object') {
    return Object.entries(header).map(([key, value]) => ({ key, value: asString(value), disabled: false }));
  }
  return [];
}

function normalizeBody(body) {
  if (!body || typeof body !== 'object' || !body.mode || body.mode === 'none') return null;
  const mode = body.mode;
  if (mode === 'raw') {
    return {
      mode,
      raw: asString(body.raw),
      language: asString(body.options?.raw?.language) || 'text',
    };
  }
  if (mode === 'urlencoded' || mode === 'formdata') {
    const list = (body[mode] || []).map((entry) => ({
      key: asString(entry?.key),
      value: asString(entry?.value),
      type: asString(entry?.type) || 'text',
      src: asString(entry?.src),
      disabled: Boolean(entry?.disabled),
    }));
    return { mode, [mode]: list };
  }
  if (mode === 'graphql') {
    return {
      mode,
      query: asString(body.graphql?.query),
      variables: asString(body.graphql?.variables),
    };
  }
  if (mode === 'file') {
    return { mode, file: body.file };
  }
  return { mode };
}

function normalizeUrl(url) {
  if (!url) return { raw: '', query: [], variable: [] };
  if (typeof url === 'string') return { raw: url, query: [], variable: [] };
  if (typeof url !== 'object') return { raw: asString(url), query: [], variable: [] };

  const query = (url.query || []).map((entry) => ({
    key: asString(entry?.key),
    value: asString(entry?.value),
    disabled: Boolean(entry?.disabled),
    description: asString(entry?.description),
  }));
  const variable = (url.variable || []).map((entry) => ({
    key: asString(entry?.key),
    value: asString(entry?.value),
  }));

  let raw = asString(url.raw);
  if (!raw) {
    const protocol = asString(url.protocol) || 'http';
    const host = Array.isArray(url.host)
      ? url.host.map((part) => asString(part)).filter(Boolean).join('.')
      : asString(url.host);
    let path = Array.isArray(url.path)
      ? url.path.map((segment) => (typeof segment === 'string' ? segment : asString(segment?.value))).join('/')
      : asString(url.path);
    path = path.replace(/^\/+/, '');
    const port = asString(url.port);
    raw = `${protocol}://${host}${port ? `:${port}` : ''}${path ? `/${path}` : ''}`;
    for (const entry of query) {
      if (entry.disabled) continue;
      raw += `${raw.includes('?') ? '&' : '?'}${encodeURIComponent(entry.key)}=${encodeURIComponent(entry.value)}`;
    }
  }

  return {
    raw,
    query,
    variable,
    protocol: asString(url.protocol),
    host: Array.isArray(url.host) ? url.host.map((part) => asString(part)) : [],
    path: Array.isArray(url.path)
      ? url.path.map((segment) => (typeof segment === 'string' ? segment : asString(segment?.value)))
      : [],
    port: asString(url.port),
    hash: asString(url.hash),
  };
}

function splitTopLevel(input, separator = ',') {
  const parts = [];
  let depth = 0;
  let quote = null;
  let escaped = false;
  let current = '';
  for (const ch of input) {
    if (quote) {
      current += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      current += ch;
      continue;
    }
    if ('([{'.includes(ch)) depth += 1;
    if (')]}'.includes(ch)) depth -= 1;
    if (ch === separator && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current);
  return parts.map((part) => part.trim());
}

function parseLiteralString(text) {
  const match = /^(['"`])([\s\S]*)\1$/.exec(String(text).trim());
  if (!match) return null;
  return match[2]
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function extractSetterCalls(script) {
  const calls = [];
  let search = 0;
  while (search < script.length) {
    const setIdx = script.indexOf('.set(', search);
    if (setIdx === -1) break;
    const prefix = script.slice(Math.max(0, setIdx - 48), setIdx);
    const scopeMatch = /pm\.(environment|collectionVariables|variables|globals|iterationData)$/.test(prefix);
    if (!scopeMatch) {
      search = setIdx + 5;
      continue;
    }
    const open = setIdx + 4;
    let depth = 0;
    let quote = null;
    let escaped = false;
    let end = -1;
    for (let i = open; i < script.length; i += 1) {
      const ch = script[i];
      if (quote) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
        continue;
      }
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end === -1) break;
    const inner = script.slice(open + 1, end);
    const parts = splitTopLevel(inner);
    if (parts.length >= 2) {
      const key = parseLiteralString(parts[0]);
      if (key) calls.push({ key, expression: parts.slice(1).join(',').trim() });
    }
    search = end + 1;
  }
  return calls;
}

function jsonRootAssignments(script) {
  const names = new Map();
  const re = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(pm\.response\.json\(\)|JSON\.parse\(\s*pm\.response\.text\(\)\s*\))/g;
  let match;
  while ((match = re.exec(script))) names.set(match[1], 'json');
  return names;
}

function pathFromRest(rest) {
  const segments = [];
  const re = /\.([A-Za-z_$][\w$]*)|\[\s*(?:'([^']*)'|"([^"]*)"|(\d+))\s*\]/g;
  let match;
  let consumed = rest;
  while ((match = re.exec(rest))) {
    segments.push(match[1] ?? match[2] ?? match[3] ?? match[4]);
    consumed = rest.slice(0, re.lastIndex);
  }
  if (segments.length === 0) return null;
  if (!/^\s*(?:\.|\[)/.test(consumed)) return null;
  return segments.join('.');
}

function resolveExpression(expression, jsonVars) {
  const text = String(expression || '').trim().replace(/\s+/g, ' ');
  if (!text) return null;
  const literal = parseLiteralString(text);
  if (literal !== null) return { from: 'literal', value: literal };
  const headerMatch = text.match(/pm\.response\.headers\.get\(\s*['"]([^'"]+)['"]\s*\)/);
  if (headerMatch) return { from: 'header', header: headerMatch[1] };
  if (/^(String|Number|Boolean)\(\s*(pm\.response\.(?:text|code|status)\s*\(?\)?)\s*\)/.test(text)) {
    return { from: 'text', path: '' };
  }
  if (/pm\.response\.text\(\)/.test(text) && !/JSON\.parse/.test(text)) return { from: 'text', path: '' };
  const normalized = text.replace(/JSON\.parse\(\s*pm\.response\.text\(\)\s*\)/g, 'pm.response.json()');

  const directIdx = normalized.indexOf('pm.response.json()');
  if (directIdx !== -1) {
    const rest = normalized.slice(directIdx + 'pm.response.json()'.length);
    const path = pathFromRest(rest);
    return { from: 'json', path: path ?? '' };
  }

  const varMatch = normalized.match(/^([A-Za-z_$][\w$]*)([\s\S]*)$/);
  if (varMatch && jsonVars.has(varMatch[1])) {
    const path = pathFromRest(varMatch[2]);
    return { from: 'json', path: path ?? '' };
  }

  const codeMatch = normalized.match(/pm\.response\.(?:code|status)/);
  if (codeMatch) return { from: 'text', path: '__status__' };

  return null;
}

function uniqueVariables(text) {
  const found = new Set();
  if (!text) return [];
  let match;
  const re = new RegExp(VARIABLE_RE.source, 'g');
  while ((match = re.exec(text))) {
    const name = String(match[1]).trim();
    if (!name || name.startsWith('$')) continue; // Postman dynamic variables
    found.add(name);
  }
  return [...found];
}

export function inferExpectedStatus(script) {
  const statuses = new Set();
  if (!script) return [];
  let match;
  const patterns = [
    /\.to\.have\.status\(\s*(\d{3})\s*\)/g,
    /pm\.response\.code\s*\)?\s*\.to\.(?:eql|equal)\(\s*(\d{3})/g,
    /pm\.expect\(\s*pm\.response\.code\s*\)\s*\.to\.(?:eql|equal)\(\s*(\d{3})/g,
    /\.to\.have\.statusCode\(\s*(\d{3})\s*\)/g,
  ];
  for (const re of patterns) {
    while ((match = re.exec(script))) statuses.add(Number(match[1]));
  }
  const oneOf = script.match(/pm\.response\.code\s*\)?\.to\.be\.oneOf\(\s*\[([0-9,\s]+)\]/);
  if (oneOf) {
    for (const part of oneOf[1].split(',')) {
      const n = Number(part.trim());
      if (Number.isInteger(n)) statuses.add(n);
    }
  }
  return [...statuses].filter((n) => n >= 100 && n < 600);
}

export function inferRequiredFields(script) {
  if (!script) return [];
  const fields = new Set();
  const ignored = new Set([
    'length', 'toString', 'toFixed', 'forEach', 'map', 'filter', 'find', 'some', 'every', 'includes',
    'slice', 'split', 'replace', 'trim', 'sort', 'push', 'keys', 'values', 'entries', 'hasOwnProperty',
  ]);
  const jsonVars = new Set(jsonRootAssignments(script).keys());
  for (const name of jsonVars) {
    const re = new RegExp(`\\b${name.replace(/[$]/g, '\\$&')}\\.([A-Za-z_$][\\w$]*)`, 'g');
    let match;
    while ((match = re.exec(script))) {
      if (!ignored.has(match[1])) fields.add(match[1]);
    }
    const bracket = new RegExp(`\\b${name.replace(/[$]/g, '\\$&')}\\[\\s*['"]([^'"]+)['"]\\s*\\]`, 'g');
    while ((match = bracket.exec(script))) fields.add(match[1]);
  }
  let direct;
  const directRe = /pm\.expect\(\s*pm\.response\.json\(\)\.([A-Za-z_$][\w$]*)/g;
  while ((direct = directRe.exec(script))) fields.add(direct[1]);
  const propRe = /pm\.expect\(\s*([A-Za-z_$][\w$]*)\s*\)\s*\.to\.have\.property\(\s*['"]([^'"]+)['"]/g;
  while ((direct = propRe.exec(script))) {
    if (jsonVars.has(direct[1])) fields.add(direct[2]);
  }
  return [...fields].slice(0, 25);
}

export function inferProducedVariables(script) {
  if (!script) return [];
  const jsonVars = jsonRootAssignments(script);
  const produced = [];
  for (const call of extractSetterCalls(script)) {
    const source = resolveExpression(call.expression, jsonVars);
    if (!source) continue;
    produced.push({ name: call.key, ...source });
  }
  // Legacy postman.setEnvironmentVariable('name', value)
  const legacyRe = /postman\.setEnvironmentVariable\(\s*['"]([^'"]+)['"]\s*,\s*([^;]+?)\s*\)\s*;?/g;
  let match;
  while ((match = legacyRe.exec(script))) {
    const source = resolveExpression(match[2], jsonVars);
    if (source) produced.push({ name: match[1], ...source });
  }
  const seen = new Set();
  return produced.filter((item) => {
    if (seen.has(item.name)) return false;
    seen.add(item.name);
    return true;
  });
}

export function analyzeRequest({ name = '', method, url, headers, body, auth, scripts }) {
  const urlText = [url?.raw, ...(url?.variable || []).map((v) => v.value)].filter(Boolean).join(' ');
  const headerText = (headers || []).map((entry) => `${entry.key}: ${entry.value}`).join('\n');
  const bodyText = body
    ? body.mode === 'raw'
      ? body.raw
      : body.mode === 'urlencoded'
        ? JSON.stringify(body.urlencoded)
        : body.mode === 'formdata'
          ? JSON.stringify(body.formdata)
          : body.mode === 'graphql'
            ? `${body.query}\n${body.variables}`
            : ''
    : '';

  const consumes = uniqueVariables(`${urlText}\n${headerText}\n${bodyText}\n${JSON.stringify(auth || {})}`).filter(
    (name) => !['baseUrl', 'base_url', 'BASE_URL'].includes(name)
  );
  const produces = inferProducedVariables(scripts?.test);
  const expectedStatus = inferExpectedStatus(scripts?.test);
  const requiredFields = inferRequiredFields(scripts?.test);
  const hasTests = /pm\.test\s*\(|tests\s*\[/.test(scripts?.test || '');
  const hasPrerequest = Boolean(scripts?.prerequest);

  const language = body?.mode === 'raw' ? body.language : '';
  let expectJson = false;
  if (language === 'json') expectJson = true;
  if (/accept\s*:\s*[^\n]*json/i.test(headerText)) expectJson = true;
  if (requiredFields.length > 0) expectJson = true;
  if (/pm\.response\.json\(\)/.test(scripts?.test || '')) expectJson = true;

  const destructive =
    method === 'DELETE' ||
    (method === 'POST' && /delete|remove|logout|revoke|deactivate|cancel subscription|wipe/i.test(name)) ||
    /\/logout|\/delete|\/remove/i.test(urlText);

  return {
    consumes,
    produces,
    expectedStatus,
    requiredFields,
    hasTests,
    hasPrerequest,
    expectJson,
    destructive,
    language,
    unsupportedAuth: Boolean(auth?.unsupported),
  };
}

export function parsePostmanCollection(input, { sourceName = 'Imported collection' } = {}) {
  let raw = input;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch (error) {
      throw new Error(`Collection is not valid JSON: ${error.message}`);
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Collection JSON must be an object');
  if (!raw.info && !raw.item) throw new Error('This does not look like a Postman collection (missing "info" and "item")');
  if (!Array.isArray(raw.item)) throw new Error('Postman collection is missing the "item" array');

  const variables = {};
  for (const entry of raw.variable || []) {
    if (!entry || entry.disabled || !entry.key) continue;
    variables[entry.key] = entry.value ?? '';
  }
  const collectionAuth = normalizeAuth(raw.auth);
  const folders = [];
  const requests = [];
  let order = 0;

  const walk = (items, folderPath, inheritedAuth) => {
    for (const item of items || []) {
      if (!item || typeof item !== 'object') continue;
      const itemAuth = item.auth ? normalizeAuth(item.auth) : null;
      const effectiveAuth = item.auth && item.auth.type !== 'inherit' ? itemAuth : inheritedAuth;

      if (Array.isArray(item.item)) {
        const nextPath = [...folderPath, asString(item.name) || `Folder ${folderPath.length + 1}`];
        if (!folders.includes(nextPath.join(' / '))) folders.push(nextPath.join(' / '));
        walk(item.item, nextPath, effectiveAuth);
        continue;
      }
      if (!item.request) continue;

      const request = typeof item.request === 'string' ? { url: item.request, method: 'GET' } : item.request;
      const method = METHODS.has(asString(request.method).toUpperCase()) ? asString(request.method).toUpperCase() : 'GET';
      const url = normalizeUrl(request.url);
      const headers = normalizeHeaders(request.header);
      const body = normalizeBody(request.body);
      const scripts = extractScripts(item.event);
      const auth = request.auth && request.auth.type !== 'inherit' ? normalizeAuth(request.auth) : effectiveAuth;
      const reqName = asString(item.name) || asString(request.name) || `${method} ${url.raw || 'request'}`;
      const analysis = analyzeRequest({ name: reqName, method, url, headers, body, auth, scripts });

      requests.push({
        key: `r${order + 1}`,
        name: reqName,
        folder: folderPath.join(' / '),
        method,
        url: url.raw,
        urlJson: url,
        headers,
        body,
        auth,
        scripts,
        meta: analysis,
        order: order++,
      });
    }
  };

  walk(raw.item, [], collectionAuth);

  return {
    name: asString(raw.info?.name) || sourceName,
    description: asString(raw.info?.description) || '',
    variables,
    auth: collectionAuth,
    folders,
    requests,
    raw,
  };
}
