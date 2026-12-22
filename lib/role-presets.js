const ALL_RIGHT_CODES = [
  'activity.access',
  'audit.restore',
  'customers.access',
  'customers.add',
  'customers.edit',
  'customers.delete',
  'products.access',
  'products.add',
  'products.edit',
  'products.delete',
  'products.price.add',
  'products.price.edit',
  'products.price.delete',
  'hr.access',
  'hr.job.add',
  'hr.job.edit',
  'hr.job.delete',
  'hr.department.add',
  'hr.department.edit',
  'hr.department.delete',
  'hr.employee.add',
  'hr.employee.edit',
  'hr.employee.delete',
  'hr.history.view',
  'hr.history.add',
  'hr.history.edit',
  'hr.history.delete',
  'sales.access',
  'sales.add',
  'sales.edit',
  'sales.delete',
  'sales.details.view',
  'sales.details.add',
  'sales.details.edit',
  'sales.details.delete',
  'reports.access',
  'reports.top-customers',
  'reports.product-master',
  'reports.top-products',
  'reports.active-employees',
  'reports.all-employees',
  'reports.job-history',
  'reports.top-sales',
];

const DEFAULT_ROLE_PRESETS = [
  {
    id: 'sales-manager',
    department: 'Sales & CRM',
    level: 'Manager',
    label: 'Sales & CRM — Manager',
    description:
      'Full Customer and Sales management (including archive/restore), Product catalog view, and commercial reports.',
    rights: [
      'activity.access',
      'audit.restore',
      'customers.access',
      'customers.add',
      'customers.edit',
      'customers.delete',
      'products.access',
      'sales.access',
      'sales.add',
      'sales.edit',
      'sales.delete',
      'sales.details.view',
      'sales.details.add',
      'sales.details.edit',
      'sales.details.delete',
      'reports.access',
      'reports.top-customers',
      'reports.product-master',
      'reports.top-products',
      'reports.top-sales',
    ],
  },
  {
    id: 'sales-employee',
    department: 'Sales & CRM',
    level: 'Employee',
    label: 'Sales & CRM — Employee',
    description:
      'Add/edit customers, view products, create sales and line items, and view Top Customers & Top Sales reports.',
    rights: [
      'customers.access',
      'customers.add',
      'customers.edit',
      'products.access',
      'sales.access',
      'sales.add',
      'sales.details.view',
      'sales.details.add',
      'reports.access',
      'reports.top-customers',
      'reports.product-master',
      'reports.top-sales',
    ],
  },
  {
    id: 'inventory-manager',
    department: 'Inventory & Products',
    level: 'Manager',
    label: 'Inventory & Products — Manager',
    description:
      'Full Product and Price History management (including archive/restore), Sales lookup, and Product reports.',
    rights: [
      'activity.access',
      'audit.restore',
      'products.access',
      'products.add',
      'products.edit',
      'products.delete',
      'products.price.add',
      'products.price.edit',
      'products.price.delete',
      'sales.access',
      'sales.details.view',
      'reports.access',
      'reports.product-master',
      'reports.top-products',
    ],
  },
  {
    id: 'inventory-employee',
    department: 'Inventory & Products',
    level: 'Employee',
    label: 'Inventory & Products — Employee',
    description:
      'Add and edit products, record new effective prices, and view the Product Master List report.',
    rights: [
      'products.access',
      'products.add',
      'products.edit',
      'products.price.add',
      'reports.access',
      'reports.product-master',
    ],
  },
  {
    id: 'hr-manager',
    department: 'Human Resources',
    level: 'Manager',
    label: 'Human Resources — Manager',
    description:
      'Full HR access across Employees, Jobs, Departments, and Job History (including archive/restore), registration approvals, and all HR reports.',
    rights: [
      'activity.access',
      'audit.restore',
      'hr.access',
      'hr.job.add',
      'hr.job.edit',
      'hr.job.delete',
      'hr.department.add',
      'hr.department.edit',
      'hr.department.delete',
      'hr.employee.add',
      'hr.employee.edit',
      'hr.employee.delete',
      'hr.history.view',
      'hr.history.add',
      'hr.history.edit',
      'hr.history.delete',
      'reports.access',
      'reports.active-employees',
      'reports.all-employees',
      'reports.job-history',
    ],
  },
  {
    id: 'hr-employee',
    department: 'Human Resources',
    level: 'Employee',
    label: 'Human Resources — Employee',
    description:
      'Add and edit employees, approve registrations, view and record job history entries, and view Active Employees & Job History reports.',
    rights: [
      'hr.access',
      'hr.employee.add',
      'hr.employee.edit',
      'hr.history.view',
      'hr.history.add',
      'reports.access',
      'reports.active-employees',
      'reports.job-history',
    ],
  },
  {
    id: 'accounting-manager',
    department: 'Accounting & Finance',
    level: 'Manager',
    label: 'Accounting & Finance — Manager',
    description:
      'Manage customer payment terms, product pricing, sales & payment records, and access all 7 analytical reports.',
    rights: [
      'activity.access',
      'audit.restore',
      'customers.access',
      'customers.edit',
      'products.access',
      'products.price.add',
      'products.price.edit',
      'hr.access',
      'hr.history.view',
      'sales.access',
      'sales.edit',
      'sales.details.view',
      'sales.details.add',
      'sales.details.edit',
      'reports.access',
      'reports.top-customers',
      'reports.product-master',
      'reports.top-products',
      'reports.active-employees',
      'reports.all-employees',
      'reports.job-history',
      'reports.top-sales',
    ],
  },
  {
    id: 'accounting-employee',
    department: 'Accounting & Finance',
    level: 'Employee',
    label: 'Accounting & Finance — Employee',
    description:
      'Read-only access to Customers, Products, and Sales Details, plus financial & sales reports.',
    rights: [
      'customers.access',
      'products.access',
      'sales.access',
      'sales.details.view',
      'reports.access',
      'reports.top-customers',
      'reports.product-master',
      'reports.top-products',
      'reports.top-sales',
    ],
  },
  {
    id: 'all-manager',
    department: 'All Departments',
    level: 'Manager',
    label: 'All Departments — Manager (Full Access)',
    description:
      'Grants every module and action permission across Customer Management, Products, HR, Sales, and Reports.',
    rights: [...ALL_RIGHT_CODES],
  },
  {
    id: 'all-employee',
    department: 'All Departments',
    level: 'Employee',
    label: 'All Departments — Employee (Read-Only)',
    description:
      'Grants view-only access to Customer Management, Product Management, Human Resources, and Sales.',
    rights: [
      'customers.access',
      'products.access',
      'hr.access',
      'sales.access',
    ],
  },
];

function normalizeRightCodes(rights) {
  if (!Array.isArray(rights)) return [];
  return Array.from(
    new Set(
      rights
        .filter((code) => typeof code === 'string')
        .map((code) => code.trim())
        .filter(Boolean)
    )
  );
}

function sameRightSet(a, b) {
  const left = new Set(normalizeRightCodes(a));
  const right = new Set(normalizeRightCodes(b));
  if (left.size !== right.size) return false;
  for (const code of left) {
    if (!right.has(code)) return false;
  }
  return true;
}

function mergeRolePresets(dbRows = []) {
  const rowMap = new Map();
  for (const row of Array.isArray(dbRows) ? dbRows : []) {
    const key = row?.preset_id || row?.id;
    if (key) rowMap.set(key, row);
  }

  return DEFAULT_ROLE_PRESETS.map((def) => {
    const row = rowMap.get(def.id);
    if (!row) {
      return {
        ...def,
        rights: [...def.rights],
        isCustomized: false,
      };
    }

    const label = typeof row.label === 'string' && row.label.trim() ? row.label.trim() : def.label;
    const description = typeof row.description === 'string' ? row.description.trim() : def.description;
    const rights = Array.isArray(row.rights) ? normalizeRightCodes(row.rights) : [...def.rights];
    const isCustomized =
      label !== def.label ||
      description !== def.description ||
      !sameRightSet(rights, def.rights);

    return {
      id: def.id,
      department: def.department,
      level: def.level,
      label,
      description,
      rights,
      isCustomized,
    };
  });
}

function getDefaultRolePreset(presetId) {
  const match = DEFAULT_ROLE_PRESETS.find((preset) => preset.id === presetId);
  if (!match) return null;
  return {
    ...match,
    rights: [...match.rights],
    isCustomized: false,
  };
}

module.exports = {
  ALL_RIGHT_CODES,
  DEFAULT_ROLE_PRESETS,
  normalizeRightCodes,
  sameRightSet,
  mergeRolePresets,
  getDefaultRolePreset,
};
