import dbConnectionPromise from "../config/db.js";
import { asyncHandler, withTransaction, getCursorPaginationParams, sendCursorPaginatedResponse, sendSuccess } from '../utils/paginationHelper.js';
import { handleValidationErrors, createError, validateIdExists } from "../utils/validationHelper.js";
import { getOrSetCache, clearCache } from "../utils/cache.js";

/**
 * STEP 1: Tow Company Profile (CRUD)
 */
export const registerTowCompany = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;

  const result = await withTransaction(db, async (connection) => {
    const { company_name, dba, business_phone, dispatch_phone, billing_email, business_address, city, zip_code, logo } = req.body;

    // Prevent duplicate company names
    const [[existingName]] = await connection.query(
      "SELECT 1 FROM tow_companies WHERE company_name = ? LIMIT 1",
      [company_name]
    );
    if (existingName) {
      throw createError("This company name is already registered.", 400);
    }

    // 1. Get or Create provider foundation
    let providerId;
    const [[existingProvider]] = await connection.query(
      "SELECT id FROM tow_providers WHERE user_id = ? LIMIT 1",
      [parseInt(userId, 10)]
    );
    
    if (existingProvider) {
      providerId = existingProvider.id;
    } else {
      throw createError("Provider registration not found. Please contact support.", 404);
    }

    // 2. Insert company details
    const [insertResult] = await connection.query(
      `INSERT INTO tow_companies (provider_id, company_name, dba, business_phone, dispatch_phone, billing_email, business_address, city, zip_code, logo) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [providerId, company_name, dba, business_phone, dispatch_phone, billing_email, business_address, city, zip_code, logo || null]
    );

    // Invalidate list cache
    await clearCache(`tow:list:${userId}:*`);

    return { providerId, id: insertResult.insertId };
  });

  return sendSuccess(res, result);
});

export const getTowCompanies = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { limit, cursor } = getCursorPaginationParams(req.query);

  const cacheKey = `tow:list:${userId}:${cursor || 'start'}:${limit}`;

  const results = await getOrSetCache(cacheKey, async () => {
    let query = `
      SELECT tp.id as provider_id, tp.is_verified, tp.created_at, tc.id as company_id,
             tc.company_name, tc.billing_email, tc.business_address
      FROM tow_providers tp
      JOIN tow_companies tc ON tp.id = tc.provider_id
      WHERE tp.user_id = ?
    `;
    const params = [parseInt(userId, 10)];

    if (cursor) {
      query += " AND tp.id < ?";
      params.push(parseInt(cursor, 10));
    }

    query += " ORDER BY tp.id DESC LIMIT ?";
    params.push(limit + 1);

    const [companies] = await db.query(query, params);

    const hasMore = companies.length > limit;
    const items = hasMore ? companies.slice(0, limit) : companies;
    const nextCursor = hasMore ? items[items.length - 1].provider_id : null;

    return { items, nextCursor, hasMore };
  }, 300); // 5 min cache

  return sendCursorPaginatedResponse(res, results.items, { nextCursor: results.nextCursor, hasMore: results.hasMore });
});

export const getTowCompany = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Provider ID

  const cacheKey = `tow:profile:${id}:${userId}`;

  const company = await getOrSetCache(cacheKey, async () => {
    const [[data]] = await db.query(
      `SELECT tp.id as provider_id, tp.is_verified, tp.created_at, 
              tc.company_name, tc.logo, tc.dba, tc.business_phone, tc.dispatch_phone, 
              tc.billing_email, tc.business_address, tc.city, tc.zip_code
       FROM tow_providers tp
       JOIN tow_companies tc ON tp.id = tc.provider_id
       WHERE tc.id = ? AND tp.user_id = ?`,
      [parseInt(id, 10), parseInt(userId, 10)]
    );
    return data;
  }, 600); // 10 min cache

  if (!company) throw createError("Tow company profile not found or access denied.", 404);

  return sendSuccess(res, company);
});

export const getVerificationStatus = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  // const { id } = req.params; // Can be Provider ID or User ID

  const cacheKey = `tow:verification:${userId}`;

  const provider = await getOrSetCache(cacheKey, async () => {
    const [[data]] = await db.query(
      `SELECT is_verified, stripe_onboarding_complete 
       FROM tow_providers 
       WHERE user_id = ? 
       LIMIT 1`,
      [parseInt(userId, 10)]
    );
    return data;
  }, 600);

  if (!provider) {
    throw createError("Provider profile not found or access denied.", 404);
  }

  return sendSuccess(res, { 
    is_verified: !!provider.is_verified,
    stripe_onboarding_complete: !!provider.stripe_onboarding_complete
  });
});

export const updateTowCompany = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Provider ID

  await withTransaction(db, async (connection) => {
    const { company_name, dba, business_phone, dispatch_phone, billing_email, business_address, city, zip_code, logo } = req.body;

    const [[provider]] = await connection.query("SELECT tp.id FROM tow_providers tp INNER JOIN tow_companies tc ON tc.id = ? WHERE tp.user_id = ?", [parseInt(id, 10), parseInt(userId, 10)]);
    if (!provider) throw createError("Tow company profile not found or access denied.", 404);

    const [[existingName]] = await connection.query(
      "SELECT 1 FROM tow_companies WHERE company_name = ? AND provider_id != ? LIMIT 1",
      [company_name, parseInt(provider.id, 10)]
    );
    if (existingName) {
      throw createError("This company name is already registered by another provider.", 400);
    }

    await connection.query(
      `UPDATE tow_companies SET 
       company_name=?, dba=?, business_phone=?, dispatch_phone=?, billing_email=?, business_address=?, city=?, zip_code=?, logo=?
       WHERE provider_id = ? AND id = ?`,
      [company_name, dba, business_phone, dispatch_phone, billing_email, business_address, city, zip_code, logo || null, parseInt(provider.id, 10), parseInt(id, 10)]
    );

    // Invalidate caches
    await clearCache(`tow:profile:${id}:${userId}`);
    await clearCache(`tow:list:${userId}:*`);
  });

  return sendSuccess(res, null);
});

export const deleteTowCompany = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Provider ID

  const [result] = await db.query("DELETE FROM tow_companies WHERE id = ?", [parseInt(id, 10)]);

  if (result.affectedRows === 0) throw createError("Tow company profile not found or access denied.", 404);

  // Invalidate caches
  await clearCache(`tow:profile:${id}:${userId}`);
  await clearCache(`tow:list:${userId}:*`);
  await clearCache(`tow:verification:${id}:${userId}`);
  await clearCache(`tow:compliance:${id}:${userId}`);
  await clearCache(`tow:docs:${id}:${userId}`);
  await clearCache(`tow:config:${id}:${userId}`);

  return sendSuccess(res, null);
});

/**
 * STEP 2: Compliance Management (CRUD)
 */
export const createCompliance = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const userId = req.user.id;
  const db = await dbConnectionPromise;

  const result = await withTransaction(db, async (connection) => {
    const { company_id, usdot_number, mc_number } = req.body;

    const [[company]] = await connection.query(
      `SELECT 1 FROM tow_companies tc WHERE tc.id = ? limit 1`,
      [parseInt(company_id, 10)]
    );
    if (!company) throw createError("Company not found or access denied.", 404);

    const [[tcc]] = await connection.query(
      `SELECT 1 FROM tow_compliance tc WHERE tc.company_id = ? limit 1`,
      [parseInt(company_id, 10)]
    );
    if (tcc) throw createError("Added", 400);

    const [[existingUSDOT]] = await db.query(
      "SELECT 1 FROM tow_compliance WHERE usdot_number = ? AND company_id != ? LIMIT 1",
      [usdot_number, parseInt(company_id, 10)]
    );
    if (existingUSDOT) throw createError("This USDOT number is already registered.", 400);

    const [[existingMC]] = await db.query(
      "SELECT 1 FROM tow_compliance WHERE mc_number = ? AND company_id != ? LIMIT 1",
      [mc_number, parseInt(company_id, 10)]
    );
    if (existingMC) throw createError("This MC number is already registered.", 400);

    const [insertResult] = await connection.query(
      "INSERT INTO tow_compliance (company_id, usdot_number, mc_number) VALUES (?, ?, ?)",
      [parseInt(company_id, 10), usdot_number, mc_number]
    );

    await clearCache(`tow:compliance:${company_id}:${userId}`);

    return insertResult.insertId;
  });

  return sendSuccess(res, result);
});

export const getCompliance = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Company ID

  const cacheKey = `tow:compliance:${id}:${userId}`;

  const compliance = await getOrSetCache(cacheKey, async () => {
    const [[data]] = await db.query(
      `SELECT tcomp.* FROM tow_compliance tcomp
       JOIN tow_companies tc ON tcomp.company_id = tc.id
       JOIN tow_providers tp ON tc.provider_id = tp.id
       WHERE tcomp.company_id = ? AND tp.user_id = ?`,
      [parseInt(id, 10), parseInt(userId, 10)]
    );
    return data;
  }, 600);

  if (!compliance) throw createError("Compliance info not found or access denied.", 404);

  return sendSuccess(res, compliance);
});

export const updateCompliance = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Company ID
  const { company_id, usdot_number, mc_number } = req.body;

  const [[company]] = await db.query(
      `SELECT 1 FROM tow_companies tc WHERE tc.id = ? limit 1`,
      [parseInt(company_id, 10)]
    );
    if (!company) throw createError("Company not found or access denied.", 404);

  const [[tcc]] = await db.query(
    `SELECT 1 FROM tow_compliance WHERE id = ? limit 1`,
    [parseInt(id, 10)]
  );
  if (!tcc) throw createError("Company not found or access denied.", 404);

  const [[existingUSDOT]] = await db.query(
    "SELECT 1 FROM tow_compliance WHERE usdot_number = ? AND id != ? LIMIT 1",
    [usdot_number, parseInt(id, 10)]
  );
  if (existingUSDOT) throw createError("This USDOT number is already registered.", 400);

  const [[existingMC]] = await db.query(
    "SELECT 1 FROM tow_compliance WHERE mc_number = ? AND id != ? LIMIT 1",
    [mc_number, parseInt(id, 10)]
  );
  if (existingMC) throw createError("This MC number is already registered.", 400);

  const [result] = await db.query(
    "UPDATE tow_compliance SET usdot_number = ?, mc_number = ? WHERE id = ?",
    [usdot_number, mc_number, parseInt(id, 10)]
  );

  if (result.affectedRows === 0) throw createError("Compliance record not found.", 404);

  await clearCache(`tow:compliance:${company_id}:${userId}`);

  return sendSuccess(res, null);
});

/**
 * STEP 3: Document Management (CRUD)
 */
export const createDocument = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;

  const result = await withTransaction(db, async (connection) => {
    const { company_id, documents } = req.body;

      const [[company]] = await db.query(
        `SELECT 1 FROM tow_companies tc WHERE tc.id = ? limit 1`,
        [parseInt(company_id, 10)]
      );
      if (!company) throw createError("Company not found or access denied.", 404);

    const [[existingDoc]] = await connection.query(
      "SELECT 1 FROM tow_documents WHERE company_id = ? LIMIT 1",
      [parseInt(company_id, 10)]
    );
    if (existingDoc) throw createError("Added.", 400);

    const insertedIds = [];
    for (const doc of documents) {
      const { doc_type, image_url } = doc;
      // const [[existingDoc]] = await connection.query(
      //   "SELECT 1 FROM tow_documents WHERE doc_type = ? AND company_id = ? AND image_url = ? LIMIT 1",
      //   [doc_type, parseInt(company_id, 10), image_url]
      // );
      
      // if (existingDoc) continue;

      const [insertResult] = await connection.query(
        "INSERT INTO tow_documents (company_id, doc_type, image_url) VALUES (?, ?, ?)", 
        [parseInt(company_id, 10), doc_type, image_url]
      );
      insertedIds.push(insertResult.insertId);
    }

    await clearCache(`tow:docs:${company_id}:${userId}`);

    return insertedIds;
  });

  return sendSuccess(res, result);
});

export const getDocuments = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Company ID

  const cacheKey = `tow:docs:${id}:${userId}`;

  const documents = await getOrSetCache(cacheKey, async () => {
    const [data] = await db.query(
      `SELECT td.* FROM tow_documents td
       JOIN tow_companies tc ON td.company_id = tc.id
       JOIN tow_providers tp ON tc.provider_id = tp.id
       WHERE td.company_id = ? AND tp.user_id = ?`,
      [parseInt(id, 10), parseInt(userId, 10)]
    );
    return data;
  }, 600);

  return sendSuccess(res, documents);
});

export const updateDocument = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  // const { id } = req.params; // Company ID
  const { company_id, documents } = req.body;

  const result = await withTransaction(db, async (connection) => {
    const [[company]] = await db.query(
        `SELECT 1 FROM tow_companies tc WHERE tc.id = ? limit 1`,
        [parseInt(company_id, 10)]
      );
      if (!company) throw createError("Company not found or access denied.", 404);

    const [[existingDoc]] = await connection.query(
      "SELECT 1 FROM tow_documents WHERE company_id = ? LIMIT 1",
      [parseInt(company_id, 10)]
    );
    if (!existingDoc) throw createError("Document not found.", 400);

    await connection.query("DELETE FROM tow_documents WHERE company_id = ?", 
      [parseInt(company_id, 10)]
    );

    const insertedIds = [];
    if (documents && Array.isArray(documents)) {
        for (const doc of documents) {
            const { doc_type, image_url } = doc;
            const [insertResult] = await connection.query(
                "INSERT INTO tow_documents (company_id, doc_type, image_url) VALUES (?, ?, ?)", 
                [parseInt(company_id, 10), doc_type, image_url]
            );
            insertedIds.push(insertResult.insertId);
        }
    }

    await clearCache(`tow:docs:${company_id}:${userId}`);

    return insertedIds;
  });

  return sendSuccess(res, result);
});

/**
 * Get Available Towing Services List
 */
export const createService = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { category, service_name } = req.body;

    const [[existing]] = await db.query(
        "SELECT id FROM service_list WHERE service_name = ? AND category = ? LIMIT 1",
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

    let query = "SELECT * FROM service_list WHERE category = 'TOWING'";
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


/**
 * STEP 4: Configuration & Service Management (CRUD)
 */
export const createConfig = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;

  const result = await withTransaction(db, async (connection) => {
    const { company_id, locations, service_radius_km, availability_hours, service_ids } = req.body;

    const [[company]] = await connection.query(
      `SELECT 1 FROM tow_companies tc WHERE tc.id = ? limit 1`,
      [parseInt(company_id, 10)]
    );
    if (!company) throw createError("Company not found or access denied.", 404);

    const [[existingDoc]] = await connection.query(
      "SELECT 1 FROM tow_config WHERE company_id = ? LIMIT 1",
      [parseInt(company_id, 10)]
    );
    if (existingDoc) throw createError("Added.", 400);

    const [insertResult] = await connection.query(
      `INSERT INTO tow_config (company_id, locations, service_radius_km, availability_hours) 
       VALUES (?, ?, ?, ?)`,
      [
        parseInt(company_id, 10), 
        JSON.stringify(locations),
        service_radius_km || 10, 
        availability_hours || 24
      ]
    );

    if (service_ids && Array.isArray(service_ids) && service_ids.length > 0) {
      const values = service_ids.map(sid => [parseInt(company_id, 10), parseInt(sid, 10)]);
      await connection.query("INSERT INTO tow_services (tow_company_id, service_id) VALUES ?", [values]);
    }

    await clearCache(`tow:config:${company_id}:${userId}`);

    return insertResult.insertId;
  });

  return sendSuccess(res, result);
});

export const getConfig = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params; // Company ID

  const cacheKey = `tow:config:${id}:${userId}`;

  const config = await getOrSetCache(cacheKey, async () => {
    const [[data]] = await db.query(
      `SELECT tcfg.*
       FROM tow_config tcfg
       JOIN tow_companies tc ON tcfg.company_id = tc.id
       JOIN tow_providers tp ON tc.provider_id = tp.id
       WHERE tcfg.company_id = ? AND tp.user_id = ?`,
      [parseInt(id, 10), parseInt(userId, 10)]
    );

    if (!data) return null;

    const [services] = await db.query(
      "SELECT service_id AS id FROM tow_services WHERE tow_company_id = ?",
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
  const { id } = req.params; // ID

  await withTransaction(db, async (connection) => {
    const { company_id, locations, service_radius_km, availability_hours, service_ids } = req.body;

    const [[company]] = await db.query(
        `SELECT 1 FROM tow_companies tc WHERE tc.id = ? limit 1`,
        [parseInt(company_id, 10)]
      );
      if (!company) throw createError("Company not found or access denied.", 404);

    const [[existingDoc]] = await connection.query(
      "SELECT 1 FROM tow_config WHERE company_id = ? LIMIT 1",
      [parseInt(company_id, 10)]
    );

    if (!existingDoc) throw createError("Company not found or access denied.", 404);

    await connection.query(
      `UPDATE tow_config SET
       locations=?, service_radius_km=?, availability_hours=?
       WHERE company_id = ?`,
      [JSON.stringify(locations), service_radius_km, availability_hours, parseInt(company_id, 10)]
    );

    if (service_ids && Array.isArray(service_ids)) {
      await connection.query("DELETE FROM tow_services WHERE tow_company_id = ?", [parseInt(company_id, 10)]);
      if (service_ids.length > 0) {
        const values = service_ids.map(sid => [parseInt(company_id, 10), parseInt(sid, 10)]);
        await connection.query("INSERT INTO tow_services (tow_company_id, service_id) VALUES ?", [values]);
      }
    }

    await clearCache(`tow:config:${company_id}:${userId}`);
  });

  return sendSuccess(res, null);
});

/**
 * STEP 5: Truck Fleet Management (CRUD)
 */
export const getTruckTypes = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const { limit, cursor } = getCursorPaginationParams(req.query);

  let query = "SELECT * FROM truck_types WHERE 1=1";
  const params = [];

  if (cursor) {
    query += " AND id > ?";
    params.push(parseInt(cursor, 10));
  }

  query += " ORDER BY id ASC LIMIT ?";
  params.push(limit + 1);

  const [types] = await db.query(query, params);

  const hasMore = types.length > limit;
  const results = hasMore ? types.slice(0, limit) : types;
  const nextCursor = hasMore ? results[results.length - 1].id : null;

  return sendCursorPaginatedResponse(res, results, { nextCursor, hasMore });
});

export const addTruck = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { tow_company_id, unit_id, truck_type_id, capacity_tons, status } = req.body;

  const [[company]] = await db.query(
    "SELECT tc.id FROM tow_companies tc JOIN tow_providers tp ON tc.provider_id = tp.id WHERE tc.id = ? AND tp.user_id = ?",
    [parseInt(tow_company_id, 10), parseInt(userId, 10)]
  );
  if (!company) throw createError("Tow company profile not found or access denied.", 404);

  await validateIdExists(db, "truck_types", parseInt(truck_type_id, 10), "Invalid truck type selected.");
  
  const [[alreadyExist]] = await db.query(
    "SELECT 1 from trucks WHERE unit_id = ? AND truck_type_id = ?",
    [unit_id, parseInt(truck_type_id, 10)]
  );

  if (alreadyExist) {
    throw createError("Truck with this Unit ID and Type already exists.", 400);
  }

  const [result] = await db.query(
    "INSERT INTO trucks (tow_company_id, unit_id, truck_type_id, capacity_tons, status) VALUES (?, ?, ?, ?, ?)",
    [parseInt(tow_company_id, 10), unit_id, parseInt(truck_type_id, 10), capacity_tons, status || 'Active']
  );

  return sendSuccess(res, result.insertId);
});

export const getAllTrucks = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params;
  const { limit, cursor } = getCursorPaginationParams(req.query);

  let query = `
    SELECT t.id, t.status, tt.name as type_name 
    FROM trucks t 
    JOIN truck_types tt ON t.truck_type_id = tt.id 
    JOIN tow_companies tc ON t.tow_company_id = tc.id 
    JOIN tow_providers tp ON tc.provider_id = tp.id 
    WHERE t.tow_company_id = ? AND tp.user_id = ?
  `;
  const params = [parseInt(id, 10), parseInt(userId, 10)];

  if (cursor) {
    query += " AND t.id > ?";
    params.push(parseInt(cursor, 10));
  }

  query += " ORDER BY t.id ASC LIMIT ?";
  params.push(limit + 1);

  const [trucks] = await db.query(query, params);

  const hasMore = trucks.length > limit;
  const results = hasMore ? trucks.slice(0, limit) : trucks;
  const nextCursor = hasMore ? results[results.length - 1].id : null;

  return sendCursorPaginatedResponse(res, results, { nextCursor, hasMore });
});

export const getAllActiveTrucks = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const { limit, cursor } = getCursorPaginationParams(req.query);

  let query = "SELECT id, tow_company_id, unit_id FROM trucks WHERE status = 'active'";
  const params = [];

  if (cursor) {
    query += " AND id < ?";
    params.push(parseInt(cursor, 10));
  }

  query += " ORDER BY id DESC LIMIT ?";
  params.push(limit + 1);

  const [trucks] = await db.query(query, params);

  const hasMore = trucks.length > limit;
  const results = hasMore ? trucks.slice(0, limit) : trucks;
  const nextCursor = hasMore ? results[results.length - 1].id : null;

  return sendCursorPaginatedResponse(res, results, { nextCursor, hasMore });
});

export const getTruck = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params;

  const [[truck]] = await db.query(
    `SELECT t.*
     FROM trucks t 
     JOIN tow_companies tc ON t.tow_company_id = tc.id 
     JOIN tow_providers tp ON tc.provider_id = tp.id 
     WHERE t.id = ? AND tp.user_id = ?`,
    [parseInt(id, 10), parseInt(userId, 10)]
  );

  if (!truck) throw createError("Truck not found or access denied.", 404);

  return sendSuccess(res, truck);
});

export const updateTruck = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params;
  const { unit_id, truck_type_id, capacity_tons, status } = req.body;

  await validateIdExists(db, "truck_types", parseInt(truck_type_id, 10), "Invalid truck type selected.");

  const [result] = await db.query(
    `UPDATE trucks t
     JOIN tow_companies tc ON t.tow_company_id = tc.id
     JOIN tow_providers tp ON tc.provider_id = tp.id
     SET t.unit_id=?, t.truck_type_id=?, t.capacity_tons=?, t.status=? 
     WHERE t.id = ? AND tp.user_id = ?`,
    [unit_id, parseInt(truck_type_id, 10), capacity_tons, status, parseInt(id, 10), parseInt(userId, 10)]
  );

  if (result.affectedRows === 0) throw createError("Truck not found or access denied.", 404);
  return sendSuccess(res, null);
});

export const deleteTruck = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { id } = req.params;

  const [result] = await db.query(
    `DELETE t FROM trucks t
     JOIN tow_companies tc ON t.tow_company_id = tc.id
     JOIN tow_providers tp ON tc.provider_id = tp.id
     WHERE t.id = ? AND tp.user_id = ?`,
    [parseInt(id, 10), parseInt(userId, 10)]
  );

  if (result.affectedRows === 0) throw createError("Truck not found or access denied.", 404);
  return sendSuccess(res, null);
});

/**
 * STEP 6: Driver Management (CRUD)
 */
export const addDriver = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  const userId = req.user.id;
  const { full_name, phone, license_number, license_expiry, assigned_truck_id, status } = req.body;

  const [[alreadyExist]] = await db.query(
    "SELECT 1 from drivers WHERE phone = ? limit 1",
    [phone]
  );

  if (alreadyExist) {
    throw createError("This phone number already exist.", 400);
  }

  await validateIdExists(db, "trucks", parseInt(assigned_truck_id, 10), "Invalid truck value.");

  const [result] = await db.query(
    `INSERT INTO drivers (full_name, phone, license_number, license_expiry, assigned_truck_id, status) 
     VALUES (?, ?, ?, ?, ?, ?)`,
    [full_name, phone, license_number, license_expiry, parseInt(assigned_truck_id, 10), status || 'Active']
  );

  return sendSuccess(res, result.insertId);
});

export const getAllDrivers = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  // const userId = req.user.id;
  const { id } = req.params; // truck id
  const { limit, cursor } = getCursorPaginationParams(req.query);

  let query = `
    SELECT d.id, d.full_name, d.status 
    FROM drivers d 
    WHERE d.assigned_truck_id = ?
  `;
  const params = [parseInt(id, 10)];

  if (cursor) {
    query += " AND d.id > ?";
    params.push(parseInt(cursor, 10));
  }

  query += " ORDER BY d.id ASC LIMIT ?";
  params.push(limit + 1);

  const [drivers] = await db.query(query, params);

  const hasMore = drivers.length > limit;
  const results = hasMore ? drivers.slice(0, limit) : drivers;
  const nextCursor = hasMore ? results[results.length - 1].id : null;

  return sendCursorPaginatedResponse(res, results, { nextCursor, hasMore });
});

export const getDriver = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  // const userId = req.user.id;
  const { id } = req.params;

  const [[driver]] = await db.query(
    `SELECT d.* FROM drivers d WHERE d.id = ?`,
    [parseInt(id, 10)]
  );

  if (!driver) throw createError("Driver not found or access denied.", 404);

  return sendSuccess(res, driver);
});

export const updateDriver = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  // const userId = req.user.id;
  const { id } = req.params;
  const { full_name, phone, license_number, license_expiry, assigned_truck_id, status } = req.body;

  await validateIdExists(db, "trucks", parseInt(assigned_truck_id, 10), "Invalid truck value.");

  const [result] = await db.query(
    `UPDATE drivers d
     SET d.full_name=?, d.phone=?, d.license_number=?, d.license_expiry=?, d.assigned_truck_id=?, d.status=? 
     WHERE d.id = ?`,
    [full_name, phone, license_number, license_expiry, parseInt(assigned_truck_id, 10), status, parseInt(id, 10)]
  );

  if (result.affectedRows === 0) throw createError("Driver not found or access denied.", 404);
  return sendSuccess(res, null);
});

export const deleteDriver = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;
  // const userId = req.user.id;
  const { id } = req.params;

  const [result] = await db.query(
      `DELETE d FROM drivers d
       WHERE d.id = ?`,
      [parseInt(id, 10)]
  );

  if (result.affectedRows === 0) throw createError("Driver not found or access denied.", 404);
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

  let query = "SELECT * FROM bids WHERE provider_id = ? AND service_type = 'TOW'";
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
    `SELECT * FROM bids WHERE id = ? AND provider_id = ? AND service_type = 'TOW'`,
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
