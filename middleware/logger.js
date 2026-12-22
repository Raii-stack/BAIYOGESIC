// middleware/logger.js
// Structured request logging with response time, client IP, user context, and PII masking.

function isTestEnv() {
  return Boolean(process.env.VITEST || process.env.NODE_ENV === 'test');
}

const SENSITIVE_KEYS = new Set([
  'password',
  'currentpassword',
  'current_password',
  'newpassword',
  'new_password',
  'password_hash',
  'token_hash',
  'token',
  'verificationcode',
  'verification_code',
  'access_token',
  'refresh_token',
  'secret',
  'jwt_secret',
  'client_secret',
  'api_key',
  'apikey',
  'service_role_key',
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'ssn',
  'emp_ssn',
  'tin',
  'emp_tin',
  'salary',
  'new_salary',
  'old_salary',
  'birthdate',
  'birth_date',
  'sepdate',
  'sep_date'
]);

const SENSITIVE_QUERY_PARAMS = new Set([
  'token',
  'key',
  'secret',
  'password',
  'access_token',
  'refresh_token',
  'api_key',
  'apikey',
  'authorization'
]);

const BLOCKED_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function redactSensitiveString(value) {
  if (typeof value !== 'string' || value.length === 0) return value;

  return value
    .replace(/\b(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, '$1[REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g, '[REDACTED]')
    .replace(/\b(postgres(?:ql)?:\/\/)[^:\s/@]+:[^@\s/]+@/gi, '$1[REDACTED]@')
    .replace(
      /\b(password|passwd|pwd|token|access_token|refresh_token|secret|api_key|apikey|authorization|ssn|tin|salary)\s*([:=])\s*(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi,
      '$1$2[REDACTED]'
    );
}

function redactUrlQuery(url) {
  if (!url || typeof url !== 'string') return url;
  const questionIdx = url.indexOf('?');
  if (questionIdx === -1) return url;

  const basePath = url.slice(0, questionIdx);
  const queryString = url.slice(questionIdx + 1);
  if (!queryString) return url;

  const params = new URLSearchParams(queryString);
  for (const [key] of Array.from(params.entries())) {
    if (SENSITIVE_QUERY_PARAMS.has(key.toLowerCase())) {
      params.set(key, '[REDACTED]');
    }
  }

  return `${basePath}?${params.toString()}`;
}

function sanitize(obj, seen = new WeakSet()) {
  if (typeof obj === 'string') return redactSensitiveString(obj);
  if (!obj || typeof obj !== 'object') return obj;
  if (obj instanceof Date) return obj;
  if (seen.has(obj)) return '[CIRCULAR]';
  seen.add(obj);

  if (Array.isArray(obj)) return obj.map((item) => sanitize(item, seen));

  if (obj instanceof Error) {
    const entries = [
      ['name', obj.name],
      ['message', redactSensitiveString(obj.message || '')]
    ];
    for (const [key, value] of Object.entries(obj)) {
      if (BLOCKED_OBJECT_KEYS.has(key)) continue;
      const keyLower = String(key).toLowerCase();
      entries.push([key, SENSITIVE_KEYS.has(keyLower) ? '[REDACTED]' : sanitize(value, seen)]);
    }
    return Object.fromEntries(entries);
  }

  const entries = [];
  for (const [key, value] of Object.entries(obj)) {
    if (BLOCKED_OBJECT_KEYS.has(key)) continue;
    const keyLower = String(key).toLowerCase();
    entries.push([key, SENSITIVE_KEYS.has(keyLower) ? '[REDACTED]' : sanitize(value, seen)]);
  }
  return Object.fromEntries(entries);
}

function requestLogger(req, res, next) {
  if (isTestEnv()) return next();

  const startTime = process.hrtime.bigint();

  res.on('finish', () => {
    // Skip noisy health probes from flooding logs when healthy
    if ((req.path === '/health' || req.path === '/api/health') && res.statusCode < 400) {
      return;
    }

    const elapsedMs = Number(process.hrtime.bigint() - startTime) / 1_000_000;
    const duration = `${elapsedMs.toFixed(1)}ms`;
    const ip = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '-';
    const user = req.user?.email || (req.user?.sub ? `sub:${req.user.sub.slice(0, 8)}` : 'anon');
    const status = res.statusCode;
    const timestamp = new Date().toISOString();

    const sanitizedUrl = redactUrlQuery(req.originalUrl || req.url);
    const level = status >= 500 ? 'ERROR' : status >= 400 ? 'WARN' : 'INFO';
    const logLine = `[${level}] ${timestamp} ${req.method} ${sanitizedUrl} ${status} ${duration} - ip: ${ip} user: ${user}`;

    if (level === 'ERROR') {
      console.error(logLine);
    } else if (level === 'WARN') {
      console.warn(logLine);
    } else {
      console.log(logLine);
    }
  });

  next();
}

module.exports = {
  requestLogger,
  sanitize,
  redactUrlQuery,
  redactSensitiveString,
  SENSITIVE_KEYS
};
