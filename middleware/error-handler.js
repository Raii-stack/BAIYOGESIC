const { sanitize, redactUrlQuery, redactSensitiveString } = require('./logger');

function isTestEnv() {
  return Boolean(process.env.VITEST || process.env.NODE_ENV === 'test');
}

function asyncHandler(handler) {
  return function wrappedHandler(req, res, next) {
    return Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function sanitizeRequestMetadata(req) {
  return {
    method: req?.method || '-',
    url: redactUrlQuery(req?.originalUrl || req?.url || '-'),
    ip: req?.ip || req?.headers?.['x-forwarded-for'] || '-',
    user: req?.user?.email || (req?.user?.sub ? `sub:${req.user.sub.slice(0, 8)}` : 'anon'),
    ...(req?.headers ? { headers: sanitize(req.headers) } : {}),
    ...(req?.body && typeof req.body === 'object' && Object.keys(req.body).length > 0
      ? { body: sanitize(req.body) }
      : {})
  };
}

function buildStructuredErrorLog(err, req, statusCode, clientMessage, sanitizedDetails) {
  const isServerError = statusCode >= 500;
  const meta = sanitizeRequestMetadata(req);
  const rawMessage = isServerError ? (err?.message || 'Internal Server Error') : clientMessage;
  const entry = {
    level: isServerError ? 'error' : 'warn',
    timestamp: new Date().toISOString(),
    method: meta.method,
    path: meta.url,
    statusCode,
    errorName: err?.name || 'Error',
    errorMessage: redactSensitiveString(rawMessage),
    ip: meta.ip,
    user: meta.user
  };

  if (sanitizedDetails !== undefined) {
    entry.details = sanitizedDetails;
  }

  if (meta.body !== undefined) {
    entry.body = meta.body;
  }

  // Never emit internal stack traces in production logs; redact embedded credentials in non-prod stacks
  if (process.env.NODE_ENV !== 'production' && isServerError && err?.stack) {
    entry.stack = redactSensitiveString(err.stack);
  }

  return entry;
}

function logStructuredError(err, req, statusCode, clientMessage, sanitizedDetails) {
  if (isTestEnv()) {
    return null;
  }

  const entry = buildStructuredErrorLog(err, req, statusCode, clientMessage, sanitizedDetails);
  const serialized = JSON.stringify(entry);

  if (statusCode >= 500) {
    console.error(serialized);
  } else {
    console.warn(serialized);
  }

  return entry;
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const statusCode = Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode < 600
    ? err.statusCode
    : 500;
  const message = statusCode >= 500
    ? 'The service is temporarily unavailable. Please try again.'
    : (err?.apiMessage || err?.message || 'Request failed');
  const sanitizedDetails = err?.details ? sanitize(err.details) : undefined;

  logStructuredError(err, req, statusCode, message, sanitizedDetails);

  res.status(statusCode).json({
    success: false,
    error: {
      message,
      statusCode,
      ...(statusCode < 500 && sanitizedDetails ? { details: sanitizedDetails } : {})
    }
  });
}

module.exports = {
  asyncHandler,
  errorHandler,
  sanitizeRequestMetadata,
  buildStructuredErrorLog,
  logStructuredError
};
