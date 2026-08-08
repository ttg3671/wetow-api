import io from "../config/socket.js";
import admin from "../config/firebase.js";
import dbConnectionPromise from "../config/db.js";
import logger from "../libs/logger.js";

/**
 * Unified Notification Helper
 * Sends via Socket.io (Real-time) and FCM (Reliability/Background)
 */
export const sendNotification = async (userId, data) => {
  if (!userId) return;
  const { title, body, eventType, ...payload } = data;

  // 1. Send via Socket.io (Immediate UI update)
  try {
    const ioInstance = io.getIO();
    if (ioInstance) {
      ioInstance.to(userId.toString()).emit(eventType || "notification", {
        title,
        body,
        ...payload
      });
      logger.info(`Socket notification sent to user ${userId}`);
    }
  } catch (err) {
    logger.error(`Socket.io emit failed for user ${userId}:`, err.message);
  }

  // 2. Send via Firebase Cloud Messaging (Background Alert)
  try {
    const db = await dbConnectionPromise;
    
    // Check user_devices table first
    const [[device]] = await db.query(
      "SELECT fcm_token FROM user_devices WHERE user_id = ? AND fcm_token IS NOT NULL AND fcm_token != '' ORDER BY id DESC LIMIT 1",
      [userId]
    );

    let token = device?.fcm_token;

    if (token) {
      // Firebase FCM requires all values in data dictionary to be strings
      const stringifiedData = {
        click_action: "FLUTTER_NOTIFICATION_CLICK"
      };

      for (const [key, val] of Object.entries(payload)) {
        if (val !== undefined && val !== null) {
          stringifiedData[key] = String(val);
        }
      }

      const message = {
        notification: { title, body },
        data: stringifiedData,
        token: token,
      };

      await admin.messaging().send(message);
      logger.info(`FCM notification sent to user ${userId}`);
    } else {
      logger.warn(`No FCM token found for user ${userId}. Push skipped.`);
    }
  } catch (error) {
    logger.error(`FCM send failed for user ${userId}:`, error.message);
  }
};
