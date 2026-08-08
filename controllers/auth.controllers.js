import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dbConnectionPromise from "../config/db.js";
import crypto from "crypto";
import {
  OTP_TOKEN_SECRET,
  OTP_EXPIRES_IN,
  STRIPE_SECRET_KEY
} from "../config/env.js";
import logger from "../libs/logger.js";
import Stripe from "stripe";
import { UserType } from "../utils/enums.js";

import {
  handleValidationErrors,
  createError
} from "../utils/validationHelper.js";

import {
  asyncHandler,
  withTransaction,
  sendSuccess
} from '../utils/paginationHelper.js';

import { generateTokens, setTokenCookie } from '../utils/authHelper.js';

import redisClient from "../config/redis.js";
import { sendOTPEmail } from "../utils/mailHelper.js";

const stripe = new Stripe(STRIPE_SECRET_KEY);

function generateSecureOTP() {
  const otp = crypto.randomInt(10000, 100000); // 10000 to 99999
  return otp.toString();
}

/**
 * Sign Up Controller
 * Handles registration for all user types: ADMIN, TOW_COMPANY, MECHANIC_SHOP, CUSTOMER
 */
export const signUp = asyncHandler(async (req, res) => {
  handleValidationErrors(req);
  const db = await dbConnectionPromise;

  const result = await withTransaction(db, async (connection) => {
    const { email, password, user_type, fcm_token, device_id, device_type } = req.body;

    const [[existingUser]] = await connection.query(
      "SELECT id FROM users WHERE email = ? LIMIT 1",
      [email]
    );

    if (existingUser) {
      throw createError("Looks like you already have an account. Please log in.", 400);
    }

    let hashedPassword = null;
    if (user_type.toUpperCase() !== UserType.CUSTOMER.toUpperCase()) {
      hashedPassword = await bcrypt.hash(password, 10);
    }

    // Insert into users table
    const [userResult] = await connection.query(
      "INSERT INTO users (email, user_type) VALUES (?, ?)",
      [email, user_type]
    );

    const userId = userResult.insertId;

    // Insert into user_auth table
    await connection.query(
      "INSERT INTO user_auth (user_id, password) VALUES (?, ?)",
      [userId, hashedPassword]
    );

    const defaultName = email.split('@')[0];

    // Register with Stripe
    let stripeId = null;

      try {
        if (user_type.toUpperCase() === 'CUSTOMER') {
          // 1. Create a Stripe CUSTOMER
          const customer = await stripe.customers.create({
            email,
            name: defaultName,
            metadata: {
              userId: userId.toString(),
              userType: user_type
            }
          });
          stripeId = customer.id;

          // 2. Save to users table for Customers
          await connection.query(
            "UPDATE users SET stripe_customer_id = ? WHERE id = ?",
            [stripeId, userId]
          );
          // logger.info(`Stripe Customer created: ${stripeId} for user ${userId}`);
        } 
        else if (user_type.toUpperCase() === 'TOW_COMPANY' || user_type.toUpperCase() === 'MECHANIC_SHOP') {
          // 1. Create a Stripe CONNECT ACCOUNT (Express)
          const account = await stripe.accounts.create({
            type: 'express',
            email: email,
            capabilities: {
              card_payments: { requested: true },
              transfers: { requested: true },
            },
            metadata: {
              userId: userId.toString(),
              userType: user_type
            }
          });
          stripeId = account.id;

          // 2. Save to tow_providers table for Shops
          await connection.query(
            "INSERT INTO tow_providers (user_id, stripe_account_id) VALUES (?, ?)",
            [userId, stripeId]
          );
          // logger.info(`Stripe Connect Account created: ${stripeId} for user ${userId}`);
        }
      } catch (err) {
        logger.error({ err }, `Stripe integration failed for user ${email}: ${err.message}`);
        // Optionally console.error for extra visibility in dev
        console.error("Stripe Error Details:", err);
      }

    if (device_id && device_type) {
      await connection.query(
        `INSERT INTO user_devices (user_id, device_id, fcm_token, device_type) 
         VALUES (?, ?, ?, ?) 
         ON DUPLICATE KEY UPDATE device_id = VALUES(device_id), fcm_token = VALUES(fcm_token), device_type = VALUES(device_type)`,
        [userId, device_id, fcm_token || null, device_type]
      );
    }

    const { accessToken, refreshToken } = generateTokens(userId, user_type);

    // Update rem_token in user_auth
    await connection.query(
      "UPDATE user_auth SET rem_token = ? WHERE user_id = ?",
      [refreshToken, userId]
    );

    setTokenCookie(res, refreshToken);

    // Store in Redis: token and user info
    try {
      await redisClient.setex(`auth:${userId}`, 3600 * 24, JSON.stringify({ 
        accessToken, 
        user_type, 
        email,
        stripe_onboarding_complete: 0,
        is_active: 1
      }));
    } catch (error) {
      logger.error("Redis storage failed in signUp:", error);
    }

    return { accessToken, user_type, stripeId };
  });

  return res.status(201).json({
    isSuccess: true,
    token: result.accessToken,
    user: result.user_type,
    stripe_onboarding_complete: 0
  });
});

/**
 * Sign In Controller
 * Handles login for all user types: ADMIN, TOW_COMPANY, MECHANIC_SHOP, CUSTOMER
 */
export const signIn = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const { email, password, fcm_token, device_id, device_type } = req.body;

  const db = await dbConnectionPromise;

  // 1. Updated SQL to fetch from users AND tow_providers
  const [[user]] = await db.query(
    `SELECT 
        u.id, u.user_type, u.is_active, ua.password, 
        u.stripe_customer_id, 
        tp.stripe_account_id, 
        tp.stripe_onboarding_complete
     FROM users u
     JOIN user_auth ua ON u.id = ua.user_id
     LEFT JOIN tow_providers tp ON u.id = tp.user_id
     WHERE u.email = ? LIMIT 1`,
    [email]
  );

  if (!user) {
    throw createError("Incorrect email or password.", 401);
  }

  if (!user.is_active) {
    throw createError("Your account is inactive. Please contact support.", 403);
  }

  // 2. Password verification logic
  if (user.user_type.toUpperCase() !== 'CUSTOMER') {
    if (!password || !user.password) {
      throw createError("Incorrect email or password.", 401);
    }
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      throw createError("Incorrect email or password.", 401);
    }
  }

  if (device_id && device_type) {
    await db.query(
      `INSERT INTO user_devices (user_id, device_id, fcm_token, device_type) 
       VALUES (?, ?, ?, ?) 
       ON DUPLICATE KEY UPDATE device_id = VALUES(device_id), fcm_token = VALUES(fcm_token), device_type = VALUES(device_type)`,
      [user.id, device_id, fcm_token || null, device_type]
    );
  }

  const { accessToken, refreshToken } = generateTokens(user.id, user.user_type);

  // Update rem_token in user_auth
  await db.query(
    "UPDATE user_auth SET rem_token = ? WHERE user_id = ?",
    [refreshToken, user.id]
  );

  setTokenCookie(res, refreshToken);

  // 3. Logic to determine which Stripe ID to return
  const isProvider = ['TOW_COMPANY', 'MECHANIC_SHOP'].includes(user.user_type.toUpperCase());
  const finalStripeId = isProvider ? user.stripe_account_id : user.stripe_customer_id;

  // 4. Update Redis (Include onboarding status for providers)
  try {
    await redisClient.setex(`auth:${user.id}`, 3600 * 24, JSON.stringify({ 
      accessToken, 
      user_type: user.user_type, 
      email,
      is_active: user.is_active,
      stripe_onboarding_complete: user.stripe_onboarding_complete || 0
    }));
  } catch (error) {
    logger.error("Redis storage failed in signIn:", error);
  }

  return res.status(200).json({
    isSuccess: true,
    token: accessToken,
    user: user.user_type, // Sending the user_type back
    stripe_onboarding_complete: !!user.stripe_onboarding_complete // Returns true/false
  });
});

/**
 * Send OTP Controller
 * Currently logs OTP to console for development
 */
export const sendOTP = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const { email } = req.body;
  const db = await dbConnectionPromise;

  const [[user]] = await db.query(
    "SELECT id, user_type FROM users WHERE email = ? LIMIT 1",
    [email]
  );

  if (!user) {
    throw createError("User not found.", 404);
  }

  const otp = generateSecureOTP();

  const otpToken = jwt.sign(
    { id: user.id, number: otp },
    OTP_TOKEN_SECRET,
    { expiresIn: OTP_EXPIRES_IN }
  );

  // Send real email
  await sendOTPEmail(email, otp);

  // For now, log to console as requested
  // console.log(`[OTP] For user ${email}: ${otp}`);

  return res.status(200).json({
    isSuccess: true,
    token: otpToken, // This token would be used in a subsequent verifyOTP call
    user: user.user_type
  });
});