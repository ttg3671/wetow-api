import dbConnectionPromise from "../config/db.js";
import { asyncHandler, getCursorPaginationParams, sendCursorPaginatedResponse, sendSuccess, withTransaction } from '../utils/paginationHelper.js';
import { createError, handleValidationErrors } from "../utils/validationHelper.js";
import { UserType } from "../utils/enums.js";
import { clearCache } from "../utils/cache.js";

/**
 * Helper to clear all cache keys associated with a user ID
 */
const clearUserCache = async (userId) => {
    await clearCache(`auth:${userId}`);
    await clearCache(`customer:profile:${userId}`);
    await clearCache(`mechanic:list:${userId}:*`);
    await clearCache(`mechanic:profile:*:${userId}`);
    await clearCache(`mechanic:verification:${userId}`);
    await clearCache(`mechanic:compliance:*:${userId}`);
    await clearCache(`mechanic:config:*:${userId}`);
    await clearCache(`mechanic:services:*:${userId}`);
    await clearCache(`payments:history:${userId}`);
    await clearCache(`payouts:history:${userId}`);
    await clearCache(`tow:list:${userId}:*`);
    await clearCache(`tow:profile:*:${userId}`);
    await clearCache(`tow:verification:${userId}`);
    await clearCache(`tow:compliance:*:${userId}`);
    await clearCache(`tow:docs:*:${userId}`);
    await clearCache(`tow:config:*:${userId}`);
};


/**
 * Get Users with Cursor-based Pagination
 * user_type is optional.
 */
export const getUsers = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { user_type } = req.query;
    
    const { limit, cursor } = getCursorPaginationParams(req.query);
    
    let query = `
        SELECT u.id, u.email, u.is_active, 
        tp.is_verified, tp.stripe_onboarding_complete
        FROM users u
        LEFT JOIN tow_providers tp ON u.id = tp.user_id
        WHERE 1=1
    `;
    const params = [];

    if (user_type) {
        query += " AND u.user_type = ?";
        params.push(user_type);
    }

    if (cursor) {
        query += " AND u.id < ?";
        params.push(cursor);
    }

    query += " ORDER BY u.id DESC LIMIT ?";
    params.push(limit + 1);

    const [users] = await db.query(query, params);

    const hasMore = users.length > limit;
    const results = hasMore ? users.slice(0, limit) : users;

    // Convert is_verified to boolean for all
    results.forEach(user => {
        user.is_verified = !!user.is_verified;
    });

    const nextCursor = hasMore ? results[results.length - 1].id : null;

    return sendCursorPaginatedResponse(res, results, { nextCursor, hasMore });
});

/**
 * Toggle User Active Status (Ban/Uplift Ban)
 * ID is passed in params
 */
export const toggleUserStatus = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;
    const { is_active } = req.body;

    const [result] = await db.query("UPDATE users SET is_active = ? WHERE id = ?", [is_active, id]);
    if (result.affectedRows === 0) throw createError("User not found.", 404);

    // Clear cache for this user
    await clearUserCache(id);

    return sendSuccess(res, null, `User ${is_active ? 'activated' : 'deactivated'} successfully.`);
});

/**
 * Toggle Provider Verification Status
 * ID is passed in params
 */
export const toggleVerificationStatus = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params; // User ID
    const { is_verified } = req.body;

    const [result] = await db.query(
        "UPDATE tow_providers SET is_verified = ? WHERE user_id = ?",
        [is_verified, id]
    );

    if (result.affectedRows === 0) throw createError("Provider profile not found for this user.", 404);

    // Clear cache for this user
    await clearUserCache(id);

    return sendSuccess(res, null, `Provider ${is_verified ? 'verified' : 'unverified'} successfully.`);
});

/**
 * Get Basic User Info & Profile Summary
 */
export const getUserDetails = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params; // User ID

    // 1. Get base user info
    const [[user]] = await db.query(
        "SELECT id, email, user_type, is_active, created_at FROM users WHERE id = ?",
        [id]
    );

    if (!user) throw createError("User not found.", 404);

    let details = { ...user, is_verified: false, provider_id: null, accountAdded: null, companies_count: null };

    // 2. Fetch basic profile summaries based on user_type
    if (user.user_type.toUpperCase() === UserType.TOW_COMPANY || user.user_type.toUpperCase() === UserType.MECHANIC_SHOP) {
        const [[provider]] = await db.query("SELECT id, is_verified, stripe_onboarding_complete FROM tow_providers WHERE user_id = ?", [id]);
        if (provider) {
            details.is_verified = !!provider.is_verified;
            details.provider_id = provider.id;
            details.accountAdded = provider.stripe_onboarding_complete;

            if (user.user_type.toUpperCase() === UserType.TOW_COMPANY) {
                const [[companyCount]] = await db.query("SELECT COUNT(*) as count FROM tow_companies WHERE provider_id = ?", [provider.id]);
                details.companies_count = companyCount.count;
            } else {
                const [[shopCount]] = await db.query("SELECT COUNT(*) as count FROM mechanic_shops WHERE provider_id = ?", [provider.id]);
                details.companies_count = shopCount.count;
            }
        }
    }

    return sendSuccess(res, details);
});


/**
 * Get Tow Companies for User (Basic Info Only) with Cursor-based Pagination
 */
export const getUserCompanies = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;
    const { limit, cursor } = getCursorPaginationParams(req.query);

    const [[provider]] = await db.query("SELECT id FROM tow_providers WHERE user_id = ?", [id]);
    if (!provider) return sendCursorPaginatedResponse(res, [], { nextCursor: null, hasMore: false });

    let query = "SELECT * FROM tow_companies WHERE provider_id = ?";
    const params = [provider.id];

    if (cursor) {
        query += " AND id < ?";
        params.push(cursor);
    }

    query += " ORDER BY id DESC LIMIT ?";
    params.push(limit + 1);

    const [companies] = await db.query(query, params);

    const hasMore = companies.length > limit;
    const results = hasMore ? companies.slice(0, limit) : companies;
    const nextCursor = hasMore && results.length > 0 ? results[results.length - 1].id : null;

    return sendCursorPaginatedResponse(res, results, { nextCursor, hasMore });
});

/**
 * Get Mechanic Shops for User (Basic Info Only) with Cursor-based Pagination
 */
export const getUserShops = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;
    const { limit, cursor } = getCursorPaginationParams(req.query);

    const [[provider]] = await db.query("SELECT id FROM tow_providers WHERE user_id = ?", [id]);
    if (!provider) return sendCursorPaginatedResponse(res, [], { nextCursor: null, hasMore: false });

    let query = "SELECT * FROM mechanic_shops WHERE provider_id = ?";
    const params = [provider.id];

    if (cursor) {
        query += " AND id < ?";
        params.push(cursor);
    }

    query += " ORDER BY id DESC LIMIT ?";
    params.push(limit + 1);

    const [shops] = await db.query(query, params);

    const hasMore = shops.length > limit;
    const results = hasMore ? shops.slice(0, limit) : shops;
    const nextCursor = hasMore && results.length > 0 ? results[results.length - 1].id : null;

    return sendCursorPaginatedResponse(res, results, { nextCursor, hasMore });
});

/**
 * Get Full Tow Companies Details for User
 */
export const getCompaniesDeatils = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;

    // Extract cursor pagination parameters for trucks, drivers, and services
    const truckLimit = parseInt(req.query.truck_limit || req.query.trucks_limit) || 10;
    const truckCursor = (req.query.truck_cursor || req.query.trucks_cursor)
        ? parseInt(req.query.truck_cursor || req.query.trucks_cursor)
        : null;

    const driverLimit = parseInt(req.query.driver_limit || req.query.drivers_limit) || 10;
    const driverCursor = (req.query.driver_cursor || req.query.drivers_cursor)
        ? parseInt(req.query.driver_cursor || req.query.drivers_cursor)
        : null;

    const serviceLimit = parseInt(req.query.service_limit || req.query.services_limit) || 10;
    const serviceCursor = (req.query.service_cursor || req.query.services_cursor)
        ? parseInt(req.query.service_cursor || req.query.services_cursor)
        : null;

    const [[company]] = await db.query("SELECT 1 FROM tow_companies WHERE id = ?", [id]);

    if(!company) return sendSuccess(res, []);

        // 1. Tow Compliance data
        const [[compliance]] = await db.query("SELECT id, usdot_number, mc_number FROM tow_compliance WHERE company_id = ?", [id]);
        company.tow_compliance = compliance || null;

        // 2. Tow Documents data
        const [documents] = await db.query("SELECT id, doc_type, image_url FROM tow_documents WHERE company_id = ?", [id]);
        company.tow_documents = documents || [];

        // 3. Tow Config data
        const [[config]] = await db.query("SELECT id, service_radius_km, availability_hours, locations FROM tow_config WHERE company_id = ?", [id]);
        company.tow_config = config || null;

        // 4. Tow Services data (with cursor-based pagination)
        let serviceQuery = `SELECT sl.id, sl.service_name 
                            FROM tow_services ts 
                            JOIN service_list sl ON ts.service_id = sl.id 
                            WHERE ts.tow_company_id = ?`;
        const serviceParams = [id];

        if (serviceCursor) {
            serviceQuery += " AND sl.id < ?";
            serviceParams.push(serviceCursor);
        }

        serviceQuery += " ORDER BY sl.id DESC LIMIT ?";
        serviceParams.push(serviceLimit + 1);

        const [services] = await db.query(serviceQuery, serviceParams);
        const hasMoreServices = services.length > serviceLimit;
        const serviceResults = hasMoreServices ? services.slice(0, serviceLimit) : services;
        const nextServiceCursor = hasMoreServices && serviceResults.length > 0 ? serviceResults[serviceResults.length - 1].id : null;

        company.tow_services = serviceResults;
        company.services_next_cursor = nextServiceCursor;
        company.services_has_more = hasMoreServices;

        // 5. Trucks data (with cursor-based pagination and drivers per truck)
        let truckQuery = `SELECT t.id, t.unit_id, t.capacity_tons, t.status, tt.name as type_name 
                          FROM trucks t 
                          LEFT JOIN truck_types tt ON t.truck_type_id = tt.id 
                          WHERE t.tow_company_id = ?`;
        const truckParams = [id];

        if (truckCursor) {
            truckQuery += " AND t.id < ?";
            truckParams.push(truckCursor);
        }

        truckQuery += " ORDER BY t.id DESC LIMIT ?";
        truckParams.push(truckLimit + 1);

        const [trucks] = await db.query(truckQuery, truckParams);
        const hasMoreTrucks = trucks.length > truckLimit;
        const truckResults = hasMoreTrucks ? trucks.slice(0, truckLimit) : trucks;
        const nextTruckCursor = hasMoreTrucks && truckResults.length > 0 ? truckResults[truckResults.length - 1].id : null;

        const trucksWithDrivers = [];
        for (const truck of truckResults) {
            let truckDriverQuery = "SELECT id, full_name, status FROM drivers WHERE assigned_truck_id = ?";
            const truckDriverParams = [truck.id];

            if (driverCursor) {
                truckDriverQuery += " AND id < ?";
                truckDriverParams.push(driverCursor);
            }

            truckDriverQuery += " ORDER BY id DESC LIMIT ?";
            truckDriverParams.push(driverLimit + 1);

            const [truckDrivers] = await db.query(truckDriverQuery, truckDriverParams);
            const hasMoreTruckDrivers = truckDrivers.length > driverLimit;
            const truckDriverResults = hasMoreTruckDrivers ? truckDrivers.slice(0, driverLimit) : truckDrivers;
            const nextTruckDriverCursor = hasMoreTruckDrivers && truckDriverResults.length > 0 ? truckDriverResults[truckDriverResults.length - 1].id : null;

            trucksWithDrivers.push({
                ...truck,
                drivers: truckDriverResults,
                drivers_next_cursor: nextTruckDriverCursor,
                drivers_has_more: hasMoreTruckDrivers
            });
        }

        company.trucks = trucksWithDrivers;
        company.trucks_next_cursor = nextTruckCursor;
        company.trucks_has_more = hasMoreTrucks;

        // 6. Drivers data (all company drivers with cursor-based pagination)
        let driverQuery = `SELECT d.id, d.full_name, d.phone, d.license_number, d.license_expiry, d.status
                           FROM drivers d 
                           JOIN trucks t ON d.assigned_truck_id = t.id 
                           WHERE t.tow_company_id = ?`;
        const driverParams = [id];

        if (driverCursor) {
            driverQuery += " AND d.id < ?";
            driverParams.push(driverCursor);
        }

        driverQuery += " ORDER BY d.id DESC LIMIT ?";
        driverParams.push(driverLimit + 1);

        const [drivers] = await db.query(driverQuery, driverParams);
        const hasMoreDrivers = drivers.length > driverLimit;
        const driverResults = hasMoreDrivers ? drivers.slice(0, driverLimit) : drivers;
        const nextDriverCursor = hasMoreDrivers && driverResults.length > 0 ? driverResults[driverResults.length - 1].id : null;

        company.drivers = driverResults;
        company.drivers_next_cursor = nextDriverCursor;
        company.drivers_has_more = hasMoreDrivers;

    return sendSuccess(res, company);
});

/**
 * Get Full Mechanic Shops Details for User
 */
export const getShopsDetails = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;

    // Extract cursor pagination parameters for services
    const serviceLimit = parseInt(req.query.service_limit || req.query.services_limit) || 10;
    const serviceCursor = (req.query.service_cursor || req.query.services_cursor)
        ? parseInt(req.query.service_cursor || req.query.services_cursor)
        : null;

    const [[shop]] = await db.query("SELECT 1 FROM mechanic_shops WHERE id = ?", [id]);
    if (!shop) return sendSuccess(res, []);

        // 1. Mechanic Compliance
        const [[compliance]] = await db.query(`SELECT 
            id, license_number, license_expiry, license_doc_url, insurance_provider, policy_number, insurance_cert_url
            FROM mechanic_compliance WHERE mechanic_shop_id = ?`, [id]);
        shop.mechanic_compliance = compliance || null;

        // 2. Mechanic Config
        const [[config]] = await db.query("SELECT id, service_radius_km, availability_hours, locations FROM mechanic_config WHERE mechanic_shop_id = ?", [shop.id]);
        shop.mechanic_config = config || null;

        // 3. Mechanical Services (with cursor-based pagination)
        let serviceQuery = `SELECT sl.id, sl.service_name 
                            FROM mechanical_services ms 
                            JOIN service_list sl ON ms.service_id = sl.id 
                            WHERE ms.mechanic_shop_id = ?`;
        const serviceParams = [id];

        if (serviceCursor) {
            serviceQuery += " AND sl.id < ?";
            serviceParams.push(serviceCursor);
        }

        serviceQuery += " ORDER BY sl.id DESC LIMIT ?";
        serviceParams.push(serviceLimit + 1);

        const [services] = await db.query(serviceQuery, serviceParams);
        const hasMoreServices = services.length > serviceLimit;
        const serviceResults = hasMoreServices ? services.slice(0, serviceLimit) : services;
        const nextServiceCursor = hasMoreServices && serviceResults.length > 0 ? serviceResults[serviceResults.length - 1].id : null;

        shop.mechanical_services = serviceResults;
        shop.services_next_cursor = nextServiceCursor;
        shop.services_has_more = hasMoreServices;

    return sendSuccess(res, shop);
});

/**
 * Delete User Account (Admin only)
 */
export const deleteUser = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;

    await withTransaction(db, async (connection) => {
        const [[user]] = await connection.query("SELECT id FROM users WHERE id = ?", [id]);
        if (!user) throw createError("User not found.", 404);

        // Delete user (cascades should handle related tables)
        const [result] = await connection.query("DELETE FROM users WHERE id = ?", [id]);
        if (result.affectedRows === 0) throw createError("Failed to delete user.", 500);
    });

    // Clear cache for this user
    await clearUserCache(id);

    return sendSuccess(res, null, "User deleted successfully.");
});


/**
 * Service List CRUD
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
    return sendSuccess(res, { id: result.insertId }, "Service created.");
});

export const getServices = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { category } = req.query;
    const { limit, cursor } = getCursorPaginationParams(req.query);

    let query = "SELECT id, service_name FROM service_list WHERE 1=1";
    const params = [];

    if (category) {
        query += " AND category = ?";
        params.push(category);
    }

    if (cursor) {
        query += " AND id < ?";
        params.push(cursor);
    }

    query += " ORDER BY id DESC LIMIT ?";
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

    const [[current]] = await db.query("SELECT * FROM service_list WHERE id = ?", [id]);
    if (!current) throw createError("Service not found.", 404);

    const newCategory = category || current.category;
    const newServiceName = service_name || current.service_name;

    const [[existing]] = await db.query(
        "SELECT id FROM service_list WHERE service_name = ? AND category = ? AND id != ? LIMIT 1",
        [newServiceName, newCategory, id]
    );
    if (existing) throw createError("Another service with this name already exists in this category.", 400);

    await db.query(
        "UPDATE service_list SET category = ?, service_name = ? WHERE id = ?",
        [newCategory, newServiceName, id]
    );
    return sendSuccess(res, null, "Service updated.");
});

export const deleteService = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;
    const [result] = await db.query("DELETE FROM service_list WHERE id = ?", [id]);
    if (result.affectedRows === 0) throw createError("Service not found.", 404);
    return sendSuccess(res, null, "Service deleted.");
});

/**
 * Truck Types CRUD
 */
export const createTruckType = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { name } = req.body;

    const [[existing]] = await db.query(
        "SELECT id FROM truck_types WHERE name = ? LIMIT 1",
        [name]
    );
    if (existing) throw createError("This truck type already exists.", 400);

    const [result] = await db.query("INSERT INTO truck_types (name) VALUES (?)", [name]);
    return sendSuccess(res, { id: result.insertId }, "Truck type created.");
});

export const getTruckTypes = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { limit, cursor } = getCursorPaginationParams(req.query);

    let query = "SELECT * FROM truck_types WHERE 1=1";
    const params = [];

    if (cursor) {
        query += " AND id < ?";
        params.push(cursor);
    }

    query += " ORDER BY id DESC LIMIT ?";
    params.push(limit + 1);

    const [types] = await db.query(query, params);

    const hasMore = types.length > limit;
    const results = hasMore ? types.slice(0, limit) : types;
    const nextCursor = hasMore ? results[results.length - 1].id : null;

    return sendCursorPaginatedResponse(res, results, { nextCursor, hasMore });
});

export const updateTruckType = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;
    const { name } = req.body;

    const [[existing]] = await db.query(
        "SELECT id FROM truck_types WHERE name = ? AND id != ? LIMIT 1",
        [name, id]
    );
    if (existing) throw createError("Another truck type with this name already exists.", 400);

    const [result] = await db.query("UPDATE truck_types SET name = ? WHERE id = ?", [name, id]);
    if (result.affectedRows === 0) throw createError("Truck type not found.", 404);
    return sendSuccess(res, null, "Truck type updated.");
});

export const deleteTruckType = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;
    const [result] = await db.query("DELETE FROM truck_types WHERE id = ?", [id]);
    if (result.affectedRows === 0) throw createError("Truck type not found.", 404);
    return sendSuccess(res, null, "Truck type deleted.");
});

/**
 * Vehicle Makes CRUD
 */
export const createVehicleMake = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { name } = req.body;

    const [[existing]] = await db.query(
        "SELECT id FROM vehicle_makes WHERE name = ? LIMIT 1",
        [name]
    );
    if (existing) throw createError("This vehicle make already exists.", 400);

    const [result] = await db.query("INSERT INTO vehicle_makes (name) VALUES (?)", [name]);

    // Clear cache for vehicle makes
    await clearCache("vehicle_makes:*");

    return sendSuccess(res, { id: result.insertId }, "Vehicle make created.");
});

export const getVehicleMakes = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { limit, cursor } = getCursorPaginationParams(req.query);

    let query = "SELECT id, name FROM vehicle_makes WHERE 1=1";
    const params = [];

    if (cursor) {
        query += " AND id < ?";
        params.push(cursor);
    }

    query += " ORDER BY id DESC LIMIT ?";
    params.push(limit + 1);

    const [makes] = await db.query(query, params);

    const hasMore = makes.length > limit;
    const results = hasMore ? makes.slice(0, limit) : makes;
    const nextCursor = hasMore ? results[results.length - 1].id : null;

    return sendCursorPaginatedResponse(res, results, { nextCursor, hasMore });
});

export const updateVehicleMake = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;
    const { name } = req.body;

    const [[existing]] = await db.query(
        "SELECT id FROM vehicle_makes WHERE name = ? AND id != ? LIMIT 1",
        [name, id]
    );
    if (existing) throw createError("Another vehicle make with this name already exists.", 400);

    const [result] = await db.query("UPDATE vehicle_makes SET name = ? WHERE id = ?", [name, id]);
    if (result.affectedRows === 0) throw createError("Vehicle make not found.", 404);

    // Clear cache for vehicle makes
    await clearCache("vehicle_makes:*");

    return sendSuccess(res, null, "Vehicle make updated.");
});

export const deleteVehicleMake = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;
    const [result] = await db.query("DELETE FROM vehicle_makes WHERE id = ?", [id]);
    if (result.affectedRows === 0) throw createError("Vehicle make not found.", 404);

    // Clear cache for vehicle makes and models
    await clearCache("vehicle_makes:*");
    await clearCache("vehicle_models:*");

    return sendSuccess(res, null, "Vehicle make deleted.");
});

/**
 * Vehicle Models CRUD
 */
export const createVehicleModel = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { make_id, name } = req.body;

    const [[make]] = await db.query("SELECT id FROM vehicle_makes WHERE id = ? LIMIT 1", [make_id]);
    if (!make) throw createError("Vehicle make not found.", 404);

    const [[existing]] = await db.query(
        "SELECT id FROM vehicle_models WHERE make_id = ? AND name = ? LIMIT 1",
        [make_id, name]
    );
    if (existing) throw createError("This vehicle model already exists for this make.", 400);

    const [result] = await db.query("INSERT INTO vehicle_models (make_id, name) VALUES (?, ?)", [make_id, name]);

    // Clear cache for vehicle models
    await clearCache("vehicle_models:*");

    return sendSuccess(res, { id: result.insertId }, "Vehicle model created.");
});

export const getVehicleModels = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { make_id } = req.params;
    const { limit, cursor } = getCursorPaginationParams(req.query);

    let query = "SELECT * FROM vehicle_models WHERE 1=1";
    const params = [];

    if (make_id) {
        query += " AND make_id = ?";
        params.push(make_id);
    }

    if (cursor) {
        query += " AND id < ?";
        params.push(cursor);
    }

    query += " ORDER BY id DESC LIMIT ?";
    params.push(limit + 1);

    const [models] = await db.query(query, params);

    const hasMore = models.length > limit;
    const results = hasMore ? models.slice(0, limit) : models;
    const nextCursor = hasMore ? results[results.length - 1].id : null;

    return sendCursorPaginatedResponse(res, results, { nextCursor, hasMore });
});

export const updateVehicleModel = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;
    const { make_id, name } = req.body;

    const [[model]] = await db.query("SELECT make_id, name FROM vehicle_models WHERE id = ? LIMIT 1", [id]);
    if (!model) throw createError("Vehicle model not found.", 404);

    const targetMakeId = make_id !== undefined ? make_id : model.make_id;
    const targetName = name !== undefined ? name : model.name;

    if (make_id !== undefined && make_id !== model.make_id) {
        const [[make]] = await db.query("SELECT id FROM vehicle_makes WHERE id = ? LIMIT 1", [make_id]);
        if (!make) throw createError("Vehicle make not found.", 404);
    }

    const [[existing]] = await db.query(
        "SELECT id FROM vehicle_models WHERE make_id = ? AND name = ? AND id != ? LIMIT 1",
        [targetMakeId, targetName, id]
    );
    if (existing) throw createError("Another vehicle model with this name already exists for this make.", 400);

    const [result] = await db.query("UPDATE vehicle_models SET make_id = ?, name = ? WHERE id = ?", [targetMakeId, targetName, id]);
    if (result.affectedRows === 0) throw createError("Vehicle model not found.", 404);

    // Clear cache for vehicle models
    await clearCache("vehicle_models:*");

    return sendSuccess(res, null, "Vehicle model updated.");
});

export const deleteVehicleModel = asyncHandler(async (req, res) => {
    handleValidationErrors(req);
    const db = await dbConnectionPromise;
    const { id } = req.params;
    const [result] = await db.query("DELETE FROM vehicle_models WHERE id = ?", [id]);
    if (result.affectedRows === 0) throw createError("Vehicle model not found.", 404);

    // Clear cache for vehicle models
    await clearCache("vehicle_models:*");

    return sendSuccess(res, null, "Vehicle model deleted.");
});



