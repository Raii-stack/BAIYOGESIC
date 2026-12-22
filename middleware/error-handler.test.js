// @vitest-environment node
import { describe, expect, test, vi } from 'vitest';
const { asyncHandler, errorHandler, sanitizeRequestMetadata } = require('./error-handler');

function createRes(headersSent = false) {
  return {
    headersSent,
    statusCode: 200,
    payload: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.payload = body; return this; },
  };
}

describe('middleware/error-handler ([S3-DSO-04], [S3-DSO-05])', () => {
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

  test('redacts sensitive query params, err.details, req.body, headers, and credential strings in structured JSON logs', () => {
    const prevVitest = process.env.VITEST;
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.VITEST = '';
    process.env.NODE_ENV = 'production';

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const req = {
        method: 'POST',
        originalUrl: '/api/employees?token=secretQueryTok',
        ip: '192.0.2.10',
        headers: {
          authorization: 'Bearer headerSecret123',
          cookie: 'access_token=secretCookie',
          'content-type': 'application/json'
        },
        body: { empno: '00001', salary: 90000, current_password: 'oldPassword' },
        user: { email: 'hr@hope.inc' }
      };

      const meta = sanitizeRequestMetadata(req);
      expect(meta.headers.authorization).toBe('[REDACTED]');
      expect(meta.headers.cookie).toBe('[REDACTED]');
      expect(meta.headers['content-type']).toBe('application/json');
      expect(meta.body).toEqual({
        empno: '00001',
        salary: '[REDACTED]',
        current_password: '[REDACTED]'
      });

      const warnErr = new Error('Bad employee payload');
      warnErr.statusCode = 400;
      warnErr.details = { tin: '123-456-789', empno: '00001' };
      errorHandler(warnErr, req, createRes(), vi.fn());

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const warnMsg = warnSpy.mock.calls[0][0];
      expect(warnMsg).toContain('token=%5BREDACTED%5D');
      expect(warnMsg).not.toContain('secretQueryTok');
      expect(warnMsg).not.toContain('90000');
      expect(warnMsg).not.toContain('oldPassword');
      expect(warnMsg).not.toContain('123-456-789');

      const parsedWarn = JSON.parse(warnMsg);
      expect(parsedWarn).toMatchObject({
        level: 'warn',
        method: 'POST',
        path: '/api/employees?token=%5BREDACTED%5D',
        statusCode: 400,
        errorMessage: 'Bad employee payload',
        details: { tin: '[REDACTED]', empno: '00001' },
        body: { empno: '00001', salary: '[REDACTED]', current_password: '[REDACTED]' }
      });

      const fatalErr = new Error('Connection failed postgres://user:superPass@db.internal:5432/app');
      fatalErr.statusCode = 500;
      fatalErr.stack = 'Error: postgres://user:superPass@db.internal:5432/app\n  at handler (server.js:10:5)';
      errorHandler(fatalErr, req, createRes(), vi.fn());

      expect(errorSpy).toHaveBeenCalledTimes(1);
      const errorMsg = errorSpy.mock.calls[0][0];
      expect(errorMsg).toContain('postgres://[REDACTED]@db.internal:5432/app');
      expect(errorMsg).not.toContain('superPass');

      const parsedError = JSON.parse(errorMsg);
      expect(parsedError).toMatchObject({
        level: 'error',
        method: 'POST',
        path: '/api/employees?token=%5BREDACTED%5D',
        statusCode: 500,
        errorMessage: 'Connection failed postgres://[REDACTED]@db.internal:5432/app',
        body: { empno: '00001', salary: '[REDACTED]', current_password: '[REDACTED]' }
      });
      expect(parsedError.stack).toBeUndefined();
    } finally {
      warnSpy.mockRestore();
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

  test('includes credential-redacted stack in structured server logs during non-production 5xx errors while omitting from HTTP response', () => {
    const prevVitest = process.env.VITEST;
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.VITEST = '';
    process.env.NODE_ENV = 'development';

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const err = new Error('Unexpected query failure postgres://user:devSecret@localhost:5432/hope');
      err.statusCode = 500;
      err.stack = 'Error: Unexpected query failure postgres://user:devSecret@localhost:5432/hope\n  at handler (server.js:10:5)';
      const res = createRes();

      errorHandler(err, { method: 'GET', originalUrl: '/api/reports/top-sales' }, res, vi.fn());

      expect(res.statusCode).toBe(500);
      expect(res.payload.error.stack).toBeUndefined();
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const parsed = JSON.parse(errorSpy.mock.calls[0][0]);
      expect(parsed.stack).toContain('Unexpected query failure');
      expect(parsed.stack).toContain('postgres://[REDACTED]@localhost:5432/hope');
      expect(parsed.stack).not.toContain('devSecret');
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
