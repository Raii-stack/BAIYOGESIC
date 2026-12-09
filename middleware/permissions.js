const MODULE_ALIASES = {
  hr: 'HR',
  'human resources': 'HR',
  crm: 'CRM',
  customers: 'CRM',
  inventory: 'Inventory',
  products: 'Inventory',
  sales: 'Sales',
  reports: 'Reports',
  users: 'Users'
};

const PERMISSIONS = {
  it_admin: { Users: new Set(['view', 'edit', 'approve']) },
  superadmin: {
    CRM: new Set(['view', 'edit', 'delete', 'restore']),
    Inventory: new Set(['view', 'edit', 'delete', 'restore']),
    HR: new Set(['view', 'edit', 'delete', 'restore', 'salary', 'view_job_history', 'View Job History']),
    Sales: new Set(['view', 'edit', 'delete', 'restore']),
    Reports: new Set(['view', 'top-customers', 'product-master', 'top-products', 'active-employees', 'all-employees', 'job-history', 'top-sales']),
    Users: new Set(['view', 'edit', 'delete', 'approve'])
  },
  administrator: {
    CRM: new Set(['view', 'edit', 'delete', 'restore']),
    Inventory: new Set(['view', 'edit', 'delete', 'restore']),
    HR: new Set(['view', 'edit', 'delete', 'restore', 'salary', 'view_job_history', 'View Job History']),
    Sales: new Set(['view', 'edit', 'delete', 'restore']),
    Reports: new Set(['view', 'top-customers', 'product-master', 'top-products', 'active-employees', 'all-employees', 'job-history', 'top-sales']),
    Users: new Set(['view', 'edit', 'delete', 'approve'])
  },
  admin: {
    CRM: new Set(['view', 'edit', 'delete', 'restore']),
    Inventory: new Set(['view', 'edit', 'delete', 'restore']),
    HR: new Set(['view', 'edit', 'delete', 'restore', 'salary', 'view_job_history', 'View Job History']),
    Sales: new Set(['view', 'edit', 'delete', 'restore']),
    Reports: new Set(['view', 'top-customers', 'product-master', 'top-products', 'active-employees', 'all-employees', 'job-history', 'top-sales']),
    Users: new Set(['view', 'edit', 'approve'])
  },
  user: {
    CRM: new Set(['view']),
    Inventory: new Set(['view']),
    HR: new Set(['view', 'view_job_history', 'View Job History']),
    Sales: new Set(['view']),
    Reports: new Set(['view', 'top-customers', 'product-master', 'top-products', 'active-employees', 'all-employees', 'job-history', 'top-sales'])
  },
  employee: {
    CRM: new Set(['view']),
    Inventory: new Set(['view']),
    HR: new Set(['view', 'view_job_history', 'View Job History']),
    Sales: new Set(['view']),
    Reports: new Set(['view', 'top-customers', 'product-master', 'top-products', 'active-employees', 'all-employees', 'job-history', 'top-sales'])
  }
};

const EMPLOYEE_RIGHT_RULES = {
  Users: {
    view: ['hr.employee.edit'],
    approve: ['hr.employee.edit']
  },
  CRM: {
    view: ['customers.access', 'customers.add', 'customers.edit', 'customers.delete'],
    edit: ['customers.add', 'customers.edit'],
    delete: ['customers.delete']
  },
  Inventory: {
    view: ['products.access', 'products.add', 'products.edit', 'products.delete', 'products.price.add', 'products.price.edit', 'products.price.delete'],
    edit: ['products.add', 'products.edit', 'products.price.add', 'products.price.edit'],
    delete: ['products.delete', 'products.price.delete']
  },
  HR: {
    view: [
      'hr.access',
      'hr.job.add', 'hr.job.edit', 'hr.job.delete',
      'hr.department.add', 'hr.department.edit', 'hr.department.delete',
      'hr.employee.add', 'hr.employee.edit', 'hr.employee.delete',
      'hr.history.view', 'hr.history.add', 'hr.history.edit', 'hr.history.delete',
      'hr.view_job_history'
    ],
    view_job_history: [
      'hr.access',
      'hr.history.view', 'hr.history.add', 'hr.history.edit', 'hr.history.delete',
      'hr.employee.edit',
      'hr.view_job_history'
    ],
    'View Job History': [
      'hr.access',
      'hr.history.view', 'hr.history.add', 'hr.history.edit', 'hr.history.delete',
      'hr.employee.edit',
      'hr.view_job_history'
    ],
    edit: [
      'hr.job.add', 'hr.job.edit',
      'hr.department.add', 'hr.department.edit',
      'hr.employee.add', 'hr.employee.edit',
      'hr.history.add', 'hr.history.edit'
    ],
    delete: [
      'hr.job.delete',
      'hr.department.delete',
      'hr.employee.delete',
      'hr.history.delete'
    ]
  },
  Sales: {
    view: ['sales.access', 'sales.add', 'sales.edit', 'sales.delete', 'sales.details.view', 'sales.details.add', 'sales.details.edit', 'sales.details.delete'],
    edit: ['sales.add', 'sales.edit', 'sales.details.add', 'sales.details.edit'],
    delete: ['sales.delete', 'sales.details.delete']
  },
  Reports: {
    view: [
      'reports.access',
      'reports.top-customers',
      'reports.product-master',
      'reports.top-products',
      'reports.active-employees',
      'reports.all-employees',
      'reports.job-history',
      'reports.top-sales'
    ],
    'top-customers': ['reports.top-customers'],
    'product-master': ['reports.product-master'],
    'top-products': ['reports.top-products'],
    'active-employees': ['reports.active-employees'],
    'all-employees': ['reports.all-employees'],
    'job-history': ['reports.job-history'],
    'top-sales': ['reports.top-sales']
  }
};

function canViewAuditStamp(user) {
  if (!user || user.role === 'it_admin') return false;
  const userRights = Array.isArray(user.rights)
    ? user.rights
    : (Array.isArray(user.permissions) ? user.permissions : null);
  if (isAdminOrSuperAdmin(user.role)) {
    if (Array.isArray(userRights) && userRights.length > 0) {
      return userRights.some((code) => String(code).toLowerCase().trim() === 'audit.restore');
    }
    return true;
  }
  if (Array.isArray(userRights)) {
    return userRights.some((code) => String(code).toLowerCase().trim() === 'audit.restore');
  }
  return false;
}

function hasGranularRight(user, moduleName, action) {
  const userRights = Array.isArray(user?.rights)
    ? user.rights
    : (Array.isArray(user?.permissions) ? user.permissions : null);
  if (!user || !userRights) {
    return null;
  }
  const rightSet = new Set(userRights.map((code) => String(code).toLowerCase().trim()));
  if (action === 'restore' && ['CRM', 'Inventory', 'HR', 'Sales'].includes(moduleName)) {
    return rightSet.has('audit.restore') && Boolean(hasGranularRight(user, moduleName, 'view'));
  }
  const moduleRules = EMPLOYEE_RIGHT_RULES[moduleName];
  if (!moduleRules || !moduleRules[action]) {
    return false;
  }
  return moduleRules[action].some((code) => rightSet.has(code.toLowerCase()));
}

function requirePermission(moduleName, action) {
  const normalizedModule = MODULE_ALIASES[String(moduleName || '').toLowerCase().trim()] || moduleName;
  let normalizedAction = action;
  if (normalizedModule === 'HR' && ['view job history', 'view_job_history', 'hr.view_job_history'].includes(String(action || '').toLowerCase().trim())) {
    normalizedAction = 'view_job_history';
  }

  return (req, res, next) => {
    const role = req.user && req.user.role;
    const userRights = Array.isArray(req.user?.rights)
      ? req.user.rights
      : (Array.isArray(req.user?.permissions) ? req.user.permissions : null);

    if ((role === 'employee' || role === 'user') && Array.isArray(userRights)) {
      if (hasGranularRight(req.user, normalizedModule, normalizedAction)) {
        return next();
      }
      return res.status(403).json({
        success: false,
        error: { message: 'Insufficient permissions', statusCode: 403 }
      });
    }

    if (
      (role === 'admin' || role === 'superadmin' || role === 'administrator') &&
      normalizedModule !== 'Users' &&
      Array.isArray(userRights) &&
      userRights.length > 0
    ) {
      if (hasGranularRight(req.user, normalizedModule, normalizedAction)) {
        return next();
      }
      return res.status(403).json({
        success: false,
        error: { message: 'Insufficient permissions', statusCode: 403 }
      });
    }

    const rolePermissions = PERMISSIONS[role];
    const allowedActions = rolePermissions && rolePermissions[normalizedModule];

    if (!allowedActions || !allowedActions.has(normalizedAction)) {
      return res.status(403).json({
        success: false,
        error: { message: 'Insufficient permissions', statusCode: 403 }
      });
    }

    next();
  };
}

function isSuperAdminRole(role) {
  return role === 'superadmin' || role === 'administrator';
}

function isAdminOrSuperAdmin(role) {
  return isSuperAdminRole(role) || role === 'admin';
}

module.exports = { requirePermission, isSuperAdminRole, isAdminOrSuperAdmin, canViewAuditStamp };
