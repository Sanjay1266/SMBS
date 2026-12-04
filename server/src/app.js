const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const { requireAuth } = require('./auth');
const { isSupabaseStorageConfigured } = require('./supabaseStorage');
const { createRealtimeHub } = require('./realtime');
const { createAuthRouter } = require('./routes/authRoutes');
const { createProductRouter } = require('./routes/productRoutes');
const { createCustomerRouter } = require('./routes/customerRoutes');
const { createSalesRouter } = require('./routes/salesRoutes');
const { createDashboardRouter } = require('./routes/dashboardRoutes');

function resolveCorsOrigin() {
  const raw = String(process.env.CORS_ORIGINS || '').trim();
  if (!raw) return true;
  const allowed = new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  return (origin, callback) => {
    // Allow non-browser tools (no Origin) and explicitly configured frontend domains.
    if (!origin || allowed.has(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`Origin ${origin} not allowed by CORS_ORIGINS`));
  };
}

function createApp(db) {
  const app = express();
  const realtime = createRealtimeHub(db);
  app.locals.realtime = realtime;

  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: resolveCorsOrigin(),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '8mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'smbs-agro-shop',
      database: db.dialect,
      storage: isSupabaseStorageConfigured(),
      realtime: realtime.getStatus(),
    });
  });

  app.use('/api', createAuthRouter(db));

  // Protect all shop operations behind admin authentication.
  const auth = requireAuth(db);
  app.get('/api/realtime/stream', auth, realtime.sseHandler);
  app.use('/api', auth, realtime.apiMutationNotifier);
  app.use('/api', auth, createProductRouter(db));
  app.use('/api', auth, createCustomerRouter(db));
  app.use('/api', auth, createSalesRouter(db));
  app.use('/api', auth, createDashboardRouter(db));

  // Serve built frontend when running in production / single-process mode.
  const distDir = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use((err, _req, res, _next) => {
    console.error('[SMBS API Error]', err);
    res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
  });

  return app;
}

module.exports = { createApp };
