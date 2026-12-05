# HR Sensitive PII Protection & Privileged Salary Read Audit Trail

## 1. Overview & Regulatory Compliance
In compliance with data privacy regulations (GDPR, HIPAA, and Philippine Data Privacy Act of 2012) and security audit standards, HOPE Inc. ERP implements defense-in-depth controls around Human Resources personally identifiable information (PII) and compensation data:
1. **HR PII Data Classification**: Strict separation of public profile fields and sensitive/restricted identifiers.
2. **Field-Level Salary Masking**: Automated server-side projection of `NULL::numeric AS salary` for callers lacking explicit salary read rights.
3. **Audit Context & Lifecycle Tracking**: Enforcement of `withAudit()` across all write operations (`POST`, `PUT`, `PATCH`, `DELETE`) with before/after state diffing.
4. **Case-Insensitive PII Redaction in Server Logs**: Automated masking of sensitive HR fields across objects, nested structures, arrays, and HTTP request URLs.
5. **Privileged Salary Access Auditing**: Non-blocking audit trail generation in `public.audit_log` whenever authorized personnel view unmasked salary figures.

---

## 2. HR Data Classification & Access Control Matrix

### 2.1 Classification Schema
| Classification Level | Fields | Security Treatment |
|---|---|---|
| **Public HR Profile** | `empno`, `firstname`, `lastname`, `email`, `gender`, `deptname`, `jobdesc`, `hiredate` | Accessible to authenticated employees with directory access. |
| **Sensitive PII** | `birthdate`, `sepdate`, `tin`, `ssn` | Masked in standard queries and redacted from diagnostics (`[REDACTED]`). |
| **Restricted Financial** | `salary`, compensation tier | Restricted strictly to `superadmin`, `administrator`, and HR managers holding `HR.view_salary`. Projected as `null` for all other roles. |

### 2.2 Role-Based Access Control (RBAC) Matrix
| Endpoint / Operation | Public Employee | HR Staff (`HR.view_salary`) | Administrator / Superadmin |
|---|---|---|---|
| `GET /api/employees` | Salary masked (`null`) | Full numeric salary | Full numeric salary |
| `GET /api/employees/:empno` | Salary masked (`null`) | Full numeric salary + Audit | Full numeric salary + Audit |
| `GET /api/employees/:empno/job-history` | Salary masked (`null`) | Full numeric salary + Audit | Full numeric salary + Audit |
| `POST /api/employees` (Create) | Forbidden (`403`) | Permitted (Audited `ADD`) | Permitted (Audited `ADD`) |
| `PUT /api/employees/:empno` (Update) | Forbidden (`403`) | Permitted (Audited `EDIT`) | Permitted (Audited `EDIT`) |
| `POST /api/employees/:empno/promotion` | Forbidden (`403`) | Permitted (Audited `EDIT`) | Permitted (Audited `EDIT`) |
| `DELETE /api/employees/:empno` (Archive) | Forbidden (`403`) | Permitted (Audited `ARCHIVE`) | Permitted (Audited `ARCHIVE`) |
| `PATCH /api/employees/:empno/restore` | Forbidden (`403`) | Permitted (Audited `RESTORE`) | Permitted (Audited `RESTORE`) |

---

## 3. Transactional Audit Context (`withAudit`)
All employee record mutations and job history adjustments are wrapped in `withAudit(username, callback)`:

```javascript
async function withAudit(username, callback) {
  const client = await requirePool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT set_config($1, $2, true)', ['app.username', username || 'anonymous']);
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
```

### Job History Salary Audit Capture
When an employee promotion or salary adjustment occurs via `POST /api/employees/:empno/promotion`, `controllers/employee-controller.js` explicitly logs both previous and updated values into `public.audit_log`:
```sql
INSERT INTO public.audit_log
  (table_name, action, record_key, old_values, new_values, action_by, action_at)
VALUES
  ('jobhistory', 'EDIT', $1, $2::jsonb, $3::jsonb, $4, CURRENT_TIMESTAMP);
```
- `record_key`: Target employee number (`empno`)
- `old_values`: Previous position details, department, effective date, and salary
- `new_values`: Updated position details, department, effective date, and new salary
- `action_by`: Authenticated user email or user ID

---

## 4. PII Sanitization & Log Masking (`middleware/logger.js`)
All HTTP request bodies, diagnostics, and structured logs pass through `sanitize()`. Keys are matched case-insensitively (`key.toLowerCase()`) against sensitive identifiers:

| Field Category | Redacted Keys | Masking Value |
|---|---|---|
| **Credentials & Auth** | `password`, `currentpassword`, `newpassword`, `password_hash`, `token_hash`, `token`, `verificationcode`, `access_token`, `secret`, `authorization`, `cookie` | `[REDACTED]` |
| **National IDs** | `ssn`, `tin` | `[REDACTED]` |
| **HR PII & Dates** | `salary`, `birthdate`, `sepdate` | `[REDACTED]` |

### Query Parameter Redaction (`redactUrlQuery`)
URL query strings logged by `requestLogger` strip sensitive parameters (`token`, `key`, `secret`, `password`) using URL query parsing, preventing accidental exposure of reset tokens or API keys in centralized server logs.

---

## 5. Privileged Salary Read Audit Trail (`controllers/employee-controller.js`)
When an authorized user with privileged compensation access accesses employee compensation details via:
- `GET /api/employees/:empno`
- `GET /api/employees/:empno/job-history`

A non-blocking audit record is automatically dispatched into `public.audit_log`:

```sql
INSERT INTO public.audit_log
  (table_name, action, record_key, new_values, action_by, action_at)
VALUES
  ('employee', 'VIEW_SALARY', $1, $2::jsonb, $3, CURRENT_TIMESTAMP);
```

### Schema & Payload
- `table_name`: `'employee'`
- `action`: `'VIEW_SALARY'`
- `record_key`: The target employee's employee number (`empno`)
- `action_by`: Username or email of the authenticated requester
- `new_values`: JSON object containing:
  - `empno`: Target employee number
  - `accessed_at`: ISO 8601 access timestamp
  - `stamp`: Formatted audit stamp (`VIEW <username>`)

### Reliability Design
Salary read audit writes are **non-blocking**: if logging fails due to transient database contention, the read query succeeds and the error is logged to diagnostic output, avoiding user disruption while maintaining comprehensive accountability.
