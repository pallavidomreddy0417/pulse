# Pulse — Complete Solution Document

**Version:** 1.0.0  
**Last updated:** 2026-12-05  
**Audience:** operators, reviewers, and engineers who need to understand or extend Pulse.

---

## 1. What Pulse is

Pulse is a self-hosted web portal that turns API definitions into a runnable test suite.

A user signs in, imports a Postman collection **or enters a single endpoint by hand**, and Pulse:

1. normalizes the request(s),
2. statically analyzes variables, auth, bodies and scripts,
3. generates positive tests, negative tests and end-to-end scenarios,
4. executes them against a chosen environment,
5. stores every request/response/assertion and renders dashboards and reports.

Everything runs in one Node.js process with an embedded SQLite database. There is **no external
queue, no external database, no telemetry, and no AI/LLM service**.

### Core capabilities

| Area | Capability |
| --- | --- |
| Input | Postman Collection v2.0/v2.1, Postman environments/globals, manual endpoint entry |
| Generation | Happy-path tests, contract/JSON checks, negative cases, dependency-aware scenarios |
| Execution | Sequential in-process runner, variable interpolation, Postman `pm.*` script shim |
| Reporting | Live run progress, pass rate, per-assertion detail, HTML / JUnit / JSON export |
| Access | Cookie-based JWT auth, first user is admin, optional TOTP 2FA |
| Deployment | Single Docker image, built-in TLS or reverse proxy, SQLite volume |

---

## 2. Direct answers

### 2.1 How are test scenarios generated from a single endpoint?

**Short answer:** Pulse does not invent behavior with AI. It derives a small, deterministic suite from
the request's *shape*: method, auth, JSON body, headers, and any Postman script. For one endpoint it
produces **1 positive test, 0–3 negative tests, and 1 one-step scenario**.

The exact output depends on the endpoint:

| Endpoint shape | Positive tests | Negative tests | Scenarios | Generated cases |
| --- | --- | --- | --- | --- |
| `GET`, no auth, no body | 1 (smoke) | 0 | 1 (Full collection flow, 1 step) | 2 |
| `GET` with auth header/config | 1 | 1 (missing credentials) | 1 | 3 |
| `POST` with JSON body, no auth | 1 | 2 (missing field, malformed JSON) | 1 | 4 |
| `POST` with JSON body + auth | 1 | 3 (missing field, malformed JSON, missing credentials) | 1 | 5 |
| `DELETE` (or destructive request) | 1 | 0 (negatives suppressed) | 1 | 2 |
| Any endpoint with a Postman test script | 1 (`script` category) | depends on body/auth | 1 | 2–5 |

> "Generated cases" counts tests + scenarios. In a **suite run** the scenario re-executes its step, so
> a `POST + JSON + auth` endpoint produces 5 run results: 4 tests + 1 scenario step.

#### Worked example: one manual POST endpoint

Input:

```http
POST {{baseUrl}}/users
Content-Type: application/json
Authorization: Bearer {{token}}

{ "name": "Ada", "email": "ada@example.com", "password": "s3cret" }
```

Static analysis produces:

```json
{
  "consumes": ["token"],
  "produces": [],
  "expectedStatus": [],
  "requiredFields": [],
  "hasTests": false,
  "expectJson": true,
  "destructive": false
}
```

`baseUrl` is ignored as a dependency because base URLs are treated as environment configuration.

Pulse then generates:

**1. Positive test — category `smoke`**

Name: `POST {{baseUrl}}/users`

Assertions produced at run time:

| # | Assertion | Hard failure? |
| --- | --- | --- |
| 1 | `Status code is 2xx` | yes |
| 2 | `Response time under 5000 ms` | yes (unless soft latency) |
| 3 | `Content-Type is JSON` | no (soft) |
| 4 | `Response body is valid JSON` | yes |

There are no field checks because the endpoint has no Postman script asserting fields. If the
response is not JSON, assertion 3 warns but does not fail the test; assertion 4 does fail it.

**2. Negative test — missing field**

Name: `Negative · POST {{baseUrl}}/users · missing "password"`

Pulse picks a field from the JSON body using a priority list (`password`, `email`, `name`, …), removes
it, and expects a client error.

Assertions: `Status code is 4xx`, `Response time under 5000 ms`.

**3. Negative test — malformed JSON**

Name: `Negative · POST {{baseUrl}}/users · malformed JSON body`

Sends `{ "invalid": ` and expects `4xx`.

**4. Negative test — missing credentials**

Name: `Negative · POST {{baseUrl}}/users · missing credentials`

Strips `Authorization` / API-key headers and auth config, then expects `4xx`.

**5. Scenario — `Full collection flow`**

A single-step scenario containing the request. Scenarios are generated even for one request so the
same "run scenario" workflow works for collections of any size. Folder scenarios are only created when
a collection has more than one folder group, so a single endpoint never creates a folder scenario.

#### What changes with a Postman script

If the collection request includes a test script such as:

```js
pm.test('created', () => pm.response.to.have.status(201));
const json = pm.response.json();
pm.expect(json.id).to.be.a('string');
pm.collectionVariables.set('userId', json.id);
```

Pulse statically infers:

- `expectedStatus: [201]` → the positive test asserts status 201 instead of generic 2xx;
- `requiredFields: ["id"]` → an extra assertion, `Response contains field "id"`;
- `produces: [{ name: "userId", from: "json", path: "id" }]` → later requests that use
  `{{userId}}` are ordered after this request and can consume the captured value;
- the script itself still runs, and its `pm.test` assertions are recorded alongside the generated ones.

#### Why a single endpoint still gets a scenario

A "scenario" in Pulse is simply an ordered list of requests with a shared variable context. The
`Full collection flow` scenario is the canonical end-to-end path through the collection. For a
one-request collection it is a one-step smoke path; for a larger collection it becomes a real
integration flow. Keeping it for one endpoint makes the UI and run model uniform and gives users a
way to exercise the same request with scenario variable semantics.

#### What Pulse cannot infer

Without a script or schema, Pulse cannot know your domain contract. It cannot infer:

- which HTTP status your API returns on success (defaults to `2xx`);
- which response fields are mandatory (unless asserted in a Postman script);
- semantic validity of values (e.g. that an email must be unique);
- business rules spanning multiple endpoints (it groups by variables and folders, not by intent).

Those checks are added either by writing a Postman test script (imported collections) or by
extending the generator. Pulse deliberately favors **a small suite that always runs** over a large
suite of guessed assertions that may be wrong.

### 2.2 Is Pulse connected to any backend service or AI?

**No AI. No external backend. No external SaaS.**

Everything is local and deterministic:

| Concern | Implementation | External dependency |
| --- | --- | --- |
| Parsing / analysis | Regular expressions and JS logic in `server/src/postman/parser.js` | none |
| Test/scenario generation | Rule engine in `server/src/postman/generator.js` | none |
| Script execution | Node `vm` sandbox + custom `pm` shim | none |
| HTTP execution | Node built-in `fetch` | only the target API under test |
| Storage | `node:sqlite` file at `/data/portal.db` | none |
| Frontend | Static React build served by Express | none |
| Auth / 2FA | `jsonwebtoken`, `bcryptjs`, `otplib`, `qrcode` | none (TOTP is offline) |

The only outbound network requests are the ones Pulse makes **to the APIs you ask it to test**. The
bundled demo API (`/demo-api`) is an in-process Express router with an in-memory store; it makes no
external calls.

There is no model prompt, no embedding store, no API key for an LLM, and no data sent anywhere for
analysis. Generation results are reproducible: the same input and settings produce the same suite.

---

## 3. Architecture

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ Browser — React 19 + Vite + Tailwind v4 + Recharts                         │
│ Login · Dashboard · Projects · Collection detail · Runs · Reports · Admin  │
└───────────────────────────────┬────────────────────────────────────────────┘
                                │ HTTPS, httpOnly JWT cookie
┌───────────────────────────────▼────────────────────────────────────────────┐
│ Express 5 API (single Node.js process)                                     │
│                                                                            │
│  auth ── users ── projects ── collections ── tests ── scenarios ── runs    │
│                      │                                                     │
│        ┌─────────────┴──────────────┐                                      │
│        │ Import pipeline            │ Run pipeline                         │
│        │  Postman parser            │  variable interpolation              │
│        │  static analyzer           │  setup dependency bootstrap          │
│        │  suite generator           │  fetch + pm shim (vm)                │
│        │  manual normalizer         │  assertion evaluation                │
│        └─────────────┬──────────────┘  result persistence                 │
│                      │                                                     │
│               ┌──────▼──────────────┐                                      │
│               │ SQLite /data/       │                                      │
│               │ portal.db (WAL)     │                                      │
│               └─────────────────────┘                                      │
└───────────────────────────────┬────────────────────────────────────────────┘
                                │ outbound HTTP(S) only to APIs under test
                                ▼
                     Target API / service
```

### Technology stack

| Layer | Choice | Notes |
| --- | --- | --- |
| Runtime | Node.js 24 (`node:24-alpine`) | ESM, built-in `fetch`, built-in `node:sqlite` |
| API | Express 5 | `app.set('trust proxy', 1)` for reverse proxies |
| Database | SQLite (`node:sqlite`) | WAL mode, foreign keys on, synchronous access |
| Auth | JWT in httpOnly cookie + bcryptjs | SameSite=Lax, `Secure` automatically over TLS |
| 2FA | `otplib` + `qrcode` | TOTP, recovery codes hashed with bcrypt |
| Frontend | React 19, Vite, Tailwind v4, Recharts | Static build served by Express |
| Tests | `node --test` + a full HTTP smoke script | No test framework dependency |
| Container | Multi-stage Docker, non-root `app` (UID 100) | Volume `/data`, port `8080` (+ `443`) |

### Repository layout

```text
D:\QA
├─ server/
│  ├─ src/
│  │  ├─ index.js              HTTP/HTTPS server, SPA fallback, shutdown
│  │  ├─ config.js             env-driven configuration
│  │  ├─ db.js                 schema + helpers (all/get/run/tx)
│  │  ├─ twofactor.js          TOTP setup, challenges, recovery codes
│  │  ├─ postman/
│  │  │  ├─ parser.js          collection parsing + static analysis
│  │  │  ├─ generator.js       positive/negative tests + scenarios
│  │  │  ├─ manual.js          manual endpoint → internal request shape
│  │  │  ├─ environment.js     Postman environment/globals parser
│  │  │  └─ import.js          collection + environment persistence
│  │  ├─ engine/
│  │  │  ├─ runner.js          run orchestration, setup, summaries
│  │  │  ├─ http.js            interpolation, auth, request execution
│  │  │  ├─ pm-shim.js         pm.* runtime + chai-style expectations
│  │  │  └─ export.js          HTML/JUnit/JSON report rendering
│  │  └─ routes/               auth, users, projects, collections, runs…
│  ├─ tests/                   unit tests + smoke.mjs
│  └─ data/                    local dev database (gitignored)
├─ web/src/                    React app (pages, components, state)
├─ docs/SOLUTION.md            this document
├─ Dockerfile
├─ docker-compose.yml
├─ .env.example
└─ README.md
```

---

## 4. End-to-end lifecycle

### 4.1 Import

**Postman collection**

1. User uploads a collection JSON, optionally with environment exports.
2. `parsePostmanCollection` walks the item tree, flattens folders, normalizes URLs/headers/bodies/auth,
   merges inherited auth, and calls `analyzeRequest` for every request.
3. `generateSuite` produces tests and scenarios using the project's generation settings.
4. Everything is inserted in a transaction: `collections`, `requests`, `tests`, `scenarios`;
   environments are imported/updated separately.

**Manual endpoint**

1. User fills method, URL, headers, body, auth, and optionally environment variables.
2. `POST /api/projects/:id/import/manual` calls `normalizeManualCollection`, which builds the **same
   internal request shape** the Postman parser produces and runs the same `analyzeRequest`.
3. The same `generateSuite` runs. No separate generator exists for manual endpoints.
4. The collection, requests, generated tests, scenarios and (optional) environment are saved in one
   transaction.

Manual input limits: 1–50 requests per submission; unsupported methods and malformed header lines
are rejected with `400`.

### 4.2 Generate

Generation is a pure function of the normalized requests plus settings. It produces JSON specs that
are persisted in the `tests.spec` and `scenarios.steps` columns. Regeneration preserves enabled/disabled
toggles for tests whose names match.

### 4.3 Run

`POST /api/runs` validates the project/collection/environment, creates a `runs` row with status
`queued`, responds `202`, and starts execution in-process. Each result is persisted as it completes and
the run summary is updated, so the UI can poll `GET /api/runs/:id` for live progress.

Run modes:

| Mode | Executes |
| --- | --- |
| `tests` | All enabled tests in the collection (optionally a `testIds` subset) |
| `scenario` | One scenario (`scenarioId`) or all enabled scenarios |
| `suite` | All enabled tests **and** all enabled scenarios |

In `suite` mode standalone tests run first, then scenarios. A request can therefore execute twice:
once as an independent test and once inside a scenario.

### 4.4 Report

`GET /api/runs/:id` returns the run and ordered results. `GET /api/runs/:id/export?format=html|junit|json`
renders a downloadable report. Reports redact sensitive headers/body values (authorization, tokens,
passwords, API keys) before storage/display.

---

## 5. Test generation engine (deep dive)

Source of truth:

- `server/src/postman/parser.js` — analysis
- `server/src/postman/generator.js` — generation
- `server/src/engine/runner.js` — assertion evaluation

### 5.1 Stage 1 — normalization

Both Postman and manual inputs are normalized to:

```js
{
  key, name, folder, method,
  url, urlJson, headers, body, auth, scripts,
  meta, order
}
```

Normalization handles:

- methods (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`, `TRACE`);
- URLs as string or object (`raw`, `query`, `variable`, host/path parts);
- headers as arrays or objects, with `disabled` flags;
- bodies: `raw` (text/JSON/XML), `urlencoded`, `formdata`, `graphql`, `file`;
- auth: bearer, basic, API key, OAuth2 access token → bearer; unsupported types are preserved but
  flagged;
- scripts: `test` and `prerequest` events joined into strings.

### 5.2 Stage 2 — static analysis (`meta`)

`analyzeRequest` scans the URL, headers, body and auth for `{{variables}}` and scans the test script
for known Postman patterns.

| Meta field | How it is derived | Used for |
| --- | --- | --- |
| `consumes` | `{{var}}` in URL/headers/body/auth, excluding `baseUrl`/`base_url`/`BASE_URL` | dependency edges, setup bootstrap |
| `produces` | `pm.environment.set`, `pm.collectionVariables.set`, `pm.variables.set`, `pm.globals.set`, `postman.setEnvironmentVariable` with a resolvable right-hand side | dependency edges, variable capture |
| `expectedStatus` | `.to.have.status(n)`, `pm.response.code).to.eql(n)`, `.to.have.statusCode(n)`, `.to.be.oneOf([...])` | positive status assertion |
| `requiredFields` | `pm.expect(json.field)`, `pm.expect(json).to.have.property("field")`, bracket access | JSON field assertions |
| `hasTests` | `pm.test(...)` or `tests[...]` present | category `script` vs `smoke`/`contract` |
| `hasPrerequest` | prerequest script present | informational |
| `expectJson` | JSON body language, `Accept: …json`, required fields, or `pm.response.json()` | JSON assertions |
| `destructive` | `DELETE`, POST named delete/remove/logout/revoke/wipe, or URL containing `/delete`, `/remove`, `/logout` | suppress negative tests, setup producer selection |
| `language` | raw body language | JSON detection |
| `unsupportedAuth` | digest/aws/hawk/ntlm | UI warning |

`produces` resolution supports:

- `pm.response.json()` paths (`.id`, `["id"]`, `[0].id`);
- a local variable assigned from `pm.response.json()` or `JSON.parse(pm.response.text())`;
- `pm.response.headers.get("X-Id")`;
- `pm.response.text()`;
- literal strings/numbers;
- legacy `postman.setEnvironmentVariable`.

### 5.3 Positive test rules

Every request gets exactly one positive test.

**Category**

| Condition | Category |
| --- | --- |
| Test script present | `script` |
| Inferred `requiredFields` non-empty | `contract` |
| Otherwise | `smoke` |

**Spec**

```js
{
  expectedStatus: meta.expectedStatus,   // [] → generic 2xx
  maxResponseTimeMs: settings.slaMs,     // default 5000
  expectJson: meta.expectJson,
  requiredFields: meta.requiredFields,
  script: request.scripts.test,
  expect4xx: false,
  override: null
}
```

**Assertions at run time**

1. `Status code is 2xx` — or `Status code is 201`, `Status code is 200 or 201`, etc.
2. `Response time under <slaMs> ms` — hard failure unless `softLatency` is set.
3. If `expectJson` and the response has a body:
   - `Content-Type is JSON` — **soft**;
   - `Response body is valid JSON` — hard.
4. For each inferred field: `Response contains field "<field>"` — supports dotted paths.
5. If a script exists, every `pm.test` / `pm.expect` assertion the script records.

### 5.4 Negative test rules

Negative tests are generated only when **all** of the following hold:

- project setting `autoNegative` is true;
- request is not `destructive`;
- method is one of `GET`, `POST`, `PUT`, `PATCH`.

| Kind | Trigger | Mutation | Expected |
| --- | --- | --- | --- |
| `missing_field` | JSON object body with ≥1 key and `negativeMissingField` | delete one field | `4xx` |
| `invalid_json` | JSON object body and `negativeInvalidJson` | body `{ "invalid": ` | `4xx` |
| `no_auth` | auth config or auth/API-key header present and `negativeNoAuth` | strip auth header/config | `4xx` |

Field selection order for `missing_field`:

1. a field inferred as required **and** present in the body;
2. the first match from `FIELD_PRIORITY`:
   `password`, `email`, `name`, `username`, `title`, `amount`, `quantity`, `message`, `subject`,
   `description`, `phone`, `role`, `status`, `body`, `content`, `id`;
3. the first key in the body.

Negative assertions are intentionally minimal: `Status code is 4xx` and the latency check. They do not
assert JSON or response fields, because error bodies vary.

### 5.5 Scenario generation

**Dependency graph**

1. Build a map `variable → earliest producer request` (by `order`).
2. For each request, for each consumed variable that has a producer:
   - skip self-production;
   - skip when the consumer also produces that variable;
   - add an edge `producer → consumer`.

**Topological sort**

- Kahn's algorithm over the dependency edges.
- Ties are broken by original collection order.
- Requests in a cycle are appended in original order (no failure).

**Scenarios**

| Scenario | Created when | Contents |
| --- | --- | --- |
| `Full collection flow` | Always (collection has ≥1 request) | All requests, topologically sorted |
| `<Folder> flow` | More than one top-level folder group and the group has ≥2 included requests | Folder requests plus external producers they depend on, sorted |

Folder grouping uses the first segment of `folder` (`"Admin / Users"` → `Admin`). A single endpoint
therefore always yields exactly one scenario with one step.

All steps are persisted with `requestId`, `name`, `method`, `url`, `destructive`. The scenario's
description records how many steps it contains.

### 5.6 Dependency example

```text
1. POST /auth/login        produces {{token}}
2. GET  /users             consumes {{token}}
3. POST /users             consumes {{token}}, produces {{userId}}
4. GET  /users/{{userId}}  consumes {{token}}, {{userId}}
```

Topological order: `1 → 2 → 3 → 4` (2/3 keep collection order).

If a standalone test for step 4 runs without `token` or `userId`, the runner's **setup bootstrap**
executes the producers first (once per run, depth-limited to 6), captures the variables, then runs the
test. Setup requests are logged on the result; if setup fails, a hard assertion
`Setup dependency "<name>"` is added and the test fails.

### 5.7 Generation settings

Stored per project as JSON (`projects.settings`), editable in the UI:

| Setting | Default | Effect |
| --- | --- | --- |
| `slaMs` | `5000` | Latency assertion threshold |
| `autoNegative` | `true` | Master switch for negative generation |
| `negativeMissingField` | `true` | Generate the missing-body-field case |
| `negativeInvalidJson` | `true` | Generate the malformed-JSON case |
| `negativeNoAuth` | `true` | Generate the missing-credentials case |
| `duplicateAsPass` | `true` | Treat 400/409/422 "already exists" replies to POST/PUT/PATCH as an expected duplicate |

### 5.8 Determinism

Given the same request set, scripts, and settings, generation is fully deterministic. The only
non-determinism in a run comes from the target API and dynamic variables
(`{{$guid}}`, `{{$randomUUID}}`, `{{$randomInt}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`).

---

## 6. Execution engine

### 6.1 Variable resolution

Base variables are built as:

```js
{ ...collectionVariables, ...environmentVariables }
```

Environment values override collection values. Run-time script updates and extracted values are
merged into the run's variable context. `{{var}}` is interpolated in URLs, headers, bodies, GraphQL
variables and auth. Disabled environment variables are **not** applied; secrets are stored but masked
in the UI.

Built-in dynamic variables: `$guid`, `$randomUUID`, `$timestamp`, `$isoTimestamp`, `$randomInt`.
Unresolved variables are reported in the result and cause a request-preparation failure.

Variable precedence during a run:

1. values captured by scripts / extracted from responses (latest wins);
2. environment variables;
3. collection variables;
4. dynamic variables (resolved per use).

### 6.2 Request preparation

`prepareRequest`:

- interpolates header values;
- builds the URL from `urlJson`/raw;
- applies auth unless overridden (`bearer`, `basic`, `apikey` in header or query);
- builds the body (`raw`, `urlencoded`, `formdata`, `graphql`);
- strips `content-length`, `host`, `connection`;
- records unresolved variables.

Negative overrides can replace the body, strip auth headers, or set auth to `none`.

### 6.3 HTTP execution

- Node built-in `fetch`, redirects followed.
- Per-request timeout (`REQUEST_TIMEOUT_MS`, default 30s; run option can override).
- Response body truncated for storage (200 KB), logs truncated (20 KB).
- Sensitive headers/body values are redacted before persistence.

### 6.4 `pm.*` shim

Scripts run in a Node `vm` context with a 2-second timeout. The shim provides:

- `pm.test`, `pm.expect` (chai-style: `equal`, `eql`, `above`, `below`, `match`, `include`,
  `have.property`, `oneOf`, `a/an`, `lengthOf`, `keys`, `satisfy`, …);
- `pm.response` (`code`, `status`, `json()`, `text()`, `headers`, `responseTime`, `to.have.status`,
  `to.be.json`, …);
- `pm.request` (method, url, headers, body);
- `pm.environment`, `pm.collectionVariables`, `pm.variables`, `pm.globals`,
  `pm.iterationData` (get/set/unset/has/toObject);
- `console.log/warn/error` captured as run logs;
- `tests[...]` legacy API;
- `postman.setEnvironmentVariable`.

This is a **convenience sandbox, not a hardened security boundary**. Only import collections you trust.

### 6.5 Assertion evaluation and status

A result passes unless it has a hard-failed assertion. Soft assertions (e.g. JSON content type) are
recorded but do not fail the test. Network/timeout errors fail the result with an explanatory
assertion.

Summary shape:

```json
{
  "total": 22,
  "completed": 22,
  "passed": 22,
  "failed": 0,
  "skipped": 0,
  "passRate": 100,
  "assertions": { "total": 98, "passed": 98, "failed": 0 },
  "byCategory": { "smoke": {}, "negative": {}, "scenario": {} },
  "durationMs": 1234
}
```

### 6.6 Failure policy

| Run mode | `stopOnFailure` default | Behavior |
| --- | --- | --- |
| `tests` | `false` | Continue after a failed test |
| `scenario` | `true` | Remaining steps in that scenario are marked skipped |
| `suite` | `false` | Tests continue; each scenario stops on its own failure |

`stopOnFailure` can be overridden per run. Cancellation is cooperative: the runner checks a cancel flag
between cases/steps.

### 6.7 Persistence and recovery

Results are inserted after every case/step (`run_results`), and the run summary is updated. If the
process restarts, runs left `queued`/`running` are marked as errors on boot. Runs execute in-process;
the design targets a single instance (horizontal scaling would need a shared queue).

---

## 7. Authentication, users and 2FA

### 7.1 Accounts

- Email + password, bcrypt hashed.
- The first registered user becomes `admin`; later users are `member`.
- Optional bootstrap admin via `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME`.
- `ALLOW_REGISTRATION=false` closes self-service signup.
- Admin user management: list, create, change role, reset password, delete.

### 7.2 Session

- JWT signed with `JWT_SECRET` (auto-generated and persisted in `DATA_DIR` if unset).
- Stored in an httpOnly, SameSite=Lax cookie; `Secure` automatically when the request is HTTPS
  (`COOKIE_SECURE=auto`), or forced with `true`/`false`.
- `JWT_EXPIRES_IN` default `7d`.
- Login attempts are rate limited in memory.

### 7.3 TOTP two-factor authentication

Per-user opt-in from **Settings → Two-factor authentication**:

1. `POST /api/auth/2fa/setup` creates a pending challenge (secret + hashed recovery codes) and returns
   an otpauth URL, QR data URI and manual key.
2. User scans the QR / enters the key and submits a 6-digit code.
3. `POST /api/auth/2fa/enable` verifies the code, stores the secret on the user, activates recovery
   codes, and returns the plaintext recovery codes once.
4. Login with 2FA enabled returns `{ twoFactorRequired: true, challenge }` instead of a session.
5. `POST /api/auth/2fa/verify` accepts either a TOTP code or a `XXXX-XXXX` recovery code and issues the
   session cookie.
6. `POST /api/auth/2fa/disable` requires the current password (and, when enabled, a valid code);
   `POST /api/auth/2fa/recovery-codes` regenerates and returns new codes.

Challenges are single-use and time-limited. Recovery codes are stored bcrypt-hashed and marked used
once redeemed. TOTP issuer is configurable with `TWO_FACTOR_ISSUER` (default `Pulse`).

---

## 8. HTTPS / TLS and reverse proxies

### 8.1 Built-in TLS

Set:

```env
TLS_CERT=/certs/fullchain.pem
TLS_KEY=/certs/privkey.pem
TLS_PORT=443
TLS_PUBLIC_PORT=443
HTTPS_REDIRECT=true
```

Behavior:

- HTTPS server listens on `TLS_PORT`.
- If `HTTPS_REDIRECT=true`, the HTTP port (`8080`) answers all requests with `301` to
  `https://<host>:<TLS_PUBLIC_PORT><path>`.
- If `HTTPS_REDIRECT=false`, HTTP stays available as a health-only endpoint (`/api/health` → 200,
  other paths → 404) while HTTPS serves the app.
- The Docker health check accepts 200 or 301 over both schemes.

Mount certificates read-only. The container runs as UID 100, so the key must be readable by it:

```bash
sudo chown 100:101 certs/fullchain.pem certs/privkey.pem
sudo chmod 640 certs/fullchain.pem certs/privkey.pem
```

### 8.2 Reverse proxy (recommended for public deployments)

Terminate TLS at Caddy/nginx/Traefik and proxy to `pulse:8080`. Keep `COOKIE_SECURE=auto` and ensure
the proxy sets `X-Forwarded-Proto`. Express trusts one proxy hop, so the auth cookie becomes `Secure`
automatically.

Examples for Caddy, nginx and Traefik are in `README.md` (§ HTTPS / SSL).

---

## 9. Docker and deployment

### 9.1 Image

Multi-stage build:

1. `node:24-alpine` installs workspace dependencies and builds the React app;
2. runtime image contains only production dependencies + built assets + server source;
3. runs as non-root user `app` (UID 100);
4. exposes `8080` (HTTP) and `443` (optional HTTPS);
5. health check calls `/api/health`;
6. `DATA_DIR=/data` with a named volume.

Published image: `jarvisbhanu/pulse:latest` and `jarvisbhanu/pulse:1.0.0`.

### 9.2 Run from the published image

```bash
docker pull jarvisbhanu/pulse:latest
docker run -d --name pulse \
  -p 8080:8080 \
  -v pulse-data:/data \
  -e JWT_SECRET="$(openssl rand -hex 48)" \
  jarvisbhanu/pulse:latest
```

### 9.3 Run from source

```bash
cp .env.example .env
docker compose up -d --build
```

`docker-compose.yml` maps `${PULSE_PORT:-8080}:8080`, `${PULSE_TLS_PORT:-443}:443`, mounts
`${TLS_DIR:-./certs}:/certs:ro`, and persists `${DATA_DIR:-./data}`-style data in the `pulse-data`
volume.

### 9.4 Backup and upgrade

- **Backup:** copy the SQLite database and its WAL/SHM files from the `pulse-data` volume, or stop the
  container and copy `/data`.
- **Upgrade:** pull the new image, recreate the container; schema migrations are additive and run on
  boot.
- **Do not** delete the volume unless you intend to erase all users, projects, environments, runs and
  2FA state.

---

## 10. Configuration reference

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8080` | HTTP port |
| `NODE_ENV` | `production` in Docker | Runtime mode |
| `DATA_DIR` | `./data` (`/data` in Docker) | SQLite database + generated JWT secret |
| `DB_PATH` | `$DATA_DIR/portal.db` | Override the database file |
| `JWT_SECRET` | generated & persisted | Signing secret for auth cookies |
| `JWT_EXPIRES_IN` | `7d` | Token lifetime |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | — | Optional bootstrap admin |
| `ALLOW_REGISTRATION` | `true` | `false` closes self-service signup |
| `COOKIE_SECURE` | `auto` | `auto`, `true`, or `false` |
| `REQUEST_TIMEOUT_MS` | `30000` | Default outbound request timeout |
| `TWO_FACTOR_ISSUER` | `Pulse` | TOTP issuer label in authenticator apps |
| `TLS_CERT` / `TLS_KEY` | — | Cert/key paths inside the container; enables HTTPS |
| `TLS_PORT` | `443` | HTTPS listen port in the container |
| `TLS_PUBLIC_PORT` | `TLS_PORT` | Host-facing HTTPS port used in redirects |
| `HTTPS_REDIRECT` | `true` | Redirect HTTP → HTTPS (or health-only HTTP when false) |
| `PULSE_PORT` | `8080` | Host HTTP port in compose |
| `PULSE_TLS_PORT` | `443` | Host HTTPS port in compose |
| `TLS_DIR` | `./certs` | Host certificate directory mounted read-only |

---

## 11. Data model

SQLite schema (`server/src/db.js`):

| Table | Purpose | Key columns |
| --- | --- | --- |
| `users` | Accounts + 2FA state | `id`, `email`, `password_hash`, `role`, `two_factor_enabled`, `two_factor_secret` |
| `projects` | Workspace containers | `id`, `name`, `owner_id`, `settings` |
| `collections` | Imported collections | `id`, `project_id`, `name`, `meta`, `raw` |
| `requests` | Normalized requests | `id`, `collection_id`, `method`, `url`, `headers`, `body`, `auth`, `scripts`, `meta`, `order_index` |
| `tests` | Generated/editable test cases | `id`, `collection_id`, `request_id`, `name`, `category`, `kind`, `spec`, `enabled`, `auto` |
| `scenarios` | Ordered flows | `id`, `collection_id`, `name`, `source`, `steps`, `enabled` |
| `environments` | Variable sets | `id`, `project_id`, `name`, `values_json`, `is_default` |
| `runs` | Run metadata + summary | `id`, `project_id`, `collection_id`, `scenario_id`, `environment_id`, `mode`, `status`, `options`, `summary` |
| `run_results` | Per-case results | `id`, `run_id`, `seq`, `name`, `category`, `status`, `request`, `response`, `assertions`, `logs` |
| `two_factor_challenges` | Pending TOTP enrollment | `id`, `user_id`, `secret`, `recovery_codes` |
| `recovery_codes` | Hashed one-time codes | `id`, `user_id`, `hash`, `used_at` |
| `login_challenges` | Pending 2FA login | `id`, `user_id`, `hash`, `expires_at` |

Notes:

- Booleans are stored as `0/1`.
- JSON columns are stored as text and parsed in the API layer.
- Foreign keys use `ON DELETE CASCADE` for project/collection/run children.
- `requests.meta` is the cached static analysis; regeneration and setup bootstrap rely on it.

---

## 12. API overview

All routes are under `/api` and require the auth cookie unless noted.

| Method & path | Purpose |
| --- | --- |
| `POST /api/auth/register`, `/login`, `/logout` | Session lifecycle (first user is admin) |
| `GET/PATCH /api/auth/me` | Current profile / name & password changes |
| `POST /api/auth/2fa/setup`, `/enable`, `/disable`, `/recovery-codes` | TOTP enrollment/management |
| `POST /api/auth/2fa/verify` | Complete a 2FA login with `{challenge, code}` |
| `GET /api/dashboard` | Counts, trend and recent runs |
| `GET/POST /api/projects` | List / create projects |
| `GET/PATCH/DELETE /api/projects/:id` | Project detail, collections, environments, runs, stats |
| `POST /api/projects/:id/import` | Import a Postman collection (optional environments) |
| `POST /api/projects/:id/import/manual` | Create a collection from manual `requests` + `environment` |
| `POST /api/projects/demo/load` | Create the demo project + environment |
| `POST/PATCH/DELETE /api/projects/:id/environments[/:envId]` | Environment CRUD |
| `POST /api/projects/:id/environments/import` | Import a Postman environment/globals export |
| `GET /api/collections/:id` | Collection, requests, tests, scenarios, runs, trend |
| `POST /api/collections/:id/generate` | Regenerate the suite |
| `PATCH /api/tests/bulk`, `PATCH/DELETE /api/tests/:id` | Toggle/delete tests |
| `PATCH/DELETE /api/scenarios/:id` | Toggle/delete scenarios |
| `GET /api/runs`, `POST /api/runs` | List / start a run (`suite`, `tests`, `scenario`) |
| `GET /api/runs/:id` | Run + results (poll while running) |
| `POST /api/runs/:id/cancel`, `DELETE /api/runs/:id` | Cancel / delete |
| `GET /api/runs/:id/export?format=html\|junit\|json` | Download report |
| `GET/POST/PATCH/DELETE /api/users[/:id]` | Admin-only user management |
| `GET /api/health` | Liveness |

Manual import body:

```json
{
  "name": "Payments checks",
  "requests": [
    {
      "name": "Health",
      "method": "GET",
      "url": "{{baseUrl}}/health",
      "headers": "Accept: application/json",
      "body": null,
      "auth": { "type": "bearer", "token": "{{token}}" }
    }
  ],
  "environment": {
    "mode": "create",
    "name": "Local",
    "values": [
      { "key": "baseUrl", "value": "http://localhost:8080", "enabled": true },
      { "key": "token", "value": "secret", "secret": true, "enabled": true }
    ]
  }
}
```

Use `"environment": { "mode": "existing", "id": "env_..." }` to attach an existing project environment,
or omit `environment` to create the collection without one. The backend also accepts
`testScript` / `preRequestScript` on manual requests, though the UI does not expose them.

The demo API at `/demo-api` (`/health`, `/auth/login`, `/users` CRUD, `/echo`, `/reset`) uses an
in-memory store and exists only for demos.

---

## 13. Security model and limitations

- Auth cookie is httpOnly + SameSite=Lax; `Secure` automatically over HTTPS. Passwords and recovery
  codes are bcrypt hashed. Login is rate limited in memory.
- TOTP secrets are stored in SQLite. Protect the data volume; enable disk encryption if required.
- Environments are stored in plaintext (secrets masked in the UI only). Same volume-protection advice.
- Scripts run in a Node `vm` with a curated `pm` API and a 2-second timeout. **Not a hardened security
  boundary** — only import trusted collections.
- The runner intentionally makes server-side requests to URLs from imported collections. In an
  untrusted multi-tenant deployment, restrict egress at the network level (firewall / proxy allowlist).
- Generation and execution are single-instance and in-process. No distributed queue; no horizontal
  scaling without redesign.
- Reports redact common secret headers/body fields, but review exports before sharing.
- The built-in demo API must not be exposed as a production service.
- No AI/LLM processing and no outbound telemetry.

---

## 14. Operations and troubleshooting

### Health

```bash
curl -fsS http://localhost:8080/api/health
docker inspect pulse --format '{{.State.Health.Status}}'
```

### Common issues

| Symptom | Cause / fix |
| --- | --- |
| `EACCES` opening `/certs/privkey.pem` | Container UID 100 cannot read the key. `chown 100:101` + `chmod 640`. |
| Redirect points to the wrong port | Set `TLS_PUBLIC_PORT` (compose: `PULSE_TLS_PORT`) to the host-facing HTTPS port. |
| Cookie not set behind a proxy | Ensure `X-Forwarded-Proto: https` and `COOKIE_SECURE=auto` (or `true`). |
| Requests fail with unresolved variables | Add the variables to the selected environment; disabled variables are skipped. |
| Login returns `twoFactorRequired` unexpectedly | The account has 2FA enabled; submit a TOTP or recovery code. |
| Run stuck in `running` after a crash | Restart; boot marks orphaned runs as errors. |
| Import rejected | Check method, header format (`Name: value`), body JSON and the 50-endpoint limit. |
| Docker Hub push denied | Run `docker login`, then re-tag/push; see README. |

### Backup

```bash
docker run --rm -v pulse-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/pulse-data.tgz -C /data .
```

---

## 15. Verification evidence

| Check | Result |
| --- | --- |
| Unit tests (`npm test`) | 13/13 passing |
| End-to-end smoke (`server/tests/smoke.mjs`) | 22/22 tests, 98/98 assertions |
| Manual endpoint import | Verified (collection, tests, scenarios, environment) |
| 2FA enrollment / login challenge / disable | Verified in browser |
| Built-in TLS with self-signed cert | Healthy, HTTPS served, HTTP `301` to HTTPS |
| Live container | `pulse` healthy at `http://localhost:8080` |
| Docker Hub | `jarvisbhanu/pulse:latest`, `:1.0.0` published and manifest-verified |

The smoke suite covers: registration, project creation, demo import, collection detail, generated
tests/scenarios, environment import/re-import (disabled and secret values), manual endpoint import,
suite execution, report export, run deletion, and the full 2FA login/recovery flow.

---

## 16. Glossary

| Term | Meaning |
| --- | --- |
| **Request** | A normalized HTTP call (method, URL, headers, body, auth, scripts). |
| **Test** | One executable case with a spec (positive or negative) bound to a request. |
| **Scenario** | An ordered list of requests executed with a shared variable context. |
| **Suite** | All enabled tests + all enabled scenarios for a collection. |
| **Setup bootstrap** | Automatic execution of producer requests to obtain variables a test needs. |
| **Producer / consumer** | A request that sets a variable / a request that uses it. |
| **Meta** | Cached static analysis stored on each request. |
| **Soft assertion** | A recorded failure that does not fail the test (e.g. content type). |
| **SLA** | Maximum acceptable response time (`slaMs`). |
| **TOTP** | Time-based one-time password used for authenticator-app 2FA. |
