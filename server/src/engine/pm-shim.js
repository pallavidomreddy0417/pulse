/**
 * A compact Postman `pm.*` runtime with a chai-style expectation library.
 * Postman test scripts run inside a Node `vm` context with a 2 second timeout.
 * The vm is a isolation aid, not a hard security boundary: only import
 * collections from sources you trust.
 */
import vm from 'node:vm';

class AssertionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AssertionError';
  }
}

function fmt(value) {
  if (typeof value === 'string') return JSON.stringify(value.length > 160 ? `${value.slice(0, 160)}…` : value);
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'function') return '[Function]';
  try {
    const text = JSON.stringify(value);
    if (text === undefined) return String(value);
    return text.length > 200 ? `${text.slice(0, 200)}…` : text;
  } catch {
    return String(value);
  }
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => Object.prototype.hasOwnProperty.call(b, key) && deepEqual(a[key], b[key]));
}

const CHAIN_WORDS = [
  'to', 'be', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of',
  'same', 'but', 'does', 'still', 'also', 'its', 'all',
];

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function isEmpty(value) {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string' || Array.isArray(value)) return value.length === 0;
  if (value instanceof Map || value instanceof Set) return value.size === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

function createExpectation(actual, negate = false, customMessage = '') {
  const prefix = customMessage ? `${customMessage}: ` : '';
  const api = {};
  for (const word of CHAIN_WORDS) {
    Object.defineProperty(api, word, { get: () => api, configurable: true });
  }
  Object.defineProperty(api, 'not', { get: () => createExpectation(actual, !negate, customMessage), configurable: true });

  const check = (condition, message) => {
    if (negate ? condition : !condition) throw new AssertionError(prefix + message);
  };

  const methods = {
    equal(expected) {
      check(deepEqual(actual, expected) || actual === expected, `expected ${fmt(actual)} to equal ${fmt(expected)}`);
      return api;
    },
    equals(expected) {
      return methods.equal(expected);
    },
    eql(expected) {
      check(deepEqual(actual, expected), `expected ${fmt(actual)} to deeply equal ${fmt(expected)}`);
      return api;
    },
    eqls(expected) {
      return methods.eql(expected);
    },
    above(n) {
      check(typeof actual === 'number' && actual > n, `expected ${fmt(actual)} to be above ${n}`);
      return api;
    },
    greaterThan(n) {
      return methods.above(n);
    },
    least(n) {
      check(typeof actual === 'number' && actual >= n, `expected ${fmt(actual)} to be at least ${n}`);
      return api;
    },
    below(n) {
      check(typeof actual === 'number' && actual < n, `expected ${fmt(actual)} to be below ${n}`);
      return api;
    },
    lessThan(n) {
      return methods.below(n);
    },
    most(n) {
      check(typeof actual === 'number' && actual <= n, `expected ${fmt(actual)} to be at most ${n}`);
      return api;
    },
    within(min, max) {
      check(typeof actual === 'number' && actual >= min && actual <= max, `expected ${fmt(actual)} to be within ${min}..${max}`);
      return api;
    },
    closeTo(expected, delta) {
      check(typeof actual === 'number' && Math.abs(actual - expected) <= delta, `expected ${fmt(actual)} to be close to ${expected} ±${delta}`);
      return api;
    },
    match(regex) {
      check(regex instanceof RegExp ? regex.test(String(actual)) : new RegExp(regex).test(String(actual)), `expected ${fmt(actual)} to match ${regex}`);
      return api;
    },
    include(expected) {
      if (typeof actual === 'string') {
        check(actual.includes(String(expected)), `expected ${fmt(actual)} to include ${fmt(expected)}`);
      } else if (Array.isArray(actual)) {
        check(actual.some((item) => deepEqual(item, expected)), `expected ${fmt(actual)} to include ${fmt(expected)}`);
      } else if (actual instanceof Map || actual instanceof Set) {
        check(actual.has(expected), `expected collection to include ${fmt(expected)}`);
      } else if (actual && typeof actual === 'object') {
        check(
          Object.entries(expected || {}).every(([key, value]) => Object.prototype.hasOwnProperty.call(actual, key) && deepEqual(actual[key], value)),
          `expected ${fmt(actual)} to include ${fmt(expected)}`
        );
      } else {
        check(false, `expected ${fmt(actual)} to include ${fmt(expected)}`);
      }
      return api;
    },
    contain(expected) {
      return methods.include(expected);
    },
    contains(expected) {
      return methods.include(expected);
    },
    property(name, value) {
      check(actual !== null && actual !== undefined && name in Object(actual), `expected ${fmt(actual)} to have property ${fmt(name)}`);
      if (value !== undefined) {
        check(deepEqual(actual[name], value), `expected property ${name} to equal ${fmt(value)} but got ${fmt(actual[name])}`);
      }
      return api;
    },
    ownProperty(name, value) {
      check(
        actual !== null && actual !== undefined && Object.prototype.hasOwnProperty.call(actual, name),
        `expected ${fmt(actual)} to have own property ${fmt(name)}`
      );
      if (value !== undefined) check(deepEqual(actual[name], value), `expected property ${name} to equal ${fmt(value)}`);
      return api;
    },
    lengthOf(n) {
      const length = actual?.length ?? actual?.size;
      check(length === n, `expected length ${fmt(length)} to equal ${n}`);
      return api;
    },
    keys(...names) {
      const list = names.length === 1 && Array.isArray(names[0]) ? names[0] : names;
      const objectKeys = Object.keys(actual || {});
      check(
        list.every((key) => objectKeys.includes(key)) && objectKeys.every((key) => list.includes(key)),
        `expected keys ${fmt(objectKeys)} to equal ${fmt(list)}`
      );
      return api;
    },
    oneOf(list) {
      check(Array.isArray(list) && list.some((item) => deepEqual(item, actual)), `expected ${fmt(actual)} to be one of ${fmt(list)}`);
      return api;
    },
    instanceOf(ctor) {
      check(actual instanceof ctor, `expected ${fmt(actual)} to be an instance of ${ctor?.name || 'constructor'}`);
      return api;
    },
    satisfy(fn) {
      check(Boolean(fn(actual)), `expected ${fmt(actual)} to satisfy predicate`);
      return api;
    },
    string(substring) {
      check(typeof actual === 'string' && actual.includes(substring), `expected ${fmt(actual)} to contain ${fmt(substring)}`);
      return api;
    },
    a(type) {
      if (type === 'null') check(actual === null, `expected ${fmt(actual)} to be null`);
      else check(typeOf(actual) === type, `expected ${fmt(actual)} to be a ${type}`);
      return api;
    },
    an(type) {
      return methods.a(type);
    },
  };

  for (const [name, fn] of Object.entries(methods)) {
    api[name] = fn;
  }

  const terminal = (name, condition, message) => {
    Object.defineProperty(api, name, {
      configurable: true,
      get() {
        check(condition, message);
        return api;
      },
    });
  };

  terminal('true', actual === true, `expected ${fmt(actual)} to be true`);
  terminal('false', actual === false, `expected ${fmt(actual)} to be false`);
  terminal('null', actual === null, `expected ${fmt(actual)} to be null`);
  terminal('undefined', actual === undefined, `expected ${fmt(actual)} to be undefined`);
  terminal('NaN', Number.isNaN(actual), `expected ${fmt(actual)} to be NaN`);
  terminal('exist', actual !== null && actual !== undefined, `expected ${fmt(actual)} to exist`);
  terminal('empty', isEmpty(actual), `expected ${fmt(actual)} to be empty`);
  terminal('ok', Boolean(actual), `expected ${fmt(actual)} to be truthy`);
  terminal('finite', typeof actual === 'number' && Number.isFinite(actual), `expected ${fmt(actual)} to be a finite number`);

  return api;
}

function createResponseAssertions(response) {
  const api = {};
  for (const word of CHAIN_WORDS) Object.defineProperty(api, word, { get: () => api, configurable: true });
  const header = (name) => {
    const key = Object.keys(response.headers || {}).find((entry) => entry.toLowerCase() === String(name).toLowerCase());
    return key ? response.headers[key] : undefined;
  };
  api.status = (code) => {
    if (response.status !== code) {
      throw new AssertionError(`expected response to have status code ${code} but got ${response.status}`);
    }
    return api;
  };
  api.statusCode = api.status;
  api.header = (name) => {
    if (header(name) === undefined) throw new AssertionError(`expected response to have header "${name}"`);
    return api;
  };
  api.jsonBody = (path, value) => {
    let parsed;
    try {
      parsed = JSON.parse(response.body);
    } catch {
      throw new AssertionError('expected response body to be valid JSON');
    }
    if (path === undefined) return api;
    const keys = String(path).split('.').filter(Boolean);
    let cursor = parsed;
    for (const key of keys) {
      if (cursor === null || cursor === undefined || !(key in Object(cursor))) {
        throw new AssertionError(`expected response JSON to have property "${path}"`);
      }
      cursor = cursor[key];
    }
    if (value !== undefined && !deepEqual(cursor, value)) {
      throw new AssertionError(`expected response JSON "${path}" to equal ${fmt(value)} but got ${fmt(cursor)}`);
    }
    return api;
  };
  const status = (name, condition) => {
    Object.defineProperty(api, name, {
      configurable: true,
      get() {
        if (!condition(response.status)) throw new AssertionError(`expected response status ${response.status} to be ${name}`);
        return api;
      },
    });
  };
  status('ok', (code) => code >= 200 && code < 300);
  status('success', (code) => code >= 200 && code < 300);
  status('error', (code) => code >= 400);
  status('clientError', (code) => code >= 400 && code < 500);
  status('serverError', (code) => code >= 500);
  status('redirection', (code) => code >= 300 && code < 400);
  Object.defineProperty(api, 'body', {
    configurable: true,
    get() {
      if (!response.body) throw new AssertionError('expected response to have a body');
      return api;
    },
  });
  return api;
}

function safeJsonParse(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, value: undefined };
  }
}

export function runPostmanScript(script, { response, request, variables = {}, collectionVariables = {} } = {}) {
  const assertions = [];
  const logs = [];
  const updates = { environment: {}, collection: {}, local: {}, globals: {} };
  if (!script || !String(script).trim()) {
    return { assertions, logs, updates, error: null };
  }

  const env = { ...(variables || {}) };
  const col = { ...(collectionVariables || {}) };
  const local = {};
  const globals = {};

  const logSink = (...args) => {
    logs.push(args.map((arg) => (typeof arg === 'string' ? arg : fmt(arg))).join(' '));
  };

  const makeScope = (store, bucket, label) => ({
    get: (key) => (key in store ? store[key] : undefined),
    set: (key, value) => {
      const stringValue = value === null || value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);
      store[key] = stringValue;
      updates[bucket][key] = stringValue;
    },
    unset: (key) => {
      delete store[key];
      updates[bucket][key] = undefined;
    },
    has: (key) => key in store,
    clear: () => {
      for (const key of Object.keys(store)) {
        delete store[key];
        updates[bucket][key] = undefined;
      }
    },
    toObject: () => ({ ...store }),
    replaceIn: (text) =>
      String(text ?? '').replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (match, key) => (key in store ? String(store[key]) : match)),
    __label: label,
  });

  const pm = {
    test(name, fn) {
      try {
        fn();
        assertions.push({ name: String(name || 'unnamed test'), passed: true });
      } catch (error) {
        assertions.push({ name: String(name || 'unnamed test'), passed: false, error: error?.message || String(error) });
      }
    },
    expect(actual, message) {
      return createExpectation(actual, false, message ? String(message) : '');
    },
    response: {
      code: response?.status ?? 0,
      status: response?.statusText ?? '',
      responseTime: response?.durationMs ?? 0,
      responseSize: response?.size ?? 0,
      headers: {
        get: (name) => {
          const key = Object.keys(response?.headers || {}).find((entry) => entry.toLowerCase() === String(name).toLowerCase());
          return key ? response.headers[key] : undefined;
        },
        has: (name) => Object.keys(response?.headers || {}).some((entry) => entry.toLowerCase() === String(name).toLowerCase()),
        all: () => Object.entries(response?.headers || {}).map(([key, value]) => ({ key, value })),
        toObject: () => ({ ...(response?.headers || {}) }),
      },
      text: () => response?.body ?? '',
      body: response?.body ?? '',
      json: () => {
        const parsed = safeJsonParse(response?.body ?? '');
        if (!parsed.ok) throw new AssertionError('response body is not valid JSON');
        return parsed.value;
      },
      to: createResponseAssertions(response || { status: 0, headers: {}, body: '' }),
    },
    request: {
      method: request?.method,
      url: {
        raw: request?.url,
        toString: () => request?.url ?? '',
      },
      headers: {
        get: (name) => {
          const list = Array.isArray(request?.headers) ? request.headers : [];
          const found = list.find((entry) => String(entry.key).toLowerCase() === String(name).toLowerCase());
          return found?.value;
        },
        has: (name) =>
          Array.isArray(request?.headers) &&
          request.headers.some((entry) => String(entry.key).toLowerCase() === String(name).toLowerCase()),
      },
      body: {
        raw: request?.body ?? '',
        toString: () => request?.body ?? '',
      },
    },
    variables: makeScope(local, 'local', 'local'),
    environment: makeScope(env, 'environment', 'environment'),
    collectionVariables: makeScope(col, 'collection', 'collection'),
    globals: makeScope(globals, 'globals', 'globals'),
    iterationData: { get: () => undefined, toObject: () => ({}) },
    info: { eventName: 'test', iteration: 0, requestName: request?.name || '' },
    sendRequest() {
      return Promise.reject(new Error('pm.sendRequest is not supported by the portal runtime'));
    },
    visualizer: { set() {} },
  };

  pm.expect.fail = (message) => {
    throw new AssertionError(message ? String(message) : 'explicit failure');
  };

  const legacyTests = {};
  const testsProxy = new Proxy(legacyTests, {
    set(target, key, value) {
      target[key] = value;
      assertions.push({ name: String(key), passed: Boolean(value) });
      return true;
    },
  });

  const postman = {
    setEnvironmentVariable: (key, value) => pm.environment.set(key, value),
    getEnvironmentVariable: (key) => pm.environment.get(key),
    setGlobalVariable: (key, value) => pm.globals.set(key, value),
    getGlobalVariable: (key) => pm.globals.get(key),
    clearEnvironmentVariable: (key) => pm.environment.unset(key),
  };

  const sandbox = {
    pm,
    postman,
    tests: testsProxy,
    console: { log: logSink, info: logSink, warn: logSink, error: logSink, debug: logSink },
    atob: (value) => Buffer.from(String(value), 'base64').toString('binary'),
    btoa: (value) => Buffer.from(String(value), 'binary').toString('base64'),
  };

  let error = null;
  try {
    vm.runInNewContext(String(script), sandbox, { timeout: 2000, filename: 'postman-test-script.js' });
  } catch (err) {
    error = err?.message || String(err);
    assertions.push({ name: 'Postman test script', passed: false, error });
  }

  if (!error && assertions.length === 0) {
    assertions.push({ name: 'Postman test script', passed: true });
  }

  return { assertions, logs, updates, error };
}
