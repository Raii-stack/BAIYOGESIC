# S4-TST-03 & S4-TST-04: Reports Accuracy & End-to-End ERP Workflow Test Report

**Document ID:** S4-TST-03 & S4-TST-04  
**Assignee:** [@princenelson](https://github.com/princenelson) (Test Engineer)  
**Module:** HOPE, Inc. ERP (BAIYOGESIC) — Reports & Full ERP Lifecycle  
**Prerequisites:** [#73](https://github.com/Raii-stack/BAIYOGESIC/issues/73) (Sales), [#75](https://github.com/Raii-stack/BAIYOGESIC/issues/75) (Reports), [#77](https://github.com/Raii-stack/BAIYOGESIC/issues/77) (Payments), [#78](https://github.com/Raii-stack/BAIYOGESIC/issues/78) (Soft Delete)  
**Execution Date:** 2026-12-03  
**Status:** Verified — 100% Pass Rate (Zero Regressions)

---

## 1. Executive Summary & Scope

This report documents automated verification of the seven system reports and the complete end-to-end ERP lifecycle:

1. **Report Calculation Accuracy (S4-TST-03):** All 7 reports (`Top Customers`, `Product Master List`, `Top Products`, `Active Employees`, `All Employees`, `Employee Job History`, `Top Sales`) validated against hand-computed business formulas — `ROUND(SUM(quantity * unitprice), 2)`, price-as-of-`salesdate` tier resolution, `ROW_NUMBER()` ranking with tiebreakers, date-range filtering, and Top N limits.
2. **End-to-End ERP Workflow (S4-TST-04):** Full lifecycle automation — **Register → Approve → Assign Rights → Login → Sell → Pay → Run Reports** — driven through the real Express application against a single stateful in-memory `public` schema mock.
3. **Permission & Boundary Coverage:** HTTP `403 Forbidden` for missing report rights, HTTP `409 Conflict` for archiving a sale with recorded payments, HTTP `400 Bad Request` for invalid dates/limits/unknown employees, plus empty-list and date-range boundaries.

---

## 2. Target Files & Coverage Matrix

| Layer | File Path | Verified Scenarios |
|---|---|---|
| **Report Accuracy (Backend)** | `tests/integration/reports-accuracy.test.js` | All 7 report calculations, historical price-as-of-`salesdate`, ranking/tiebreakers, `startDate`/`endDate` filtering, Top N `limit`, empty-range `200`, invalid date/`limit`/inverted-range `400`, unknown employee `400`, per-report `403` permission matrix, and `peopleScope` self-scoping for non-superadmin viewers. |
| **End-to-End Workflow (Full Stack)** | `tests/integration/e2e-erp-workflow.test.js` | `Register` (`201` pending) → pending-login `403` → `Approve` (`200` active) → `Assign Rights` (`200`) → `Login` (`200` cookie) → `Sell` (`201`, price-as-of-date) → `Pay` (`201` partial) → `Run Reports` (`200` accurate totals); report `403` without rights; archive-with-payments `409`. |
| **Existing Regression Anchors** | `tests/integration/reports-api.test.js`, `controllers/report-controller.test.js`, `src/pages/ReportsPage.test.tsx`, `tests/integration/sales-api.test.js` | Re-verified unchanged (report routes, filters, UI tabs/filters, sales/payment formulas). |

---

## 3. Execution Results

- **Targeted Report & E2E Suites (`npx vitest run tests/integration/reports-accuracy.test.js tests/integration/e2e-erp-workflow.test.js tests/integration/reports-api.test.js tests/integration/sales-api.test.js controllers/report-controller.test.js src/pages/ReportsPage.test.tsx`):** **6 files passed, 64 tests passed**.
- **Full Regression Suite (`npm test`):** **116 test files passed, 854 tests passed, 0 failed** (up from 824 — **+30 new tests**: 27 report-accuracy, 3 E2E workflow).
- **JavaScript Syntax Lint (`npm run lint`):** **PASS** — 45 JavaScript files verified.

> Note: One transient failure in `src/pages/SalesManagementPage.test.tsx` (a load-related timeout under full parallel jsdom load) was observed on the first full run; it passed in isolation and on the immediate full-suite re-run. It is unrelated to these changes (no source or test files for that page were modified) and is classified as an environment flake, not a regression.

---

## 4. Acceptance Criteria Verification

| Acceptance Criterion | Result | Evidence |
|---|---|---|
| Validate calculation accuracy and date-filtering across all 7 reports. | **PASS** | `reports-accuracy.test.js` asserts exact totals, rankings, price-as-of-date, and date/limit filtering for every report. |
| Implement automated E2E test executing the full ERP lifecycle from account creation to report generation. | **PASS** | `e2e-erp-workflow.test.js` drives Register→Approve→Assign Rights→Login→Sell→Pay→Reports through the real app. |
| Assert correct permission blocks when generating reports without appropriate rights. | **PASS** | Per-report `403` matrix in both suites; E2E confirms default-rights employee is blocked (`403`) on all report endpoints. |

---

## 5. Defect Summary

No new defects were discovered during S4-TST-03 & S4-TST-04 verification. Existing defect tracking remains in [bug-log.md](bug-log.md).

---

## 6. QA Sign-Off

All Sprint 4 report-accuracy and end-to-end lifecycle acceptance criteria are **verified and approved** for Sprint 4 Review.