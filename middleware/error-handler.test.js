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

  test('redacts sensitive query params, err.details, req.body, headers, and credential strings in diagnostic logs', () => {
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

      const fatalErr = new Error('Connection failed postgres://user:superPass@db.internal:5432/app');
      fatalErr.statusCode = 500;
      errorHandler(fatalErr, req, createRes(), vi.fn());

      expect(errorSpy).toHaveBeenCalledTimes(1);
      const errorMsg = errorSpy.mock.calls[0].join(' ');
      expect(errorMsg).toContain('postgres://[REDACTED]@db.internal:5432/app');
      expect(errorMsg).not.toContain('superPass');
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
});
