require('dotenv').config();

const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const { supabase, authSupabase, pool } = require('./db');
const { asyncHandler, errorHandler, logStructuredError } = require('./middleware/error-handler');
const { auditContext } = require('./middleware/audit-context');
const { apiLimiter } = require('./middleware/rate-limiter');
const { requestLogger } = require('./middleware/logger');
const authRoutes = require('./routes/auth-routes');
const customerRoutes = require('./routes/customer-routes');
const productRoutes = require('./routes/product-routes');
const employeeRoutes = require('./routes/employee-routes');
const userRoutes = require('./routes/user-routes');
const salesRoutes = require('./routes/sales-routes');
const dashboardRoutes = require('./routes/dashboard-routes');
const reportRoutes = require('./routes/report-routes');
const auditLogRoutes = require('./routes/audit-log-routes');
const workspaceRoutes = require('./routes/workspace-routes');

const app = express();
const port = Number.parseInt(process.env.PORT || '3000', 10);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

// Trust reverse proxy (Vercel, Cloudflare, etc.) so express-rate-limit and req.ip accurately reflect client IP
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(requestLogger);
app.use(helmet({
  xContentTypeOptions: true,
  frameguard: { action: 'deny' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  hidePoweredBy: true
}));

const allowedOrigins = new Set(
  (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
);

if (process.env.VERCEL_URL) {
  allowedOrigins.add(`https://${process.env.VERCEL_URL}`);
}
if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
  allowedOrigins.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
}

const teamPreviewPattern = /^https:\/\/baiyogesic-[a-z0-9-]+\.vercel\.app$/;

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin) || teamPreviewPattern.test(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true
}));

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.use('/api', apiLimiter);

app.use('/api', (_req, res, next) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0'
  });
  next();
});

app.use('/api/auth', auditContext, authRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/products', productRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/departments', employeeRoutes.departmentRouter);
app.use('/api/jobs', employeeRoutes.jobRouter);
app.use('/api/users', userRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/audit-logs', auditLogRoutes);
app.use('/api/me', workspaceRoutes);

// 5-second in-memory TTL cache protects database connections under rapid monitoring probes
const HEALTH_CACHE_TTL_MS = 5000;
let healthCache = null;

function getPoolDiagnostics() {
  if (pool && typeof pool.totalCount === 'number') {
    return {
      totalCount: pool.totalCount,
      idleCount: pool.idleCount ?? 0,
      waitingCount: pool.waitingCount ?? 0
    };
  }
  return undefined;
}

function resetHealthCache() {
  healthCache = null;
}

app.get(['/health', '/api/health'], asyncHandler(async (req, res) => {
  const useCache = !process.env.VITEST && process.env.NODE_ENV !== 'test';
  const poolDiagnostics = getPoolDiagnostics();

  if (useCache && healthCache && Date.now() < healthCache.expiresAt) {
    return res.json({
      success: true,
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: Number(process.uptime().toFixed(1)),
      database: {
        connected: true,
        status: 'connected',
        latencyMs: healthCache.latencyMs,
        ...(poolDiagnostics ? { pool: poolDiagnostics } : {})
      },
      data: { status: 'ok' }
    });
  }

  const startTime = process.hrtime.bigint();
  const checks = [
    Promise.resolve()
      .then(() => supabase.from('_health_check').select('*').limit(1))
      .then((result) => {
        const error = result?.error;
        if (error && error.code !== '42P01' && error.code !== 'PGRST205') {
          const err = new Error(error.message || 'Database health check failed');
          err.name = 'DatabaseHealthCheckError';
          err.code = error.code;
          throw err;
        }
      })
  ];

  if (pool && typeof pool.query === 'function') {
    checks.push(pool.query('SELECT 1'));
  }

  let dbError = null;
  try {
    await Promise.all(checks);
  } catch (err) {
    dbError = err;
  }

  const latencyMs = Math.max(0, Math.round(Number(process.hrtime.bigint() - startTime) / 1_000_000));
  const timestamp = new Date().toISOString();
  const uptime = Number(process.uptime().toFixed(1));
  const latestPoolDiagnostics = getPoolDiagnostics();

  if (dbError) {
    healthCache = null;
    logStructuredError(dbError, req, 503, 'The service is temporarily unavailable. Please try again.');
    return res.status(503).json({
      success: false,
      status: 'unhealthy',
      timestamp,
      uptime,
      database: {
        connected: false,
        status: 'disconnected',
        latencyMs,
        ...(latestPoolDiagnostics ? { pool: latestPoolDiagnostics } : {})
      },
      error: {
        message: 'The service is temporarily unavailable. Please try again.',
        statusCode: 503
      }
    });
  }

  healthCache = {
    expiresAt: Date.now() + HEALTH_CACHE_TTL_MS,
    latencyMs
  };

  return res.json({
    success: true,
    status: 'healthy',
    timestamp,
    uptime,
    database: {
      connected: true,
      status: 'connected',
      latencyMs,
      ...(latestPoolDiagnostics ? { pool: latestPoolDiagnostics } : {})
    },
    data: { status: 'ok' }
  });
}));

function isAuthorizedCronRequest(req) {
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  if (!cronSecret) {
    return true;
  }

  const provided = Buffer.from(req.get('authorization') || '');
  const expected = Buffer.from(`Bearer ${cronSecret}`);
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

app.get('/api/keep-alive', asyncHandler(async (req, res) => {
  if (!isAuthorizedCronRequest(req)) {
    return res.status(401).json({
      success: false,
      error: { message: 'Unauthorized', statusCode: 401 }
    });
  }

  // Query a real table so Postgres records activity and does not auto-pause the Supabase project.
  const client = authSupabase || supabase;
  const { error } = await client.from('app_role').select('role_code').limit(1);

  if (error) {
    const databaseError = new Error('Supabase keep-alive query failed');
    databaseError.statusCode = 503;
    throw databaseError;
  }

  res.json({
    success: true,
    data: {
      status: 'ok',
      checkedAt: new Date().toISOString()
    }
  });
}));

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: { message: 'Route not found', statusCode: 404 }
  });
});

app.use(errorHandler);

if (require.main === module) {
  app.listen(port, () => {
    console.log(`HOPE, Inc. API listening on port ${port}`);
  });
}

app.resetHealthCache = resetHealthCache;
app.HEALTH_CACHE_TTL_MS = HEALTH_CACHE_TTL_MS;

module.exports = app;
