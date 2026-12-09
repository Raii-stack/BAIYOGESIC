import type { DepartmentPermissionPreset, PermissionGroup, SystemUser, UserRole } from "../types/user"

export const userRoleLabels: Record<UserRole, string> = {
  superadmin: "Superadmin",
  it_admin: "IT Admin",
  admin: "Manager (Admin)",
  employee: "Employee",
}

export function groupPresetsByDepartment(presets: DepartmentPermissionPreset[]) {
  const groups = new Map<string, DepartmentPermissionPreset[]>()
  for (const preset of presets) {
    const existing = groups.get(preset.department)
    if (existing) existing.push(preset)
    else groups.set(preset.department, [preset])
  }
  return Array.from(groups.entries()).map(([department, items]) => ({
    department,
    presets: items,
  }))
}

export function getDepartmentPermissionPreset(
  rights: string[],
  presets: DepartmentPermissionPreset[] = departmentPermissionPresets,
) {
  const selected = new Set(rights)
  return presets.find(
    (preset) => preset.rights.length === selected.size && preset.rights.every((right) => selected.has(right)),
  )
}

export function getUserPermissionLabel(
  user: Pick<SystemUser, "role" | "rights">,
  presets: DepartmentPermissionPreset[] = departmentPermissionPresets,
): string {
  if (user.role === "it_admin") return "Account administration only"
  const preset = getDepartmentPermissionPreset(user.rights, presets)
  if (preset) return preset.label
  if (user.rights.length > 0) return "Custom permissions"
  return user.role === "employee" ? "No permissions assigned" : "All Departments — Full Access"
}

export const permissionGroups: PermissionGroup[] = [
  {
    module: "Employee Activity",
    accessRight: "activity.access",
    employeeDefaultIds: [],
    viewerIds: [],
    permissions: [],
  },
  {
    module: "Customer Management",
    accessRight: "customers.access",
    employeeDefaultIds: ["customers.access", "customers.add", "customers.edit"],
    viewerIds: ["customers.access"],
    permissions: [
      { id: "customers.add", label: "Add Customer" },
      { id: "customers.edit", label: "Edit Customer" },
      { id: "customers.delete", label: "Delete Customer" },
    ],
  },
  {
    module: "Product Management",
    accessRight: "products.access",
    employeeDefaultIds: [
      "products.access",
      "products.add",
      "products.edit",
      "products.price.add",
    ],
    viewerIds: ["products.access"],
    permissions: [
      { id: "products.add", label: "Add Product" },
      { id: "products.edit", label: "Edit Product" },
      { id: "products.delete", label: "Delete Product" },
      { id: "products.price.add", label: "Add Price" },
      { id: "products.price.edit", label: "Edit Price" },
      { id: "products.price.delete", label: "Delete Price" },
    ],
  },
  {
    module: "Human Resources",
    accessRight: "hr.access",
    employeeDefaultIds: [
      "hr.access",
      "hr.employee.add",
      "hr.employee.edit",
      "hr.history.view",
      "hr.history.add",
    ],
    viewerIds: ["hr.access", "hr.history.view"],
    permissions: [
      { id: "hr.job.add", label: "Add Job" },
      { id: "hr.job.edit", label: "Edit Job" },
      { id: "hr.job.delete", label: "Delete Job" },
      { id: "hr.department.add", label: "Add Department" },
      { id: "hr.department.edit", label: "Edit Department" },
      { id: "hr.department.delete", label: "Delete Department" },
      { id: "hr.employee.add", label: "Add Employee" },
      { id: "hr.employee.edit", label: "Edit Employee / Approve Registrations" },
      { id: "hr.employee.delete", label: "Delete Employee" },
      { id: "hr.history.view", label: "View Job History" },
      { id: "hr.history.add", label: "Add Job History" },
      { id: "hr.history.edit", label: "Edit Job History" },
      { id: "hr.history.delete", label: "Delete Job History" },
    ],
  },
  {
    module: "Sales",
    accessRight: "sales.access",
    employeeDefaultIds: [
      "sales.access",
      "sales.add",
      "sales.details.view",
      "sales.details.add",
    ],
    viewerIds: ["sales.access", "sales.details.view"],
    permissions: [
      { id: "sales.add", label: "Add Sale" },
      { id: "sales.edit", label: "Edit Sale" },
      { id: "sales.delete", label: "Delete Sale" },
      { id: "sales.details.view", label: "View Sale Details" },
      { id: "sales.details.add", label: "Add Sale Detail" },
      { id: "sales.details.edit", label: "Edit Sale Detail" },
      { id: "sales.details.delete", label: "Delete Sale Detail" },
    ],
  },
  {
    module: "Reports",
    accessRight: "reports.access",
    employeeDefaultIds: [
      "reports.access",
      "reports.top-customers",
      "reports.product-master",
      "reports.top-products",
      "reports.top-sales",
    ],
    viewerIds: [
      "reports.access",
      "reports.product-master",
      "reports.active-employees",
    ],
    permissions: [
      { id: "reports.top-customers", label: "Top Customers" },
      { id: "reports.product-master", label: "Product Master List" },
      { id: "reports.top-products", label: "Top Products" },
      { id: "reports.active-employees", label: "Active Employees" },
      { id: "reports.all-employees", label: "All Employees" },
      { id: "reports.job-history", label: "Employee Job History" },
      { id: "reports.top-sales", label: "Top Sales" },
    ],
  },
  {
    module: "Audit & Record Recovery",
    accessRight: "audit.restore",
    employeeDefaultIds: [],
    viewerIds: [],
    permissions: [
      { id: "audit.restore", label: "View Audit Stamps & Restore Deleted Records" },
    ],
  },
]

export const ALL_RIGHT_CODES = Array.from(
  new Set(
    permissionGroups.flatMap((group) => [
      group.accessRight,
      ...group.permissions.map((p) => p.id),
    ]),
  ),
)

export const departmentPermissionPresets: DepartmentPermissionPreset[] = [
  {
    id: "sales-manager",
    department: "Sales & CRM",
    level: "Manager",
    label: "Sales & CRM — Manager",
    description:
      "Full Customer and Sales management (including archive/restore), Product catalog view, and commercial reports.",
    rights: [
      "activity.access",
      "customers.access",
      "customers.add",
      "customers.edit",
      "customers.delete",
      "products.access",
      "sales.access",
      "sales.add",
      "sales.edit",
      "sales.delete",
      "sales.details.view",
      "sales.details.add",
      "sales.details.edit",
      "sales.details.delete",
      "reports.access",
      "reports.top-customers",
      "reports.product-master",
      "reports.top-products",
      "reports.top-sales",
      "audit.restore",
    ],
  },
  {
    id: "sales-employee",
    department: "Sales & CRM",
    level: "Employee",
    label: "Sales & CRM — Employee",
    description:
      "Add/edit customers, view products, create sales and line items, and view Top Customers & Top Sales reports.",
    rights: [
      "customers.access",
      "customers.add",
      "customers.edit",
      "products.access",
      "sales.access",
      "sales.add",
      "sales.details.view",
      "sales.details.add",
      "reports.access",
      "reports.top-customers",
      "reports.product-master",
      "reports.top-sales",
    ],
  },
  {
    id: "inventory-manager",
    department: "Inventory & Products",
    level: "Manager",
    label: "Inventory & Products — Manager",
    description:
      "Full Product and Price History management (including archive/restore), Sales lookup, and Product reports.",
    rights: [
      "activity.access",
      "products.access",
      "products.add",
      "products.edit",
      "products.delete",
      "products.price.add",
      "products.price.edit",
      "products.price.delete",
      "sales.access",
      "sales.details.view",
      "reports.access",
      "reports.product-master",
      "reports.top-products",
      "audit.restore",
    ],
  },
  {
    id: "inventory-employee",
    department: "Inventory & Products",
    level: "Employee",
    label: "Inventory & Products — Employee",
    description:
      "Add and edit products, record new effective prices, and view the Product Master List report.",
    rights: [
      "products.access",
      "products.add",
      "products.edit",
      "products.price.add",
      "reports.access",
      "reports.product-master",
    ],
  },
  {
    id: "hr-manager",
    department: "Human Resources",
    level: "Manager",
    label: "Human Resources — Manager",
    description:
      "Full HR access across Employees, Jobs, Departments, and Job History (including archive/restore), registration approvals, and all HR reports.",
    rights: [
      "activity.access",
      "hr.access",
      "hr.job.add",
      "hr.job.edit",
      "hr.job.delete",
      "hr.department.add",
      "hr.department.edit",
      "hr.department.delete",
      "hr.employee.add",
      "hr.employee.edit",
      "hr.employee.delete",
      "hr.history.view",
      "hr.history.add",
      "hr.history.edit",
      "hr.history.delete",
      "reports.access",
      "reports.active-employees",
      "reports.all-employees",
      "reports.job-history",
      "audit.restore",
    ],
  },
  {
    id: "hr-employee",
    department: "Human Resources",
    level: "Employee",
    label: "Human Resources — Employee",
    description:
      "Add and edit employees, approve registrations, view and record job history entries, and view Active Employees & Job History reports.",
    rights: [
      "hr.access",
      "hr.employee.add",
      "hr.employee.edit",
      "hr.history.view",
      "hr.history.add",
      "reports.access",
      "reports.active-employees",
      "reports.job-history",
    ],
  },
  {
    id: "accounting-manager",
    department: "Accounting & Finance",
    level: "Manager",
    label: "Accounting & Finance — Manager",
    description:
      "Manage customer payment terms, product pricing, sales & payment records, and access all 7 analytical reports.",
    rights: [
      "activity.access",
      "customers.access",
      "customers.edit",
      "products.access",
      "products.price.add",
      "products.price.edit",
      "hr.access",
      "hr.history.view",
      "sales.access",
      "sales.edit",
      "sales.details.view",
      "sales.details.add",
      "sales.details.edit",
      "reports.access",
      "reports.top-customers",
      "reports.product-master",
      "reports.top-products",
      "reports.active-employees",
      "reports.all-employees",
      "reports.job-history",
      "reports.top-sales",
      "audit.restore",
    ],
  },
  {
    id: "accounting-employee",
    department: "Accounting & Finance",
    level: "Employee",
    label: "Accounting & Finance — Employee",
    description:
      "Read-only access to Customers, Products, and Sales Details, plus financial & sales reports.",
    rights: [
      "customers.access",
      "products.access",
      "sales.access",
      "sales.details.view",
      "reports.access",
      "reports.top-customers",
      "reports.product-master",
      "reports.top-products",
      "reports.top-sales",
    ],
  },
  {
    id: "all-manager",
    department: "All Departments",
    level: "Manager",
    label: "All Departments — Manager (Full Access)",
    description:
      "Grants every module and action permission across Customer Management, Products, HR, Sales, and Reports.",
    rights: ALL_RIGHT_CODES,
  },
  {
    id: "all-employee",
    department: "All Departments",
    level: "Employee",
    label: "All Departments — Employee (Read-Only)",
    description:
      "Grants view-only access to Customer Management, Product Management, Human Resources, and Sales.",
    rights: [
      "customers.access",
      "products.access",
      "hr.access",
      "sales.access",
    ],
  },
]

export const defaultDepartmentPermissionPresets = departmentPermissionPresets
