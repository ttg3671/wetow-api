import dbConnectionPromise from "../config/db.js";
import { asyncHandler, withTransaction, getCursorPaginationParams, sendCursorPaginatedResponse, sendSuccess } from '../utils/paginationHelper.js';
import { handleValidationErrors, createError } from "../utils/validationHelper.js";
import { getOrSetCache, clearCache } from "../utils/cache.js";

/**
 * STEP 1: Mechanic Shop Profile (CRUD)
 */
export const registerMechanicShop = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;

  const result = await withTransaction(db, async (connection) => {
    const {
      business_name, logo, dba, tax_id_pin, business_address, city, state, zip_code, phone, email, website,
    } = req.body;

    // Check for duplicate business name or phone
    const [[existing]] = await connection.query(
        "SELECT id FROM mechanic_shops WHERE business_name = ? OR phone = ? LIMIT 1",
        [business_name, phone]
    );
    if (existing) {
        throw createError("A shop with this business name or phone number already exists.", 400);
    }

    // 1. Check if provider foundation exists
    let providerId;
    const [[existingProvider]] = await connection.query("SELECT id FROM tow_providers WHERE user_id = ? LIMIT 1", [parseInt(userId, 10)]);
    
    if (existingProvider) {
        providerId = existingProvider.id;
    } else {
        throw createError("Provider registration not found. Please contact support.", 404);
    }

    // 2. Create mechanic shop
    const [shopResult] = await connection.query(
      `INSERT INTO mechanic_shops 
       (provider_id, business_name, logo, dba, tax_id_pin, business_address, city, state, zip_code, phone, email, website) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [parseInt(providerId, 10), business_name, logo, dba, tax_id_pin, business_address, city, state, zip_code, phone, email, website]
    );

    // Invalidate list cache
    await clearCache(`mechanic:list:${userId}:*`);

    return { providerId, shopId: shopResult.insertId};
  });

  return sendSuccess(res, result);
});

/**
 * Get all shops belonging to the authenticated user (Cursor Pagination)
 */
export const getMechanicShops = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { limit, cursor } = getCursorPaginationParams(req.query);

  const cacheKey = `mechanic:list:${userId}:${cursor || 'start'}:${limit}`;

  const results = await getOrSetCache(cacheKey, async () => {
    let query = `
      SELECT tp.id as provider_id, tp.is_verified, ms.* 
      FROM tow_providers tp
      JOIN mechanic_shops ms ON tp.id = ms.provider_id
      WHERE tp.user_id = ?
    `;
    const params = [parseInt(userId, 10)];

    if (cursor) {
      query += " AND ms.id < ?";
      params.push(parseInt(cursor, 10));
    }

    query += " ORDER BY ms.id DESC LIMIT ?";
    params.push(limit + 1);

    const [shops] = await db.query(query, params);

    const hasMore = shops.length > limit;
    const items = hasMore ? shops.slice(0, limit) : shops;
    const nextCursor = hasMore ? items[items.length - 1].id : null;

    return { items, nextCursor, hasMore };
  }, 300);

  return sendCursorPaginatedResponse(res, results.items, { nextCursor: results.nextCursor, hasMore: results.hasMore }); 
});

/**
 * Get specific shop by ID (with ownership check)
 */
export const getMechanicShop = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Shop ID

  const cacheKey = `mechanic:profile:${id}:${userId}`;

  const shop = await getOrSetCache(cacheKey, async () => {
    const [[data]] = await db.query(
      `SELECT tp.id as provider_id, tp.is_verified, ms.* 
       FROM tow_providers tp
       JOIN mechanic_shops ms ON tp.id = ms.provider_id
       WHERE ms.id = ? AND tp.user_id = ?`,
      [parseInt(id, 10), parseInt(userId, 10)]
    );

    return data;
  }, 600);

  if (!shop) throw createError("Mechanic shop not found or access denied.", 404);

  return sendSuccess(res, shop);
});

export const updateMechanicShop = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Shop ID

  await withTransaction(db, async (connection) => {
    const {
      business_name, logo, dba, tax_id_pin, business_address, city, state, zip_code, phone, email, website
    } = req.body;

    const [[shop]] = await connection.query(
      "SELECT 1 FROM mechanic_shops ms JOIN tow_providers tp ON ms.provider_id = tp.id WHERE ms.id = ? AND tp.user_id = ?",
      [parseInt(id, 10), parseInt(userId, 10)]
    );
    if (!shop) throw createError("Mechanic shop not found or access denied.", 404);

    const [[existing]] = await connection.query(
        "SELECT id FROM mechanic_shops WHERE (business_name = ? OR phone = ?) AND id != ? LIMIT 1",
        [business_name, phone, parseInt(id, 10)]
    );
    if (existing) {
        throw createError("Another shop with this business name or phone number already exists.", 400);
    }

    await connection.query(
      `UPDATE mechanic_shops SET 
       business_name=?, logo=?, dba=?, tax_id_pin=?, business_address=?, city=?, state=?, zip_code=?, phone=?, email=?, website=?
       WHERE id = ?`,
      [business_name, logo, dba, tax_id_pin, business_address, city, state, zip_code, phone, email, website, parseInt(id, 10)]
    );

    // Invalidate caches
    await clearCache(`mechanic:profile:${id}:${userId}`);
    await clearCache(`mechanic:list:${userId}:*`);
  });

  return sendSuccess(res, null);
});

export const deleteMechanicShop = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Shop ID

  const [result] = await db.query(
    `DELETE ms FROM mechanic_shops ms
     JOIN tow_providers tp ON ms.provider_id = tp.id
     WHERE ms.id = ? AND tp.user_id = ?`,
    [parseInt(id, 10), parseInt(userId, 10)]
  );
  
  if (result.affectedRows === 0) throw createError("Mechanic shop profile not found or access denied.", 404);

  // Invalidate caches
  await clearCache(`mechanic:profile:${id}:${userId}`);
  await clearCache(`mechanic:list:${userId}:*`);
  await clearCache(`mechanic:compliance:${id}:${userId}`);
  await clearCache(`mechanic:services:${id}:${userId}`);
  await clearCache(`mechanic:verification:${id}:${userId}`);
  await clearCache(`mechanic:config:${id}:${userId}`);

  return sendSuccess(res, null);
});

/**
 * Get Verification Status
 */
export const getVerificationStatus = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;

  const cacheKey = `mechanic:verification:${userId}`;

  const provider = await getOrSetCache(cacheKey, async () => {
    const [[data]] = await db.query(
      "SELECT tp.is_verified, tp.stripe_onboarding_complete FROM tow_providers tp JOIN mechanic_shops ms ON tp.id = ms.provider_id WHERE tp.user_id = ? LIMIT 1",
      [parseInt(userId, 10)]
    );
    return data;
  }, 600);

  if (!provider) throw createError("Mechanic shop not found or access denied.", 404);

  return sendSuccess(res, { 
    is_verified: !!provider.is_verified,
    stripe_onboarding_complete: !!provider.stripe_onboarding_complete
  });
});

/**
 * STEP 2: Compliance & Docs (CRUD: Get, Post, Update)
 */
export const createMechanicCompliance = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { mechanic_shop_id, license_number, license_expiry, license_doc_url, insurance_provider, policy_number, insurance_cert_url } = req.body;

  const [[shop]] = await db.query(
    "SELECT 1 FROM mechanic_shops ms JOIN tow_providers tp ON ms.provider_id = tp.id WHERE tp.user_id = ?",
    [parseInt(userId, 10)]
  );
  if (!shop) throw createError("Mechanic shop not found or access denied.", 404);

  const [[existing]] = await db.query(
    "SELECT 1 FROM mechanic_compliance WHERE mechanic_shop_id = ? LIMIT 1",
    [parseInt(mechanic_shop_id, 10)]
  );
  if (existing) {
    throw createError("Compliance information already exists for this shop. Use the update endpoint instead.", 400);
  }

  const [result] = await db.query(
    `INSERT INTO mechanic_compliance 
     (mechanic_shop_id, license_number, license_expiry, license_doc_url, insurance_provider, policy_number, insurance_cert_url) 
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [parseInt(mechanic_shop_id, 10), license_number, license_expiry, license_doc_url, insurance_provider, policy_number, insurance_cert_url]
  );

  await clearCache(`mechanic:compliance:${mechanic_shop_id}:${userId}`);

  return sendSuccess(res, result.insertId);
});

export const getMechanicCompliance = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Shop ID

  const cacheKey = `mechanic:compliance:${id}:${userId}`;

  const compliance = await getOrSetCache(cacheKey, async () => {
    const [[data]] = await db.query(
      `SELECT mc.* FROM mechanic_compliance mc
       JOIN mechanic_shops ms ON mc.mechanic_shop_id = ms.id
       JOIN tow_providers tp ON ms.provider_id = tp.id
       WHERE ms.id = ? AND tp.user_id = ?`,
      [parseInt(id, 10), parseInt(userId, 10)]
    );

    if (data) {
      const [services] = await db.query(
        "SELECT service_id FROM mechanical_services WHERE mechanic_shop_id = ?",
        [parseInt(id, 10)]
      );
      data.service_ids = services.map(s => s.service_id);
    }
    return data;
  }, 600);

  if (!compliance) throw createError("Compliance records not found for this provider.", 404);

  return sendSuccess(res, compliance);
});

export const updateMechanicCompliance = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Shop ID
  const { mechanic_shop_id, license_number, license_expiry, license_doc_url, insurance_provider, policy_number, insurance_cert_url } = req.body;

  const [[shop]] = await db.query(
    "SELECT 1 FROM mechanic_shops ms JOIN tow_providers tp ON ms.provider_id = tp.id WHERE ms.id = ? AND tp.user_id = ?",
    [parseInt(mechanic_shop_id, 10), parseInt(userId, 10)]
  );
  if (!shop) throw createError("Mechanic shop not found or access denied.", 404);

  const [result] = await db.query(
    `UPDATE mechanic_compliance SET 
     license_number=?, license_expiry=?, license_doc_url=?, insurance_provider=?, policy_number=?, insurance_cert_url=?
     WHERE mechanic_shop_id = ?`,
    [license_number, license_expiry, license_doc_url, insurance_provider, policy_number, insurance_cert_url, parseInt(mechanic_shop_id, 10)]
  );

  if (result.affectedRows === 0) throw createError("Compliance record not found to update.", 404);

  await clearCache(`mechanic:compliance:${mechanic_shop_id}:${userId}`);

  return sendSuccess(res, null);
});

/**
 * Service List CRUD
 */
export const createService = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { category, service_name } = req.body;

    const [[existing]] = await db.query(
        "SELECT 1 FROM service_list WHERE service_name = ? AND category = ? LIMIT 1",
        [service_name, category]
    );
    if (existing) throw createError("This service already exists in this category.", 400);

    const [result] = await db.query(
        "INSERT INTO service_list (category, service_name) VALUES (?, ?)",
        [category, service_name]
    );
    return sendSuccess(res, result.insertId);
});

export const getServices = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { category } = req.query;
    const { limit, cursor } = getCursorPaginationParams(req.query);

    let query = "SELECT * FROM service_list WHERE category = 'MECHANIC'";
    const params = [];

    if (cursor) {
        query += " AND id > ?";
        params.push(parseInt(cursor, 10));
    }

    query += " ORDER BY id ASC LIMIT ?";
    params.push(limit + 1);

    const [services] = await db.query(query, params);

    const hasMore = services.length > limit;
    const results = hasMore ? services.slice(0, limit) : services;
    const nextCursor = hasMore ? results[results.length - 1].id : null;

    return sendCursorPaginatedResponse(res, results, { nextCursor, hasMore });
});

export const updateService = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;
    const { category, service_name } = req.body;

    const [[existing]] = await db.query(
        "SELECT id FROM service_list WHERE service_name = ? AND category = ? AND id != ? LIMIT 1",
        [service_name, category, parseInt(id, 10)]
    );
    if (existing) throw createError("Another service with this name already exists in this category.", 400);

    const [result] = await db.query(
        "UPDATE service_list SET service_name = ? WHERE id = ?",
        [service_name, parseInt(id, 10)]
    );
    if (result.affectedRows === 0) throw createError("Service not found.", 404);
    return sendSuccess(res, null);
});

export const deleteService = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;
    const [result] = await db.query("DELETE FROM service_list WHERE id = ?", [parseInt(id, 10)]);
    if (result.affectedRows === 0) throw createError("Service not found.", 404);
    return sendSuccess(res, null);
});


/**
 * STEP 4: Configuration & Service Management (CRUD)
 */
export const createConfig = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;

  const result = await withTransaction(db, async (connection) => {
    const { mechanic_shop_id, locations, service_radius_km, availability_hours, service_ids } = req.body;

    // 1. Ownership & Existence Check
    const [[shop]] = await connection.query(
      `SELECT ms.id, tp.id as provider_id 
       FROM mechanic_shops ms 
       JOIN tow_providers tp ON ms.provider_id = tp.id 
       WHERE ms.id = ? AND tp.user_id = ? LIMIT 1`,
      [parseInt(mechanic_shop_id, 10), parseInt(userId, 10)]
    );
    if (!shop) throw createError("Mechanic shop not found or access denied.", 404);

    // 2. Duplicate Check
    const [[existing]] = await connection.query(
      "SELECT 1 FROM mechanic_config WHERE mechanic_shop_id = ? LIMIT 1",
      [parseInt(mechanic_shop_id, 10)]
    );
    if (existing) throw createError("Configuration already exists for this shop.", 400);

    // 3. Insert Config
    const [insertResult] = await connection.query(
      `INSERT INTO mechanic_config (mechanic_shop_id, locations, service_radius_km, availability_hours) 
       VALUES (?, ?, ?, ?)`,
      [
        parseInt(mechanic_shop_id, 10), 
        JSON.stringify(locations),
        service_radius_km || 10, 
        availability_hours || 24
      ]
    );

    // 4. Update Services (if provided)
    if (service_ids && Array.isArray(service_ids) && service_ids.length > 0) {
      await connection.query("DELETE FROM mechanical_services WHERE mechanic_shop_id = ?", [mechanic_shop_id]);
      const values = service_ids.map(sid => [mechanic_shop_id, parseInt(sid, 10)]);
      await connection.query("INSERT INTO mechanical_services (mechanic_shop_id, service_id) VALUES ?", [values]);
    }

    await clearCache(`mechanic:config:${mechanic_shop_id}:${userId}`);
    await clearCache(`mechanic:services:${mechanic_shop_id}:${userId}`);

    return insertResult.insertId;
  });

  return sendSuccess(res, result);
});

export const getConfig = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Shop ID

  const cacheKey = `mechanic:config:${id}:${userId}`;

  const config = await getOrSetCache(cacheKey, async () => {
    const [[data]] = await db.query(
      `SELECT mcfg.*
       FROM mechanic_config mcfg
       WHERE mcfg.mechanic_shop_id = ?`,
      [parseInt(id, 10)]
    );

    if (!data) return null;

    // Parse JSON locations
    data.locations = typeof data.locations === 'string' ? JSON.parse(data.locations) : data.locations;

    const [services] = await db.query(
      "SELECT service_id AS id FROM mechanical_services WHERE mechanic_shop_id = ?",
      [parseInt(id, 10)]
    );

    data.service_ids = services.map(i => i.id);

    return data;
  }, 600);

  if (!config) throw createError("Configuration not found or access denied.", 404);

  return sendSuccess(res, config);
});

export const updateConfig = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Shop ID

  await withTransaction(db, async (connection) => {
    const { mechanic_shop_id, locations, service_radius_km, availability_hours, service_ids } = req.body;

    const [[shop]] = await connection.query(
      `SELECT 1
       FROM mechanic_shops ms 
       JOIN tow_providers tp ON ms.provider_id = tp.id 
       WHERE ms.id = ? AND tp.user_id = ? LIMIT 1`,
      [parseInt(mechanic_shop_id, 10), parseInt(userId, 10)]
    );
    if (!shop) throw createError("Mechanic shop not found or access denied.", 404);

    const [updateResult] = await connection.query(
      `UPDATE mechanic_config SET
       locations=?, service_radius_km=?, availability_hours=?
       WHERE mechanic_shop_id = ?`,
      [JSON.stringify(locations), service_radius_km, availability_hours, parseInt(mechanic_shop_id, 10)]
    );

    if (updateResult.affectedRows === 0) throw createError("Configuration record not found.", 404);

    if (service_ids && Array.isArray(service_ids)) {
      await connection.query("DELETE FROM mechanical_services WHERE mechanic_shop_id = ?", [parseInt(mechanic_shop_id, 10)]);
      if (service_ids.length > 0) {
        const values = service_ids.map(sid => [parseInt(mechanic_shop_id, 10), parseInt(sid, 10)]);
        await connection.query("INSERT INTO mechanical_services (mechanic_shop_id, service_id) VALUES ?", [values]);
      }
    }

    await clearCache(`mechanic:config:${id}:${userId}`);
    await clearCache(`mechanic:services:${id}:${userId}`);
  });

  return sendSuccess(res, null);
});


/**
 * Fetch All Bids for the Authenticated Provider
 */
export const getMyBids = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const providerId = req.user.id;
  const { limit, cursor } = getCursorPaginationParams(req.query);

  let query = "SELECT * FROM bids WHERE provider_id = ? AND service_type = 'MECHANIC'";
  const params = [providerId];

  if (cursor) {
    query += " AND id < ?";
    params.push(parseInt(cursor, 10));
  }
  query += " ORDER BY id DESC LIMIT ?";
  params.push(limit + 1);

  const [bids] = await db.query(query, params);
  const hasMore = bids.length > limit;
  const results = hasMore ? bids.slice(0, limit) : bids;
  const nextCursor = hasMore ? results[results.length - 1].id : null;

  return sendCursorPaginatedResponse(res, results, { nextCursor, hasMore });
});

/**
 * Get Specific Bid by Bid ID (With Ownership Check)
 */
export const getBidById = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const providerId = req.user.id;
  const { id } = req.params;

  const [[bid]] = await db.query(
    `SELECT * FROM bids WHERE id = ? AND provider_id = ? AND service_type = 'MECHANIC'`,
    [parseInt(id, 10), providerId]
  );

  if (!bid) throw createError("Bid not found or access denied.", 404);

  return sendSuccess(res, bid);
});

export const updateBid = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const providerId = req.user.id;
  const { id } = req.params;
  const { amount, estimated_arrival_time, provider_notes } = req.body;

  const [result] = await db.query(
    "UPDATE bids SET amount = ?, estimated_arrival_time = ?, provider_notes = ? WHERE id = ? AND provider_id = ?",
    [amount, estimated_arrival_time, provider_notes, id, providerId]
  );

  if (result.affectedRows === 0) throw createError("Bid not found or access denied.", 404);
  return sendSuccess(res, null);
});

export const deleteBid = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const providerId = req.user.id;
  const { id } = req.params;

  const [result] = await db.query("DELETE FROM bids WHERE id = ? AND provider_id = ?", [id, providerId]);
  if (result.affectedRows === 0) throw createError("Bid not found or access denied.", 404);
  return sendSuccess(res, null);
});
