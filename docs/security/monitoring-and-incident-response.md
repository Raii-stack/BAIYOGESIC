# Production Environment Health Monitoring, Error Alerting & Incident Response Runbook ([S3-DSO-03])

## 1. Overview & Production Observability Architecture

HOPE, Inc. ERP runs an Express 5 API deployed via Vercel Serverless (`api/index.js` + `vercel.json`) backed by Supabase PostgreSQL. This document defines the production health monitoring architecture, structured JSON error logging contract, alerting thresholds, escalation matrix, and incident response playbooks.

### Core Observability Components
| Component | Source File | Responsibility |
|---|---|---|
| **Health & Readiness Endpoint** | [`server.js`](../../server.js) | Exposes `GET /health` and `GET /api/health` with 5-second in-memory TTL caching, Supabase reachability checks, PG pool latency checks, and optional pool diagnostics. |
| **Vercel Serverless Routing** | [`vercel.json`](../../vercel.json), [`api/index.js`](../../api/index.js) | Rewrites `/api/(.*)` and `/health` to the Express handler; disables stale caching on `/api/*` via `Cache-Control: no-store`. |
| **Database Connection Pool** | [`db.js`](../../db.js) | Routes PostgreSQL traffic through the IPv4 Supabase Transaction Pooler (`port 6543`, `DATABASE_POOL_MAX=2` default per serverless instance, `idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 10000`, `keepAlive: true`). |
| **Structured Error Handler** | [`middleware/error-handler.js`](../../middleware/error-handler.js) | Emits single-line structured JSON error logs (`level`, `timestamp`, `method`, `path`, `statusCode`, `errorName`, `errorMessage`, `ip`, `user`, sanitized `details`), suppresses `err.stack` in `NODE_ENV === 'production'`, and masks 5xx internals from HTTP clients. |
| **Request Telemetry & PII Guard** | [`middleware/logger.js`](../../middleware/logger.js) | Logs non-health HTTP request latency/status and redacts sensitive fields (`sanitize()`) and query parameters (`redactUrlQuery()`). |
| **Rate Limiter Exclusions** | [`middleware/rate-limiter.js`](../../middleware/rate-limiter.js) | Excludes `/health` and `/api/health` from `apiLimiter` (100 req / 15 min) so synthetic monitors are never throttled, while protecting credential routes via `authLimiter` (10 req / 15 min). |

---

## 2. Health Check Specification (`GET /health` & `GET /api/health`)

Both `/health` and `/api/health` execute an identical unauthenticated readiness probe and are exempt from `apiLimiter` throttling and routine 2xx access log noise (`requestLogger` skips healthy probes).

### 2.1 Healthy Response (`HTTP 200 OK`)
```json
{
  "success": true,
  "status": "healthy",
  "timestamp": "2026-11-05T00:00:00.000Z",
  "uptime": 1234.5,
  "database": {
    "connected": true,
    "status": "connected",
    "latencyMs": 4,
    "pool": {
      "totalCount": 2,
      "idleCount": 2,
      "waitingCount": 0
    }
  },
  "data": {
    "status": "ok"
  }
}
```
*Note: `database.pool` is included whenever a PostgreSQL `Pool` instance is initialized (`DATABASE_URL` configured in `db.js`).*

### 2.2 Degraded / Disconnected Response (`HTTP 503 Service Unavailable`)
```json
{
  "success": false,
  "status": "unhealthy",
  "timestamp": "2026-11-05T00:00:05.000Z",
  "uptime": 1239.5,
  "database": {
    "connected": false,
    "status": "disconnected",
    "latencyMs": 12
  },
  "error": {
    "message": "The service is temporarily unavailable. Please try again.",
    "statusCode": 503
  }
}
```
- **5-Second In-Memory TTL Cache (`HEALTH_CACHE_TTL_MS = 5000`)**: Successful database probes are cached in memory for 5 seconds (`healthCache`) outside test runs to prevent connection-pool exhaustion under rapid synthetic checks or DDoS polling.
- **Immediate Cache Invalidation on Failure**: Any database connectivity error immediately clears `healthCache`, logs a structured `503` JSON error via `logStructuredError()`, and returns `HTTP 503` without exposing internal SQL errors or stack traces.

### 2.3 Synthetic Uptime Monitoring Configuration
Configure external uptime monitors (e.g., Better Stack, Checkly, UptimeRobot, or Vercel Monitoring) with the following probe settings:

| Parameter | Recommended Production Setting |
|---|---|
| **Primary Probe URL** | `https://<production-domain>/api/health` |
| **Secondary Probe URL** | `https://<production-domain>/health` |
| **HTTP Method & Timeout** | `GET`, `5000 ms` timeout |
| **Check Interval** | `60 seconds` across at least 2 geographic regions |
| **Alert Confirmation** | Alert after `2 consecutive failures` (avoids false positives on cold starts) |
| **Expected Assertions** | Status `== 200`, JSON `status == "healthy"`, `database.connected == true`, response time `< 50 ms` (warm) |

---

## 3. Structured JSON Error Logging & Alerting Pipeline

### 3.1 Structured Error Log Schema (`middleware/error-handler.js`)
Unhandled route exceptions and 4xx/5xx API failures flow through `errorHandler` and `logStructuredError()`, producing single-line NDJSON records suited for Vercel Log Drains (Datadog, Logtail/Better Stack, or CloudWatch):

```json
{
  "level": "error",
  "timestamp": "2026-11-05T00:00:00.000Z",
  "method": "GET",
  "path": "/api/employees?token=%5BREDACTED%5D",
  "statusCode": 500,
  "errorName": "DatabaseError",
  "errorMessage": "Connection terminated unexpectedly",
  "ip": "203.0.113.10",
  "user": "admin@hope.inc"
}
```

### 3.2 Production Stack Trace Suppression & PII Controls
1. **HTTP Response Envelopes**: `err.stack` is **never** included in any HTTP JSON response. For all `statusCode >= 500` responses, the client receives only the generic message `"The service is temporarily unavailable. Please try again."` and `err.details` is omitted.
2. **Production Server Logs (`NODE_ENV === 'production'`)**: `buildStructuredErrorLog()` explicitly omits `err.stack` in production while retaining `errorName`, `errorMessage`, `method`, `path`, `statusCode`, `ip`, and `user` for SRE triage. Non-production environments (`development` / `staging`) retain `stack` in server logs for debugging.
3. **PII & Secret Sanitization**: `path` passes through `redactUrlQuery()` and `err.details` passes through `sanitize()` (`middleware/logger.js`), ensuring passwords, JWTs, `ssn`, `tin`, `salary`, `birthdate`, and `sepdate` are replaced with `[REDACTED]`.

### 3.3 Log Drain Alerting Queries
Configure Vercel Log Drains (or external SIEM/alerting rules) to trigger automated Slack/email alerts on:
- **Critical 5xx / DB Connectivity Errors**: `level == "error"` OR `statusCode >= 500`
- **Health Probe Failures**: `path IN ("/health", "/api/health") AND statusCode == 503`
- **Brute-Force / Auth Rate Limiting**: `path LIKE "/api/auth/%" AND statusCode == 429`

---

## 4. Alert Thresholds & Service Level Objectives (SLOs)

| Signal | Normal Target | Warning Threshold (Slack / Ops) | Critical Threshold (Page / Escalate) |
|---|---|---|---|
| **Health Endpoint Availability** | `99.9%` HTTP 200 | `1` failed probe | `2+` consecutive `HTTP 503` or timeout (`> 5s`) |
| **Health Probe Latency (`database.latencyMs`)** | `< 50 ms` | `> 50 ms` sustained over 5 min | `> 250 ms` sustained or pool timeout (`10,000 ms`) |
| **API 5xx Error Rate (`level: "error"`)** | `< 0.1%` | `> 1%` of requests over 5 min | `> 5%` of requests over 5 min OR any `503` spike |
| **PG Pool Saturation (`database.pool.waitingCount`)** | `0` waiting | `waitingCount > 0` across 3 checks | `waitingCount >= 2` causing `503` responses |
| **Auth Rate Limit (`HTTP 429` on `/api/auth/*`)** | Baseline (`< 5 / 15m`) | `>= 20` 429 responses / 15 min | `>= 100` 429 responses / 15 min (credential stuffing) |
| **CI / Security Gates** | 0 critical CVEs / 0 leaked secrets | High SAST/dependency finding | Critical CVE (`npm audit`) or TruffleHog alert |

---

## 5. Incident Severity Levels & Escalation Paths

### 5.1 Severity Classification
| Severity | Definition | Initial Ack SLA | Status Update Cadence | Examples |
|---|---|---|---|---|
| **SEV-1 (Critical)** | Complete production outage, DB unreachable (`HTTP 503`), data corruption, or active security/PII breach. | **15 minutes** | Every 30 minutes | `/api/health` returning `503`, `audit_log` tampering alert, leaked credential. |
| **SEV-2 (High)** | Core module degraded (`> 5%` 5xx), severe latency (`> 500 ms`), or auth/login failures blocking users. | **30 minutes** | Every 1 hour | Sales/HR endpoints failing, `authLimiter` false positives, Supabase pooler saturation. |
| **SEV-3 (Medium)** | Non-critical feature defect or intermittent warning alert with workaround available. | **4 business hours** | Daily | Single report slow query, non-critical UI error, transient 4xx spike. |
| **SEV-4 (Low)** | Minor observability/documentation issue or scheduled dependency maintenance. | **Next sprint planning** | Weekly | Non-critical `devDependencies` advisory, log noise cleanup. |

### 5.2 Team Escalation Roster
1. **Tier 1 — DevSecOps & Infrastructure On-Call (`@Polygonic`)**: First responder for Vercel runtime alerts, `503` health failures, rate limiting, CodeQL/TruffleHog alerts, and log drain anomalies.
2. **Tier 2 — Backend & Database Administration (`@itsmechloe`)**: Escalation for PostgreSQL transaction pooler issues, slow queries, schema/trigger failures, and disaster recovery execution.
3. **Tier 3 — Scrum Master / Release Lead (`@Raii-stack`)**: Incident Commander for SEV-1/SEV-2 events, production promotion (`test` -> `main` per `.github/workflows/enforce-test-branch.yml`), and Vercel deployment rollbacks.
4. **Cross-Functional Support**: UI/UX & Frontend (`@alainmnts`) for client bundle/SPA regressions; Test Engineer (`@princeaguinaldo`) for post-fix regression verification (`npm test`, `npm run test:unit`, `npm run test:e2e`).

---

## 6. Incident Response Playbooks

### Playbook A: Health Check `HTTP 503` / Database Disconnection
1. **Confirm Scope**: Probe both health endpoints directly:
   ```bash
   curl -i https://<production-domain>/api/health
   curl -i https://<production-domain>/health
   ```
2. **Inspect Logs**: Filter Vercel Runtime Logs for `"statusCode":503` or `"errorName":"DatabaseHealthCheckError"`.
3. **Check Upstream Services**:
   - Check Supabase project status and Transaction Pooler (`port 6543`) connection count in Supabase Dashboard.
   - Verify Vercel environment variables (`SUPABASE_URL`, `SUPABASE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `DATABASE_POOLER_HOST`) match `.env.example` requirements.
4. **Verify Database Integrity**: Once connectivity resumes, run:
   ```sql
   SELECT * FROM public.verify_database_integrity();
   ```
   and re-query `/api/health` to confirm `status: "healthy"`, `database.connected: true`, and `latencyMs < 50`.

### Playbook B: Elevated 5xx Error Spike / Bad Release
1. **Isolate Regression**: Query structured JSON logs for `level: "error"`, grouping by `path`, `errorName`, and `errorMessage`.
2. **Immediate Mitigation (Rollback)**: If errors started immediately after a deployment, promote the previous known-good deployment alias in **Vercel Dashboard -> Deployments -> Instant Rollback** before debugging in production.
3. **Hotfix Delivery**: Reproduce locally with `npm test` and `npm run test:unit`, open a PR targeting the `test` branch (never directly to `main`), ensure CI and CodeQL pass, and coordinate promotion with `@Raii-stack`.

### Playbook C: Database Integrity Incident & Disaster Recovery
1. If table corruption, accidental data loss, or migration drift is suspected, escalate immediately to `@itsmechloe` (SEV-1).
2. Follow [`docs/database/sprint4-rebuild-verification-and-disaster-recovery.md`](../database/sprint4-rebuild-verification-and-disaster-recovery.md) using [`scripts/db-backup-restore.js`](../../scripts/db-backup-restore.js) or [`scripts/backup-restore.sh`](../../scripts/backup-restore.sh) to validate SHA-256 manifests and execute Point-In-Time Recovery (PITR).
3. Verify migration sequence integrity locally/in CI with `npm run verify:migrations`.

### Playbook D: Suspected Credential Exposure or Security Incident
1. **Contain & Rotate**: Immediately rotate affected secrets in Supabase and Vercel (`JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `GMAIL_APP_PASSWORD`). Rotating `JWT_SECRET` invalidates all active session cookies.
2. **Audit Access**: Review immutable `public.audit_log` records in `/users` (Audit Log tab) — including privileged `VIEW_SALARY` accesses documented in [`docs/security/hr-pii-audit.md`](./hr-pii-audit.md) — and inspect HTTP 401/403/429 logs.
3. **Scan Code & Dependencies**: Cross-reference [`docs/security/sast-codeql-report.md`](./sast-codeql-report.md) and [`docs/security/dependency-audit.md`](./dependency-audit.md), and confirm TruffleHog (`ci.yml`) and CodeQL (`codeql.yml`) report zero active leaks.

---

## 7. Post-Incident Review & Local Verification

### 7.1 Post-Incident Checklist (Within 48 Hours of SEV-1/SEV-2)
- Document timeline (detection, mitigation, resolution), root cause, customer impact, and structured log/metric evidence.
- Add regression unit/integration tests covering the failure mode in `server.test.js`, `middleware/error-handler.test.js`, or `tests/qa-unit/`.
- Update alert thresholds or runbook steps if detection lagged behind impact.

### 7.2 Verification Commands
Run the local health probe and full test/lint verification suite:
```bash
# 1. Start API and query health check (expect HTTP 200 OK and response time < 50ms)
curl -i -w "\ntime_total: %{time_total}s\n" http://localhost:3000/api/health

# 2. Run static syntax, migration, unit, and build checks
npm run lint
npm run verify:migrations
npm test
npm run test:unit
npm run build
```
