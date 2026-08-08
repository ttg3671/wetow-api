import { verifyToken } from "../utils/authHelper.js";
import { ACCESS_TOKEN_SECRET } from "../config/env.js";
import { createError } from "../utils/validationHelper.js";
import dbConnectionPromise from "../config/db.js";
import redisClient from "../config/redis.js";
import logger from "../libs/logger.js";

/**
 * Middleware to authenticate requests via JWT Access Token
 */
const authMiddleware = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || req.headers.Authorization;

    if (!authHeader?.startsWith("Bearer ")) {
      throw createError("Authentication required. Please log in.", 401);
    }

    const token = authHeader.split(" ")[1];

    try {
      const decoded = await verifyToken(token, ACCESS_TOKEN_SECRET);
      
      // Try fetching from Redis first
      try {
        const cachedAuth = await redisClient.get(`auth:${decoded.id}`);
        if (cachedAuth) {
          const authData = JSON.parse(cachedAuth);
          // Optional: Verify if the token matches the one in Redis
          // if (authData.accessToken === token) {
            req.user = {
              id: decoded.id,
              user_type: authData.user_type,
              email: authData.email,
              is_active: authData.is_active
            };
            return next();
          // }
        }
      } catch (redisErr) {
        logger.error("Redis check failed in authMiddleware:", redisErr);
      }

      // Fallback to database if Redis fails or key is missing
      const db = await dbConnectionPromise;
      const [[user]] = await db.query(
        "SELECT id, email, user_type, is_active FROM users WHERE id = ? LIMIT 1",
        [decoded.id]
      );

      if (!user) {
        throw createError("User no longer exists.", 401);
      }

      if (!user.is_active) {
        throw createError("Account is inactive.", 403);
      }

      // Cache the result for future requests
      try {
        await redisClient.setex(`auth:${user.id}`, 3600 * 24, JSON.stringify({
          accessToken: token,
          user_type: user.user_type,
          email: user.email,
          is_active: user.is_active
        }));
      } catch (redisErr) {
        logger.error("Redis set failed in authMiddleware:", redisErr);
      }

      // Attach user info to request
      req.user = user;
      next();
    } catch (err) {
      throw createError("Invalid or expired session. Please log in again.", 401);
    }
  } catch (error) {
    next(error);
  }
};

export default authMiddleware;
