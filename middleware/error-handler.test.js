// @vitest-environment node
import { describe, expect, test, vi } from 'vitest';
const { asyncHandler, errorHandler } = require('./error-handler');

function createRes(headersSent = false) {
  return {
    headersSent,
    statusCode: 200,
    payload: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.payload = body; return this; },
  };
}

describe('middleware/error-handler ([S3-DSO-05])', () => {
  test('masks 5xx internal errors and omits internal stack traces from responses', () => {
    const err = new Error('SELECT password_hash FROM public.app_user failed');
    err.statusCode = 500;
    const res = createRes();
    const next = vi.fn();

    errorHandler(err, { method: 'GET', originalUrl: '/api/employees' }, res, next);

    expect(res.statusCode).toBe(500);
    expect(res.payload).toEqual({
      success: false,
      error: {
        message: 'The service is temporarily unavailable. Please try again.',
        statusCode: 500,
      },
    });
    expect(next).not.toHaveBeenCalled();
  });

  test('sanitizes sensitive HR PII and auth fields inside err.details via logger.sanitize', () => {
    const err = new Error('Validation failed');
    err.statusCode = 400;
    err.apiMessage = 'Invalid employee payload';
    err.details = {
      empno: '00001',
      Salary: 95000,
      BirthDate: '1991-02-03',
      password_hash: 'hash-secret',
      nested: { TOKEN: 'secret-jwt' },
    };
    const res = createRes();

    errorHandler(err, { method: 'POST', originalUrl: '/api/employees' }, res, vi.fn());

    expect(res.statusCode).toBe(400);
    expect(res.payload.error.message).toBe('Invalid employee payload');
    expect(res.payload.error.details).toEqual({
      empno: '00001',
      Salary: '[REDACTED]',
      BirthDate: '[REDACTED]',
      password_hash: '[REDACTED]',
      nested: { TOKEN: '[REDACTED]' },
    });
  });

  test('delegates to Express default handler when headers were already sent', () => {
    const err = new Error('Stream interrupted');
    const res = createRes(true);
    const next = vi.fn();

    errorHandler(err, {}, res, next);
    expect(next).toHaveBeenCalledWith(err);
    expect(res.payload).toBeNull();
  });

  test('asyncHandler forwards rejected promises to next', async () => {
    const boom = new Error('DB timeout');
    const wrapped = asyncHandler(async () => { throw boom; });
    const next = vi.fn();

    await wrapped({}, {}, next);
    expect(next).toHaveBeenCalledWith(boom);
  });

  test('logs structured JSON for 5xx errors in production without stack traces in logs or HTTP response', () => {
    const prevVitest = process.env.VITEST;
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.VITEST = '';
    process.env.NODE_ENV = 'production';

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const err = new TypeError('Database connection pool exhausted');
      err.statusCode = 500;
      err.details = { salary: 100000 };
      const req = {
        method: 'GET',
        originalUrl: '/api/employees?token=secretValue',
        ip: '203.0.113.5',
        headers: {},
        user: { email: 'admin@hope.inc' }
      };
      const res = createRes();

      errorHandler(err, req, res, vi.fn());

      expect(res.statusCode).toBe(500);
      expect(res.payload).toEqual({
        success: false,
        error: {
          message: 'The service is temporarily unavailable. Please try again.',
          statusCode: 500
        }
      });
      expect(res.payload.error.stack).toBeUndefined();
      expect(res.payload.error.details).toBeUndefined();

      expect(errorSpy).toHaveBeenCalledTimes(1);
      const parsed = JSON.parse(errorSpy.mock.calls[0][0]);
      expect(parsed).toMatchObject({
        level: 'error',
        method: 'GET',
        path: '/api/employees?token=%5BREDACTED%5D',
        statusCode: 500,
        errorName: 'TypeError',
        errorMessage: 'Database connection pool exhausted',
        ip: '203.0.113.5',
        user: 'admin@hope.inc'
      });
      expect(Number.isNaN(Date.parse(parsed.timestamp))).toBe(false);
      expect(parsed.stack).toBeUndefined();
    } finally {
      errorSpy.mockRestore();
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
    }
  });

  test('logs structured JSON for 4xx warnings with redacted query params and sanitized details', () => {
    const prevVitest = process.env.VITEST;
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.VITEST = '';
    process.env.NODE_ENV = 'production';

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      const err = new Error('Validation failed');
      err.statusCode = 400;
      err.details = { password: 'secret', empno: '00001' };
      const req = {
        method: 'POST',
        originalUrl: '/api/auth/reset-password?token=resetSecret123',
        user: { sub: '12345678-aaaa-bbbb-cccc-1234567890ab' }
      };
      const res = createRes();

      errorHandler(err, req, res, vi.fn());

      expect(res.statusCode).toBe(400);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const parsed = JSON.parse(warnSpy.mock.calls[0][0]);
      expect(parsed).toMatchObject({
        level: 'warn',
        method: 'POST',
        path: '/api/auth/reset-password?token=%5BREDACTED%5D',
        statusCode: 400,
        errorName: 'Error',
        errorMessage: 'Validation failed',
        ip: '-',
        user: 'sub:12345678',
        details: {
          password: '[REDACTED]',
          empno: '00001'
        }
      });
    } finally {
      warnSpy.mockRestore();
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
    }
  });

  test('includes stack in structured server logs during non-production 5xx errors while omitting from HTTP response', () => {
    const prevVitest = process.env.VITEST;
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.VITEST = '';
    process.env.NODE_ENV = 'development';

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const err = new Error('Unexpected query failure');
      err.statusCode = 500;
      const res = createRes();

      errorHandler(err, { method: 'GET', originalUrl: '/api/reports/top-sales' }, res, vi.fn());

      expect(res.statusCode).toBe(500);
      expect(res.payload.error.stack).toBeUndefined();
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const parsed = JSON.parse(errorSpy.mock.calls[0][0]);
      expect(parsed.stack).toContain('Unexpected query failure');
    } finally {
      errorSpy.mockRestore();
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
    }
  });
});
