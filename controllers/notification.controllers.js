import admin from "../config/firebase.js";
import dbConnectionPromise from "../config/db.js";
import { asyncHandler, sendSuccess } from "../utils/paginationHelper.js";
import { createError, handleValidationErrors } from "../utils/validationHelper.js";
import logger from "../libs/logger.js";

/**
 * Internal Helper: Send Flutter FCM Notification to Selected User IDs
 */
export const sendNotificationToUsersInternal = async (userIds, title, body, extraData = {}) => {
  if (!userIds || !Array.isArray(userIds) || userIds.length === 0) {
    return { successCount: 0, failureCount: 0 };
  }

  const db = await dbConnectionPromise;
  
  // Fetch FCM tokens from user_devices table and users table
  const [deviceRows] = await db.query(
    "SELECT DISTINCT fcm_token FROM user_devices WHERE user_id IN (?) AND fcm_token IS NOT NULL AND fcm_token != ''",
    [userIds]
  );

  const tokenSet = new Set([
    ...deviceRows.map(r => r.fcm_token)
  ]);

  const tokens = Array.from(tokenSet);

  if (tokens.length === 0) {
    logger.warn("No FCM tokens found for selected user IDs.");
    return { successCount: 0, failureCount: 0 };
  }

  // Sanitize data values to strings for FCM data payload
  const stringifiedData = {
    click_action: "FLUTTER_NOTIFICATION_CLICK",
    type: extraData.type || "tow"
  };

  for (const [key, val] of Object.entries(extraData)) {
    if (val !== undefined && val !== null) {
      stringifiedData[key] = String(val);
    }
  }

  let totalSuccess = 0;
  let totalFailure = 0;

  // Firebase limits multicast to 500 tokens per batch
  for (let i = 0; i < tokens.length; i += 500) {
    const batchTokens = tokens.slice(i, i + 500);
    const message = {
      tokens: batchTokens,
      notification: {
        title,
        body
      },
      data: stringifiedData
    };

    try {
      const response = await admin.messaging().sendEachForMulticast(message);
      totalSuccess += response.successCount;
      totalFailure += response.failureCount;
      logger.info(`Flutter FCM notification sent to ${response.successCount} devices (${response.failureCount} failed).`);
    } catch (err) {
      logger.error("FCM sendEachForMulticast batch failed:", err.message);
    }
  }

  return { successCount: totalSuccess, failureCount: totalFailure };
};

/**
 * Internal Helper: Send Flutter FCM Notification to ALL Users with tokens
 */
export const sendNotificationToAllInternal = async (title, body, extraData = {}) => {
  const db = await dbConnectionPromise;

  const [deviceRows] = await db.query(
    "SELECT DISTINCT fcm_token FROM user_devices WHERE fcm_token IS NOT NULL AND fcm_token != ''"
  );

  const tokenSet = new Set([
    ...deviceRows.map(r => r.fcm_token)
  ]);

  const tokens = Array.from(tokenSet);

  if (tokens.length === 0) {
    logger.warn("No FCM tokens found in the database.");
    return { successCount: 0, failureCount: 0 };
  }

  const stringifiedData = {
    click_action: "FLUTTER_NOTIFICATION_CLICK",
    type: extraData.type || "tow"
  };

  for (const [key, val] of Object.entries(extraData)) {
    if (val !== undefined && val !== null) {
      stringifiedData[key] = String(val);
    }
  }

  let totalSuccess = 0;
  let totalFailure = 0;

  for (let i = 0; i < tokens.length; i += 500) {
    const batchTokens = tokens.slice(i, i + 500);
    const message = {
      tokens: batchTokens,
      notification: { title, body },
      data: stringifiedData
    };

    try {
      const response = await admin.messaging().sendEachForMulticast(message);
      totalSuccess += response.successCount;
      totalFailure += response.failureCount;
      logger.info(`Broadcast Flutter FCM notification sent to ${response.successCount} devices (${response.failureCount} failed).`);
    } catch (err) {
      logger.error("FCM sendEachForMulticast broadcast batch failed:", err.message);
    }
  }

  return { successCount: totalSuccess, failureCount: totalFailure };
};

/**
 * Controller: Send Flutter FCM Notification to ALL Users
 * Endpoint POST /api/v1/notifications/send-to-all
 */
export const sendNotificationToAll = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const { title, body, data } = req.body;

  if (!title || !body) {
    throw createError("Title and body are required.", 400);
  }

  const result = await sendNotificationToAllInternal(title, body, data || {});
  return sendSuccess(res, result, "Notification sent to all registered devices.");
});

/**
 * Controller: Send Flutter FCM Notification to Selected User IDs
 * Endpoint POST /api/v1/notifications/send-to-selected
 */
export const sendNotificationToSelectedIds = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const { user_ids, user_id, title, body, data } = req.body;

  const targetIds = user_ids || (user_id ? [user_id] : []);

  if (!targetIds || !Array.isArray(targetIds) || targetIds.length === 0) {
    throw createError("user_ids array (or user_id) is required.", 400);
  }
  if (!title || !body) {
    throw createError("Title and body are required.", 400);
  }

  const result = await sendNotificationToUsersInternal(targetIds, title, body, data || {});
  return sendSuccess(res, result, "Notification sent to selected users.");
});