-- Add dedicated audit.restore right (view audit stamps & restore deleted records)
-- and customizable department/role permission presets table.

INSERT INTO public.app_right (right_code, module, description, sort_order, is_module_access)
VALUES (
  'audit.restore',
  'audit',
  'View Audit Stamps & Restore Deleted Records',
  610,
  false
)
ON CONFLICT (right_code) DO UPDATE
  SET module = EXCLUDED.module,
      description = EXCLUDED.description,
      sort_order = EXCLUDED.sort_order,
      is_module_access = EXCLUDED.is_module_access;

-- Preserve audit stamp and restore access for existing superadmin and admin accounts
-- that already have rows in app_user_right.
INSERT INTO public.app_user_right (user_id, right_code, granted_by)
SELECT u.user_id, 'audit.restore', 'migration'
FROM public.app_user u
WHERE u.role IN ('superadmin', 'admin')
  AND EXISTS (
    SELECT 1 FROM public.app_user_right ur WHERE ur.user_id = u.user_id
  )
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.app_role_preset (
  preset_id text PRIMARY KEY,
  department text NOT NULL,
  level text NOT NULL CHECK (level IN ('Manager', 'Employee')),
  label text NOT NULL,
  description text NOT NULL,
  rights text[] NOT NULL DEFAULT '{}',
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.app_role_preset ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_role_preset FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.app_role_preset TO service_role;

INSERT INTO public.app_role_preset (preset_id, department, level, label, description, rights, updated_by) VALUES
  (
    'sales-manager',
    'Sales & CRM',
    'Manager',
    'Sales & CRM — Manager',
    'Full Customer and Sales management (including archive/restore), Product catalog view, and commercial reports.',
    ARRAY[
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
      'reports.top-sales'
    ]::text[],
    'migration'
  ),
  (
    'sales-employee',
    'Sales & CRM',
    'Employee',
    'Sales & CRM — Employee',
    'Add/edit customers, view products, create sales and line items, and view Top Customers & Top Sales reports.',
    ARRAY[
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
      'reports.top-sales'
    ]::text[],
    'migration'
  ),
  (
    'inventory-manager',
    'Inventory & Products',
    'Manager',
    'Inventory & Products — Manager',
    'Full Product and Price History management (including archive/restore), Sales lookup, and Product reports.',
    ARRAY[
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
      'reports.top-products'
    ]::text[],
    'migration'
  ),
  (
    'inventory-employee',
    'Inventory & Products',
    'Employee',
    'Inventory & Products — Employee',
    'Add and edit products, record new effective prices, and view the Product Master List report.',
    ARRAY[
      'products.access',
      'products.add',
      'products.edit',
      'products.price.add',
      'reports.access',
      'reports.product-master'
    ]::text[],
    'migration'
  ),
  (
    'hr-manager',
    'Human Resources',
    'Manager',
    'Human Resources — Manager',
    'Full HR access across Employees, Jobs, Departments, and Job History (including archive/restore), registration approvals, and all HR reports.',
    ARRAY[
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
      'reports.job-history'
    ]::text[],
    'migration'
  ),
  (
    'hr-employee',
    'Human Resources',
    'Employee',
    'Human Resources — Employee',
    'Add and edit employees, approve registrations, view and record job history entries, and view Active Employees & Job History reports.',
    ARRAY[
      'hr.access',
      'hr.employee.add',
      'hr.employee.edit',
      'hr.history.view',
      'hr.history.add',
      'reports.access',
      'reports.active-employees',
      'reports.job-history'
    ]::text[],
    'migration'
  ),
  (
    'accounting-manager',
    'Accounting & Finance',
    'Manager',
    'Accounting & Finance — Manager',
    'Manage customer payment terms, product pricing, sales & payment records, and access all 7 analytical reports.',
    ARRAY[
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
      'reports.top-sales'
    ]::text[],
    'migration'
  ),
  (
    'accounting-employee',
    'Accounting & Finance',
    'Employee',
    'Accounting & Finance — Employee',
    'Read-only access to Customers, Products, and Sales Details, plus financial & sales reports.',
    ARRAY[
      'customers.access',
      'products.access',
      'sales.access',
      'sales.details.view',
      'reports.access',
      'reports.top-customers',
      'reports.product-master',
      'reports.top-products',
      'reports.top-sales'
    ]::text[],
    'migration'
  ),
  (
    'all-manager',
    'All Departments',
    'Manager',
    'All Departments — Manager (Full Access)',
    'Grants every module and action permission across Customer Management, Products, HR, Sales, and Reports.',
    ARRAY[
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
      'reports.top-sales'
    ]::text[],
    'migration'
  ),
  (
    'all-employee',
    'All Departments',
    'Employee',
    'All Departments — Employee (Read-Only)',
    'Grants view-only access to Customer Management, Product Management, Human Resources, and Sales.',
    ARRAY[
      'customers.access',
      'products.access',
      'hr.access',
      'sales.access'
    ]::text[],
    'migration'
  )
ON CONFLICT (preset_id) DO NOTHING;
