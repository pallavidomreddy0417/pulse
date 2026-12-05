import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import authRoutes from './routes/auth.routes.js';
import usersRoutes from './routes/users.routes.js';
import projectsRoutes from './routes/projects.routes.js';
import collectionsRoutes from './routes/collections.routes.js';
import testsRoutes from './routes/tests.routes.js';
import scenariosRoutes from './routes/scenarios.routes.js';
import runsRoutes from './routes/runs.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import demoRoutes from './routes/demo.routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '25mb' }));
  app.use(cookieParser());

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      service: 'api-automation-portal',
      version: '1.0.0',
      time: new Date().toISOString(),
      demo_api: '/demo-api',
    });
  });

  app.use('/demo-api', demoRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/projects', projectsRoutes);
  app.use('/api/collections', collectionsRoutes);
  app.use('/api/tests', testsRoutes);
  app.use('/api/scenarios', scenariosRoutes);
  app.use('/api/runs', runsRoutes);

  app.use('/api', (req, res) => {
    res.status(404).json({ error: `Unknown API route: ${req.method} ${req.originalUrl}` });
  });

  if (fs.existsSync(config.webDist)) {
    app.use(
      express.static(config.webDist, {
        index: false,
        maxAge: config.nodeEnv === 'production' ? '1h' : 0,
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-store');
        },
      })
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' || !req.accepts('html')) return next();
      return res.sendFile(path.join(config.webDist, 'index.html'));
    });
  } else {
    app.get('/', (req, res) => {
      res
        .status(200)
        .type('html')
        .send(
          '<h1>API Automation Portal</h1><p>The frontend has not been built yet. Run <code>npm run build</code> or use the Vite dev server on port 5173.</p>'
        );
    });
  }

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (error?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body is too large (limit 25 MB)' });
    }
    if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
      return res.status(400).json({ error: 'Invalid JSON body' });
    }
    const status = Number(error?.status) || 500;
    if (status >= 500) console.error('[api error]', error);
    return res.status(status).json({
      error: error?.message || 'Internal server error',
      ...(error?.details ? { details: error.details } : {}),
    });
  });

  return app;
}
