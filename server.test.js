// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest';
import request from 'supertest';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-minimum-32-characters-required-for-ci';

let healthResult = { error: null };
let healthProbeCalls = 0;
let queriedTables = [];

require.cache[require.resolve('./db')] = {
  id: require.resolve('./db'),
  filename: require.resolve('./db'),
  loaded: true,
  exports: {
    requirePool: () => ({ query: vi.fn(), connect: vi.fn() }),
    supabase: {
      from: (table) => {
        queriedTables.push(table);
        return {
          select: () => ({
            limit: async () => {
              healthProbeCalls += 1;
              if (healthResult instanceof Error) {
                throw healthResult;
              }
              return healthResult;
            }
          })
        };
      }
    }
  }
};

const app = require('./server');

describe('server.js Express scaffold ([S1-DEV-01], [S3-DSO-03])', () => {
  beforeEach(() => {
    healthResult = { error: null };
    healthProbeCalls = 0;
    queriedTables = [];
    delete process.env.CRON_SECRET;
    app.resetHealthCache();
  });

  test('GET /health and /api/health return 200 with structured health diagnostics', async () => {
    for (const err of [null, { code: '42P01' }, { code: 'PGRST205' }]) {
      healthResult = { error: err };
      for (const path of ['/health', '/api/health']) {
        const res = await request(app).get(path);
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.status).toBe('healthy');
        expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
        expect(typeof res.body.uptime).toBe('number');
        expect(res.body.uptime).toBeGreaterThanOrEqual(0);
        expect(res.body.database).toEqual({
          connected: true,
          status: 'connected',
          latencyMs: expect.any(Number)
        });
        expect(res.body.database.latencyMs).toBeGreaterThanOrEqual(0);
        expect(res.body.database.latencyMs).toBeLessThan(50);
        expect(res.body.data).toEqual({ status: 'ok' });
      }
    }
  });

  test('GET /health returns 503 with disconnected status when database check returns an unexpected error', async () => {
    healthResult = { error: { code: '08006', message: 'connection refused' } };
    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.status).toBe('unhealthy');
    expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
    expect(typeof res.body.uptime).toBe('number');
    expect(res.body.database).toEqual({
      connected: false,
      status: 'disconnected',
      latencyMs: expect.any(Number)
    });
    expect(res.body.error).toEqual({
      message: 'The service is temporarily unavailable. Please try again.',
      statusCode: 503
    });
    expect(JSON.stringify(res.body)).not.toContain('connection refused');
    expect(res.body.error.stack).toBeUndefined();
  });

  test('GET /api/health returns 503 without leaking stack traces when database probe rejects', async () => {
    healthResult = new Error('ECONNREFUSED 10.0.0.5:5432');
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.status).toBe('unhealthy');
    expect(res.body.database).toEqual({
      connected: false,
      status: 'disconnected',
      latencyMs: expect.any(Number)
    });
    expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
    expect(res.body.stack).toBeUndefined();
    expect(res.body.error.stack).toBeUndefined();
  });

  test('GET /api/health caches healthy database check for 5 seconds outside test mode', async () => {
    const prevVitest = process.env.VITEST;
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.VITEST = '';
    process.env.NODE_ENV = 'production';
    app.resetHealthCache();

    try {
      const first = await request(app).get('/api/health');
      const second = await request(app).get('/api/health');

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(first.body.status).toBe('healthy');
      expect(second.body.status).toBe('healthy');
      expect(healthProbeCalls).toBe(1);
    } finally {
      if (prevVitest === undefined) {
        delete process.env.VITEST;
      } else {
        process.env.VITEST = prevVitest;
      }
      if (prevNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = prevNodeEnv;
      }
      app.resetHealthCache();
    }
  });

  test('GET /api/health queries PG pool and reports pool diagnostics when pool is configured', async () => {
    const dbPath = require.resolve('./db');
    const serverPath = require.resolve('./server');
    const prevDbExports = require.cache[dbPath].exports;
    const prevServerCache = require.cache[serverPath];

    const mockPoolQuery = vi.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] });
    const mockPool = {
      totalCount: 2,
      idleCount: 1,
      waitingCount: 0,
      query: mockPoolQuery,
      connect: vi.fn()
    };

    try {
      require.cache[dbPath].exports = {
        ...prevDbExports,
        pool: mockPool,
        requirePool: () => mockPool
      };
      delete require.cache[serverPath];

      const isolatedApp = require('./server');
      isolatedApp.resetHealthCache();

      const okRes = await request(isolatedApp).get('/api/health');
      expect(okRes.status).toBe(200);
      expect(okRes.body.success).toBe(true);
      expect(okRes.body.status).toBe('healthy');
      expect(mockPoolQuery).toHaveBeenCalledWith('SELECT 1');
      expect(okRes.body.database).toMatchObject({
        connected: true,
        status: 'connected',
        pool: {
          totalCount: 2,
          idleCount: 1,
          waitingCount: 0
        }
      });
      expect(typeof okRes.body.database.latencyMs).toBe('number');

      mockPoolQuery.mockRejectedValueOnce(new Error('PG pool timeout'));
      const failRes = await request(isolatedApp).get('/api/health');
      expect(failRes.status).toBe(503);
      expect(failRes.body.success).toBe(false);
      expect(failRes.body.status).toBe('unhealthy');
      expect(failRes.body.database).toMatchObject({
        connected: false,
        status: 'disconnected'
      });
      expect(JSON.stringify(failRes.body)).not.toContain('PG pool timeout');
    } finally {
      require.cache[dbPath].exports = prevDbExports;
      if (prevServerCache) {
        require.cache[serverPath] = prevServerCache;
      } else {
        delete require.cache[serverPath];
      }
    }
  });

  test('returns standardized 404 JSON error for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: { message: 'Route not found', statusCode: 404 }
    });
  });

  test('mounts core ERP API routers behind authentication middleware', async () => {
    const protectedEndpoints = [
      '/api/customers',
      '/api/products',
      '/api/employees',
      '/api/departments',
      '/api/jobs',
      '/api/users',
      '/api/sales',
      '/api/dashboard/stats',
      '/api/reports/top-customers',
      '/api/audit-logs',
      '/api/me/preferences'
    ];

    for (const endpoint of protectedEndpoints) {
      const res = await request(app).get(endpoint);
      expect(res.status).toBe(401);
      expect(res.headers['cache-control']).toContain('no-store');
    }
  });

  test('allows team Vercel preview CORS origin and blocks untrusted origins', async () => {
    const previewRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://baiyogesic-preview123.vercel.app');
    expect(previewRes.headers['access-control-allow-origin']).toBe('https://baiyogesic-preview123.vercel.app');

    const blockedRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://untrusted-origin.example.com');
    expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('GET /api/keep-alive queries app_role and returns 200', async () => {
    const res = await request(app).get('/api/keep-alive');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.checkedAt).toEqual(expect.any(String));
    expect(queriedTables).toEqual(['app_role']);
  });

  test('GET /api/keep-alive returns 503 when Supabase query fails', async () => {
    healthResult = { error: { code: '08006', message: 'connection refused' } };
    const res = await request(app).get('/api/keep-alive');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
  });

  test('GET /api/keep-alive enforces CRON_SECRET when configured', async () => {
    process.env.CRON_SECRET = 'test-cron-secret';

    const unauthorizedRes = await request(app).get('/api/keep-alive');
    expect(unauthorizedRes.status).toBe(401);
    expect(queriedTables).toEqual([]);

    const authorizedRes = await request(app)
      .get('/api/keep-alive')
      .set('Authorization', 'Bearer test-cron-secret');
    expect(authorizedRes.status).toBe(200);
    expect(queriedTables).toEqual(['app_role']);
  });
});
