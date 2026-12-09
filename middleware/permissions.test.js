// @vitest-environment node
import { describe, expect, test, vi } from 'vitest';
import { requirePermission, isSuperAdminRole, isAdminOrSuperAdmin, canViewAuditStamp } from './permissions';

function invokePerm(user, moduleName, action) {
  const req = { user };
  let statusCode = 200;
  let body;
  const res = {
    status(code) { statusCode = code; return this; },
    json(payload) { body = payload; return this; },
  };
  const next = vi.fn();
  requirePermission(moduleName, action)(req, res, next);
  return { allowed: next.mock.calls.length === 1, statusCode, body };
}

describe('middleware/permissions ([S3-DEV-08])', () => {
  test('normalizes module aliases and HR View Job History action variants', () => {
    const historyViewer = { role: 'employee', rights: ['hr.view_job_history'] };
    expect(invokePerm(historyViewer, 'Human Resources', 'View Job History').allowed).toBe(true);
    expect(invokePerm(historyViewer, 'hr', 'hr.view_job_history').allowed).toBe(true);
    expect(invokePerm(historyViewer, 'HR', 'view_job_history').allowed).toBe(true);
    expect(invokePerm(historyViewer, 'HR', 'salary').allowed).toBe(false);

    const crmReader = { role: 'user', permissions: ['customers.access'] };
    expect(invokePerm(crmReader, ' customers ', 'view').allowed).toBe(true);
    expect(invokePerm(crmReader, 'products', 'view').allowed).toBe(false);
  });

  test('restricts it_admin strictly to Users view, edit, and approve', () => {
    const itAdmin = { role: 'it_admin' };
    expect(invokePerm(itAdmin, 'Users', 'view').allowed).toBe(true);
    expect(invokePerm(itAdmin, 'Users', 'edit').allowed).toBe(true);
    expect(invokePerm(itAdmin, 'Users', 'approve').allowed).toBe(true);
    expect(invokePerm(itAdmin, 'Users', 'delete').allowed).toBe(false);
    expect(invokePerm(itAdmin, 'HR', 'view').allowed).toBe(false);
    expect(invokePerm(itAdmin, 'HR', 'salary').allowed).toBe(false);
    expect(invokePerm(itAdmin, 'Sales', 'view').allowed).toBe(false);
  });

  test('enforces audit.restore + module view across CRM, Inventory, HR, and Sales', () => {
    expect(invokePerm({ role: 'employee', rights: ['sales.access', 'audit.restore'] }, 'Sales', 'restore').allowed).toBe(true);
    expect(invokePerm({ role: 'employee', rights: ['customers.access', 'audit.restore'] }, 'CRM', 'restore').allowed).toBe(true);
    expect(invokePerm({ role: 'employee', rights: ['products.access', 'audit.restore'] }, 'Inventory', 'restore').allowed).toBe(true);
    expect(invokePerm({ role: 'employee', rights: ['hr.access', 'audit.restore'] }, 'HR', 'restore').allowed).toBe(true);

    // Delete right alone never grants restore
    expect(invokePerm({ role: 'employee', rights: ['sales.access', 'sales.delete'] }, 'Sales', 'restore').allowed).toBe(false);
    expect(invokePerm({ role: 'employee', rights: ['customers.delete'] }, 'CRM', 'restore').allowed).toBe(false);
    expect(invokePerm({ role: 'employee', rights: ['products.delete'] }, 'Inventory', 'restore').allowed).toBe(false);
    expect(invokePerm({ role: 'employee', rights: ['hr.employee.delete'] }, 'HR', 'restore').allowed).toBe(false);

    // audit.restore alone never grants restore in another module
    expect(invokePerm({ role: 'employee', rights: ['audit.restore', 'customers.access'] }, 'Sales', 'restore').allowed).toBe(false);
    expect(invokePerm({ role: 'employee', rights: ['audit.restore'] }, 'HR', 'restore').allowed).toBe(false);

    // Granular admin without audit.restore is blocked; with audit.restore + view is allowed
    expect(invokePerm({ role: 'admin', rights: ['sales.access', 'sales.delete'] }, 'Sales', 'restore').allowed).toBe(false);
    expect(invokePerm({ role: 'admin', rights: ['sales.access', 'audit.restore'] }, 'Sales', 'restore').allowed).toBe(true);
    expect(invokePerm({ role: 'admin' }, 'Sales', 'restore').allowed).toBe(true);
    expect(invokePerm({ role: 'superadmin' }, 'HR', 'restore').allowed).toBe(true);

    // canViewAuditStamp across roles
    expect(canViewAuditStamp({ role: 'superadmin' })).toBe(true);
    expect(canViewAuditStamp({ role: 'administrator' })).toBe(true);
    expect(canViewAuditStamp({ role: 'admin' })).toBe(true);
    expect(canViewAuditStamp({ role: 'admin', rights: ['sales.delete'] })).toBe(false);
    expect(canViewAuditStamp({ role: 'admin', rights: ['sales.access', 'audit.restore'] })).toBe(true);
    expect(canViewAuditStamp({ role: 'it_admin' })).toBe(false);
    expect(canViewAuditStamp({ role: 'employee', rights: ['customers.delete'] })).toBe(false);
    expect(canViewAuditStamp({ role: 'employee', rights: ['audit.restore'] })).toBe(true);

    expect(isSuperAdminRole('superadmin')).toBe(true);
    expect(isSuperAdminRole('administrator')).toBe(true);
    expect(isSuperAdminRole('admin')).toBe(false);

    expect(isAdminOrSuperAdmin('admin')).toBe(true);
    expect(isAdminOrSuperAdmin('superadmin')).toBe(true);
    expect(isAdminOrSuperAdmin('it_admin')).toBe(false);
    expect(isAdminOrSuperAdmin('employee')).toBe(false);
  });
});
