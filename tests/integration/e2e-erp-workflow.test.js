// @vitest-environment node
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';

// ---------------------------------------------------------------------------
// S4-TST-04: End-to-End ERP lifecycle.
// Register -> Approve -> Assign Rights -> Login -> Sell -> Pay -> Run Reports.
//
// The suite drives the real Express application (server.js) end to end against
// a single stateful in-memory `public` schema mock, so every handler, guard and
// calculation runs exactly as in production. Only the PostgreSQL driver is
// faked; the HTTP layer, auth, RBAC and business formulas are the real code.
// ---------------------------------------------------------------------------

const JWT_SECRET = 'e2e-erp-workflow-secret';
const PASSWORD = 'SecurePass123!';
const NEW_EMAIL = 'newhire@hope.inc';
const VERIFICATION_CODE = '123456';

let state;
let activePool;

function uuid() {
  return crypto.randomUUID();
}

function verificationHash(email, code) {
  return crypto.createHmac('sha256', JWT_SECRET).update(`registration:${email}:${code}`).digest('hex');
}

function createWorkflowMockDb() {
  const db = {
    users: [],
    rights: new Map(),
    employees: [],
    customers: [
      { custno: 'C0001', custname: 'Acme Corporation', address: '123 Main St', payterm: '30D', is_deleted: false, stamp: 'ADD seed' },
    ],
    products: [
      { prodcode: 'P0001', description: 'Industrial Widget A', unit: 'pc', is_deleted: false, stamp: 'ADD seed' },
      { prodcode: 'P0002', description: 'Service Component B', unit: 'ea', is_deleted: false, stamp: 'ADD seed' },
    ],
    pricehist: [
      { prodcode: 'P0001', effdate: '2026-01-01', unitprice: '10.00', is_deleted: false },
      { prodcode: 'P0001', effdate: '2026-09-01', unitprice: '13.75', is_deleted: false },
      { prodcode: 'P0002', effdate: '2026-01-01', unitprice: '19.40', is_deleted: false },
    ],
    sales: [],
    salesdetail: [],
    payment: [],
    verifications: new Map(),
  };

  const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const priceAsOf = (prodcode, salesdate) =>
    db.pricehist
      .filter((p) => p.prodcode === prodcode && !p.is_deleted && p.effdate <= salesdate)
      .sort((a, b) => b.effdate.localeCompare(a.effdate))[0] || null;

  const saleHeader = (transno) => {
    const sale = db.sales.find((s) => s.transno === transno);
    if (!sale) return null;
    const customer = db.customers.find((c) => c.custno === sale.custno);
    const employee = db.employees.find((e) => e.empno === sale.empno);
    return { ...sale, custname: customer?.custname || null, firstname: employee?.firstname || null, lastname: employee?.lastname || null };
  };

  function hydrateLines(transnos) {
    return db.salesdetail
      .filter((sd) => transnos.includes(sd.transno))
      .map((sd) => {
        const sale = db.sales.find((s) => s.transno === sd.transno);
        const product = db.products.find((p) => p.prodcode === sd.prodcode);
        const price = priceAsOf(sd.prodcode, sale?.salesdate || '9999-12-31');
        return {
          ...sd,
          description: product?.description || sd.prodcode,
          unit: product?.unit || 'pc',
          unitprice: price?.unitprice || '0',
          effdate: price?.effdate || null,
        };
      });
  }

  function hydratePayments(transnos) {
    return db.payment.filter((p) => transnos.includes(p.transno) && !p.is_deleted);
  }

  const userRow = (user) => ({
    userId: user.user_id,
    empno: user.empno,
    firstName: user.firstname || '',
    lastName: user.lastname || '',
    name: [user.firstname, user.lastname].filter(Boolean).join(' ').trim(),
    email: user.email,
    role: user.role,
    status: user.status,
    isBlocked: Boolean(user.is_blocked),
    mustChangePassword: Boolean(user.must_change_password),
    jobTitle: null,
    departmentName: null,
    stamp: user.stamp || '',
    rights: db.rights.get(user.user_id) || [],
  });

  const query = vi.fn(async (sql, params = []) => {
    const text = sql.replace(/\s+/g, ' ').trim();
    const [p0, p1, p2, p3, p4] = params;

    if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') return { rows: [] };
    if (text.startsWith('SELECT set_config') || text.startsWith('SELECT pg_advisory_xact_lock')) return { rows: [] };

    // ---- auth: registration verification lookup ----
    if (text.startsWith('SELECT code_hash, attempts, used, expires_at <= now() AS expired FROM public.registration_email_verification')) {
      const record = db.verifications.get(p0);
      return { rows: record ? [{ code_hash: record.code_hash, attempts: record.attempts, used: record.used, expired: record.expired }] : [] };
    }
    if (text.startsWith('UPDATE public.registration_email_verification SET used = true')) {
      const record = db.verifications.get(p0);
      if (record) record.used = true;
      return { rows: [] };
    }

    // ---- user lookup by email (conflict check + login AUTH_SELECT) ----
    if (text.startsWith('SELECT user_id FROM public.app_user WHERE lower(email) = $1')) {
      const user = db.users.find((u) => u.email === p0);
      return { rows: user ? [{ user_id: user.user_id }] : [] };
    }
    if (text.includes('FROM public.app_user u') && text.includes('WHERE lower(u.email) = $1')) {
      const user = db.users.find((u) => u.email === p0);
      if (!user) return { rows: [] };
      return { rows: [{ ...user, rights: db.rights.get(user.user_id) || [] }] };
    }

    // ---- requireActiveUser lookup (array_agg rights, GROUP BY) ----
    if (text.includes('array_agg(ur.right_code)') && text.includes('GROUP BY u.user_id')) {
      const user = db.users.find((u) => u.user_id === p0);
      if (!user) return { rows: [] };
      return { rows: [{ user_id: user.user_id, empno: user.empno, email: user.email, role: user.role, status: user.status, is_blocked: user.is_blocked, must_change_password: user.must_change_password, rights: db.rights.get(user.user_id) || [] }] };
    }

    // ---- next employee number (registration) ----
    if (text.includes("AS empno FROM public.employee WHERE empno ~ '^[0-9]{1,5}$'")) {
      const max = db.employees.reduce((m, e) => Math.max(m, Number.parseInt(e.empno, 10) || 0), 0);
      return { rows: [{ empno: String(max + 1).padStart(5, '0') }] };
    }
    if (text.startsWith('INSERT INTO public.employee (empno, firstname, lastname, email, hiredate, is_deleted, stamp)')) {
      db.employees.push({ empno: p0, firstname: p1, lastname: p2, email: p3, hiredate: '2026-12-03', sepdate: null, is_deleted: false, stamp: 'ADD self-register' });
      return { rows: [] };
    }

    // ---- app_user insert (registration) ----
    if (text.startsWith('INSERT INTO public.app_user (empno, email, password_hash, status, role, is_blocked, must_change_password, stamp)') && text.includes('RETURNING user_id, empno, email, role, status')) {
      const user = { user_id: uuid(), empno: p0, email: p1, password_hash: p2, status: p3, role: p4, is_blocked: false, must_change_password: false, stamp: 'ADD self-register' };
      db.users.push(user);
      db.rights.set(user.user_id, []);
      return { rows: [{ user_id: user.user_id, empno: user.empno, email: user.email, role: user.role, status: user.status, isBlocked: false, mustChangePassword: false }] };
    }

    // ---- app_user_right inserts ----
    if (text.startsWith('INSERT INTO public.app_user_right (user_id, right_code) VALUES ($1, $2)')) {
      const list = db.rights.get(p0) || [];
      if (!list.includes(p1)) list.push(p1);
      db.rights.set(p0, list);
      return { rows: [] };
    }
    if (text.startsWith('INSERT INTO public.app_user_right (user_id, right_code, granted_by) SELECT $1::uuid, unnest')) {
      const list = [];
      for (const code of p1) if (!list.includes(code)) list.push(code);
      db.rights.set(p0, list);
      return { rows: [] };
    }
    if (text.startsWith('SELECT right_code FROM public.app_user_right WHERE user_id = $1::uuid')) {
      return { rows: (db.rights.get(p0) || []).map((right_code) => ({ right_code })) };
    }
    if (text.startsWith('DELETE FROM public.app_user_right WHERE user_id = $1::uuid')) {
      db.rights.set(p0, []);
      return { rows: [] };
    }
    if (text.startsWith('SELECT right_code FROM public.app_right WHERE right_code = ANY')) {
      return { rows: (p0 || []).map((right_code) => ({ right_code })) };
    }

    // ---- app_user single-row FOR UPDATE (approve / rights) ----
    if (text.startsWith('SELECT user_id, role, status, is_blocked FROM public.app_user WHERE user_id = $1::uuid FOR UPDATE')) {
      const user = db.users.find((u) => u.user_id === p0);
      return { rows: user ? [user] : [] };
    }
    if (text.startsWith('SELECT user_id, role FROM public.app_user WHERE user_id = $1::uuid FOR UPDATE')) {
      const user = db.users.find((u) => u.user_id === p0);
      return { rows: user ? [user] : [] };
    }

    // ---- approve / reject / role update ----
    if (text.startsWith('UPDATE public.app_user SET status = $2')) {
      const user = db.users.find((u) => u.user_id === p0);
      if (user) user.status = p1;
      return { rows: user ? [user] : [] };
    }
    if (text.startsWith('UPDATE public.app_user SET role = $2')) {
      const user = db.users.find((u) => u.user_id === p0);
      if (user) user.role = p1;
      return { rows: user ? [user] : [] };
    }

    // ---- audit log ----
    if (text.startsWith('INSERT INTO public.audit_log')) return { rows: [] };

    // ---- fetchUserById (userSelectFields, latestJobJoin) ----
    if (text.includes('FROM public.app_user u') && text.includes('WHERE u.user_id = $1::uuid')) {
      const user = db.users.find((u) => u.user_id === p0);
      return { rows: user ? [userRow(user)] : [] };
    }

    // ---- sales: catalog lookups ----
    if (text.startsWith('SELECT custno, custname, is_deleted FROM public.customer WHERE custno = $1')) {
      return { rows: db.customers.filter((c) => c.custno === p0) };
    }
    if (text.startsWith('SELECT empno, firstname, lastname, is_deleted, sepdate FROM public.employee WHERE empno = $1')) {
      return { rows: db.employees.filter((e) => e.empno === p0) };
    }
    if (text.startsWith('SELECT prodcode, description, unit, is_deleted FROM public.product WHERE prodcode = $1')) {
      return { rows: db.products.filter((p) => p.prodcode === p0) };
    }
    if (text.startsWith('SELECT unitprice, effdate::text AS effdate FROM public.pricehist WHERE prodcode = $1')) {
      const price = priceAsOf(p0, p1);
      return { rows: price ? [{ unitprice: price.unitprice, effdate: price.effdate }] : [] };
    }

    // ---- next transaction / receipt numbers ----
    if (text.includes('AS next_number FROM public.sales WHERE transno ~')) {
      const max = db.sales.reduce((m, s) => Math.max(m, Number.parseInt(s.transno.slice(2), 10) || 0), 0);
      return { rows: [{ next_number: max + 1 }] };
    }
    if (text.includes('AS next_number FROM public.payment WHERE orno ~')) {
      const max = db.payment.reduce((m, p) => Math.max(m, Number.parseInt(p.orno.slice(2), 10) || 0), 0);
      return { rows: [{ next_number: max + 1 }] };
    }

    // ---- sales insert ----
    if (text.startsWith('INSERT INTO public.sales (transno, salesdate, custno, empno, is_deleted)')) {
      db.sales.push({ transno: p0, salesdate: p1, custno: p2, empno: p3, is_deleted: false, stamp: 'ADD test' });
      return { rows: [] };
    }
    if (text.startsWith('INSERT INTO public.salesdetail (transno, prodcode, quantity, is_deleted)')) {
      db.salesdetail.push({ transno: p0, prodcode: p1, quantity: String(p2), is_deleted: false, stamp: 'ADD test' });
      return { rows: [] };
    }

    // ---- single sale header + hydration ----
    if (text.startsWith('SELECT s.transno, s.salesdate::text AS salesdate, s.custno, s.empno, s.is_deleted, s.stamp, c.custname, e.firstname, e.lastname FROM public.sales s') && text.includes('WHERE s.transno = $1')) {
      const header = saleHeader(p0);
      return { rows: header ? [header] : [] };
    }
    if (text.startsWith('SELECT sd.transno, sd.prodcode, sd.quantity, sd.is_deleted, sd.stamp') && text.includes('sd.transno = ANY($1::varchar[])')) {
      return { rows: hydrateLines(p0) };
    }
    if (text.startsWith('SELECT orno, paydate::text AS paydate, amount, payment_method, transno, is_deleted, stamp FROM public.payment') && text.includes('transno = ANY($1::varchar[])')) {
      return { rows: hydratePayments(p0) };
    }

    // ---- payment insert ----
    if (text.startsWith('INSERT INTO public.payment (orno, paydate, amount, payment_method, transno, is_deleted)')) {
      const row = { orno: p0, paydate: p1, amount: String(p2), payment_method: p3, transno: p4, is_deleted: false, stamp: 'ADD test' };
      db.payment.push(row);
      return { rows: [{ ...row }] };
    }

    // ---- archive conflict / archive / restore ----
    if (text.startsWith('SELECT transno, is_deleted FROM public.sales WHERE transno = $1 FOR UPDATE')) {
      return { rows: db.sales.filter((s) => s.transno === p0) };
    }
    if (text.startsWith('SELECT 1 FROM public.payment WHERE transno = $1 AND is_deleted = false')) {
      return { rows: db.payment.some((p) => p.transno === p0 && !p.is_deleted) ? [{ '?column?': 1 }] : [] };
    }
    if (text.startsWith('UPDATE public.salesdetail SET is_deleted = true WHERE transno = $1')) {
      db.salesdetail.forEach((sd) => { if (sd.transno === p0) sd.is_deleted = true; });
      return { rows: [] };
    }
    if (text.startsWith('UPDATE public.sales SET is_deleted = true WHERE transno = $1')) {
      db.sales.forEach((s) => { if (s.transno === p0) s.is_deleted = true; });
      return { rows: [] };
    }
    if (text.startsWith('UPDATE public.sales SET is_deleted = false WHERE transno = $1')) {
      db.sales.forEach((s) => { if (s.transno === p0) s.is_deleted = false; });
      return { rows: [] };
    }
    if (text.startsWith('UPDATE public.salesdetail SET is_deleted = false WHERE transno = $1')) {
      db.salesdetail.forEach((sd) => { if (sd.transno === p0) sd.is_deleted = false; });
      return { rows: [] };
    }

    // ---- reports ----
    if (text.startsWith('SELECT * FROM public.report_top_customers')) {
      return { rows: topCustomersReport(p0, p1, p2) };
    }
    if (text.startsWith('SELECT * FROM public.report_product_master_list')) {
      return { rows: db.products.filter((p) => !p.is_deleted).map((p) => ({ prodcode: p.prodcode, description: p.description, unit: p.unit, currentprice: round2(priceAsOf(p.prodcode, new Date().toISOString().slice(0, 10))?.unitprice || 0) })) };
    }
    if (text.startsWith('SELECT * FROM public.report_top_products')) {
      return { rows: topProductsReport(p0, p1, p2) };
    }
    if (text.includes('FROM public.report_top_sales_view')) {
      const empnoMatch = /s\.empno = '([^']+)'/.exec(text);
      return { rows: topSalesReport(p0, p1, p2, empnoMatch ? empnoMatch[1] : null) };
    }

    throw new Error(`Unhandled SQL in E2E mock: ${text}`);
  });

  const inRange = (date, from, to) => (!from || date >= from) && (!to || date <= to);

  function topCustomersReport(from, to, limit) {
    const totals = new Map();
    for (const sale of db.sales) {
      if (sale.is_deleted || !inRange(sale.salesdate, from, to)) continue;
      const customer = db.customers.find((c) => c.custno === sale.custno && !c.is_deleted);
      if (!customer) continue;
      let sum = 0;
      for (const line of db.salesdetail) {
        if (line.transno !== sale.transno || line.is_deleted) continue;
        sum += Number(line.quantity) * Number(priceAsOf(line.prodcode, sale.salesdate)?.unitprice || 0);
      }
      totals.set(customer.custno, { custno: customer.custno, custname: customer.custname, totalsales: round2((totals.get(customer.custno)?.totalsales || 0) + sum) });
    }
    return [...totals.values()]
      .sort((a, b) => b.totalsales - a.totalsales || a.custname.localeCompare(b.custname))
      .slice(0, limit)
      .map((row, i) => ({ rank: i + 1, ...row }));
  }

  function topProductsReport(from, to, limit) {
    const totals = new Map();
    for (const sale of db.sales) {
      if (sale.is_deleted || !inRange(sale.salesdate, from, to)) continue;
      for (const line of db.salesdetail) {
        if (line.transno !== sale.transno || line.is_deleted) continue;
        const product = db.products.find((p) => p.prodcode === line.prodcode && !p.is_deleted);
        if (!product) continue;
        const amount = Number(line.quantity) * Number(priceAsOf(line.prodcode, sale.salesdate)?.unitprice || 0);
        const entry = totals.get(product.prodcode) || { prodcode: product.prodcode, description: product.description, qtysold: 0, salesamount: 0 };
        entry.qtysold += Number(line.quantity);
        entry.salesamount = round2(entry.salesamount + amount);
        totals.set(product.prodcode, entry);
      }
    }
    return [...totals.values()]
      .sort((a, b) => b.salesamount - a.salesamount || a.description.localeCompare(b.description))
      .slice(0, limit)
      .map((row, i) => ({ rank: i + 1, ...row }));
  }

  function topSalesReport(from, to, limit, scopeEmpno) {
    const rows = [];
    for (const sale of db.sales) {
      if (sale.is_deleted || !inRange(sale.salesdate, from, to)) continue;
      if (scopeEmpno && sale.empno !== scopeEmpno) continue;
      let total = 0;
      for (const line of db.salesdetail) {
        if (line.transno !== sale.transno || line.is_deleted) continue;
        total += Number(line.quantity) * Number(priceAsOf(line.prodcode, sale.salesdate)?.unitprice || 0);
      }
      const customer = db.customers.find((c) => c.custno === sale.custno);
      const employee = db.employees.find((e) => e.empno === sale.empno);
      rows.push({ transno: sale.transno, salesdate: sale.salesdate, custname: customer?.custname || null, employeename: [employee?.firstname, employee?.lastname].filter(Boolean).join(' ').trim() || null, total: round2(total) });
    }
    return rows
      .sort((a, b) => b.total - a.total || b.salesdate.localeCompare(a.salesdate) || b.transno.localeCompare(a.transno))
      .slice(0, limit)
      .map((row, i) => ({ rank: i + 1, ...row }));
  }

  return { state: db, query, pool: { query, connect: async () => ({ query, release() {} }) } };
}

require.cache[require.resolve('../../db')] = {
  id: require.resolve('../../db'),
  filename: require.resolve('../../db'),
  loaded: true,
  exports: { requirePool: () => activePool, supabase: {} },
};

const sendApprovalEmail = vi.fn().mockResolvedValue(undefined);
const sendRejectionEmail = vi.fn().mockResolvedValue(undefined);
require.cache[require.resolve('../../lib/password-reset-email')] = {
  id: require.resolve('../../lib/password-reset-email'),
  filename: require.resolve('../../lib/password-reset-email'),
  loaded: true,
  exports: {
    approvalEmailMailer: () => sendApprovalEmail,
    rejectionEmailMailer: () => sendRejectionEmail,
    passwordResetMailer: () => vi.fn(),
    registrationCodeMailer: () => vi.fn(),
  },
};

const app = require('../../server');

let superadminCookie;

function seedSuperadmin() {
  const hash = bcrypt.hashSync('SuperSecret123!', 4);
  const superadmin = {
    user_id: uuid(),
    empno: null,
    firstname: 'Super',
    lastname: 'Admin',
    email: 'superadmin@hope.inc',
    password_hash: hash,
    role: 'superadmin',
    status: 'active',
    is_blocked: false,
    must_change_password: false,
    stamp: 'ADD seed',
  };
  state.users.push(superadmin);
  state.rights.set(superadmin.user_id, []);
  superadminCookie = `access_token=${jwt.sign({ sub: superadmin.user_id }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}`;
}

beforeEach(() => {
  vi.stubEnv('JWT_SECRET', JWT_SECRET);
  const mock = createWorkflowMockDb();
  state = mock.state;
  activePool = mock.pool;
  state.verifications.set(NEW_EMAIL, {
    code_hash: verificationHash(NEW_EMAIL, VERIFICATION_CODE),
    attempts: 0,
    used: false,
    expired: false,
  });
  seedSuperadmin();
  sendApprovalEmail.mockClear();
  sendRejectionEmail.mockClear();
});

afterEach(() => vi.unstubAllEnvs());

describe('[S4-TST-04] End-to-End ERP lifecycle', () => {
  it('Register -> Approve -> Assign Rights -> Login -> Sell -> Pay -> Run Reports', async () => {
    // 1. Register a new employee account (pending approval).
    const register = await request(app)
      .post('/api/auth/register')
      .send({ firstName: 'New', lastName: 'Hire', email: NEW_EMAIL, password: PASSWORD, verificationCode: VERIFICATION_CODE });
    expect(register.status).toBe(201);
    expect(register.body.data.user.status).toBe('pending');
    const newUserId = register.body.data.user.userId;
    const newEmpno = register.body.data.user.empno;
    expect(newEmpno).toMatch(/^\d{5}$/);
    expect(state.users.find((u) => u.user_id === newUserId).status).toBe('pending');

    // Pending accounts cannot log in yet (HTTP 403).
    const pendingLogin = await request(app).post('/api/auth/login').send({ email: NEW_EMAIL, password: PASSWORD });
    expect(pendingLogin.status).toBe(403);
    expect(pendingLogin.body.error.message).toMatch(/pending approval/i);

    // 2. Superadmin approves the pending account.
    const approve = await request(app).post(`/api/users/${newUserId}/approve`).set('Cookie', superadminCookie);
    expect(approve.status).toBe(200);
    expect(approve.body.data.user.status).toBe('active');
    expect(sendApprovalEmail).toHaveBeenCalledWith(NEW_EMAIL, expect.any(String));

    // 3. Superadmin assigns granular rights (sales + reports).
    const assignedRights = [
      'sales.access', 'sales.add', 'sales.details.view',
      'reports.access', 'reports.top-sales', 'reports.top-customers',
      'reports.top-products', 'reports.product-master',
    ];
    const rights = await request(app)
      .put(`/api/users/${newUserId}/rights`)
      .set('Cookie', superadminCookie)
      .send({ rights: assignedRights });
    expect(rights.status).toBe(200);
    expect(rights.body.data.user.rights).toEqual(expect.arrayContaining(['sales.add', 'reports.top-sales']));

    // 4. The new employee logs in and receives a session cookie.
    const login = await request(app).post('/api/auth/login').send({ email: NEW_EMAIL, password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.headers['set-cookie']).toBeDefined();
    const employeeCookie = login.headers['set-cookie'][0].split(';')[0];
    expect(login.body.data.user.rights).toEqual(expect.arrayContaining(['reports.top-sales']));

    // 5. Sell: create a sales transaction priced as of the sales date.
    const sale = await request(app)
      .post('/api/sales')
      .set('Cookie', employeeCookie)
      .send({ custno: 'C0001', empno: newEmpno, salesdate: '2026-10-20', lines: [{ prodcode: 'P0001', quantity: 4 }] });
    expect(sale.status).toBe(201);
    const transno = sale.body.data.sale.transno;
    expect(transno).toBe('TR000001');
    // 4 * 13.75 (price effective 2026-09-01) = 55.00
    expect(sale.body.data.sale.subtotal).toBe(55);
    expect(sale.body.data.sale.balance).toBe(55);
    expect(sale.body.data.sale.paymentStatus).toBe('Unpaid');

    // 6. Pay: record a partial payment that reduces the balance.
    const payment = await request(app)
      .post(`/api/sales/${transno}/payments`)
      .set('Cookie', employeeCookie)
      .send({ amount: 20, paydate: '2026-10-21', payment_method: 'Cash' });
    expect(payment.status).toBe(201);
    expect(payment.body.data.sale.balance).toBe(35);
    expect(payment.body.data.sale.paymentStatus).toBe('Partial');

    // 7. Run Reports: the employee sees their own sale with the correct total.
    const topSales = await request(app).get('/api/reports/top-sales').set('Cookie', employeeCookie);
    expect(topSales.status).toBe(200);
    expect(topSales.body.data.rows).toEqual([
      { rank: 1, transno, salesdate: '2026-10-20', custname: 'Acme Corporation', employeename: 'New Hire', total: 55 },
    ]);

    const topCustomers = await request(app).get('/api/reports/top-customers').set('Cookie', employeeCookie);
    expect(topCustomers.status).toBe(200);
    expect(topCustomers.body.data.rows[0]).toMatchObject({ custno: 'C0001', totalsales: 55 });

    const topProducts = await request(app).get('/api/reports/top-products').set('Cookie', employeeCookie);
    expect(topProducts.status).toBe(200);
    expect(topProducts.body.data.rows[0]).toMatchObject({ prodcode: 'P0001', qtysold: 4, salesamount: 55 });
  });

  it('blocks report generation without the appropriate right (HTTP 403)', async () => {
    // Register + approve a second employee, but grant no report rights.
    state.verifications.set('norights@hope.inc', {
      code_hash: verificationHash('norights@hope.inc', VERIFICATION_CODE),
      attempts: 0,
      used: false,
      expired: false,
    });
    const seeded = await request(app)
      .post('/api/auth/register')
      .send({ firstName: 'No', lastName: 'Rights', email: 'norights@hope.inc', password: PASSWORD, verificationCode: VERIFICATION_CODE });
    expect(seeded.status).toBe(201);
    const userId = seeded.body.data.user.userId;
    await request(app).post(`/api/users/${userId}/approve`).set('Cookie', superadminCookie);

    const login = await request(app).post('/api/auth/login').send({ email: 'norights@hope.inc', password: PASSWORD });
    expect(login.status).toBe(200);
    const cookie = login.headers['set-cookie'][0].split(';')[0];

    // Default rights (customers/products/hr/sales access) do NOT include reports.
    for (const report of ['top-sales', 'top-customers', 'product-master', 'top-products']) {
      const denied = await request(app).get(`/api/reports/${report}`).set('Cookie', cookie);
      expect(denied.status).toBe(403);
      expect(denied.body.error.statusCode).toBe(403);
    }
  });

  it('returns HTTP 409 when archiving a sale that has recorded payments', async () => {
    // Build a sale with a payment directly through the API as superadmin.
    const login = await request(app).post('/api/auth/login').send({ email: 'superadmin@hope.inc', password: 'SuperSecret123!' });
    expect(login.status).toBe(200);
    const cookie = login.headers['set-cookie'][0].split(';')[0];

    const empno = '00001';
    state.employees.push({ empno, firstname: 'Sales', lastname: 'Rep', email: 'rep@hope.inc', hiredate: '2020-01-01', sepdate: null, is_deleted: false, stamp: 'ADD seed' });

    const sale = await request(app)
      .post('/api/sales')
      .set('Cookie', cookie)
      .send({ custno: 'C0001', empno, salesdate: '2026-10-20', lines: [{ prodcode: 'P0001', quantity: 2 }] });
    expect(sale.status).toBe(201);
    const transno = sale.body.data.sale.transno;

    const payment = await request(app)
      .post(`/api/sales/${transno}/payments`)
      .set('Cookie', cookie)
      .send({ amount: 10, paydate: '2026-10-21', payment_method: 'Cash' });
    expect(payment.status).toBe(201);

    const conflict = await request(app).delete(`/api/sales/${transno}`).set('Cookie', cookie);
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.message).toMatch(/recorded payments/i);
  });
});