import { describe, expect, test } from "vitest"
import { canAccessModule, canViewAuditAndRestore, canViewSalary, getCustomerPermissions, getHrPermissions, getProductPermissions, getSalesPermissions, hasActionRight, setActiveRbacUser } from "./rbac"
import type { AuthUser } from "./auth"

const superadmin: AuthUser = {
  userId: "1",
  empno: "00001",
  email: "superadmin@example.com",
  role: "superadmin",
  status: "active",
  mustChangePassword: false,
  rights: [],
}

const admin: AuthUser = {
  userId: "2",
  empno: "00002",
  email: "admin@example.com",
  role: "admin",
  status: "active",
  mustChangePassword: false,
  rights: [],
}

const hrManager: AuthUser = {
  userId: "3",
  empno: "00003",
  email: "manager@example.com",
  role: "hr_manager",
  status: "active",
  mustChangePassword: false,
  rights: ["hr.access"],
}

const employeeWithSalaryRight: AuthUser = {
  userId: "4",
  empno: "00004",
  email: "specialist@example.com",
  role: "employee",
  status: "active",
  mustChangePassword: false,
  rights: ["hr.access", "hr.salary"],
}

const standardEmployee: AuthUser = {
  userId: "5",
  empno: "00005",
  email: "staff@example.com",
  role: "employee",
  status: "active",
  mustChangePassword: false,
  rights: ["hr.access", "hr.history.view"],
}

test("account approvals are available to HR editors and administrators, not HR viewers", () => {
  expect(canAccessModule({ ...standardEmployee, rights: ["hr.employee.edit"] }, "users")).toBe(true)
  expect(canAccessModule(standardEmployee, "users")).toBe(false)
  expect(canAccessModule({ ...admin, rights: ["customers.access"] }, "users")).toBe(true)
  expect(canAccessModule(superadmin, "users")).toBe(true)
})

describe("RBAC hasActionRight & canViewSalary", () => {
  test("allows superadmins and administrators to view salary", () => {
    expect(hasActionRight(superadmin, "Human Resources", "View Salary")).toBe(true)
    expect(canViewSalary(superadmin)).toBe(true)
    expect(getHrPermissions(superadmin).canViewSalary).toBe(true)
  })

  test("allows administrators and admins to view salary", () => {
    expect(hasActionRight(admin, "Human Resources", "View Salary")).toBe(true)
    expect(canViewSalary(admin)).toBe(true)
    expect(getHrPermissions(admin).canViewSalary).toBe(true)
  })

  test("allows HR managers to view salary", () => {
    expect(hasActionRight(hrManager, "Human Resources", "View Salary")).toBe(true)
    expect(canViewSalary(hrManager)).toBe(true)
    expect(getHrPermissions(hrManager).canViewSalary).toBe(true)
  })

  test("allows employees with specific salary rights to view salary", () => {
    expect(hasActionRight(employeeWithSalaryRight, "Human Resources", "View Salary")).toBe(true)
    expect(canViewSalary(employeeWithSalaryRight)).toBe(true)
    expect(getHrPermissions(employeeWithSalaryRight).canViewSalary).toBe(true)
  })

  test("denies salary viewing for standard employees without salary rights", () => {
    expect(hasActionRight(standardEmployee, "Human Resources", "View Salary")).toBe(false)
    expect(canViewSalary(standardEmployee)).toBe(false)
    expect(getHrPermissions(standardEmployee).canViewSalary).toBe(false)
  })

  test("supports hasActionRight invocation with active user context", () => {
    setActiveRbacUser(admin)
    expect(hasActionRight("Human Resources", "View Salary")).toBe(true)

    setActiveRbacUser(standardEmployee)
    expect(hasActionRight("Human Resources", "View Salary")).toBe(false)
  })
})

describe("RBAC audit.restore & module restore helpers", () => {
  test("delete rights alone never grant canViewAudit or canRestore; audit.restore + module view grants restore", () => {
    const deleteOnly = { ...standardEmployee, rights: ["customers.delete", "products.delete", "hr.employee.delete", "sales.delete"] }
    expect(canViewAuditAndRestore(deleteOnly)).toBe(false)
    expect(getCustomerPermissions(deleteOnly)).toMatchObject({ canDelete: true, canViewAudit: false, canRestore: false })
    expect(getProductPermissions(deleteOnly)).toMatchObject({ canDelete: true, canViewAudit: false, canRestore: false })
    expect(getHrPermissions(deleteOnly)).toMatchObject({ canDeleteEmployee: true, canViewAudit: false, canRestore: false })
    expect(getSalesPermissions(deleteOnly)).toMatchObject({ canDeleteSale: true, canViewAudit: false, canRestoreSale: false })

    const crmRestorer = { ...standardEmployee, rights: ["customers.access", "audit.restore"] }
    expect(canViewAuditAndRestore(crmRestorer)).toBe(true)
    expect(getCustomerPermissions(crmRestorer)).toMatchObject({ canViewAudit: true, canRestore: true, canDelete: false })
    expect(getProductPermissions(crmRestorer)).toMatchObject({ canViewAudit: true, canRestore: false })
    expect(getHrPermissions(crmRestorer)).toMatchObject({ canViewAudit: true, canRestore: false })
    expect(getSalesPermissions(crmRestorer)).toMatchObject({ canViewAudit: true, canRestoreSale: false })

    const adminNoAudit = { ...admin, rights: ["customers.access", "customers.delete"] }
    expect(canViewAuditAndRestore(adminNoAudit)).toBe(false)
    expect(getCustomerPermissions(adminNoAudit)).toMatchObject({ canViewAudit: false, canRestore: false })

    const itAdminUser: AuthUser = { ...admin, role: "it_admin", rights: ["audit.restore"] }
    expect(canViewAuditAndRestore(itAdminUser)).toBe(false)
    expect(getCustomerPermissions(itAdminUser)).toMatchObject({ canViewAudit: false, canRestore: false })
  })
})
