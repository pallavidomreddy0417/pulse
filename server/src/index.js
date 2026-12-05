import fs from 'node:fs';
import https from 'node:https';
import http from 'node:http';
import { config } from './config.js';
import { initDb, closeDb, run } from './db.js';
import { seedAdmin } from './auth.js';
import { createApp } from './app.js';
import { nowIso } from './utils.js';

initDb();
seedAdmin();

run("UPDATE runs SET status = 'error', error = 'Server restarted before this run finished', finished_at = ? WHERE status IN ('queued', 'running')", [
  nowIso(),
]);

const app = createApp();
const servers = [];

if (config.tlsCert && config.tlsKey) {
  const key = fs.readFileSync(config.tlsKey);
  const cert = fs.readFileSync(config.tlsCert);
  const httpsServer = https.createServer({ key, cert }, app);
  servers.push(httpsServer);

  httpsServer.listen(config.tlsPort, () => {
    console.log(`API Automation Portal listening on https://localhost:${config.tlsPort}`);
    console.log(`Environment: ${config.nodeEnv} · data directory: ${config.dataDir}`);
    console.log(`TLS certificate: ${config.tlsCert}`);
    if (!config.adminEmail) {
      console.log('No ADMIN_EMAIL configured: the first registered account becomes the workspace admin.');
    }
  });

  // Keep the plain HTTP port alive for health checks and optional redirection.
  const httpServer = http.createServer((req, res) => {
    if (!config.httpsRedirect) {
      if (req.url === '/api/health') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, service: 'api-automation-portal', time: nowIso() }));
      }
      res.writeHead(404);
      return res.end();
    }
    const host = String(req.headers.host || '').split(':')[0];
    const port = config.tlsPublicPort === 443 ? '' : `:${config.tlsPublicPort}`;
    res.writeHead(301, { Location: `https://${host}${port}${req.url || '/'}` });
    return res.end();
  });
  servers.push(httpServer);
  httpServer.listen(config.port, () => {
    console.log(
      config.httpsRedirect
        ? `HTTP → HTTPS redirect listening on port ${config.port}`
        : `HTTP health endpoint listening on port ${config.port}`
    );
  });
} else {
  const server = app.listen(config.port, () => {
    console.log(`API Automation Portal listening on http://localhost:${config.port}`);
    console.log(`Environment: ${config.nodeEnv} · data directory: ${config.dataDir}`);
    if (!config.adminEmail) {
      console.log('No ADMIN_EMAIL configured: the first registered account becomes the workspace admin.');
    }
  });
  servers.push(server);
}

function shutdown(signal) {
  console.log(`\n${signal} received, shutting down…`);
  let remaining = servers.length;
  if (!remaining) {
    closeDb();
    process.exit(0);
  }
  for (const server of servers) {
    server.close(() => {
      remaining -= 1;
      if (remaining === 0) {
        closeDb();
        process.exit(0);
      }
    });
  }
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
