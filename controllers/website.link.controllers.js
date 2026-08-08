import dbConnectionPromise from "../config/db.js";
import {
  ACCESS_TOKEN_SECRET,
  WEB_TOKEN_SECRET,
  WEB_EXPIRES_IN
} from "../config/env.js";
import { asyncHandler } from '../utils/paginationHelper.js';
import { verifyToken, generateSpecificToken } from '../utils/authHelper.js';
import { handleValidationErrors, createError } from "../utils/validationHelper.js";

export const generateWebsiteToken = asyncHandler(async (req, res) => {
  handleValidationErrors(req);

  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw createError("Access Denied / Unauthorized request", 401);
  }

  const token = authHeader.split(' ')[1];

  let verifiedUser;
  try {
    verifiedUser = await verifyToken(token, ACCESS_TOKEN_SECRET);
  } catch (err) {
    throw createError("Invalid or Expired Token", 401);
  }

  const db = await dbConnectionPromise;

  const [[user]] = await db.query(
    "SELECT email FROM users WHERE id = ? LIMIT 1",
    [verifiedUser.id]
  );

  if (!user) {
    throw createError("User not found. Please log in again.", 404);
  }

  const webToken = generateSpecificToken(
    { id: verifiedUser.id },
    WEB_TOKEN_SECRET,
    WEB_EXPIRES_IN
  );

  return res.status(200).json({
    isSuccess: true,
    email: user.email,
    link: `https://www.edugarciamovimiento.com/?src=iosApp&nftoken=${webToken}`
  });
});
