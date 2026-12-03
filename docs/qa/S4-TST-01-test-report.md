# S4-TST-01: Sales Transactions & Unit Price-as-of-Date Calculation Test Report

**Document ID:** S4-TST-01  
**Assignee:** [@princenelson](https://github.com/princenelson) (Test Engineer)  
**Module:** HOPE, Inc. ERP (BAIYOGESIC) — Sales Transactions & Pricing  
**Prerequisites:** [#71](https://github.com/Raii-stack/BAIYOGESIC/issues/71) (Sales Transactions API & UI), [#72](https://github.com/Raii-stack/BAIYOGESIC/issues/72) (Sales Queries)  
**Execution Date:** 2026-12-03  
**Status:** Verified — 100% Pass Rate (Zero Regressions)

---

## 1. Executive Summary & Scope

This report documents automated integration, unit, and UI test coverage for Sales Transactions and Unit Price-as-of-Date calculations:
1. **Single & Multiple Line Item Sales Creation:** `POST /api/sales` creating sales headers and line items (`salesdetail`), allocating sequential `transno`, and computing subtotals from active unit prices effective on `salesdate`.
2. **Historical Price-as-of-Date Resolution:** `GET /api/sales/price-lookup` and `lookupUnitPriceAsOfDate` / `lookupPriceAsOfDate` resolving the latest non-deleted `pricehist` tier with `effdate <= salesdate`.
3. **Edge Cases & Boundary Validation:** Zero/negative line quantities (`400 Bad Request`), invalid/nonexistent product codes, pre-catalog `salesdate` (`404 Not Found`), RBAC enforcement (`403 Forbidden`), and `roundCurrency` / 12% VAT / line-item total calculations.

---

## 2. Target Files & Coverage Matrix

| Layer | File Path | Verified Scenarios |
|---|---|---|
| **Backend Sales Integration** | `tests/integration/sales-api.test.js` | Single-line & multi-line sales creation (`201 Created`), historical price tier switching across `effdate` boundaries (`2026-05-15` vs `2026-09-15`), zero quantity (`400`), invalid product code (`400+`), pre-catalog `salesdate` (`404`), `403` RBAC, and `calculateLineTotal` / `calculateOrderTotals` (12% VAT) formula parity. |
| **Backend Calculations** | `lib/sales-calculations.test.js` | `roundCurrency(0.1 + 0.2) === 0.3`, `calculateLineTotal`, `calculateOrderTotals`, `getPaymentStatus`, `lookupUnitPriceAsOfDate`, and sequential transaction/receipt number generation. |
| **Frontend Sales Pages** | `src/pages/SalesManagementPage.test.tsx`, `src/lib/sales.test.ts` | `CreateSalePage` price-as-of-date lookup, zero-item & zero-quantity validation, quick-add & multi-line submission, server pagination, payment recording, and archive/restore flows. |

---

## 3. Execution Results

- **Targeted Sales Suites (`npx vitest run tests/integration/sales-api.test.js src/pages/SalesManagementPage.test.tsx lib/sales-calculations.test.js`):** **3 files passed, 27 tests passed** (`11` in `sales-api.test.js`, `10` in `SalesManagementPage.test.tsx`, `6` in `sales-calculations.test.js`).
- **Full Regression Suite (`npm test`):** **114 test files passed, 822 tests passed, 0 failed**.

---

## 4. Defect Summary

No new defects were discovered during S4-TST-01 verification. Existing defect tracking remains in [bug-log.md](bug-log.md).
