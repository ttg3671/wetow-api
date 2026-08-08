import dbConnectionPromise from "../config/db.js";
import { REFRESH_TOKEN_SECRET } from "../config/env.js";
import { asyncHandler } from '../utils/paginationHelper.js';
import { verifyToken, generateTokens } from '../utils/authHelper.js';
import redisClient from "../config/redis.js";
import logger from "../libs/logger.js";

import {
  createError,
  handleValidationErrors
} from "../utils/validationHelper.js";

export const handleRefreshToken = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const refreshToken = req.cookies?.NOCWSW;

  // console.log(refreshToken);

  if (!refreshToken) {
    throw createError("Access Denied / Unauthorized request", 401);
  }

  const db = await dbConnectionPromise;

  const [[foundUser]] = await db.query(
    "SELECT u.id, u.user_type, u.email, u.is_active FROM users u INNER JOIN user_auth ud ON ud.user_id = u.id WHERE ud.rem_token = ? LIMIT 1",
    [refreshToken]
  );

  // console.log(foundUser);

  if (!foundUser) {
    throw createError("Access Denied / Unauthorized user", 401);
  }

  try {
    const verifiedUser = await verifyToken(refreshToken, REFRESH_TOKEN_SECRET);

    if (Number(verifiedUser.id) !== Number(foundUser.id)) {
      throw createError("Access Denied / Unauthorized user", 401);
    }

    const { accessToken } = generateTokens(foundUser.id, foundUser.user_type);

    // Update Redis
    try {
      await redisClient.setex(`auth:${foundUser.id}`, 3600 * 24, JSON.stringify({
        accessToken: accessToken,
        user_type: foundUser.user_type,
        email: foundUser.email,
        is_active: foundUser.is_active
      }));
    } catch (error) {
      logger.error("Redis storage failed in handleRefreshToken:", error);
    }

    return res.json({
      isSuccess: true,
      token: accessToken
    });
  } catch (error) {
    throw createError("Invalid Token", 401);
  }
});
