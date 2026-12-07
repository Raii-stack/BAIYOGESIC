// tests/qa-unit/logger-sanitization.test.js
// Unit tests for case-insensitive HR PII log redaction, recursive objects, arrays, circular references, string pattern masking, URL query sanitization, and diagnostic error dump redaction ([S3-DSO-04], [S3-DSO-05])

const { sanitize, redactUrlQuery, redactSensitiveString } = require('../../middleware/logger');
const { errorHandler, sanitizeRequestMetadata } = require('../../middleware/error-handler');

describe('Logger Sanitization & PII Redaction ([S3-DSO-04], [S3-DSO-05])', () => {
  describe('Case-Insensitive Sensitive Key Redaction', () => {
    test('redacts mixed-case sensitive keys (password, token, ssn, tin, salary)', () => {
      const input = {
        Password: 'secretPassword123',
        CURRENTpassword: 'oldPassword',
        NEW_PASSWORD: 'newSecretPassword',
        password_hash: '$2b$10$hashedvaluestring',
        token_hash: 'sha256hashstring',
        TOKEN: 'jwt.token.string',
        ACCESS_TOKEN: 'bearer-token',
        SECRET: 'app-secret-key',
        AUTHORIZATION: 'Bearer eyJhbGciOi...',
        Cookie: 'session=xyz',
        SSN: '000-00-0000',
        TIN: '12-3456789',
        Salary: 85000,
        normalField: 'safeValue'
      };

      const result = sanitize(input);

      expect(result.Password).toBe('[REDACTED]');
      expect(result.CURRENTpassword).toBe('[REDACTED]');
      expect(result.NEW_PASSWORD).toBe('[REDACTED]');
      expect(result.password_hash).toBe('[REDACTED]');
      expect(result.token_hash).toBe('[REDACTED]');
      expect(result.TOKEN).toBe('[REDACTED]');
      expect(result.ACCESS_TOKEN).toBe('[REDACTED]');
      expect(result.SECRET).toBe('[REDACTED]');
      expect(result.AUTHORIZATION).toBe('[REDACTED]');
      expect(result.Cookie).toBe('[REDACTED]');
      expect(result.SSN).toBe('[REDACTED]');
      expect(result.TIN).toBe('[REDACTED]');
      expect(result.Salary).toBe('[REDACTED]');
      expect(result.normalField).toBe('safeValue');
    });

    test('redacts HR-specific sensitive fields: birthdate and sepdate', () => {
      const hrRecord = {
        empno: '00001',
        firstname: 'Jane',
        lastname: 'Doe',
        BirthDate: '1990-05-15',
        SEPDATE: '2025-12-31',
        hiredate: '2020-01-10'
      };

      const result = sanitize(hrRecord);

      expect(result.empno).toBe('00001');
      expect(result.firstname).toBe('Jane');
      expect(result.BirthDate).toBe('[REDACTED]');
      expect(result.SEPDATE).toBe('[REDACTED]');
      expect(result.hiredate).toBe('2020-01-10');
    });

    test('redacts snake_case HR PII and auth credential variants', () => {
      const payload = {
        current_password: 'old',
        new_password: 'new',
        emp_tin: '987-654-321',
        emp_ssn: '111-22-3333',
        birth_date: '1988-04-12',
        sep_date: '2026-01-15',
        new_salary: 120000,
        refresh_token: 'refresh-123',
        api_key: 'key-123',
        'X-API-Key': 'header-key',
        'Set-Cookie': 'access_token=abc',
        department: 'Engineering'
      };

      const result = sanitize(payload);

      expect(result.current_password).toBe('[REDACTED]');
      expect(result.new_password).toBe('[REDACTED]');
      expect(result.emp_tin).toBe('[REDACTED]');
      expect(result.emp_ssn).toBe('[REDACTED]');
      expect(result.birth_date).toBe('[REDACTED]');
      expect(result.sep_date).toBe('[REDACTED]');
      expect(result.new_salary).toBe('[REDACTED]');
      expect(result.refresh_token).toBe('[REDACTED]');
      expect(result.api_key).toBe('[REDACTED]');
      expect(result['X-API-Key']).toBe('[REDACTED]');
      expect(result['Set-Cookie']).toBe('[REDACTED]');
      expect(result.department).toBe('Engineering');
    });
  });

  describe('Recursive Object and Array Sanitization', () => {
    test('recursively redacts nested objects and array items', () => {
      const payload = {
        id: '123',
        employee: {
          name: 'John Doe',
          compensation: {
            SALARY: 95000,
            currency: 'USD'
          }
        },
        credentials: [
          { type: 'primary', password: 'plainPassword' },
          { type: 'backup', token: 'backupToken' }
        ]
      };

      const result = sanitize(payload);

      expect(result.employee.compensation.SALARY).toBe('[REDACTED]');
      expect(result.employee.compensation.currency).toBe('USD');
      expect(result.credentials[0].password).toBe('[REDACTED]');
      expect(result.credentials[1].token).toBe('[REDACTED]');
    });

    test('gracefully handles circular references without infinite recursion', () => {
      const circularObj = { name: 'circularTest', password: 'secret' };
      circularObj.self = circularObj;

      const result = sanitize(circularObj);

      expect(result.name).toBe('circularTest');
      expect(result.password).toBe('[REDACTED]');
      expect(result.self).toBe('[CIRCULAR]');
    });

    test('returns primitives and non-objects unchanged', () => {
      const sampleDate = new Date('2026-01-01T00:00:00.000Z');
      expect(sanitize(null)).toBeNull();
      expect(sanitize(undefined)).toBeUndefined();
      expect(sanitize('string')).toBe('string');
      expect(sanitize(12345)).toBe(12345);
      expect(sanitize(true)).toBe(true);
      expect(sanitize(sampleDate)).toBe(sampleDate);
    });

    test('strips prototype-polluting keys (__proto__, constructor, prototype) on plain objects and Error instances', () => {
      const payload = JSON.parse(
        '{"__proto__":{"polluted":true},"constructor":"bad","prototype":"bad","empno":"00001","salary":50000}'
      );
      const clean = sanitize(payload);

      expect(clean).toEqual({ empno: '00001', salary: '[REDACTED]' });
      expect(Object.prototype.hasOwnProperty.call(clean, '__proto__')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(clean, 'constructor')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(clean, 'prototype')).toBe(false);
      expect({}.polluted).toBeUndefined();

      const err = new Error('Failure');
      Object.defineProperty(err, '__proto__', { value: { polluted: true }, enumerable: true, configurable: true });
      err.constructor = 'bad';
      err.prototype = 'bad';
      err.empno = '00002';

      const cleanErr = sanitize(err);
      expect(cleanErr).toEqual({ name: 'Error', message: 'Failure', empno: '00002' });
      expect(Object.prototype.hasOwnProperty.call(cleanErr, '__proto__')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(cleanErr, 'constructor')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(cleanErr, 'prototype')).toBe(false);
    });
  });

  describe('String Pattern Redaction (redactSensitiveString & sanitize)', () => {
    test('masks Bearer tokens, JWTs, Postgres URI credentials, and inline sensitive key-value pairs', () => {
      const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.dGVzdF9zaWduYXR1cmU';
      const raw = `Authorization Bearer tok_abc123; jwt=${jwt}; db=postgres://admin:superpass@db.internal:5432/hope; password="mySecret"; salary=95000`;

      const cleaned = redactSensitiveString(raw);
      expect(cleaned).toContain('Bearer [REDACTED]');
      expect(cleaned).not.toContain('tok_abc123');
      expect(cleaned).not.toContain(jwt);
      expect(cleaned).toContain('postgres://[REDACTED]@db.internal:5432/hope');
      expect(cleaned).not.toContain('superpass');
      expect(cleaned).toContain('password=[REDACTED]');
      expect(cleaned).not.toContain('mySecret');
      expect(cleaned).toContain('salary=[REDACTED]');
      expect(cleaned).not.toContain('95000');

      const objCleaned = sanitize({ note: 'Failed with token=secret123 and tin:12-3456789' });
      expect(objCleaned.note).toBe('Failed with token=[REDACTED] and tin:[REDACTED]');
    });

    test('sanitizes Error instances while preserving safe fields', () => {
      const err = new Error('Connect failed for postgresql://dbuser:dbpass@127.0.0.1:5432/app');
      err.salary = 80000;
      err.code = 'ECONNREFUSED';

      const cleanErr = sanitize(err);
      expect(cleanErr.name).toBe('Error');
      expect(cleanErr.message).toBe('Connect failed for postgresql://[REDACTED]@127.0.0.1:5432/app');
      expect(cleanErr.salary).toBe('[REDACTED]');
      expect(cleanErr.code).toBe('ECONNREFUSED');
    });
  });

  describe('URL Query String Redaction (redactUrlQuery)', () => {
    test('redacts sensitive query parameters: token, key, secret, password, access_token, api_key', () => {
      const url = '/api/auth/reset-password/validate?token=abcdef123456&email=user@hope.inc&key=apiSecretKey&access_token=jwt123&api_key=k999';
      const cleanUrl = redactUrlQuery(url);

      expect(cleanUrl).toContain('token=%5BREDACTED%5D');
      expect(cleanUrl).toContain('key=%5BREDACTED%5D');
      expect(cleanUrl).toContain('access_token=%5BREDACTED%5D');
      expect(cleanUrl).toContain('api_key=%5BREDACTED%5D');
      expect(cleanUrl).toContain('email=user%40hope.inc');
    });

    test('leaves non-sensitive query parameters untouched', () => {
      const url = '/api/employees?page=1&limit=20&search=Jane';
      const cleanUrl = redactUrlQuery(url);

      expect(cleanUrl).toBe(url);
    });

    test('returns URLs without query strings untouched', () => {
      const url = '/api/health';
      expect(redactUrlQuery(url)).toBe('/api/health');
      expect(redactUrlQuery(null)).toBeNull();
      expect(redactUrlQuery('')).toBe('');
    });
  });

  describe('Error Handler Diagnostic Dump & Request Metadata Redaction ([S3-DSO-04])', () => {
    test('redacts err.details, req.body PII, and sensitive URL query params in 4xx diagnostic logs and JSON response', () => {
      const prevNodeEnv = process.env.NODE_ENV;
      const prevVitest = process.env.VITEST;
      process.env.NODE_ENV = 'production';
      delete process.env.VITEST;

      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

      try {
        const err = new Error('Validation failed');
        err.statusCode = 400;
        err.details = {
          empno: '00001',
          salary: 75000,
          tin: '123-456-789',
          nested: { password: 'plainPassword', birthdate: '1992-01-01' }
        };

        const req = {
          method: 'POST',
          originalUrl: '/api/employees/00001?token=secretResetToken',
          ip: '127.0.0.1',
          headers: {},
          user: { email: 'hr@hope.inc' },
          body: { empno: '00001', password: 'bodyPassword123', salary: 88000, ssn: '999-00-1111' }
        };
        const res = {
          headersSent: false,
          statusCode: 200,
          status: jest.fn(function (code) { this.statusCode = code; return this; }),
          json: jest.fn()
        };

        errorHandler(err, req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(400);
        const jsonPayload = res.json.mock.calls[0][0];
        expect(jsonPayload.error.details.empno).toBe('00001');
        expect(jsonPayload.error.details.salary).toBe('[REDACTED]');
        expect(jsonPayload.error.details.tin).toBe('[REDACTED]');
        expect(jsonPayload.error.details.nested.password).toBe('[REDACTED]');
        expect(jsonPayload.error.details.nested.birthdate).toBe('[REDACTED]');

        expect(warnSpy).toHaveBeenCalled();
        const loggedMsg = warnSpy.mock.calls[0][0];
        expect(loggedMsg).toContain('token=%5BREDACTED%5D');
        expect(loggedMsg).not.toContain('secretResetToken');
        expect(loggedMsg).not.toContain('75000');
        expect(loggedMsg).not.toContain('plainPassword');
        expect(loggedMsg).not.toContain('123-456-789');
        expect(loggedMsg).not.toContain('bodyPassword123');
        expect(loggedMsg).not.toContain('88000');
        expect(loggedMsg).not.toContain('999-00-1111');
      } finally {
        warnSpy.mockRestore();
        process.env.NODE_ENV = prevNodeEnv;
        if (prevVitest !== undefined) process.env.VITEST = prevVitest;
      }
    });

    test('redacts embedded credentials in 5xx error messages/stacks and sanitizes request headers', () => {
      const prevNodeEnv = process.env.NODE_ENV;
      const prevVitest = process.env.VITEST;
      process.env.NODE_ENV = 'production';
      delete process.env.VITEST;

      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      try {
        const err = new Error('DB query failed postgres://admin:dbPass99@db.local:5432/erp with Bearer tok_98765');
        err.statusCode = 500;
        err.stack = 'Error: postgres://admin:dbPass99@db.local:5432/erp\n  at handler (server.js:10:5)';

        const req = {
          method: 'GET',
          originalUrl: '/api/employees?api_key=leakKey',
          ip: '10.0.0.1',
          headers: {
            authorization: 'Bearer headerSecretToken',
            cookie: 'access_token=cookieSecret',
            'x-request-id': 'req-42'
          },
          user: { email: 'ops@hope.inc' }
        };

        const sanitizedMeta = sanitizeRequestMetadata(req);
        expect(sanitizedMeta.headers.authorization).toBe('[REDACTED]');
        expect(sanitizedMeta.headers.cookie).toBe('[REDACTED]');
        expect(sanitizedMeta.headers['x-request-id']).toBe('req-42');
        expect(sanitizedMeta.url).toContain('api_key=%5BREDACTED%5D');

        const res = {
          headersSent: false,
          statusCode: 200,
          status: jest.fn(function (code) { this.statusCode = code; return this; }),
          json: jest.fn()
        };

        errorHandler(err, req, res, jest.fn());

        expect(errorSpy).toHaveBeenCalled();
        const combinedLog = errorSpy.mock.calls[0].join(' ');
        expect(combinedLog).toContain('postgres://[REDACTED]@db.local:5432/erp');
        expect(combinedLog).toContain('Bearer [REDACTED]');
        expect(combinedLog).not.toContain('dbPass99');
        expect(combinedLog).not.toContain('tok_98765');
        expect(combinedLog).not.toContain('leakKey');
        const parsedProd = JSON.parse(errorSpy.mock.calls[0][0]);
        expect(parsedProd.stack).toBeUndefined();

        errorSpy.mockClear();
        process.env.NODE_ENV = 'development';
        errorHandler(err, req, res, jest.fn());

        expect(errorSpy).toHaveBeenCalledTimes(1);
        const parsedDev = JSON.parse(errorSpy.mock.calls[0][0]);
        expect(parsedDev.stack).toContain('postgres://[REDACTED]@db.local:5432/erp');
        expect(parsedDev.stack).not.toContain('dbPass99');
      } finally {
        errorSpy.mockRestore();
        process.env.NODE_ENV = prevNodeEnv;
        if (prevVitest !== undefined) process.env.VITEST = prevVitest;
      }
    });
  });
});
