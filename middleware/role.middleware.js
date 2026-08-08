import { createError } from "../utils/validationHelper.js";

/**
 * Middleware to check user role/type
 * @param {...string|string[]} allowedRoles - List of user types allowed (e.g., 'ADMIN', 'TOW_COMPANY')
 */
const checkRole = (...allowedRoles) => {
  // Support both checkRole('ADMIN', 'USER') and checkRole(['ADMIN', 'USER'])
  const roles = Array.isArray(allowedRoles[0]) ? allowedRoles[0] : allowedRoles;

  return (req, res, next) => {
    try {
      if (!req.user || !req.user.user_type) {
        throw createError("User authentication information missing.", 401);
      }

      if (!roles.includes(req.user.user_type)) {
        throw createError("Access denied. You do not have the required permissions.", 403);
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};

export default checkRole;
