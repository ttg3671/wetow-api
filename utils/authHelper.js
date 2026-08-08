import jwt from "jsonwebtoken";
import {
  ACCESS_TOKEN_SECRET,
  REFRESH_TOKEN_SECRET,
  ACCESS_EXPIRES_IN,
  REFRESH_EXPIRES_IN,
  NODE_ENV,
  REVIEWER_EMAIL
} from "../config/env.js";

/**
 * Check if the given email belongs to a reviewer.
 * @param {string} email - Email to check.
 * @returns {boolean} True if it's a reviewer.
 */
export const isReviewer = (email) => {
  if (!email || !REVIEWER_EMAIL) return false;
  return email.toLowerCase() === REVIEWER_EMAIL.toLowerCase();
};

/**
 * Get effective device limit for a user.
 * Reviewers get a very high limit.
 * @param {number} baseLimit - The limit from the database plan.
 * @param {boolean} isUserReviewer - Whether the user is a reviewer.
 * @returns {number} Effective device limit.
 */
export const getEffectiveDeviceLimit = (baseLimit, isUserReviewer) => {
  return isUserReviewer ? 100 : (parseInt(baseLimit) || 1);
};

/**
 * Generate Access and Refresh tokens
 * @param {number|string} userId - User ID
 * @returns {Object} { accessToken, refreshToken }
 */
export const generateTokens = (userId, user_type) => {
  // Reviewers get 1 hour access, others use config
  const accessToken = jwt.sign({ id: userId, type: user_type }, ACCESS_TOKEN_SECRET, {
    expiresIn: ACCESS_EXPIRES_IN || '1d'
  });

  // Reviewers get 2 hour refresh, others use config
  const refreshToken = jwt.sign({ id: userId, type: user_type }, REFRESH_TOKEN_SECRET, {
    expiresIn: REFRESH_EXPIRES_IN || '30d'
  });

  return { accessToken, refreshToken };
};

/**
 * Set Refresh Token cookie
 * @param {Object} res - Express response object
 * @param {string} refreshToken - Refresh token string
 */
export const setTokenCookie = (res, refreshToken) => {
  res.cookie("NOCWSW", refreshToken, {
    httpOnly: true,
    secure: true, // only for HTTPS
    sameSite: "None", // required for cross-site cookies
    maxAge: 24 * 60 * 60 * 1000 // 1 day
  });
};

/**
 * Verify a JWT token
 * @param {string} token - Token to verify
 * @param {string} secret - Secret key
 * @returns {Promise<Object>} Verified payload
 */
export const verifyToken = (token, secret) => {
  return new Promise((resolve, reject) => {
    jwt.verify(token, secret, (err, decoded) => {
      if (err) return reject(err);
      resolve(decoded);
    });
  });
};

/**
 * Generate a specific purpose token
 * @param {Object} payload - Data to encode
 * @param {string} secret - Secret key
 * @param {string} expiresIn - Expiry time
 * @returns {string} Signed token
 */
export const generateSpecificToken = (payload, secret, expiresIn) => {
  return jwt.sign(payload, secret, { expiresIn });
};