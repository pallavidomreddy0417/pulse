# Pulse — API Automation Portal

Pulse is a self-hosted web portal that turns Postman collections into an executable API test suite.
Sign in, import a collection, and Pulse parses every request, script and variable — then generates
contract checks, negative cases and dependency-aware scenarios, runs them against any environment,
and produces dashboards and shareable reports.

Everything runs in one container with an embedded SQLite database. No external services, no
telemetry, no SaaS dependency.

---

## Highlights

- **Postman import** — collection v2.0/v2.1 JSON, including folders, collection/request auth, raw,
  url-encoded, form-data and GraphQL bodies, collection variables and `pm.*` test scripts.
  **Environment and globals exports** (`*.postman_environment.json`) are detected automatically and
  can be dropped together with the collection; keys, values, `enabled` flags and `secret` types are
  preserved, and re-importing the same name refreshes that environment.
- **Manual endpoint entry** — the import dialog has a **Manual endpoint** tab: enter a method, URL,
  headers, raw body, auth and environment variables directly, with no Postman JSON. Use
  `{{variable}}` placeholders exactly like in Postman; the same test/scenario generator runs on both
  input types. Multiple endpoints can be added to one manual collection.
- **Automatic test generation**
  - one happy-path/contract test per request (status, latency SLA, JSON validity, inferred fields)
  - `pm.test`, `pm.expect`, `pm.response.*`, legacy `tests[]` and `postman.*` script execution through
    a sandboxed shim
  - negative cases: missing required body field, malformed JSON, missing credentials
- **Scenario generation** — requests are linked by variable dependencies (produced by scripts or
  response fields) and topologically ordered. Folder groups become additional flows. Variables and
  extracted response values flow between steps; setup requests run automatically when a standalone
  test needs a token or id.
- **Runs** — whole suite, selected tests, or a single scenario. Live progress, cancellation,
  stop-on-failure, per-result assertions, request/response capture and console output.
- **Reports** — pass-rate trends per project/collection, run history, and export as
  - styled standalone **HTML**
  - **JUnit XML** for CI
  - raw **JSON** with full payloads
- **Workspace** — cookie-based JWT auth, admin/member roles, user management, password resets,
  per-project generation settings and environments.
- **2FA & TLS** — optional per-user TOTP authenticator login (QR setup plus one-time recovery codes)
  and optional built-in HTTPS with HTTP→HTTPS redirect, or reverse-proxy TLS.
- **Built-in demo** — a sandbox API at `/demo-api` plus a demo collection, so the full flow works
  offline immediately after install.

---

## Quick start (Docker)

### From the published image

Published tags: `latest` and `1.0.0`.

```bash
docker pull jarvisbhanu/pulse:latest
docker run -d --name pulse \
  -p 8080:8080 \
  -v pulse-data:/data \
  -e JWT_SECRET="$(openssl rand -hex 48)" \
  jarvisbhanu/pulse:latest
```

Open <http://localhost:8080>.

### From source

```bash
git clone <this-repo> pulse
cd pulse
cp .env.example .env        # optional: set JWT_SECRET and admin credentials
docker compose up -d --build
```

Open <http://localhost:8080>.

- The **first registered account becomes the workspace admin**.
- Alternatively set `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env` to create an admin on first boot. In
  that case you can also set `ALLOW_REGISTRATION=false` after your team signs up.
- Click **Load demo project** on the dashboard to import a ready-to-run example and execute it
  against the built-in demo API.

The SQLite database and generated JWT secret live in the `pulse-data` named volume. Back it up with:

```bash
docker run --rm -v pulse_pulse-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/pulse-data.tgz -C /data .
```

Production notes:

- Use HTTPS. Either enable **built-in TLS** (below) or put the container behind Caddy/Traefik/nginx.
  Cookies are marked `Secure` automatically when the request is HTTPS (or when the proxy sends
  `X-Forwarded-Proto: https`). Force it with `COOKIE_SECURE=true`.
- Generate a strong `JWT_SECRET` (`openssl rand -hex 48`) and keep it stable across restarts.
- Enable 2FA from **Settings → Two-factor authentication** for each account that needs it.
- The portal stores API credentials in its database. Restrict access to the host and volume.

---

## HTTPS / SSL

### Option 1 — built-in TLS

Put a certificate and key in `./certs`, then set the paths in `.env`:

```bash
mkdir -p certs
cp /path/to/fullchain.pem certs/fullchain.pem
cp /path/to/privkey.pem   certs/privkey.pem
# The container runs as UID 100; make the files readable by it.
sudo chown 100:101 certs/fullchain.pem certs/privkey.pem
sudo chmod 640 certs/fullchain.pem certs/privkey.pem
```

```dotenv
TLS_CERT=/certs/fullchain.pem
TLS_KEY=/certs/privkey.pem
PULSE_TLS_PORT=443
HTTPS_REDIRECT=true
COOKIE_SECURE=auto
```

```bash
docker compose up -d --build
```

Node then serves HTTPS directly on port 443, redirects port 8080 to HTTPS, and the health check
still works through port 8080. Set `HTTPS_REDIRECT=false` if you only want HTTPS plus a health
endpoint on 8080. For a public server, use a Let's Encrypt certificate or terminate TLS at a proxy.

### Option 2 — reverse proxy

Keep the container on HTTP and terminate TLS in front of it. Examples:

**Caddy**

```caddyfile
pulse.example.com {
  reverse_proxy localhost:8080
}
```

**nginx**

```nginx
server {
  listen 443 ssl http2;
  server_name pulse.example.com;

  ssl_certificate     /etc/letsencrypt/live/pulse.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/pulse.example.com/privkey.pem;

  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }
}
```

**Traefik** (labels on the `pulse` service)

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.pulse.rule=Host(`pulse.example.com`)"
  - "traefik.http.routers.pulse.entrypoints=websecure"
  - "traefik.http.routers.pulse.tls.certresolver=letsencrypt"
  - "traefik.http.services.pulse.loadbalancer.server.port=8080"
```

Set `COOKIE_SECURE=true` when the proxy terminates TLS.

---

## Local development

Requirements: **Node.js ≥ 22.13** (for `node:sqlite`). Docker is only needed for packaging.

```bash
npm install
npm run dev          # API on :8080 + Vite on :5173
```

Open <http://localhost:5173>. Vite proxies `/api` and `/demo-api` to the backend.

Other scripts:

```bash
npm run build        # build the SPA into web/dist
npm start            # serve API + built SPA on :8080 (NODE_ENV=production recommended)
npm test             # parser/generator/script-shim unit tests
node server/tests/smoke.mjs   # end-to-end smoke against a running server on :8080
```

The smoke test registers a user, loads the demo project, runs the generated suite, checks exports
and toggles a test. It expects a clean-ish database but is safe to re-run.

---

## How generation works

1. **Parse** — `server/src/postman/parser.js` flattens the collection tree, normalizes URLs, headers,
   bodies and auth, and statically analyzes:
   - variables consumed (`{{token}}` in URL/headers/body/auth)
   - variables produced (`pm.collectionVariables.set("id", json.id)` and similar)
   - expected status codes (`pm.response.to.have.status(201)`)
   - asserted JSON fields (`pm.expect(json.email)…`)
   - risk flags: destructive verbs, JSON payloads
2. **Generate** — `server/src/postman/generator.js` emits:
   - a positive/contract test per request: expected status, response-time SLA, JSON validity,
     inferred required fields and the original script
   - optional negatives depending on project settings
   - scenarios from a dependency graph plus folder grouping
3. **Execute** — `server/src/engine/runner.js` runs tests/scenarios sequentially, interpolates
   variables (including `{{$randomInt}}`, `{{$guid}}`, `{{$timestamp}}`…), executes scripts in a
   `vm` sandbox with a 2-second time limit, extracts response values defined by scripts, persists
   each result as it completes and streams summary progress to the UI.
4. **Report** — results are stored as JSON and rendered on demand by
   `server/src/engine/export.js`.

Per-project generation settings (editable in the UI):

| Setting | Default | Effect |
| --- | --- | --- |
| `slaMs` | `5000` | Latency assertion threshold for generated tests |
| `autoNegative` | `true` | Master switch for negative cases |
| `negativeMissingField` | `true` | Remove a required JSON body field |
| `negativeInvalidJson` | `true` | Send malformed JSON |
| `negativeNoAuth` | `true` | Strip credentials from authenticated requests |
| `duplicateAsPass` | `true` | Treat a 400/409/422 "already exists" reply to a POST/PUT/PATCH as an expected duplicate (pass) |

Regenerating a collection preserves enabled/disabled toggles for tests whose generated names match.

Generation is **deterministic and fully local** — there is no AI/LLM and no external service involved.
For a worked single-endpoint example (exact tests, assertions and scenario produced), the full
architecture, data model, deployment and operations guide, see **[docs/SOLUTION.md](docs/SOLUTION.md)**.

---

## Using the portal

1. **Create a project** (or load the demo).
2. **Add endpoints** — open **Add endpoints** on the project page:
   - **Postman JSON** — drag a collection JSON into the dialog. Drop its environment export into the
     same dialog (or paste either JSON) to import both at once; the file type is detected
     automatically. Environments can also be imported later from **Environments → Import**.
   - **Manual endpoint** — enter the method, URL, headers, body and auth directly. Choose a new or
     existing environment and add `key/value` variables; `{{key}}` placeholders are substituted at
     run time. Add more endpoints to build a multi-step flow.
3. Open the collection:
   - **Tests** — filter by category, enable/disable, run one, run selected, bulk toggle.
   - **Scenarios** — inspect the step chain, toggle or run a flow.
   - **Requests** — inspect the parsed request, auth, body and original test script.
   - **Runs** — history for this collection.
4. Pick an **environment** before running; the default is preselected.
5. Follow the run live, then export HTML/JUnit/JSON.

**Environments** are key/value lists scoped to a project. Values override collection variables at
run time. Disabled entries are kept but not applied. Mark entries as `secret` to mask them in the
editor; they are still stored in the database (encryption at rest is left to the host/volume). The
first environment in a project becomes the default automatically. Importing a Postman export with
an existing name replaces that environment's values, so re-importing an updated file is safe.

---

## Configuration

Environment variables (see `.env.example`):

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8080` | HTTP port |
| `DATA_DIR` | `./data` (`/data` in Docker) | SQLite database + generated JWT secret |
| `DB_PATH` | `$DATA_DIR/portal.db` | Override the database file |
| `JWT_SECRET` | generated & persisted | Signing secret for auth cookies |
| `JWT_EXPIRES_IN` | `7d` | Token lifetime |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | — | Optional bootstrap admin |
| `ALLOW_REGISTRATION` | `true` | Set `false` to close self-service signup |
| `COOKIE_SECURE` | `auto` | `auto` (HTTPS only), `true`, or `false` |
| `TLS_CERT` / `TLS_KEY` | — | Certificate/key paths inside the container; enables built-in HTTPS |
| `TLS_PORT` | `443` | HTTPS listen port in the container |
| `TLS_PUBLIC_PORT` | `TLS_PORT` | Host-facing HTTPS port used in the redirect URL (compose sets it from `PULSE_TLS_PORT`) |
| `HTTPS_REDIRECT` | `true` | Redirect `PORT` (8080) to HTTPS; `false` keeps a health-only HTTP endpoint |
| `PULSE_TLS_PORT` | `443` | Host port mapped to the container HTTPS port in compose |
| `TLS_DIR` | `./certs` | Host directory mounted read-only at `/certs` in compose |
| `TWO_FACTOR_ISSUER` | `Pulse` | Issuer name shown in authenticator apps |
| `REQUEST_TIMEOUT_MS` | `30000` | Per-request timeout |
| `MAX_RESPONSE_BYTES` | `1000000` | Response capture limit |
| `PULSE_PORT` | `8080` | Host port for docker compose |

---

## API overview

All API routes are under `/api` and require the auth cookie unless noted.

| Method & path | Purpose |
| --- | --- |
| `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout` | Session lifecycle (first user is admin) |
| `GET/PATCH /api/auth/me` | Current profile / name & password changes |
| `POST /api/auth/2fa/setup`, `/2fa/enable`, `/2fa/disable`, `/2fa/recovery-codes` | TOTP enrollment/management (cookie required) |
| `POST /api/auth/2fa/verify` | Complete a 2FA login with `{challenge, code}` |
| `GET /api/dashboard` | Aggregated counts, trend and recent runs |
| `GET/POST /api/projects` | List / create projects |
| `GET/PATCH/DELETE /api/projects/:id` | Project detail (collections, environments, runs, stats) |
| `POST /api/projects/:id/import` | Import a Postman collection JSON (optionally `environment`/`environments` in the same request) |
| `POST /api/projects/:id/import/manual` | Create a collection from manually supplied `requests` and `environment` |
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

Manual import request body:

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

Use `"environment": { "mode": "existing", "id": "env_..." }` to attach an environment that
already belongs to the project, or omit `environment` to create the collection without one.

The built-in demo API lives at `/demo-api` (`/auth/login`, `/users` CRUD, `/echo`, `/reset`,
`/health`) with an in-memory store. It exists for demos; do not expose it as a real service.

---

## Project layout

```
.
├── Dockerfile               multi-stage build (SPA + runtime)
├── docker-compose.yml       single service + named volume
├── package.json             npm workspaces + scripts
├── server/
│   ├── src/
│   │   ├── app.js           Express app, SPA fallback, error handling
│   │   ├── index.js         boot, stale-run recovery, graceful shutdown
│   │   ├── auth.js          JWT cookie, bcrypt, rate limit, roles
│   │   ├── db.js            schema + node:sqlite helpers
│   │   ├── engine/          HTTP client, pm shim, runner, exports
│   │   ├── postman/         parser, generator, environment parser, import service
│   │   ├── routes/          REST endpoints
│   │   └── seed/            demo collection
│   └── tests/               unit tests + smoke script
└── web/
    ├── src/
    │   ├── components/      layout, tables, charts, modals, UI kit
    │   ├── pages/           dashboard, projects, collection, runs, admin, settings
    │   ├── state/           auth + toast contexts
    │   └── lib/             API client and formatters
    └── vite.config.js
```

---

## Security model & limitations

- Auth uses an httpOnly, SameSite=Lax JWT cookie. Passwords and TOTP recovery codes are bcrypt hashed.
  Login attempts are rate limited in memory. TOTP secrets are stored in the database; protect the
  volume accordingly. When TLS is enabled the cookie is `Secure` automatically.
- Scripts execute in a Node `vm` context with a curated `pm`/`postman` API and a 2-second timeout.
  This is a convenience sandbox, **not** a hardened security boundary — only import collections you
  trust.
- The runner intentionally performs server-side HTTP requests to URLs from imported collections. In
  an untrusted multi-tenant deployment, restrict egress at the network level.
- Environments are stored in plaintext in SQLite (secrets are masked in the UI only). Use disk/volume
  encryption if required.
- Runs execute in-process. The design targets a single instance; horizontal scaling would need a
  shared queue. On boot, runs left `queued`/`running` are marked as errors.
- Registration is open until you set `ALLOW_REGISTRATION=false` or create users from the admin page.

## License

MIT — use it, self-host it, adapt it.
