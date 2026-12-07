const { sanitize, redactUrlQuery, redactSensitiveString } = require('./logger');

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

  // Structured diagnostic error logging (suppressed during automated unit/integration tests)
  if (!process.env.VITEST && process.env.NODE_ENV !== 'test') {
    const timestamp = new Date().toISOString();
    const meta = sanitizeRequestMetadata(req);
    const safeErrMessage = redactSensitiveString(err?.message || '');
    const safeClientMessage = redactSensitiveString(message);
    const safeStack = err?.stack ? redactSensitiveString(err.stack) : '';
    const detailsSuffix = sanitizedDetails ? ` | details: ${JSON.stringify(sanitizedDetails)}` : '';
    const bodySuffix = meta.body ? ` | body: ${JSON.stringify(meta.body)}` : '';

    if (statusCode >= 500) {
      console.error(
        `[ERROR] ${timestamp} ${meta.method} ${meta.url} ${statusCode} - ip: ${meta.ip} user: ${meta.user} | Error: ${safeErrMessage}${detailsSuffix}${bodySuffix}`,
        safeStack ? `\n${safeStack}` : ''
      );
    } else {
      console.warn(
        `[WARN] ${timestamp} ${meta.method} ${meta.url} ${statusCode} - ip: ${meta.ip} user: ${meta.user} | ${safeClientMessage}${detailsSuffix}${bodySuffix}`
      );
    }
  }

  res.status(statusCode).json({
    success: false,
    error: {
      message,
      statusCode,
      ...(sanitizedDetails ? { details: sanitizedDetails } : {})
    }
  });
}

module.exports = { asyncHandler, errorHandler, sanitizeRequestMetadata };
