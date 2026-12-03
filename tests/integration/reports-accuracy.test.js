// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// S4-TST-03: Reports Accuracy & Permission verification.
//
// A stateful in-memory mock of `public` re-implements the exact formulas of the
// seven report database objects (migration 20261102000000_issue_72) so the
// controller output can be asserted against hand-computed business values:
//   - totalsales / salesamount / total = ROUND(SUM(quantity * unitprice), 2)
//   - unitprice resolved from the latest pricehist tier with effdate <= salesdate
//   - ranking = ROW_NUMBER() OVER (ORDER BY amount DESC, tiebreakers ASC)
//   - date range filters on s.salesdate, Top N LIMIT, product master as-of today
// ---------------------------------------------------------------------------

let activePool;

require.cache[require.resolve('../../db')] = {
  id: require.resolve('../../db'),
  filename: require.resolve('../../db'),
  loaded: true,
  exports: { requirePool: () => activePool },
};

const reports = require('../../controllers/report-controller');
const { requirePermission } = require('../../middleware/permissions');

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

function createReportMockDb() {
  const state = {
    customers: [
      { custno: 'C0001', custname: 'Acme Corporation', is_deleted: false },
      { custno: 'C0002', custname: 'Globex LLC', is_deleted: false },
      { custno: 'C0003', custname: 'Initech (Archived)', is_deleted: true },
    ],
    products: [
      { prodcode: 'P0001', description: 'Industrial Widget A', unit: 'pc', is_deleted: false },
      { prodcode: 'P0002', description: 'Service Component B', unit: 'ea', is_deleted: false },
      { prodcode: 'P0003', description: 'Unpriced Part C', unit: 'pc', is_deleted: false },
      { prodcode: 'P0004', description: 'Deleted Part D', unit: 'pc', is_deleted: true },
    ],
    pricehist: [
      { prodcode: 'P0001', effdate: '2026-01-01', unitprice: '10.00', is_deleted: false },
      { prodcode: 'P0001', effdate: '2026-09-01', unitprice: '13.75', is_deleted: false },
      { prodcode: 'P0002', effdate: '2026-01-01', unitprice: '19.40', is_deleted: false },
      // P0003 intentionally has no price history -> currentprice 0.00
    ],
    employees: [
      { empno: '00001', firstname: 'Ana', lastname: 'Cruz', gender: 'F', birthdate: '1990-01-01', hiredate: '2020-01-01', sepdate: null, is_deleted: false },
      { empno: '00002', firstname: 'Bo', lastname: 'Li', gender: 'M', birthdate: '1988-05-05', hiredate: '2021-03-01', sepdate: null, is_deleted: false },
      { empno: '00003', firstname: 'Cy', lastname: 'Ray', gender: 'F', birthdate: '1992-07-07', hiredate: '2019-01-01', sepdate: '2026-06-01', is_deleted: false },
    ],
    jobs: [
      { jobcode: 'J1', jobdesc: 'Rank File' },
      { jobcode: 'J2', jobdesc: 'Manager' },
    ],
    departments: [
      { deptcode: 'D1', deptname: 'Sales' },
      { deptcode: 'D2', deptname: 'Engineering' },
    ],
    jobhistory: [
      { empno: '00001', jobcode: 'J1', deptcode: 'D1', effdate: '2024-01-01', salary: '20000', is_deleted: false },
      { empno: '00001', jobcode: 'J2', deptcode: 'D1', effdate: '2026-01-01', salary: '50000', is_deleted: false },
    ],
    sales: [
      { transno: 'TR000001', salesdate: '2026-05-15', custno: 'C0001', empno: '00001', is_deleted: false },
      { transno: 'TR000002', salesdate: '2026-10-15', custno: 'C0001', empno: '00002', is_deleted: false },
      { transno: 'TR000003', salesdate: '2026-10-20', custno: 'C0002', empno: '00001', is_deleted: false },
    ],
    salesdetail: [
      { transno: 'TR000001', prodcode: 'P0001', quantity: '4', is_deleted: false },
      { transno: 'TR000001', prodcode: 'P0002', quantity: '2', is_deleted: false },
      { transno: 'TR000002', prodcode: 'P0001', quantity: '2', is_deleted: false },
      { transno: 'TR000003', prodcode: 'P0001', quantity: '10', is_deleted: false },
    ],
  };

  const priceAsOf = (prodcode, salesdate) => {
    const matches = state.pricehist
      .filter((p) => p.prodcode === prodcode && !p.is_deleted && p.effdate <= salesdate)
      .sort((a, b) => b.effdate.localeCompare(a.effdate));
    return matches[0] || null;
  };

  const inRange = (salesdate, from, to) =>
    (!from || salesdate >= from) && (!to || salesdate <= to);

  function topCustomers(from, to, limit) {
    const totals = new Map();
    for (const sale of state.sales) {
      if (sale.is_deleted || !inRange(sale.salesdate, from, to)) continue;
      const customer = state.customers.find((c) => c.custno === sale.custno && !c.is_deleted);
      if (!customer) continue;
      let sum = 0;
      for (const line of state.salesdetail) {
        if (line.transno !== sale.transno || line.is_deleted) continue;
        const price = priceAsOf(line.prodcode, sale.salesdate);
        sum += Number(line.quantity) * Number(price?.unitprice || 0);
      }
      totals.set(customer.custno, {
        custno: customer.custno,
        custname: customer.custname,
        totalsales: round2((totals.get(customer.custno)?.totalsales || 0) + sum),
      });
    }
    return [...totals.values()]
      .sort((a, b) => b.totalsales - a.totalsales || a.custname.localeCompare(b.custname) || a.custno.localeCompare(b.custno))
      .slice(0, limit)
      .map((row, index) => ({ rank: index + 1, ...row }));
  }

  function topProducts(from, to, limit) {
    const totals = new Map();
    for (const sale of state.sales) {
      if (sale.is_deleted || !inRange(sale.salesdate, from, to)) continue;
      for (const line of state.salesdetail) {
        if (line.transno !== sale.transno || line.is_deleted) continue;
        const product = state.products.find((p) => p.prodcode === line.prodcode && !p.is_deleted);
        if (!product) continue;
        const price = priceAsOf(line.prodcode, sale.salesdate);
        const amount = Number(line.quantity) * Number(price?.unitprice || 0);
        const entry = totals.get(product.prodcode) || {
          prodcode: product.prodcode,
          description: product.description,
          qtysold: 0,
          salesamount: 0,
        };
        entry.qtysold += Number(line.quantity);
        entry.salesamount = round2(entry.salesamount + amount);
        totals.set(product.prodcode, entry);
      }
    }
    return [...totals.values()]
      .sort((a, b) => b.salesamount - a.salesamount || a.description.localeCompare(b.description) || a.prodcode.localeCompare(b.prodcode))
      .slice(0, limit)
      .map((row, index) => ({ rank: index + 1, ...row }));
  }

  function topSales(from, to, limit, scopeEmpno) {
    const rows = [];
    for (const sale of state.sales) {
      if (sale.is_deleted || !inRange(sale.salesdate, from, to)) continue;
      if (scopeEmpno && sale.empno !== scopeEmpno) continue;
      let total = 0;
      for (const line of state.salesdetail) {
        if (line.transno !== sale.transno || line.is_deleted) continue;
        const price = priceAsOf(line.prodcode, sale.salesdate);
        total += Number(line.quantity) * Number(price?.unitprice || 0);
      }
      const customer = state.customers.find((c) => c.custno === sale.custno);
      const employee = state.employees.find((e) => e.empno === sale.empno);
      rows.push({
        transno: sale.transno,
        salesdate: sale.salesdate,
        custname: customer?.custname || null,
        employeename: [employee?.firstname, employee?.lastname].filter(Boolean).join(' ').trim() || null,
        total: round2(total),
      });
    }
    return rows
      .sort((a, b) => b.total - a.total || b.salesdate.localeCompare(a.salesdate) || b.transno.localeCompare(a.transno))
      .slice(0, limit)
      .map((row, index) => ({ rank: index + 1, ...row }));
  }

  function productMaster(asOf = new Date().toISOString().slice(0, 10)) {
    return state.products
      .filter((p) => !p.is_deleted)
      .map((p) => ({ prodcode: p.prodcode, description: p.description, unit: p.unit, currentprice: round2(priceAsOf(p.prodcode, asOf)?.unitprice || 0) }))
      .sort((a, b) => a.description.localeCompare(b.description) || a.prodcode.localeCompare(b.prodcode));
  }

  const activeEmployees = () =>
    state.employees
      .filter((e) => !e.is_deleted && e.sepdate === null)
      .map((e) => ({ empno: e.empno, lastname: e.lastname, firstname: e.firstname, gender: e.gender, birthdate: e.birthdate, hiredate: e.hiredate }))
      .sort((a, b) => a.lastname.localeCompare(b.lastname) || a.firstname.localeCompare(b.firstname) || a.empno.localeCompare(b.empno));

  const allEmployees = () =>
    state.employees
      .filter((e) => !e.is_deleted)
      .map((e) => ({ empno: e.empno, lastname: e.lastname, firstname: e.firstname, gender: e.gender, birthdate: e.birthdate, hiredate: e.hiredate, sepdate: e.sepdate, status: e.sepdate === null ? 'Active' : 'Separated' }))
      .sort((a, b) => a.lastname.localeCompare(b.lastname) || a.firstname.localeCompare(b.firstname) || a.empno.localeCompare(b.empno));

  function jobHistory(empno) {
    return state.jobhistory
      .filter((jh) => !jh.is_deleted && (!empno || jh.empno === empno))
      .map((jh) => ({
        effdate: jh.effdate,
        jobdesc: state.jobs.find((j) => j.jobcode === jh.jobcode)?.jobdesc || jh.jobcode,
        deptname: state.departments.find((d) => d.deptcode === jh.deptcode)?.deptname || jh.deptcode,
        salary: jh.salary,
      }))
      .sort((a, b) => b.effdate.localeCompare(a.effdate));
  }

  const employeeOptions = () =>
    state.employees
      .filter((e) => !e.is_deleted && e.sepdate === null)
      .map((e) => ({ empno: e.empno, fullname: `${e.firstname} ${e.lastname}`.trim() }))
      .sort((a, b) => a.fullname.localeCompare(b.fullname));

  const query = vi.fn(async (sql, params = []) => {
    const text = sql.replace(/\s+/g, ' ').trim();
    const [from = null, to = null, limit = 10] = params;

    if (text.startsWith('SELECT * FROM public.report_top_customers')) return { rows: topCustomers(from, to, limit) };
    if (text.startsWith('SELECT * FROM public.report_product_master_list')) return { rows: productMaster() };
    if (text.startsWith('SELECT * FROM public.report_top_products')) return { rows: topProducts(from, to, limit) };
    if (text.startsWith('SELECT * FROM public.report_active_employees')) return { rows: activeEmployees() };
    if (text.startsWith('SELECT * FROM public.report_all_employees')) return { rows: allEmployees() };
    if (text.startsWith('SELECT * FROM public.report_employee_job_history')) return { rows: jobHistory(params[0]) };
    if (text.includes('FROM public.report_top_sales_view')) {
      const empnoMatch = /s\.empno = '([^']+)'/.exec(text);
      return { rows: topSales(from, to, limit, empnoMatch ? empnoMatch[1] : null) };
    }
    if (text.includes('FROM public.employee e') && text.includes('AS fullname')) return { rows: employeeOptions() };
    throw new Error(`Unhandled SQL in report mock: ${text}`);
  });

  return { state, query, pool: { query, connect: async () => ({ query, release() {} }) } };
}

function invokeHandler(handler, { user = { role: 'superadmin', empno: '00001' }, query = {} } = {}) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      body: undefined,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; resolve(this); return this; },
    };
    const next = (error) => {
      if (error) {
        res.statusCode = error.statusCode || 500;
        res.body = { success: false, error: { message: error.message, details: error.details } };
      }
      resolve(res);
    };
    Promise.resolve(handler({ user, query }, res, next)).then(() => resolve(res)).catch(next);
  });
}

function checkPermission(rights, action) {
  const req = { user: { role: 'employee', rights } };
  const res = {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let allowed = false;
  requirePermission('Reports', action)(req, res, () => { allowed = true; });
  return { allowed, res };
}

beforeEach(() => {
  activePool = createReportMockDb().pool;
});

describe('[S4-TST-03] Report calculation accuracy (all 7 reports)', () => {
  it('Top Customers aggregates quantity*unitprice per customer and ranks by totalsales DESC', async () => {
    const res = await invokeHandler(reports.topCustomers);
    expect(res.statusCode).toBe(200);
    expect(res.body.data.report).toBe('top-customers');
    // C0002: 10 * 13.75 = 137.50 ; C0001: (4*10 + 2*19.40) + (2*13.75) = 78.80 + 27.50 = 106.30
    expect(res.body.data.rows).toEqual([
      { rank: 1, custno: 'C0002', custname: 'Globex LLC', totalsales: 137.5 },
      { rank: 2, custno: 'C0001', custname: 'Acme Corporation', totalsales: 106.3 },
    ]);
  });

  it('Top Products sums quantity and salesamount per product with historical pricing', async () => {
    const res = await invokeHandler(reports.topProducts);
    expect(res.statusCode).toBe(200);
    // P0001: qty 16, amount 40 + 27.50 + 137.50 = 205.00 ; P0002: qty 2, amount 38.80
    expect(res.body.data.rows).toEqual([
      { rank: 1, prodcode: 'P0001', description: 'Industrial Widget A', qtysold: 16, salesamount: 205 },
      { rank: 2, prodcode: 'P0002', description: 'Service Component B', qtysold: 2, salesamount: 38.8 },
    ]);
  });

  it('Top Sales ranks individual transactions by order total (price-as-of salesdate)', async () => {
    const res = await invokeHandler(reports.topSales);
    expect(res.statusCode).toBe(200);
    expect(res.body.data.rows).toEqual([
      { rank: 1, transno: 'TR000003', salesdate: '2026-10-20', custname: 'Globex LLC', employeename: 'Ana Cruz', total: 137.5 },
      { rank: 2, transno: 'TR000001', salesdate: '2026-05-15', custname: 'Acme Corporation', employeename: 'Ana Cruz', total: 78.8 },
      { rank: 3, transno: 'TR000002', salesdate: '2026-10-15', custname: 'Acme Corporation', employeename: 'Bo Li', total: 27.5 },
    ]);
  });

  it('Product Master List uses the current price as of today (0.00 when no tier exists)', async () => {
    const res = await invokeHandler(reports.productMaster);
    expect(res.statusCode).toBe(200);
    expect(res.body.data.rows).toEqual([
      { prodcode: 'P0001', description: 'Industrial Widget A', unit: 'pc', currentprice: 13.75 },
      { prodcode: 'P0002', description: 'Service Component B', unit: 'ea', currentprice: 19.4 },
      { prodcode: 'P0003', description: 'Unpriced Part C', unit: 'pc', currentprice: 0 },
    ]);
  });

  it('Active Employees excludes separated staff while All Employees flags status', async () => {
    const active = await invokeHandler(reports.activeEmployees);
    expect(active.body.data.rows.map((r) => r.empno)).toEqual(['00001', '00002']);

    const all = await invokeHandler(reports.allEmployees);
    expect(all.body.data.rows).toEqual([
      { empno: '00001', lastname: 'Cruz', firstname: 'Ana', gender: 'F', birthdate: '1990-01-01', hiredate: '2020-01-01', sepdate: null, status: 'Active' },
      { empno: '00002', lastname: 'Li', firstname: 'Bo', gender: 'M', birthdate: '1988-05-05', hiredate: '2021-03-01', sepdate: null, status: 'Active' },
      { empno: '00003', lastname: 'Ray', firstname: 'Cy', gender: 'F', birthdate: '1992-07-07', hiredate: '2019-01-01', sepdate: '2026-06-01', status: 'Separated' },
    ]);
  });

  it('Employee Job History returns chronological (effdate DESC) rows and employee options', async () => {
    const res = await invokeHandler(reports.jobHistory, { query: { empno: '00001' } });
    expect(res.statusCode).toBe(200);
    expect(res.body.data.rows).toEqual([
      { effdate: '2026-01-01', jobdesc: 'Manager', deptname: 'Sales', salary: '50000' },
      { effdate: '2024-01-01', jobdesc: 'Rank File', deptname: 'Sales', salary: '20000' },
    ]);
    expect(res.body.data.employees).toEqual([
      { empno: '00001', fullname: 'Ana Cruz' },
      { empno: '00002', fullname: 'Bo Li' },
    ]);
  });
});

describe('[S4-TST-03] Report date filtering and Top N boundaries', () => {
  it('applies startDate/endDate to Top Customers (only in-range sales counted)', async () => {
    const res = await invokeHandler(reports.topCustomers, {
      query: { startDate: '2026-05-01', endDate: '2026-05-31', limit: '10' },
    });
    expect(res.body.data.rows).toEqual([
      { rank: 1, custno: 'C0001', custname: 'Acme Corporation', totalsales: 78.8 },
    ]);
  });

  it('applies date range to Top Sales and Top Products', async () => {
    const sales = await invokeHandler(reports.topSales, {
      query: { startDate: '2026-10-01', endDate: '2026-10-31', limit: '10' },
    });
    expect(sales.body.data.rows.map((r) => r.transno)).toEqual(['TR000003', 'TR000002']);

    const products = await invokeHandler(reports.topProducts, {
      query: { startDate: '2026-05-01', endDate: '2026-05-31', limit: '10' },
    });
    expect(products.body.data.rows).toEqual([
      { rank: 1, prodcode: 'P0001', description: 'Industrial Widget A', qtysold: 4, salesamount: 40 },
      { rank: 2, prodcode: 'P0002', description: 'Service Component B', qtysold: 2, salesamount: 38.8 },
    ]);
  });

  it('honours the Top N limit and returns fewer rows when the range is narrow', async () => {
    const res = await invokeHandler(reports.topCustomers, { query: { limit: '1' } });
    expect(res.body.data.rows).toHaveLength(1);
    expect(res.body.data.rows[0].custno).toBe('C0002');
  });

  it('returns an empty list (not an error) when no sales fall in the range', async () => {
    const res = await invokeHandler(reports.topSales, {
      query: { startDate: '2025-01-01', endDate: '2025-12-31', limit: '10' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.data.rows).toEqual([]);
  });

  it.each([
    [{ startDate: 'not-a-date' }, 'From date must be a valid date.'],
    [{ startDate: '2026-02-30' }, 'From date must be a valid date.'],
    [{ endDate: '2026-13-01' }, 'To date must be a valid date.'],
    [{ startDate: '2026-11-01', endDate: '2026-10-01' }, 'From date cannot be after To date.'],
    [{ limit: '0' }, 'Limit must be an integer from 1 to 100.'],
    [{ limit: '101' }, 'Limit must be an integer from 1 to 100.'],
    [{ limit: '2.5' }, 'Limit must be an integer from 1 to 100.'],
  ])('rejects invalid filter %# with HTTP 400', async (query, message) => {
    const res = await invokeHandler(reports.topSales, { query });
    expect(res.statusCode).toBe(400);
    expect(res.body.error.message).toBe(message);
  });

  it('rejects an unknown employee on Employee Job History with HTTP 400', async () => {
    const res = await invokeHandler(reports.jobHistory, { query: { empno: '99999' } });
    expect(res.statusCode).toBe(400);
    expect(res.body.error.message).toBe('Select a valid active employee.');
    expect(res.body.error.details.empno).toBe('Employee was not found.');
  });
});

describe('[S4-TST-03] Report permission enforcement (HTTP 403)', () => {
  it.each([
    ['top-customers', 'reports.top-customers'],
    ['product-master', 'reports.product-master'],
    ['top-products', 'reports.top-products'],
    ['active-employees', 'reports.active-employees'],
    ['all-employees', 'reports.all-employees'],
    ['job-history', 'reports.job-history'],
    ['top-sales', 'reports.top-sales'],
  ])('grants %s only with its specific right', (action, right) => {
    expect(checkPermission([right], action).allowed).toBe(true);
    const denied = checkPermission(['reports.access'], action);
    expect(denied.allowed).toBe(false);
    expect(denied.res.statusCode).toBe(403);
    expect(denied.res.body.error.statusCode).toBe(403);
  });

  it('blocks an employee holding a different report right from another report', () => {
    const denied = checkPermission(['reports.top-sales'], 'top-customers');
    expect(denied.allowed).toBe(false);
    expect(denied.res.statusCode).toBe(403);
  });

  it('scopes Top Sales to the caller for non-superadmin viewers (peopleScope)', async () => {
    const scoped = createReportMockDb();
    activePool = scoped.pool;
    const res = await invokeHandler(reports.topSales, {
      user: { role: 'employee', empno: '00002', rights: ['reports.top-sales'] },
      query: { limit: '10' },
    });
    expect(res.statusCode).toBe(200);
    // Only TR000002 belongs to empno 00002.
    expect(res.body.data.rows).toEqual([
      { rank: 1, transno: 'TR000002', salesdate: '2026-10-15', custname: 'Acme Corporation', employeename: 'Bo Li', total: 27.5 },
    ]);
    const sql = scoped.query.mock.calls.map(([text]) => text).join('\n');
    expect(sql).toContain("s.empno = '00002'");
  });
});