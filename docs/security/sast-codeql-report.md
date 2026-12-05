# Static Application Security Testing (SAST) — CodeQL Integration

## 1. Overview
HOPE, Inc. ERP integrates GitHub CodeQL Static Application Security Testing (SAST) in [`.github/workflows/codeql.yml`](../../.github/workflows/codeql.yml) to continuously analyze backend JavaScript (`Express`, controllers, middleware, scripts) and frontend TypeScript/React (`src/`) for security vulnerabilities, injection flaws, insecure API patterns, and code quality issues.

---

## 2. Workflow Configuration

| Setting | Value | Rationale |
|---|---|---|
| **Languages** | `javascript-typescript` | Covers Node.js/Express backend (`.js`) and React/Vite frontend (`.ts`, `.tsx`). |
| **Query Suites** | `security-extended`, `security-and-quality` | Combines high-precision security rules with broader CWE coverage (injection, XSS, prototype pollution, path traversal, weak crypto) and maintainability checks. |
| **Build Mode** | `none` | Native JavaScript/TypeScript extraction without requiring a compiled binary build step. |
| **Push / PR Triggers** | `main`, `test` | Blocks insecure code patterns before promotion to `test` or `main`. |
| **Scheduled Scan** | `30 1 * * 1` (Weekly Monday 01:30 UTC) | Detects newly published CodeQL queries against the resting codebase. |
| **Permissions** | `security-events: write`, `contents: read` | Least-privilege permissions to publish SARIF alerts to GitHub Code Scanning. |

---

## 3. Targeted Vulnerability Classes & Existing Mitigations

CodeQL's `security-extended` and `security-and-quality` packs inspect the repository across key OWASP Top 10 risk categories:

1. **SQL Injection (`js/sql-injection`)**:
   - Backend PostgreSQL queries in `controllers/` consistently use parameterized `$1, $2, ...` bindings via `pg` pools and scoped identifier helpers (`employeeSelect`, column allowlists).
2. **Cross-Site Scripting & Open Redirects (`js/xss`, `js/server-side-unvalidated-url-redirection`)**:
   - React TSX views escape interpolated JSX expressions by default; Express API endpoints return strict JSON envelopes and enforce `helmet` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`).
3. **Broken Access Control & CORS (`js/cors-misconfiguration-for-credentials`)**:
   - [`server.js`](../../server.js) enforces explicit origin validation (`CLIENT_ORIGIN`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, and `^https:\/\/baiyogesic-[a-z0-9-]+\.vercel\.app$`) instead of permissive wildcards.
4. **Brute-Force & Missing Rate Limiting (`js/missing-rate-limiting`)**:
   - [`middleware/rate-limiter.js`](../../middleware/rate-limiter.js) applies `apiLimiter` across `/api`, `activityLimiter` on telemetry endpoints, and strict `authLimiter` (10 req / 15 min) on unauthenticated credential endpoints.
5. **Sensitive Data Exposure in Logs (`js/clear-text-logging`)**:
   - [`middleware/logger.js`](../../middleware/logger.js) applies case-insensitive `sanitize()` key masking and URL query parameter redaction (`redactUrlQuery()`).

---

## 4. Operational Triage & Remediation Workflow

1. **Automated Scan**: Every push/PR to `test` or `main` and every Monday at `01:30 UTC` executes the `CodeQL SAST` workflow.
2. **SARIF Upload**: Findings are uploaded to **GitHub Security -> Code scanning alerts**.
3. **Triage SLA**:
   - **Critical / High severity**: Remediate or dismiss with documented justification prior to PR merge.
   - **Medium / Note severity**: Track as Sprint DevSecOps backlog items and verify fixes with unit/integration tests.
4. **Local Pre-Flight Check**:
   ```bash
   npm run lint
   npm run test:unit
   npx vitest run scripts/project-automation.test.js
   ```
