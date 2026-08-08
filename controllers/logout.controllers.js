import dbConnectionPromise from "../config/db.js";
import {
  handleValidationErrors,
  createError
} from "../utils/validationHelper.js";
import {
  asyncHandler
} from '../utils/paginationHelper.js';
import redisClient from "../config/redis.js";
import logger from "../libs/logger.js";

export const signOut = asyncHandler(async (req, res) => {
  const cookies = req.cookies;

  if (!cookies?.NOCWSW) {
    return res.sendStatus(204);
  }

  const refreshToken = cookies.NOCWSW;
  const db = await dbConnectionPromise; 

  // Try to find user or admin to clear Redis
  const [[foundUser]] = await db.query(
    "SELECT user_id FROM user_auth WHERE rem_token = ? LIMIT 1",
    [refreshToken]
  );
  
  if (foundUser) {
    try {
      await redisClient.del(`auth:${foundUser.user_id}`);
    } catch (err) {
      logger.error("Redis delete failed in signOut:", err);
    }
  } else {
    const [[foundAdmin]] = await db.query(
      "SELECT user_id FROM user_auth WHERE rem_token = ? LIMIT 1",
      [refreshToken]
    );
    if (foundAdmin) {
      try {
        await redisClient.del(`auth:${foundAdmin.id}`);
      } catch (err) {
        logger.error("Redis delete failed in signOut (admin):", err);
      }
    }
  }

  await db.query(
    "UPDATE user_auth SET rem_token = NULL WHERE rem_token = ?", 
    [refreshToken]
  );

  res.clearCookie("NOCWSW", {
    sameSite: "None",
    httpOnly: true,
    secure: true
  });
      
  return res.sendStatus(204);
});
