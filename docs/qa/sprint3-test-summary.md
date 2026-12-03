# S3-TST-07: Sprint 3 Automated Security & Permission Test Summary

**Document ID:** S3-TST-07  
**Assignee:** [@princeaguinaldo](https://github.com/princeaguinaldo) (Test Engineer)  
**Module:** HOPE, Inc. ERP (BAIYOGESIC) — Human Resources Security & Promotions  
**Prerequisites:** [#62](https://github.com/Raii-stack/BAIYOGESIC/issues/62) (Department, Job, Employee CRUD), [#66](https://github.com/Raii-stack/BAIYOGESIC/issues/66) (Job History Promotions)  
**Execution Date:** 2026-12-03  
**Status:** Verified — 100% Pass Rate

---

## 1. Executive Summary

Automated Vitest integration tests in `tests/integration/hr-security.test.js` validate Human Resources permission boundaries, field-level salary redaction (`NULL::numeric AS salary` / `salary: null`), job history authorization, career promotion duplicate effective date validation, and department archive referential integrity.

---

## 2. Test Scenarios & Verification Matrix

| Scenario | Endpoint / Handler | Expected HTTP Status | Result |
|---|---|---|---|
| **Account without View Salary right** | `GET /api/employees`, `GET /api/employees/:empno`, `GET /api/employees/:empno/job-history` | **200 OK** with `salary: null` | **Pass** |
| **Admin / Superadmin / HR Manager with salary right** | `GET /api/employees`, `GET /api/employees/:empno`, `GET /api/employees/:empno/job-history` | **200 OK** with unredacted `salary` | **Pass** |
| **Account without View Job History right** | `GET /api/employees/:empno/job-history` | **403 Forbidden** | **Pass** |
| **Unauthenticated job history request** | `GET /api/employees/:empno/job-history` | **401 Unauthorized** | **Pass** |
| **Promotion with duplicate effective date** | `POST /api/employees/:empno/job-history` | **400 Bad Request** | **Pass** |
| **Delete department with active employees** | `DELETE /api/employees/departments/:deptcode` | **409 Conflict** | **Pass** |

---

## 3. Execution Results

- **Targeted Suite (`npx vitest run tests/integration/hr-security.test.js`):** **1 file passed, 11 tests passed, 0 failed**.
- **Full Regression Suite (`npm test`):** **114 test files passed, 819 tests passed, 0 failed**.
