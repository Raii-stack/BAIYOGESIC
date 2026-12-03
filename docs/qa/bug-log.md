# Sprint 1 Bug Log

## BUG-001: Registration returns 503 for a valid request
**Severity:** High | **Status:** Resolved (verified 2026-12-03) | **Found by:** Prince Nelson J. Aguinaldo Jr. | **Test:** TC-AUTH-01

**Environment:** local API (`npm run api:dev`), branch main, test Supabase project

**Steps to Reproduce:**
1. Start the API.
2. Send `POST /api/auth/register` with body
   `{ "firstName": "QA", "lastName": "Tester", "email": "qa+test@test.com" }`

**Expected:** 201 with `{ success: true }`.

**Actual:** 503
`{ "success": false, "error": { "message": "Server authentication credentials are not authorized to read app_user", "statusCode": 503 } }`

**Suspected cause:** `register` in `controllers/auth-controller.js` reads `app_user` with `supabase` (SUPABASE_KEY), while `login` uses `authSupabase` (service role). The read is denied with error code 42501.

**Related concern (to check after the fix):** `register` never inserts the new user into `app_user`, so even a 201 would not create an account.

**Screenshot/log:** attach a screenshot of the failing Jest output.

**Resolution (verified 2026-12-03):** `register` in `controllers/auth-controller.js` now performs the `app_user` read and insert through the PostgreSQL pool (`requirePool()` / `client.query`), not the Supabase key, so the `42501` authorization failure no longer occurs. The Sprint 4 E2E suite (`tests/integration/e2e-erp-workflow.test.js`) registers a new account and receives `201 Created` with a `pending` status. No open P1/P2 impact.

![BUG-001](<Screenshot 2026-10-20 232247.png>)

## BUG-002: Forgot-password and reset-password endpoints still exposed after feature removal
**Severity:** Medium | **Status:** Resolved (verified 2026-12-03) | **Found by:** Prince Nelson J. Aguinaldo Jr. | **Tests:** `tests/integration/auth.test.js` (Removed features stay removed)

**Environment:** local API (`npm run api:dev`), branch main, test Supabase project

**Steps to Reproduce:**
1. Start the API.
2. Send `POST /api/auth/forgot-password` with body `{ "email": "x@test.com" }`.
3. Send `POST /api/auth/reset-password` with body `{ "email": "x@test.com" }`.

**Expected:** Both return 404, because the team removed forgot-password and registration from scope on 10/26/2026.

**Actual:** 
- `forgot-password` returns **200**.
- `reset-password` returns **400** (it validates the request, so the route exists).
- `register` correctly returns 404.

**Impact:** Removed features remain reachable. Possible token creation in `password_reset_token` [confirm from SQL check: new rows appeared / no new rows]. Unused auth endpoints add attack surface.

**Suggested fix:** Remove the routes (and the unused controller code) or confirm they are intentionally kept.

**Evidence:** screenshots of the failing test output and the `password_reset_token` query.

**Resolution (verified 2026-12-03):** The product decision was reversed — registration and password recovery were **re-integrated** per Guide §3.1. `tests/integration/auth.test.js` now asserts these endpoints are present and validate input (`register` → `400` on missing fields, `forgot-password` → `400` on invalid email, `reset-password` → `400` on missing token/short password). The routes are intentionally retained, so there is no unauthorized-exposure defect. No open P1/P2 impact.

![alt text](image.png)

## BUG-003: Playwright E2E runner does not start the application
**Severity:** Medium | **Status:** Resolved | **Found by:** Test Engineer | **Test:** `npm run test:e2e`

**Environment:** local Windows development environment, Node.js 24.22.0

**Steps to Reproduce:**
1. Stop the frontend and API development servers.
2. Run `npm run test:e2e`.

**Expected:** Playwright starts the app and runs browser tests against its configured base URL.

**Actual:** Browser tests failed with `net::ERR_CONNECTION_REFUSED` at `http://127.0.0.1:5173`; the Playwright configuration did not declare a `webServer`.

**Fix:** Configure Playwright to use the existing `npm run dev` launcher and bind Vite to `127.0.0.1` so the readiness URL and server address match.

**Verification:** `npx playwright test tests/e2e/ui-consistency.spec.js --config=playwright.config.js` passed all 10 tests. The full E2E suite was not green during this run; see the S1-TST-06 report.

**Screenshot/log:** No browser screenshot applies because the failure occurred before a page loaded. The terminal failure was captured during the test run; Playwright's failure artifacts were cleared by the subsequent passing run.

## BUG-004: UI consistency E2E mock omits registration notifications
**Severity:** Low | **Status:** Resolved | **Found by:** Test Engineer | **Test:** `tests/e2e/ui-consistency.spec.js`

**Environment:** local Playwright run against Vite

**Steps to Reproduce:**
1. Run the UI consistency Playwright spec with its API mock enabled.
2. Load an authenticated workspace page.

**Expected:** All API requests used by the page receive mocked responses, allowing the UI assertions to run.

**Actual:** The mock threw `Unhandled API: /api/auth/registration-notifications`, causing the workspace and pagination tests to fail before completing their assertions.

**Fix:** Add the endpoint to the shared E2E mock with an empty notifications response.

**Verification:** The UI consistency spec passed all 10 tests after the mock was added.

**Screenshot/log:** No screenshot was retained; Playwright cleared the failed-run artifacts after the passing rerun. The earlier failure message is recorded in the S1-TST-06 report.

## BUG-005: Missing fallback Supabase environment variables in test setup causes module import failure in auth-routes and db-config tests
**Severity:** Medium | **Status:** Resolved | **Found by:** Prince Nelson J. Aguinaldo Jr. (Test Engineer) | **Tests:** `routes/auth-routes.test.js`, `lib/db-config.test.js`

**Environment:** local API test runner (`npm test`), Node.js 24.22.3, macOS

**Steps to Reproduce:**
1. Clone repository to an environment without a populated `.env` file.
2. Run `npx vitest run routes/auth-routes.test.js lib/db-config.test.js`.

**Expected:** All unit tests pass using mock database configuration.

**Actual:** Test runner caught unhandled error during module import:
`Error: SUPABASE_URL and SUPABASE_KEY must be configured` at `db.js:32:9`.

**Fix:** Add safe fallback mock credentials (`https://mock-test.supabase.co` and `mock-test-key`) in `src/test-setup.js` when `process.env.SUPABASE_URL` and `process.env.SUPABASE_KEY` are not already defined by the execution environment.

**Verification:** `routes/auth-routes.test.js` and `lib/db-config.test.js` pass with 100% success rate without requiring local secret files.

---

# Sprint 2 Regression Log

**Regression Date:** 2026-11-26 | **Tester:** @princenelson | **Suite:** `npm test`, `npm run test:unit`, `npm run lint`, `npm run verify:migrations`, `npm run build`

No new Sprint 2 defects were discovered during full regression testing across auth, session, RBAC, CRM, and Inventory suites. `BUG-005` remains verified and resolved (`routes/auth-routes.test.js` and `lib/db-config.test.js` pass without a local `.env` secret file). See [S2-TST-05-06-test-report.md](S2-TST-05-06-test-report.md) for the full Sprint 2 QA Sign-off report.

---

# Sprint 3 Regression Log

**Regression Date:** 2026-12-03 | **Tester:** @princenelson | **Suite:** `npm test`, `npm run test:unit`, `npm run lint`, `npm run verify:migrations`, `npm run build`

No new Sprint 3 defects were discovered during full regression testing across Auth, CRM, Inventory, and HR modules (114 Vitest files / 817 tests passed; 15 Jest QA unit suites / 165 tests passed). See [S3-TST-05-06-test-report.md](S3-TST-05-06-test-report.md) for the Sprint 3 QA Sign-off report.

---

# Sprint 4 Regression Log

**Regression Date:** 2026-12-03 | **Tester:** @princenelson | **Suite:** `npm test`, `npm run lint`

No new Sprint 4 defects were discovered during Reports Accuracy (S4-TST-03) and End-to-End ERP Workflow (S4-TST-04) verification. Full Vitest regression: **116 files / 854 tests passed, 0 failed** (+30 new tests: 27 report-accuracy, 3 E2E workflow). Lint passed (45 files). A single transient `SalesManagementPage` timeout under full parallel load passed on re-run and is classified as an environment flake, not a regression. See [S4-TST-03-04-test-report.md](S4-TST-03-04-test-report.md) for the Sprint 4 QA Sign-off report.

---

# Sprint 4 Final Regression Log (S4-TST-05 & S4-TST-06)

**Regression Date:** 2026-12-03 | **Tester:** @princenelson | **Suite:** `npm test`, `npm run test:unit`, `npm run lint`, `npm run verify:migrations`, `npm run build`

Full end-to-end regression across Auth, CRM, Inventory, HR, Sales, and Reports passed with zero regressions:

- **Vitest:** 116 files / **854 tests passed, 0 failed**.
- **Jest QA unit:** 15 suites / **165 tests passed**.
- **Lint:** 45 JavaScript files valid.
- **Migrations:** all SQL migrations verified.
- **Build:** `vite build` succeeded (only a non-blocking chunk-size advisory).

**Defect status:** `BUG-001` and `BUG-002` re-verified and closed as **Resolved** (see entries above). **Zero open P1/P2 defects.** A pre-existing load-related flake in `src/pages/SalesManagementPage.test.tsx` (default 1000 ms `findBy` timeout under full parallel jsdom load) was hardened to the repo-standard 5000 ms timeout plus `waitFor`; this is a test-stability fix only, with no product or assertion-behavior change. See [final-test-sign-off.md](final-test-sign-off.md) for the Final QA Sign-off.
