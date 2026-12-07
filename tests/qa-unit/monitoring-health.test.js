// tests/qa-unit/monitoring-health.test.js
// QA unit tests verifying production health monitoring contract, structured JSON error logging, and incident runbook ([S3-DSO-03])

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

describe('Issue #125 ([S3-DSO-03]): Production Health Monitoring & Error Alerting Pipeline', () => {
  test('monitoring-and-incident-response.md runbook covers health checks, structured logging, thresholds, and playbooks', () => {
    const docPath = path.join(ROOT, 'docs', 'security', 'monitoring-and-incident-response.md');
    expect(fs.existsSync(docPath)).toBe(true);

    const content = fs.readFileSync(docPath, 'utf8');
    expect(content).toContain('/health');
    expect(content).toContain('/api/health');
    expect(content).toContain('HEALTH_CACHE_TTL_MS = 5000');
    expect(content).toContain('timestamp');
    expect(content).toContain('method');
    expect(content).toContain('path');
    expect(content).toContain('statusCode');
    expect(content).toContain('errorName');
    expect(content).toContain('errorMessage');
    expect(content).toContain('NODE_ENV === \'production\'');
    expect(content).toContain('Alert Thresholds');
    expect(content).toContain('Synthetic Uptime Monitoring');
    expect(content).toContain('Escalation');
    expect(content).toContain('Incident Response Playbooks');
  });

  test('middleware/error-handler.js emits structured JSON logs and suppresses err.stack in production', () => {
    const { buildStructuredErrorLog, logStructuredError } = require('../../middleware/error-handler');

    const prevNodeEnv = process.env.NODE_ENV;
    const prevVitest = process.env.VITEST;
    process.env.NODE_ENV = 'production';
    delete process.env.VITEST;

    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const err = new RangeError('Pool connection failed');
      err.statusCode = 503;

      const req = {
        method: 'GET',
        originalUrl: '/api/health?secret=topsecret',
        ip: '198.51.100.10',
        headers: {},
        user: { email: 'ops@hope.inc' }
      };

      const built = buildStructuredErrorLog(err, req, 503, 'Unavailable');
      expect(built.stack).toBeUndefined();
      expect(built).toMatchObject({
        level: 'error',
        method: 'GET',
        path: '/api/health?secret=%5BREDACTED%5D',
        statusCode: 503,
        errorName: 'RangeError',
        errorMessage: 'Pool connection failed',
        ip: '198.51.100.10',
        user: 'ops@hope.inc'
      });

      logStructuredError(err, req, 503, 'Unavailable');
      expect(errSpy).toHaveBeenCalledTimes(1);
      const parsed = JSON.parse(errSpy.mock.calls[0][0]);
      expect(parsed.errorName).toBe('RangeError');
      expect(parsed.stack).toBeUndefined();
    } finally {
      errSpy.mockRestore();
      process.env.NODE_ENV = prevNodeEnv;
      if (prevVitest !== undefined) {
        process.env.VITEST = prevVitest;
      }
    }
  });

  test('server.js and rate-limiter.js enforce 5s TTL health check, pool diagnostics, structured error logging, and limiter exemption', () => {
    const serverSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    const rateLimiterSrc = fs.readFileSync(path.join(ROOT, 'middleware', 'rate-limiter.js'), 'utf8');

    expect(serverSrc).toContain('HEALTH_CACHE_TTL_MS = 5000');
    expect(serverSrc).toContain("['/health', '/api/health']");
    expect(serverSrc).toContain("pool.query('SELECT 1')");
    expect(serverSrc).toContain('totalCount');
    expect(serverSrc).toContain('idleCount');
    expect(serverSrc).toContain('waitingCount');
    expect(serverSrc).toContain('logStructuredError');

    expect(rateLimiterSrc).toContain("req.path === '/health'");
    expect(rateLimiterSrc).toContain("req.path === '/api/health'");
  });
});
