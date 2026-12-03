# S2-TST-07: Sprint 2 Automated API Smoke & Edge-Case Test Summary

**Document ID:** S2-TST-07  
**Assignee:** [@princeaguinaldo](https://github.com/princeaguinaldo) (Test Engineer)  
**Module:** HOPE, Inc. ERP (BAIYOGESIC) — CRM & Inventory API  
**Prerequisites:** [#29](https://github.com/Raii-stack/BAIYOGESIC/issues/29) (Sprint 1 QA Test Plan & Acceptance Criteria), [#54](https://github.com/Raii-stack/BAIYOGESIC/issues/54) (Test Cases: Customer, Product, Price History)  
**Execution Date:** 2026-12-03  
**Status:** Verified — 100% Pass Rate

---

## 1. Executive Summary

Automated Vitest integration smoke and edge-case tests in `tests/integration/crm-inventory.test.js` validate error handling, boundary conditions, authentication/permission enforcement, and referential integrity across Customer, Product, and Price History endpoints.

---

## 2. Test Scenarios & Verification Matrix

| Scenario | Endpoint / Handler | Expected HTTP Status | Result |
|---|---|---|---|
| **Unauthenticated requests** | `/api/customers`, `/api/products` (`authenticate` middleware) | **401 Unauthorized** | **Pass** |
| **Customer invalid payment term** | `POST /api/customers` (`payterm: '90D'`) | **400 Bad Request** | **Pass** |
| **Product zero or negative price** | `POST /api/products` (`unitprice: 0`, `unitprice: -10.5`) | **400 Bad Request** | **Pass** |
| **Soft-delete customer with active sales** | `DELETE /api/customers/:custno` (active `public.sales` or `P0001` trigger) | **409 Conflict** | **Pass** |
| **Soft-delete product with active sales** | `DELETE /api/products/:prodcode` (active `public.salesdetail` or `P0001` trigger) | **409 Conflict** | **Pass** |
| **Price history lookup for today** | `lookupProductPrice` with omitted `salesdate` (defaults to `Asia/Manila` today) | **200 OK** | **Pass** |
| **RBAC permission enforcement** | `requirePermission` on CRM & Inventory read/write/delete routes | **403 Forbidden** | **Pass** |

---

## 3. Execution Results

- **Targeted Suite (`npx vitest run tests/integration/crm-inventory.test.js`):** **1 file passed, 79 tests passed, 0 failed**.
- **Full Regression Suite (`npm test`):** **114 test files passed, 817 tests passed, 0 failed**.
