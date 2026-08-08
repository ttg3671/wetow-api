import dbConnectionPromise from "../config/db.js";
import { asyncHandler, sendSuccess, withTransaction, getCursorPaginationParams, sendCursorPaginatedResponse } from '../utils/paginationHelper.js';
import { createError, handleValidationErrors, validateIdExists } from "../utils/validationHelper.js";
import { getOrSetCache, clearCache } from "../utils/cache.js";
import { sendNotificationToUsersInternal } from "./notification.controllers.js";
import { sendNotification } from '../utils/notificationHelper.js';
import logger from "../libs/logger.js";

/**
 * Add Customer Details
 * Creates a new record in the customers table for the authenticated user
 */
export const addCustomerDetails = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const userId = req.user.id;
  const {
    full_name,
    phone,
    email,
    vehicle_year,
    vehicle_color,
    license_plate,
    make_id,
    model_id
  } = req.body;

  const db = await dbConnectionPromise;

  // Validate make_id and model_id if provided
  if (make_id) {
    await validateIdExists(db, "vehicle_makes", make_id, "Vehicle not found. Please select a new one.");
  }
  if (model_id) {
    const [[model]] = await db.query(
      "SELECT id FROM vehicle_models WHERE id = ? AND make_id = ? LIMIT 1",
      [model_id, make_id]
    );
    if (!model) {
      throw createError("Vehicle model not found. Please select a new one.", 400);
    }
  }

  // Check if customer details already exist for this user
  const [[existingCustomer]] = await db.query(
    "SELECT id FROM customers WHERE user_id = ? LIMIT 1",
    [userId]
  );

  if (existingCustomer) {
    throw createError("Customer details already exist for this user.", 400);
  }

  // Insert into customers table
  try {
    const [result] = await db.query(
      `INSERT INTO customers (
        user_id, full_name, phone, email, vehicle_year, 
        vehicle_color, license_plate, make_id, model_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId, full_name, phone, email, vehicle_year,
        vehicle_color, license_plate, make_id || null, model_id || null
      ]
    );

    if (!result) {
      throw createError("Failed to add details. Try again...", 404);
    }

    // Invalidate profile cache
    await clearCache(`customer:profile:${userId}`);

    return sendSuccess(res, result.insertId);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY' || err.errno === 1062 || err.message?.includes('Duplicate entry')) {
      if (err.message?.includes('phone')) {
        throw createError("A customer with this phone number already exists.", 400);
      }
      if (err.message?.includes('email')) {
        throw createError("A customer with this email address already exists.", 400);
      }
    }
    throw err;
  }
});

/**
 * Get Customer Details
 * Fetches the details for the authenticated customer
 */
export const getCustomerDetails = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const userId = req.user.id;
  const db = await dbConnectionPromise;

  const cacheKey = `customer:profile:${userId}`;

  const customer = await getOrSetCache(cacheKey, async () => {
    const [[data]] = await db.query(
      `SELECT c.id, c.full_name, c.email, c.phone, c.vehicle_year, 
        c.vehicle_color, c.license_plate, c.make_id, c.model_id
       FROM customers c
       WHERE c.user_id = ? LIMIT 1`,
      [userId]
    );
    return data;
  }, 600); // 10 min cache

  if (!customer) {
    throw createError("Customer details not found.", 404);
  }

  return sendSuccess(res, customer);
});

/**
 * Update Customer Details
 * Updates the existing record in the customers table for the authenticated user
 */
export const updateCustomerDetails = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const userId = req.user.id;
  const updates = req.body;
  
  if (Object.keys(updates).length === 0) {
    throw createError("No update data provided.", 400);
  }

  const db = await dbConnectionPromise;

  try {
    await withTransaction(db, async (connection) => {
      // 1. Check if record exists
      const [[customer]] = await connection.query(
        "SELECT id, make_id FROM customers WHERE user_id = ? LIMIT 1",
        [userId]
      );

      if (!customer) {
        throw createError("Customer details not found.", 404);
      }

      // 2. Validate make_id and model_id if they are being updated
      const finalMakeId = updates.make_id !== undefined ? updates.make_id : customer.make_id;
      const finalModelId = updates.model_id;

      if (updates.make_id) {
        await validateIdExists(connection, "vehicle_makes", updates.make_id, "Vehicle not found. Please select a new one.");
      }

      if (finalModelId) {
        // If updating model, it must belong to the (new or existing) make
        const [[model]] = await connection.query(
          "SELECT id FROM vehicle_models WHERE id = ? AND make_id = ? LIMIT 1",
          [finalModelId, finalMakeId]
        );
        if (!model) {
          throw createError("Vehicle model not found. Please select a new one.", 400);
        }
      }

      // 3. Build dynamic UPDATE query
      const fields = [];
      const values = [];

      const allowedUpdates = [
        'full_name', 'phone', 'vehicle_year', 
        'vehicle_color', 'license_plate', 'make_id', 'model_id'
      ];

      for (const key of allowedUpdates) {
        if (updates[key] !== undefined) {
          fields.push(`${key} = ?`);
          values.push(updates[key]);
        }
      }

      if (fields.length === 0) {
        throw createError("No valid update fields provided.", 400);
      }

      values.push(userId);
      const query = `UPDATE customers SET ${fields.join(', ')} WHERE user_id = ?`;

      const [updateResult] = await connection.query(query, values);
      
      if (updateResult.affectedRows === 0) {
        throw createError("Update failed. Customer details not found.", 404);
      }

      // Invalidate profile cache
      await clearCache(`customer:profile:${userId}`);
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY' || err.errno === 1062 || err.message?.includes('Duplicate entry')) {
      if (err.message?.includes('phone')) {
        throw createError("A customer with this phone number already exists.", 400);
      }
    }
    throw err;
  }

  return sendSuccess(res, null);
});

/**
 * Internal Helper to find nearby providers within radius (in miles)
 * Checks both Towing and Mechanic services based on service_type.
 * Uses ST_Distance_Sphere converted to miles (for USA Florida).
 * Includes bid data from the bids table if a requestId is provided.
 */
export const findNearbyProvidersInternal = async (
  db,
  service_type,
  pickup_latitude,
  pickup_longitude,
  maxDistanceMiles = 50,
  requestId = null
) => {
  const isTow = service_type.toUpperCase() === "TOW" || service_type.toUpperCase() === "TOWING";
  const category = isTow ? 'TOWING' : 'MECHANIC';
  const serviceTypeEnum = isTow ? 'TOW' : 'MECHANIC';

  const pickupLat = parseFloat(pickup_latitude);
  const pickupLng = parseFloat(pickup_longitude);

  // 1. Find nearby providers within 50 miles
  const searchMatchesQuery = `
    SELECT 
        provider_id,
        user_id,
        company_id,
        mechanic_shop_id,
        shop_name,
        MIN(distance_miles) AS distance_miles
    FROM (
        SELECT 
            tp.id AS provider_id,
            tp.user_id AS user_id,
            ${isTow ? 'tc.id' : 'NULL'} AS company_id,
            ${isTow ? 'NULL' : 'ms.id'} AS mechanic_shop_id,
            ${isTow ? 'tc.company_name' : 'ms.business_name'} AS shop_name,
            (ST_Distance_Sphere(
                point(
                    CAST(COALESCE(jt.lng, jt.longitude) AS DECIMAL(11,8)), 
                    CAST(COALESCE(jt.lat, jt.latitude) AS DECIMAL(10,8))
                ), 
                point(?, ?)
            ) * 0.000621371) AS distance_miles
        FROM tow_providers tp
        ${isTow 
            ? `JOIN tow_companies tc ON tp.id = tc.provider_id
               JOIN tow_config cfg ON tc.id = cfg.company_id
               LEFT JOIN tow_services ts ON tc.id = ts.tow_company_id
               LEFT JOIN service_list sl ON ts.service_id = sl.id AND sl.category = ?` 
            : `JOIN mechanic_shops ms ON tp.id = ms.provider_id
               JOIN mechanic_config cfg ON ms.id = cfg.mechanic_shop_id
               LEFT JOIN mechanical_services msrv ON ms.id = msrv.mechanic_shop_id
               LEFT JOIN service_list sl ON msrv.service_id = sl.id AND sl.category = ?`
        }
        CROSS JOIN JSON_TABLE(
            cfg.locations,
            '$[*]' COLUMNS (
                lat VARCHAR(100) PATH '$.lat',
                lng VARCHAR(100) PATH '$.lng',
                latitude VARCHAR(100) PATH '$.latitude',
                longitude VARCHAR(100) PATH '$.longitude'
            )
        ) AS jt
        WHERE tp.is_verified = 1
    ) AS raw_matches
    GROUP BY provider_id, user_id, company_id, mechanic_shop_id, shop_name
    HAVING distance_miles <= ?
    ORDER BY distance_miles ASC;
  `;

  const [nearbyProviders] = await db.query(searchMatchesQuery, [pickupLng, pickupLat, category, maxDistanceMiles]);

  // 2. If requestId is provided and nearby drivers/providers are found, insert records into bids table and send Flutter notifications
  if (requestId && nearbyProviders.length > 0) {
    const providerUserIds = [];

    for (const provider of nearbyProviders) {
      if (provider.user_id) {
        providerUserIds.push(provider.user_id);
        await db.query(
          `INSERT IGNORE INTO bids (request_id, provider_id, service_type, amount, status, estimated_arrival_time, provider_notes)
           VALUES (?, ?, ?, 0.00, 'PENDING', 0, NULL)`,
          [requestId, provider.user_id, serviceTypeEnum]
        );
      }
    }

    if (providerUserIds.length > 0) {
      sendNotificationToUsersInternal(
        providerUserIds,
        "New Service Request Nearby",
        `A new ${service_type} request is available within 50 miles.`,
        { type: serviceTypeEnum, requestId }
      ).catch(err => {
        logger.error(`FCM notification dispatch failed for request ${requestId}:`, err.message);
      });
    }
  }

  return nearbyProviders.map(({ distance_miles, ...rest }) => rest);
};

/**
 * Create Service Request
 * Allows a customer to create a new TOW or MECHANIC service request
 */
export const createServiceRequest = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const userId = req.user.id;
  const {
    service_type,
    pickup_latitude,
    pickup_longitude,
    zip_code,
    state,
    note
  } = req.body;

  const db = await dbConnectionPromise;

  // Verify that the customer has already filled in their details
  const [[customer]] = await db.query(
    "SELECT id FROM customers WHERE user_id = ? LIMIT 1",
    [userId]
  );

  if (!customer) {
    throw createError("Please complete your customer profile before creating a service request.", 400);
  }

  const [[alreadyExist]] = await db.query(
    "SELECT 1 FROM service_requests WHERE pickup_latitude = ? AND pickup_longitude = ? LIMIT 1",
    [pickup_latitude, pickup_longitude]
  );

  if (alreadyExist) {
    throw createError("Added.", 200);
  }

  const [result] = await db.query(
    `INSERT INTO service_requests (
      customer_id, service_type, pickup_latitude, pickup_longitude, zip_code, state, note
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [customer.id, service_type, pickup_latitude, pickup_longitude, zip_code, state, note || null]
  );

  if (!result) {
    throw createError("Failed to add request. Try again...", 404);
  }

  return sendSuccess(res, result.insertId);
});

/**
 * Get Specific Service Request
 */
export const getServiceRequest = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const { id } = req.params;
  const userId = req.user.id;
  const db = await dbConnectionPromise;

  const cacheKey = `service_request:${id}`;

  const request = await getOrSetCache(cacheKey, async () => {
    const [[data]] = await db.query(
      "SELECT id, service_type, status, pickup_latitude, pickup_longitude, zip_code, state, note FROM service_requests WHERE id = ? LIMIT 1",
      [id]
    );
    return data;
  }, 300); // 5 min cache

  if (!request) {
    throw createError("Service request not found.", 404);
  }

  return sendSuccess(res, request);
});

/**
 * Update Service Request
 * Allows updating details of a service request (excluding status)
 */
export const updateServiceRequest = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const { id } = req.params;
  const userId = req.user.id;
  const updates = req.body;

  if (Object.keys(updates).length === 0) {
    throw createError("No update data provided.", 400);
  }

  const db = await dbConnectionPromise;

  await withTransaction(db, async (connection) => {
    // 1. Verify existence and ownership
    const [[request]] = await connection.query(
      `SELECT sr.id, sr.status
       FROM service_requests sr
       JOIN customers c ON sr.customer_id = c.id
       WHERE sr.id = ? LIMIT 1`,
      [id]
    );

    if (!request) {
      throw createError("Service request not found.", 404);
    }

    if(request.status !== 'PENDING') {
      throw createError("Only pending request can be updated.", 404);
    }

    // 2. Filter allowed fields (strictly excluding status)
    const fields = [];
    const values = [];
    const allowedUpdates = ['service_type', 'pickup_latitude', 'pickup_longitude', 'zip_code', 'state', 'note'];

    for (const key of allowedUpdates) {
      if (updates[key] !== undefined) {
        fields.push(`${key} = ?`);
        values.push(updates[key]);
      }
    }

    if (fields.length === 0) {
      throw createError("No valid update fields provided. Status cannot be updated here.", 400);
    }

    values.push(id);
    const query = `UPDATE service_requests SET ${fields.join(', ')} WHERE id = ?`;

    const [updateResult] = await connection.query(query, values);
    
    if (updateResult.affectedRows === 0) {
      throw createError("Update failed.", 404);
    }

    // Invalidate request caches
    await clearCache(`service_request:${id}`);
    await clearCache(`nearby_providers:${id}:*`);
  });

  return sendSuccess(res, null);
});

/**
 * Delete Service Request
 * Allows a customer to delete their own pending service request
 */
export const deleteServiceRequest = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const { id } = req.params;
  const userId = req.user.id;
  const db = await dbConnectionPromise;

  await withTransaction(db, async (connection) => {
    // 1. Verify existence, ownership and status
    const [[request]] = await connection.query(
      `SELECT sr.id, sr.status 
       FROM service_requests sr
       JOIN customers c ON sr.customer_id = c.id
       WHERE sr.id = ? LIMIT 1`,
      [id]
    );

    if (!request) {
      throw createError("Service request not found.", 404);
    }

    if (request.status !== 'PENDING') {
      throw createError("Only pending requests can be deleted.", 400);
    }

    // 2. Delete bids first (due to FK constraints if not cascade)
    await connection.query("DELETE FROM bids WHERE request_id = ?", [id]);

    // 3. Delete request
    const [result] = await connection.query("DELETE FROM service_requests WHERE id = ?", [id]);
    
    if (result.affectedRows === 0) {
      throw createError("Delete failed.", 404);
    }

    // Invalidate request caches
    await clearCache(`service_request:${id}`);
    await clearCache(`nearby_providers:${id}:*`);
    await clearCache(`bids:${id}:*`);
  });

  return sendSuccess(res, null);
});


/**
 * Find Nearby Providers
 * Finds the IDs and names of all shops within 50 miles of a service request's location.
 * Strictly filters by the service_type stored in the request (TOW or MECHANIC) and includes bid data.
 */
export const findNearbyProviders = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  
  const { id } = req.params; 
  const { limit, cursor } = getCursorPaginationParams(req.query);
  const offset = cursor || 0;
  const db = await dbConnectionPromise;

  const cacheKey = `nearby_providers:${id}:${offset}:${limit}`;

  const results = await getOrSetCache(cacheKey, async () => {
    // 1. Get request details
    const [[request]] = await db.query(
      "SELECT service_type, pickup_latitude, pickup_longitude FROM service_requests WHERE id = ? LIMIT 1",
      [id]
    );

    if (!request) return null;

    const { service_type, pickup_latitude, pickup_longitude } = request;
    const providers = await findNearbyProvidersInternal(db, service_type, pickup_latitude, pickup_longitude, 50, id);

    const hasMore = providers.length > (offset + limit);
    const items = providers.slice(offset, offset + limit);
    const nextCursor = hasMore ? offset + limit : null;

    return { items, nextCursor, hasMore };
  }, 120);

  if (results === null) {
    throw createError("Service request not found.", 404);
  }

  return sendCursorPaginatedResponse(res, results.items, { nextCursor: results.nextCursor, hasMore: results.hasMore });
});

/**
 * Get Bids for a Service Request
 * Fetches all pending bids for a specific request with optional sorting filters:
 * - best_value: lowest amount, then fastest ETA
 * - fastest_eta: fastest arrival, then lowest amount
 * - budget: lowest amount only
 * - recommended: weighted balance of amount (60%) and ETA (40%)
 */
export const getRequestBids = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const { id } = req.params; // Request ID
  const { filter } = req.query; // Sort strategy
  const { limit, cursor } = getCursorPaginationParams(req.query);
  const userId = req.user.id;
  const db = await dbConnectionPromise;

  const cacheKey = `bids:${id}:${filter || 'default'}:${cursor || 'start'}:${limit}`;

  const results = await getOrSetCache(cacheKey, async () => {
    // 1. Verify Request ownership/existence
    const [[request]] = await db.query(
      "SELECT id, customer_id, service_type FROM service_requests WHERE id = ? LIMIT 1",
      [id]
    );

    if (!request) return null;

    // 2. Determine Order By Clause
    let orderBy = "b.amount ASC, b.estimated_arrival_time ASC"; // Default: best_value
    
    if (filter === 'fastest_eta') {
      orderBy = "b.estimated_arrival_time ASC, b.amount ASC";
    } else if (filter === 'budget') {
      orderBy = "b.amount ASC";
    } else if (filter === 'recommended') {
      orderBy = "(b.amount * 0.6 + b.estimated_arrival_time * 0.4) ASC";
    }

    // 3. Fetch Bids
    const isTow = request.service_type.toUpperCase() === 'TOW' || request.service_type.toUpperCase() === 'TOWING';
    let query = `
      SELECT 
          b.id AS bid_id,
          b.amount,
          b.estimated_arrival_time,
          b.provider_notes,
          b.status,
          b.created_at,
          u.email AS provider_email,
          ${isTow ? 'tc.company_name' : 'ms.business_name'} AS shop_name
      FROM bids b
      JOIN users u ON b.provider_id = u.id
      JOIN tow_providers tp ON u.id = tp.user_id
      ${isTow 
          ? 'LEFT JOIN tow_companies tc ON tp.id = tc.provider_id' 
          : 'LEFT JOIN mechanic_shops ms ON tp.id = ms.provider_id'}
      WHERE b.request_id = ? AND tp.is_verified = 1
    `;
    const params = [id];

    if (cursor) {
      query += " AND b.id < ?";
      params.push(parseInt(cursor, 10));
    }

    query += ` ORDER BY ${orderBy}, b.id DESC LIMIT ?`;
    params.push(limit + 1);

    const [bids] = await db.query(query, params);

    const hasMore = bids.length > limit;
    const items = hasMore ? bids.slice(0, limit) : bids;
    const nextCursor = hasMore ? items[items.length - 1].bid_id : null;

    return { items, nextCursor, hasMore };
  }, 60); // 1 min cache (bids come in frequently)

  if (results === null) {
    throw createError("Service request not found.", 404);
  }

  return sendCursorPaginatedResponse(res, results.items, { nextCursor: results.nextCursor, hasMore: results.hasMore });
});

/**
 * Accept a Bid
 * Allows a customer to accept a specific bid for their service request.
 * Sets the accepted bid's status to ACCEPTED, updates service request status to ACCEPTED,
 * and deletes all other bids for that request_id from the bids table.
 */
export const acceptBid = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const userId = req.user.id;
  const requestId = req.params.id || req.body.request_id;
  const bidId = req.body.bid_id || req.params.bidId || req.body.bidId;

  if (!requestId || !bidId) {
    throw createError("Request ID and Bid ID are required.", 400);
  }

  const db = await dbConnectionPromise;

  await withTransaction(db, async (connection) => {
    // 1. Verify customer ownership of the service request
    const [[request]] = await connection.query(
      `SELECT sr.id, sr.status, c.user_id 
       FROM service_requests sr
       JOIN customers c ON sr.customer_id = c.id
       WHERE sr.id = ? LIMIT 1 FOR UPDATE`,
      [parseInt(requestId, 10)]
    );

    if (!request) {
      throw createError("Service request not found.", 404);
    }

    if (request.user_id !== userId) {
      throw createError("Access denied. You do not own this service request.", 403);
    }

    if (request.status === 'COMPLETED' || request.status === 'CANCELLED') {
      throw createError("Cannot accept a bid for a completed or cancelled request.", 400);
    }

    // 2. Fetch target bid for validation and notification details
    const [[bid]] = await connection.query(
      `SELECT id, provider_id, amount, estimated_arrival_time FROM bids WHERE id = ? AND request_id = ? LIMIT 1 FOR UPDATE`,
      [parseInt(bidId, 10), parseInt(requestId, 10)]
    );

    if (!bid) {
      throw createError("Bid not found for this service request.", 404);
    }

    // 3. Set accepted bid's status to 'ACCEPTED'
    await connection.query(
      "UPDATE bids SET status = 'ACCEPTED' WHERE id = ?",
      [parseInt(bidId, 10)]
    );

    // 4. Delete all other bids for this request_id except the accepted bid
    await connection.query(
      "DELETE FROM bids WHERE request_id = ? AND id != ?",
      [parseInt(requestId, 10), parseInt(bidId, 10)]
    );

    // 5. Update service request status to 'ACCEPTED'
    await connection.query(
      "UPDATE service_requests SET status = 'ACCEPTED' WHERE id = ?",
      [parseInt(requestId, 10)]
    );

    // 6. Invalidate caches
    await clearCache(`service_request:${requestId}`);
    await clearCache(`nearby_providers:${requestId}:*`);
    await clearCache(`bids:${requestId}:*`);

    // 7. Notify provider about bid acceptance
    if (bid.provider_id) {
      sendNotification(bid.provider_id, {
        title: "Bid Accepted!",
        body: `Your bid of $${parseFloat(bid.amount || 0).toFixed(2)} for request #${requestId} was accepted by the customer!`,
        eventType: "bid_accepted",
        status: 'ACCEPTED',
        bidId: String(bidId)
      }).catch(err => {
        logger.error(`Notification failed for bid acceptance #${bidId}:`, err.message);
      });
    }
  });

  return sendSuccess(res, { requestId, bidId }, "Bid accepted successfully.");
});


/**
 * Get All Vehicle Makes (Brands)
 * Fetches list of all vehicle makes, ordered alphabetically. Caches for 1 hour.
 */
export const getVehicleMakes = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const { limit, cursor } = getCursorPaginationParams(req.query);
  const db = await dbConnectionPromise;
  const cacheKey = `vehicle_makes:${cursor || "start"}:${limit}`;

  const results = await getOrSetCache(cacheKey, async () => {
    let query = "SELECT id, name FROM vehicle_makes";
    const params = [];

    if (cursor) {
      query += " WHERE id > ?";
      params.push(parseInt(cursor, 10));
    }

    query += " ORDER BY id ASC LIMIT ?";
    params.push(limit + 1);

    const [makes] = await db.query(query, params);

    const hasMore = makes.length > limit;
    const items = hasMore ? makes.slice(0, limit) : makes;
    const nextCursor = hasMore ? items[items.length - 1].id : null;

    return { items, nextCursor, hasMore };
  }, 3600); // 1 hour cache

  return sendCursorPaginatedResponse(res, results.items, { nextCursor: results.nextCursor, hasMore: results.hasMore });
});

/**
 * Get Vehicle Models
 * Fetches list of vehicle models, optionally filtered by make_id, ordered alphabetically. Caches for 1 hour.
 */
export const getVehicleModels = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const { make_id } = req.params;
  const db = await dbConnectionPromise;
  const cacheKey = `vehicle_models:${make_id || "all"}`;

  const models = await getOrSetCache(cacheKey, async () => {
    let query = "SELECT id, make_id, name FROM vehicle_models";
    const params = [];

    if (make_id) {
      query += " WHERE make_id = ?";
      params.push(parseInt(make_id, 10));
    }
    query += " ORDER BY name ASC";

    const [data] = await db.query(query, params);
    return data;
  }, 3600); // 1 hour cache

  return sendSuccess(res, models);
});


