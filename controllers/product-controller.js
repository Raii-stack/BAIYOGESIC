const { requirePool } = require('../db');
const { nextProductCode } = require('../lib/product-code');
const { UNITS, validateProduct } = require('../lib/product-validation');
const { asyncHandler } = require('../middleware/error-handler');
const { canViewAuditStamp } = require('../middleware/permissions');

function stripProductStamp(row, allowAudit) {
  if (allowAudit || !row || typeof row !== 'object') return row;
  const { stamp: _stamp, ...rest } = row;
  return rest;
}

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const PRODUCT_SORT_COLUMNS = { productCode: 'p.prodcode', description: 'p.description', unitPrice: 'price.unitprice' };
const SORT_ORDERS = new Set(['asc', 'desc']);

function requestError(message, statusCode, details) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (details) error.details = details;
  return error;
}

function positiveInteger(value, fallback, maximum) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, maximum) : fallback;
}

async function withAuditContext(username, callback) {
  const client = await requirePool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT set_config($1, $2, true)', ['app.username', username || 'anonymous']);
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

const listProducts = asyncHandler(async (req, res) => {
  const page = positiveInteger(req.query.page, 1, Number.MAX_SAFE_INTEGER);
  const limit = positiveInteger(req.query.limit, DEFAULT_LIMIT, MAX_LIMIT);
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const unit = typeof req.query.unit === 'string' ? req.query.unit.trim().toLowerCase() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';
  const sortBy = req.query.sortBy === undefined ? 'description' : req.query.sortBy;
  const sortOrder = req.query.sortOrder === undefined
    ? 'asc'
    : typeof req.query.sortOrder === 'string' ? req.query.sortOrder.toLowerCase() : '';
  if (typeof sortBy !== 'string' || !Object.hasOwn(PRODUCT_SORT_COLUMNS, sortBy)) {
    throw requestError('sortBy must be productCode, description, or unitPrice', 400);
  }
  if (!SORT_ORDERS.has(sortOrder)) {
    throw requestError('sortOrder must be asc or desc', 400);
  }
  if (unit && !UNITS.has(unit)) throw requestError('Invalid unit filter', 400);
  if (!['all', 'active', 'archived'].includes(status)) throw requestError('Invalid status filter', 400);
  const allowAudit = canViewAuditStamp(req.user);
  if (status === 'archived' && !allowAudit) {
    throw requestError('Insufficient permissions', 403);
  }

  const filters = [];
  const values = [];
  if (search) {
    values.push(`%${search}%`);
    filters.push(`(p.prodcode ILIKE $${values.length} OR p.description ILIKE $${values.length})`);
  }
  if (unit) {
    values.push(unit);
    filters.push(`p.unit = $${values.length}`);
  }
  if (status !== 'all') {
    values.push(status === 'archived');
    filters.push(`p.is_deleted = $${values.length}`);
  } else if (!allowAudit) {
    values.push(false);
    filters.push(`p.is_deleted = $${values.length}`);
  }
  const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const countValues = [...values];
  const offset = (page - 1) * limit;
  values.push(limit, offset);
  const secondarySort = sortBy === 'productCode' ? '' : ', p.prodcode ASC';

  const pool = requirePool();
  const productsResult = await pool.query(
    `SELECT p.prodcode, p.description, p.unit, p.is_deleted, p.stamp,
            price.unitprice, price.effdate::text AS effdate,
            count(*) OVER()::integer AS _total
     FROM public.product p
     LEFT JOIN LATERAL (
       SELECT ph.unitprice, ph.effdate
       FROM public.pricehist ph
       WHERE ph.prodcode = p.prodcode
         AND ph.is_deleted = p.is_deleted
         AND ph.effdate <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date
       ORDER BY ph.effdate DESC
       LIMIT 1
     ) price ON true
     ${whereClause}
     ORDER BY ${PRODUCT_SORT_COLUMNS[sortBy]} ${sortOrder.toUpperCase()} NULLS LAST${secondarySort}
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values
  );

  let total = productsResult.rows[0] ? productsResult.rows[0]._total : 0;
  if (productsResult.rows.length === 0 && offset > 0) {
    const countResult = await pool.query(
      `SELECT count(*)::integer AS total FROM public.product p ${whereClause}`,
      countValues
    );
    total = countResult.rows[0].total;
  }
  const products = productsResult.rows.map(({ _total, ...row }) => stripProductStamp(row, allowAudit));
  res.json({
    success: true,
    data: {
      products,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    }
  });
});

const getPriceHistory = asyncHandler(async (req, res) => {
  const allowAudit = canViewAuditStamp(req.user);
  const prodcode = String(req.params.prodcode || '').trim();
  const productResult = await requirePool().query(
    'SELECT is_deleted FROM public.product WHERE prodcode = $1',
    [prodcode]
  );
  if (!productResult.rows.length || (!allowAudit && productResult.rows[0].is_deleted)) {
    throw requestError('Product not found', 404);
  }

  const historyResult = await requirePool().query(
    `SELECT prodcode, effdate::text AS effdate, unitprice, unitprice AS price, is_deleted, stamp
     FROM public.pricehist
     WHERE prodcode = $1 AND is_deleted = $2
     ORDER BY effdate DESC`,
    [prodcode, productResult.rows[0].is_deleted]
  );
  const prices = historyResult.rows.map((row) => stripProductStamp(row, allowAudit));
  res.json({
    success: true,
    data: {
      prodcode,
      prices,
      priceHistory: prices
    }
  });
});

const addPriceHistory = asyncHandler(async (req, res) => {
  const prodcode = String(req.params.prodcode || '').trim();
  if (!prodcode) throw requestError('Product code is required', 400);

  const rawPrice = req.body?.price ?? req.body?.unitprice;
  if (rawPrice === undefined || rawPrice === null || rawPrice === '') {
    throw requestError('price is required', 400);
  }
  const price = Number(rawPrice);
  if (!Number.isFinite(price) || price <= 0) {
    throw requestError('price must be a positive number', 400);
  }

  const rawEffdate = typeof req.body?.effdate === 'string'
    ? req.body.effdate.trim()
    : typeof req.body?.effectiveDate === 'string'
      ? req.body.effectiveDate.trim()
      : '';
  if (!rawEffdate) {
    throw requestError('effdate is required', 400);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawEffdate) || Number.isNaN(Date.parse(rawEffdate))) {
    throw requestError('effdate must be a valid date in YYYY-MM-DD format', 400);
  }

  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  if (rawEffdate < todayStr) {
    throw requestError('Effective date cannot be in the past', 400);
  }

  const actorUserId = req.user?.sub || req.user?.userId || req.user?.id || req.user?.empno || req.user?.email || 'system';

  try {
    const newPriceRecord = await withAuditContext(req.user?.email || actorUserId, async (client) => {
      const product = await client.query(
        'SELECT prodcode, is_deleted FROM public.product WHERE prodcode = $1 FOR UPDATE',
        [prodcode]
      );
      if (!product.rows.length || product.rows[0].is_deleted) {
        throw requestError('Product not found', 404);
      }

      const duplicate = await client.query(
        'SELECT 1 FROM public.pricehist WHERE prodcode = $1 AND effdate = $2::date LIMIT 1',
        [prodcode, rawEffdate]
      );
      if (duplicate.rows.length) {
        throw requestError('A price entry with this effective date already exists for this product', 400);
      }

      const prevActivePrice = await client.query(
        `SELECT unitprice, effdate::text AS effdate
         FROM public.pricehist
         WHERE prodcode = $1 AND is_deleted = false AND effdate <= $2::date
         ORDER BY effdate DESC
         LIMIT 1`,
        [prodcode, rawEffdate]
      );
      const fallbackPrice = await client.query(
        `SELECT unitprice, effdate::text AS effdate
         FROM public.pricehist
         WHERE prodcode = $1 AND is_deleted = false
         ORDER BY effdate DESC
         LIMIT 1`,
        [prodcode]
      );
      const oldPrice = prevActivePrice.rows.length
        ? Number(prevActivePrice.rows[0].unitprice)
        : (fallbackPrice.rows.length ? Number(fallbackPrice.rows[0].unitprice) : null);

      const inserted = await client.query(
        `INSERT INTO public.pricehist (effdate, prodcode, unitprice, is_deleted)
         VALUES ($1::date, $2, $3, false)
         RETURNING effdate::text AS effdate, prodcode, unitprice, is_deleted, stamp`,
        [rawEffdate, prodcode, price]
      );

      await client.query(
        `INSERT INTO public.audit_log
           (table_name, action, record_key, old_values, new_values, action_by, action_at)
         VALUES
           ('pricehist', 'EDIT', $1, $2::jsonb, $3::jsonb, $4, CURRENT_TIMESTAMP)`,
        [
          prodcode,
          oldPrice !== null ? JSON.stringify({ price: oldPrice, unitprice: oldPrice }) : null,
          JSON.stringify({ event: 'PRICE_UPDATE', prodcode, effdate: rawEffdate, price, unitprice: price }),
          String(actorUserId)
        ]
      );

      return inserted.rows[0];
    });

    res.status(201).json({
      success: true,
      data: {
        price: stripProductStamp({
          prodcode: newPriceRecord.prodcode,
          effdate: newPriceRecord.effdate,
          effectiveDate: newPriceRecord.effdate,
          unitprice: Number(newPriceRecord.unitprice),
          price: Number(newPriceRecord.unitprice),
          is_deleted: newPriceRecord.is_deleted,
          stamp: newPriceRecord.stamp
        }, canViewAuditStamp(req.user))
      }
    });
  } catch (error) {
    if (error.code === '23505') {
      throw requestError('A price entry with this effective date already exists for this product', 400);
    }
    throw error;
  }
});

const createProduct = asyncHandler(async (req, res) => {
  const { description, unit, unitprice } = validateProduct(req.body);
  const requestedCode = typeof req.body?.prodcode === 'string' ? req.body.prodcode.trim() : '';
  if (requestedCode.length > 6) {
    throw requestError('Validation failed', 400, {
      prodcode: 'Product code must be 6 characters or fewer'
    });
  }

  try {
    const product = await withAuditContext(req.user.email, async (client) => {
      const prodcode = requestedCode || await nextProductCode(client);
      const duplicate = await client.query(
        `SELECT 1
         FROM public.product
         WHERE is_deleted = false
           AND lower(trim(description)) = lower(trim($1))
         LIMIT 1`,
        [description]
      );
      if (duplicate.rows.length) {
        throw requestError('A product with that description already exists', 409, {
          description: 'An active product with this description already exists'
        });
      }
      const result = await client.query(
        `INSERT INTO public.product (prodcode, description, unit, is_deleted)
         VALUES ($1, $2, $3, false)
         RETURNING prodcode, description, unit, is_deleted, stamp`,
        [prodcode, description, unit]
      );
      const priceResult = await client.query(
        `INSERT INTO public.pricehist (effdate, prodcode, unitprice, is_deleted)
         VALUES ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date, $1, $2, false)
         RETURNING effdate::text AS effdate, unitprice`,
        [prodcode, unitprice]
      );
      return { ...result.rows[0], ...priceResult.rows[0] };
    });
    res.status(201).json({ success: true, data: { product: stripProductStamp(product, canViewAuditStamp(req.user)) } });
  } catch (error) {
    if (error.code === '23505') throw requestError('A product with that code already exists', 409);
    throw error;
  }
});

const updateProduct = asyncHandler(async (req, res) => {
  const { description, unit, unitprice } = validateProduct(req.body);
  const prodcode = String(req.params.prodcode || '').trim();

  const product = await withAuditContext(req.user.email, async (client) => {
    const result = await client.query(
      `UPDATE public.product
       SET description = $1, unit = $2
       WHERE prodcode = $3 AND is_deleted = false
       RETURNING prodcode, description, unit, is_deleted, stamp`,
      [description, unit, prodcode]
    );
    if (!result.rows.length) return null;

    const currentPrice = await client.query(
      `SELECT unitprice, effdate::text AS effdate FROM public.pricehist
       WHERE prodcode = $1 AND is_deleted = false AND effdate <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date
       ORDER BY effdate DESC LIMIT 1`,
      [prodcode]
    );
    let savedPrice = currentPrice.rows[0];
    if (!savedPrice || Number(savedPrice.unitprice) !== unitprice) {
      const oldUnitprice = currentPrice.rows.length ? Number(currentPrice.rows[0].unitprice) : null;
      const priceResult = await client.query(
        `INSERT INTO public.pricehist (effdate, prodcode, unitprice, is_deleted)
         VALUES ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date, $1, $2, false)
         ON CONFLICT (effdate, prodcode)
         DO UPDATE SET unitprice = EXCLUDED.unitprice, is_deleted = false
         RETURNING unitprice, effdate::text AS effdate`,
        [prodcode, unitprice]
      );
      savedPrice = priceResult.rows[0];
      const actorUserId = req.user?.sub || req.user?.userId || req.user?.id || req.user?.empno || req.user?.email || 'system';
      await client.query(
        `INSERT INTO public.audit_log
           (table_name, action, record_key, old_values, new_values, action_by, action_at)
         VALUES
           ('pricehist', 'EDIT', $1, $2::jsonb, $3::jsonb, $4, CURRENT_TIMESTAMP)`,
        [
          prodcode,
          oldUnitprice !== null ? JSON.stringify({ price: oldUnitprice, unitprice: oldUnitprice }) : null,
          JSON.stringify({ event: 'PRICE_UPDATE', prodcode, price: unitprice, unitprice }),
          String(actorUserId)
        ]
      );
    }
    return { ...result.rows[0], ...savedPrice };
  });
  if (!product) throw requestError('Product not found', 404);
  res.json({ success: true, data: { product: stripProductStamp(product, canViewAuditStamp(req.user)) } });
});

const archiveProduct = asyncHandler(async (req, res) => {
  const prodcode = String(req.params.prodcode || '').trim();
  if (!prodcode) throw requestError('Product code is required', 400);
  let product;
  try {
    product = await withAuditContext(req.user?.email || 'system', async (client) => {
      const existing = await client.query(
        'SELECT prodcode FROM public.product WHERE prodcode = $1 AND is_deleted = false FOR UPDATE',
        [prodcode]
      );
      if (!existing.rows.length) return null;

      const activeSale = await client.query(
        'SELECT 1 FROM public.salesdetail WHERE prodcode = $1 AND is_deleted = false LIMIT 1',
        [prodcode]
      );
      if (activeSale.rows.length) throw requestError('Cannot archive product while active sales records exist.', 409);

      await client.query(
        'UPDATE public.pricehist SET is_deleted = true WHERE prodcode = $1 AND is_deleted = false',
        [prodcode]
      );
      const result = await client.query(
        `UPDATE public.product SET is_deleted = true
         WHERE prodcode = $1 AND is_deleted = false
         RETURNING prodcode, description, unit, is_deleted, stamp`,
        [prodcode]
      );
      return result.rows[0];
    });
  } catch (error) {
    if (error.code === 'P0001' && /active related record/i.test(error.message || '')) {
      throw requestError('Cannot archive product while active sales records exist.', 409);
    }
    throw error;
  }
  if (!product) throw requestError('Product not found', 404);
  res.json({ success: true, data: { product: stripProductStamp(product, canViewAuditStamp(req.user)) } });
});

const restoreProduct = asyncHandler(async (req, res) => {
  const prodcode = String(req.params.prodcode || '').trim();
  if (!prodcode) throw requestError('Product code is required', 400);
  const product = await withAuditContext(req.user?.email || 'system', async (client) => {
    const existing = await client.query(
      'SELECT prodcode FROM public.product WHERE prodcode = $1 AND is_deleted = true FOR UPDATE',
      [prodcode]
    );
    if (!existing.rows.length) return null;

    const result = await client.query(
      `UPDATE public.product SET is_deleted = false
       WHERE prodcode = $1 AND is_deleted = true
       RETURNING prodcode, description, unit, is_deleted, stamp`,
      [prodcode]
    );
    await client.query(
      'UPDATE public.pricehist SET is_deleted = false WHERE prodcode = $1 AND is_deleted = true',
      [prodcode]
    );
    return result.rows[0];
  });
  if (!product) throw requestError('Product not found', 404);
  res.json({ success: true, data: { product: stripProductStamp(product, canViewAuditStamp(req.user)) } });
});

module.exports = { listProducts, getPriceHistory, addPriceHistory, createProduct, updateProduct, archiveProduct, restoreProduct };
