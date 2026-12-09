import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, describe, expect, test, vi } from "vitest"

import { ProtectedPage } from "../App"
import { AuthProvider } from "../components/auth/AuthProvider"
import { departmentPermissionPresets } from "../lib/users"
import CustomerManagementPage from "./CustomerManagementPage"
import DepartmentManagementPage from "./DepartmentManagementPage"
import EmployeeDirectoryPage from "./EmployeeDirectoryPage"
import EmployeeProfilePage from "./EmployeeProfilePage"
import InventoryPage from "./InventoryPage"
import PriceHistoryModal from "../components/inventory/PriceHistoryModal"
import SalesManagementPage from "./SalesManagementPage"
import UserManagementPage from "./UserManagementPage"

const ok = (data: object) =>
  new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  })

type RoleCase = {
  name: string
  user: {
    userId: string
    empno: string | null
    email: string
    role: "superadmin" | "administrator" | "admin" | "it_admin" | "employee"
    status: "active"
    isBlocked: false
    mustChangePassword: false
    rights: string[]
  }
  expectAuditAndRestore: boolean
  expectArchiveAction: boolean
  expectUserStamps: boolean
  expectPresetEditor: boolean
}

const ROLE_CASES: RoleCase[] = [
  {
    name: "superadmin",
    user: {
      userId: "00000000-0000-0000-0000-000000000001",
      empno: "00001",
      email: "superadmin@hope.inc",
      role: "superadmin",
      status: "active",
      isBlocked: false,
      mustChangePassword: false,
      rights: [],
    },
    expectAuditAndRestore: true,
    expectArchiveAction: true,
    expectUserStamps: true,
    expectPresetEditor: true,
  },
  {
    name: "administrator",
    user: {
      userId: "00000000-0000-0000-0000-000000000002",
      empno: "00002",
      email: "administrator@hope.inc",
      role: "administrator",
      status: "active",
      isBlocked: false,
      mustChangePassword: false,
      rights: [],
    },
    expectAuditAndRestore: true,
    expectArchiveAction: true,
    expectUserStamps: true,
    expectPresetEditor: true,
  },
  {
    name: "admin (default / unrestricted)",
    user: {
      userId: "00000000-0000-0000-0000-000000000003",
      empno: "00003",
      email: "admin-default@hope.inc",
      role: "admin",
      status: "active",
      isBlocked: false,
      mustChangePassword: false,
      rights: [],
    },
    expectAuditAndRestore: true,
    expectArchiveAction: true,
    expectUserStamps: true,
    expectPresetEditor: false,
  },
  {
    name: "admin with audit.restore enabled",
    user: {
      userId: "00000000-0000-0000-0000-000000000004",
      empno: "00004",
      email: "admin-audit@hope.inc",
      role: "admin",
      status: "active",
      isBlocked: false,
      mustChangePassword: false,
      rights: [
        "customers.access",
        "customers.delete",
        "products.access",
        "products.delete",
        "hr.access",
        "hr.employee.delete",
        "hr.job.delete",
        "hr.department.delete",
        "hr.history.view",
        "sales.access",
        "sales.delete",
        "sales.details.view",
        "audit.restore",
      ],
    },
    expectAuditAndRestore: true,
    expectArchiveAction: true,
    expectUserStamps: true,
    expectPresetEditor: false,
  },
  {
    name: "admin without audit.restore (delete rights only)",
    user: {
      userId: "00000000-0000-0000-0000-000000000005",
      empno: "00005",
      email: "admin-no-audit@hope.inc",
      role: "admin",
      status: "active",
      isBlocked: false,
      mustChangePassword: false,
      rights: [
        "customers.access",
        "customers.delete",
        "products.access",
        "products.delete",
        "hr.access",
        "hr.employee.delete",
        "hr.job.delete",
        "hr.department.delete",
        "hr.history.view",
        "sales.access",
        "sales.delete",
        "sales.details.view",
      ],
    },
    expectAuditAndRestore: false,
    expectArchiveAction: true,
    expectUserStamps: false,
    expectPresetEditor: false,
  },
  {
    name: "employee with audit.restore + module view rights",
    user: {
      userId: "00000000-0000-0000-0000-000000000006",
      empno: "00006",
      email: "emp-audit@hope.inc",
      role: "employee",
      status: "active",
      isBlocked: false,
      mustChangePassword: false,
      rights: [
        "customers.access",
        "products.access",
        "hr.access",
        "hr.history.view",
        "sales.access",
        "sales.details.view",
        "audit.restore",
      ],
    },
    expectAuditAndRestore: true,
    expectArchiveAction: false,
    expectUserStamps: false,
    expectPresetEditor: false,
  },
  {
    name: "employee with delete rights only (no audit.restore)",
    user: {
      userId: "00000000-0000-0000-0000-000000000007",
      empno: "00007",
      email: "emp-delete-only@hope.inc",
      role: "employee",
      status: "active",
      isBlocked: false,
      mustChangePassword: false,
      rights: [
        "customers.access",
        "customers.delete",
        "products.access",
        "products.delete",
        "hr.access",
        "hr.employee.delete",
        "hr.job.delete",
        "hr.department.delete",
        "hr.history.view",
        "sales.access",
        "sales.delete",
        "sales.details.view",
      ],
    },
    expectAuditAndRestore: false,
    expectArchiveAction: true,
    expectUserStamps: false,
    expectPresetEditor: false,
  },
]

function installErpApiMock(sessionUser: RoleCase["user"], allowAudit: boolean) {
  const presets = departmentPermissionPresets.map((p) => ({
    ...p,
    rights: [...p.rights],
    isCustomized: false,
  }))

  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost")
    const path = url.pathname

    if (path === "/api/auth/session") return ok({ user: sessionUser })
    if (path === "/api/auth/registration-notifications") return ok({ pending: [], unreadCount: 0 })
    if (path === "/api/notifications") return ok({ notifications: [], unreadCount: 0 })

    if (path === "/api/customers") {
      const rows = [
        {
          custno: "C001",
          custname: "Active Alpha",
          address: "1 Main St",
          payterm: "30D",
          is_deleted: false,
          ...(allowAudit ? { stamp: "CUST_STAMP_ALPHA" } : {}),
        },
        ...(allowAudit
          ? [
              {
                custno: "C002",
                custname: "Archived Beta",
                address: "2 Oak Rd",
                payterm: "COD",
                is_deleted: true,
                stamp: "CUST_STAMP_BETA",
              },
            ]
          : []),
      ]
      return ok({ customers: rows, pagination: { page: 1, limit: 10, total: rows.length, totalPages: 1 } })
    }

    if (path === "/api/products") {
      const rows = [
        {
          prodcode: "P001",
          description: "Active Relief Balm",
          unit: "pc",
          unitprice: "15.00",
          effdate: "2026-10-01",
          is_deleted: false,
          ...(allowAudit ? { stamp: "PROD_STAMP_ALPHA" } : {}),
        },
        ...(allowAudit
          ? [
              {
                prodcode: "P002",
                description: "Archived Rub",
                unit: "ea",
                unitprice: "25.00",
                effdate: "2026-09-01",
                is_deleted: true,
                stamp: "PROD_STAMP_BETA",
              },
            ]
          : []),
      ]
      return ok({ products: rows, pagination: { page: 1, limit: 10, total: rows.length, totalPages: 1 } })
    }

    if (path === "/api/products/P001/prices") {
      return ok({
        prices: [
          {
            effdate: "2026-10-01",
            unitprice: "15.00",
            ...(allowAudit ? { stamp: "PRICE_STAMP_ALPHA" } : {}),
          },
        ],
      })
    }

    if (path === "/api/employees/options") {
      return ok({
        departments: [{ code: "SLS", name: "Sales" }],
        jobs: [{ code: "DEV", name: "Developer" }],
      })
    }

    if (path === "/api/employees") {
      const rows = [
        {
          empno: "00010",
          firstname: "Alice",
          lastname: "Active",
          email: "alice@hope.inc",
          hiredate: "2025-01-01",
          is_deleted: false,
          jobdesc: "Developer",
          deptname: "Sales",
          ...(allowAudit ? { stamp: "EMP_STAMP_ALPHA" } : {}),
        },
        ...(allowAudit
          ? [
              {
                empno: "00011",
                firstname: "Bob",
                lastname: "Archived",
                email: "bob@hope.inc",
                hiredate: "2024-01-01",
                is_deleted: true,
                jobdesc: "Developer",
                deptname: "Sales",
                stamp: "EMP_STAMP_BETA",
              },
            ]
          : []),
      ]
      return ok({ employees: rows, pagination: { page: 1, limit: 10, total: rows.length, totalPages: 1 } })
    }

    if (path === "/api/employees/00010") {
      return ok({
        employee: {
          empno: "00010",
          firstname: "Alice",
          lastname: "Active",
          email: "alice@hope.inc",
          hiredate: "2025-01-01",
          is_deleted: false,
          jobdesc: "Developer",
          deptname: "Sales",
          ...(allowAudit ? { stamp: "EMP_STAMP_ALPHA" } : {}),
        },
        history: [
          {
            empno: "00010",
            effdate: "2025-01-01",
            jobcode: "DEV",
            jobdesc: "Developer",
            deptcode: "SLS",
            deptname: "Sales",
            salary: null,
            ...(allowAudit ? { stamp: "HIST_STAMP_ALPHA" } : {}),
          },
        ],
      })
    }

    if (path === "/api/employees/jobs") {
      const rows = [
        {
          jobcode: "DEV",
          jobdesc: "Developer",
          is_deleted: false,
          ...(allowAudit ? { stamp: "JOB_STAMP_ALPHA" } : {}),
        },
        ...(allowAudit
          ? [
              {
                jobcode: "OLD",
                jobdesc: "Archived Job",
                is_deleted: true,
                stamp: "JOB_STAMP_BETA",
              },
            ]
          : []),
      ]
      return ok({ jobs: rows, pagination: { page: 1, limit: 10, total: rows.length, totalPages: 1 } })
    }

    if (path === "/api/employees/departments") {
      const rows = [
        {
          deptcode: "SLS",
          deptname: "Sales Dept",
          is_deleted: false,
          ...(allowAudit ? { stamp: "DEPT_STAMP_ALPHA" } : {}),
        },
        ...(allowAudit
          ? [
              {
                deptcode: "ARC",
                deptname: "Archived Dept",
                is_deleted: true,
                stamp: "DEPT_STAMP_BETA",
              },
            ]
          : []),
      ]
      return ok({ departments: rows, pagination: { page: 1, limit: 10, total: rows.length, totalPages: 1 } })
    }

    if (path === "/api/departments") {
      const rows = [
        {
          deptcode: "SLS",
          deptname: "Sales Dept",
          employee_count: 4,
          is_deleted: false,
          ...(allowAudit ? { stamp: "DEPT_STAMP_ALPHA" } : {}),
        },
        ...(allowAudit
          ? [
              {
                deptcode: "ARC",
                deptname: "Archived Dept",
                employee_count: 0,
                is_deleted: true,
                stamp: "DEPT_STAMP_BETA",
              },
            ]
          : []),
      ]
      return ok({ departments: rows, pagination: { page: 1, limit: 10, total: rows.length, totalPages: 1 } })
    }

    if (path === "/api/sales") {
      const rows = [
        {
          transno: "TR001",
          salesdate: "2026-10-15",
          custno: "C001",
          custname: "Active Alpha",
          empno: "00010",
          empname: "Alice Active",
          is_deleted: false,
          stamp: allowAudit ? "SALE_STAMP_ALPHA" : "",
          lines: [
            {
              prodcode: "P001",
              description: "Active Relief Balm",
              quantity: 2,
              unitprice: 15,
              is_deleted: false,
              stamp: allowAudit ? "SALEDET_STAMP_ALPHA" : "",
            },
          ],
          payments: [
            {
              orno: "OR001",
              paydate: "2026-10-16",
              amount: 30,
              payment_method: "Cash",
              is_deleted: false,
              stamp: allowAudit ? "PAY_STAMP_ALPHA" : "",
            },
          ],
        },
        ...(allowAudit
          ? [
              {
                transno: "TR002",
                salesdate: "2026-10-12",
                custno: "C001",
                custname: "Active Alpha",
                empno: "00010",
                empname: "Alice Active",
                is_deleted: true,
                stamp: "SALE_STAMP_BETA",
                lines: [],
                payments: [],
              },
            ]
          : []),
      ]
      return ok({ sales: rows, pagination: { page: 1, limit: 10, total: rows.length, totalPages: 1 } })
    }

    if (path === "/api/users/options") {
      return ok({ availableEmployees: [], rolePresets: presets })
    }
    if (path === "/api/users/presets") {
      return ok({ presets })
    }
    if (path === "/api/users") {
      const targetStamp =
        allowAudit || sessionUser.role === "it_admin" ? "USER_STAMP_ALPHA" : null
      return ok({
        users: [
          {
            userId: "00000000-0000-0000-0000-000000000099",
            empno: "00099",
            firstName: "Target",
            lastName: "Staff",
            name: "Target Staff",
            email: "target@hope.inc",
            role: "employee",
            status: "active",
            isBlocked: false,
            mustChangePassword: false,
            jobTitle: "Clerk",
            departmentName: "Sales",
            stamp: targetStamp,
            rights: ["customers.access"],
          },
        ],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      })
    }
    if (path === "/api/audit-logs") {
      return ok({ logs: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } })
    }

    throw new Error(`Unexpected fetch path in test: ${path}`)
  })

  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("RBAC audit.restore & role presets across all roles and pages", () => {
  describe.each(ROLE_CASES)("$name", (roleCase) => {
    test("enforces stamp visibility and restore controls on Customers, Inventory + PriceHistory, HR (Employees/Jobs/Departments/Profile), Departments, and Sales", async () => {
      installErpApiMock(roleCase.user, roleCase.expectAuditAndRestore)
      const user = userEvent.setup()

      // 1. CustomerManagementPage
      const crm = render(
        <MemoryRouter initialEntries={["/customers"]}>
          <AuthProvider>
            <CustomerManagementPage />
          </AuthProvider>
        </MemoryRouter>,
      )
      await screen.findByText("Active Alpha")
      if (roleCase.expectAuditAndRestore) {
        expect(screen.getByText("CUST_STAMP_ALPHA")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Restore Archived Beta" })).toBeInTheDocument()
        expect(screen.getByRole("columnheader", { name: "Last change" })).toBeInTheDocument()
      } else {
        expect(screen.queryByText("CUST_STAMP_ALPHA")).not.toBeInTheDocument()
        expect(screen.queryByRole("button", { name: /Restore/ })).not.toBeInTheDocument()
        expect(screen.queryByRole("columnheader", { name: "Last change" })).not.toBeInTheDocument()
      }
      if (roleCase.expectArchiveAction) {
        expect(screen.getByRole("button", { name: "Archive Active Alpha" })).toBeInTheDocument()
      } else {
        expect(screen.queryByRole("button", { name: "Archive Active Alpha" })).not.toBeInTheDocument()
      }
      crm.unmount()

      // 2. InventoryPage + PriceHistoryModal
      const inv = render(
        <MemoryRouter initialEntries={["/inventory"]}>
          <AuthProvider>
            <InventoryPage />
          </AuthProvider>
        </MemoryRouter>,
      )
      await screen.findByText("Active Relief Balm")
      if (roleCase.expectAuditAndRestore) {
        expect(screen.getByText("PROD_STAMP_ALPHA")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Restore P002" })).toBeInTheDocument()
      } else {
        expect(screen.queryByText("PROD_STAMP_ALPHA")).not.toBeInTheDocument()
        expect(screen.queryByRole("button", { name: "Restore P002" })).not.toBeInTheDocument()
      }
      await user.click(screen.getByRole("button", { name: "Show price history for P001" }))
      await screen.findByText("Recorded effective prices for this product.")
      if (roleCase.expectAuditAndRestore) {
        expect(screen.getByText("PRICE_STAMP_ALPHA")).toBeInTheDocument()
      } else {
        expect(screen.queryByText("PRICE_STAMP_ALPHA")).not.toBeInTheDocument()
      }
      inv.unmount()

      // 2b. PriceHistoryModal
      const priceModal = render(
        <PriceHistoryModal
          product={{
            code: "P001",
            description: "Active Relief Balm",
            unitType: "pc",
            currentPrice: 15,
            priceEffectiveDate: "2026-10-01",
            status: "Active",
            stamp: roleCase.expectAuditAndRestore ? "PROD_STAMP_ALPHA" : "",
          }}
          open={true}
          onClose={() => {}}
          canAddPrice={false}
          canViewAudit={roleCase.expectAuditAndRestore}
        />,
      )
      await screen.findByText("Price History — P001")
      if (roleCase.expectAuditAndRestore) {
        expect(screen.getByText("PRICE_STAMP_ALPHA")).toBeInTheDocument()
        expect(screen.getByRole("columnheader", { name: "Stamp" })).toBeInTheDocument()
      } else {
        expect(screen.queryByText("PRICE_STAMP_ALPHA")).not.toBeInTheDocument()
        expect(screen.queryByRole("columnheader", { name: "Stamp" })).not.toBeInTheDocument()
      }
      priceModal.unmount()

      // 3. EmployeeDirectoryPage (Employees, Jobs, Departments tabs)
      const hr = render(
        <MemoryRouter initialEntries={["/employees"]}>
          <AuthProvider>
            <EmployeeDirectoryPage />
          </AuthProvider>
        </MemoryRouter>,
      )
      await screen.findByText("Alice")
      if (roleCase.expectAuditAndRestore) {
        expect(screen.getByText("EMP_STAMP_ALPHA")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Restore Bob Archived" })).toBeInTheDocument()
      } else {
        expect(screen.queryByText("EMP_STAMP_ALPHA")).not.toBeInTheDocument()
        expect(screen.queryByRole("button", { name: /Restore/ })).not.toBeInTheDocument()
      }

      await user.click(screen.getByRole("tab", { name: "Jobs" }))
      await screen.findByText("Developer")
      if (roleCase.expectAuditAndRestore) {
        expect(screen.getByText("JOB_STAMP_ALPHA")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Restore Archived Job" })).toBeInTheDocument()
      } else {
        expect(screen.queryByText("JOB_STAMP_ALPHA")).not.toBeInTheDocument()
        expect(screen.queryByRole("button", { name: /Restore/ })).not.toBeInTheDocument()
      }

      await user.click(screen.getByRole("tab", { name: "Departments" }))
      await screen.findByText("Sales Dept")
      if (roleCase.expectAuditAndRestore) {
        expect(screen.getByText("DEPT_STAMP_ALPHA")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Restore Archived Dept" })).toBeInTheDocument()
      } else {
        expect(screen.queryByText("DEPT_STAMP_ALPHA")).not.toBeInTheDocument()
        expect(screen.queryByRole("button", { name: /Restore/ })).not.toBeInTheDocument()
      }
      hr.unmount()

      // 4. EmployeeProfilePage
      const prof = render(
        <MemoryRouter initialEntries={["/employees/00010"]}>
          <AuthProvider>
            <Routes>
              <Route path="/employees/:employeeId" element={<EmployeeProfilePage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      )
      await screen.findByText("Alice Active")
      if (roleCase.expectAuditAndRestore) {
        expect(screen.getByText("HIST_STAMP_ALPHA")).toBeInTheDocument()
      } else {
        expect(screen.queryByText("HIST_STAMP_ALPHA")).not.toBeInTheDocument()
      }
      prof.unmount()

      // 5. DepartmentManagementPage
      const depts = render(
        <MemoryRouter initialEntries={["/departments"]}>
          <AuthProvider>
            <DepartmentManagementPage />
          </AuthProvider>
        </MemoryRouter>,
      )
      await screen.findByText("Sales Dept")
      if (roleCase.expectAuditAndRestore) {
        expect(screen.getByText("DEPT_STAMP_ALPHA")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Restore Archived Dept" })).toBeInTheDocument()
        expect(screen.getByRole("combobox", { name: "Filter by status" })).toBeInTheDocument()
      } else {
        expect(screen.queryByText("DEPT_STAMP_ALPHA")).not.toBeInTheDocument()
        expect(screen.queryByRole("button", { name: /Restore/ })).not.toBeInTheDocument()
        expect(screen.queryByRole("combobox", { name: "Filter by status" })).not.toBeInTheDocument()
      }
      depts.unmount()

      // 6. SalesManagementPage + SaleDetailsModal
      const sales = render(
        <MemoryRouter initialEntries={["/sales"]}>
          <AuthProvider>
            <SalesManagementPage />
          </AuthProvider>
        </MemoryRouter>,
      )
      await screen.findByText("TR001")
      if (roleCase.expectAuditAndRestore) {
        expect(screen.getByText("SALE_STAMP_ALPHA")).toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Restore TR002" })).toBeInTheDocument()
      } else {
        expect(screen.queryByText("SALE_STAMP_ALPHA")).not.toBeInTheDocument()
        expect(screen.queryByRole("button", { name: "Restore TR002" })).not.toBeInTheDocument()
      }
      await user.click(screen.getByRole("button", { name: "Details for TR001" }))
      const modal = await screen.findByRole("dialog", { name: /Sale details/i })
      if (roleCase.expectAuditAndRestore) {
        expect(within(modal).getByText("SALEDET_STAMP_ALPHA")).toBeInTheDocument()
      } else {
        expect(within(modal).queryByText("SALEDET_STAMP_ALPHA")).not.toBeInTheDocument()
      }
      sales.unmount()

      // 7. UserManagementPage (for admin roles)
      if (roleCase.user.role !== "employee") {
        const usersPage = render(
          <MemoryRouter initialEntries={["/users"]}>
            <AuthProvider>
              <UserManagementPage />
            </AuthProvider>
          </MemoryRouter>,
        )
        await screen.findByRole("row", { name: "Target Staff", exact: true })
        await user.click(screen.getByRole("button", { name: "Expand details for Target Staff" }))
        if (roleCase.expectUserStamps) {
          expect(screen.getByText("USER_STAMP_ALPHA")).toBeInTheDocument()
        } else {
          expect(screen.queryByText("USER_STAMP_ALPHA")).not.toBeInTheDocument()
        }
        if (roleCase.expectPresetEditor) {
          expect(screen.getByRole("tab", { name: "Role Presets" })).toBeInTheDocument()
        } else {
          expect(screen.queryByRole("tab", { name: "Role Presets" })).not.toBeInTheDocument()
        }
        usersPage.unmount()
      }
    })
  })

  test("it_admin accesses UserManagementPage with Role Presets + stamps and is blocked by ProtectedPage from ERP modules", async () => {
    const itAdminUser: RoleCase["user"] = {
      userId: "00000000-0000-0000-0000-000000000008",
      empno: null,
      email: "itadmin@hope.inc",
      role: "it_admin",
      status: "active",
      isBlocked: false,
      mustChangePassword: false,
      rights: [],
    }
    installErpApiMock(itAdminUser, false)
    const user = userEvent.setup()

    const usersView = render(
      <MemoryRouter initialEntries={["/users"]}>
        <AuthProvider>
          <Routes>
            <Route
              path="/users"
              element={
                <ProtectedPage module="users">
                  <UserManagementPage />
                </ProtectedPage>
              }
            />
            <Route path="/dashboard" element={<div>DASHBOARD_REDIRECT</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    )
    await screen.findByRole("row", { name: "Target Staff", exact: true })
    expect(screen.getByRole("tab", { name: "Role Presets" })).toBeInTheDocument()
    expect(screen.queryByRole("tab", { name: "Audit Logs" })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Expand details for Target Staff" }))
    expect(screen.getByText("USER_STAMP_ALPHA")).toBeInTheDocument()
    usersView.unmount()

    for (const [path, moduleKey] of [
      ["/customers", "customers"],
      ["/inventory", "products"],
      ["/employees", "hr"],
      ["/departments", "hr"],
      ["/sales", "sales"],
      ["/reports", "reports"],
    ] as const) {
      const guarded = render(
        <MemoryRouter initialEntries={[path]}>
          <AuthProvider>
            <Routes>
              <Route path={path} element={<ProtectedPage module={moduleKey}><div>ALLOWED_{moduleKey}</div></ProtectedPage>} />
              <Route path="/dashboard" element={<div>DASHBOARD_REDIRECT</div>} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      )
      expect(await screen.findByText("DASHBOARD_REDIRECT")).toBeInTheDocument()
      expect(screen.queryByText(`ALLOWED_${moduleKey}`)).not.toBeInTheDocument()
      guarded.unmount()
    }
  })

  test("audit.restore alone does not grant ProtectedPage entry into modules without module access", async () => {
    const auditOnlyUser: RoleCase["user"] = {
      userId: "00000000-0000-0000-0000-000000000009",
      empno: "00009",
      email: "auditonly@hope.inc",
      role: "employee",
      status: "active",
      isBlocked: false,
      mustChangePassword: false,
      rights: ["audit.restore"],
    }
    installErpApiMock(auditOnlyUser, true)

    for (const [path, moduleKey] of [
      ["/customers", "customers"],
      ["/inventory", "products"],
      ["/employees", "hr"],
      ["/sales", "sales"],
      ["/reports", "reports"],
      ["/users", "users"],
    ] as const) {
      const view = render(
        <MemoryRouter initialEntries={[path]}>
          <AuthProvider>
            <Routes>
              <Route path={path} element={<ProtectedPage module={moduleKey}><div>ALLOWED_{moduleKey}</div></ProtectedPage>} />
              <Route path="/dashboard" element={<div>DASHBOARD_REDIRECT</div>} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      )
      expect(await screen.findByText("DASHBOARD_REDIRECT")).toBeInTheDocument()
      expect(screen.queryByText(`ALLOWED_${moduleKey}`)).not.toBeInTheDocument()
      view.unmount()
    }
  })
})
