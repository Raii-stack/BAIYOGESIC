const { sanitize, redactUrlQuery } = require('./logger');

function isTestEnv() {
  return Boolean(process.env.VITEST || process.env.NODE_ENV === 'test');
}

function asyncHandler(handler) {
  return function wrappedHandler(req, res, next) {
    return Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function buildStructuredErrorLog(err, req, statusCode, clientMessage, sanitizedDetails) {
  const isServerError = statusCode >= 500;
  const entry = {
    level: isServerError ? 'error' : 'warn',
    timestamp: new Date().toISOString(),
    method: req?.method || '-',
    path: redactUrlQuery(req?.originalUrl || req?.url || '-'),
    statusCode,
    errorName: err?.name || 'Error',
    errorMessage: isServerError ? (err?.message || 'Internal Server Error') : clientMessage,
    ip: req?.ip || req?.headers?.['x-forwarded-for'] || '-',
    user: req?.user?.email || (req?.user?.sub ? `sub:${req.user.sub.slice(0, 8)}` : 'anon')
  };

  if (sanitizedDetails !== undefined) {
    entry.details = sanitizedDetails;
  }

  // Never emit internal stack traces in production logs
  if (process.env.NODE_ENV !== 'production' && isServerError && err?.stack) {
    entry.stack = err.stack;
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
  buildStructuredErrorLog,
  logStructuredError
};
