import { body, param, query } from "express-validator";

import { ServiceCategory } from "../utils/enums.js";

const noHtmlTags = (value) => {
  if (typeof value === 'string' && /<[^>]*>/g.test(value)) {
    throw new Error("HTML tags or scripts are not allowed");
  }
  return true;
};

export const idParamValidator = [
  param("id").isInt().withMessage("ID must be an integer")
];

export const getBidsValidator = [
  query("filter")
    .optional()
    .custom(noHtmlTags)
    .isIn(['best_value', 'fastest_eta', 'budget', 'recommended']).withMessage("Invalid filter type"),
];

export const addCustomerDetailsValidator = [
  body("full_name")
    .notEmpty().withMessage("Full name is required")
    .trim()
    .isLength({ max: 100 }).withMessage("Full name cannot exceed 100 characters")
    .custom(noHtmlTags)
    .escape(),

  body("phone")
    .notEmpty().withMessage("Phone number is required")
    .trim()
    .isMobilePhone().withMessage("Invalid phone number format")
    .custom(noHtmlTags)
    .escape(),

  body("email")
    .notEmpty().withMessage("Email is required")
    .trim()
    .isEmail().withMessage("Invalid email format")
    .normalizeEmail()
    .custom(noHtmlTags),

  body("vehicle_year")
    .notEmpty().withMessage("Vehicle year is required")
    .isInt({ min: 1900, max: new Date().getFullYear() + 1 }).withMessage("Invalid vehicle year"),

  body("vehicle_color")
    .notEmpty().withMessage("Vehicle color is required")
    .trim()
    .isLength({ max: 30 }).withMessage("Vehicle color cannot exceed 30 characters")
    .custom(noHtmlTags)
    .escape(),

  body("license_plate")
    .notEmpty().withMessage("License plate is required")
    .trim()
    .isLength({ max: 20 }).withMessage("License plate cannot exceed 20 characters")
    .custom(noHtmlTags)
    .escape(),

  body("make_id")
    .isInt().withMessage("Make ID is required"),

  body("model_id")
    .isInt().withMessage("Model ID is required"),
];

export const createServiceRequestValidator = [
  body("service_type")
    .notEmpty().withMessage("Service type is required")
    .isIn(Object.values(ServiceCategory)).withMessage("Invalid service type"),

  body("pickup_latitude")
    .notEmpty().withMessage("Pickup latitude is required")
    .isDecimal().withMessage("Invalid latitude format"),

  body("pickup_longitude")
    .notEmpty().withMessage("Pickup longitude is required")
    .isDecimal().withMessage("Invalid longitude format"),

  body("zip_code")
    .notEmpty().withMessage("Zip code is required")
    .isLength({ max: 10 }).withMessage("Zip code cannot exceed 10 characters")
    .custom(noHtmlTags)
    .escape(),

  body("state")
    .notEmpty().withMessage("State is required")
    .isLength({ max: 50 }).withMessage("State cannot exceed 50 characters")
    .custom(noHtmlTags)
    .escape(),

  body("note")
    .optional({ nullable: true })
    .trim()
    .custom(noHtmlTags)
    .escape(),
];

export const paginationValidator = [
  query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("Limit must be between 1 and 100"),
  query("cursor").optional().isInt().withMessage("Cursor must be an integer")
];

export const getVehicleModelsValidator = [
  param("make_id").notEmpty().trim().withMessage("Please select a Vehicle to continue...").isInt().withMessage("Make ID must be an integer")
];

