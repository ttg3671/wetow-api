import { validationResult } from "express-validator";

/**
 * Handles validation errors from express-validator
 * @param {Request} req - Express request object
 * @throws {Error} Throws ValidationError if validation fails
 */
export const handleValidationErrors = (req) => {
  const errors = validationResult(req);

  if (!errors.isEmpty()) {
    const messages = errors.array().map(err => err.msg).join(', ');
    const validationError = new Error(messages);
    validationError.name = "ValidationError";
    validationError.statusCode = 400;
    throw validationError;
  }
};

/**
 * Creates a custom error with statusCode
 * @param {string} message - Error message
 * @param {number} statusCode - HTTP status code (default: 400)
 * @returns {Error} Error object with statusCode property
 */
export const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

/**
 * Validates if a single ID exists in a database table
 * @param {Object} connection - Database connection
 * @param {string} tableName - Name of the table
 * @param {number} id - ID to validate
 * @param {string} errorMessage - Error message if validation fails
 * @throws {Error} Throws error if ID is invalid
 */
export const validateIdExists = async (connection, tableName, id, errorMessage = "Record not found.") => {
  const [[result]] = await connection.query(
    `SELECT 1 FROM ${tableName} WHERE id = ? LIMIT 1`,
    [id]
  );

  if (!result) {
    throw createError(errorMessage, 400);
  }
};