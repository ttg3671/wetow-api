import dbConnectionPromise from "../config/db.js";
import {
  handleValidationErrors,
  createError
} from "../utils/validationHelper.js";
import {
  asyncHandler,
  sendSuccess,
  withTransaction
} from '../utils/paginationHelper.js';
import { clearCache } from "../utils/cache.js";

// remove user account
export const userAccount = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const user_id = req.user?.id;

  if (!user_id) {
    throw createError("Authentication failed.", 401);
  }

  const db = await dbConnectionPromise;

  await withTransaction(db, async (connection) => {
    // 1. Fetch user to know their type (Tow vs Mechanic)
    const [[user]] = await connection.query(
      "SELECT 1 FROM users WHERE id = ? LIMIT 1",
      [user_id]
    );

    if (!user) {
      throw createError("User not found.", 404);
    }
    
    // 2. Handle provider-specific cleanup (TOW_COMPANY or MECHANIC_SHOP)
    const [[provider]] = await connection.query(
      "SELECT id FROM tow_providers WHERE user_id = ?",
      [user_id]
    );

    if (provider) {
      // 2a. TOW_COMPANY Cleanup
      const [[company]] = await connection.query(
        "SELECT id FROM tow_companies WHERE provider_id = ?", 
        [provider.id]
      );

      if (company) {
        // Delete drivers first to handle fk_driver_truck ON DELETE RESTRICT
        await connection.query(
          "DELETE FROM drivers WHERE tow_company_id = ?",
          [company.id]
        );
        // Delete trucks
        await connection.query("DELETE FROM trucks WHERE tow_company_id = ?", [company.id]);
      }

      // 2b. MECHANIC_SHOP Cleanup
      const [[shop]] = await connection.query(
        "SELECT id FROM mechanic_shops WHERE provider_id = ?",
        [provider.id]
      );

      // (Note: mechanic_shops, mechanic_config, mechanical_services, etc.
      // usually have ON DELETE CASCADE from tow_providers or mechanic_shops)

      // If there are other tables referencing mechanic_shops with RESTRICT, add them here.
    }

    // 3. Delete the User
    // (Assuming your schema has ON DELETE CASCADE for profiles, providers, etc.)
    const [result] = await connection.query("DELETE FROM users WHERE id = ?", [user_id]);

    if (result.affectedRows === 0) {
      throw createError("Failed to delete account. Try again...", 500);
    }
  });

  // Clear cache for this deleted user
  await clearCache(`auth:${user_id}`);
  await clearCache(`customer:profile:${user_id}`);
  await clearCache(`mechanic:list:${user_id}:*`);
  await clearCache(`mechanic:profile:*:${user_id}`);
  await clearCache(`mechanic:verification:${user_id}`);
  await clearCache(`mechanic:compliance:*:${user_id}`);
  await clearCache(`mechanic:config:*:${user_id}`);
  await clearCache(`mechanic:services:*:${user_id}`);
  await clearCache(`payments:history:${user_id}`);
  await clearCache(`payouts:history:${user_id}`);
  await clearCache(`tow:list:${user_id}:*`);
  await clearCache(`tow:profile:*:${user_id}`);
  await clearCache(`tow:verification:${user_id}`);
  await clearCache(`tow:compliance:*:${user_id}`);
  await clearCache(`tow:docs:*:${user_id}`);
  await clearCache(`tow:config:*:${user_id}`);

  return sendSuccess(res, null, "User account and associated data deleted successfully");
});