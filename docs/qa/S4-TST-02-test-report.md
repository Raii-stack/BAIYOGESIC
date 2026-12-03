# S4-TST-02: Payment Processing & Transaction Balance Reductions Test Report

**Document ID:** S4-TST-02  
**Assignee:** [@princenelson](https://github.com/princenelson) (Test Engineer)  
**Module:** HOPE, Inc. ERP (BAIYOGESIC) — Sales Payments & Balances  
**Prerequisites:** [#74](https://github.com/Raii-stack/BAIYOGESIC/issues/74) (Payment Recording API & UI)  
**Execution Date:** 2026-12-03  
**Status:** Verified — 100% Pass Rate (Zero Regressions)

---

## 1. Executive Summary & Scope

This report documents automated verification of payment application rules against sales transactions (`POST /api/sales/:transno/payments`):
1. **Partial Payments:** Valid partial payments reduce the open balance and transition payment status to `Partial`.
2. **Full Balance Payments:** Paying the exact remaining balance transitions balance to `0` (`$0.00`), updates status to `Paid`, and disables further payment triggers in the UI.
3. **Overpayment & Invalid Input Rejection:** Payments exceeding the remaining balance, zero/negative amounts, or invalid payment methods return **HTTP 400 Bad Request** and keep the `Record Payment` modal open with clear error feedback.

---

## 2. Target Files & Coverage Matrix

| Layer | File Path | Verified Scenarios |
|---|---|---|
| **Backend Sales Integration** | `tests/integration/sales-api.test.js` | Partial payment (`$10.00` on `$27.50` → `$17.50` `Partial`), overpayment (`$18.00` → `400 Bad Request`), zero payment (`$0.00` → `400 Bad Request`), invalid payment method (`400 Bad Request`), and exact remaining balance (`$17.50` → `$0.00` `Paid`, `201 Created`). |
| **Backend Sales Controller** | `controllers/sales-controller.test.js` | Payment method validation and overpayment guard (`"Payment cannot exceed the remaining balance."`). |
| **Frontend Sales Page & Modal** | `src/pages/SalesManagementPage.test.tsx`, `src/components/sales/RecordPaymentModal.test.tsx` | Partial payment balance update, overpayment `400` inline error preserving modal form, full balance payment marking row `Paid` and disabling `Record payment` button. |
| **Balance & Status Calculations** | `lib/sales-calculations.test.js`, `src/lib/sales.test.ts` | `getPaymentStatus`, `getSaleBalance`, and `calculateOrderTotals` clamped balance & `Unpaid`/`Partial`/`Paid` transitions. |

---

## 3. Execution Results

- **Targeted Payment & Sales Suites (`npx vitest run tests/integration/sales-api.test.js src/pages/SalesManagementPage.test.tsx src/components/sales/RecordPaymentModal.test.tsx`):** **3 files passed, 24 tests passed** (`12` in `sales-api.test.js`, `11` in `SalesManagementPage.test.tsx`, `1` in `RecordPaymentModal.test.tsx`).
- **Full Regression Suite (`npm test`):** **114 test files passed, 824 tests passed, 0 failed**.

---

## 4. Defect Summary

No new defects were discovered during S4-TST-02 verification. Existing defect tracking remains in [bug-log.md](bug-log.md).
